// Magazzino TD (v0.99.14, CEO 28/11/2026): il magazzino interno di Toscana Diagnostica, gestito dall'Area Operations.
//  - Articoli interni (articles.source = 'TD'): non sono e non saranno mai nel magazzino di Silva, quindi non hanno codice Silva.
//  - Un ordine approvato con articoli TD non va a Silva: se è tutto TD cambia canale (orders.channel = 'TD'); se è misto si DIVIDE, le
//    righe TD passano a un ordine figlio "<numero>-TD" e la parte Silva prosegue come sempre. L'ordine TD parte per email verso la
//    casella del magazzino interno (impostazione td_warehouse_email, acquisti@toscanadiagnostica.it).
//  - La giacenza è la somma dei movimenti (td_stock_movements, confezioni con segno): CARICO, RETTIFICA e USCITA. Scala quando la merce
//    ESCE verso il destinatario (registraUscita → ordine SPEDITO), non all'approvazione né alla consegna.
import { one, many, q, tx } from '../db.js';
import { bad, notFound, getSetting, itDate } from './util.js';
import { sendMail } from './mailer.js';
import { event, markShipped } from './orderflow.js';
import { creaDdt, pdfDdt, trasmettiDdt } from './ddt.js';

export const EMAIL_PREDEFINITA = 'acquisti@toscanadiagnostica.it';
/** Sede che ospita il Magazzino TD (v0.99.38): la sua giacenza mensile conta anche gli articoli interni e, alla conferma, aggiorna la giacenza del Magazzino TD. null = nessuna. */
export async function sedeMagazzinoTd() {
  const id = Number(await getSetting('td_warehouse_struttura_id', '')) || null;
  return id ? one('SELECT id, name, code, kind FROM strutture_v WHERE id=$1', [id]) : null;
}
export const giacenzaTdPerArticolo = async () => new Map((await many(`SELECT a.id, coalesce((SELECT sum(m.qty) FROM td_stock_movements m WHERE m.article_id=a.id),0)::int AS g FROM articles a WHERE a.source='TD' AND a.active`)).map((r) => [r.id, r.g]));
export const emailMagazzinoTd = async () => String((await getSetting('td_warehouse_email', EMAIL_PREDEFINITA)) || EMAIL_PREDEFINITA).trim();

/**
 * Regola pura della divisione: righe { id, source, qty } → { canale: 'SILVA' | 'TD' | 'AMAZON' | 'MISTO', td: [id delle righe TD],
 * amazon: [id delle righe Amazon Business], principale: canale che resta all'ordine di partenza }.
 * Contano le sole righe con quantità approvata; senza righe TD o Amazon con quantità l'ordine resta a Silva. In un ordine misto la
 * parte Silva resta all'ordine di partenza; senza parte Silva resta la parte TD e gli articoli Amazon passano al figlio (v0.99.75).
 */
export function canaleOrdine(righe) {
  const tipo = (r) => (r.source === 'TD' ? 'TD' : r.source === 'AMAZON' ? 'AMAZON' : 'SILVA');
  const piene = righe.filter((r) => Number(r.qty) > 0);
  const presenti = new Set(piene.map(tipo));
  const ids = (t) => (presenti.has(t) ? righe.filter((r) => tipo(r) === t).map((r) => r.id) : []);
  const principale = presenti.has('SILVA') || !presenti.size ? 'SILVA' : presenti.has('TD') ? 'TD' : 'AMAZON';
  return { canale: presenti.size > 1 ? 'MISTO' : principale, td: ids('TD'), amazon: ids('AMAZON'), principale };
}

/**
 * All'approvazione: assegna il canale all'ordine e, se misto, sposta le righe TD e le righe Amazon Business in ordini figli già
 * approvati (<numero>-TD, <numero>-AMZ). Ritorna { canale: 'SILVA' | 'TD' | 'AMAZON' (quello dell'ordine di partenza),
 * figlio: { id, number } | null (Magazzino TD), figlio_amazon: { id, number } | null }.
 */
export async function dividiPerMagazzino(orderId, userId = null) {
  return tx(async (c) => {
    const o = (await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0];
    if (!o) throw notFound();
    if (o.channel !== 'SILVA' || o.parent_order_id) return { canale: o.channel, figlio: null, figlio_amazon: null };
    const righe = (await c.query(`SELECT l.id, a.source, coalesce(l.qty_approved, l.qty_requested, 0) AS qty FROM order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=$1`, [orderId])).rows;
    const d = canaleOrdine(righe);
    const NOME = { TD: 'Magazzino TD', AMAZON: 'Amazon Business' };
    if (d.principale !== 'SILVA') {
      await c.query(`UPDATE orders SET channel=$2, updated_at=now() WHERE id=$1`, [orderId, d.principale]);
      await c.query('INSERT INTO order_events (order_id, user_id, event) VALUES ($1,$2,$3)', [orderId, userId, d.principale === 'TD' ? 'Ordine del Magazzino TD: articoli interni, non si trasmette a Silva' : 'Ordine Amazon Business: spese minute e cancelleria, non si trasmette a Silva']);
    }
    const figli = {};
    for (const [canale, suffisso, ids] of [['TD', 'TD', d.td], ['AMAZON', 'AMZ', d.amazon]]) {
      if (canale === d.principale || !ids.length) continue;
      const number = `${o.number}-${suffisso}`;
      const figlio = (await c.query(`INSERT INTO orders (number, struttura_id, kind, origin, status, urgent, urgent_reason, notes, client_ref, requested_by, delivery_site_id, approved_by, approved_at, submitted_at, ops_notes, channel, parent_order_id)
        SELECT $2, struttura_id, kind, origin, status, urgent, urgent_reason, notes, client_ref, requested_by, delivery_site_id, approved_by, approved_at, submitted_at, ops_notes, $3, id FROM orders WHERE id=$1 RETURNING id`, [orderId, number, canale])).rows[0];
      await c.query('UPDATE order_lines SET order_id=$2 WHERE order_id=$1 AND id = ANY($3::int[])', [orderId, figlio.id, ids]);
      const testo = canale === 'TD' ? `${ids.length} ${ids.length === 1 ? 'articolo interno passa' : 'articoli interni passano'} all'ordine ${number} del Magazzino TD` : `${ids.length} ${ids.length === 1 ? 'articolo passa' : 'articoli passano'} all'ordine ${number} per Amazon Business`;
      await c.query('INSERT INTO order_events (order_id, user_id, event, data) VALUES ($1,$2,$3,$4)', [orderId, userId, `Ordine diviso: ${testo}`, JSON.stringify({ figlio: figlio.id, number })]);
      await c.query('INSERT INTO order_events (order_id, user_id, event, data) VALUES ($1,$2,$3,$4)', [figlio.id, userId, `Creato dalla divisione dell'ordine ${o.number}: articoli ${canale === 'TD' ? 'del Magazzino TD' : 'di Amazon Business'}, approvato`, JSON.stringify({ origine: orderId, number: o.number })]);
      figli[canale] = { id: figlio.id, number };
    }
    return { canale: d.principale, figlio: figli.TD || null, figlio_amazon: figli.AMAZON || null };
  });
}

const righeOrdine = (orderId) => many(`SELECT l.id, l.article_id, l.qty_approved, l.qty_requested, l.note_client, l.note_ops, a.code AS article_code, a.name AS article_name, a.pack_label, a.unit,
    coalesce((SELECT sum(m.qty) FROM td_stock_movements m WHERE m.article_id=a.id),0)::int AS giacenza,
    coalesce((SELECT -sum(m.qty) FROM td_stock_movements m WHERE m.line_id=l.id AND m.kind='USCITA'),0)::int AS uscite
  FROM order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=$1 ORDER BY a.name`, [orderId]);

/** Email dell'ordine al Magazzino TD (con il PDF dell'ordine in allegato, se c'è). ripeti = nuovo invio voluto dall'operatore. */
export async function avvisaMagazzinoTd(order, { pdf = null, userId = null, ripeti = false } = {}) {
  const to = await emailMagazzinoTd();
  const righe = (await righeOrdine(order.id)).filter((l) => (l.qty_approved || 0) > 0);
  const dove = order.struttura_label || order.struttura_name || '';
  const indirizzo = (order.delivery_site_id ? [order.delivery_site_address, order.delivery_site_zip, order.delivery_site_city] : []).filter(Boolean).join(' ');
  const body = [`Ordine ${order.number} per il Magazzino TD, approvato il ${itDate(order.approved_at || new Date())}.`, `Destinatario: ${dove}${indirizzo ? `, ${indirizzo}` : ''}.`,
    order.urgent ? `URGENTE: ${order.urgent_reason || 'motivo non indicato'}.` : null, '',
    ...righe.map((l) => `${l.qty_approved} × ${l.article_name} (${l.article_code}${l.pack_label ? `, ${l.pack_label}` : ''})${l.note_ops ? ` · ${l.note_ops}` : ''}`), '',
    order.ops_notes ? `Note dell'Area Operations: ${order.ops_notes}` : null,
    'Quando la merce esce verso il destinatario registra l\'uscita in Ordini e Magazzino › Magazzino TD › Ordini da evadere: la giacenza scala in quel momento.'].filter((x) => x !== null).join('\n');
  const out = await sendMail({ kind: 'ORDINE_MAGAZZINO_TD', refKey: ripeti ? `TD:${order.id}:${Date.now()}` : `TD:${order.id}`, to, strutturaId: order.struttura_id, sentBy: userId,
    subject: `Ordine ${order.number}${order.urgent ? ' URGENTE' : ''} · Magazzino TD · ${dove}`, title: `Ordine ${order.number} per il Magazzino TD`, body,
    attachment: pdf ? { filename: `${order.number}.pdf`, content: pdf } : null });
  if (out.status === 'INVIATA') await q('UPDATE orders SET td_email_at=now() WHERE id=$1', [order.id]);
  if (out.status !== 'DUPLICATA') await event(order.id, userId, out.status === 'INVIATA' ? `Ordine inviato al Magazzino TD (${to})` : `Invio al Magazzino TD non riuscito (${out.error || out.status}): l'ordine resta in "Ordini da evadere"`, { to, status: out.status });
  return { ...out, to };
}

/** Articoli interni con giacenza, confezioni impegnate dagli ordini TD approvati e non ancora usciti, sotto scorta. */
export async function giacenzeTd() {
  return many(`SELECT a.id, a.code, a.name, a.category_code, c.name AS category_name, a.unit, a.pack_size, a.pack_label, a.min_stock_packs, a.active,
      a.visible_all, a.visible_sedi, a.visible_poli, a.visible_lab, a.visible_service,
      coalesce((SELECT sum(m.qty) FROM td_stock_movements m WHERE m.article_id=a.id),0)::int AS giacenza,
      coalesce((SELECT sum(l.qty_approved) FROM order_lines l JOIN orders o ON o.id=l.order_id WHERE l.article_id=a.id AND o.channel='TD' AND o.status IN ('APPROVATO','PRESO_IN_CARICO')),0)::int AS impegnate,
      (SELECT max(m.created_at) FROM td_stock_movements m WHERE m.article_id=a.id) AS ultimo_movimento,
      coalesce((SELECT json_agg(json_build_object('lot', x.lot, 'expiry', x.expiry, 'qty', x.qty) ORDER BY x.expiry NULLS LAST, x.lot)
                  FROM (SELECT m.lot, m.expiry::text AS expiry, sum(m.qty)::int AS qty FROM td_stock_movements m
                         WHERE m.article_id=a.id AND (m.lot IS NOT NULL OR m.expiry IS NOT NULL) GROUP BY m.lot, m.expiry HAVING sum(m.qty) > 0) x), '[]'::json) AS lotti
    FROM articles a JOIN categories c ON c.code=a.category_code WHERE a.source='TD' ORDER BY a.active DESC, a.name`);
}

/**
 * v0.99.83 · Lotti in giacenza di un articolo, dal più vicino alla scadenza (FEFO): [{ lot, expiry, qty }]. Il saldo di un lotto è la
 * somma dei suoi movimenti (carichi meno uscite). c = client della transazione.
 */
export async function lottiTd(c, articleId) {
  return (await c.query(`SELECT m.lot, m.expiry::text AS expiry, sum(m.qty)::int AS qty FROM td_stock_movements m
     WHERE m.article_id=$1 AND (m.lot IS NOT NULL OR m.expiry IS NOT NULL) GROUP BY m.lot, m.expiry HAVING sum(m.qty) > 0 ORDER BY m.expiry NULLS LAST, m.lot`, [articleId])).rows;
}
/** Regola pura: divide n confezioni sui lotti in giacenza, prima quelli che scadono prima; ciò che resta esce senza lotto. */
export function dividiPerLotto(n, lotti) {
  const out = []; let resto = n;
  for (const l of lotti) { if (resto <= 0) break; const k = Math.min(resto, l.qty); if (k > 0) { out.push({ lot: l.lot, expiry: l.expiry, qty: k }); l.qty -= k; resto -= k; } }
  if (resto > 0) out.push({ lot: null, expiry: null, qty: resto });
  return out;
}

/** Carico (qty > 0) o rettifica (qty con segno, nota obbligatoria). La giacenza non scende mai sotto zero. */
export async function registraMovimento({ article_id, kind, qty, lot = null, expiry = null, note = null }, userId = null) {
  const n = Math.round(Number(qty));
  if (!['CARICO', 'RETTIFICA'].includes(kind)) throw bad('Movimento non valido');
  if (!n) throw bad('Quantità obbligatoria');
  if (kind === 'CARICO' && n < 0) throw bad('Il carico è una quantità positiva: per togliere usa la rettifica');
  if (kind === 'RETTIFICA' && !String(note || '').trim()) throw bad('La rettifica vuole il motivo');
  return tx(async (c) => {
    const a = (await c.query(`SELECT id, name FROM articles WHERE id=$1 AND source='TD' FOR UPDATE`, [article_id])).rows[0];
    if (!a) throw bad('Articolo del Magazzino TD inesistente');
    const g = Number((await c.query('SELECT coalesce(sum(qty),0)::int AS g FROM td_stock_movements WHERE article_id=$1', [a.id])).rows[0].g);
    if (g + n < 0) throw bad(`Giacenza insufficiente: ${a.name} ha ${g} confezioni`);
    const row = (await c.query(`INSERT INTO td_stock_movements (article_id, kind, qty, lot, expiry, note, user_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [a.id, kind, n, lot || null, expiry || null, note || null, userId])).rows[0];
    return { id: row.id, giacenza: g + n };
  });
}

/** Ordini del Magazzino TD da evadere (approvati, non ancora usciti) e usciti in attesa di consegna, con le righe e la giacenza. */
export async function ordiniTd() {
  const rows = await many(`SELECT o.id, o.number, o.status, o.urgent, o.urgent_reason, o.approved_at, o.shipped_at, o.td_email_at, o.parent_order_id, o.ops_notes, po.number AS parent_number,
      s.name || coalesce(' · ' || ds.name, '') AS struttura_label, coalesce(ds.city, s.city) AS city
    FROM orders o JOIN strutture_v s ON s.id=o.struttura_id LEFT JOIN public.sites ds ON ds.id=o.delivery_site_id LEFT JOIN orders po ON po.id=o.parent_order_id
   WHERE o.channel='TD' AND o.status IN ('APPROVATO','PRESO_IN_CARICO','SPEDITO') ORDER BY (o.status='SPEDITO'), o.urgent DESC, o.approved_at`);
  for (const o of rows) {
    o.lines = await righeOrdine(o.id);
    o.ddt = await one('SELECT id, number, issued_at, colli, carrier, carrier_email, carrier_email_at, carrier_email_status FROM ddt WHERE order_id=$1 ORDER BY id DESC LIMIT 1', [o.id]);
  }
  return rows;
}

/**
 * Uscita della merce verso il destinatario: scala la giacenza delle quantità uscite (per riga, al massimo l'approvato e la giacenza) e
 * porta l'ordine a SPEDITO. lines: [{ line_id, qty }]; senza lines escono le quantità approvate. Una riga può uscire in parte o a zero:
 * resta scritto nell'evento, la parte non uscita non viene più evasa da questo ordine.
 */
export async function registraUscita(orderId, { lines = null, ddt = null, note = null, userId = null, actor = 'Magazzino TD', trasporto = null } = {}) {
  const esito = await tx(async (c) => {
    const o = (await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0];
    if (!o) throw notFound();
    if (o.channel !== 'TD') throw bad('L\'uscita si registra solo per gli ordini del Magazzino TD');
    if (!['APPROVATO', 'PRESO_IN_CARICO'].includes(o.status)) throw bad(`Ordine ${o.status}: l'uscita si registra una sola volta, su un ordine approvato`);
    const righe = (await c.query(`SELECT l.id, l.article_id, coalesce(l.qty_approved,0)::int AS qty_approved, a.name, a.code, a.pack_label, a.unit, a.pack_size FROM order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=$1 ORDER BY l.article_id FOR UPDATE OF a`, [orderId])).rows;
    const chiesto = new Map((lines || []).map((l) => [Number(l.line_id), Math.max(0, Math.round(Number(l.qty) || 0))]));
    const perArticolo = new Map(); const uscite = []; const parziali = [];
    for (const l of righe) {
      const n = lines ? (chiesto.get(l.id) ?? 0) : l.qty_approved;
      if (n > l.qty_approved) throw bad(`${l.name}: escono ${n} confezioni ma ne sono approvate ${l.qty_approved}`);
      if (n < l.qty_approved) parziali.push(`${l.name} ${n} di ${l.qty_approved}`);
      if (!n) continue;
      perArticolo.set(l.article_id, (perArticolo.get(l.article_id) || 0) + n); uscite.push({ ...l, n });
    }
    if (!uscite.length) throw bad('Nessuna confezione in uscita: indica le quantità che escono');
    for (const [aid, n] of perArticolo) {
      const g = Number((await c.query('SELECT coalesce(sum(qty),0)::int AS g FROM td_stock_movements WHERE article_id=$1', [aid])).rows[0].g);
      if (n > g) throw bad(`Giacenza insufficiente: ${uscite.find((u) => u.article_id === aid).name} ha ${g} confezioni, ne escono ${n}. Carica la merce o riduci la quantità`);
    }
    // v0.99.83 · l'uscita scala i lotti dal più vicino alla scadenza: un movimento per lotto, così il DDT e il carico in sede li riportano
    const saldi = new Map(); const righeDdt = [];
    for (const u of uscite) {
      if (!saldi.has(u.article_id)) saldi.set(u.article_id, await lottiTd(c, u.article_id));
      const parti = dividiPerLotto(u.n, saldi.get(u.article_id));
      for (const p of parti) await c.query(`INSERT INTO td_stock_movements (article_id, kind, qty, order_id, line_id, lot, expiry, note, user_id) VALUES ($1,'USCITA',$2,$3,$4,$5,$6,$7,$8)`, [u.article_id, -p.qty, orderId, u.id, p.lot, p.expiry, note || `Ordine ${o.number}`, userId]);
      righeDdt.push({ code: u.code, name: u.name, pack_label: u.pack_label, unit: u.unit, pack_size: u.pack_size, qty: u.n, lots: parti.filter((p) => p.lot || p.expiry) });
    }
    // DDT: obbligatorio per la merce che viaggia. Numero progressivo dell'anno, nella stessa transazione dell'uscita
    const doc = await creaDdt(c, o, { righe: righeDdt, trasporto, userId, actor });
    return { confezioni: uscite.reduce((s, u) => s + u.n, 0), parziali, ddt: doc };
  });
  const o = await one('SELECT * FROM orders WHERE id=$1', [orderId]);
  await markShipped(o, { ddt: esito.ddt.number, userId, actor, label: `Uscita dal Magazzino TD verso il destinatario: ${esito.confezioni} confezioni, giacenza scalata · DDT ${esito.ddt.number}${ddt ? ` (rif. ${ddt})` : ''}${esito.parziali.length ? ` · uscita parziale: ${esito.parziali.join(', ')}` : ''}`, data: { confezioni: esito.confezioni, parziali: esito.parziali, ddt_id: esito.ddt.id } });
  // PDF e trasmissione al vettore fuori dalla transazione: se l'email non parte il DDT resta emesso e si rimanda dalla pagina
  let invio = { status: 'NON_INVIATA' };
  try { await pdfDdt(esito.ddt.id); invio = await trasmettiDdt(esito.ddt.id, { userId }); } catch (e) { invio = { status: 'FALLITA', error: e.message }; console.warn('[orders] DDT', esito.ddt.number, e.message); }
  return { status: 'SPEDITO', ...esito, ddt: { id: esito.ddt.id, number: esito.ddt.number, vettore: invio.status, vettore_errore: invio.error || null, vettore_email: invio.to || null } };
}

/** Righe di consegna di un ordine TD dalle uscite registrate (per markDelivered): [{ codiceArticolo, confezioni }]. */
export async function righeUscite(orderId) {
  return (await many(`SELECT a.code, m.lot, m.expiry::text AS expiry, -sum(m.qty)::int AS n FROM td_stock_movements m JOIN articles a ON a.id=m.article_id WHERE m.order_id=$1 AND m.kind='USCITA' GROUP BY a.code, m.lot, m.expiry HAVING -sum(m.qty) > 0 ORDER BY a.code, m.expiry NULLS LAST`, [orderId]))
    .map((x) => ({ codiceArticolo: x.code, confezioni: x.n, lotto: x.lot, scadenza: x.expiry }));
}

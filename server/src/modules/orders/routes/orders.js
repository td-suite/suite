import { Router } from 'express';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { ah, bad, forbidden, notFound, audit, parse, itDate } from '../lib/util.js';
import { requireRole, isOps, Params, assertStruttura, OPS_ROLES } from '../lib/access.js';
import { nextOrderNumber, orderLines, enrichLines, assertStatus, ARTICLE_COLS, companyInfo } from '../lib/orders.js';
import { emailOrder, pushOrderToSilva, anteprimaSilva, statoOrdineSilva } from '../lib/silva.js';
import { ORDER_COLS, ORDER_JOINS as JOINS, event, markPicked, markShipped, markDelivered, markStored } from '../lib/orderflow.js';
import { buildOrderPdf } from '../pdf/order.js';
import { sendMail, opsEmails } from '../lib/mailer.js';
import { dividiPerMagazzino, avvisaMagazzinoTd } from '../lib/magazzinoTd.js';
import { inviaOrdineAmazon } from '../lib/amazonBusiness.js';
import { risolviPunto, opzioniPunto, puntoById, puntiAttivi } from '../lib/punti.js';

const r = Router();
const opt = (s) => s.optional().nullable().transform((v) => (v === '' ? null : v));
const lineSchema = z.array(z.object({ article_id: z.coerce.number().int(), qty: z.coerce.number().int().min(0).max(9999), note: opt(z.string().max(300)) })).max(200);
const headSchema = { notes: opt(z.string().max(1000)), urgent: z.boolean().optional(), urgent_reason: opt(z.string().max(300)), client_ref: opt(z.string().max(60)), delivery_site_id: z.coerce.number().int().positive().optional().nullable() };

// Il punto di consegna si cambia fino alla trasmissione a Silva: l'Area Operations in bozza, inviato e approvato non ancora ricevuto da
// Silva (né in coda dopo un esito incerto, né immutable_order); la struttura solo in bozza. Dopo la ricevuta di Silva è immutabile.
const SILVA_BLOCCA_PUNTO = ['INVIATO', 'IN_CODA'];
export function puntoModificabile(user, o) {
  if (isOps(user)) {
    if (['BOZZA', 'INVIATO'].includes(o.status)) return true;
    return o.status === 'APPROVATO' && !SILVA_BLOCCA_PUNTO.includes(o.silva_send_status) && o.silva_error_code !== 'immutable_order';
  }
  return o.status === 'BOZZA' && o.struttura_id === user.struttura_id;
}

async function loadOrder(req, id) {
  const o = await one(`SELECT ${ORDER_COLS} ${JOINS} WHERE o.id=$1`, [id]);
  if (!o) throw notFound('Ordine non trovato');
  if (!isOps(req.user) && o.struttura_id !== req.user.struttura_id) throw forbidden('Ordine non autorizzato');
  return o;
}
async function saveLines(client, orderId, lines) {
  await client.query('DELETE FROM order_lines WHERE order_id=$1', [orderId]);
  const ids = [...new Set(lines.map((l) => l.article_id))];
  const arts = (await client.query('SELECT id, active FROM articles WHERE id = ANY($1)', [ids])).rows;
  for (const l of lines) {
    if (!l.qty) continue;
    const a = arts.find((x) => x.id === l.article_id);
    if (!a || !a.active) throw bad(`Articolo ${l.article_id} non disponibile`);
    await client.query('INSERT INTO order_lines (order_id, article_id, qty_requested, note_client) VALUES ($1,$2,$3,$4)', [orderId, l.article_id, l.qty, l.note || null]);
  }
}
async function fullDetail(req, id) {
  const o = await loadOrder(req, id);
  o.lines = await orderLines(id);
  o.events = await many('SELECT e.*, u.full_name FROM order_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.order_id=$1 ORDER BY e.at', [id]);
  o.packages = await many(`SELECT p.id, p.line_id, p.article_id, p.seq, p.status, p.barcode, p.lot, p.expiry, p.received_at, p.used_at, a.code AS article_code, a.name AS article_name, a.pack_label, a.color, a.gtin
    FROM packages p JOIN articles a ON a.id=p.article_id WHERE p.order_id=$1 ORDER BY a.sort, p.seq`, [id]);
  o.issues = await many('SELECT i.*, u.full_name AS opened_by_name, c.full_name AS closed_by_name FROM issues i LEFT JOIN users u ON u.id=i.opened_by LEFT JOIN users c ON c.id=i.closed_by WHERE i.order_id=$1 ORDER BY i.opened_at', [id]);
  o.struttura = await one('SELECT * FROM strutture_v WHERE id=$1', [o.struttura_id]);
  // punto di consegna (v0.68.3): il punto scelto, i punti attivi della Legal entity e se si può ancora cambiare
  o.punto_consegna = o.delivery_site_id ? await puntoById(o.delivery_site_id) : null;
  const opz = o.struttura?.origin === 'ORG' ? await opzioniPunto(req.user, o.struttura_id, isOps(req.user)) : { punti: [], totale: 0, obbligatorio: false, preselezionato: null };
  o.punti_consegna = opz.punti;
  o.punto_obbligatorio = opz.totale >= 2;
  o.punto_mancante = !o.delivery_site_id && opz.totale >= 2 && !['ANNULLATO', 'CHIUSO'].includes(o.status);
  o.punto_modificabile = opz.totale > 0 && puntoModificabile(req.user, o);
  return o;
}

// Punti di consegna di una struttura per il form "Consegnare a" del nuovo ordine: punti attivi della Legal entity (nel perimetro
// dell'utente), obbligatorietà con 2 o più punti, preselezione con uno solo. Sedi TD: elenco vuoto.
r.get('/punti-consegna', ah(async (req, res) => {
  const sid = isOps(req.user) ? Number(req.query.struttura_id) || 0 : req.user.struttura_id;
  if (!sid) return res.json({ punti: [], totale: 0, obbligatorio: false, preselezionato: null });
  const s = await assertStruttura(req.user, sid);
  res.json(s.origin === 'ORG' ? await opzioniPunto(req.user, s.id, isOps(req.user)) : { punti: [], totale: 0, obbligatorio: false, preselezionato: null });
}));

// ---------------- Elenco e dettaglio ----------------
r.get('/', ah(async (req, res) => {
  const P = new Params();
  const where = [isOps(req.user) ? 'TRUE' : `o.struttura_id=${P.add(req.user.struttura_id)}`];
  if (req.query.status) where.push(`o.status = ANY(${P.add(String(req.query.status).split(','))}::text[])`);
  if (req.query.kind) where.push(`o.kind=${P.add(req.query.kind)}`);
  if (['SILVA', 'TD', 'AMAZON'].includes(req.query.channel)) where.push(`o.channel=${P.add(req.query.channel)}`);   // v0.99.14: canale di evasione
  // v0.99.75 · ricerca del singolo articolo: ordini con almeno una riga il cui articolo corrisponde (nome, codice, codice Silva,
  // codice del fornitore, GTIN, ASIN). Ogni parola deve comparire; le righe trovate tornano in "articoli_trovati".
  const parole = String(req.query.articolo || '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  let trovati = 'NULL::json';
  if (parole.length) {
    const testo = `lower(concat_ws(' ', a.name, a.code, a.silva_code, a.supplier_code, a.gtin, a.asin))`;
    const cond = parole.map((w) => `${testo} LIKE ${P.add(`%${w.replace(/[\\%_]/g, '\\$&')}%`)}`).join(' AND ');
    where.push(`EXISTS (SELECT 1 FROM order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=o.id AND ${cond})`);
    trovati = `(SELECT json_agg(json_build_object('article_id', a.id, 'code', a.code, 'name', a.name, 'richieste', l.qty_requested, 'approvate', l.qty_approved, 'ricevute', l.qty_received) ORDER BY a.name)
      FROM order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=o.id AND ${cond})`;
  }
  if (req.query.struttura_id) where.push(`o.struttura_id=${P.add(Number(req.query.struttura_id))}`);
  // filtro per punto di consegna (archivio ordini): id del punto, oppure "nessuno" = ordini della Legal entity senza punto indicato
  if (req.query.delivery_site_id === 'nessuno') where.push('o.delivery_site_id IS NULL');
  else if (req.query.delivery_site_id) where.push(`o.delivery_site_id=${P.add(Number(req.query.delivery_site_id))}`);
  if (req.query.month) where.push(`to_char(o.created_at AT TIME ZONE 'Europe/Rome', 'YYYY-MM')=${P.add(req.query.month)}`);
  const rows = await many(`SELECT ${ORDER_COLS}, ${trovati} AS articoli_trovati ${JOINS} WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC LIMIT 500`, P.values);
  res.json(rows.map(({ pdf, silva_payload, ...o }) => o));
}));

r.get('/:id', ah(async (req, res) => {
  const o = await fullDetail(req, req.params.id);
  delete o.pdf;
  res.json(o);
}));

// ---------------- Creazione (carrello) ----------------
r.post('/', ah(async (req, res) => {
  const d = parse(z.object({ struttura_id: opt(z.coerce.number().int()), lines: lineSchema, submit: z.boolean().optional(), ...headSchema }), req.body);
  const strutturaId = isOps(req.user) ? d.struttura_id : req.user.struttura_id;
  const { id } = await creaOrdine(req, { ...d, strutturaId });
  if (d.submit) await submit(req, id);
  res.status(201).json({ id });
}));

// Creazione di un ordine in BOZZA per una struttura (carrello e Dotazione di avvio, routes/dotazione.js): controlli di
// perimetro, numerazione, righe con articoli attivi, evento e audit. Ritorna { id, number }.
// delivery_site_id: punto di consegna della Legal entity (obbligatorio con 2 o più sedi service attive, preselezionato con una);
// puntoRichiesto = false per la Dotazione di avvio (il punto si indica all'approvazione).
export async function creaOrdine(req, { strutturaId, lines, notes = null, urgent = false, urgent_reason = null, client_ref = null, eventLabel = 'Creato', delivery_site_id = null, puntoRichiesto = true }) {
  if (!strutturaId) throw bad('Sede obbligatoria');
  const s = await assertStruttura(req.user, strutturaId);
  if (!s.active) throw bad('Sede disattivata');
  if (urgent && !urgent_reason) throw bad('Motivare la richiesta urgente');
  if (!lines.some((l) => l.qty > 0)) throw bad('Il carrello è vuoto');
  const punto = await risolviPunto(req.user, s, delivery_site_id, { ops: isOps(req.user), richiesto: puntoRichiesto });
  const origin = isOps(req.user) ? 'OPERATIONS' : 'CLIENTE';
  const out = await tx(async (c) => {
    const number = await nextOrderNumber(c);
    const row = await c.query(`INSERT INTO orders (number, struttura_id, kind, origin, status, urgent, urgent_reason, notes, client_ref, requested_by, delivery_site_id)
      VALUES ($1,$2,$3,$4,'BOZZA',$5,$6,$7,$8,$9,$10) RETURNING id`, [number, s.id, s.kind, origin, Boolean(urgent), urgent_reason, notes, client_ref, req.user.id, punto]);
    await saveLines(c, row.rows[0].id, lines);
    return { id: row.rows[0].id, number };
  });
  const p = punto ? await puntoById(punto) : null;
  await event(out.id, req.user.id, p ? `${eventLabel} · consegna a ${p.name}` : eventLabel, p ? { delivery_site_id: p.id } : undefined);
  await audit(req, 'ORDER_CREATE', 'order', out.id, { struttura: s.code, lines: lines.length, delivery_site_id: punto });
  return out;
}

r.put('/:id', ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  assertStatus(o, 'BOZZA');
  const d = parse(z.object({ lines: lineSchema, ...headSchema }), req.body);
  if (d.urgent && !d.urgent_reason) throw bad('Motivare la richiesta urgente');
  // punto di consegna: se indicato si valida; se assente resta quello dell'ordine
  const punto = d.delivery_site_id ? await risolviPunto(req.user, o.struttura || await one('SELECT * FROM strutture_v WHERE id=$1', [o.struttura_id]), d.delivery_site_id, { ops: isOps(req.user) }) : o.delivery_site_id;
  await tx(async (c) => {
    await c.query('UPDATE orders SET urgent=$2, urgent_reason=$3, notes=$4, client_ref=$5, delivery_site_id=$6, updated_at=now() WHERE id=$1', [o.id, Boolean(d.urgent), d.urgent_reason, d.notes, d.client_ref, punto]);
    await saveLines(c, o.id, d.lines);
  });
  res.json({ ok: true });
}));

async function submit(req, id) {
  const o = await loadOrder(req, id);
  assertStatus(o, 'BOZZA');
  const n = await one('SELECT count(*)::int AS n FROM order_lines WHERE order_id=$1 AND qty_requested>0', [id]);
  if (!n.n) throw bad('Nessuna riga con quantità');
  const { months } = await enrichLines(id, o.struttura_id, o.kind);
  await q('UPDATE orders SET status=$2, submitted_at=now(), updated_at=now() WHERE id=$1', [id, 'INVIATO']);
  await event(id, req.user.id, 'Inviato a Toscana Diagnostica', { production_months: months });
  await audit(req, 'ORDER_SUBMIT', 'order', id);
  const to = await opsEmails();
  if (to.length) await sendMail({ kind: 'NUOVO_ORDINE', refKey: `NUOVO:${id}`, to, strutturaId: o.struttura_id, subject: `Nuovo ordine ${o.number}${o.urgent ? ' URGENTE' : ''} · ${o.struttura_label || o.struttura_name}`, title: `Ordine ${o.number} da verificare`,
    body: `${o.struttura_label || o.struttura_name} ha inviato l'ordine ${o.number}${o.urgent ? ' con richiesta di urgenza: ' + (o.urgent_reason || '') : ''}.\n\nVerificalo in Orders Management: confronto con la produzione media e quantità da approvare.` });
}
r.post('/:id/submit', ah(async (req, res) => { await submit(req, req.params.id); res.json({ ok: true }); }));

// ---------------- Verifica e approvazione (Area Operations) ----------------
r.post('/:id/refresh-production', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  assertStatus(o, 'INVIATO', 'BOZZA');
  const info = await enrichLines(o.id, o.struttura_id, o.kind);
  res.json(info);
}));

r.post('/:id/verify', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  assertStatus(o, 'INVIATO', 'BOZZA');
  const d = parse(z.object({ lines: z.array(z.object({ id: z.coerce.number().int(), qty_approved: z.coerce.number().int().min(0).max(9999), note_ops: opt(z.string().max(300)) })), ops_notes: opt(z.string().max(1000)), approve: z.boolean().optional() }), req.body);
  await tx(async (c) => {
    for (const l of d.lines) await c.query('UPDATE order_lines SET qty_approved=$2, note_ops=$3 WHERE id=$1 AND order_id=$4', [l.id, l.qty_approved, l.note_ops, o.id]);
    await c.query('UPDATE orders SET ops_notes=$2, updated_at=now() WHERE id=$1', [o.id, d.ops_notes]);
  });
  await audit(req, 'ORDER_VERIFY', 'order', o.id, { lines: d.lines.length });
  if (d.approve) return res.json(await approve(req, o.id));
  res.json({ ok: true });
}));

async function approve(req, id) {
  const o = await loadOrder(req, id);
  assertStatus(o, 'INVIATO', 'BOZZA');
  const n = await one('SELECT coalesce(sum(coalesce(qty_approved, qty_requested)),0)::int AS n FROM order_lines WHERE order_id=$1', [id]);
  if (!n.n) throw bad('Nessuna quantità approvata: annulla l\'ordine invece di approvarlo');
  // punto di consegna: con 2 o più sedi service attive Ops lo indica prima di approvare (ordini creati prima della 0.68.3 compresi);
  // con una sola sede si usa quella
  if (!o.delivery_site_id) {
    const punti = await puntiAttivi(o.struttura_id);
    if (punti.length >= 2) throw bad(`Indica il punto di consegna prima di approvare: ${o.struttura_name} ha ${punti.length} sedi service attive (${punti.map((p) => p.name).join(', ')})`);
    if (punti.length === 1) {
      await q('UPDATE orders SET delivery_site_id=$2 WHERE id=$1', [id, punti[0].id]);
      await event(id, req.user.id, `Punto di consegna: ${punti[0].name} (unica sede service attiva)`, { delivery_site_id: punti[0].id });
    }
  }
  if (o.kind === 'LAB' && o.status === 'BOZZA') await enrichLines(id, o.struttura_id, o.kind);
  await tx(async (c) => {
    await c.query("UPDATE order_lines SET qty_approved = coalesce(qty_approved, qty_requested) WHERE order_id=$1", [id]);
    await c.query("UPDATE orders SET status='APPROVATO', approved_by=$2, approved_at=now(), submitted_at=coalesce(submitted_at, now()), updated_at=now() WHERE id=$1", [id, req.user.id]);
  });
  await event(id, req.user.id, 'Approvato dall\'Area Operations: in attesa del magazzino', { packs: n.n });
  await audit(req, 'ORDER_APPROVE', 'order', id);
  // v0.99.14 · Magazzino TD: gli articoli interni non vanno a Silva. Ordine tutto interno → canale TD; ordine misto → si divide e le
  // righe interne passano all'ordine figlio <numero>-TD. La parte Silva prosegue come sempre.
  const div = await dividiPerMagazzino(id, req.user.id);
  // fase 3: trasmissione a Silva all'approvazione (regola del CEO) se l'automatismo è attivo nel connettore (chiave, push_orders e primo
  // invio concordato confermato); altrimenti resta "da trasmettere" con il pulsante nel dettaglio. Errori ritentabili: job orders:silva-push
  if (div.canale === 'SILVA') pushOrderToSilva(id, { actor: req.user.full_name }).catch((e) => console.warn('[orders] trasmissione Silva:', e.message));
  // v0.99.75 · Amazon Business: l'ordine (questo, o il figlio <numero>-AMZ) parte verso la Ordering API solo con l'invio automatico acceso
  // nel connettore; altrimenti resta "da inviare" con il pulsante nel dettaglio. Mai bloccante per l'approvazione.
  const amzId = div.canale === 'AMAZON' ? id : div.figlio_amazon?.id;
  if (amzId) inviaOrdineAmazon(amzId, { actor: req.user.full_name, userId: req.user.id }).catch((e) => console.warn('[orders] invio Amazon Business:', e.message));
  // PDF archiviato sull'ordine e inviato alla struttura
  const company = await companyInfo();
  const cats = await many('SELECT code, name FROM categories');
  const pdfDi = async (oid) => {
    const f = await fullDetail(req, oid);
    const lines = f.lines.map((l) => ({ ...l, category_name: cats.find((c) => c.code === l.category_code)?.name }));
    const doc = await buildOrderPdf({ order: f, struttura: f.struttura, lines, company, packages: [], events: f.events });
    await q('UPDATE orders SET pdf=$2 WHERE id=$1', [oid, doc]);
    return { full: f, pdf: doc };
  };
  const { full, pdf } = await pdfDi(id);
  if (full.struttura.email) await sendMail({ kind: 'ORDINE_APPROVATO', refKey: `APPROVATO:${id}`, to: full.struttura.email, strutturaId: o.struttura_id, subject: `Ordine ${o.number} approvato${full.delivery_site_name ? ` · ${full.delivery_site_name}` : ''}`, title: `Ordine ${o.number} approvato`,
    body: `L'ordine ${o.number} (${full.struttura_label}) è stato approvato da Toscana Diagnostica ed è in preparazione presso il magazzino.${full.punto_consegna ? ` Consegna a ${full.punto_consegna.name}, ${[full.punto_consegna.address, [full.punto_consegna.zip, full.punto_consegna.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}.` : ''} ${div.figlio ? ` Gli articoli del magazzino interno di Toscana Diagnostica viaggiano con l'ordine ${div.figlio.number}.` : ''} Riceverete un avviso alla consegna.`, attachment: { filename: `${o.number}.pdf`, content: pdf } });
  // l'ordine del Magazzino TD (questo, o il figlio della divisione) parte per email verso il magazzino interno
  const tdId = div.canale === 'TD' ? id : div.figlio?.id;
  if (tdId) { const t = tdId === id ? { full, pdf } : await pdfDi(tdId); await avvisaMagazzinoTd(t.full, { pdf: t.pdf, userId: req.user.id }); }
  return { ok: true, status: 'APPROVATO', canale: div.canale, ordine_td: div.figlio, ordine_amazon: div.figlio_amazon || null };
}
r.post('/:id/approve', requireRole(...OPS_ROLES), ah(async (req, res) => res.json(await approve(req, req.params.id))));

// Cambio del punto di consegna: Ops fino alla trasmissione a Silva (anche dopo l'approvazione, se Silva non ha ancora ricevuto l'ordine),
// la struttura in bozza. Dopo la ricevuta di Silva (o con un invio dall'esito incerto in coda) l'ordine è immutabile.
r.put('/:id/punto-consegna', ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  const d = parse(z.object({ delivery_site_id: z.coerce.number().int().positive() }), req.body || {});
  if (!puntoModificabile(req.user, o)) {
    if (o.silva_send_status === 'INVIATO') throw bad(`L'ordine ${o.number} è già presso Silva: il punto di consegna non si cambia più (ordine immutabile)`);
    if (o.silva_send_status === 'IN_CODA') throw bad(`L'ordine ${o.number} ha un invio a Silva dall'esito incerto: il punto di consegna non si cambia (Silva potrebbe averlo già acquisito)`);
    throw bad(isOps(req.user) ? `Ordine ${o.status}: il punto di consegna si cambia fino alla trasmissione a Silva` : 'Il punto di consegna si cambia solo in bozza: dopo l\'invio lo cambia l\'Area Operations');
  }
  const s = await one('SELECT * FROM strutture_v WHERE id=$1', [o.struttura_id]);
  const punto = await risolviPunto(req.user, s, d.delivery_site_id, { ops: isOps(req.user) });
  if (punto === o.delivery_site_id) return res.json({ ok: true, invariato: true });
  const prima = o.delivery_site_id ? await puntoById(o.delivery_site_id) : null;
  const dopo = await puntoById(punto);
  await q('UPDATE orders SET delivery_site_id=$2, updated_at=now() WHERE id=$1', [o.id, punto]);
  // un ordine bloccato per il punto (o per la destinazione del punto precedente) si ricontrolla alla prossima trasmissione
  if (o.silva_send_status === 'BLOCCATO' || o.silva_send_status === 'ERRORE_DATI') await q("UPDATE orders SET silva_send_status=CASE WHEN silva_send_status='BLOCCATO' THEN NULL ELSE silva_send_status END, silva_problemi=NULL WHERE id=$1", [o.id]);
  await event(o.id, req.user.id, prima ? `Punto di consegna cambiato: da ${prima.name} a ${dopo.name}` : `Punto di consegna indicato: ${dopo.name}`, { da: prima?.id || null, a: punto });
  await audit(req, 'ORDER_PUNTO_CONSEGNA', 'order', o.id, { da: prima?.id || null, a: punto });
  // il PDF archiviato all'approvazione riporta il punto: si rigenera
  if (o.pdf || o.status === 'APPROVATO') {
    const full = await fullDetail(req, o.id);
    const company = await companyInfo();
    const cats = await many('SELECT code, name FROM categories');
    const lines = full.lines.map((l) => ({ ...l, category_name: cats.find((c) => c.code === l.category_code)?.name }));
    await q('UPDATE orders SET pdf=$2 WHERE id=$1', [o.id, await buildOrderPdf({ order: full, struttura: full.struttura, lines, company, packages: [], events: full.events })]);
  }
  res.json({ ok: true, delivery_site_id: punto });
}));

// Fase 3: trasmissione a Silva su richiesta dell'Area Operations (Guida tecnica API ordini v1). Finché il primo invio concordato con
// Silva non è confermato nel connettore serve { conferma: true }: la POST crea un ordine reale in preparazione presso Silva.
r.get('/:id/silva', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  res.json(await anteprimaSilva(o.id));
}));
r.post('/:id/silva-push', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  const d = parse(z.object({ conferma: z.boolean().optional() }), req.body || {});
  const out = await pushOrderToSilva(o.id, { actor: req.user.full_name, manuale: true, conferma: Boolean(d.conferma) });
  await audit(req, 'ORDER_SILVA_PUSH', 'order', o.id, { conferma: Boolean(d.conferma), ok: out.ok, stato: out.stato || null, status: out.status || null, riferimento: out.riferimento || null, message: out.message || out.skipped || null });
  res.json(out);
}));
// Stato presso Silva (GET /api/v1/ordini/{numero}/stato) su richiesta: "Aggiorna stato da Silva"
r.post('/:id/silva-stato', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  const out = await statoOrdineSilva(o.id);
  await audit(req, 'ORDER_SILVA_STATO', 'order', o.id, out);
  res.json(out);
}));
// Ripiego quando il fornitore non legge le API: ordine PDF via email alla casella del magazzino
async function emailToSupplier(req, id) {
  const o = await fullDetail(req, id);
  assertStatus(o, 'APPROVATO', 'PRESO_IN_CARICO');
  if (o.channel === 'TD') throw bad('Ordine del Magazzino TD: non va al fornitore, si reinvia dal Magazzino TD');
  const company = await companyInfo();
  const cats = await many('SELECT code, name FROM categories');
  const lines = o.lines.map((l) => ({ ...l, category_name: cats.find((c) => c.code === l.category_code)?.name }));
  const pdf = o.pdf || await buildOrderPdf({ order: o, struttura: o.struttura, lines, company, packages: [], events: o.events });
  const r2 = await emailOrder({ order: o, struttura: o.struttura, lines, pdf });
  await event(id, req.user.id, r2.status === 'INVIATA' ? 'Ordine inviato via email al magazzino' : `Invio email al magazzino non riuscito (${r2.error || r2.status})`);
  await audit(req, 'ORDER_EMAIL_SUPPLIER', 'order', id, { status: r2.status });
  return { ok: r2.status === 'INVIATA', status: r2.status, error: r2.error };
}
r.post('/:id/email-supplier', requireRole(...OPS_ROLES), ah(async (req, res) => res.json(await emailToSupplier(req, req.params.id))));

// Fasi 3 e 4 registrate a mano dall'Area Operations (quando il fornitore non chiama le API)
r.post('/:id/picked', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const d = parse(z.object({ reference: opt(z.string().max(80)) }), req.body || {});
  const out = await markPicked(await loadOrder(req, req.params.id), { reference: d.reference, userId: req.user.id, actor: req.user.full_name });
  await audit(req, 'ORDER_PICKED', 'order', req.params.id, d); res.json(out);
}));
r.post('/:id/shipped', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const d = parse(z.object({ ddt: opt(z.string().max(80)) }), req.body || {});
  const out = await markShipped(await loadOrder(req, req.params.id), { ddt: d.ddt, userId: req.user.id, actor: req.user.full_name });
  await audit(req, 'ORDER_SHIPPED', 'order', req.params.id, d); res.json(out);
}));
// Fase 5, arrivo registrato dalla struttura ricevente (richiesta del CEO, 31/10/2026: "la struttura ricevente carica quanto effettivamente
// ricevuto"): se il magazzino non ha ancora segnato la consegna, la struttura (o Operations) la registra con le quantità approvate, poi
// legge le confezioni effettivamente arrivate. Stati ammessi: APPROVATO, PRESO_IN_CARICO, SPEDITO.
r.post('/:id/arrivato', ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  if (!canLoad(req, o)) throw forbidden();
  if (!['APPROVATO', 'PRESO_IN_CARICO', 'SPEDITO'].includes(o.status)) throw bad(`L'ordine è ${o.status}: la consegna si registra solo per ordini approvati, presi in carico o spediti`);
  const d = parse(z.object({ ddt: opt(z.string().max(80)) }), req.body || {});
  const out = await markDelivered(o, { ddt: d.ddt, userId: req.user.id, actor: `${req.user.full_name} (struttura ricevente)` });
  await audit(req, 'ORDER_DELIVERED', 'order', o.id, { ddt: d.ddt, by: 'struttura' }); res.json(out);
}));
r.post('/:id/delivered', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const d = parse(z.object({ ddt: opt(z.string().max(80)), lines: z.array(z.object({ article_code: z.string(), packs: z.coerce.number().int().min(0), lot: opt(z.string().max(60)), expiry: opt(z.string()) })).optional() }), req.body || {});
  const out = await markDelivered(await loadOrder(req, req.params.id), { ddt: d.ddt, lines: d.lines?.map((l) => ({ codiceArticolo: l.article_code, confezioni: l.packs, lotto: l.lot, scadenza: l.expiry })), userId: req.user.id, actor: req.user.full_name });
  await audit(req, 'ORDER_DELIVERED', 'order', req.params.id, { ddt: d.ddt }); res.json(out);
}));

// ---------------- Fase 5 · Carico nel magazzino interno (strutture TD): una riga per confezione, lettura o spunta ----------------
const canLoad = (req, o) => (isOps(req.user) || o.struttura_id === req.user.struttura_id) && o.kind !== 'CLIENTE';

// Lettura di un codice: confezione già nota (barcode comunicato dal fornitore), GTIN o codice articolo -> prossima confezione attesa
r.post('/:id/load-scan', ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  if (!canLoad(req, o)) throw forbidden();
  assertStatus(o, 'CONSEGNATO');
  const { code, lot, expiry } = parse(z.object({ code: z.string().min(1).max(120), lot: opt(z.string().max(60)), expiry: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)) }), req.body);
  const c = code.trim();
  let pk = await one("SELECT id FROM packages WHERE order_id=$1 AND status='ATTESO' AND barcode=$2 ORDER BY seq LIMIT 1", [o.id, c]);
  if (!pk) {
    const parsed = parseGs1(c);
    const art = await one(`SELECT a.id FROM articles a WHERE (a.gtin IS NOT NULL AND (a.gtin=$1 OR a.gtin=$2)) OR upper(a.code)=upper($1) OR upper(a.silva_code)=upper($1) LIMIT 1`, [c, parsed.gtin || '']);
    if (!art) throw bad(`Codice ${c} non riconosciuto: associa il codice a barre all'articolo nel catalogo oppure spunta la riga a mano`);
    pk = await one(`SELECT id FROM packages WHERE order_id=$1 AND article_id=$2 AND status='ATTESO' ORDER BY seq LIMIT 1`, [o.id, art.id]);
    if (!pk) throw bad('Tutte le confezioni di questo articolo risultano già caricate');
    const row = await one(`UPDATE packages SET status='RICEVUTO', barcode=coalesce(barcode,$2), lot=coalesce($3, lot), expiry=coalesce($4::date, expiry), received_at=now(), received_by=$5 WHERE id=$1 RETURNING *`, [pk.id, c, lot || parsed.lot || null, expiry || parsed.expiry || null, req.user.id]);
    return res.json(row);
  }
  res.json(await one(`UPDATE packages SET status='RICEVUTO', lot=coalesce($2, lot), expiry=coalesce($3::date, expiry), received_at=now(), received_by=$4 WHERE id=$1 RETURNING *`, [pk.id, lot || null, expiry || null, req.user.id]));
}));

r.post('/:id/load', ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  if (!canLoad(req, o)) throw forbidden();
  assertStatus(o, 'CONSEGNATO');
  const d = parse(z.object({ all: z.boolean().optional(), packages: z.array(z.object({ id: z.coerce.number().int(), received: z.boolean().default(true), lot: opt(z.string().max(60)), expiry: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)) })).optional() }), req.body);
  await tx(async (c) => {
    if (d.all) await c.query("UPDATE packages SET status='RICEVUTO', received_at=now(), received_by=$2 WHERE order_id=$1 AND status='ATTESO'", [o.id, req.user.id]);
    for (const p of d.packages || []) {
      if (p.received) await c.query(`UPDATE packages SET status='RICEVUTO', lot=coalesce($3, lot), expiry=coalesce($4::date, expiry), received_at=now(), received_by=$2 WHERE id=$1 AND order_id=$5 AND status IN ('ATTESO','RICEVUTO')`, [p.id, req.user.id, p.lot, p.expiry, o.id]);
      else await c.query("UPDATE packages SET status='ATTESO', received_at=NULL, received_by=NULL WHERE id=$1 AND order_id=$2 AND status='RICEVUTO'", [p.id, o.id]);
    }
  });
  res.json({ ok: true });
}));

r.post('/:id/load-confirm', ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  if (!canLoad(req, o)) throw forbidden();
  const d = parse(z.object({ note: opt(z.string().max(1000)) }), req.body || {});
  const out = await markStored(o, { userId: req.user.id, note: d.note });
  await audit(req, 'ORDER_STORED', 'order', o.id, out);
  res.json(out);
}));

r.post('/:id/close', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  if (o.kind === 'CLIENTE') assertStatus(o, 'CONSEGNATO'); else assertStatus(o, 'IMMAGAZZINATO');
  const open = await one("SELECT count(*)::int AS n FROM issues WHERE order_id=$1 AND status='APERTA'", [o.id]);
  if (open.n) throw bad('Chiudi prima le difformità aperte');
  await q("UPDATE orders SET status='CHIUSO', closed_by=$2, closed_at=now(), updated_at=now() WHERE id=$1", [o.id, req.user.id]);
  await event(o.id, req.user.id, 'Processo concluso');
  await audit(req, 'ORDER_CLOSE', 'order', o.id);
  res.json({ ok: true });
}));

// Eliminazione definitiva dall'archivio (Area Operations). Rifiutata se l'ordine ha confezioni già in giacenza o messe in uso
// (toglierle a sistema falserebbe le scorte: si annulla, non si elimina) o se una giacenza mensile lo ha generato.
r.delete('/:id', requireRole(...OPS_ROLES), ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  const inStock = await one("SELECT count(*)::int AS n FROM packages WHERE order_id=$1 AND status IN ('RICEVUTO','IN_USO','RETTIFICATO')", [o.id]);
  if (inStock.n > 0) throw bad(`L'ordine ${o.number} ha ${inStock.n} confezioni caricate o già usate: non si può eliminare, si annulla`);
  const sc = await one('SELECT id FROM stock_counts WHERE order_id=$1 LIMIT 1', [o.id]);
  if (sc) throw bad(`L'ordine ${o.number} è stato generato da una giacenza mensile: non si può eliminare, si annulla`);
  await tx(async (c) => {
    await c.query('DELETE FROM packages WHERE order_id=$1', [o.id]);
    await c.query('DELETE FROM orders WHERE id=$1', [o.id]);
  });
  await audit(req, 'ORDER_DELETE', 'order', o.id, { number: o.number, status: o.status, struttura: o.struttura_name });
  res.json({ ok: true });
}));

r.post('/:id/cancel', ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  const { reason } = parse(z.object({ reason: z.string().min(3).max(500) }), req.body);
  if (isOps(req.user)) assertStatus(o, 'BOZZA', 'INVIATO', 'APPROVATO', 'PRESO_IN_CARICO');
  else assertStatus(o, 'BOZZA', 'INVIATO');
  await tx(async (c) => {
    await c.query("DELETE FROM packages WHERE order_id=$1 AND status='ATTESO'", [o.id]);
    await c.query("UPDATE orders SET status='ANNULLATO', cancelled_by=$2, cancelled_at=now(), cancel_reason=$3, updated_at=now() WHERE id=$1", [o.id, req.user.id, reason]);
  });
  await event(o.id, req.user.id, 'Annullato', { reason });
  await audit(req, 'ORDER_CANCEL', 'order', o.id, { reason });
  res.json({ ok: true });
}));

r.get('/:id/pdf', ah(async (req, res) => {
  const o = await fullDetail(req, req.params.id);
  const company = await companyInfo();
  const cats = await many('SELECT code, name FROM categories');
  const lines = o.lines.map((l) => ({ ...l, category_name: cats.find((c) => c.code === l.category_code)?.name }));
  const pdf = await buildOrderPdf({ order: o, struttura: o.struttura, lines, company, packages: o.packages, events: o.events });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.dl ? 'attachment' : 'inline'}; filename="${o.number}.pdf"`);
  res.send(pdf);
}));

// ---------------- Difformità ----------------
r.post('/:id/issues', ah(async (req, res) => {
  const o = await loadOrder(req, req.params.id);
  if (!isOps(req.user) && o.struttura_id !== req.user.struttura_id) throw forbidden();
  const d = parse(z.object({ kind: z.enum(['MANCANTE', 'DANNEGGIATO', 'ERRATO', 'ALTRO']), description: z.string().min(3).max(1000) }), req.body);
  const row = await one('INSERT INTO issues (order_id, struttura_id, kind, description, opened_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [o.id, o.struttura_id, d.kind, d.description, req.user.id]);
  await event(o.id, req.user.id, `Difformità segnalata (${d.kind})`, { description: d.description });
  const to = await opsEmails();
  if (to.length) await sendMail({ kind: 'DIFFORMITA', to, strutturaId: o.struttura_id, subject: `Difformità su ordine ${o.number} · ${o.struttura_name}`, title: 'Difformità segnalata', body: `${o.struttura_name}, ordine ${o.number}: ${d.kind}. ${d.description}` });
  res.status(201).json(row);
}));

// Parsing minimo GS1-128 letto in sequenza: (01) GTIN 14 cifre, (17) scadenza AAMMGG, (10) lotto a lunghezza variabile (fino al separatore GS o alla fine)
function parseGs1(code) {
  const out = {};
  let s = String(code).replace(/[()]/g, '').replace(/\u001d/g, '|');
  if (!/^(01|17|10)\d/.test(s)) return out;
  let guard = 0;
  while (s.length >= 2 && guard++ < 10) {
    const ai = s.slice(0, 2);
    if (ai === '01' && /^\d{14}/.test(s.slice(2))) { out.gtin = s.slice(2, 16); s = s.slice(16); }
    else if (ai === '17' && /^\d{6}/.test(s.slice(2))) { const v = s.slice(2, 8); const dd = v.slice(4, 6); out.expiry = `20${v.slice(0, 2)}-${v.slice(2, 4)}-${dd === '00' ? '28' : dd}`; s = s.slice(8); }
    else if (ai === '10') { const end = s.indexOf('|'); out.lot = (end === -1 ? s.slice(2) : s.slice(2, end)).slice(0, 20); s = end === -1 ? '' : s.slice(end + 1); }
    else break;
    if (s.startsWith('|')) s = s.slice(1);
  }
  return out;
}

export default r;
export { itDate, ARTICLE_COLS };
// per i test (approvazione con il controllo del punto di consegna, v0.68.3)
export { approve as approvaOrdine, fullDetail as dettaglioOrdine };

// Indagini di mercato (v0.99.78, CEO 14/12/2026): "richiesta da noi per articolo o set di articoli, confrontando cosa c'è su Amazon
// (usando le API) e Google; poi coinvolgendo i fornitori attuali e di mercato per invitarli automaticamente da ordini@ alla nostra
// indagine di mercato".
//  - un'indagine ha uno o più articoli con il fabbisogno annuo stimato e il prezzo attuale;
//  - ricerca sul web: Amazon Business (Product Search API, con le API abilitate) e Google (ricerca programmabile, con chiave e motore
//    impostati nel connettore Google). Senza configurazione restano i collegamenti per cercare a mano. I domini trovati da Google sono
//    proposti come fornitori di mercato: l'email la indica una persona, la Suite non raccoglie indirizzi dalle pagine;
//  - inviti: ai fornitori attuali (dall'anagrafica) e di mercato, per email da ordini@ con un collegamento personale alla pagina di
//    offerta (senza accesso alla Suite). Del collegamento si conserva solo l'impronta SHA-256;
//  - confronto: prezzo attuale, offerte dei fornitori, Amazon; risparmio per confezione e sul fabbisogno annuo;
//  - adozione: l'offerta scelta diventa il listino del fornitore preferito e il prezzo dell'articolo, con lo storico.
import crypto from 'node:crypto';
import { one, many, q, tx } from '../db.js';
import { bad, notFound, todayRome, r2 } from './util.js';
import { config as suite } from '../../../config.js';
import { getConnector, logConnector } from '../../../lib/connectors.js';
import { sendMail } from './mailer.js';
import { mittenteOrdini } from './ciclo.js';
import { cercaAmazon } from './amazonBusiness.js';

const impronta = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const itData = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10).split('-').reverse().join('/') : '');
export const collegamento = (token) => `${suite.baseUrl}/offerta/${token}`;

// ---------------------------------------------------------------- regole pure
/** Prezzi in euro letti dal testo di un risultato di ricerca ("€ 12,90", "12,90 €", "EUR 12.90"). Sono indizi, non offerte. */
export function prezziNelTesto(t) {
  const out = []; const re = /(?:€|EUR)\s?(\d{1,5}(?:[.,]\d{2})?)|(\d{1,5}(?:[.,]\d{2}))\s?(?:€|EUR|euro)/gi; let m;
  while ((m = re.exec(String(t || ''))) !== null) { const n = Number(String(m[1] || m[2]).replace(',', '.')); if (n > 0 && n < 100000) out.push(n); }
  return [...new Set(out)].slice(0, 4);
}
/**
 * Confronto per articolo. item: { current_price, qty_year }; offerte: [{ price, ... }]; amazon: prezzo più basso disponibile o null.
 * Ritorna { migliore, risparmio_unitario, risparmio_pct, risparmio_annuo, classifica } (offerte con prezzo, dal più basso).
 */
export function confrontaOfferte(item, offerte, amazon = null) {
  const classifica = offerte.filter((o) => o.price != null && Number(o.price) >= 0).map((o) => ({ ...o, price: Number(o.price) })).sort((a, b) => a.price - b.price);
  const migliore = classifica[0] || null; const attuale = item.current_price != null ? Number(item.current_price) : null;
  const ru = migliore && attuale != null ? r2(attuale - migliore.price) : null;
  return { migliore, classifica, risparmio_unitario: ru, risparmio_pct: ru != null && attuale > 0 ? Math.round((ru / attuale) * 1000) / 10 : null,
    risparmio_annuo: ru != null && item.qty_year ? r2(ru * item.qty_year) : null, amazon_piu_basso: amazon != null && (migliore ? amazon < migliore.price : true) && (attuale == null || amazon < attuale) };
}
const emailValida = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || ''));

// ---------------------------------------------------------------- indagine
export async function creaIndagine({ title, deadline = null, notes = null, articoli = [] }, user) {
  const voci = articoli.filter((a) => a.article_id); if (!voci.length) throw bad('Scegli almeno un articolo');
  if (deadline && deadline < todayRome()) throw bad('La scadenza è già passata');
  return tx(async (c) => {
    const anno = todayRome().slice(0, 4);
    const n = Number((await c.query(`SELECT coalesce(max(substring(number from '^IM-${anno}-([0-9]+)$')::int), 0) + 1 AS n FROM market_surveys WHERE number LIKE 'IM-${anno}-%'`)).rows[0].n);
    const s = (await c.query(`INSERT INTO market_surveys (number, title, deadline, notes, created_by, created_by_name) VALUES ($1,$2,$3::date,$4,$5,$6) RETURNING id, number`, [`IM-${anno}-${String(n).padStart(4, '0')}`, String(title || '').trim() || 'Indagine di mercato', deadline, notes, user?.id || null, user?.full_name || null])).rows[0];
    for (const v of voci) {
      const a = (await c.query('SELECT a.id, a.unit_price, coalesce(f.name, nullif(btrim(a.supplier), \'\')) AS fornitore FROM articles a LEFT JOIN suppliers f ON f.id=a.supplier_id WHERE a.id=$1', [v.article_id])).rows[0]; if (!a) throw bad('Articolo inesistente');
      await c.query('INSERT INTO market_survey_items (survey_id, article_id, qty_year, current_price, current_supplier) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [s.id, a.id, v.qty_year ? Math.round(Number(v.qty_year)) : null, a.unit_price, a.fornitore]);
    }
    return s;
  });
}
const SEL = `SELECT s.*, (SELECT count(*)::int FROM market_survey_items i WHERE i.survey_id=s.id) AS articoli, (SELECT count(*)::int FROM market_survey_invites v WHERE v.survey_id=s.id) AS invitati,
    (SELECT count(*)::int FROM market_survey_invites v WHERE v.survey_id=s.id AND v.answered_at IS NOT NULL) AS risposte FROM market_surveys s`;
export const elencoIndagini = () => many(`${SEL} ORDER BY (s.status IN ('CHIUSA','ANNULLATA')), s.created_at DESC LIMIT 200`);
export async function indagine(id) {
  const s = await one(`${SEL} WHERE s.id=$1`, [id]); if (!s) throw notFound('Indagine non trovata');
  const items = await many(`SELECT i.id, i.article_id, a.code, a.supplier_code, a.asin, a.name, a.source, coalesce(nullif(a.pack_label, ''), 'confezione') AS pack_label, i.qty_year, i.current_price::float AS current_price, i.current_supplier, i.web, i.web_at
    FROM market_survey_items i JOIN articles a ON a.id=i.article_id WHERE i.survey_id=$1 ORDER BY a.name`, [id]);
  const invites = await many(`SELECT v.id, v.supplier_id, v.name, v.email, v.origin, v.sent_at, v.sent_status, v.reminders, v.opened_at, v.answered_at, v.declined_at, v.answer_note, v.validity_days, v.payment_terms, v.contact FROM market_survey_invites v WHERE v.survey_id=$1 ORDER BY v.origin, v.name`, [id]);
  const offers = await many(`SELECT o.id, o.invite_id, o.item_id, o.price::float AS price, o.supplier_code, o.pack_label, o.lead_time_days, o.min_qty, o.note, o.adopted_at, o.adopted_by_name, v.name AS fornitore, v.origin
    FROM market_survey_offers o JOIN market_survey_invites v ON v.id=o.invite_id WHERE v.survey_id=$1`, [id]);
  for (const i of items) {
    const amz = (i.web?.amazon?.prodotti || []).map((p) => p.price).filter((p) => p != null); i.amazon_min = amz.length ? Math.min(...amz) : null;
    i.offerte = offers.filter((o) => o.item_id === i.id); i.confronto = confrontaOfferte(i, i.offerte, i.amazon_min);
  }
  const annuo = r2(items.reduce((t, i) => t + Math.max(0, i.confronto.risparmio_annuo || 0), 0));
  return { ...s, deadline: s.deadline ? String(s.deadline instanceof Date ? s.deadline.toISOString() : s.deadline).slice(0, 10) : null, items, invites, risparmio_annuo_possibile: annuo };
}
/** Fornitori proponibili: quelli attuali con email, e i domini trovati da Google non ancora invitati. */
export async function candidati(id) {
  const s = await indagine(id);
  const attuali = await many(`SELECT f.id, f.name, f.email, (SELECT count(*)::int FROM articles a JOIN market_survey_items i ON i.article_id=a.id AND i.survey_id=$1 WHERE a.supplier_id=f.id) AS articoli_in_indagine
    FROM suppliers f WHERE f.active AND f.channel='EMAIL' AND f.role='FORNITORE' ORDER BY articoli_in_indagine DESC, f.name`, [id]);
  const domini = new Map();
  for (const i of s.items) for (const g of i.web?.google?.risultati || []) if (g.dominio && !domini.has(g.dominio)) domini.set(g.dominio, { dominio: g.dominio, titolo: g.titolo, link: g.link, per: i.name });
  const gia = new Set(s.invites.map((v) => v.email.split('@')[1]));
  return { attuali: attuali.map((f) => ({ ...f, invitato: s.invites.some((v) => v.supplier_id === f.id) })), mercato: [...domini.values()].filter((d) => !gia.has(d.dominio) && !/amazon\.|ebay\.|google\.|wikipedia\.|youtube\.|facebook\./i.test(d.dominio)).slice(0, 20) };
}
export async function aggiungiInvitati(id, lista) {
  const s = await one('SELECT status FROM market_surveys WHERE id=$1', [id]); if (!s) throw notFound(); if (!['BOZZA', 'APERTA'].includes(s.status)) throw bad('Indagine chiusa');
  let n = 0;
  for (const x of lista) {
    let nome = x.name; let email = x.email; let fid = x.supplier_id || null;
    if (fid) { const f = await one('SELECT id, name, email FROM suppliers WHERE id=$1', [fid]); if (!f) throw bad('Fornitore inesistente'); nome = f.name; email = email || f.email; }
    if (!emailValida(email)) throw bad(`${nome || 'Fornitore'}: email mancante o non valida`);
    const out = await q(`INSERT INTO market_survey_invites (survey_id, supplier_id, name, email, origin, token_hash) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (survey_id, email) DO NOTHING`,
      [id, fid, String(nome || email).trim().slice(0, 160), String(email).trim().toLowerCase(), fid ? 'ATTUALE' : 'MERCATO', impronta(crypto.randomBytes(32).toString('hex'))]);
    n += out.rowCount;
  }
  return { aggiunti: n };
}
export const togliInvitato = async (id, inviteId) => { const out = await q('DELETE FROM market_survey_invites WHERE id=$2 AND survey_id=$1 AND answered_at IS NULL', [id, inviteId]); if (!out.rowCount) throw bad('Invitato non trovato o con una risposta già data'); return { ok: true }; };

async function inviaInvito(s, v, items, user, sollecito = false) {
  const token = crypto.randomBytes(24).toString('base64url');
  await q('UPDATE market_survey_invites SET token_hash=$2 WHERE id=$1', [v.id, impronta(token)]);
  const elenco = items.map((i) => `- ${i.name} (${i.pack_label})${i.qty_year ? `, fabbisogno annuo stimato ${i.qty_year} confezioni` : ''}`).join('\n');
  const out = await sendMail({ kind: 'INDAGINE_MERCATO', from: await mittenteOrdini(), refKey: `IM:${s.id}:${v.id}:${Date.now()}`, to: v.email, sentBy: user?.id || null,
    subject: `${sollecito ? 'Promemoria · ' : ''}Richiesta di offerta ${s.number} · Toscana Diagnostica`, title: `Richiesta di offerta ${s.number}`,
    body: `Gentili ${v.name},\n\nToscana Diagnostica, rete sanitaria integrata in Toscana, sta svolgendo un'indagine di mercato${s.title ? ` (${s.title})` : ''} e vi invita a presentare la vostra offerta per:\n\n${elenco}\n\nPer rispondere usate questo collegamento personale, senza registrazione${s.deadline ? `, entro il ${itData(s.deadline)}` : ''}:\n${collegamento(token)}\n\nSi indicano prezzo a confezione IVA esclusa, tempi di consegna e quantità minima; potete anche comunicare che non siete interessati.${s.notes ? `\n\nNote: ${s.notes}` : ''}\n\nArea Operations · Toscana Diagnostica`,
  });
  await q(`UPDATE market_survey_invites SET sent_at=now(), sent_status=$2, reminders = reminders + $3 WHERE id=$1`, [v.id, out.status, sollecito ? 1 : 0]);
  return out.status;
}
/** Apre l'indagine e invia gli inviti non ancora partiti (sollecito = true: reinvia a chi non ha risposto, con un collegamento nuovo). */
export async function inviaInviti(id, user, { sollecito = false } = {}) {
  const s = await indagine(id); if (!['BOZZA', 'APERTA'].includes(s.status)) throw bad('Indagine chiusa');
  if (!s.invites.length) throw bad('Nessun fornitore invitato');
  if (s.deadline && s.deadline < todayRome()) throw bad('La scadenza è passata: spostala prima di inviare');
  const da = s.invites.filter((v) => !v.answered_at && !v.declined_at && (sollecito ? Boolean(v.sent_at) : !v.sent_at || v.sent_status !== 'INVIATA'));
  const esiti = { inviati: 0, non_partiti: 0 };
  for (const v of da) { const st = await inviaInvito(s, v, s.items, user, sollecito); if (st === 'INVIATA') esiti.inviati++; else esiti.non_partiti++; }
  await q(`UPDATE market_surveys SET status='APERTA', opened_at=coalesce(opened_at, now()) WHERE id=$1 AND status='BOZZA'`, [id]);
  return { ...esiti, destinatari: da.length };
}
export async function chiudiIndagine(id, stato = 'CHIUSA') { await q(`UPDATE market_surveys SET status=$2, closed_at=now() WHERE id=$1 AND status IN ('BOZZA','APERTA')`, [id, stato]); return { ok: true }; }
export async function modificaIndagine(id, { title, deadline, notes }) {
  await q(`UPDATE market_surveys SET title=coalesce($2, title), deadline=CASE WHEN $3::text = '' THEN NULL ELSE coalesce($3::date, deadline) END, notes=coalesce($4, notes) WHERE id=$1 AND status IN ('BOZZA','APERTA')`, [id, title ?? null, deadline ?? null, notes ?? null]);
  return { ok: true };
}

// ---------------------------------------------------------------- ricerca sul web
async function cercaGoogle(parole) {
  const c = await getConnector('GOOGLE').catch(() => null); const chiave = c?.credentials?.api_key; const cx = String(c?.settings?.search_cx || '').trim();
  const manuale = `https://www.google.com/search?q=${encodeURIComponent(`${parole} prezzo`)}`;
  if (!chiave || !cx) return { disponibile: false, motivo: !chiave ? 'chiave Google non impostata' : 'motore di ricerca programmabile non impostato nel connettore Google (impostazione "search_cx")', cerca_a_mano: manuale, risultati: [] };
  const t0 = Date.now(); let stato = 'ERRORE'; let msg = null;
  try {
    const res = await fetch(`https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(chiave)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(`${parole} prezzo`)}&gl=it&hl=it&num=6`, { signal: AbortSignal.timeout(15000) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { msg = `Google ha risposto ${res.status}: ${String(j?.error?.message || '').slice(0, 200)}`; throw new Error(msg); }
    stato = 'OK';
    return { disponibile: true, cerca_a_mano: manuale, risultati: (j.items || []).map((x) => ({ titolo: x.title, link: x.link, dominio: String(x.displayLink || '').replace(/^www\./, ''), testo: x.snippet, prezzi: prezziNelTesto(`${x.title} ${x.snippet}`) })) };
  } catch (e) { return { disponibile: false, motivo: msg || e.message, cerca_a_mano: manuale, risultati: [] }; }
  finally { await logConnector({ kind: 'GOOGLE', direction: 'OUT', module: 'orders', endpoint: 'GET customsearch/v1', status: stato, ms: Date.now() - t0, message: msg }).catch(() => {}); }
}
/** Cerca ogni articolo dell'indagine su Amazon Business e su Google e conserva i risultati con la data. */
export async function ricercaWeb(id) {
  const s = await indagine(id); const esiti = { articoli: 0, amazon: null, google: null };
  for (const i of s.items) {
    let amazon; try { amazon = await cercaAmazon(i.name); } catch (e) { amazon = { disponibile: false, motivo: e.message, prodotti: [] }; }
    amazon.cerca_a_mano = `https://www.amazon.it/s?k=${encodeURIComponent(i.name)}`;
    const google = await cercaGoogle(i.name);
    await q('UPDATE market_survey_items SET web=$2, web_at=now() WHERE id=$1', [i.id, JSON.stringify({ amazon, google })]);
    esiti.articoli++; esiti.amazon = amazon.disponibile ? 'letto' : amazon.motivo; esiti.google = google.disponibile ? 'letto' : google.motivo;
  }
  return esiti;
}

// ---------------------------------------------------------------- pagina del fornitore (senza accesso)
async function invitoDaToken(token) {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(String(token || ''))) throw notFound('Collegamento non valido');
  const v = await one(`SELECT v.*, s.number, s.title, s.status, s.deadline::text AS deadline, s.notes FROM market_survey_invites v JOIN market_surveys s ON s.id=v.survey_id WHERE v.token_hash=$1`, [impronta(token)]);
  if (!v) throw notFound('Collegamento non valido o sostituito da uno più recente');
  return v;
}
export async function paginaOfferta(token) {
  const v = await invitoDaToken(token);
  if (!v.opened_at) await q('UPDATE market_survey_invites SET opened_at=now() WHERE id=$1', [v.id]);
  const items = await many(`SELECT i.id, a.name, coalesce(nullif(a.pack_label, ''), 'confezione') AS pack_label, i.qty_year, o.price::float AS price, o.supplier_code, o.pack_label AS offerta_confezione, o.lead_time_days, o.min_qty, o.note
    FROM market_survey_items i JOIN articles a ON a.id=i.article_id LEFT JOIN market_survey_offers o ON o.item_id=i.id AND o.invite_id=$2 WHERE i.survey_id=$1 ORDER BY a.name`, [v.survey_id, v.id]);
  const aperta = v.status === 'APERTA' && (!v.deadline || v.deadline >= todayRome());
  return { numero: v.number, titolo: v.title, note: v.notes, scadenza: v.deadline, aperta, fornitore: v.name, risposto_il: v.answered_at, non_interessato: Boolean(v.declined_at), validita_giorni: v.validity_days, pagamento: v.payment_terms, referente: v.contact, nota: v.answer_note, articoli: items };
}
export async function riceviOfferta(token, d) {
  const v = await invitoDaToken(token);
  if (v.status !== 'APERTA' || (v.deadline && v.deadline < todayRome())) throw bad('L\'indagine è chiusa: non si ricevono più offerte');
  if (d.non_interessato) { await q('UPDATE market_survey_invites SET declined_at=now(), answer_note=$2 WHERE id=$1', [v.id, d.nota || null]); return { ok: true, non_interessato: true }; }
  const validi = new Set((await many('SELECT id FROM market_survey_items WHERE survey_id=$1', [v.survey_id])).map((x) => x.id));
  const righe = (d.righe || []).filter((r) => validi.has(Number(r.item_id)) && r.price !== null && r.price !== '' && Number(r.price) >= 0);
  if (!righe.length) throw bad('Indicate il prezzo di almeno un articolo, oppure che non siete interessati');
  await tx(async (c) => {
    await c.query('DELETE FROM market_survey_offers WHERE invite_id=$1 AND adopted_at IS NULL', [v.id]);
    for (const r of righe) await c.query(`INSERT INTO market_survey_offers (invite_id, item_id, price, supplier_code, pack_label, lead_time_days, min_qty, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (invite_id, item_id) DO UPDATE SET price=$3, supplier_code=$4, pack_label=$5, lead_time_days=$6, min_qty=$7, note=$8`,
      [v.id, Number(r.item_id), Number(r.price), r.supplier_code || null, r.pack_label || null, r.lead_time_days === '' || r.lead_time_days == null ? null : Math.round(Number(r.lead_time_days)), r.min_qty === '' || r.min_qty == null ? null : Math.max(1, Math.round(Number(r.min_qty))), r.note || null]);
    await c.query('UPDATE market_survey_invites SET answered_at=now(), declined_at=NULL, validity_days=$2, payment_terms=$3, contact=$4, answer_note=$5 WHERE id=$1', [v.id, d.validita_giorni ? Math.round(Number(d.validita_giorni)) : null, d.pagamento || null, d.referente || null, d.nota || null]);
  });
  return { ok: true, righe: righe.length };
}

// ---------------------------------------------------------------- adozione dell'offerta
/** L'offerta scelta diventa il listino del fornitore preferito e il prezzo dell'articolo. Un fornitore di mercato entra in anagrafica. */
export async function adottaOfferta(offerId, user) {
  return tx(async (c) => {
    const o = (await c.query(`SELECT o.*, v.supplier_id, v.name, v.email, v.contact, v.payment_terms, i.article_id, s.number, a.unit_price, a.name AS articolo FROM market_survey_offers o JOIN market_survey_invites v ON v.id=o.invite_id
      JOIN market_survey_items i ON i.id=o.item_id JOIN market_surveys s ON s.id=v.survey_id JOIN articles a ON a.id=i.article_id WHERE o.id=$1 FOR UPDATE OF o`, [offerId])).rows[0];
    if (!o) throw notFound('Offerta non trovata'); if (o.price == null) throw bad('Offerta senza prezzo');
    let fid = o.supplier_id;
    if (!fid) {
      const es = (await c.query('SELECT id FROM suppliers WHERE lower(name)=lower($1) OR lower(email)=lower($2) LIMIT 1', [o.name, o.email])).rows[0];
      if (es) fid = es.id; else {
        const n = Number((await c.query(`SELECT coalesce(max(substring(code from '^F-([0-9]+)$')::int), 0) + 1 AS n FROM suppliers WHERE code ~ '^F-[0-9]+$'`)).rows[0].n);
        fid = (await c.query(`INSERT INTO suppliers (code, name, email, contact, payment_terms, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [`F-${String(n).padStart(4, '0')}`, o.name, o.email, o.contact, o.payment_terms, `Entrato dall'indagine di mercato ${o.number}`])).rows[0].id;
      }
      await c.query('UPDATE market_survey_invites SET supplier_id=$2 WHERE id=$1', [o.invite_id, fid]);
    }
    const nome = (await c.query('SELECT name FROM suppliers WHERE id=$1', [fid])).rows[0].name;
    await c.query(`INSERT INTO supplier_prices (supplier_id, article_id, supplier_code, price, lead_time_days, min_qty, preferred, note, updated_by) VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,$8)
      ON CONFLICT (supplier_id, article_id) DO UPDATE SET supplier_code=coalesce($3, supplier_prices.supplier_code), price=$4, lead_time_days=$5, min_qty=$6, preferred=TRUE, note=$7, valid_from=current_date, updated_by=$8, updated_at=now()`,
      [fid, o.article_id, o.supplier_code, o.price, o.lead_time_days, o.min_qty, `Indagine di mercato ${o.number}`, user?.id || null]);
    await c.query('UPDATE supplier_prices SET preferred=FALSE WHERE article_id=$1 AND supplier_id<>$2', [o.article_id, fid]);
    if (Number(o.unit_price) !== Number(o.price)) await c.query('INSERT INTO article_price_history (article_id, old_price, new_price, verified, source, origin, user_id) VALUES ($1,$2,$3,TRUE,$4,$5,$6)', [o.article_id, o.unit_price, o.price, `Indagine di mercato ${o.number} · ${nome}`, 'LISTINO', user?.id || null]);
    await c.query('UPDATE articles SET supplier_id=$2, supplier=$3, unit_price=$4, price_verified=TRUE, price_source=$5, updated_at=now() WHERE id=$1', [o.article_id, fid, nome, o.price, `Indagine di mercato ${o.number}`]);
    await c.query('UPDATE market_survey_offers SET adopted_at=NULL, adopted_by_name=NULL WHERE item_id=$1', [o.item_id]);
    await c.query('UPDATE market_survey_offers SET adopted_at=now(), adopted_by_name=$2 WHERE id=$1', [offerId, user?.full_name || null]);
    return { ok: true, fornitore: nome, articolo: o.articolo, prezzo: Number(o.price), prima: o.unit_price != null ? Number(o.unit_price) : null };
  });
}

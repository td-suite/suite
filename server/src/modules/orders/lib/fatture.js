// Fatture dei fornitori con riscontro a tre vie (v0.99.78, CEO 14/12/2026: "Costruiamolo!"). Ordine d'acquisto, entrata merci, fattura:
//  - prezzo: il prezzo fatturato non supera quello dell'ordine (tolleranza mezzo punto percentuale);
//  - quantità: il fatturato, sommato alle altre fatture sulla stessa riga d'ordine, non supera il ricevuto;
//  - riga senza ordine: in evidenza;
//  - totale: la somma delle righe coincide con l'imponibile della fattura (tolleranza 5 centesimi).
// Una fattura conforme si approva al pagamento; una difforme si approva solo con la motivazione. Le scadenze delle fatture non
// pagate compaiono nello Scadenziario di Finance. L'IVA è indetraibile (prestazioni esenti ex art. 10): è costo e va nel totale.
import { one, many, q, tx } from '../db.js';
import { bad, notFound, r2 } from './util.js';
import { aiEnabled, askJson } from '../../../lib/claude.js';

const TOLL_PREZZO = 0.005; const TOLL_TOTALE = 0.05;
/**
 * Regola pura. righe: [{ po_line_id, qty, unit_price, description }]; ordine: Map(po_line_id → { name, qty, unit_price, qty_received, gia_fatturato });
 * net: imponibile dichiarato in fattura. Ritorna { conforme, righe:[{..., esiti:[{tipo, testo}]}], differenze:[testi] }.
 */
export function riscontroTreVie({ righe, ordine, net }) {
  const cumulo = new Map(); const differenze = [];
  const out = righe.map((r) => {
    const esiti = []; const l = r.po_line_id ? ordine.get(r.po_line_id) : null;
    if (!l) esiti.push({ tipo: 'SENZA_ORDINE', testo: 'riga senza ordine d\'acquisto' });
    else {
      if (l.unit_price != null && Number(r.unit_price) > Number(l.unit_price) * (1 + TOLL_PREZZO)) esiti.push({ tipo: 'PREZZO', testo: `prezzo fatturato ${Number(r.unit_price).toFixed(2).replace('.', ',')} contro ${Number(l.unit_price).toFixed(2).replace('.', ',')} dell'ordine` });
      if (l.unit_price == null) esiti.push({ tipo: 'PREZZO_NON_CONCORDATO', testo: 'l\'ordine non aveva un prezzo: verificare il prezzo fatturato' });
      const tot = Number(l.gia_fatturato || 0) + (cumulo.get(r.po_line_id) || 0) + Number(r.qty); cumulo.set(r.po_line_id, (cumulo.get(r.po_line_id) || 0) + Number(r.qty));
      if (tot > Number(l.qty_received)) esiti.push({ tipo: 'QUANTITA', testo: `fatturate ${tot} confezioni, ricevute ${l.qty_received}` });
      if (tot > Number(l.qty)) esiti.push({ tipo: 'OLTRE_ORDINE', testo: `fatturate ${tot} confezioni, ordinate ${l.qty}` });
    }
    for (const e of esiti) differenze.push(`${l?.name || r.description || 'riga'}: ${e.testo}`);
    return { ...r, name: l?.name || r.description || null, ordinate: l?.qty ?? null, ricevute: l?.qty_received ?? null, prezzo_ordine: l?.unit_price ?? null, importo: r2(Number(r.qty) * Number(r.unit_price)), esiti };
  });
  const somma = r2(out.reduce((s, r) => s + r.importo, 0));
  if (net != null && Math.abs(somma - Number(net)) > TOLL_TOTALE) differenze.push(`la somma delle righe (${somma.toFixed(2)}) non coincide con l'imponibile della fattura (${Number(net).toFixed(2)})`);
  return { conforme: differenze.length === 0 && out.length > 0, righe: out, differenze, somma_righe: somma };
}

const SEL = `SELECT i.id, i.supplier_id, f.name AS fornitore, i.number, i.invoice_date::text AS invoice_date, i.due_date::text AS due_date, i.net::float AS net, i.vat::float AS vat, i.total::float AS total, i.status, i.riscontro, i.filename, i.note,
    i.approved_by_name, i.approved_at, i.approval_note, i.paid_at::text AS paid_at, i.created_by_name, i.created_at,
    (SELECT string_agg(DISTINCT po.number, ', ') FROM supplier_invoice_lines l JOIN purchase_order_lines pl ON pl.id=l.po_line_id JOIN purchase_orders po ON po.id=pl.po_id WHERE l.invoice_id=i.id) AS ordini
  FROM supplier_invoices i JOIN suppliers f ON f.id=i.supplier_id`;
export const elencoFatture = ({ stato = null } = {}) => many(`${SEL} WHERE ($1::text IS NULL OR i.status=$1) ORDER BY (i.status IN ('DA_RISCONTRARE','DIFFORME')) DESC, i.invoice_date DESC, i.id DESC LIMIT 400`, [stato]);
export async function fattura(id) {
  const i = await one(`${SEL} WHERE i.id=$1`, [id]); if (!i) throw notFound('Fattura non trovata');
  i.lines = await many(`SELECT l.id, l.po_line_id, l.article_id, coalesce(a.name, l.description) AS name, l.description, l.qty::float AS qty, l.unit_price::float AS unit_price, l.vat_rate::float AS vat_rate, po.number AS po_number
    FROM supplier_invoice_lines l LEFT JOIN articles a ON a.id=l.article_id LEFT JOIN purchase_order_lines pl ON pl.id=l.po_line_id LEFT JOIN purchase_orders po ON po.id=pl.po_id WHERE l.invoice_id=$1 ORDER BY l.id`, [id]);
  return i;
}
export const fileFattura = (id) => one('SELECT filename, mime, file FROM supplier_invoices WHERE id=$1', [id]);
/** Righe d'ordine fatturabili di un fornitore: ordinate, ricevute, già fatturate. */
export const righeFatturabili = (supplierId) => many(`SELECT pl.id AS po_line_id, po.id AS po_id, po.number, po.status, a.id AS article_id, a.name, a.supplier_code, pl.qty, pl.qty_received, pl.unit_price::float AS unit_price, a.vat_rate::float AS vat_rate,
    coalesce((SELECT sum(l.qty) FROM supplier_invoice_lines l JOIN supplier_invoices i ON i.id=l.invoice_id WHERE l.po_line_id=pl.id AND i.status <> 'ANNULLATA'), 0)::float AS gia_fatturato
  FROM purchase_order_lines pl JOIN purchase_orders po ON po.id=pl.po_id JOIN articles a ON a.id=pl.article_id WHERE po.supplier_id=$1 AND po.status IN ('INVIATO','PARZIALE','RICEVUTO') ORDER BY po.created_at DESC, a.name`, [supplierId]);
async function eseguiRiscontro(invoiceId, c = null) {
  const run = (sql, p) => (c ? c.query(sql, p).then((r) => r.rows) : many(sql, p));
  const inv = (await run('SELECT net FROM supplier_invoices WHERE id=$1', [invoiceId]))[0];
  const righe = await run('SELECT l.po_line_id, l.qty::float AS qty, l.unit_price::float AS unit_price, l.description FROM supplier_invoice_lines l WHERE l.invoice_id=$1 ORDER BY l.id', [invoiceId]);
  const ids = righe.map((r) => r.po_line_id).filter(Boolean);
  const ord = ids.length ? await run(`SELECT pl.id, a.name, pl.qty, pl.qty_received, pl.unit_price::float AS unit_price,
      coalesce((SELECT sum(l.qty) FROM supplier_invoice_lines l JOIN supplier_invoices i ON i.id=l.invoice_id WHERE l.po_line_id=pl.id AND i.status <> 'ANNULLATA' AND i.id <> $2), 0)::float AS gia_fatturato
    FROM purchase_order_lines pl JOIN articles a ON a.id=pl.article_id WHERE pl.id = ANY($1::int[])`, [ids, invoiceId]) : [];
  const r = riscontroTreVie({ righe, ordine: new Map(ord.map((x) => [x.id, x])), net: Number(inv.net) });
  await run(`UPDATE supplier_invoices SET riscontro=$2, status = CASE WHEN status IN ('DA_RISCONTRARE','CONFORME','DIFFORME') THEN $3 ELSE status END, updated_at=now() WHERE id=$1`, [invoiceId, JSON.stringify(r), r.conforme ? 'CONFORME' : 'DIFFORME']);
  return r;
}
export async function salvaFattura(d, user, { id = null, file = null } = {}) {
  if (!(await one('SELECT 1 FROM suppliers WHERE id=$1', [d.supplier_id]))) throw bad('Fornitore inesistente');
  const righe = (d.righe || []).filter((r) => Number(r.qty) > 0); if (!righe.length) throw bad('La fattura vuole almeno una riga');
  const net = r2(d.net); const vat = r2(d.vat ?? 0); const total = d.total != null && d.total !== '' ? r2(d.total) : r2(net + vat);
  if (Math.abs(r2(net + vat) - total) > 0.02) throw bad('Imponibile più IVA non dà il totale della fattura');
  return tx(async (c) => {
    let iid = id;
    if (id) {
      const cur = (await c.query('SELECT status FROM supplier_invoices WHERE id=$1 FOR UPDATE', [id])).rows[0]; if (!cur) throw notFound();
      if (!['DA_RISCONTRARE', 'CONFORME', 'DIFFORME'].includes(cur.status)) throw bad('Una fattura approvata o pagata non si modifica');
      await c.query('UPDATE supplier_invoices SET supplier_id=$2, number=$3, invoice_date=$4::date, due_date=$5::date, net=$6, vat=$7, total=$8, note=$9, updated_at=now() WHERE id=$1', [id, d.supplier_id, d.number, d.invoice_date, d.due_date || null, net, vat, total, d.note || null]);
      await c.query('DELETE FROM supplier_invoice_lines WHERE invoice_id=$1', [id]);
    } else {
      if ((await c.query('SELECT 1 FROM supplier_invoices WHERE supplier_id=$1 AND number=$2 AND invoice_date=$3::date', [d.supplier_id, d.number, d.invoice_date])).rows[0]) throw bad(`La fattura ${d.number} del ${d.invoice_date.split('-').reverse().join('/')} di questo fornitore è già registrata`);
      iid = (await c.query(`INSERT INTO supplier_invoices (supplier_id, number, invoice_date, due_date, net, vat, total, note, filename, mime, file, created_by, created_by_name) VALUES ($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [d.supplier_id, d.number, d.invoice_date, d.due_date || null, net, vat, total, d.note || null, file?.filename || null, file?.mime || null, file?.buffer || null, user?.id || null, user?.full_name || null])).rows[0].id;
    }
    for (const r of righe) {
      let art = r.article_id || null; let iva = r.vat_rate;
      if (r.po_line_id) { const pl = (await c.query('SELECT pl.article_id, a.vat_rate, po.supplier_id FROM purchase_order_lines pl JOIN purchase_orders po ON po.id=pl.po_id JOIN articles a ON a.id=pl.article_id WHERE pl.id=$1', [r.po_line_id])).rows[0];
        if (!pl) throw bad('Riga d\'ordine inesistente'); if (pl.supplier_id !== Number(d.supplier_id)) throw bad('La riga d\'ordine è di un altro fornitore'); art = pl.article_id; if (iva == null || iva === '') iva = pl.vat_rate; }
      await c.query('INSERT INTO supplier_invoice_lines (invoice_id, po_line_id, article_id, description, qty, unit_price, vat_rate) VALUES ($1,$2,$3,$4,$5,$6,$7)', [iid, r.po_line_id || null, art, r.description || null, Number(r.qty), Number(r.unit_price), iva == null || iva === '' ? 22 : Number(iva)]);
    }
    const esito = await eseguiRiscontro(iid, c);
    return { id: iid, conforme: esito.conforme, differenze: esito.differenze };
  });
}
export const ricalcolaRiscontro = (id) => eseguiRiscontro(id);
/** Ok al pagamento. Una fattura difforme si approva solo con la motivazione. */
export async function approvaFattura(id, user, nota) {
  const i = await fattura(id); await eseguiRiscontro(id); const ora = await one('SELECT status FROM supplier_invoices WHERE id=$1', [id]);
  if (!['CONFORME', 'DIFFORME'].includes(ora.status)) throw bad(`Fattura ${ora.status}: non si approva`);
  if (ora.status === 'DIFFORME' && String(nota || '').trim().length < 10) throw bad('La fattura non coincide con ordine ed entrata: per approvarla serve la motivazione');
  await q(`UPDATE supplier_invoices SET status='APPROVATA', approved_by=$2, approved_by_name=$3, approved_at=now(), approval_note=$4, updated_at=now() WHERE id=$1`, [id, user?.id || null, user?.full_name || null, nota || null]);
  return { ok: true, forzata: ora.status === 'DIFFORME', number: i.number };
}
export async function pagaFattura(id, giorno) {
  const out = await q(`UPDATE supplier_invoices SET status='PAGATA', paid_at=$2::date, updated_at=now() WHERE id=$1 AND status='APPROVATA'`, [id, giorno]);
  if (!out.rowCount) throw bad('Si segna pagata solo una fattura approvata al pagamento');
  return { ok: true };
}
export async function annullaFattura(id, motivo) {
  if (!String(motivo || '').trim()) throw bad('Motivo obbligatorio');
  const out = await q(`UPDATE supplier_invoices SET status='ANNULLATA', note=concat_ws(' · ', note, $2::text), updated_at=now() WHERE id=$1 AND status <> 'PAGATA'`, [id, `Annullata: ${motivo}`]);
  if (!out.rowCount) throw bad('Una fattura pagata non si annulla');
  return { ok: true };
}
const SISTEMA = `Leggi la fattura allegata (fattura passiva italiana). Rispondi con il solo JSON:
{"e_fattura": true|false, "fornitore": {"nome": "", "partita_iva": ""}, "numero": "", "data": "AAAA-MM-GG", "scadenza": "AAAA-MM-GG", "imponibile": 0, "iva": 0, "totale": 0, "riferimento_ordine": "",
 "righe": [{"codice": "", "descrizione": "", "quantita": 0, "prezzo_unitario": 0, "aliquota_iva": 22}]}
Non inventare nulla: un dato che non leggi con certezza resta vuoto o null. Gli importi sono numeri con il punto decimale.`;
/** Lettura della fattura in PDF per precompilare la registrazione (mai salvata da sola: la conferma una persona). */
export async function leggiFattura(buffer, mime, userId = null) {
  if (process.env.ORDERS_DOC_MOCK === '1') { const t = buffer.toString('utf8'); return JSON.parse(t.slice(t.indexOf('{'))); }
  if (!aiEnabled()) throw bad('Lettura automatica non disponibile: inserisci i dati a mano');
  const d64 = buffer.toString('base64');
  const blocco = mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d64 } } : { type: 'image', source: { type: 'base64', media_type: mime, data: d64 } };
  return askJson({ kind: 'orders_fattura', system: SISTEMA, user: [blocco, { type: 'text', text: 'Leggi la fattura e rispondi con il solo JSON.' }], maxTokens: 4000, userId, query: 'orders fattura fornitore', timeoutMs: 90_000 });
}

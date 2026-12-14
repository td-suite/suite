// Ciclo passivo completo (v0.99.77, CEO 14/12/2026): fabbisogno → ordine → entrata merci, sul registro unico dei movimenti.
//  - riordino a punto di riordino: sotto la scorta minima si propone di tornare alla massima, contando ciò che è già in arrivo;
//  - livelli (minima, massima) proposti dai consumi del registro: minima = consumo medio mensile, massima = consumo × 1,5 (la gold
//    standard già decisa per il laboratorio);
//  - ordini d'acquisto ai fornitori non collegati via API: PDF su carta intestata per email, entrata merci con lotto e scadenza che
//    carica Magazzino Laboratorio o Magazzino TD (e quindi il registro);
//  - budget mensile delle spese minute per struttura (Amazon Business).
// Le funzioni pure (propostaRiordino, livelliDaConsumo, statoOrdineAcquisto) sono coperte dai test.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { one, many, q, tx } from '../db.js';
import { bad, notFound, todayRome, r2, getSetting } from './util.js';
import { cartaFascia } from '../../../lib/cartaPdf.js';
import { sendMail } from './mailer.js';
import { registraMovimentoLab } from './magazzinoLab.js';
import { registraMovimento } from './magazzinoTd.js';

const FONT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'business', 'assets');
export const NOME_UBICAZIONE = { ESTERNO: 'Magazzino Esterno', TD: 'Magazzino TD', LAB_COLD: 'Magazzino Laboratorio · Cold Room', LAB_WARM: 'Magazzino Laboratorio · Warm Room' };

// ---------------------------------------------------------------- regole pure
/** Punto di riordino: sotto la minima (contando l'arrivo) si riporta alla massima. Ritorna le confezioni da ordinare (0 = niente). */
export function propostaRiordino({ giacenza, in_arrivo = 0, min, max }) {
  const disponibile = Number(giacenza) + Number(in_arrivo);
  if (!(min > 0) || disponibile >= min) return 0;
  return Math.max(0, Math.ceil(Math.max(max, min) - disponibile));
}
/** Livelli dal consumo medio mensile: minima = un mese di consumo, massima = consumo × fattore. Senza consumo nessuna proposta. */
export function livelliDaConsumo(mediaMensile, fattore = 1.5) {
  const m = Number(mediaMensile);
  if (!(m > 0)) return null;
  const min = Math.max(1, Math.ceil(m));
  return { min, max: Math.max(min, Math.ceil(m * fattore)) };
}
/** Stato dell'ordine d'acquisto dalle righe: righe [{ qty, qty_received }]. */
export const statoOrdineAcquisto = (righe) => (righe.every((l) => l.qty_received >= l.qty) ? 'RICEVUTO' : righe.some((l) => l.qty_received > 0) ? 'PARZIALE' : 'INVIATO');

// ---------------------------------------------------------------- registro: quadratura
export async function quadratura() {
  const letti = (await one('SELECT allinea_esterno() AS n')).n;
  const diff = await many(`SELECT v.ubicazione, v.article_id, a.code, a.name, v.giacenza::float AS giacenza, v.registro::float AS registro, v.differenza::float AS differenza FROM quadratura_v v JOIN articles a ON a.id=v.article_id WHERE v.differenza <> 0 ORDER BY abs(v.differenza) DESC LIMIT 50`);
  const tot = await one(`SELECT count(*)::int AS righe, count(*) FILTER (WHERE differenza <> 0)::int AS differenze FROM quadratura_v`);
  const reg = await one(`SELECT count(*)::int AS movimenti, min(at) AS dal FROM stock_ledger`);
  return { ...tot, ...reg, variazioni_esterno: letti, differenze_righe: diff };
}

// ---------------------------------------------------------------- livelli e fabbisogni
const SQL_STATO = `
  SELECT u.ubicazione, u.kind, u.struttura_id, s.name AS struttura, a.id AS article_id, a.code, a.name, a.source, coalesce(nullif(a.pack_label, ''), 'confezione') AS pack_label, a.category_code,
         coalesce(g.qty, 0)::float AS giacenza, lv.min_qty, lv.max_qty, a.min_stock_packs,
         CASE WHEN u.kind = 'SEDE' THEN coalesce((SELECT sum(greatest(coalesce(l.qty_approved, l.qty_requested, 0) - coalesce(l.qty_received, 0), 0)) FROM order_lines l JOIN orders o ON o.id = l.order_id
                    WHERE l.article_id = a.id AND o.struttura_id = u.struttura_id AND o.status IN ('BOZZA','INVIATO','APPROVATO','PRESO_IN_CARICO','SPEDITO','CONSEGNATO')), 0)
              ELSE coalesce((SELECT sum(pl.qty - pl.qty_received) FROM purchase_order_lines pl JOIN purchase_orders po ON po.id = pl.po_id WHERE pl.article_id = a.id AND po.status IN ('BOZZA','INVIATO','PARZIALE')), 0) END::int AS in_arrivo,
         f.id AS supplier_id, f.name AS fornitore, f.channel AS canale, sp.price::float AS prezzo
    FROM (SELECT ubicazione, article_id FROM stock_levels
          UNION SELECT g.ubicazione, g.article_id FROM giacenze_v g JOIN articles a ON a.id = g.article_id WHERE g.kind IN ('TD','SEDE') AND a.min_stock_packs > 0
          UNION SELECT 'TD', a.id FROM articles a WHERE a.source = 'TD' AND a.active AND a.min_stock_packs > 0) k
    JOIN LATERAL (SELECT k.ubicazione, CASE WHEN k.ubicazione LIKE 'SEDE_%' THEN 'SEDE' WHEN k.ubicazione LIKE 'LAB_%' THEN 'LAB' ELSE k.ubicazione END AS kind,
                         CASE WHEN k.ubicazione LIKE 'SEDE_%' THEN substring(k.ubicazione from 6)::int END AS struttura_id) u ON TRUE
    JOIN articles a ON a.id = k.article_id AND a.active
    LEFT JOIN stock_levels lv ON lv.ubicazione = k.ubicazione AND lv.article_id = k.article_id
    LEFT JOIN (SELECT ubicazione, article_id, sum(qty) AS qty FROM giacenze_v GROUP BY ubicazione, article_id) g ON g.ubicazione = k.ubicazione AND g.article_id = k.article_id
    LEFT JOIN strutture_v s ON s.id = u.struttura_id
    LEFT JOIN suppliers f ON f.id = a.supplier_id
    LEFT JOIN supplier_prices sp ON sp.supplier_id = a.supplier_id AND sp.article_id = a.id
   WHERE u.kind <> 'ESTERNO' AND (u.struttura_id IS NULL OR s.id IS NOT NULL)`;
/** Proposte di riordino: tutte le coppie ubicazione e articolo sotto la scorta minima, con quantità, fonte e valore stimato. */
export async function fabbisogni() {
  const rows = await many(SQL_STATO);
  return rows.map((x) => {
    const min = x.min_qty ?? x.min_stock_packs; const max = x.max_qty ?? Math.ceil(x.min_stock_packs * 1.5);
    const da_ordinare = propostaRiordino({ giacenza: x.giacenza, in_arrivo: x.in_arrivo, min, max });
    const fonte = x.kind === 'SEDE' ? (x.source === 'TD' ? 'Trasferimento dal Magazzino TD' : x.source === 'AMAZON' ? 'Acquisto su Amazon Business' : 'Trasferimento dal Magazzino Esterno (Silva)')
      : x.fornitore ? `Acquisto da ${x.fornitore}` : 'Fornitore da indicare';
    return { ...x, min, max, livello_proprio: x.min_qty != null, da_ordinare, fonte, tipo: x.kind === 'SEDE' ? 'ORDINE_STRUTTURA' : 'ORDINE_ACQUISTO',
      ubicazione_nome: NOME_UBICAZIONE[x.ubicazione] || x.struttura, valore: x.prezzo != null ? r2(da_ordinare * x.prezzo) : null, generabile: x.kind === 'SEDE' || Boolean(x.supplier_id && x.canale === 'EMAIL') };
  }).filter((x) => x.da_ordinare > 0).sort((a, b) => (a.giacenza / a.min) - (b.giacenza / b.min) || a.name.localeCompare(b.name));
}
/** Livelli proposti dai consumi del registro negli ultimi mesi conclusi (consumi e rettifiche in meno). */
export async function livelliProposti({ mesi = 3, ubicazione = null, fattore = 1.5 } = {}) {
  const n = Math.min(12, Math.max(1, Number(mesi) || 3));
  const rows = await many(`SELECT l.ubicazione, l.kind, l.struttura_id, s.name AS struttura, a.id AS article_id, a.code, a.name, -sum(l.qty)::float AS consumo, lv.min_qty, lv.max_qty
      FROM stock_ledger l JOIN articles a ON a.id = l.article_id AND a.active LEFT JOIN strutture_v s ON s.id = l.struttura_id LEFT JOIN stock_levels lv ON lv.ubicazione = l.ubicazione AND lv.article_id = l.article_id
     WHERE l.kind <> 'ESTERNO' AND (l.tipo = 'CONSUMO' OR (l.tipo = 'RETTIFICA' AND l.qty < 0) OR (l.tipo = 'TRASFERIMENTO' AND l.qty < 0))
       AND l.at >= date_trunc('month', now() AT TIME ZONE 'Europe/Rome') - make_interval(months => $1) AND l.at < date_trunc('month', now() AT TIME ZONE 'Europe/Rome')
       AND ($2::text IS NULL OR l.ubicazione = $2)
     GROUP BY l.ubicazione, l.kind, l.struttura_id, s.name, a.id, a.code, a.name, lv.min_qty, lv.max_qty HAVING -sum(l.qty) > 0 ORDER BY l.ubicazione, a.name`, [n, ubicazione]);
  return rows.map((x) => { const media = Math.round((x.consumo / n) * 10) / 10; const p = livelliDaConsumo(media, fattore);
    return { ...x, mesi: n, media, min_proposta: p?.min ?? null, max_proposta: p?.max ?? null, ubicazione_nome: NOME_UBICAZIONE[x.ubicazione] || x.struttura, diverso: p ? (x.min_qty !== p.min || x.max_qty !== p.max) : false }; });
}
export async function salvaLivelli(righe, userId) {
  let n = 0;
  await tx(async (c) => {
    for (const x of righe) {
      if (!/^(TD|LAB_COLD|LAB_WARM|SEDE_\d+)$/.test(x.ubicazione)) throw bad(`Ubicazione non valida: ${x.ubicazione}`);
      if (x.min_qty == null || x.min_qty === '') { n += (await c.query('DELETE FROM stock_levels WHERE ubicazione=$1 AND article_id=$2', [x.ubicazione, x.article_id])).rowCount; continue; }
      const min = Math.round(Number(x.min_qty)); const max = Math.round(Number(x.max_qty ?? x.min_qty));
      if (!(min >= 0) || max < min) throw bad('Scorta massima inferiore alla minima');
      await c.query(`INSERT INTO stock_levels (ubicazione, article_id, min_qty, max_qty, updated_by) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (ubicazione, article_id) DO UPDATE SET min_qty=$3, max_qty=$4, updated_by=$5, updated_at=now()`, [x.ubicazione, x.article_id, min, max, userId]); n++;
    }
  });
  return n;
}

// ---------------------------------------------------------------- ordini d'acquisto
const PO_SEL = `SELECT po.*, f.name AS fornitore, f.email AS fornitore_email, f.code AS fornitore_code,
    (SELECT count(*)::int FROM purchase_order_lines l WHERE l.po_id=po.id) AS righe,
    (SELECT coalesce(sum(l.qty),0)::int FROM purchase_order_lines l WHERE l.po_id=po.id) AS confezioni,
    (SELECT coalesce(sum(l.qty_received),0)::int FROM purchase_order_lines l WHERE l.po_id=po.id) AS ricevute,
    (SELECT round(coalesce(sum(l.qty * l.unit_price),0), 2)::float FROM purchase_order_lines l WHERE l.po_id=po.id) AS totale,
    (SELECT round(coalesce(sum(l.qty * l.unit_price * a.vat_rate / 100),0), 2)::float FROM purchase_order_lines l JOIN articles a ON a.id=l.article_id WHERE l.po_id=po.id) AS iva,
    (SELECT count(*)::int FROM purchase_order_lines l WHERE l.po_id=po.id AND l.unit_price IS NULL) AS senza_prezzo
  FROM purchase_orders po JOIN suppliers f ON f.id=po.supplier_id`;
export const elencoAcquisti = () => many(`${PO_SEL} ORDER BY (po.status IN ('RICEVUTO','ANNULLATO')), po.created_at DESC LIMIT 300`);
export async function ordineAcquisto(id) {
  const o = await one(`${PO_SEL} WHERE po.id=$1`, [id]); if (!o) throw notFound('Ordine d\'acquisto non trovato');
  o.lines = await many(`SELECT l.id, l.article_id, a.code, a.supplier_code, a.name, a.source, a.lab_section, coalesce(nullif(a.pack_label, ''), 'confezione') AS pack_label, l.qty, l.unit_price::float AS unit_price, l.qty_received, a.vat_rate::float AS vat_rate,
      CASE WHEN l.unit_price IS NULL THEN NULL ELSE round(l.qty * l.unit_price, 2)::float END AS importo
    FROM purchase_order_lines l JOIN articles a ON a.id=l.article_id WHERE l.po_id=$1 ORDER BY a.name`, [id]);
  o.receipts = await many(`SELECT r.id, r.line_id, r.qty, r.lot, r.expiry::text AS expiry, r.ddt, r.received_on::text AS received_on, r.user_name, a.name FROM purchase_receipts r JOIN purchase_order_lines l ON l.id=r.line_id JOIN articles a ON a.id=l.article_id WHERE r.po_id=$1 ORDER BY r.id`, [id]);
  return o;
}
/** Crea un ordine d'acquisto in bozza per un fornitore. righe: [{ article_id, qty, unit_price? }]. Solo articoli di Magazzino Laboratorio e Magazzino TD. */
export async function creaAcquisto({ supplier_id, righe, notes = null, lab_order_id = null, expected_at = null }, user) {
  const f = await one('SELECT * FROM suppliers WHERE id=$1 AND active', [supplier_id]); if (!f) throw bad('Fornitore inesistente o non attivo');
  if (f.channel !== 'EMAIL') throw bad(`${f.name} è collegato via API: l'ordine parte dal suo canale, non da un ordine d'acquisto`);
  const piene = (righe || []).filter((x) => Number(x.qty) > 0); if (!piene.length) throw bad('Nessuna riga con quantità');
  return tx(async (c) => {
    const anno = todayRome().slice(0, 4);
    const n = Number((await c.query(`SELECT coalesce(max(substring(number from '^OA-${anno}-([0-9]+)$')::int), 0) + 1 AS n FROM purchase_orders WHERE number LIKE 'OA-${anno}-%'`)).rows[0].n);
    const number = `OA-${anno}-${String(n).padStart(4, '0')}`;
    const po = (await c.query(`INSERT INTO purchase_orders (number, supplier_id, notes, lab_order_id, expected_at, created_by, created_by_name) VALUES ($1,$2,$3,$4,$5::date,$6,$7) RETURNING id`,
      [number, f.id, notes, lab_order_id, expected_at || (f.lead_time_days != null ? new Date(Date.now() + f.lead_time_days * 86400000).toISOString().slice(0, 10) : null), user?.id || null, user?.full_name || null])).rows[0];
    for (const x of piene) {
      const a = (await c.query(`SELECT a.id, a.name, a.source, a.unit_price, sp.price FROM articles a LEFT JOIN supplier_prices sp ON sp.article_id=a.id AND sp.supplier_id=$2 WHERE a.id=$1`, [x.article_id, f.id])).rows[0];
      if (!a) throw bad('Articolo inesistente');
      if (a.source === 'AMAZON') throw bad(`${a.name}: gli articoli Amazon Business si ordinano dal loro canale`);   // v0.99.78: anche la merce custodita da Silva (Magazzino Esterno)
      const prezzo = x.unit_price != null && x.unit_price !== '' ? Number(x.unit_price) : (a.price ?? a.unit_price);
      await c.query('INSERT INTO purchase_order_lines (po_id, article_id, qty, unit_price) VALUES ($1,$2,$3,$4) ON CONFLICT (po_id, article_id) DO UPDATE SET qty = purchase_order_lines.qty + EXCLUDED.qty', [po.id, a.id, Math.round(Number(x.qty)), prezzo]);
    }
    return { id: po.id, number };
  });
}
/** Dall'ordine mensile del laboratorio approvato: un ordine d'acquisto in bozza per ogni fornitore (una volta sola). */
export async function acquistiDaOrdineLab(labOrderId, user) {
  const lo = await one('SELECT id, month, status FROM lab_orders WHERE id=$1', [labOrderId]); if (!lo) throw notFound();
  if (lo.status !== 'APPROVATO') throw bad('L\'ordine del laboratorio va prima approvato');
  if (await one(`SELECT 1 FROM purchase_orders WHERE lab_order_id=$1 AND status <> 'ANNULLATO'`, [lo.id])) throw bad('Gli ordini d\'acquisto di questo ordine del laboratorio esistono già');
  const righe = await many(`SELECT l.article_id, l.qty, l.unit_price, a.name, a.supplier_id, f.channel FROM lab_order_lines l JOIN articles a ON a.id=l.article_id LEFT JOIN suppliers f ON f.id=a.supplier_id WHERE l.order_id=$1 AND l.qty > 0`, [lo.id]);
  const perForn = new Map(); const senza = [];
  for (const x of righe) { if (!x.supplier_id || x.channel !== 'EMAIL') { senza.push(x.name); continue; } (perForn.get(x.supplier_id) || perForn.set(x.supplier_id, []).get(x.supplier_id)).push(x); }
  const creati = [];
  for (const [sid, rr] of perForn) creati.push(await creaAcquisto({ supplier_id: sid, righe: rr, lab_order_id: lo.id, notes: `Ordine mensile del laboratorio ${lo.month}` }, user));
  return { creati, senza_fornitore: senza };
}
export async function modificaAcquisto(id, { righe = null, notes, expected_at }, user) {
  const o = await ordineAcquisto(id); if (o.status !== 'BOZZA') throw bad('Si modifica solo un ordine in bozza');
  await tx(async (c) => {
    if (notes !== undefined || expected_at !== undefined) await c.query('UPDATE purchase_orders SET notes=coalesce($2, notes), expected_at=coalesce($3::date, expected_at), updated_at=now() WHERE id=$1', [id, notes ?? null, expected_at || null]);
    for (const x of righe || []) {
      if (!(Number(x.qty) > 0)) await c.query('DELETE FROM purchase_order_lines WHERE id=$1 AND po_id=$2', [x.line_id, id]);
      else await c.query('UPDATE purchase_order_lines SET qty=$3, unit_price=$4 WHERE id=$1 AND po_id=$2', [x.line_id, id, Math.round(Number(x.qty)), x.unit_price === '' || x.unit_price == null ? null : Number(x.unit_price)]);
    }
    if (!Number((await c.query('SELECT count(*)::int AS n FROM purchase_order_lines WHERE po_id=$1', [id])).rows[0].n)) throw bad('L\'ordine resterebbe senza righe: annullalo');
  });
  return { ok: true, by: user?.id };
}
export function pdfAcquisto(o) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, bufferPages: true, info: { Title: `Ordine d'acquisto ${o.number}`, Author: 'Toscana Diagnostica S.r.l.', Creator: 'Suite TD' } });
    doc.registerFont('R', path.join(FONT, 'LiberationSans-Regular.ttf')); doc.registerFont('B', path.join(FONT, 'LiberationSans-Bold.ttf'));
    const pezzi = []; doc.on('data', (c) => pezzi.push(c)); doc.on('end', () => resolve(Buffer.concat(pezzi))); doc.on('error', reject);
    const M = 36, W = 595.28, H = 841.89, CW = W - 2 * M, TEAL = '#1C505E', GREY = '#5B6B70', INK = '#0F2A33';
    const eur = (n) => (n == null ? 'n.d.' : new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n));
    const it = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10).split('-').reverse().join('/') : '');
    const col = [{ t: 'Codice', w: 80 }, { t: 'Descrizione', w: 240 }, { t: 'Confezione', w: 70 }, { t: 'Quantità', w: 44, r: 1 }, { t: 'Prezzo', w: 44, r: 1 }, { t: 'Importo', w: CW - 478, r: 1 }];
    let y = 0;
    const testata = () => { doc.rect(M, y, CW, 15).fill(TEAL); let x = M; doc.font('B').fontSize(7).fillColor('#FFFFFF'); for (const c of col) { doc.text(c.t, x + 3, y + 4.5, { width: c.w - 6, align: c.r ? 'right' : 'left', lineBreak: false }); x += c.w; } y += 15; };
    const pagina = () => { doc.addPage(); cartaFascia(doc, { titolo: `Ordine d'acquisto ${o.number}`, margine: M }); y = 74; };
    pagina();
    doc.font('B').fontSize(11).fillColor(INK).text(`Spett.le ${o.fornitore}`, M, y); y = doc.y + 4;
    doc.font('R').fontSize(9).fillColor(GREY).text(`Ordine ${o.number} del ${it(o.sent_at || o.created_at)}${o.expected_at ? ` · consegna richiesta entro il ${it(o.expected_at)}` : ''}`, M, y, { width: CW }); y = doc.y + 2;
    doc.text('Consegna: Toscana Diagnostica S.r.l., Via di Pratignone 13/4, 50019 Sesto Fiorentino (FI). Indicare il numero d\'ordine sul documento di trasporto e in fattura.', M, y, { width: CW }); y = doc.y + 2;
    if (o.notes) { doc.text(`Note: ${o.notes}`, M, y, { width: CW }); y = doc.y + 2; }
    y += 8; testata();
    o.lines.forEach((x, i) => {
      doc.font('R').fontSize(7.6); const h = Math.max(13, doc.heightOfString(x.name, { width: col[1].w - 6 }) + 5);
      if (y + h > H - 70) { pagina(); testata(); }
      if (i % 2) doc.rect(M, y, CW, h).fill('#F3F7F8');
      const v = [x.supplier_code || x.code, x.name, x.pack_label, String(x.qty), eur(x.unit_price), x.importo == null ? '' : eur(x.importo)];
      let cx = M; col.forEach((c, k) => { doc.font(k === 3 ? 'B' : 'R').fontSize(7.6).fillColor(INK).text(v[k], cx + 3, y + 3, { width: c.w - 6, align: c.r ? 'right' : 'left' }); cx += c.w; });
      y += h;
    });
    if (y > H - 100) pagina(); y += 6; doc.moveTo(M, y).lineTo(W - M, y).lineWidth(0.8).strokeColor(TEAL).stroke(); y += 6;
    doc.font('B').fontSize(9.5).fillColor(INK).text(`Totale: ${o.righe} articoli, ${o.confezioni} confezioni`, M, y); doc.text(`Imponibile € ${eur(o.totale)} · IVA € ${eur(o.iva)} · Totale € ${eur(r2(o.totale + o.iva))}`, M, y, { width: CW, align: 'right' }); y = doc.y + 4;
    if (o.senza_prezzo) doc.font('R').fontSize(7.5).fillColor(GREY).text(`${o.senza_prezzo} articoli senza prezzo concordato: si chiede conferma del prezzo.`, M, y);
    const n = doc.bufferedPageRange().count;
    for (let i = 0; i < n; i++) { doc.switchToPage(i); doc.font('R').fontSize(6.8).fillColor(GREY).text(`Suite TD · Ordini e Magazzino · pagina ${i + 1} di ${n}`, M, H - 41, { width: CW, align: 'right', lineBreak: false }); }
    doc.end();
  });
}
/** Invio al fornitore: email con il PDF. Da quel momento l'ordine non si modifica e attende l'entrata merci. */
export async function inviaAcquisto(id, user, { ripeti = false } = {}) {
  const o = await ordineAcquisto(id);
  if (!(o.status === 'BOZZA' || (ripeti && ['INVIATO', 'PARZIALE'].includes(o.status)))) throw bad(`Ordine ${o.status}: non si invia`);
  if (!o.fornitore_email) throw bad(`${o.fornitore} non ha un'email per gli ordini: completala in Anagrafiche › Fornitori`);
  const pdf = await pdfAcquisto(o);
  const out = await sendMail({ kind: 'ORDINE_ACQUISTO', from: await mittenteOrdini(), refKey: ripeti ? `OA:${o.id}:${Date.now()}` : `OA:${o.id}`, to: o.fornitore_email, sentBy: user?.id || null,
    subject: `Ordine d'acquisto ${o.number} · Toscana Diagnostica`, title: `Ordine d'acquisto ${o.number}`,
    body: `Gentili ${o.fornitore},\n\nin allegato l'ordine d'acquisto ${o.number}: ${o.righe} articoli, ${o.confezioni} confezioni${o.expected_at ? `, consegna richiesta entro il ${String(o.expected_at instanceof Date ? o.expected_at.toISOString() : o.expected_at).slice(0, 10).split('-').reverse().join('/')}` : ''}.\n\nVi chiediamo conferma dell'ordine e della data di consegna rispondendo a questo messaggio, e di indicare il numero d'ordine sul documento di trasporto e in fattura.\n\nArea Operations · Toscana Diagnostica`,
    attachment: { filename: `${o.number}.pdf`, content: pdf } });
  // senza posta configurata l'ordine passa comunque a INVIATO: il PDF si scarica e si manda a mano, e resta scritto come è andata
  await q(`UPDATE purchase_orders SET status = CASE WHEN status='BOZZA' THEN 'INVIATO' ELSE status END, sent_at=now(), sent_to=$2, sent_status=$3, sent_by_name=$4, updated_at=now() WHERE id=$1`, [id, o.fornitore_email, out.status, user?.full_name || null]);
  return { ok: true, invio: out.status, errore: out.error || null, to: o.fornitore_email };
}
/** Entrata merci: per riga le confezioni arrivate, con lotto e scadenza. Carica Magazzino Laboratorio o Magazzino TD (e il registro). */
export async function entrataAcquisto(id, { righe, data = null, ddt = null, bolla = null }, user) {
  const o = await ordineAcquisto(id);
  if (!['INVIATO', 'PARZIALE'].includes(o.status)) throw bad(o.status === 'BOZZA' ? 'L\'ordine va prima inviato al fornitore' : `Ordine ${o.status}: nessuna entrata da registrare`);
  const giorno = data || todayRome(); if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno) || giorno > todayRome()) throw bad('Data di arrivo non valida');
  const arrivi = (righe || []).map((x) => ({ ...x, n: Math.round(Number(x.qty) || 0), l: o.lines.find((y) => y.id === Number(x.line_id)) })).filter((x) => x.n > 0);
  if (!arrivi.length) throw bad('Indica almeno una confezione arrivata');
  for (const x of arrivi) { if (!x.l) throw bad('Riga inesistente'); if (x.l.qty_received + x.n > x.l.qty) throw bad(`${x.l.name}: arrivate ${x.l.qty_received + x.n} confezioni su ${x.l.qty} ordinate. Se il fornitore ha consegnato di più, registra l'eccedenza con un carico a parte`); }
  let caricate = 0;
  for (const x of arrivi) {
    const nota = `Ordine d'acquisto ${o.number}${ddt ? ` · DDT ${ddt}` : ''}`;
    // merce custodita da Silva: il carico lo fa Silva nel Magazzino Esterno e arriva con la lettura delle giacenze; qui resta l'entrata
    if (!['LAB', 'TD'].includes(x.l.source)) { /* nessun movimento della Suite */ }
    else if (x.l.source === 'LAB') await registraMovimentoLab({ article_id: x.l.article_id, kind: 'CARICO', qty: x.n, movement_date: giorno, unit_price: x.l.unit_price, lot: x.lot || null, expiry: x.expiry || null, note: nota }, user?.id || null);
    else await registraMovimento({ article_id: x.l.article_id, kind: 'CARICO', qty: x.n, lot: x.lot || null, expiry: x.expiry || null, note: nota }, user?.id || null);
    await q('UPDATE purchase_order_lines SET qty_received = qty_received + $2 WHERE id=$1', [x.l.id, x.n]);
    await q('INSERT INTO purchase_receipts (po_id, line_id, qty, lot, expiry, ddt, received_on, user_id, user_name, delivery_note_id) VALUES ($1,$2,$3,$4,$5::date,$6,$7::date,$8,$9,$10)', [o.id, x.l.id, x.n, x.lot || null, x.expiry || null, ddt, giorno, user?.id || null, user?.full_name || null, bolla]);
    caricate += x.n;
  }
  const dopo = await many('SELECT qty, qty_received FROM purchase_order_lines WHERE po_id=$1', [id]); const stato = statoOrdineAcquisto(dopo);
  await q(`UPDATE purchase_orders SET status=$2, received_at = CASE WHEN $2='RICEVUTO' THEN now() ELSE received_at END, updated_at=now() WHERE id=$1`, [id, stato]);
  return { ok: true, caricate, status: stato, residuo: dopo.reduce((s, l) => s + Math.max(0, l.qty - l.qty_received), 0) };
}
export async function annullaAcquisto(id, motivo) {
  const o = await ordineAcquisto(id);
  if (!['BOZZA', 'INVIATO'].includes(o.status)) throw bad('Si annulla solo un ordine senza merce ricevuta');
  if (o.status === 'INVIATO' && !String(motivo || '').trim()) throw bad('Un ordine già inviato si annulla con il motivo: avvisa anche il fornitore');
  await q(`UPDATE purchase_orders SET status='ANNULLATO', cancelled_at=now(), cancel_reason=$2, updated_at=now() WHERE id=$1`, [id, motivo || null]);
  return { ok: true };
}

/** Casella da cui partono ordini d'acquisto e indagini di mercato (impostazione orders_sender, predefinita ordini@toscanadiagnostica.it). */
export const mittenteOrdini = async () => String((await getSetting('orders_sender', 'ordini@toscanadiagnostica.it')) || '').trim() || null;

// ---------------------------------------------------------------- budget delle spese minute
/** Spesa Amazon Business del mese per struttura: totale accettato da Amazon, altrimenti quantità × prezzo atteso. */
export async function budgetMese(mese = todayRome().slice(0, 7)) {
  return many(`SELECT s.id AS struttura_id, s.name, s.kind, b.monthly_amount::float AS budget,
      coalesce((SELECT sum(coalesce(o.amazon_total, (SELECT sum(coalesce(l.qty_approved, l.qty_requested, 0) * coalesce(a.amazon_price, 0)) FROM order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=o.id)))
        FROM orders o WHERE o.struttura_id=s.id AND o.channel='AMAZON' AND o.status <> 'ANNULLATO' AND to_char(coalesce(o.approved_at, o.created_at) AT TIME ZONE 'Europe/Rome', 'YYYY-MM') = $1), 0)::float AS speso
    FROM strutture_v s LEFT JOIN site_budgets b ON b.struttura_id=s.id WHERE s.active AND NOT s.delivery_point AND s.kind IN ('SEDE','LAB') ORDER BY s.name`, [mese]);
}
/** null = dentro il budget o nessun budget; altrimenti il testo del superamento. */
export async function fuoriBudget(strutturaId, importoNuovo = 0, mese = todayRome().slice(0, 7)) {
  const b = (await budgetMese(mese)).find((x) => x.struttura_id === strutturaId);
  if (!b || b.budget == null) return null;
  const tot = r2(b.speso + Number(importoNuovo || 0));
  return tot > b.budget ? `budget mensile delle spese minute di ${b.name} superato: ${tot.toFixed(2)} su ${b.budget.toFixed(2)} euro` : null;
}

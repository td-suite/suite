// Ordine mensile del laboratorio (v0.99.62, CEO 05/12/2026).
// 1. Il laboratorio conta il Magazzino Laboratorio (confermaConta): le differenze diventano rettifiche legate all'ordine.
// 2. Consumo del periodo = quanto è uscito tra la conta precedente (o la situazione di partenza) e questa: scarichi e rettifiche, mai
//    negativo, riportato a 30 giorni. Consumo medio = media con i due mesi precedenti quando ci sono.
// 3. Scorta obiettivo ("gold standard") = consumo medio x 1,5, arrotondata per eccesso. Da ordinare = scorta obiettivo - giacenza.
// 4. Il COO approva nella Suite (può correggere le quantità): solo allora XLSX e PDF partono a Procurement e Finance.
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { one, many, tx } from '../db.js';
import { bad, notFound, forbidden, getSetting, r2 } from './util.js';
import { sendMail } from './mailer.js';
import { SEZIONI } from './magazzinoLab.js';
import { cartaFascia } from '../../../lib/cartaPdf.js';

const FONT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'business', 'assets');
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
export const meseTxt = (m) => `${MESI[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const it = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const iso = (d) => (d instanceof Date ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const giorniTra = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/** Regola pura: consumo del periodo riportato a 30 giorni, media, scorta obiettivo, quantità da ordinare. */
export function calcolaRiga({ uscite, giorni, precedenti = [], giacenza, fattore = 1.5 }) {
  const consumo = r2(Math.max(0, uscite) * (giorni >= 7 ? 30 / giorni : 1));   // periodi cortissimi non si proiettano sul mese
  const serie = [consumo, ...precedenti.slice(0, 2).map(Number)];
  const media = r2(serie.reduce((t, x) => t + x, 0) / serie.length);
  const obiettivo = Math.ceil(r2(media * fattore));
  return { consumo, media, mesi: serie.length, obiettivo, da_ordinare: Math.max(0, obiettivo - giacenza) };
}

export async function chiApprova(user) {
  if (user?.role === 'SUPERADMIN') return true;
  const elenco = String(await getSetting('lab_order_approvers', '') || '').toLowerCase().split(/[;,\s]+/).filter(Boolean);
  return elenco.includes(String(user?.email || '').toLowerCase());
}

/** Dati per la conta: articoli attivi del Magazzino Laboratorio con la giacenza a sistema, e l'ordine del mese se c'è già. */
export async function datiConta(month) {
  const articoli = await many(`SELECT a.id, a.supplier_code, a.name, a.lab_section, a.supplier, a.pack_label, coalesce((SELECT sum(qty) FROM lab_stock_movements m WHERE m.article_id=a.id), 0)::int AS giacenza
    FROM articles a WHERE a.source='LAB' AND a.active ORDER BY a.lab_section, a.supplier NULLS LAST, a.name`);
  const esistente = await one(`SELECT id, status, count_date FROM lab_orders WHERE month=$1 AND status <> 'ANNULLATO'`, [month]);
  const ultimo = await one(`SELECT count_date FROM lab_orders WHERE status <> 'ANNULLATO' ORDER BY count_date DESC LIMIT 1`);
  const partenza = await one(`SELECT min(movement_date) AS d FROM lab_stock_movements WHERE kind='INIZIALE'`);
  return { month, sezioni: SEZIONI, articoli, esistente: esistente ? { ...esistente, count_date: iso(esistente.count_date) } : null, periodo_da: ultimo ? iso(ultimo.count_date) : partenza?.d ? iso(partenza.d) : null };
}

/** Conferma della conta del mese: rettifiche, calcolo e ordine da approvare. righe = [{ article_id, qty }] solo per le giacenze contate. */
export async function confermaConta({ month, count_date, righe = [], note = null }, user) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw bad('Mese non valido');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(count_date || ''))) throw bad('Data della conta non valida');
  const fattore = Number(await getSetting('lab_order_factor', '1.5')) || 1.5;
  return tx(async (c) => {
    await c.query('LOCK TABLE lab_orders IN SHARE ROW EXCLUSIVE MODE');
    if ((await c.query(`SELECT 1 FROM lab_orders WHERE month=$1 AND status <> 'ANNULLATO'`, [month])).rows[0]) throw bad(`La giacenza di ${meseTxt(month)} è già stata confermata: per rifarla annulla prima l'ordine del mese`);
    const prec = (await c.query(`SELECT id, count_date FROM lab_orders WHERE status <> 'ANNULLATO' ORDER BY count_date DESC LIMIT 1`)).rows[0];
    const partenza = (await c.query(`SELECT min(movement_date) AS d FROM lab_stock_movements WHERE kind='INIZIALE'`)).rows[0]?.d;
    const da = prec ? iso(prec.count_date) : partenza ? iso(partenza) : null;
    if (!da) throw bad('Manca la situazione di partenza del Magazzino Laboratorio');
    const giorni = giorniTra(da, count_date);
    if (giorni < 1) throw bad(`La data della conta deve essere successiva al ${it(da)}`);
    const o = (await c.query(`INSERT INTO lab_orders (month, count_date, period_from, days, factor, note, counted_by, counted_by_name) VALUES ($1,$2::date,$3::date,$4,$5,$6,$7,$8) RETURNING id`,
      [month, count_date, da, giorni, fattore, note || null, user?.id || null, user?.full_name || user?.email || null])).rows[0];
    const art = (await c.query(`SELECT a.id, a.name, a.unit_price, coalesce((SELECT sum(qty) FROM lab_stock_movements m WHERE m.article_id=a.id), 0)::int AS giacenza
      FROM articles a WHERE a.source='LAB' AND a.active ORDER BY a.id FOR UPDATE OF a`)).rows;
    const contate = new Map(righe.map((x) => [Number(x.article_id), Math.round(Number(x.qty))]));
    for (const [id, q] of contate) { if (!art.some((a) => a.id === id)) throw bad('Articolo non del Magazzino Laboratorio'); if (!Number.isInteger(q) || q < 0) throw bad('Le giacenze contate sono confezioni intere, non negative'); }
    let rettifiche = 0;
    for (const a of art) {
      const q = contate.has(a.id) ? contate.get(a.id) : a.giacenza; const diff = q - a.giacenza;
      if (diff !== 0) { rettifiche++; await c.query(`INSERT INTO lab_stock_movements (article_id, kind, qty, unit_price, movement_date, note, user_id, lab_order_id) VALUES ($1,'RETTIFICA',$2,$3,$4::date,$5,$6,$7)`,
        [a.id, diff, a.unit_price, count_date, `Giacenza mensile ${meseTxt(month)}`, user?.id || null, o.id]); }
      a.contata = q;
    }
    // uscite del periodo: scarichi e rettifiche (anche quelle appena scritte) dopo l'inizio del periodo e fino alla conta
    const usc = new Map((await c.query(`SELECT article_id, -sum(qty)::int AS u FROM lab_stock_movements WHERE kind IN ('SCARICO','RETTIFICA') AND movement_date > $1::date AND movement_date <= $2::date GROUP BY article_id`, [da, count_date])).rows.map((x) => [x.article_id, Number(x.u)]));
    const storico = new Map();
    for (const x of (await c.query(`SELECT l.article_id, l.consumption FROM lab_order_lines l JOIN lab_orders p ON p.id=l.order_id WHERE p.status <> 'ANNULLATO' AND p.id <> $1 ORDER BY p.count_date DESC`, [o.id])).rows) { const v = storico.get(x.article_id) || []; v.push(Number(x.consumption)); storico.set(x.article_id, v); }
    let righeOrdine = 0;
    for (const a of art) {
      const k = calcolaRiga({ uscite: usc.get(a.id) || 0, giorni, precedenti: storico.get(a.id) || [], giacenza: a.contata, fattore });
      if (!a.contata && !k.consumo && !k.obiettivo && a.giacenza === 0) continue;   // articolo fermo e senza scorta: fuori dal prospetto
      righeOrdine++;
      await c.query(`INSERT INTO lab_order_lines (order_id, article_id, stock_before, stock, consumption, avg_consumption, months_used, target, qty_proposed, qty, unit_price) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10)`,
        [o.id, a.id, a.giacenza, a.contata, k.consumo, k.media, k.mesi, k.obiettivo, k.da_ordinare, a.unit_price]);
    }
    return { id: o.id, rettifiche, righe: righeOrdine, giorni, periodo_da: da };
  });
}

const SQL_RIGHE = `SELECT l.id, l.article_id, a.supplier_code, a.name, a.lab_section, a.supplier, a.pack_label, l.stock_before, l.stock, l.consumption, l.avg_consumption, l.months_used, l.target, l.qty_proposed, l.qty, l.unit_price
  FROM lab_order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=$1 ORDER BY a.supplier NULLS LAST, a.lab_section, a.name`;
export async function ordine(id) {
  const o = await one('SELECT * FROM lab_orders WHERE id=$1', [id]); if (!o) throw notFound('Ordine del laboratorio inesistente');
  const righe = (await many(SQL_RIGHE, [id])).map((x) => ({ ...x, consumption: Number(x.consumption), avg_consumption: Number(x.avg_consumption), unit_price: x.unit_price != null ? Number(x.unit_price) : null,
    importo: x.unit_price != null ? r2(x.qty * Number(x.unit_price)) : null }));
  const ord = righe.filter((x) => x.qty > 0);
  return { ...o, count_date: iso(o.count_date), period_from: iso(o.period_from), factor: Number(o.factor), righe,
    totali: { articoli: ord.length, confezioni: ord.reduce((t, x) => t + x.qty, 0), importo: r2(ord.reduce((t, x) => t + (x.importo || 0), 0)), senza_prezzo: ord.filter((x) => x.unit_price == null).length, fornitori: new Set(ord.map((x) => x.supplier || '')).size } };
}
export const elenco = () => many(`SELECT o.id, o.month, o.count_date::text AS count_date, o.status, o.counted_by_name, o.approved_by_name, o.approved_at, o.sent_at, o.sent_status,
    (SELECT count(*)::int FROM lab_order_lines l WHERE l.order_id=o.id AND l.qty > 0) AS articoli, (SELECT coalesce(sum(l.qty),0)::int FROM lab_order_lines l WHERE l.order_id=o.id) AS confezioni,
    (SELECT coalesce(sum(l.qty * l.unit_price),0)::float FROM lab_order_lines l WHERE l.order_id=o.id) AS importo FROM lab_orders o ORDER BY o.count_date DESC, o.id DESC`);

export async function modificaRiga(orderId, lineId, qty) {
  const o = await one('SELECT status FROM lab_orders WHERE id=$1', [orderId]); if (!o) throw notFound();
  if (o.status !== 'DA_APPROVARE') throw bad('L\'ordine non è più modificabile');
  const q = Math.round(Number(qty)); if (!Number.isInteger(q) || q < 0 || q > 100000) throw bad('Quantità non valida');
  const r = await one('UPDATE lab_order_lines SET qty=$3 WHERE id=$2 AND order_id=$1 RETURNING id', [orderId, lineId, q]); if (!r) throw notFound();
  return { ok: true };
}

/** Annulla un ordine non ancora approvato: le rettifiche della conta vengono tolte e la giacenza torna quella di prima. */
export async function annulla(id, user) {
  return tx(async (c) => {
    const o = (await c.query('SELECT * FROM lab_orders WHERE id=$1 FOR UPDATE', [id])).rows[0]; if (!o) throw notFound();
    if (o.status !== 'DA_APPROVARE') throw bad('Si annulla solo un ordine ancora da approvare');
    if ((await c.query(`SELECT 1 FROM lab_orders WHERE status <> 'ANNULLATO' AND count_date > $1`, [o.count_date])).rows[0]) throw bad('Esiste una conta successiva: annulla prima quella');
    await c.query('DELETE FROM lab_stock_movements WHERE lab_order_id=$1', [id]);
    await c.query(`UPDATE lab_orders SET status='ANNULLATO', cancelled_at=now(), cancelled_by_name=$2 WHERE id=$1`, [id, user?.full_name || user?.email || null]);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- documenti
export const nomeFile = (o, est) => `Ordine_mensile_laboratorio_${o.month}.${est}`;
const RIGHE_DOC = (o) => o.righe.filter((x) => x.qty > 0);
export async function xlsxOrdine(o) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Suite TD · Ordini e Magazzino';
  const ws = wb.addWorksheet('Ordine'); const eu = '#,##0.00';
  ws.addRow([`Ordine mensile del laboratorio · ${meseTxt(o.month)}`]); ws.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF1C505E' } };
  ws.addRow([`Giacenza del ${it(o.count_date)} · consumo dal ${it(o.period_from)} (${o.days} giorni) · scorta obiettivo = consumo medio mensile × ${String(o.factor).replace('.', ',')}`]);
  ws.addRow([o.status === 'APPROVATO' ? `Approvato da ${o.approved_by_name || ''} il ${it(iso(o.approved_at))}` : 'Da approvare']); ws.addRow([]);
  const H = ['Fornitore', 'Codice', 'Descrizione', 'Sezione', 'Confezione', 'Giacenza', 'Consumo medio al mese', 'Scorta obiettivo', 'Da ordinare (conf.)', 'Prezzo a confezione', 'Importo'];
  const h = ws.addRow(H); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1C505E' } }; c.alignment = { wrapText: true, vertical: 'middle' }; });
  for (const x of RIGHE_DOC(o)) ws.addRow([x.supplier || 'Fornitore non indicato', x.supplier_code, x.name, SEZIONI[x.lab_section], x.pack_label, x.stock, x.avg_consumption, x.target, x.qty, x.unit_price, x.importo]);
  ws.addRow([]); const t = ws.addRow(['Totale', '', '', '', '', '', '', '', o.totali.confezioni, '', o.totali.importo]); t.font = { bold: true };
  if (o.totali.senza_prezzo) ws.addRow([`${o.totali.senza_prezzo} articoli senza prezzo: non entrano nell'importo`]);
  ws.columns.forEach((c, i) => { c.width = [24, 16, 46, 12, 18, 10, 14, 12, 12, 13, 14][i]; }); for (const n of [7, 10, 11]) ws.getColumn(n).numFmt = eu;
  ws.views = [{ state: 'frozen', ySplit: 5 }];
  // secondo foglio: tutto il prospetto, anche ciò che non si ordina
  const w2 = wb.addWorksheet('Prospetto completo'); const h2 = w2.addRow(['Fornitore', 'Codice', 'Descrizione', 'Sezione', 'Giacenza prima della conta', 'Giacenza contata', 'Consumo del periodo (30 gg)', 'Consumo medio', 'Mesi nella media', 'Scorta obiettivo', 'Proposta', 'Da ordinare']); h2.font = { bold: true };
  for (const x of o.righe) w2.addRow([x.supplier, x.supplier_code, x.name, SEZIONI[x.lab_section], x.stock_before, x.stock, x.consumption, x.avg_consumption, x.months_used, x.target, x.qty_proposed, x.qty]);
  w2.columns.forEach((c, i) => { c.width = [24, 16, 46, 12, 14, 12, 14, 12, 10, 12, 10, 12][i]; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export function pdfOrdine(o) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, bufferPages: true, info: { Title: `Ordine mensile del laboratorio ${meseTxt(o.month)}`, Author: 'Toscana Diagnostica S.r.l.', Creator: 'Suite TD' } });
    doc.registerFont('R', path.join(FONT, 'LiberationSans-Regular.ttf')); doc.registerFont('B', path.join(FONT, 'LiberationSans-Bold.ttf'));
    const pezzi = []; doc.on('data', (c) => pezzi.push(c)); doc.on('end', () => resolve(Buffer.concat(pezzi))); doc.on('error', reject);
    const M = 36, W = 595.28, H = 841.89, CW = W - 2 * M, TEAL = '#1C505E', GREY = '#5B6B70', INK = '#0F2A33';
    const eur = (n) => (n == null ? '' : new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n));
    const col = [{ t: 'Codice', w: 66 }, { t: 'Descrizione', w: 196 }, { t: 'Giac.', w: 34, r: 1 }, { t: 'Consumo/mese', w: 52, r: 1 }, { t: 'Obiettivo', w: 44, r: 1 }, { t: 'Da ordinare', w: 48, r: 1 }, { t: 'Prezzo', w: 40, r: 1 }, { t: 'Importo', w: CW - 480, r: 1 }];
    let y = 0;
    const pagina = () => { doc.addPage(); cartaFascia(doc, { titolo: `Ordine mensile del laboratorio · ${meseTxt(o.month)}`, margine: M }); y = 74; };
    const testata = () => { doc.rect(M, y, CW, 15).fill(TEAL); let x = M; doc.font('B').fontSize(6.8).fillColor('#FFFFFF'); for (const c of col) { doc.text(c.t, x + 3, y + 4.5, { width: c.w - 6, align: c.r ? 'right' : 'left', lineBreak: false }); x += c.w; } y += 15; };
    pagina();
    doc.font('R').fontSize(8.5).fillColor(GREY).text(`Giacenza del ${it(o.count_date)} · consumo dal ${it(o.period_from)} (${o.days} giorni) · scorta obiettivo = consumo medio mensile × ${String(o.factor).replace('.', ',')}`, M, y, { width: CW }); y = doc.y + 3;
    doc.font('B').fontSize(8.5).fillColor(INK).text(o.status === 'APPROVATO' ? `Approvato da ${o.approved_by_name || ''} il ${it(iso(o.approved_at))}` : 'DA APPROVARE', M, y); y = doc.y + 8;
    const righe = RIGHE_DOC(o); let forn = null;
    if (!righe.length) doc.font('R').fontSize(10).fillColor(INK).text('Nessun articolo da ordinare: le giacenze coprono la scorta obiettivo.', M, y);
    righe.forEach((x, i) => {
      const f = x.supplier || 'Fornitore non indicato';
      if (y > H - 110) { pagina(); forn = null; }
      if (f !== forn) { forn = f; y += 4; doc.font('B').fontSize(9.5).fillColor(TEAL).text(f, M, y); y = doc.y + 3; testata(); }
      doc.font('R').fontSize(7.2); const h = Math.max(12, doc.heightOfString(x.name, { width: col[1].w - 6 }) + 5);
      if (y + h > H - 62) { pagina(); doc.font('B').fontSize(9.5).fillColor(TEAL).text(`${f} (segue)`, M, y); y = doc.y + 3; testata(); }
      if (i % 2) doc.rect(M, y, CW, h).fill('#F3F7F8');
      const v = [x.supplier_code, x.name, String(x.stock), eur(x.avg_consumption), String(x.target), String(x.qty), x.unit_price == null ? 'n.d.' : eur(x.unit_price), x.importo == null ? '' : eur(x.importo)];
      let cx = M; col.forEach((c, k) => { doc.font(k === 5 ? 'B' : 'R').fontSize(7.2).fillColor(INK).text(v[k], cx + 3, y + 3, { width: c.w - 6, align: c.r ? 'right' : 'left' }); cx += c.w; });
      y += h;
    });
    if (righe.length) { if (y > H - 100) pagina(); y += 6; doc.moveTo(M, y).lineTo(W - M, y).lineWidth(0.8).strokeColor(TEAL).stroke(); y += 6;
      doc.font('B').fontSize(9.5).fillColor(INK).text(`Totale: ${o.totali.articoli} articoli, ${o.totali.confezioni} confezioni, ${o.totali.fornitori} fornitori`, M, y); doc.text(`€ ${eur(o.totali.importo)} + IVA`, M, y, { width: CW, align: 'right' }); y = doc.y + 4;
      if (o.totali.senza_prezzo) doc.font('R').fontSize(7.5).fillColor(GREY).text(`${o.totali.senza_prezzo} articoli senza prezzo in anagrafica: non entrano nell'importo.`, M, y); }
    const n = doc.bufferedPageRange().count;
    for (let i = 0; i < n; i++) { doc.switchToPage(i); doc.font('R').fontSize(6.8).fillColor(GREY).text(`Suite TD · Ordini e Magazzino · pagina ${i + 1} di ${n}`, M, H - 41, { width: CW, align: 'right', lineBreak: false }); }
    doc.end();
  });
}

/** Approvazione del COO: da qui l'ordine non si modifica; XLSX e PDF partono a Procurement e Finance. */
export async function approva(id, user) {
  if (!(await chiApprova(user))) throw forbidden('L\'ordine mensile del laboratorio lo approva il COO');
  const prima = await one('SELECT status FROM lab_orders WHERE id=$1', [id]); if (!prima) throw notFound();
  if (prima.status !== 'DA_APPROVARE') throw bad(prima.status === 'APPROVATO' ? 'Ordine già approvato' : 'Ordine annullato');
  await one(`UPDATE lab_orders SET status='APPROVATO', approved_by=$2, approved_by_name=$3, approved_at=now() WHERE id=$1 AND status='DA_APPROVARE' RETURNING id`, [id, user?.id || null, user?.full_name || user?.email || null]);
  return { ...(await invia(id, user)), id };
}
export async function invia(id, user) {
  const o = await ordine(id); if (o.status !== 'APPROVATO') throw bad('Si invia solo un ordine approvato');
  const a = String(await getSetting('lab_order_recipients', '') || '').trim();
  if (!a) { await one(`UPDATE lab_orders SET sent_status='NESSUN_DESTINATARIO' WHERE id=$1 RETURNING id`, [id]); return { mail: 'NESSUN_DESTINATARIO' }; }
  const [xlsx, pdf] = [await xlsxOrdine(o), await pdfOrdine(o)];
  const m = await sendMail({ kind: 'ORDINE_LAB', refKey: `ORDINE_LAB:${id}:${Date.now()}`, to: a, subject: `Ordine mensile del laboratorio · ${meseTxt(o.month)} · approvato`, title: `Ordine mensile del laboratorio, ${meseTxt(o.month)}`,
    body: `In allegato l'ordine mensile del laboratorio di ${meseTxt(o.month)}, approvato da ${o.approved_by_name || ''} il ${it(iso(o.approved_at))}.\n\n${o.totali.articoli} articoli, ${o.totali.confezioni} confezioni, ${o.totali.fornitori} fornitori. Importo: € ${new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2 }).format(o.totali.importo)} + IVA${o.totali.senza_prezzo ? ` (${o.totali.senza_prezzo} articoli senza prezzo, fuori dall'importo)` : ''}.\n\nGiacenza del ${it(o.count_date)}; scorta obiettivo pari al consumo medio mensile per ${String(o.factor).replace('.', ',')}.\n\nProcurement: procedere con gli ordini ai fornitori. Finance: per l'impegno di spesa.`,
    attachments: [{ filename: nomeFile(o, 'xlsx'), content: xlsx, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, { filename: nomeFile(o, 'pdf'), content: pdf, contentType: 'application/pdf' }], sentBy: user?.id || null });
  await one(`UPDATE lab_orders SET sent_at=CASE WHEN $2='INVIATA' THEN now() ELSE sent_at END, sent_to=$3, sent_status=$2 WHERE id=$1 RETURNING id`, [id, m.status, a]);
  return { mail: m.status, error: m.error || null, destinatari: a };
}

// Valore di magazzino (v0.99.40, CEO 30/11/2026): i tre magazzini (Esterno, TD, Laboratorio) in un solo quadro, con il valore.
// È il dato che va a bilancio, quindi:
//  - il valore di ogni riga è quantità × prezzo unitario dell'articolo (IVA esclusa), arrotondato al centesimo; i totali sono la somma
//    delle righe arrotondate, calcolata in centesimi interi (nessuna deriva dei decimali);
//  - una riga senza prezzo NON è valorizzata e viene contata a parte: il totale dichiara sempre quante giacenze restano fuori;
//  - ogni cambio di prezzo resta nello storico (article_price_history) e nel registro attività;
//  - il valore vivo è provvisorio. A bilancio va la CHIUSURA: una fotografia riga per riga alla data del giorno, con le riserve
//    dichiarate e un'impronta SHA-256. Il database rifiuta modifiche e cancellazioni; un errore si corregge con una nuova versione.
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { one, many, tx } from '../db.js';
import { bad, notFound, getSetting, todayRome } from './util.js';

export const MAGAZZINI = { ESTERNO: 'Magazzino Esterno', TD: 'Magazzino TD', LAB: 'Magazzino Laboratorio' };
export const SEZIONI = { COLD: 'Cold Room', WARM: 'Warm Room' };
const centesimi = (qty, prezzo) => Math.round((Number(qty) * Number(prezzo) + Number.EPSILON) * 100);
const euro = (c) => c / 100;
const itData = (d) => String(d).slice(0, 10).split('-').reverse().join('/');

// Una riga per articolo con giacenza positiva, nei tre magazzini. Il prezzo è sempre per l'unità in cui è espressa la giacenza.
const SQL_RIGHE = `
  SELECT 'ESTERNO' AS warehouse, NULL::text AS section, a.id AS article_id, coalesce(a.silva_code, a.code) AS code, a.name, a.supplier, coalesce(nullif(g.unit, ''), a.unit) AS unit,
         g.qty::numeric AS qty, a.unit_price, a.price_verified, a.price_source
    FROM articles a JOIN (SELECT article_id, sum(qty) AS qty, max(unit) AS unit FROM warehouse_stock WHERE current GROUP BY article_id) g ON g.article_id = a.id
   WHERE a.source NOT IN ('TD', 'LAB', 'AMAZON') AND g.qty > 0
  UNION ALL
  SELECT 'TD', NULL, a.id, a.code, a.name, a.supplier, coalesce(nullif(a.pack_label, ''), 'confezione'), g.qty::numeric, a.unit_price, a.price_verified, a.price_source
    FROM articles a JOIN (SELECT article_id, sum(qty) AS qty FROM td_stock_movements GROUP BY article_id) g ON g.article_id = a.id
   WHERE a.source = 'TD' AND g.qty > 0
  UNION ALL
  SELECT 'LAB', a.lab_section, a.id, coalesce(a.supplier_code, a.code), a.name, a.supplier, coalesce(nullif(a.pack_label, ''), 'confezione'), g.qty::numeric, a.unit_price, a.price_verified, a.price_source
    FROM articles a JOIN (SELECT article_id, sum(qty) AS qty FROM lab_stock_movements GROUP BY article_id) g ON g.article_id = a.id
   WHERE a.source = 'LAB' AND g.qty > 0`;
const ORDINE = { ESTERNO: 1, TD: 2, LAB: 3 };

/** Righe valorizzate dei tre magazzini (c = connessione di una transazione, facoltativa). */
export async function righeValore(c = null) {
  const rows = c ? (await c.query(SQL_RIGHE)).rows : await many(SQL_RIGHE);
  return rows.map((r) => {
    const prezzo = r.unit_price != null ? Number(r.unit_price) : null;
    return { warehouse: r.warehouse, section: r.section, article_id: r.article_id, code: String(r.code), name: r.name, supplier: r.supplier || null, unit: r.unit || null, qty: Number(r.qty),
      unit_price: prezzo, price_verified: prezzo != null ? r.price_verified === true : null, price_source: r.price_source || null, value: prezzo != null ? euro(centesimi(r.qty, prezzo)) : null };
  }).sort((a, b) => ORDINE[a.warehouse] - ORDINE[b.warehouse] || String(a.section || '').localeCompare(String(b.section || '')) || a.code.localeCompare(b.code, 'it', { numeric: true }) || a.article_id - b.article_id);
}

/** Totali di un insieme di righe: valore in euro dalla somma dei centesimi, e ciò che resta fuori dal valore. */
export function totali(righe) {
  const senza = righe.filter((r) => r.unit_price == null);
  const nonVer = righe.filter((r) => r.unit_price != null && r.price_verified !== true);
  const aZero = righe.filter((r) => r.unit_price === 0);
  const cent = (rr) => rr.reduce((t, r) => t + (r.value != null ? Math.round(r.value * 100) : 0), 0);
  return { articoli: righe.length, quantita: Math.round(righe.reduce((t, r) => t + r.qty, 0) * 100) / 100, valore: euro(cent(righe)),
    senza_prezzo: senza.length, quantita_senza_prezzo: Math.round(senza.reduce((t, r) => t + r.qty, 0) * 100) / 100,
    prezzo_non_verificato: nonVer.length, valore_non_verificato: euro(cent(nonVer)), prezzo_zero: aZero.length };
}
const totaliPerMagazzino = (righe) => ({
  ESTERNO: totali(righe.filter((r) => r.warehouse === 'ESTERNO')), TD: totali(righe.filter((r) => r.warehouse === 'TD')), LAB: totali(righe.filter((r) => r.warehouse === 'LAB')),
  LAB_COLD: totali(righe.filter((r) => r.warehouse === 'LAB' && r.section === 'COLD')), LAB_WARM: totali(righe.filter((r) => r.warehouse === 'LAB' && r.section === 'WARM')), totale: totali(righe),
});

/** Stato delle fonti: quando è stato letto l'ultima volta il Magazzino Esterno, se il Laboratorio ha la situazione di partenza. */
async function statoFonti() {
  const feed = await getSetting('silva_last_feed_at', null);
  const lab = await one(`SELECT (SELECT count(*)::int FROM articles WHERE source='LAB') AS articoli, (SELECT min(movement_date) FROM lab_stock_movements WHERE kind='INIZIALE') AS iniziale`);
  const td = await one(`SELECT (SELECT count(*)::int FROM articles WHERE source='TD' AND active) AS articoli, (SELECT max(created_at) FROM td_stock_movements) AS ultimo`);
  const labUltimo = await one('SELECT max(created_at) AS ultimo FROM lab_stock_movements');
  return { esterno_letto_il: feed || null, esterno_letto_oggi: Boolean(feed) && new Date(feed).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }) === todayRome(),
    lab_articoli: lab.articoli, lab_iniziale: lab.iniziale ? String(lab.iniziale instanceof Date ? lab.iniziale.toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }) : lab.iniziale).slice(0, 10) : null, lab_ultimo: labUltimo.ultimo || null,
    td_articoli: td.articoli, td_ultimo: td.ultimo || null };
}

/** Riserve: tutto ciò che rende il valore incompleto o non documentato. Una chiusura le dichiara e le conserva. */
export function riserve(T, fonti) {
  const out = [];
  const n = (v) => Number(v).toLocaleString('it-IT');
  if (!fonti.esterno_letto_il) out.push({ codice: 'ESTERNO_MAI_LETTO', magazzino: 'ESTERNO', grave: true, testo: 'Il Magazzino Esterno non è mai stato letto: la sua giacenza non è nel valore.' });
  else if (!fonti.esterno_letto_oggi) out.push({ codice: 'ESTERNO_NON_AGGIORNATO', magazzino: 'ESTERNO', grave: true, testo: `Il Magazzino Esterno è aggiornato al ${new Date(fonti.esterno_letto_il).toLocaleString('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' })}, non a oggi: aggiornalo prima della chiusura.` });
  if (fonti.lab_articoli > 0 && !fonti.lab_iniziale) out.push({ codice: 'LAB_SENZA_PARTENZA', magazzino: 'LAB', grave: true, testo: 'Il Magazzino Laboratorio non ha la situazione di partenza: la sua giacenza non è nel valore.' });
  if (fonti.lab_articoli === 0) out.push({ codice: 'LAB_VUOTO', magazzino: 'LAB', grave: true, testo: 'Il Magazzino Laboratorio non ha articoli: anagrafica e situazione di partenza non sono state caricate.' });
  for (const k of ['ESTERNO', 'TD', 'LAB']) {
    const t = T[k];
    if (t.senza_prezzo) out.push({ codice: 'SENZA_PREZZO', magazzino: k, grave: true, testo: `${MAGAZZINI[k]}: ${n(t.senza_prezzo)} ${t.senza_prezzo === 1 ? 'articolo con giacenza è' : 'articoli con giacenza sono'} senza prezzo (${n(t.quantita_senza_prezzo)} unità non valorizzate): il valore è sottostimato.` });
    if (t.prezzo_non_verificato) out.push({ codice: 'PREZZO_NON_VERIFICATO', magazzino: k, grave: false, testo: `${MAGAZZINI[k]}: ${n(t.prezzo_non_verificato)} ${t.prezzo_non_verificato === 1 ? 'articolo ha' : 'articoli hanno'} un prezzo non verificato su documento, per ${t.valore_non_verificato.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}.` });
    if (t.prezzo_zero) out.push({ codice: 'PREZZO_ZERO', magazzino: k, grave: false, testo: `${MAGAZZINI[k]}: ${n(t.prezzo_zero)} ${t.prezzo_zero === 1 ? 'articolo con giacenza ha' : 'articoli con giacenza hanno'} prezzo zero (merce in omaggio o compresa in un contratto): entrano a valore zero.` });
  }
  return out;
}

const SQL_CHIUSURE = `SELECT c.id, c.closing_date, c.version, c.label, c.note, c.totals, c.reserves, c.external_feed_at, c.lines_count, c.hash, c.user_name, c.created_at,
    c.version = (SELECT max(v.version) FROM inventory_closings v WHERE v.closing_date = c.closing_date) AS valida
  FROM inventory_closings c`;
const dataDi = (d) => (d instanceof Date ? d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }) : String(d).slice(0, 10));
const chiusuraPulita = (c) => ({ ...c, closing_date: dataDi(c.closing_date) });

/** Il quadro vivo: righe, totali per magazzino, riserve, stato delle fonti e chiusure registrate. */
export async function quadro() {
  const righe = await righeValore();
  const T = totaliPerMagazzino(righe);
  const fonti = await statoFonti();
  return { oggi: todayRome(), magazzini: MAGAZZINI, sezioni: SEZIONI, righe, totali: T, fonti, riserve: riserve(T, fonti),
    chiusure: (await many(`${SQL_CHIUSURE} ORDER BY c.closing_date DESC, c.version DESC LIMIT 60`)).map(chiusuraPulita) };
}

// Impronta: data, versione e ogni riga in forma fissa. Si ricalcola dalle righe salvate per dimostrare che nulla è cambiato.
const f2 = (v) => (v == null ? '' : Number(v).toFixed(2));
const f4 = (v) => (v == null ? '' : Number(v).toFixed(4));
export function impronta(data, versione, righe) {
  const h = crypto.createHash('sha256');
  h.update(`TD-CHIUSURA-MAGAZZINO|${data}|${versione}|${righe.length}\n`);
  righe.forEach((r, i) => h.update([i + 1, r.warehouse, r.section || '', r.article_id ?? '', r.code, r.name, r.unit || '', f2(r.qty), f4(r.unit_price), r.unit_price == null ? '' : r.price_verified === true ? 'V' : 'N', f2(r.value)].join('|') + '\n'));
  return h.digest('hex');
}

/**
 * Registra la chiusura alla data di oggi (mai retrodatata: la giacenza del Magazzino Esterno è una fotografia del momento).
 * Con riserve gravi (prezzi mancanti, Esterno non aggiornato oggi, Laboratorio senza situazione di partenza) serve la conferma espressa:
 * le riserve restano scritte nella chiusura. Una seconda chiusura nella stessa data è una nuova versione, che sostituisce la precedente.
 */
export async function registraChiusura({ label, note = null, conferma_riserve = false } = {}, user = null) {
  const data = todayRome();
  const titolo = String(label || '').trim();
  if (titolo.length < 3) throw bad('Dai un nome alla chiusura (per esempio "Chiusura novembre 2026")');
  return tx(async (c) => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('orders.inventory_closing'))`);
    const righe = await righeValore(c);
    if (!righe.length) throw bad('Nessuna giacenza nei tre magazzini: non c\'è nulla da chiudere');
    const T = totaliPerMagazzino(righe);
    const fonti = await statoFonti();
    const ris = riserve(T, fonti);
    const gravi = ris.filter((r) => r.grave);
    if (gravi.length && !conferma_riserve) throw bad(`La chiusura ha ${gravi.length} ${gravi.length === 1 ? 'riserva grave' : 'riserve gravi'}: ${gravi.map((r) => r.testo).join(' ')} Sistemale, oppure conferma espressamente la chiusura con riserva.`, { riserve: ris });
    const versione = Number((await c.query('SELECT coalesce(max(version), 0) + 1 AS v FROM inventory_closings WHERE closing_date = $1::date', [data])).rows[0].v);
    const hash = impronta(data, versione, righe);
    const ch = (await c.query(`INSERT INTO inventory_closings (closing_date, version, label, note, totals, reserves, external_feed_at, lines_count, hash, user_id, user_name)
      VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`, [data, versione, titolo, String(note || '').trim() || null, JSON.stringify(T), JSON.stringify(ris), fonti.esterno_letto_il, righe.length, hash, user?.id || null, user?.full_name || null])).rows[0];
    for (let i = 0; i < righe.length; i += 400) {
      const blocco = righe.slice(i, i + 400); const v = []; const p = [];
      blocco.forEach((r, j) => { const b = j * 14; p.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11},$${b + 12},$${b + 13},$${b + 14})`);
        v.push(ch.id, i + j + 1, r.warehouse, r.section, r.article_id, r.code, r.name, r.supplier, r.unit, r.qty, r.unit_price, r.price_verified, r.price_source, r.value); });
      await c.query(`INSERT INTO inventory_closing_lines (closing_id, n, warehouse, section, article_id, code, name, supplier, unit, qty, unit_price, price_verified, price_source, value) VALUES ${p.join(',')}`, v);
    }
    return { id: ch.id, closing_date: data, version: versione, hash, totali: T, riserve: ris, righe: righe.length };
  });
}

/** Una chiusura con le sue righe e la verifica dell'impronta (integra = le righe salvate danno ancora la stessa impronta e gli stessi totali). */
export async function chiusura(id) {
  const c = await one(`${SQL_CHIUSURE} WHERE c.id = $1`, [id]);
  if (!c) throw notFound('Chiusura non trovata');
  const righe = (await many('SELECT n, warehouse, section, article_id, code, name, supplier, unit, qty, unit_price, price_verified, price_source, value FROM inventory_closing_lines WHERE closing_id = $1 ORDER BY n', [id]))
    .map((r) => ({ ...r, qty: Number(r.qty), unit_price: r.unit_price != null ? Number(r.unit_price) : null, value: r.value != null ? Number(r.value) : null }));
  const data = dataDi(c.closing_date);
  const ricalcolata = impronta(data, c.version, righe);
  const tot = totali(righe);
  return { ...chiusuraPulita(c), righe, impronta_ricalcolata: ricalcolata, integra: ricalcolata === c.hash && righe.length === c.lines_count && Math.round(tot.valore * 100) === Math.round(Number(c.totals?.totale?.valore) * 100) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Prezzi
// ---------------------------------------------------------------------------------------------------------------------
const magazzinoDi = (source) => (source === 'TD' ? 'TD' : source === 'LAB' ? 'LAB' : 'ESTERNO');

/** Imposta il prezzo unitario di un articolo (qualunque magazzino). null = prezzo non noto. Scrive lo storico. */
export async function impostaPrezzo(articleId, { unit_price, price_verified = false, price_source = null }, userId = null, origin = 'MANUALE', c = null) {
  const fai = async (cx) => {
    const a = (await cx.query('SELECT id, source, code, name, unit_price, price_verified, price_source FROM articles WHERE id = $1 FOR UPDATE', [articleId])).rows[0];
    if (!a) throw notFound('Articolo non trovato');
    const nuovo = unit_price == null || unit_price === '' ? null : Number(unit_price);
    if (nuovo != null && (!Number.isFinite(nuovo) || nuovo < 0 || nuovo > 1000000)) throw bad('Prezzo non valido');
    const fonte = String(price_source || '').trim() || null;
    const ver = nuovo != null && price_verified === true;
    if (ver && !fonte) throw bad('Un prezzo verificato vuole il documento da cui viene (contratto, offerta, fattura)');
    const vecchio = a.unit_price != null ? Number(a.unit_price) : null;
    if (vecchio === nuovo && (a.price_verified === true) === ver && (a.price_source || null) === fonte) return { id: a.id, cambiato: false, magazzino: magazzinoDi(a.source) };
    await cx.query('UPDATE articles SET unit_price = $2, price_verified = $3, price_source = $4, updated_at = now() WHERE id = $1', [a.id, nuovo, nuovo == null ? null : ver, fonte]);
    await cx.query('INSERT INTO article_price_history (article_id, old_price, new_price, verified, source, origin, user_id) VALUES ($1,$2,$3,$4,$5,$6,$7)', [a.id, vecchio, nuovo, nuovo == null ? null : ver, fonte, origin, userId]);
    return { id: a.id, cambiato: true, magazzino: magazzinoDi(a.source), da: vecchio, a: nuovo };
  };
  return c ? fai(c) : tx(fai);
}

export const storicoPrezzi = (articleId) => many(`SELECT h.id, h.old_price, h.new_price, h.verified, h.source, h.origin, h.created_at, u.full_name AS utente FROM article_price_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.article_id = $1 ORDER BY h.created_at DESC, h.id DESC LIMIT 50`, [articleId]);

const INTESTAZIONE_LISTINO = ['ID (non modificare)', 'Magazzino', 'Sezione', 'Codice', 'Descrizione', 'Fornitore', 'Unità della giacenza', 'Giacenza', 'Prezzo unitario EUR (IVA esclusa)', 'Verificato su documento (sì/no)', 'Documento da cui viene il prezzo'];

/** Listino da completare: gli articoli con giacenza dei tre magazzini, con il prezzo attuale. Si compila e si ricarica. */
export async function listinoXlsx() {
  const righe = await righeValore();
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Listino');
  ws.addRow(INTESTAZIONE_LISTINO);
  for (const r of righe) ws.addRow([r.article_id, MAGAZZINI[r.warehouse], r.section ? SEZIONI[r.section] : null, r.code, r.name, r.supplier, r.unit, r.qty, r.unit_price, r.unit_price == null ? null : r.price_verified ? 'sì' : 'no', r.price_source]);
  ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.columns.forEach((col, i) => { col.width = [10, 22, 12, 18, 48, 24, 22, 11, 16, 16, 40][i]; });
  ws.getColumn(9).numFmt = '#,##0.0000';
  return wb.xlsx.writeBuffer();
}

const cella = (v) => { if (v == null) return null; if (typeof v === 'object') { if (v instanceof Date) return v; if (v.formula || v.sharedFormula) return { formula: true, result: v.result ?? null }; if (v.richText) return v.richText.map((t) => t.text).join(''); if (v.text != null) return v.text; if (v.result != null) return v.result; return null; } return v; };
const numeroIt = (v) => { if (typeof v === 'number') return Number.isFinite(v) ? v : null; const s = String(v ?? '').trim().replace(/\s|€/g, ''); if (!s) return null; const t = /,\d{1,4}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null; };

/**
 * Legge il listino compilato. Chiave = ID dell'articolo, controllato con il codice della stessa riga: se non coincidono la riga è
 * scartata (il file è stato riordinato a metà o l'ID è stato toccato). Prezzo vuoto = riga lasciata com'è. dry = sola anteprima.
 */
export async function importaListino(buffer, { dry = true } = {}, userId = null) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw bad('Il file non è un Excel leggibile (.xlsx)'); }
  const ws = wb.worksheets[0];
  if (!ws) throw bad('Il file non ha fogli');
  const testa = (ws.getRow(1).values || []).slice(1).map((v) => String(cella(v) ?? '').trim().toLowerCase());
  const col = (re) => testa.findIndex((t) => re.test(t)) + 1;
  const cId = col(/^id\b/), cCod = col(/^codice/), cPrezzo = col(/^prezzo/), cVer = col(/^verificato/), cDoc = col(/^documento|^fonte/);
  if (!cId || !cCod || !cPrezzo) throw bad('Non è il listino della Suite: mancano le colonne ID, Codice o Prezzo. Scarica il listino da completare e compila quello.');
  const art = new Map((await many(`SELECT id, source, code, silva_code, supplier_code, name, unit_price, price_verified, price_source FROM articles`)).map((a) => [a.id, a]));
  const righe = []; const scarti = []; const visti = new Set(); let invariate = 0, vuote = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const id = numeroIt(cella(row.getCell(cId).value)); const codice = String(cella(row.getCell(cCod).value) ?? '').trim();
    const grezzo = cella(row.getCell(cPrezzo).value);
    if (id == null && !codice) continue;
    if (grezzo && typeof grezzo === 'object' && grezzo.formula) { scarti.push({ riga: r, codice, motivo: 'il prezzo è una formula: scrivi il numero' }); continue; }
    if (grezzo == null || String(grezzo).trim() === '') { vuote++; continue; }
    const a = art.get(id);
    if (!a) { scarti.push({ riga: r, codice, motivo: 'ID non riconosciuto' }); continue; }
    const codiciArticolo = [a.code, a.silva_code, a.supplier_code].filter(Boolean).map((x) => String(x).trim().toLowerCase());
    if (!codiciArticolo.includes(codice.toLowerCase())) { scarti.push({ riga: r, codice, motivo: `ID e codice non coincidono (l'ID è di "${a.name}")` }); continue; }
    if (visti.has(a.id)) { scarti.push({ riga: r, codice, motivo: 'articolo ripetuto nel file' }); continue; }
    visti.add(a.id);
    const prezzo = numeroIt(grezzo);
    if (prezzo == null || prezzo < 0 || prezzo > 1000000) { scarti.push({ riga: r, codice, motivo: `prezzo non valido: "${String(grezzo).slice(0, 30)}"` }); continue; }
    const p4 = Math.round(prezzo * 10000) / 10000;
    const ver = cVer ? /^(s[iì]|x|vero|true|1)$/i.test(String(cella(row.getCell(cVer).value) ?? '').trim()) : false;
    const doc = cDoc ? String(cella(row.getCell(cDoc).value) ?? '').trim() || null : null;
    if (ver && !doc) { scarti.push({ riga: r, codice, motivo: 'prezzo indicato come verificato ma senza il documento' }); continue; }
    const vecchio = a.unit_price != null ? Number(a.unit_price) : null;
    if (vecchio === p4 && (a.price_verified === true) === ver && (a.price_source || null) === doc) { invariate++; continue; }
    righe.push({ riga: r, article_id: a.id, magazzino: magazzinoDi(a.source), codice, nome: a.name, da: vecchio, a: p4, verificato: ver, documento: doc });
  }
  const riepilogo = { da_aggiornare: righe.length, nuovi_prezzi: righe.filter((x) => x.da == null).length, prezzi_cambiati: righe.filter((x) => x.da != null && x.da !== x.a).length, invariate, senza_prezzo: vuote, scartate: scarti.length };
  if (dry) return { dry: true, riepilogo, righe: righe.slice(0, 500), scarti };
  if (!righe.length) throw bad('Nessun prezzo da aggiornare');
  await tx(async (c) => { for (const x of righe) await impostaPrezzo(x.article_id, { unit_price: x.a, price_verified: x.verificato, price_source: x.documento }, userId, 'LISTINO', c); });
  return { dry: false, riepilogo, scarti };
}

// ---------------------------------------------------------------------------------------------------------------------
// Prospetti Excel
// ---------------------------------------------------------------------------------------------------------------------
function foglioProspetto(wb, { titolo, sotto, righe, T, ris, piede }) {
  const ws = wb.addWorksheet('Valore di magazzino');
  ws.addRow([titolo]); ws.addRow([sotto]); ws.addRow([]);
  ws.addRow(['Magazzino', 'Articoli con giacenza', 'Quantità', 'Valore EUR (IVA esclusa)', 'Articoli senza prezzo', 'Quantità non valorizzata', 'Articoli con prezzo non verificato', 'Valore con prezzo non verificato']);
  const riga = (nome, t) => ws.addRow([nome, t.articoli, t.quantita, t.valore, t.senza_prezzo, t.quantita_senza_prezzo, t.prezzo_non_verificato, t.valore_non_verificato]);
  riga(MAGAZZINI.ESTERNO, T.ESTERNO); riga(MAGAZZINI.TD, T.TD); riga(`${MAGAZZINI.LAB} · Cold Room`, T.LAB_COLD); riga(`${MAGAZZINI.LAB} · Warm Room`, T.LAB_WARM); riga(MAGAZZINI.LAB, T.LAB);
  const tot = riga('TOTALE', T.totale); tot.font = { bold: true };
  ws.addRow([]);
  ws.addRow([ris.length ? 'Riserve' : 'Nessuna riserva']).font = { bold: true };
  for (const x of ris) ws.addRow([`${x.grave ? 'GRAVE' : 'nota'} · ${x.testo}`]);
  ws.addRow([]);
  const testa = ws.addRow(['Magazzino', 'Sezione', 'Codice', 'Descrizione', 'Fornitore', 'Unità della giacenza', 'Quantità', 'Prezzo unitario', 'Valore', 'Prezzo verificato', 'Documento del prezzo']);
  testa.font = { bold: true };
  for (const r of righe) ws.addRow([MAGAZZINI[r.warehouse], r.section ? SEZIONI[r.section] : null, r.code, r.name, r.supplier, r.unit, r.qty, r.unit_price, r.value, r.unit_price == null ? 'prezzo non noto' : r.price_verified ? 'sì' : 'no', r.price_source]);
  ws.addRow([]);
  for (const p of piede) ws.addRow([p]);
  ws.getRow(1).font = { bold: true, size: 13 }; ws.getRow(4).font = { bold: true };
  ws.columns.forEach((c, i) => { c.width = [30, 20, 18, 46, 24, 22, 12, 14, 14, 16, 40][i] || 14; });
  ws.getColumn(4).numFmt = '#,##0.00'; ws.getColumn(8).numFmt = '#,##0.0000'; ws.getColumn(9).numFmt = '#,##0.00';
  // la colonna 4 è "Valore" nel riepilogo e "Descrizione" nel dettaglio: il formato numerico non tocca i testi
  return ws;
}
export async function prospettoVivo() {
  const s = await quadro();
  const wb = new ExcelJS.Workbook();
  foglioProspetto(wb, { titolo: `Valore di magazzino · situazione PROVVISORIA del ${itData(s.oggi)}`, sotto: 'Non è una chiusura: i numeri cambiano con i movimenti e con i prezzi. A bilancio va il prospetto di una chiusura registrata.', righe: s.righe, T: s.totali, ris: s.riserve,
    piede: ['Valore = quantità × prezzo unitario dell\'articolo, IVA esclusa, arrotondato al centesimo per riga.'] });
  return wb.xlsx.writeBuffer();
}
export async function prospettoChiusura(id) {
  const c = await chiusura(id);
  const wb = new ExcelJS.Workbook();
  foglioProspetto(wb, { titolo: `Valore di magazzino · ${c.label} · chiusura del ${itData(c.closing_date)}${c.version > 1 ? ` (versione ${c.version})` : ''}`,
    sotto: `Registrata da ${c.user_name || 'utente non indicato'} il ${new Date(c.created_at).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })}${c.valida ? '' : ' · SOSTITUITA da una versione successiva'}${c.note ? ` · ${c.note}` : ''}`,
    righe: c.righe, T: c.totals, ris: c.reserves || [],
    piede: ['Valore = quantità × prezzo unitario dell\'articolo alla chiusura, IVA esclusa, arrotondato al centesimo per riga.',
      c.external_feed_at ? `Magazzino Esterno letto il ${new Date(c.external_feed_at).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })}.` : 'Magazzino Esterno mai letto alla data della chiusura.',
      `Righe: ${c.lines_count}. Impronta SHA-256: ${c.hash}`, c.integra ? 'Verifica al momento dell\'estrazione: le righe corrispondono all\'impronta.' : 'ATTENZIONE: le righe NON corrispondono più all\'impronta registrata.'] });
  return { buffer: await wb.xlsx.writeBuffer(), chiusura: c };
}

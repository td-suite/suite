// Statistiche dei consumi (v0.99.75, CEO 14/12/2026): verifica e controllo dei consumi per articolo e per sede.
// Per ogni sede, articolo e mese, in confezioni:
//  - ordinate: confezioni approvate negli ordini approvati nel mese (esclusi gli annullati);
//  - ricevute: confezioni caricate in giacenza nel mese da un ordine;
//  - consumate: confezioni scaricate nel mese (messa in uso) più le rettifiche della giacenza mensile: le confezioni che la conta
//    trova in meno sono consumo non scaricato, quelle in più lo riducono. Una sede che non scarica ma conta la giacenza ha quindi
//    un consumo misurato una volta al mese; una struttura che non fa né l'uno né l'altro (i clienti Service) non ha consumo misurabile.
// Il valore è confezioni × prezzo solo dove il prezzo dell'articolo è a confezione (Magazzino TD e Amazon Business).
import ExcelJS from 'exceljs';
import { many } from '../db.js';
import { bad, todayRome } from './util.js';

const MESE = /^\d{4}-\d{2}$/;
const r1 = (n) => Math.round(n * 10) / 10;
export function mesiTra(da, a) {
  const out = []; let [y, m] = da.split('-').map(Number); const [ya, ma] = a.split('-').map(Number);
  while (y < ya || (y === ya && m <= ma)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } if (out.length > 36) break; }
  return out;
}
/** Periodo predefinito: gli ultimi sei mesi, quello in corso compreso. */
export function periodo(da, a, oggi = todayRome()) {
  const fine = MESE.test(a || '') ? a : oggi.slice(0, 7);
  let inizio = da;
  if (!MESE.test(inizio || '')) { const d = new Date(`${fine}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 5); inizio = d.toISOString().slice(0, 7); }
  if (inizio > fine) throw bad('Il mese iniziale viene dopo quello finale');
  const mesi = mesiTra(inizio, fine);
  if (mesi.length > 36) throw bad('Periodo troppo lungo: al massimo 36 mesi');
  return { da: inizio, a: fine, mesi };
}

/**
 * Regola pura dei segnali di controllo su una serie mensile (ordinate e consumate, stesso ordine dei mesi; ultimoChiuso = indice
 * dell'ultimo mese concluso, -1 se non c'è).
 *  - PICCO: il consumo dell'ultimo mese concluso supera del 50% la media dei mesi precedenti (almeno due mesi, media di almeno 1 confezione);
 *  - ACCUMULO: nel periodo si è ordinato almeno una volta e mezza il consumato e almeno 3 confezioni in più;
 *  - NON_MISURATO: ordini nel periodo e nessun consumo registrato (né scarichi né giacenze mensili).
 */
export function segnaliConsumo({ ordinate, consumate, ultimoChiuso }) {
  const out = [];
  const totO = ordinate.reduce((s, n) => s + n, 0), totC = consumate.reduce((s, n) => s + n, 0);
  if (ultimoChiuso >= 2) {
    const prima = consumate.slice(0, ultimoChiuso); const media = prima.reduce((s, n) => s + n, 0) / prima.length; const ultimo = consumate[ultimoChiuso];
    if (media >= 1 && ultimo > media * 1.5) out.push({ tipo: 'PICCO', testo: `consumo dell'ultimo mese ${ultimo} contro una media di ${r1(media)} (+${Math.round((ultimo / media - 1) * 100)}%)` });
  }
  if (totO > 0 && totC <= 0) out.push({ tipo: 'NON_MISURATO', testo: `${totO} confezioni ordinate e nessun consumo registrato: mancano scarichi e giacenze mensili` });
  else if (totC > 0 && totO >= totC * 1.5 && totO - totC >= 3) out.push({ tipo: 'ACCUMULO', testo: `ordinate ${totO} confezioni, consumate ${totC}: ${totO - totC} in più` });
  return out;
}

const SQL = `
WITH mov AS (
  SELECT o.struttura_id, l.article_id, to_char(o.approved_at AT TIME ZONE 'Europe/Rome', 'YYYY-MM') AS m, coalesce(l.qty_approved, 0)::int AS ordinate, 0 AS ricevute, 0 AS scaricate, 0 AS rettifiche
    FROM orders o JOIN order_lines l ON l.order_id = o.id WHERE o.approved_at IS NOT NULL AND o.status <> 'ANNULLATO'
  UNION ALL
  SELECT p.struttura_id, p.article_id, to_char(p.received_at AT TIME ZONE 'Europe/Rome', 'YYYY-MM'), 0, 1, 0, 0
    FROM packages p WHERE p.origin = 'ORDINE' AND p.received_at IS NOT NULL AND p.status IN ('RICEVUTO', 'IN_USO', 'RETTIFICATO')
  UNION ALL
  SELECT p.struttura_id, p.article_id, to_char(p.used_at AT TIME ZONE 'Europe/Rome', 'YYYY-MM'), 0, 0, 1, 0
    FROM packages p WHERE p.status = 'IN_USO' AND p.used_at IS NOT NULL
  UNION ALL
  SELECT p.struttura_id, p.article_id, substring(p.note from '[0-9]{4}-[0-9]{2}'), 0, 0, 0, CASE WHEN p.status = 'RETTIFICATO' THEN 1 WHEN p.origin = 'RETTIFICA' THEN -1 ELSE 0 END
    FROM packages p WHERE p.note LIKE 'Rettifica giacenza %' AND (p.status = 'RETTIFICATO' OR p.origin = 'RETTIFICA')
)
SELECT v.struttura_id, s.name AS struttura, s.kind, v.article_id, a.code, a.name, a.source, a.category_code, c.name AS categoria, a.pack_label, a.unit_price, v.m,
       sum(v.ordinate)::int AS ordinate, sum(v.ricevute)::int AS ricevute, sum(v.scaricate)::int AS scaricate, sum(v.rettifiche)::int AS rettifiche
  FROM mov v JOIN strutture_v s ON s.id = v.struttura_id JOIN articles a ON a.id = v.article_id JOIN categories c ON c.code = a.category_code
 WHERE v.m BETWEEN $1 AND $2 AND ($3::int IS NULL OR v.struttura_id = $3) AND ($4::text IS NULL OR a.category_code = $4) AND ($5::int IS NULL OR v.article_id = $5)
 GROUP BY v.struttura_id, s.name, s.kind, v.article_id, a.code, a.name, a.source, a.category_code, c.name, a.pack_label, a.unit_price, v.m`;

const somma = (a) => a.reduce((s, n) => s + n, 0);
/** Quadro dei consumi. filtri: { da, a, struttura_id, categoria, article_id, q } */
export async function quadroConsumi(filtri = {}, oggi = todayRome()) {
  const { da, a, mesi } = periodo(filtri.da, filtri.a, oggi);
  const rows = await many(SQL, [da, a, filtri.struttura_id || null, filtri.categoria || null, filtri.article_id || null]);
  const parole = String(filtri.q || '').toLowerCase().split(/\s+/).filter(Boolean);
  const idx = new Map(mesi.map((m, i) => [m, i])); const zero = () => mesi.map(() => 0);
  const meseCorrente = oggi.slice(0, 7);
  let ultimoChiuso = -1; mesi.forEach((m, i) => { if (m < meseCorrente) ultimoChiuso = i; });
  const righe = new Map();
  for (const x of rows) {
    if (parole.length && !parole.every((w) => `${x.name} ${x.code}`.toLowerCase().includes(w))) continue;
    const k = `${x.struttura_id}:${x.article_id}`;
    if (!righe.has(k)) righe.set(k, { struttura_id: x.struttura_id, struttura: x.struttura, kind: x.kind, article_id: x.article_id, code: x.code, name: x.name, source: x.source, categoria: x.categoria, pack_label: x.pack_label,
      prezzo: ['TD', 'AMAZON'].includes(x.source) && x.unit_price != null ? Number(x.unit_price) : null, ordinate: zero(), ricevute: zero(), scaricate: zero(), rettifiche: zero(), consumate: zero() });
    const r = righe.get(k); const i = idx.get(x.m);
    r.ordinate[i] += x.ordinate; r.ricevute[i] += x.ricevute; r.scaricate[i] += x.scaricate; r.rettifiche[i] += x.rettifiche; r.consumate[i] += x.scaricate + x.rettifiche;
  }
  const chiusi = Math.max(1, ultimoChiuso + 1);
  const lista = [...righe.values()].map((r) => {
    const tot = { ordinate: somma(r.ordinate), ricevute: somma(r.ricevute), scaricate: somma(r.scaricate), rettifiche: somma(r.rettifiche), consumate: somma(r.consumate) };
    return { ...r, tot, media: r1(somma(r.consumate.slice(0, chiusi)) / chiusi), valore: r.prezzo != null ? Math.round(tot.consumate * r.prezzo * 100) / 100 : null,
      segnali: segnaliConsumo({ ordinate: r.ordinate, consumate: r.consumate, ultimoChiuso }) };
  }).filter((r) => r.tot.ordinate || r.tot.ricevute || r.tot.scaricate || r.tot.rettifiche).sort((x, y) => y.tot.consumate - x.tot.consumate || y.tot.ordinate - x.tot.ordinate || x.name.localeCompare(y.name));
  const raggruppa = (chiave, campi) => {
    const g = new Map();
    for (const r of lista) {
      const k = r[chiave];
      if (!g.has(k)) g.set(k, { ...Object.fromEntries(campi.map((c) => [c, r[c]])), ordinate: zero(), consumate: zero(), tot: { ordinate: 0, ricevute: 0, consumate: 0 }, valore: 0, senza_prezzo: 0, segnali: 0, voci: 0 });
      const t = g.get(k); t.voci++;
      mesi.forEach((_, i) => { t.ordinate[i] += r.ordinate[i]; t.consumate[i] += r.consumate[i]; });
      t.tot.ordinate += r.tot.ordinate; t.tot.ricevute += r.tot.ricevute; t.tot.consumate += r.tot.consumate; t.segnali += r.segnali.length;
      if (r.valore != null) t.valore = Math.round((t.valore + r.valore) * 100) / 100; else if (r.tot.consumate > 0) t.senza_prezzo++;
    }
    return [...g.values()].map((t) => ({ ...t, media: r1(somma(t.consumate.slice(0, chiusi)) / chiusi) })).sort((x, y) => y.tot.consumate - x.tot.consumate || y.tot.ordinate - x.tot.ordinate);
  };
  return { da, a, mesi, ultimo_chiuso: ultimoChiuso >= 0 ? mesi[ultimoChiuso] : null, righe: lista,
    per_articolo: raggruppa('article_id', ['article_id', 'code', 'name', 'categoria', 'source', 'pack_label']), per_sede: raggruppa('struttura_id', ['struttura_id', 'struttura', 'kind']),
    totali: { ordinate: somma(lista.map((r) => r.tot.ordinate)), ricevute: somma(lista.map((r) => r.tot.ricevute)), consumate: somma(lista.map((r) => r.tot.consumate)), segnali: somma(lista.map((r) => r.segnali.length)),
      valore: Math.round(somma(lista.map((r) => r.valore || 0)) * 100) / 100 } };
}

const meseIt = (m) => `${m.slice(5)}/${m.slice(0, 4)}`;
export async function consumiXlsx(d) {
  const wb = new ExcelJS.Workbook();
  const testa = (ws, cols) => { ws.addRow(cols); const r = ws.getRow(1); r.font = { bold: true, color: { argb: 'FFFFFFFF' } }; r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1C505E' } }; ws.columns.forEach((c, i) => { c.width = i < 2 ? 34 : 14; }); ws.views = [{ state: 'frozen', ySplit: 1 }]; };
  const M = d.mesi.map(meseIt);
  let ws = wb.addWorksheet('Sede e articolo');
  testa(ws, ['Sede', 'Articolo', 'Codice', 'Categoria', ...M.map((m) => `Consumo ${m}`), 'Consumate', 'Media mensile', 'Ordinate', 'Ricevute', 'Scaricate', 'Rettifiche di giacenza', 'Valore consumato', 'Segnali']);
  for (const r of d.righe) ws.addRow([r.struttura, r.name, r.code, r.categoria, ...r.consumate, r.tot.consumate, r.media, r.tot.ordinate, r.tot.ricevute, r.tot.scaricate, r.tot.rettifiche, r.valore, r.segnali.map((s) => s.testo).join('; ')]);
  ws = wb.addWorksheet('Per articolo');
  testa(ws, ['Articolo', 'Codice', 'Categoria', 'Sedi', ...M.map((m) => `Consumo ${m}`), 'Consumate', 'Media mensile', 'Ordinate', 'Valore consumato']);
  for (const r of d.per_articolo) ws.addRow([r.name, r.code, r.categoria, r.voci, ...r.consumate, r.tot.consumate, r.media, r.tot.ordinate, r.valore || null]);
  ws = wb.addWorksheet('Per sede');
  testa(ws, ['Sede', 'Tipo', 'Articoli', 'Segnali', ...M.map((m) => `Consumo ${m}`), 'Consumate', 'Media mensile', 'Ordinate', 'Valore consumato']);
  for (const r of d.per_sede) ws.addRow([r.struttura, r.kind, r.voci, r.segnali, ...r.consumate, r.tot.consumate, r.media, r.tot.ordinate, r.valore || null]);
  ws = wb.addWorksheet('Come si legge');
  ws.getColumn(1).width = 140;
  for (const t of [`Consumi dal ${meseIt(d.da)} al ${meseIt(d.a)}, in confezioni.`,
    'Consumate = confezioni scaricate (messe in uso) più le rettifiche della giacenza mensile: le confezioni trovate in meno alla conta sono consumo non scaricato, quelle in più lo riducono.',
    'Ordinate = confezioni approvate negli ordini approvati nel mese. Ricevute = confezioni caricate in giacenza da un ordine.',
    'Media mensile = consumo medio dei mesi conclusi del periodo.',
    'Valore consumato = confezioni × prezzo, solo per gli articoli con prezzo a confezione (Magazzino TD e Amazon Business).',
    'Segnali: picco (ultimo mese concluso oltre il 50% sopra la media dei precedenti), accumulo (ordinato almeno una volta e mezza il consumato), non misurato (ordini senza scarichi né giacenze).']) ws.addRow([t]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

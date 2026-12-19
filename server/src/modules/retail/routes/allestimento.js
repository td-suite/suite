// Retail v0.99.86 · Allestimento della sede sulla planimetria e costo per test dalla distinta base di Ordini.
//  - /sedi/:id/allestimento: la planimetria corrente della sede (fonte unica della Suite, la stessa di Room: lib/roomPlan.js) e gli
//    elementi da collocare: materiali dell'esposizione (vetrine, quadri, locandine, digital signage) e dotazioni (monitor, totem…).
//  - /costi: costo dei materiali di ogni prestazione calcolato dalle correlazioni esame → articolo di Ordini e dai prezzi d'acquisto,
//    accanto al costo registrato in Retail. Una fonte sola per i materiali: Ordini. Retail non riscrive la distinta.
import { Router } from 'express';
import { z } from 'zod';
import { one, many, q } from '../db.js';
import { ah, notFound, audit, parse, forbidden, bad } from '../lib/util.js';
import { canEditSite, requireWrite } from '../lib/access.js';
import { currentPlan, planFile } from '../../../lib/roomPlan.js';
import { readBuffer } from '../../../lib/moduleStorage.js';
import { produzionePerEsame } from '../../../lib/synclab/letture.js';
import { privatiInB2c } from '../lib/b2b.js';

const r = Router();

r.get('/sedi/:id/allestimento', ah(async (req, res) => {
  const id = Number(req.params.id);
  const site = await one('SELECT id, code, name, kind FROM sites_v WHERE id=$1', [id]);
  if (!site) throw notFound('Sede non trovata');
  const plan = await currentPlan(id);
  const esposizione = await many(`SELECT e.id, 'ESPOSIZIONE' AS tipo, e.material AS nome, e.format AS dettaglio, e.quantity, e.status, e.content, z.code AS zona, z.name AS zona_nome, e.plan_x, e.plan_y, p.name AS promozione
      FROM exposure_items e JOIN exposure_zones z ON z.id=e.zone_id LEFT JOIN promotions p ON p.id=e.promotion_id WHERE e.site_id=$1 AND e.status <> 'RIMOSSO' ORDER BY z.sort_order, e.id`, [id]);
  const dotazioni = await many(`SELECT a.id, 'DOTAZIONE' AS tipo, a.name AS nome, a.details AS dettaglio, a.quantity, a.kind AS zona, a.kind AS zona_nome, a.plan_x, a.plan_y
      FROM site_assets a WHERE a.site_id=$1 AND a.active ORDER BY a.kind, a.id`, [id]);
  const elementi = [...esposizione, ...dotazioni].map((e) => ({ ...e, plan_x: e.plan_x == null ? null : Number(e.plan_x), plan_y: e.plan_y == null ? null : Number(e.plan_y) }));
  res.json({ site, planimetria: plan ? { id: plan.id, filename: plan.filename, mime: plan.mime, created_at: plan.created_at, pdf: plan.mime === 'application/pdf' } : null, elementi,
    collocati: elementi.filter((e) => e.plan_x != null).length, can_edit: canEditSite(req.user, id) });
}));

r.get('/sedi/:id/planimetria/file', ah(async (req, res) => {
  const id = Number(req.params.id);
  if (!(await one('SELECT 1 FROM sites_v WHERE id=$1', [id]))) throw notFound('Sede non trovata');
  const d = await planFile(id);
  const buf = await readBuffer(d);
  res.setHeader('Content-Type', d.mime); res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Disposition', `inline; filename="${String(d.filename || 'planimetria').replace(/[^A-Za-z0-9._-]+/g, '_')}"`);
  res.send(buf);
}));

r.put('/sedi/:id/allestimento/posizione', ah(async (req, res) => {
  const id = Number(req.params.id);
  if (!canEditSite(req.user, id)) throw forbidden();
  const coord = z.number().min(0).max(100).nullable();
  const d = parse(z.object({ tipo: z.enum(['ESPOSIZIONE', 'DOTAZIONE']), id: z.number().int().positive(), x: coord, y: coord }), req.body);
  if ((d.x == null) !== (d.y == null)) throw bad('Posizione incompleta');
  const tab = d.tipo === 'ESPOSIZIONE' ? 'exposure_items' : 'site_assets';
  const out = await q(`UPDATE ${tab} SET plan_x=$3, plan_y=$4 WHERE id=$1 AND site_id=$2`, [d.id, id, d.x, d.y]);
  if (!out.rowCount) throw notFound('Elemento non trovato in questa sede');
  await audit(req, 'ALLESTIMENTO_POSIZIONE', tab, d.id, { site_id: id, x: d.x, y: d.y });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------------------------------------------- Costo per test
/** Regola pura: costo di un pezzo = prezzo della confezione / (pezzi per confezione). null senza prezzo. */
export function costoPezzo({ unit_price, pack_size, unit_pieces }) {
  const p = Number(unit_price); const n = Math.max(1, Number(pack_size) || 1) * Math.max(1, Number(unit_pieces) || 1);
  return Number.isFinite(p) && p > 0 ? p / n : null;
}
/** Regola pura: costo dei materiali di un esame dalle sue correlazioni [{ qty_per_exam, unit_price, pack_size, unit_pieces }]. */
export function costoMateriali(correlazioni) {
  let tot = 0; let senzaPrezzo = 0;
  for (const c of correlazioni) { const cp = costoPezzo(c); if (cp == null) { senzaPrezzo += 1; continue; } tot += cp * Number(c.qty_per_exam || 0); }
  return { costo: correlazioni.length && senzaPrezzo < correlazioni.length ? Math.round(tot * 10000) / 10000 : null, materiali: correlazioni.length, senza_prezzo: senzaPrezzo, completo: correlazioni.length > 0 && senzaPrezzo === 0 };
}

const r4 = (x) => Math.round(x * 10000) / 10000; const r2 = (x) => Math.round(x * 100) / 100;
/** Pura: unisce la produzione per esame e la distinta base. produzione = [{codice, descrizione, quantita, valore, ...}], perCodice = Map codice -> correlazioni. */
export function margineEsami(produzione, perCodice) {
  const codici = new Set([...produzione.map((x) => x.codice), ...perCodice.keys()]);
  const prod = new Map(produzione.map((x) => [x.codice, x]));
  const righe = [...codici].map((codice) => {
    const p = prod.get(codice); const corr = perCodice.get(codice) || []; const m = costoMateriali(corr);
    const q = Number(p?.quantita || 0), valore = Number(p?.valore || 0); const prezzo = q && valore ? r4(valore / q) : null;
    const costoTot = m.costo != null && q ? r2(m.costo * q) : null;
    return { codice, descrizione: p?.descrizione || null, quantita: q, valore: r2(valore), valore_b2b: r2(Number(p?.valore_b2b || 0)), clienti: p?.clienti || 0, prezzo_medio: prezzo,
      costo: m.costo, materiali: m.materiali, materiali_senza_prezzo: m.senza_prezzo, completo: m.completo, costo_totale: costoTot,
      margine: prezzo != null && m.costo != null ? r4(prezzo - m.costo) : null, margine_pct: prezzo && m.costo != null ? Math.round(((prezzo - m.costo) / prezzo) * 1000) / 10 : null,
      margine_totale: costoTot != null && valore ? r2(valore - costoTot) : null,
      dettaglio: corr.map((c) => ({ articolo: c.articolo, nome: c.articolo_nome, quantita: c.qty_per_exam, costo: costoPezzo(c) == null ? null : r4(costoPezzo(c) * c.qty_per_exam) })) };
  }).sort((x, y) => y.valore - x.valore || y.quantita - x.quantita || x.codice.localeCompare(y.codice));
  const prodotti = righe.filter((x) => x.quantita > 0); const coperti = prodotti.filter((x) => x.costo != null);
  const valore = prodotti.reduce((t, x) => t + x.valore, 0), valoreCoperto = coperti.reduce((t, x) => t + x.valore, 0), costo = coperti.reduce((t, x) => t + (x.costo_totale || 0), 0);
  return { righe, sintesi: { esami_prodotti: prodotti.length, con_distinta: coperti.length, valore: r2(valore), valore_coperto: r2(valoreCoperto), copertura_pct: valore ? Math.round((valoreCoperto / valore) * 1000) / 10 : null,
    costo_materiali: r2(costo), margine: r2(valoreCoperto - costo), margine_pct: valoreCoperto ? Math.round(((valoreCoperto - costo) / valoreCoperto) * 1000) / 10 : null,
    sotto_costo: prodotti.filter((x) => x.margine != null && x.margine < 0).length, distinta_senza_produzione: righe.filter((x) => !x.quantita && x.materiali).length,
    senza_distinta: prodotti.length - coperti.length, valore_senza_distinta: r2(valore - valoreCoperto) } };
}
/** Pura: gli articoli della distinta senza prezzo d'acquisto, con gli esami prodotti e la produzione che lasciano senza costo. Sono il lavoro da fare in Ordini. */
export function articoliSenzaPrezzo(righe) {
  const m = new Map();
  for (const r of righe) for (const d of r.dettaglio || []) {
    if (d.costo != null) continue;
    const x = m.get(d.articolo) || { articolo: d.articolo, nome: d.nome, esami: 0, esami_prodotti: 0, valore: 0, quantita: 0 };
    x.esami += 1; if (r.quantita > 0) { x.esami_prodotti += 1; x.valore = r2(x.valore + r.valore); x.quantita += r.quantita * (Number(d.quantita) || 1); }
    m.set(d.articolo, x);
  }
  return [...m.values()].sort((a, b) => b.valore - a.valore || b.esami - a.esami);
}
async function esamiLaboratorio(perCodice) {
  const oggi = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  const da = new Date(Date.parse(`${oggi}T12:00:00Z`) - 364 * 86400000).toISOString().slice(0, 10);
  let produzione = []; let nota = null; let stati = null;
  try { const p = await produzionePerEsame({ da, a: oggi, privatiInB2c: await privatiInB2c() }); produzione = p.righe.filter((x) => x.codice !== '?'); stati = p.stati; }
  catch (e) { nota = `Produzione del laboratorio non disponibile (${e.message})`; }
  const m = margineEsami(produzione, perCodice);
  // v0.99.88: il nome dell'esame viene dal catalogo del gestionale (le righe delle accettazioni spesso non lo riportano)
  const nomi = new Map((await many(`SELECT DISTINCT ON (upper(trim(exam_code))) upper(trim(exam_code)) AS codice, description FROM synclab.exams WHERE coalesce(trim(exam_code), '') <> '' AND description IS NOT NULL
      ORDER BY upper(trim(exam_code)), (disponibilita = 'ATTIVO') DESC, updated_at DESC`).catch(() => [])).map((x) => [x.codice, x.description]));
  const nomiOrdini = new Map((await many(`SELECT upper(exam_code) AS codice, max(exam_name) AS nome FROM orders.exam_mappings WHERE exam_name IS NOT NULL GROUP BY 1`).catch(() => [])).map((x) => [x.codice, x.nome]));
  for (const r of m.righe) r.descrizione = r.descrizione || nomi.get(r.codice) || nomiOrdini.get(r.codice) || null;
  return { righe: m.righe, sintesi: { ...m.sintesi, periodo: { da, a: oggi }, stati, nota, articoli_senza_prezzo: articoliSenzaPrezzo(m.righe) } };
}

export async function costiPerTest() {
  const ordini = await one(`SELECT to_regclass('orders.exam_mappings') IS NOT NULL AS ok`);
  const prodotti = await many(`SELECT pr.id, pr.code, pr.description, pl.name AS linea, pr.price, pr.price_service, nullif(pr.cost, 0) AS cost, pr.cost_service, pr.cost_source, pr.cost_updated_at,
      coalesce((SELECT sum(s.quantity) FROM sales s WHERE s.product_id=pr.id AND s.sale_date >= CURRENT_DATE - 365), 0)::float AS quantita_anno,
      coalesce((SELECT sum(s.net_amount) FROM sales s WHERE s.product_id=pr.id AND s.sale_date >= CURRENT_DATE - 365), 0)::float AS ricavi_anno
    FROM products pr LEFT JOIN product_lines pl ON pl.id=pr.line_id WHERE pr.active ORDER BY pr.code`);
  const perCodice = new Map();
  if (ordini.ok) {
    const righe = await many(`SELECT upper(m.exam_code) AS codice, m.qty_per_exam::float AS qty_per_exam, a.code AS articolo, a.name AS articolo_nome, coalesce(a.unit_price, sp.price)::float AS unit_price, a.pack_size, a.unit_pieces,
               CASE WHEN a.unit_price IS NOT NULL THEN 'ARTICOLO' WHEN sp.price IS NOT NULL THEN 'LISTINO_FORNITORE' END AS prezzo_da
        FROM orders.exam_mappings m JOIN orders.articles a ON a.id=m.article_id
        -- v0.99.88: dove l'articolo non ha un prezzo suo vale il listino del fornitore (preferito, poi il più basso)
        LEFT JOIN LATERAL (SELECT x.price FROM orders.supplier_prices x WHERE x.article_id = a.id AND x.price > 0 ORDER BY x.preferred DESC, x.price ASC LIMIT 1) sp ON to_regclass('orders.supplier_prices') IS NOT NULL
       WHERE m.active`);
    for (const x of righe) perCodice.set(x.codice, [...(perCodice.get(x.codice) || []), x]);
  }
  const righe = prodotti.map((p) => {
    const corr = perCodice.get(String(p.code || '').toUpperCase()) || [];
    const m = costoMateriali(corr);
    const costo = p.cost == null ? null : Number(p.cost);
    const prezzo = p.price == null ? null : Number(p.price);
    const riferimento = costo ?? m.costo;
    return { ...p, cost: costo, price: prezzo, costo_ordini: m.costo, materiali: m.materiali, materiali_senza_prezzo: m.senza_prezzo, ordini_completo: m.completo,
      dettaglio: corr.map((c) => ({ articolo: c.articolo, nome: c.articolo_nome, quantita: c.qty_per_exam, costo: costoPezzo(c) == null ? null : Math.round(costoPezzo(c) * c.qty_per_exam * 10000) / 10000 })),
      scostamento: costo != null && m.costo != null ? Math.round((m.costo - costo) * 10000) / 10000 : null,
      margine: prezzo != null && riferimento != null ? Math.round((prezzo - riferimento) * 100) / 100 : null,
      margine_pct: prezzo && riferimento != null ? Math.round(((prezzo - riferimento) / prezzo) * 1000) / 10 : null };
  });
  // v0.99.87 · Esami del laboratorio: in produzione il catalogo di Retail arriva da TuoTempo (codici delle prestazioni prenotabili) e non
  // incontra mai i codici esame di Ordini. La distinta base si legge quindi sugli esami che il laboratorio produce davvero (copia Synclab,
  // ultimi 12 mesi): quantità, valore, prezzo medio applicato, costo dei materiali, margine per esame e complessivo.
  const esami = await esamiLaboratorio(perCodice);
  const conCosto = righe.filter((x) => x.cost != null).length; const conOrdini = righe.filter((x) => x.costo_ordini != null).length;
  return { ordini_attivo: ordini.ok, righe, esami: esami.righe, laboratorio: esami.sintesi, sintesi: { prestazioni: righe.length, con_costo: conCosto, con_costo_ordini: conOrdini, senza_alcun_costo: righe.filter((x) => x.cost == null && x.costo_ordini == null).length,
    solo_ordini: righe.filter((x) => x.cost == null && x.costo_ordini != null).length, correlazioni: [...perCodice.values()].reduce((t, l) => t + l.length, 0), esami_correlati: perCodice.size,
    sotto_costo: righe.filter((x) => x.margine != null && x.margine < 0).length } };
}
r.get('/costi', ah(async (_req, res) => res.json(await costiPerTest())));

// Porta in Retail il costo dei materiali di Ordini dove la prestazione non ha un costo (mai sopra un costo inserito a mano o importato)
r.post('/costi/applica', requireWrite, ah(async (req, res) => {
  const { righe } = await costiPerTest();
  const da = righe.filter((x) => (x.cost == null || x.cost_source === 'ORDINI') && x.costo_ordini != null && x.ordini_completo && x.costo_ordini !== x.cost);
  for (const x of da) await q(`UPDATE products SET cost=$2, cost_source='ORDINI', cost_updated_at=now(), updated_at=now() WHERE id=$1`, [x.id, x.costo_ordini]);
  await audit(req, 'COSTI_DA_ORDINI', 'products', null, { aggiornate: da.length });
  res.json({ aggiornate: da.length });
}));

export default r;

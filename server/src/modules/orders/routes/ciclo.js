// Ciclo passivo (v0.99.77): quadratura del registro, proposte di riordino, livelli di scorta, listini, ordini d'acquisto con entrata
// merci, budget delle spese minute. Montate sotto /api/orders/ciclo, Area Operations.
import { Router } from 'express';
import { z } from 'zod';
import { one, many, q } from '../db.js';
import { ah, bad, notFound, audit, parse, todayRome } from '../lib/util.js';
import { requireRole, OPS_ROLES } from '../lib/access.js';
import { quadratura, fabbisogni, livelliProposti, salvaLivelli, elencoAcquisti, ordineAcquisto, creaAcquisto, acquistiDaOrdineLab, modificaAcquisto, pdfAcquisto, inviaAcquisto, entrataAcquisto, annullaAcquisto, budgetMese, NOME_UBICAZIONE } from '../lib/ciclo.js';
import { creaOrdine } from './orders.js';

const r = Router();
r.use(requireRole(...OPS_ROLES));
const opt = (s) => s.optional().nullable().transform((v) => (v === '' || v === undefined ? null : v));
const giorno = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

r.get('/quadratura', ah(async (_req, res) => res.json(await quadratura())));

// ---- proposte di riordino
r.get('/fabbisogni', ah(async (_req, res) => {
  const righe = await fabbisogni();
  res.json({ righe, totali: { righe: righe.length, confezioni: righe.reduce((s, x) => s + x.da_ordinare, 0), valore: Math.round(righe.reduce((s, x) => s + (x.valore || 0), 0) * 100) / 100, non_generabili: righe.filter((x) => !x.generabile).length } });
}));
// Genera i documenti dalle proposte scelte: per le sedi un ordine della struttura (in bozza, da approvare come sempre); per Magazzino
// TD e Magazzino Laboratorio un ordine d'acquisto in bozza per fornitore.
r.post('/fabbisogni/genera', ah(async (req, res) => {
  const d = parse(z.object({ righe: z.array(z.object({ ubicazione: z.string().max(40), article_id: z.coerce.number().int(), qty: z.coerce.number().int().min(1).max(9999) })).min(1).max(500) }), req.body);
  const attuali = await fabbisogni();
  const scelte = d.righe.map((x) => ({ ...x, p: attuali.find((y) => y.ubicazione === x.ubicazione && y.article_id === x.article_id) }));
  const saltate = scelte.filter((x) => !x.p || !x.p.generabile).map((x) => x.p ? `${x.p.name} (${x.p.fonte})` : `articolo ${x.article_id}: non più sotto scorta`);
  const buone = scelte.filter((x) => x.p?.generabile);
  const out = { ordini: [], acquisti: [], saltate };
  const perSede = new Map(); const perForn = new Map();
  for (const x of buone) { const k = x.p.kind === 'SEDE' ? x.p.struttura_id : x.p.supplier_id; const m = x.p.kind === 'SEDE' ? perSede : perForn; (m.get(k) || m.set(k, []).get(k)).push(x); }
  for (const [sid, rr] of perSede) {
    try { const o = await creaOrdine(req, { strutturaId: sid, lines: rr.map((x) => ({ article_id: x.article_id, qty: x.qty })), notes: 'Proposta di riordino: scorta sotto la minima', eventLabel: 'Creato dalle proposte di riordino', puntoRichiesto: false }); out.ordini.push({ ...o, struttura: rr[0].p.struttura, righe: rr.length }); }
    catch (e) { out.saltate.push(`${rr[0].p.struttura}: ${e.message}`); }
  }
  for (const [fid, rr] of perForn) {
    // più ubicazioni dello stesso articolo (Cold Room e Warm Room non si sovrappongono: un articolo ha una sola sezione)
    const o = await creaAcquisto({ supplier_id: fid, righe: rr.map((x) => ({ article_id: x.article_id, qty: x.qty })), notes: 'Proposta di riordino: scorta sotto la minima' }, req.user);
    out.acquisti.push({ ...o, fornitore: rr[0].p.fornitore, righe: rr.length });
  }
  await audit(req, 'RIORDINO_GENERA', 'reorder', null, { ordini: out.ordini.map((o) => o.number), acquisti: out.acquisti.map((o) => o.number), saltate: saltate.length });
  res.status(201).json(out);
}));

// ---- livelli di scorta
r.get('/livelli', ah(async (req, res) => {
  const rows = await many(`SELECT lv.ubicazione, lv.article_id, a.code, a.name, lv.min_qty, lv.max_qty, s.name AS struttura, coalesce((SELECT sum(g.qty) FROM giacenze_v g WHERE g.ubicazione=lv.ubicazione AND g.article_id=lv.article_id),0)::float AS giacenza
    FROM stock_levels lv JOIN articles a ON a.id=lv.article_id LEFT JOIN strutture_v s ON lv.ubicazione = 'SEDE_' || s.id ORDER BY lv.ubicazione, a.name`);
  res.json(rows.map((x) => ({ ...x, ubicazione_nome: NOME_UBICAZIONE[x.ubicazione] || x.struttura })));
}));
r.get('/livelli/proposta', ah(async (req, res) => res.json(await livelliProposti({ mesi: req.query.mesi, ubicazione: req.query.ubicazione || null }))));
r.put('/livelli', ah(async (req, res) => {
  const d = parse(z.object({ righe: z.array(z.object({ ubicazione: z.string().max(40), article_id: z.coerce.number().int(), min_qty: opt(z.coerce.number().int().min(0).max(100000)), max_qty: opt(z.coerce.number().int().min(0).max(100000)) })).min(1).max(2000) }), req.body);
  const n = await salvaLivelli(d.righe, req.user.id);
  await audit(req, 'LIVELLI_SCORTA', 'stock_levels', null, { righe: n });
  res.json({ ok: true, aggiornate: n });
}));

// ---- listino di un fornitore
r.get('/listino/:supplierId', ah(async (req, res) => {
  const f = await one('SELECT id, code, name, channel, role, lead_time_days FROM suppliers WHERE id=$1', [req.params.supplierId]); if (!f) throw notFound();
  f.righe = await many(`SELECT sp.id, sp.article_id, a.code, a.name, a.source, a.active, coalesce(nullif(a.pack_label, ''), 'confezione') AS pack_label, sp.supplier_code, sp.price::float AS price, sp.lead_time_days, sp.min_qty, sp.preferred, sp.valid_from::text AS valid_from, a.unit_price::float AS prezzo_articolo
    FROM supplier_prices sp JOIN articles a ON a.id=sp.article_id WHERE sp.supplier_id=$1 ORDER BY a.active DESC, a.name LIMIT 2000`, [f.id]);
  res.json(f);
}));
// Salva una riga di listino. Il prezzo del fornitore preferito diventa il prezzo dell'articolo (con lo storico dei prezzi).
r.put('/listino/:supplierId', ah(async (req, res) => {
  const d = parse(z.object({ article_id: z.coerce.number().int(), supplier_code: opt(z.string().trim().max(60)), price: opt(z.coerce.number().min(0).max(1000000)), lead_time_days: opt(z.coerce.number().int().min(0).max(365)), min_qty: opt(z.coerce.number().int().min(1).max(100000)), preferred: z.boolean().optional() }), req.body);
  const f = await one('SELECT id, name FROM suppliers WHERE id=$1', [req.params.supplierId]); if (!f) throw notFound();
  const a = await one('SELECT id, name, unit_price, supplier_id FROM articles WHERE id=$1', [d.article_id]); if (!a) throw bad('Articolo inesistente');
  const pref = d.preferred !== false;
  await q(`INSERT INTO supplier_prices (supplier_id, article_id, supplier_code, price, lead_time_days, min_qty, preferred, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (supplier_id, article_id) DO UPDATE SET supplier_code=$3, price=$4, lead_time_days=$5, min_qty=$6, preferred=$7, valid_from=CASE WHEN supplier_prices.price IS DISTINCT FROM $4 THEN current_date ELSE supplier_prices.valid_from END, updated_by=$8, updated_at=now()`,
    [f.id, a.id, d.supplier_code, d.price, d.lead_time_days, d.min_qty, pref, req.user.id]);
  if (pref) {
    await q('UPDATE supplier_prices SET preferred=FALSE WHERE article_id=$1 AND supplier_id<>$2', [a.id, f.id]);
    await q('UPDATE articles SET supplier_id=$2, supplier=$3, updated_at=now() WHERE id=$1', [a.id, f.id, f.name]);
    if (d.price != null && Number(a.unit_price) !== Number(d.price)) {
      await q('INSERT INTO article_price_history (article_id, old_price, new_price, verified, source, origin, user_id) VALUES ($1,$2,$3,TRUE,$4,$5,$6)', [a.id, a.unit_price, d.price, `Listino ${f.name}`, 'LISTINO', req.user.id]);
      await q('UPDATE articles SET unit_price=$2, price_verified=TRUE, price_source=$3 WHERE id=$1', [a.id, d.price, `Listino ${f.name}`]);
    }
  }
  await audit(req, 'LISTINO_RIGA', 'supplier', f.id, d);
  res.json({ ok: true });
}));
r.delete('/listino/:supplierId/:articleId', ah(async (req, res) => {
  await q('DELETE FROM supplier_prices WHERE supplier_id=$1 AND article_id=$2', [req.params.supplierId, req.params.articleId]);
  await q('UPDATE articles SET supplier_id=NULL WHERE id=$2 AND supplier_id=$1', [req.params.supplierId, req.params.articleId]);
  await audit(req, 'LISTINO_TOGLI', 'supplier', req.params.supplierId, { article_id: Number(req.params.articleId) });
  res.json({ ok: true });
}));
// articoli che si possono mettere a listino o in un ordine d'acquisto (Magazzino Laboratorio e Magazzino TD)
r.get('/articoli-acquistabili', ah(async (req, res) => {
  const parole = String(req.query.q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5).map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  res.json(await many(`SELECT a.id, a.code, a.supplier_code, a.name, a.source, coalesce(nullif(a.pack_label, ''), 'confezione') AS pack_label, a.unit_price::float AS unit_price, a.supplier_id, f.name AS fornitore
    FROM articles a LEFT JOIN suppliers f ON f.id=a.supplier_id WHERE a.active AND a.source <> 'AMAZON' AND ($1::int IS NULL OR a.supplier_id=$1 OR a.supplier_id IS NULL)
      AND (cardinality($2::text[]) = 0 OR lower(concat_ws(' ', a.name, a.code, a.supplier_code)) LIKE ALL($2::text[])) ORDER BY (a.supplier_id IS NULL), a.name LIMIT 60`, [Number(req.query.supplier_id) || null, parole]));
}));

// ---- ordini d'acquisto
r.get('/acquisti', ah(async (_req, res) => res.json({ ordini: await elencoAcquisti(), fornitori: await many(`SELECT id, name, email FROM suppliers WHERE active AND channel='EMAIL' ORDER BY name`),
  lab_approvati: await many(`SELECT lo.id, lo.month FROM lab_orders lo WHERE lo.status='APPROVATO' AND NOT EXISTS (SELECT 1 FROM purchase_orders po WHERE po.lab_order_id=lo.id AND po.status <> 'ANNULLATO') ORDER BY lo.month DESC LIMIT 6`).catch(() => []) })));
r.get('/acquisti/:id', ah(async (req, res) => res.json(await ordineAcquisto(req.params.id))));
r.get('/acquisti/:id/pdf', ah(async (req, res) => {
  const o = await ordineAcquisto(req.params.id);
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${o.number}.pdf"`);
  res.send(await pdfAcquisto(o));
}));
r.post('/acquisti', ah(async (req, res) => {
  const d = parse(z.object({ supplier_id: z.coerce.number().int(), notes: opt(z.string().max(500)), expected_at: opt(giorno), righe: z.array(z.object({ article_id: z.coerce.number().int(), qty: z.coerce.number().int().min(1).max(100000), unit_price: opt(z.coerce.number().min(0)) })).min(1).max(500) }), req.body);
  const o = await creaAcquisto(d, req.user);
  await audit(req, 'ACQUISTO_CREA', 'purchase_order', o.id, { number: o.number, righe: d.righe.length });
  res.status(201).json(o);
}));
r.post('/acquisti/da-ordine-laboratorio/:id', ah(async (req, res) => {
  const out = await acquistiDaOrdineLab(req.params.id, req.user);
  await audit(req, 'ACQUISTO_DA_LABORATORIO', 'lab_order', req.params.id, { creati: out.creati.map((o) => o.number), senza: out.senza_fornitore.length });
  res.status(201).json(out);
}));
r.put('/acquisti/:id', ah(async (req, res) => {
  const d = parse(z.object({ notes: opt(z.string().max(500)), expected_at: opt(giorno), righe: z.array(z.object({ line_id: z.coerce.number().int(), qty: z.coerce.number().int().min(0).max(100000), unit_price: opt(z.coerce.number().min(0)) })).max(500).optional() }), req.body);
  res.json(await modificaAcquisto(req.params.id, { notes: d.notes ?? undefined, expected_at: d.expected_at ?? undefined, righe: d.righe || null }, req.user));
}));
r.post('/acquisti/:id/invia', ah(async (req, res) => {
  const out = await inviaAcquisto(req.params.id, req.user, { ripeti: Boolean(req.body?.ripeti) });
  await audit(req, 'ACQUISTO_INVIA', 'purchase_order', req.params.id, out);
  res.json(out);
}));
r.post('/acquisti/:id/entrata', ah(async (req, res) => {
  const d = parse(z.object({ data: opt(giorno), ddt: opt(z.string().trim().max(60)), righe: z.array(z.object({ line_id: z.coerce.number().int(), qty: z.coerce.number().int().min(0).max(100000), lot: opt(z.string().trim().max(60)), expiry: opt(giorno) })).min(1).max(500) }), req.body);
  const out = await entrataAcquisto(req.params.id, d, req.user);
  await audit(req, 'ACQUISTO_ENTRATA', 'purchase_order', req.params.id, out);
  res.json(out);
}));
r.post('/acquisti/:id/annulla', ah(async (req, res) => {
  const out = await annullaAcquisto(req.params.id, req.body?.motivo);
  await audit(req, 'ACQUISTO_ANNULLA', 'purchase_order', req.params.id, { motivo: req.body?.motivo || null });
  res.json(out);
}));

// ---- budget delle spese minute
r.get('/budget', ah(async (req, res) => { const mese = /^\d{4}-\d{2}$/.test(req.query.mese || '') ? req.query.mese : todayRome().slice(0, 7); res.json({ mese, righe: await budgetMese(mese) }); }));
r.put('/budget/:strutturaId', ah(async (req, res) => {
  const d = parse(z.object({ monthly_amount: opt(z.coerce.number().min(0).max(1000000)) }), req.body);
  if (!(await one('SELECT 1 FROM strutture_v WHERE id=$1', [req.params.strutturaId]))) throw notFound();
  if (d.monthly_amount == null) await q('DELETE FROM site_budgets WHERE struttura_id=$1', [req.params.strutturaId]);
  else await q(`INSERT INTO site_budgets (struttura_id, monthly_amount, updated_by) VALUES ($1,$2,$3) ON CONFLICT (struttura_id) DO UPDATE SET monthly_amount=$2, updated_by=$3, updated_at=now()`, [req.params.strutturaId, d.monthly_amount, req.user.id]);
  await audit(req, 'BUDGET_SPESE_MINUTE', 'struttura', req.params.strutturaId, d);
  res.json({ ok: true });
}));

export default r;

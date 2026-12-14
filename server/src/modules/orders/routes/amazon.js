// Amazon Business (v0.99.75): articoli per spese minute e cancelleria, invio dell'ordine alla Ordering API, stato, arrivo della merce.
// Montate sotto /api/orders/amazon. Articoli, invio e stato: Area Operations. Arrivo: Area Operations e la struttura dell'ordine.
import { Router } from 'express';
import { z } from 'zod';
import { one, many, q } from '../db.js';
import { ah, bad, notFound, audit, parse } from '../lib/util.js';
import { requireRole, OPS_ROLES, isOps } from '../lib/access.js';
import { statoAmazon, anteprimaAmazon, inviaOrdineAmazon, sincronizzaOrdineAmazon, registraArrivoAmazon, registraOrdineManualeAmazon, righeDaOrdinareAmazon, offertaAmazon, ASIN_RE } from '../lib/amazonBusiness.js';

const r = Router();
const ops = requireRole(...OPS_ROLES);
const opt = (s) => s.optional().nullable().transform((v) => (v === '' || v === undefined ? null : v));

r.get('/', ops, ah(async (_req, res) => {
  const articoli = await many(`SELECT a.id, a.code, a.name, a.asin, a.amazon_price, a.unit, a.pack_size, a.pack_label, a.category_code, c.name AS category_name, a.min_stock_packs, a.active, a.amazon_offer, a.vat_rate,
      a.visible_all, a.visible_sedi, a.visible_poli, a.visible_lab, a.visible_service,
      coalesce((SELECT sum(l.qty_approved) FROM order_lines l JOIN orders o ON o.id=l.order_id WHERE l.article_id=a.id AND o.channel='AMAZON' AND o.status IN ('APPROVATO','PRESO_IN_CARICO','SPEDITO')),0)::int AS in_arrivo,
      (SELECT count(*)::int FROM packages p WHERE p.article_id=a.id AND p.status='RICEVUTO') AS in_giacenza
    FROM articles a JOIN categories c ON c.code=a.category_code WHERE a.source='AMAZON' ORDER BY a.active DESC, a.name`);
  const ordini = await many(`SELECT o.id, o.number, o.status, o.approved_at, o.amazon_status, o.amazon_order_ids, o.amazon_sent_at, o.amazon_total, o.amazon_last_error, o.amazon_trial, o.amazon_manual, o.amazon_result->'spedizioni' AS spedizioni,
      s.name || coalesce(' · ' || ds.name, '') AS struttura_label,
      (SELECT coalesce(sum(l.qty_approved),0)::int FROM order_lines l WHERE l.order_id=o.id) AS confezioni,
      (SELECT coalesce(sum(l.qty_received),0)::int FROM order_lines l WHERE l.order_id=o.id) AS ricevute
    FROM orders o JOIN strutture_v s ON s.id=o.struttura_id LEFT JOIN public.sites ds ON ds.id=o.delivery_site_id
   WHERE o.channel='AMAZON' AND o.status IN ('APPROVATO','PRESO_IN_CARICO','SPEDITO') ORDER BY o.approved_at`);
  res.json({ stato: await statoAmazon(), articoli, ordini, categorie: await many('SELECT code, name FROM categories ORDER BY sort') });
}));

// Articoli Amazon: codice automatico AMZ-0001, ASIN obbligatorio e unico, prezzo atteso facoltativo (diventa la salvaguardia del prezzo)
const campi = {
  name: z.string().trim().min(2).max(200), asin: z.string().trim().toUpperCase().regex(ASIN_RE, 'ASIN non valido: 10 caratteri tra lettere e cifre'),
  amazon_price: opt(z.coerce.number().min(0).max(100000)), unit: z.string().trim().min(1).max(60).optional(), pack_size: z.coerce.number().int().min(1).max(100000).optional(), pack_label: z.string().trim().min(1).max(120).optional(),
  category_code: z.string().optional(), min_stock_packs: z.coerce.number().int().min(0).max(100000).optional(), active: z.boolean().optional(),
  visible_all: z.boolean().optional(), visible_sedi: z.boolean().optional(), visible_poli: z.boolean().optional(), visible_lab: z.boolean().optional(), visible_service: z.boolean().optional(),
};
r.post('/articoli', ops, ah(async (req, res) => {
  const a = parse(z.object(campi), req.body);
  a.category_code = a.category_code || 'CANCELLERIA'; a.unit = a.unit || 'pezzo'; a.pack_size = a.pack_size || 1; a.pack_label = a.pack_label || 'confezione';
  if (!(await one('SELECT 1 FROM categories WHERE code=$1', [a.category_code]))) throw bad('Categoria inesistente');
  if (await one(`SELECT 1 FROM articles WHERE source='AMAZON' AND upper(asin)=$1`, [a.asin])) throw bad(`Esiste già un articolo Amazon con ASIN ${a.asin}`);
  if (![a.visible_all, a.visible_sedi, a.visible_poli, a.visible_lab, a.visible_service].some((v) => v !== undefined)) { a.visible_sedi = true; a.visible_poli = true; a.visible_lab = true; }
  if (a.amazon_price != null) a.unit_price = a.amazon_price;
  const n = (await one(`SELECT coalesce(max(substring(code from '^AMZ-([0-9]+)$')::int), 0) + 1 AS n FROM articles WHERE code ~ '^AMZ-[0-9]+$'`)).n;
  const cols = Object.keys(a).filter((k) => a[k] !== undefined);
  const row = await one(`INSERT INTO articles (code, ${cols.join(',')}, source, supplier, sort) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(',')}, 'AMAZON', 'Amazon Business', (SELECT coalesce(max(sort),0)+1 FROM articles)) RETURNING id, code`,
    [`AMZ-${String(n).padStart(4, '0')}`, ...cols.map((c) => a[c])]);
  await audit(req, 'AMAZON_ARTICOLO_CREA', 'article', row.id, { ...a, code: row.code });
  res.status(201).json(row);
}));
r.put('/articoli/:id', ops, ah(async (req, res) => {
  const d = parse(z.object(Object.fromEntries(Object.entries(campi).map(([k, v]) => [k, v.optional()]))), req.body);
  if (d.asin && await one(`SELECT 1 FROM articles WHERE source='AMAZON' AND upper(asin)=$1 AND id<>$2`, [d.asin, req.params.id])) throw bad(`Esiste già un articolo Amazon con ASIN ${d.asin}`);
  if (d.category_code && !(await one('SELECT 1 FROM categories WHERE code=$1', [d.category_code]))) throw bad('Categoria inesistente');
  if (d.amazon_price != null) d.unit_price = d.amazon_price;
  const cols = Object.keys(d).filter((k) => d[k] !== undefined);
  if (!cols.length) throw bad('Nessun dato');
  const out = await q(`UPDATE articles SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')}, updated_at=now() WHERE id=$1 AND source='AMAZON'`, [req.params.id, ...cols.map((c) => d[c])]);
  if (!out.rowCount) throw notFound('Articolo Amazon non trovato');
  await audit(req, 'AMAZON_ARTICOLO_MODIFICA', 'article', req.params.id, d);
  res.json({ ok: true });
}));

r.get('/ordini/:id/anteprima', ops, ah(async (req, res) => res.json(await anteprimaAmazon(req.params.id))));
r.post('/ordini/:id/invia', ops, ah(async (req, res) => {
  const out = await inviaOrdineAmazon(req.params.id, { actor: req.user.full_name, userId: req.user.id, manuale: true });
  if (out.skipped) throw bad(`Ordine non trasmesso: ${out.skipped}`);
  await audit(req, out.prova ? 'AMAZON_ORDINE_PROVA' : 'AMAZON_ORDINE_INVIA', 'order', req.params.id, { stato: out.esito?.stato, totale: out.esito?.totale, ordini: out.esito?.ordini });
  res.json(out);
}));
r.post('/ordini/:id/sincronizza', ops, ah(async (req, res) => {
  try { res.json(await sincronizzaOrdineAmazon(req.params.id, { userId: req.user.id })); } catch (e) { throw e.status ? e : bad(e.message); }
}));
// Senza API: righe da ordinare sul sito (ASIN e collegamento) e registrazione dell'ordine fatto a mano
r.get('/ordini/:id/da-ordinare', ops, ah(async (req, res) => res.json(await righeDaOrdinareAmazon(req.params.id))));
r.post('/ordini/:id/manuale', ops, ah(async (req, res) => {
  const d = parse(z.object({ numero: z.string().trim().min(6).max(40), totale: opt(z.coerce.number().min(0).max(1000000)), consegna: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)) }), req.body);
  const out = await registraOrdineManualeAmazon(req.params.id, d, { userId: req.user.id, actor: req.user.full_name });
  await audit(req, 'AMAZON_ORDINE_MANUALE', 'order', req.params.id, d);
  res.json(out);
}));
// Prezzo e offerta di un articolo su Amazon Business, letti ora (API abilitate)
r.post('/articoli/:id/offerta', ops, ah(async (req, res) => {
  const a = await one(`SELECT id, asin, amazon_price FROM articles WHERE id=$1 AND source='AMAZON'`, [req.params.id]); if (!a) throw notFound();
  if (!a.asin) throw bad('Articolo senza ASIN');
  let r; try { r = await offertaAmazon(a.asin, a.amazon_price); } catch (e) { throw bad(e.message); }
  if (!r.disponibile) throw bad(`Lettura non disponibile: ${r.motivo}`);
  const o = r.offerta ? { ...r.offerta, at: new Date().toISOString() } : { at: new Date().toISOString(), non_trovato: true };
  await q('UPDATE articles SET amazon_offer=$2 WHERE id=$1', [a.id, JSON.stringify(o)]);
  res.json(o);
}));
// Arrivo della merce: Area Operations, oppure la struttura a cui l'ordine è destinato
r.post('/ordini/:id/arrivo', ah(async (req, res) => {
  const o = await one('SELECT id, struttura_id FROM orders WHERE id=$1', [req.params.id]);
  if (!o || (!isOps(req.user) && o.struttura_id !== req.user.struttura_id)) throw notFound();
  const d = parse(z.object({ righe: z.array(z.object({ line_id: z.coerce.number().int(), confezioni: z.coerce.number().int().min(0).max(100000) })).max(500).optional().nullable(), nota: opt(z.string().max(300)) }), req.body || {});
  const out = await registraArrivoAmazon(o.id, { righe: d.righe || null, userId: req.user.id, nota: d.nota });
  await audit(req, 'AMAZON_ARRIVO', 'order', o.id, out);
  res.json(out);
}));

export default r;

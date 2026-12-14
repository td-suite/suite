// Modello unico (v0.99.76, CEO 14/12/2026): riorganizzazione sul riferimento SAP, primo passo. Montate sotto /api/orders/unico.
//  - /da-fare: l'elenco di lavoro dell'Area Operations (cosa approvare, evadere, ricevere, controllare) e lo stato dei collegamenti
//    con Silva e con Amazon Business;
//  - /giacenze: tutte le ubicazioni (Magazzino Esterno, Magazzino TD, Cold Room, Warm Room, sedi) in un solo quadro (vista giacenze_v);
//  - /movimenti: il registro unico dei movimenti (vista movimenti_v);
//  - /fornitori: anagrafica dei fornitori e degli operatori logistici.
// Le viste leggono le tabelle esistenti: nessun dato è stato spostato, il valore di magazzino e le chiusure non cambiano.
import { Router } from 'express';
import { z } from 'zod';
import { one, many, q } from '../db.js';
import { ah, bad, notFound, audit, parse, todayRome, getSetting } from '../lib/util.js';
import { requireRole, OPS_ROLES, isOps } from '../lib/access.js';
import { pendingStockCounts } from '../lib/alerts.js';
import { getConnector } from '../../../lib/connectors.js';
import { impostazioniAmazon, mancanzeAmazon } from '../lib/amazonBusiness.js';
import { fabbisogni, budgetMese } from '../lib/ciclo.js';

const r = Router();
const ops = requireRole(...OPS_ROLES);
const opt = (s) => s.optional().nullable().transform((v) => (v === '' || v === undefined ? null : v));
export const NOME_UBICAZIONE = { ESTERNO: 'Magazzino Esterno', TD: 'Magazzino TD', LAB_COLD: 'Magazzino Laboratorio · Cold Room', LAB_WARM: 'Magazzino Laboratorio · Warm Room' };

// ---------------------------------------------------------------- Da fare
const ORD = `o.id, o.number, o.status, o.urgent, o.channel, o.updated_at, o.approved_at, s.name || coalesce(' · ' || ds.name, '') AS struttura,
  (SELECT coalesce(sum(coalesce(l.qty_approved, l.qty_requested)),0)::int FROM order_lines l WHERE l.order_id=o.id) AS confezioni`;
const DA = `FROM orders o JOIN strutture_v s ON s.id=o.struttura_id LEFT JOIN public.sites ds ON ds.id=o.delivery_site_id`;
r.get('/da-fare', ops, ah(async (_req, res) => {
  const lista = (where, ordine = 'o.urgent DESC, o.updated_at') => many(`SELECT ${ORD}, o.silva_send_status, o.silva_send_message AS silva_last_error, o.amazon_status, o.amazon_last_error ${DA} WHERE ${where} ORDER BY ${ordine} LIMIT 8`);
  const conta = async (where) => (await one(`SELECT count(*)::int AS n FROM orders o WHERE ${where}`)).n;
  const W = {
    approvare: `o.status='INVIATO'`,
    evadere_esterno: `o.status IN ('APPROVATO','PRESO_IN_CARICO') AND o.channel='SILVA'`,
    evadere_td: `o.status IN ('APPROVATO','PRESO_IN_CARICO') AND o.channel='TD'`,
    inviare_amazon: `o.status='APPROVATO' AND o.channel='AMAZON'`,
    ricevere: `o.status IN ('SPEDITO','CONSEGNATO') AND o.channel <> 'AMAZON'`,
    ricevere_amazon: `o.status IN ('PRESO_IN_CARICO','SPEDITO') AND o.channel='AMAZON'`,
  };
  const sezioni = {};
  for (const [k, w] of Object.entries(W)) sezioni[k] = { n: await conta(w), ordini: await lista(w) };
  const month = todayRome().slice(0, 7);
  const sottoScorta = await many(`SELECT * FROM (
      SELECT g.ubicazione, g.kind, coalesce(s.name, '') AS struttura, a.id AS article_id, a.code, a.name, g.qty::float AS qty, a.min_stock_packs AS minimo
        FROM giacenze_v g JOIN articles a ON a.id=g.article_id LEFT JOIN strutture_v s ON s.id=g.struttura_id
       WHERE a.active AND a.min_stock_packs > 0 AND g.kind IN ('TD','SEDE') AND g.qty < a.min_stock_packs
      UNION ALL
      SELECT 'TD', 'TD', '', a.id, a.code, a.name, 0, a.min_stock_packs FROM articles a
       WHERE a.active AND a.source='TD' AND a.min_stock_packs > 0 AND NOT EXISTS (SELECT 1 FROM giacenze_v g WHERE g.ubicazione='TD' AND g.article_id=a.id)) x
    ORDER BY (x.qty / x.minimo), x.name LIMIT 12`);
  const sottoScortaN = (await one(`SELECT (SELECT count(*) FROM giacenze_v g JOIN articles a ON a.id=g.article_id WHERE a.active AND a.min_stock_packs > 0 AND g.kind IN ('TD','SEDE') AND g.qty < a.min_stock_packs)::int
    + (SELECT count(*) FROM articles a WHERE a.active AND a.source='TD' AND a.min_stock_packs > 0 AND NOT EXISTS (SELECT 1 FROM giacenze_v g WHERE g.ubicazione='TD' AND g.article_id=a.id))::int AS n`)).n;
  const scadenze = await many(`SELECT g.ubicazione, g.kind, coalesce(s.name, '') AS struttura, a.id AS article_id, a.code, a.name, g.qty::float AS qty, g.next_expiry
      FROM giacenze_v g JOIN articles a ON a.id=g.article_id LEFT JOIN strutture_v s ON s.id=g.struttura_id
     WHERE g.next_expiry IS NOT NULL AND g.next_expiry < current_date + 60 ORDER BY g.next_expiry LIMIT 12`);
  const scadenzeN = (await one(`SELECT count(*)::int AS n FROM giacenze_v g WHERE g.next_expiry IS NOT NULL AND g.next_expiry < current_date + 60`)).n;
  const difformita = await many(`SELECT i.id, i.kind, i.opened_at, o.id AS order_id, o.number, s.name AS struttura FROM issues i JOIN orders o ON o.id=i.order_id JOIN strutture_v s ON s.id=o.struttura_id WHERE i.status='APERTA' ORDER BY i.opened_at LIMIT 8`);
  const difformitaN = (await one(`SELECT count(*)::int AS n FROM issues WHERE status='APERTA'`)).n;
  const conte = await pendingStockCounts(month);
  const lab = await many(`SELECT id, month FROM lab_orders WHERE status='DA_APPROVARE' ORDER BY month`).catch(() => []);
  // collegamenti: Silva e Amazon Business (mai le credenziali)
  const cs = await getConnector('SILVA').catch(() => null); const ca = await getConnector('AMAZON').catch(() => null);
  const impA = impostazioniAmazon(ca);
  const erroriSilva = (await one(`SELECT count(*)::int AS n FROM orders WHERE channel='SILVA' AND status IN ('APPROVATO','PRESO_IN_CARICO') AND silva_send_status IN ('ERRORE','BLOCCATO','IN_CODA')`)).n;
  const erroriAmazon = (await one(`SELECT count(*)::int AS n FROM orders WHERE channel='AMAZON' AND status='APPROVATO' AND amazon_status IN ('ERRORE','RIFIUTATO')`)).n;
  // v0.99.77: proposte di riordino, ordini d'acquisto, quadratura del registro, budget
  const riordino = await fabbisogni();
  const oa = await many(`SELECT po.id, po.number, po.status, po.expected_at, f.name AS fornitore, (SELECT coalesce(sum(l.qty),0)::int FROM purchase_order_lines l WHERE l.po_id=po.id) AS confezioni,
      (SELECT coalesce(sum(l.qty_received),0)::int FROM purchase_order_lines l WHERE l.po_id=po.id) AS ricevute, (po.expected_at IS NOT NULL AND po.expected_at < current_date) AS in_ritardo
    FROM purchase_orders po JOIN suppliers f ON f.id=po.supplier_id WHERE po.status IN ('BOZZA','INVIATO','PARZIALE') ORDER BY po.expected_at NULLS LAST, po.created_at LIMIT 40`);
  const quad = await one(`SELECT count(*) FILTER (WHERE differenza <> 0)::int AS differenze FROM quadratura_v`);
  const fuori = (await budgetMese()).filter((x) => x.budget != null && x.speso > x.budget);
  const documenti = await one(`SELECT (SELECT count(*) FROM delivery_notes WHERE status='DA_VERIFICARE')::int AS bolle, (SELECT count(*) FROM delivery_notes WHERE status='DA_VERIFICARE' AND po_id IS NULL)::int AS bolle_senza_ordine,
      (SELECT count(*) FROM supplier_invoices WHERE status='DIFFORME')::int AS fatture_difformi, (SELECT count(*) FROM articles WHERE source='AMAZON' AND active AND (amazon_offer->>'in_offerta')::boolean)::int AS offerte_amazon`);
  res.json({ oggi: todayRome(), sezioni, documenti, riordino: { n: riordino.length, righe: riordino.slice(0, 8) },
    acquisti: { bozze: oa.filter((o) => o.status === 'BOZZA').slice(0, 8), attesi: oa.filter((o) => o.status !== 'BOZZA').slice(0, 8) }, quadratura: quad, fuori_budget: fuori,
    sotto_scorta: { n: sottoScortaN, righe: sottoScorta.map((x) => ({ ...x, ubicazione_nome: NOME_UBICAZIONE[x.ubicazione] || x.struttura })) },
    scadenze: { n: scadenzeN, righe: scadenze.map((x) => ({ ...x, ubicazione_nome: NOME_UBICAZIONE[x.ubicazione] || x.struttura })) },
    difformita: { n: difformitaN, righe: difformita },
    inventari: { mese: month, n: conte.length, sedi: conte.map((c) => ({ id: c.id, name: c.name, bozza: c.count_status === 'BOZZA', in_ritardo: Number(todayRome().slice(8, 10)) > c.stock_deadline_day })) },
    ordine_lab: lab,
    collegamenti: {
      silva: { attivo: Boolean(cs?.enabled), chiave: Boolean(cs?.credentials?.api_key), invio_automatico: cs?.settings?.push_orders !== false && String(cs?.settings?.push_orders) !== 'false',
        ultima_lettura_giacenze: await getSetting('silva_last_feed_at', null), ultimo_test: cs?.last_test_at || null, esito_test: cs?.last_status || null, ordini_in_errore: erroriSilva },
      amazon: { attivo: Boolean(ca?.enabled), pronto: mancanzeAmazon(impA).length === 0, mancanze: mancanzeAmazon(impA), prova: impA.trial, invio_automatico: impA.push,
        ultimo_test: ca?.last_test_at || null, esito_test: ca?.last_status || null, ordini_in_errore: erroriAmazon },
    } });
}));

// ---------------------------------------------------------------- Giacenze uniche
r.get('/giacenze', ah(async (req, res) => {
  const mia = isOps(req.user) ? null : req.user.struttura_id;
  if (!isOps(req.user) && !mia) return res.status(403).json({ error: 'Non autorizzato' });
  const rows = await many(`SELECT g.ubicazione, g.kind, g.struttura_id, s.name AS struttura, a.id AS article_id, a.code, a.silva_code, a.supplier_code, a.name, a.source, a.category_code, c.name AS categoria,
      g.qty::float AS qty, coalesce(nullif(g.unit, ''), CASE WHEN g.kind='ESTERNO' THEN a.unit ELSE coalesce(nullif(a.pack_label, ''), 'confezione') END) AS unit, g.next_expiry, a.min_stock_packs AS minimo, a.unit_price, a.vat_rate::float AS vat_rate, coalesce(f.name, nullif(btrim(a.supplier), '')) AS fornitore,
      CASE WHEN g.kind IN ('TD','SEDE') THEN coalesce((SELECT sum(l.qty_approved) FROM order_lines l JOIN orders o ON o.id=l.order_id WHERE l.article_id=a.id AND o.status IN ('APPROVATO','PRESO_IN_CARICO','SPEDITO','CONSEGNATO')
        AND ((g.kind='SEDE' AND o.struttura_id=g.struttura_id) OR (g.kind='TD' AND FALSE))),0)::int ELSE 0 END AS in_arrivo
    FROM giacenze_v g JOIN articles a ON a.id=g.article_id JOIN categories c ON c.code=a.category_code LEFT JOIN strutture_v s ON s.id=g.struttura_id LEFT JOIN suppliers f ON f.id=a.supplier_id
   WHERE ($1::int IS NULL OR g.struttura_id=$1) ORDER BY a.name, g.kind, s.name`, [mia]);
  const oggi = todayRome(); const fra60 = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const righe = rows.map((x) => {
    // il prezzo dell'articolo è nell'unità della giacenza per i tre magazzini; nelle sedi vale solo dove è a confezione (TD, Amazon)
    const valorizzabile = x.unit_price != null && (x.kind !== 'SEDE' || ['TD', 'AMAZON'].includes(x.source));
    return { ...x, unit_price: undefined, ubicazione_nome: NOME_UBICAZIONE[x.ubicazione] || x.struttura, codice: x.silva_code || x.supplier_code || x.code,
      valore: valorizzabile ? Math.round(x.qty * Number(x.unit_price) * 100) / 100 : null,
      iva: valorizzabile ? Math.round(x.qty * Number(x.unit_price) * x.vat_rate) / 100 : null,   // IVA indetraibile: è costo
      sotto_scorta: ['TD', 'SEDE'].includes(x.kind) && x.minimo > 0 && x.qty < x.minimo, in_scadenza: Boolean(x.next_expiry && String(x.next_expiry).slice(0, 10) < fra60), scaduto: Boolean(x.next_expiry && String(x.next_expiry).slice(0, 10) < oggi) };
  });
  const ubic = new Map();
  for (const x of righe) { const u = ubic.get(x.ubicazione) || { key: x.ubicazione, kind: x.kind, nome: x.ubicazione_nome, articoli: 0, valore: 0, senza_valore: 0 }; u.articoli++; if (x.valore != null) u.valore = Math.round((u.valore + x.valore) * 100) / 100; else u.senza_valore++; ubic.set(x.ubicazione, u); }
  const ordine = { ESTERNO: 1, TD: 2, LAB: 3, SEDE: 4 };
  res.json({ righe, ubicazioni: [...ubic.values()].sort((a, b) => ordine[a.kind] - ordine[b.kind] || a.nome.localeCompare(b.nome)), lettura_esterno: await getSetting('silva_last_feed_at', null) });
}));

// ---------------------------------------------------------------- Registro unico dei movimenti
r.get('/movimenti', ah(async (req, res) => {
  const mia = isOps(req.user) ? null : req.user.struttura_id;
  if (!isOps(req.user) && !mia) return res.status(403).json({ error: 'Non autorizzato' });
  const d = parse(z.object({ ubicazione: opt(z.string().max(40)), tipo: opt(z.enum(['INIZIALE', 'ENTRATA', 'TRASFERIMENTO', 'CONSUMO', 'RETTIFICA', 'LETTURA'])), article_id: opt(z.coerce.number().int()), q: opt(z.string().max(80)),
    da: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)), a: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)) }), req.query);
  const da = d.da || new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10); const a = d.a || todayRome();
  const parole = String(d.q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5).map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  const rows = await many(`SELECT m.fonte, m.at, m.ubicazione, m.kind, s.name AS struttura, m.article_id, a.code, a.name, m.tipo, m.qty::float AS qty, m.order_id, o.number AS order_number, m.lot, m.expiry, m.note, u.full_name AS utente
      FROM movimenti_v m JOIN articles a ON a.id=m.article_id LEFT JOIN strutture_v s ON s.id=m.struttura_id LEFT JOIN orders o ON o.id=m.order_id LEFT JOIN users u ON u.id=m.user_id
     WHERE (m.at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date AND ($3::int IS NULL OR m.struttura_id=$3) AND ($4::text IS NULL OR m.ubicazione=$4 OR ($4='LAB' AND m.kind='LAB') OR ($4='SEDE' AND m.kind='SEDE'))
       AND ($5::text IS NULL OR m.tipo=$5) AND ($6::int IS NULL OR m.article_id=$6) AND (cardinality($7::text[]) = 0 OR lower(a.name || ' ' || a.code) LIKE ALL($7::text[]))
     ORDER BY m.at DESC LIMIT 501`, [da, a, mia, d.ubicazione, d.tipo, d.article_id, parole]);
  res.json({ da, a, troncato: rows.length > 500, righe: rows.slice(0, 500).map((x) => ({ ...x, ubicazione_nome: NOME_UBICAZIONE[x.ubicazione] || x.struttura })) });
}));

// ---------------------------------------------------------------- Fornitori
const campi = { name: z.string().trim().min(2).max(160), role: z.enum(['FORNITORE', 'OPERATORE_LOGISTICO']).optional(), vat_number: opt(z.string().trim().max(20)), email: opt(z.string().trim().email().max(160)), phone: opt(z.string().trim().max(40)),
  contact: opt(z.string().trim().max(120)), lead_time_days: opt(z.coerce.number().int().min(0).max(365)), min_order: opt(z.coerce.number().min(0).max(1000000)), payment_terms: opt(z.string().trim().max(120)), notes: opt(z.string().trim().max(1000)), active: z.boolean().optional() };
r.get('/fornitori', ops, ah(async (_req, res) => {
  res.json(await many(`SELECT f.*, (SELECT count(*)::int FROM articles a WHERE a.supplier_id=f.id AND a.active) AS articoli,
      (SELECT count(*)::int FROM articles a WHERE a.supplier_id=f.id AND a.active AND a.unit_price IS NULL) AS senza_prezzo,
      CASE f.channel WHEN 'AMAZON_API' THEN (SELECT count(*)::int FROM orders o WHERE o.channel='AMAZON' AND o.status NOT IN ('BOZZA','ANNULLATO') AND o.created_at > now() - interval '12 months')
                     WHEN 'SILVA_API' THEN (SELECT count(*)::int FROM orders o WHERE o.channel='SILVA' AND o.status NOT IN ('BOZZA','INVIATO','ANNULLATO') AND o.created_at > now() - interval '12 months') ELSE NULL END AS ordini_12_mesi
    FROM suppliers f ORDER BY f.active DESC, (f.channel <> 'EMAIL') DESC, f.name`));
}));
r.get('/fornitori/:id', ops, ah(async (req, res) => {
  const f = await one('SELECT * FROM suppliers WHERE id=$1', [req.params.id]); if (!f) throw notFound();
  f.articoli = await many(`SELECT a.id, a.code, a.supplier_code, a.asin, a.name, a.source, a.pack_label, a.unit_price, a.price_verified, a.active FROM articles a WHERE a.supplier_id=$1 ORDER BY a.active DESC, a.name LIMIT 1000`, [f.id]);
  res.json(f);
}));
r.post('/fornitori', ops, ah(async (req, res) => {
  const d = parse(z.object(campi), req.body);
  if (await one('SELECT 1 FROM suppliers WHERE lower(name)=lower($1)', [d.name])) throw bad(`Esiste già un fornitore "${d.name}"`);
  const n = (await one(`SELECT coalesce(max(substring(code from '^F-([0-9]+)$')::int), 0) + 1 AS n FROM suppliers WHERE code ~ '^F-[0-9]+$'`)).n;
  const cols = Object.keys(d).filter((k) => d[k] !== undefined);
  const row = await one(`INSERT INTO suppliers (code, ${cols.join(',')}) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(',')}) RETURNING id, code`, [`F-${String(n).padStart(4, '0')}`, ...cols.map((c) => d[c])]);
  await audit(req, 'FORNITORE_CREA', 'supplier', row.id, d);
  res.status(201).json(row);
}));
r.put('/fornitori/:id', ops, ah(async (req, res) => {
  const d = parse(z.object(Object.fromEntries(Object.entries(campi).map(([k, v]) => [k, v.optional()]))), req.body);
  const cur = await one('SELECT * FROM suppliers WHERE id=$1', [req.params.id]); if (!cur) throw notFound();
  // il canale (API di Silva, API di Amazon) non si cambia da qui: lo decide il connettore
  if (d.name && await one('SELECT 1 FROM suppliers WHERE lower(name)=lower($1) AND id<>$2', [d.name, cur.id])) throw bad(`Esiste già un fornitore "${d.name}"`);
  if (cur.channel !== 'EMAIL') { delete d.role; if (d.active === false) throw bad(`${cur.name} è collegato via API: non si disattiva da qui`); }
  const cols = Object.keys(d).filter((k) => d[k] !== undefined);
  if (!cols.length) throw bad('Nessun dato');
  await q(`UPDATE suppliers SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')}, updated_at=now() WHERE id=$1`, [cur.id, ...cols.map((c) => d[c])]);
  if (d.name && d.name !== cur.name) await q('UPDATE articles SET supplier=$2 WHERE supplier_id=$1', [cur.id, d.name]);   // il nome scritto sugli articoli resta allineato
  await audit(req, 'FORNITORE_MODIFICA', 'supplier', cur.id, d);
  res.json({ ok: true });
}));
// Articoli di un fornitore: assegnazione (da un elenco di articoli) usata dalla scheda del fornitore
r.post('/fornitori/:id/articoli', ops, ah(async (req, res) => {
  const d = parse(z.object({ article_ids: z.array(z.coerce.number().int()).min(1).max(500) }), req.body);
  const f = await one('SELECT id, name FROM suppliers WHERE id=$1', [req.params.id]); if (!f) throw notFound();
  const out = await q('UPDATE articles SET supplier_id=$1, supplier=$2, updated_at=now() WHERE id = ANY($3::int[])', [f.id, f.name, d.article_ids]);
  await audit(req, 'FORNITORE_ARTICOLI', 'supplier', f.id, { articoli: d.article_ids.length });
  res.json({ ok: true, aggiornati: out.rowCount });
}));

export default r;

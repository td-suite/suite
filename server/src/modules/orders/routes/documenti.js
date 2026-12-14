// Bolle di consegna, fatture dei fornitori, indagini di mercato (v0.99.78). Montate sotto /api/orders/documenti, Area Operations.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { many } from '../db.js';
import { ah, bad, audit, parse, todayRome } from '../lib/util.js';
import { requireRole, OPS_ROLES } from '../lib/access.js';
import { elencoBolle, bolla, fileBolla, ingestBolla, correggiBolla, confermaBolla, archiviaBolla, sincronizzaBolle, statoCasellaBolle, tipoFile } from '../lib/bolle.js';
import { elencoFatture, fattura, fileFattura, righeFatturabili, salvaFattura, ricalcolaRiscontro, approvaFattura, pagaFattura, annullaFattura, leggiFattura } from '../lib/fatture.js';
import { elencoIndagini, indagine, creaIndagine, modificaIndagine, candidati, aggiungiInvitati, togliInvitato, inviaInviti, chiudiIndagine, ricercaWeb, adottaOfferta } from '../lib/indagini.js';

const r = Router();
r.use(requireRole(...OPS_ROLES));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const opt = (s) => s.optional().nullable().transform((v) => (v === '' || v === undefined ? null : v));
const giorno = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const manda = (res, f, nome) => { if (!f?.file) return res.status(404).json({ error: 'File non presente' }); res.setHeader('Content-Type', f.mime || 'application/octet-stream'); res.setHeader('Content-Disposition', `inline; filename="${String(f.filename || nome).replace(/[^\w.\- ]/g, '_')}"`); res.send(f.file); };

// ---------------- bolle
r.get('/bolle', ah(async (req, res) => res.json({ stato: await statoCasellaBolle(), bolle: (await elencoBolle({ stato: req.query.stato || null })) })));
r.get('/bolle/:id', ah(async (req, res) => { const d = await bolla(req.params.id);
  res.json({ ...d, ordini_aperti: d.supplier_id ? await many(`SELECT id, number, status FROM purchase_orders WHERE supplier_id=$1 AND status IN ('INVIATO','PARZIALE') ORDER BY created_at DESC`, [d.supplier_id]) : [] }); }));
r.get('/bolle/:id/file', ah(async (req, res) => manda(res, await fileBolla(req.params.id), 'bolla')));
r.post('/bolle', upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw bad('File mancante');
  if (!tipoFile(req.file.buffer, req.file.originalname)) throw bad('Il file non è un PDF né un\'immagine');
  const out = await ingestBolla({ buffer: req.file.buffer, filename: req.file.originalname, source: 'CARICATA', userId: req.user.id });
  await audit(req, 'BOLLA_CARICA', 'delivery_note', out.id, { doppio: out.doppio });
  res.status(out.doppio ? 200 : 201).json(out);
}));
r.post('/bolle/leggi-casella', ah(async (req, res) => res.json(await sincronizzaBolle({ userId: req.user.id }))));
r.put('/bolle/:id', ah(async (req, res) => {
  const d = parse(z.object({ supplier_id: opt(z.coerce.number().int()).optional(), po_id: opt(z.coerce.number().int()).optional(), ddt_number: opt(z.string().max(60)).optional(), ddt_date: opt(giorno).optional(),
    righe: z.array(z.object({ codice: opt(z.string().max(80)), descrizione: opt(z.string().max(300)), qty: z.coerce.number().min(0).max(1000000), unita: opt(z.string().max(30)), lotto: opt(z.string().max(60)), scadenza: opt(giorno), article_id: opt(z.coerce.number().int()), come: opt(z.string().max(40)) })).max(300).optional() }), req.body);
  const b = req.body || {};
  res.json(await correggiBolla(req.params.id, { supplier_id: 'supplier_id' in b ? d.supplier_id : undefined, po_id: 'po_id' in b ? d.po_id : undefined, ddt_number: 'ddt_number' in b ? d.ddt_number : undefined, ddt_date: 'ddt_date' in b ? d.ddt_date : undefined, righe: d.righe }));
}));
r.post('/bolle/:id/conferma', ah(async (req, res) => { const out = await confermaBolla(req.params.id, req.user, { nota: req.body?.nota || null }); await audit(req, 'BOLLA_CONFERMA', 'delivery_note', req.params.id, out); res.json(out); }));
r.post('/bolle/:id/archivia', ah(async (req, res) => { const out = await archiviaBolla(req.params.id, req.user, req.body?.nota); await audit(req, 'BOLLA_ARCHIVIA', 'delivery_note', req.params.id, { nota: req.body?.nota || null }); res.json(out); }));

// ---------------- fatture
const fatturaSchema = z.object({ supplier_id: z.coerce.number().int(), number: z.string().trim().min(1).max(60), invoice_date: giorno, due_date: opt(giorno), net: z.coerce.number().min(0).max(100000000), vat: z.coerce.number().min(0).max(100000000).optional(), total: opt(z.coerce.number().min(0)), note: opt(z.string().max(500)),
  righe: z.array(z.object({ po_line_id: opt(z.coerce.number().int()), article_id: opt(z.coerce.number().int()), description: opt(z.string().max(300)), qty: z.coerce.number().min(0).max(1000000), unit_price: z.coerce.number().min(0).max(10000000), vat_rate: opt(z.coerce.number().min(0).max(100)) })).min(1).max(500) });
r.get('/fatture', ah(async (req, res) => res.json({ fatture: await elencoFatture({ stato: req.query.stato || null }), fornitori: await many(`SELECT id, name FROM suppliers WHERE active AND channel='EMAIL' ORDER BY name`) })));
r.get('/fatture/fatturabili/:supplierId', ah(async (req, res) => res.json(await righeFatturabili(req.params.supplierId))));
r.post('/fatture/leggi', upload.single('file'), ah(async (req, res) => { if (!req.file) throw bad('File mancante'); const mime = tipoFile(req.file.buffer, req.file.originalname); if (!mime) throw bad('Il file non è un PDF né un\'immagine');
  try { res.json(await leggiFattura(req.file.buffer, mime, req.user.id)); } catch (e) { throw e.status ? e : bad(`Lettura non riuscita: ${String(e.message).slice(0, 200)}`); } }));
r.get('/fatture/:id', ah(async (req, res) => res.json(await fattura(req.params.id))));
r.get('/fatture/:id/file', ah(async (req, res) => manda(res, await fileFattura(req.params.id), 'fattura')));
r.post('/fatture', upload.single('file'), ah(async (req, res) => {
  let corpo = req.body; if (typeof req.body?.dati === 'string') { try { corpo = JSON.parse(req.body.dati); } catch { throw bad('Dati non validi'); } }
  const d = parse(fatturaSchema, corpo);
  const file = req.file ? { filename: req.file.originalname, mime: tipoFile(req.file.buffer, req.file.originalname) || req.file.mimetype, buffer: req.file.buffer } : null;
  const out = await salvaFattura(d, req.user, { file });
  await audit(req, 'FATTURA_REGISTRA', 'supplier_invoice', out.id, { number: d.number, conforme: out.conforme });
  res.status(201).json(out);
}));
r.put('/fatture/:id', ah(async (req, res) => { const d = parse(fatturaSchema, req.body); const out = await salvaFattura(d, req.user, { id: Number(req.params.id) }); await audit(req, 'FATTURA_MODIFICA', 'supplier_invoice', req.params.id, { conforme: out.conforme }); res.json(out); }));
r.post('/fatture/:id/riscontro', ah(async (req, res) => res.json(await ricalcolaRiscontro(req.params.id))));
r.post('/fatture/:id/approva', ah(async (req, res) => { const out = await approvaFattura(req.params.id, req.user, req.body?.nota); await audit(req, out.forzata ? 'FATTURA_APPROVA_CON_DIFFERENZE' : 'FATTURA_APPROVA', 'supplier_invoice', req.params.id, { nota: req.body?.nota || null }); res.json(out); }));
r.post('/fatture/:id/pagata', ah(async (req, res) => { const g = giorno.safeParse(req.body?.data).success ? req.body.data : todayRome(); const out = await pagaFattura(req.params.id, g); await audit(req, 'FATTURA_PAGATA', 'supplier_invoice', req.params.id, { data: g }); res.json(out); }));
r.post('/fatture/:id/annulla', ah(async (req, res) => { const out = await annullaFattura(req.params.id, req.body?.motivo); await audit(req, 'FATTURA_ANNULLA', 'supplier_invoice', req.params.id, { motivo: req.body?.motivo }); res.json(out); }));

// ---------------- indagini di mercato
r.get('/indagini', ah(async (_req, res) => res.json(await elencoIndagini())));
r.post('/indagini', ah(async (req, res) => {
  const d = parse(z.object({ title: z.string().trim().min(2).max(160), deadline: opt(giorno), notes: opt(z.string().max(1000)), articoli: z.array(z.object({ article_id: z.coerce.number().int(), qty_year: opt(z.coerce.number().int().min(1).max(10000000)) })).min(1).max(200) }), req.body);
  const s = await creaIndagine(d, req.user); await audit(req, 'INDAGINE_CREA', 'market_survey', s.id, { number: s.number, articoli: d.articoli.length }); res.status(201).json(s);
}));
r.get('/indagini/articoli', ah(async (req, res) => {
  const parole = String(req.query.q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5).map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  res.json(await many(`SELECT a.id, a.code, a.name, a.source, coalesce(nullif(a.pack_label, ''), 'confezione') AS pack_label, a.unit_price::float AS unit_price, coalesce(f.name, nullif(btrim(a.supplier), '')) AS fornitore
    FROM articles a LEFT JOIN suppliers f ON f.id=a.supplier_id WHERE a.active AND (cardinality($1::text[]) = 0 OR lower(concat_ws(' ', a.name, a.code, a.supplier_code, a.silva_code, a.asin)) LIKE ALL($1::text[])) ORDER BY a.name LIMIT 40`, [parole]));
}));
r.get('/indagini/:id', ah(async (req, res) => res.json({ ...(await indagine(req.params.id)), candidati: await candidati(req.params.id) })));
r.put('/indagini/:id', ah(async (req, res) => { const d = parse(z.object({ title: z.string().trim().min(2).max(160).optional(), deadline: z.union([giorno, z.literal('')]).optional(), notes: z.string().max(1000).optional() }), req.body); res.json(await modificaIndagine(req.params.id, d)); }));
r.post('/indagini/:id/ricerca', ah(async (req, res) => res.json(await ricercaWeb(req.params.id))));
r.post('/indagini/:id/invitati', ah(async (req, res) => {
  const d = parse(z.object({ lista: z.array(z.object({ supplier_id: opt(z.coerce.number().int()), name: opt(z.string().trim().max(160)), email: opt(z.string().trim().max(160)) })).min(1).max(100) }), req.body);
  const out = await aggiungiInvitati(req.params.id, d.lista); await audit(req, 'INDAGINE_INVITATI', 'market_survey', req.params.id, out); res.json(out);
}));
r.delete('/indagini/:id/invitati/:inviteId', ah(async (req, res) => res.json(await togliInvitato(req.params.id, req.params.inviteId))));
r.post('/indagini/:id/invia', ah(async (req, res) => { const out = await inviaInviti(req.params.id, req.user, { sollecito: Boolean(req.body?.sollecito) }); await audit(req, req.body?.sollecito ? 'INDAGINE_SOLLECITO' : 'INDAGINE_INVIA', 'market_survey', req.params.id, out); res.json(out); }));
r.post('/indagini/:id/chiudi', ah(async (req, res) => { const out = await chiudiIndagine(req.params.id, req.body?.annulla ? 'ANNULLATA' : 'CHIUSA'); await audit(req, 'INDAGINE_CHIUDI', 'market_survey', req.params.id, {}); res.json(out); }));
r.post('/indagini/offerte/:offerId/adotta', ah(async (req, res) => { const out = await adottaOfferta(req.params.offerId, req.user); await audit(req, 'INDAGINE_ADOTTA', 'market_survey_offer', req.params.offerId, out); res.json(out); }));

export default r;

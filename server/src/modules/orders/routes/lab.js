// Magazzino Laboratorio (v0.99.38): articoli solo suoi in due sezioni (Cold Room, Warm Room), giacenza a movimenti con prezzo, situazione
// di partenza, prospetto. Montate sotto /api/orders/lab, solo Area Operations. Le importazioni hanno sempre un'anteprima (dry).
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { ah, bad, audit, parse, todayRome } from '../lib/util.js';
import { requireRole, OPS_ROLES } from '../lib/access.js';
import { leggiAnagrafica, importaAnagrafica, leggiGiacenze, registraGiacenzaIniziale, situazione, registraMovimentoLab, movimenti, prospetto } from '../lib/magazzinoLab.js';

const r = Router();
r.use(requireRole(...OPS_ROLES));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const opt = (s) => s.optional().nullable().transform((v) => (v === '' || v === undefined ? null : v));
const vero = (v) => v === true || v === '1' || v === 'true';

r.get('/', ah(async (_req, res) => { res.json(await situazione()); }));
r.get('/movimenti', ah(async (req, res) => { res.json(await movimenti({ article_id: req.query.article_id ? Number(req.query.article_id) : null, limit: req.query.limit })); }));
r.get('/prospetto.xlsx', ah(async (_req, res) => {
  const buf = await prospetto();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${todayRome()}_magazzino-laboratorio.xlsx"`);
  res.send(Buffer.from(buf));
}));

// Anagrafica dal file "Elenco reagenti": senza conferma è solo un'anteprima (articoli letti, righe scartate e perché)
r.post('/import/anagrafica', requireRole('SUPERADMIN'), upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw bad('Allega il file Excel');
  const letta = await leggiAnagrafica(req.file.buffer);
  if (!vero(req.body?.conferma)) return res.json({ dry: true, foglio: letta.foglio, riepilogo: letta.riepilogo, scarti: letta.scarti, esempio: letta.articoli.slice(0, 5) });
  const out = await importaAnagrafica(letta);
  await audit(req, 'LAB_ANAGRAFICA_IMPORT', 'lab', null, { file: req.file.originalname, ...letta.riepilogo, ...out, scarti: letta.scarti });
  res.json({ dry: false, foglio: letta.foglio, riepilogo: letta.riepilogo, scarti: letta.scarti, ...out });
}));

// Situazione di partenza dal file delle giacenze (chiave = codice). Senza conferma è solo un'anteprima.
r.post('/import/giacenza-iniziale', requireRole('SUPERADMIN'), upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw bad('Allega il file Excel delle giacenze');
  const d = parse(z.object({ data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), conferma: z.any().optional(), forza_parziale: z.any().optional() }), req.body || {});
  const letta = await leggiGiacenze(req.file.buffer);
  const out = await registraGiacenzaIniziale(letta, { data: d.data, dry: !vero(d.conferma), forza_parziale: vero(d.forza_parziale) }, req.user.id);
  if (!out.dry) await audit(req, 'LAB_GIACENZA_INIZIALE', 'lab', null, { file: req.file.originalname, batch: out.batch, ...out.riepilogo, scarti: out.scarti });
  res.json(out.dry ? { ...out, righe: out.righe.slice(0, 2000) } : out);
}));

r.post('/movimenti', ah(async (req, res) => {
  const d = parse(z.object({ article_id: z.coerce.number().int(), kind: z.enum(['CARICO', 'SCARICO', 'RETTIFICA']), qty: z.coerce.number().int().min(-100000).max(100000), movement_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayRome()),
    unit_price: opt(z.coerce.number().min(0).max(1000000)), lot: opt(z.string().max(60)), expiry: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)), note: opt(z.string().max(300)) }), req.body);
  const out = await registraMovimentoLab(d, req.user.id);
  await audit(req, `LAB_${d.kind}`, 'article', d.article_id, d);
  res.status(201).json(out);
}));

export default r;

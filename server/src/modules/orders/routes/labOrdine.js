// Ordine mensile del laboratorio (v0.99.62): conta del Magazzino Laboratorio, ordine da approvare, documenti. Montate sotto
// /api/orders/lab-ordine. Conta: Area Operations e profilo Laboratorio. Approvazione: COO (impostazione) o super amministratore.
import { Router } from 'express';
import { z } from 'zod';
import { ah, audit, parse, todayRome, forbidden, getSetting } from '../lib/util.js';
import { q } from '../db.js';
import { isOps, isSuper } from '../lib/access.js';
import { datiConta, confermaConta, ordine, elenco, modificaRiga, annulla, approva, invia, chiApprova, xlsxOrdine, pdfOrdine, nomeFile } from '../lib/ordineLab.js';

const r = Router();
const puoContare = (u) => isOps(u) || u?.role === 'LAB';
r.use((req, _res, next) => (puoContare(req.user) ? next() : chiApprova(req.user).then((ok) => (ok ? next() : next(forbidden('Riservato al Laboratorio, all\'Area Operations e al COO')))).catch(next)));
const MESE = z.string().regex(/^\d{4}-\d{2}$/);

r.get('/', ah(async (req, res) => res.json({ ordini: await elenco(), approva: await chiApprova(req.user), conta: puoContare(req.user), impostazioni: isOps(req.user) ? { destinatari: await getSetting('lab_order_recipients', ''), approvatori: await getSetting('lab_order_approvers', ''), fattore: await getSetting('lab_order_factor', '1.5') } : null })));
r.get('/conta', ah(async (req, res) => { if (!puoContare(req.user)) throw forbidden(); res.json(await datiConta(parse(MESE, req.query.mese || todayRome().slice(0, 7)))); }));
r.post('/conta', ah(async (req, res) => {
  if (!puoContare(req.user)) throw forbidden();
  const d = parse(z.object({ month: MESE, count_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().max(500).optional().nullable(), righe: z.array(z.object({ article_id: z.coerce.number().int(), qty: z.coerce.number().int().min(0).max(100000) })).max(5000) }), req.body);
  const out = await confermaConta(d, req.user);
  await audit(req, 'LAB_GIACENZA_MENSILE', 'lab_order', out.id, { month: d.month, count_date: d.count_date, rettifiche: out.rettifiche, righe: out.righe });
  res.status(201).json(out);
}));
r.put('/impostazioni', ah(async (req, res) => {
  if (!isSuper(req.user)) throw forbidden('Riservato al super amministratore');
  const d = parse(z.object({ destinatari: z.string().max(500), approvatori: z.string().max(500), fattore: z.coerce.number().min(1).max(5) }), req.body);
  for (const [k, v] of [['lab_order_recipients', d.destinatari.trim()], ['lab_order_approvers', d.approvatori.trim()], ['lab_order_factor', String(d.fattore)]]) await q('INSERT INTO app_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, v]);
  await audit(req, 'LAB_ORDINE_IMPOSTAZIONI', 'settings', null, d); res.json({ ok: true });
}));
r.get('/:id(\\d+)', ah(async (req, res) => res.json(await ordine(Number(req.params.id)))));
r.put('/:id(\\d+)/righe/:lid(\\d+)', ah(async (req, res) => {
  if (!(isOps(req.user) || await chiApprova(req.user))) throw forbidden('Le quantità le corregge il COO o l\'Area Operations');
  const { qty } = parse(z.object({ qty: z.coerce.number().int().min(0).max(100000) }), req.body);
  await modificaRiga(Number(req.params.id), Number(req.params.lid), qty); await audit(req, 'LAB_ORDINE_RIGA', 'lab_order', Number(req.params.id), { riga: Number(req.params.lid), qty }); res.json(await ordine(Number(req.params.id)));
}));
r.post('/:id(\\d+)/approva', ah(async (req, res) => { const out = await approva(Number(req.params.id), req.user); await audit(req, 'LAB_ORDINE_APPROVATO', 'lab_order', out.id, out); res.json({ ...out, ordine: await ordine(out.id) }); }));
r.post('/:id(\\d+)/invia', ah(async (req, res) => { if (!(isOps(req.user) || await chiApprova(req.user))) throw forbidden(); const out = await invia(Number(req.params.id), req.user); await audit(req, 'LAB_ORDINE_INVIATO', 'lab_order', Number(req.params.id), out); res.json(out); }));
r.post('/:id(\\d+)/annulla', ah(async (req, res) => { if (!(isOps(req.user) || await chiApprova(req.user))) throw forbidden('L\'ordine lo annulla il COO o l\'Area Operations'); const out = await annulla(Number(req.params.id), req.user); await audit(req, 'LAB_ORDINE_ANNULLATO', 'lab_order', Number(req.params.id), {}); res.json(out); }));
r.get('/:id(\\d+)/ordine.:est(xlsx|pdf)', ah(async (req, res) => {
  const o = await ordine(Number(req.params.id)); const x = req.params.est === 'xlsx';
  res.type(x ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf').set('Content-Disposition', `${x ? 'attachment' : 'inline'}; filename="${nomeFile(o, req.params.est)}"`).send(x ? await xlsxOrdine(o) : await pdfOrdine(o));
}));
export default r;

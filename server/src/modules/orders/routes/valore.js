// Valore di magazzino (v0.99.40): i tre magazzini con il loro valore, l'aggiornamento a richiesta del Magazzino Esterno, i prezzi e le
// chiusure che vanno a bilancio. Montate sotto /api/orders/valore. Lettura e aggiornamento dell'Esterno: Area Operations.
// Prezzi e chiusure: solo il super amministratore.
import { one as one_ } from '../db.js';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { ah, bad, audit, parse, todayRome } from '../lib/util.js';
import { requireRole, OPS_ROLES } from '../lib/access.js';
import { sincronizzaCatalogo, statoCatalogo } from '../lib/silvaCatalog.js';
import { quadro, registraChiusura, chiusura, impostaPrezzo, storicoPrezzi, listinoXlsx, importaListino, prospettoVivo, prospettoChiusura } from '../lib/valoreMagazzino.js';

const r = Router();
r.use(requireRole(...OPS_ROLES));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const xlsx = (res, nome, buf) => { res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${nome}"`); res.send(Buffer.from(buf)); };
const vero = (v) => v === true || v === '1' || v === 'true';

// v0.99.78 · IVA indetraibile (prestazioni esenti ex art. 10: l'IVA sugli acquisti è costo). Calcolata sulle stesse giacenze e sugli
// stessi prezzi del quadro, con l'aliquota dell'articolo; è un dato in più, le chiusure non cambiano.
const ivaIndetraibile = async () => Number((await one_(`SELECT coalesce(round(sum(g.qty * a.unit_price * a.vat_rate / 100), 2), 0) AS iva FROM giacenze_v g JOIN articles a ON a.id=g.article_id WHERE g.kind IN ('ESTERNO','TD','LAB') AND g.qty > 0 AND a.unit_price IS NOT NULL`)).iva);
r.get('/', ah(async (_req, res) => { res.json({ ...(await quadro()), iva_indetraibile: await ivaIndetraibile(), silva: await statoCatalogo() }); }));
r.get('/prospetto.xlsx', ah(async (_req, res) => xlsx(res, `${todayRome()}_valore-magazzino_provvisorio.xlsx`, await prospettoVivo())));

// Magazzino Esterno al bisogno: fotografia completa letta adesso dall'API Silva (non le sole modifiche)
r.post('/aggiorna-esterno', ah(async (req, res) => {
  const st = await statoCatalogo();
  if (!st.enabled || !st.api_key) throw bad('Il collegamento con Silva non è attivo (Amministrazione › Connettori › SILVA): il Magazzino Esterno non si può leggere da qui.');
  const out = await sincronizzaCatalogo({ force: true });
  const errori = out.esiti.filter((x) => x.error);
  await audit(req, 'VALORE_AGGIORNA_ESTERNO', 'warehouse', null, out);
  if (errori.length === out.esiti.length) throw bad(`Lettura da Silva non riuscita: ${errori.map((x) => `${x.anno}: ${x.error}`).join(' · ')}. Il Magazzino Esterno resta all'ultima lettura riuscita.`);
  res.json({ ok: true, esiti: out.esiti, quadro: await quadro() });
}));

// Prezzi
r.get('/prezzi/listino.xlsx', ah(async (_req, res) => xlsx(res, `${todayRome()}_listino-magazzini.xlsx`, await listinoXlsx())));
r.get('/prezzi/:id/storico', ah(async (req, res) => { res.json(await storicoPrezzi(Number(req.params.id))); }));
r.put('/prezzi/:id', requireRole('SUPERADMIN'), ah(async (req, res) => {
  const d = parse(z.object({ unit_price: z.coerce.number().min(0).max(1000000).nullable(), price_verified: z.boolean().optional().default(false), price_source: z.string().max(200).optional().nullable() }), req.body);
  const out = await impostaPrezzo(Number(req.params.id), d, req.user.id);
  if (out.cambiato) await audit(req, 'VALORE_PREZZO', 'article', out.id, { ...d, da: out.da, magazzino: out.magazzino });
  res.json(out);
}));
r.post('/prezzi/import', requireRole('SUPERADMIN'), upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw bad('Allega il listino compilato (.xlsx)');
  const out = await importaListino(req.file.buffer, { dry: !vero(req.body?.conferma) }, req.user.id);
  if (!out.dry) await audit(req, 'VALORE_LISTINO_IMPORT', 'warehouse', null, { file: req.file.originalname, ...out.riepilogo, scarti: out.scarti });
  res.json(out);
}));

// Chiusure
r.post('/chiusure', requireRole('SUPERADMIN'), ah(async (req, res) => {
  const d = parse(z.object({ label: z.string().trim().min(3).max(120), note: z.string().max(500).optional().nullable(), conferma_riserve: z.boolean().optional().default(false) }), req.body);
  const out = await registraChiusura(d, req.user);
  await audit(req, 'VALORE_CHIUSURA', 'inventory_closing', out.id, { closing_date: out.closing_date, version: out.version, hash: out.hash, valore: out.totali.totale.valore, righe: out.righe, riserve: out.riserve.map((x) => x.codice + ':' + x.magazzino) });
  res.status(201).json(out);
}));
r.get('/chiusure/:id', ah(async (req, res) => { res.json(await chiusura(Number(req.params.id))); }));
r.get('/chiusure/:id/prospetto.xlsx', ah(async (req, res) => {
  const { buffer, chiusura: c } = await prospettoChiusura(Number(req.params.id));
  xlsx(res, `${c.closing_date}_valore-magazzino_chiusura${c.version > 1 ? `-v${c.version}` : ''}.xlsx`, buffer);
}));

export default r;

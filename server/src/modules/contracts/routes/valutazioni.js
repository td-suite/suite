// CV Box: valutazione delle candidature da parte dei responsabili di funzione e impostazione di funzioni e responsabili
// (richiesta del CEO del 29/11/2026). Montato sotto /scouting PRIMA delle route del CV Box.
// /valutazioni...   : il responsabile (qualunque profilo abbia, anche il solo profilo CV) sulle candidature delle proprie funzioni;
// /cv-funzioni...   : funzioni, aree, parole e punto zero per HR e amministratore del modulo; responsabili e destinatari dell'esito
//                     SOLO per il titolare della Suite, perché nominare un responsabile apre l'accesso a un modulo riservato.
import { Router } from 'express';
import { z } from 'zod';
import { one, many, q } from '../db.js';
import { ah, bad, notFound, forbidden, audit, parse } from '../lib/util.js';
import { requireRole, readLog } from '../lib/access.js';
import { servFile } from '../../../lib/servFile.js';
import { funzioni, funzioniDi, candidatureDi, nelPerimetro, salvaValutazione, destinatariEsito, impostaValutatori, puntoZero, ESITI } from '../lib/candidature.js';

const r = Router();
const suiteId = (req) => req.user?.suite_user_id || req.suiteUser?.id;
const titolare = (req) => req.user?.suite_level === 'OWNER';

// ---------------- il responsabile
r.get('/valutazioni', ah(async (req, res) => {
  const out = await candidatureDi(suiteId(req), { tutte: req.query.tutte === '1' });
  res.json({ ...out, esiti: ESITI, valutatore: out.funzioni.length > 0 });
}));

r.get('/valutazioni/:id/cv', ah(async (req, res) => {
  const id = Number(req.params.id);
  if (!(await nelPerimetro(id, suiteId(req)))) throw forbidden('Candidatura fuori dalle tue funzioni');
  const c = await one('SELECT filename, mime, data FROM cv_box WHERE id=$1', [id]);
  if (!c?.data) throw notFound();
  await readLog(req, 'cv', id);
  await servFile(res, c, { inline: req.query.inline === '1' });
}));

const valSchema = z.object({ esito: z.enum(Object.keys(ESITI)).nullable().optional(), rating: z.number().int().min(1).max(5).nullable().optional(), note: z.string().max(6000).nullable().optional(), completa: z.boolean().optional() });
r.put('/valutazioni/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  if (!(await nelPerimetro(id, suiteId(req)))) throw forbidden('Candidatura fuori dalle tue funzioni');
  const b = parse(valSchema, req.body);
  if (b.completa && !b.esito) throw bad('Per completare la valutazione scegli l\'esito');
  const out = await salvaValutazione(id, { id: suiteId(req), full_name: req.suiteUser?.full_name || req.user.full_name }, { esito: b.esito ?? null, rating: b.rating ?? null, note: b.note?.trim() || null, completa: Boolean(b.completa) });
  if (out.notificata) await audit(req, 'CV_VALUTAZIONE', 'cv', id, { esito: b.esito, rating: b.rating ?? null });
  res.json({ ok: true, ...out });
}));

// ---------------- funzioni e responsabili
const gestione = requireRole('ADMIN', 'HR');
r.get('/cv-funzioni', gestione, ah(async (req, res) => {
  const utenti = titolare(req) ? await many(`SELECT id, full_name, email FROM public.users WHERE status='ACTIVE' AND NOT coalesce(is_external, FALSE) ORDER BY full_name`) : [];
  res.json({ funzioni: await funzioni(), destinatari_esito: await destinatariEsito(), aree: await many('SELECT id, name FROM areas WHERE active ORDER BY sort_order, name'), utenti, puo_nominare: titolare(req) });
}));

const funSchema = z.object({ name: z.string().trim().min(2).max(120).optional(), active: z.boolean().optional(), per_professione: z.boolean().optional(), parole: z.string().max(2000).optional(),
  aree: z.array(z.number().int()).max(200).optional(), valutatori: z.array(z.number().int()).max(50).optional() });
r.put('/cv-funzioni/:id', gestione, ah(async (req, res) => {
  const id = Number(req.params.id);
  const f = await one('SELECT id FROM cv_funzioni WHERE id=$1', [id]);
  if (!f) throw notFound();
  const b = parse(funSchema, req.body);
  if (b.valutatori && !titolare(req)) throw forbidden('I responsabili di funzione li nomina solo il titolare della Suite: la nomina apre l\'accesso a un modulo riservato');
  const cols = ['name', 'active', 'per_professione', 'parole'].filter((k) => b[k] !== undefined);
  if (cols.length) await q(`UPDATE cv_funzioni SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(', ')} WHERE id=$1`, [id, ...cols.map((c) => b[c])]);
  if (b.aree) {
    await q('DELETE FROM cv_funzione_aree WHERE funzione_id=$1', [id]);
    for (const a of b.aree) await q('INSERT INTO cv_funzione_aree (area_id, funzione_id) VALUES ($1,$2) ON CONFLICT (area_id) DO UPDATE SET funzione_id=EXCLUDED.funzione_id', [a, id]);
  }
  let accessi = null;
  if (b.valutatori) accessi = await impostaValutatori(id, b.valutatori, req.suiteUser);
  await audit(req, 'CV_FUNZIONE_MODIFICA', 'cv_funzione', id, { ...b, accessi });
  res.json({ ok: true, accessi });
}));

r.put('/cv-funzioni-destinatari', gestione, ah(async (req, res) => {
  if (!titolare(req)) throw forbidden('I destinatari dell\'esito li sceglie solo il titolare della Suite');
  const b = parse(z.object({ ids: z.array(z.number().int()).max(20) }), req.body);
  const ok = b.ids.length ? (await many(`SELECT id FROM public.users WHERE id = ANY($1::int[]) AND status='ACTIVE'`, [b.ids])).map((u) => u.id) : [];
  await q(`INSERT INTO app_settings (key, value) VALUES ('cv_esito_destinatari', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [ok.join(',')]);
  await audit(req, 'CV_DESTINATARI_ESITO', 'settings', null, { ids: ok });
  res.json({ ok: true });
}));

// Punto zero: anteprima (GET) e invio (POST) delle candidature aperte ai responsabili
r.get('/cv-punto-zero', gestione, ah(async (_req, res) => res.json(await puntoZero({ invia: false }))));
r.post('/cv-punto-zero', gestione, ah(async (req, res) => {
  const out = await puntoZero({ invia: true });
  await audit(req, 'CV_PUNTO_ZERO', 'cv', null, { responsabili: out.esito?.responsabili, da_smistare: out.esito?.da_smistare });
  res.json(out);
}));

export default r;
export { funzioniDi };

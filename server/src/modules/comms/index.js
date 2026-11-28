// Modulo Comunicazione (chiave `comms`, area Direzione), v0.99.15. Richiesta del CEO del 28/11/2026: un solo luogo in cui nascono le
// liste di distribuzione (contatti esterni, personale della Suite anche per struttura in cui lavora, clienti) e da cui partono le
// comunicazioni di massa per email, SMS e WhatsApp, istituzionali e promozionali, con modelli e con tutti i controlli prima dell'invio.
// Le liste segnate "per Circolari" sono disponibili nel widget Circolari. Documentazione: docs/COMUNICAZIONE.md.
// Profili: ADMIN (tutto, approva, impostazioni), EDITOR (contatti, liste, modelli, campagne), VIEWER (sola lettura). Nativo, senza travaso.
import { Router } from 'express';
import { requireAuth } from '../../lib/access.js';
import { requireModuleReady, blockWritesInMirror, getModuleState } from '../../lib/modules.js';
import { registerJob } from '../../lib/jobs.js';
import { startFresh } from '../../lib/travaso.js';
import { ah, HttpError } from '../../lib/util.js';
import { KEY, config } from './config.js';
import { one } from './db.js';
import apiRoutes from './routes/api.js';
import publicRoutes from './routes/public.js';
import { eseguiCoda } from './lib/campagne.js';
import { caricaSeme } from './lib/modelli.js';
import { aggiornaEsitiSms, segretoWebhook } from './lib/statistiche.js';

export const OPZIONI_UTENTE = { roleColumn: 'role', extraColumns: { defaultAdminRole: 'ADMIN' } };

// Disiscrizione: raggiungibile senza sessione, montata dalla Suite prima di sessione e CSRF
export function mountPublic(app) { app.use(`/api/${KEY}/pub`, publicRoutes); }

export default function mount(app) {
  const r = Router();
  r.use(requireAuth, requireModuleReady(KEY, OPZIONI_UTENTE));
  r.use((req, _res, next) => { req.suiteUser = req.user; req.user = req.moduleUser; next(); });
  const utente = (u) => ({ id: u.id, email: u.email, full_name: u.full_name, role: u.role, suite_level: u.suite_level });
  r.get('/state', ah(async (req, res) => { const st = await getModuleState(KEY); res.json({ mode: st.mode, user: utente(req.user) }); }));
  r.get('/auth/me', ah(async (req, res) => res.json({ user: utente(req.user), authMethod: 'SUITE' })));
  r.get('/badges', ah(async (req, res) => {
    const x = await one(`SELECT count(*) FILTER (WHERE stato='IN_APPROVAZIONE')::int AS da_approvare, count(*) FILTER (WHERE stato='IN_INVIO')::int AS in_invio FROM campagne`);
    res.json({ da_approvare: req.user.role === 'ADMIN' ? x.da_approvare : 0, in_invio: x.in_invio });
  }));
  r.use(blockWritesInMirror);
  r.use(apiRoutes);
  r.use((_req, _res, next) => next(new HttpError(404, 'Endpoint inesistente')));
  app.use(`/api/${KEY}`, r);

  // Coda di invio: ogni minuto, un lotto per campagna (solo modulo LIVE)
  registerJob(`${KEY}:coda`, 1, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: true, reason: 'modulo non LIVE' };
    return eseguiCoda();
  });
  // Esiti di consegna degli SMS: ogni 10 minuti, finché ogni messaggio non ha uno stato definitivo (solo modulo LIVE)
  registerJob(`${KEY}:esiti`, 10, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: true, reason: 'modulo non LIVE' };
    return aggiornaEsitiSms();
  });
}

// Primo avvio e ogni rilascio: attivazione (nativo, schema vuoto) e seme di modelli e mittente email
export async function afterStart() {
  const st = await getModuleState(KEY);
  if (st.mode !== 'LIVE') { await startFresh(KEY, null); console.log('[comms] modulo Comunicazione attivato (nativo)'); }
  const n = await caricaSeme(config.mittenteEmail);
  if (n) console.log(`[comms] modelli di partenza caricati: ${n}`);
  await segretoWebhook();
}

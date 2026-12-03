// Modulo Organismo di Vigilanza (area Direzione), v0.99.49 (CEO, 03/12/2026): gestione dell'ODV ex D.Lgs. 231/2001. Membri con profilo
// e CV, Modello 231, Codice etico e Regolamento, calendario delle riunioni con presenze e audizioni, convocazioni da odv@, verbali
// precompilati con firma e approvazione, archivio, flussi informativi con il report mensile automatico, piano di vigilanza e rilievi.
// Nativo, si avvia vuoto (FRESH_MODULES) da Amministrazione > Attivazione moduli. Documentazione: docs/ODV.md.
// Profili: MEMBRO (componenti dell'ODV) e DIREZIONE (Owner e Admin della Suite entrano con questo). Regole di riservatezza in lib/core.js.
import { Router } from 'express';
import { requireAuth } from '../../lib/access.js';
import { requireModuleReady, blockWritesInMirror, getModuleState } from '../../lib/modules.js';
import { registerJob } from '../../lib/jobs.js';
import { ah } from '../../lib/util.js';
import { one } from './db.js';
import { config } from './config.js';
import { contesto, oggi } from './lib/core.js';
import routes, { reportMensileAutomatico } from './routes.js';

const KEY = 'odv';

export default function mount(app) {
  const r = Router();
  r.use(requireAuth, requireModuleReady(KEY, { roleColumn: 'role', extraColumns: { defaultAdminRole: 'DIREZIONE' } }));
  r.use((req, _res, next) => { req.suiteUser = req.user; next(); });
  r.get('/state', ah(async (req, res) => {
    const st = await getModuleState(KEY); const c = await contesto(req);
    res.json({ mode: st.mode, user: { id: req.user.id, email: c.email, full_name: c.nome, role: c.profilo, isMembro: c.isMembro, membroId: c.membro?.id || null, direzione: c.direzione, titolare: c.titolare, adminSuite: c.adminSuite,
      leggeVerbali: c.leggeVerbaliApprovati, redige: c.redige, casella: config.mailbox, segnalazioniUrl: config.segnalazioniUrl } });
  }));
  r.get('/badges', ah(async (req, res) => {
    const c = await contesto(req);
    const k = await one(`SELECT (SELECT count(*)::int FROM verbali WHERE stato='BOZZA') AS bozze, (SELECT count(*)::int FROM rilievi WHERE stato <> 'CHIUSO') AS rilievi,
      (SELECT count(*)::int FROM riunioni WHERE stato IN ('PIANIFICATA','CONVOCATA') AND data BETWEEN $1::date AND $1::date + 14) AS prossime`, [oggi()]);
    const mie = c.membro ? (await one(`SELECT count(*)::int AS n FROM verbale_firme f JOIN verbali v ON v.id=f.verbale_id WHERE f.membro_id=$1 AND f.ruolo='APPROVATORE' AND f.firmato_at IS NULL AND v.stato='IN_APPROVAZIONE'`, [c.membro.id])).n : 0;
    res.json({ da_approvare: mie, verbali: c.isMembro ? mie + k.bozze : 0, rilievi: k.rilievi, prossime: k.prossime, membro: c.isMembro ? 1 : 0, verbali_visibili: c.leggeVerbaliApprovati ? 1 : 0 });
  }));
  r.use(blockWritesInMirror);
  r.use(routes);
  app.use(`/api/${KEY}`, r);

  // Report mensile automatico verso l'ODV: controllo ogni ora, una generazione per mese
  registerJob(`${KEY}:report-mensile`, 60, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: true, reason: `modulo ${st.mode}` };
    return reportMensileAutomatico();
  });
}

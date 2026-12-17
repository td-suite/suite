// Modulo Business Hub (ex "Contratti B2C/B2B", rinominato dal CEO il 06/11/2026: "è il centro del Business di Toscana Diagnostica"):
// CRM a fasi per Legal entity e linea (service, punti prelievo, medicina del lavoro) con diario dei contatti, referenti, criticità,
// feed da NC, Ordini, Ticket, Circolari e Portale, caselle di linea (service@, network@, mdl@) in lettura e invio, import del DB
// Opportunità del CEO e vista navigabile (docs/BUSINESS_HUB.md). I contratti in quattro sezioni (punti prelievo, sedi in locazione,
// service, medicina del lavoro), i fascicoli di autorizzazione, i protocolli, le credenziali dei portali e la generazione DOCX/PDF
// restano e sono un "di cui" del percorso commerciale dell'account.
// Anagrafica unica (docs/ANAGRAFICA.md): le controparti sono le Legal entity public.organizations (impostazioni Business in
// business.org_ext), le sedi TD sono public.sites (kind <> 'SERVICE'). Contratti e fascicoli si collegano alla controparte e/o
// alla sede TD (almeno una delle due). Nessuna anagrafica propria; le controparti arrivano dai pacchetti di caricamento come Legal entity.
// Travasato dall'app business.toscanadiagnostica.it: il codice delle route è quello dell'app, cambiano accesso e montaggio.
import { Router } from 'express';
import { requireAuth } from '../../lib/access.js';
import { requireModuleReady, blockWritesInMirror, getModuleState } from '../../lib/modules.js';
import { HttpError } from '../../lib/util.js';
import { config } from './config.js';
import { publicUser } from './lib/access.js';
import adminRoutes from './routes/admin.js';
import contractRoutes, { filesRouter } from './routes/contracts.js';
import dossierRoutes, { dossierFilesRouter } from './routes/dossier.js';
import statsRoutes from './routes/stats.js';
import importRoutes from './routes/imports.js';
import hubRoutes from './routes/hub.js';
import opportunitaRoutes from './routes/opportunita.js';
import caselleRoutes from './routes/caselle.js';
import pacchettoRoutes from './routes/pacchetto.js';
import listinoRoutes from './routes/listino.js';
import processoRoutes from './routes/processo.js';
import { mountB2b } from './routes/b2b.js';
import { eseguiRichiamo } from './lib/richiamo.js';
import scoutingRoutes from './routes/scouting.js';
import crmRoutes from './routes/crm.js';
import { registerJob } from '../../lib/jobs.js';
import { pollCaselle } from './lib/caselle.js';
import { inviaAvvisi } from './lib/avvisi.js';
import { riprendiAvvii } from './lib/puntoPrelievi.js';

const KEY = 'business';

// Form online pubblica del processo Service (/api/business/b2b/<token>): prima della sessione, senza login (routes/b2b.js)
export function mountPublic(app) { mountB2b(app); }

export default function mount(app) {
  const r = Router();
  r.use(requireAuth, requireModuleReady(KEY, { roleColumn: 'role', extraColumns: { defaultAdminRole: 'ADMIN' } }));
  // Gli accessi esterni (clienti, partner) non vedono il Business Hub, nemmeno con un grant assegnato per errore
  r.use((req, _res, next) => (req.user?.is_external ? next(new HttpError(403, 'Il Business Hub è riservato al personale di Toscana Diagnostica')) : next()));
  // l'app ragiona con il "suo" utente: la riga della tabella users dello schema business, con role = profilo del grant Suite
  r.use((req, _res, next) => { req.suiteUser = req.user; req.user = req.moduleUser; next(); });

  // Contatori di menu: contratti in scadenza entro 60 giorni o scaduti ancora attivi, fascicoli in corso
  r.get('/badges', async (_req, res, next) => {
    try {
      const { one } = await import('./db.js');
      const c = await one(`SELECT count(*)::int AS n FROM contracts WHERE status IN ('FIRMATO','AUTORIZZATO','ATTIVO') AND end_date IS NOT NULL AND end_date <= CURRENT_DATE + 60`);
      const f = await one(`SELECT count(*)::int AS n FROM dossiers WHERE status IN ('IN_CORSO','PRESENTATO')`);
      // una casella per linea: il contatore sta sulla voce della propria linea (prima contava tutte le linee sulla sola voce Service: segnalazione del CEO, 20/11/2026)
      const e = await one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE linea='SRV')::int AS srv, count(*) FILTER (WHERE linea='PP')::int AS pp, count(*) FILTER (WHERE linea='MDL')::int AS mdl FROM email_in WHERE stato='DA_ASSEGNARE'`);
      const k = await one(`SELECT count(DISTINCT x.account_id)::int AS n FROM activities x JOIN accounts a ON a.id=x.account_id WHERE x.esito='DA_CONFERMARE' AND NOT a.cliente_attivo`);
      const v = await one(`SELECT count(DISTINCT account_id)::int AS n FROM documenti WHERE da_verificare AND account_id IS NOT NULL`);
      // v0.99.85: la voce "Oggi" conta le prossime azioni scadute o di oggi e la posta da assegnare
      const og = await one(`SELECT count(*)::int AS n FROM accounts WHERE data_prossima_azione IS NOT NULL AND data_prossima_azione <= CURRENT_DATE`);
      res.json({ oggi: og.n + e.n, contratti_in_scadenza: c.n, fascicoli_aperti: f.n, email_da_assegnare: e.n, email_srv: e.srv, email_pp: e.pp, email_mdl: e.mdl, da_confermare: k.n, da_verificare: v.n });
    } catch (e) { next(e); }
  });
  r.get('/state', async (req, res, next) => {
    try {
      const st = await getModuleState(KEY);
      res.json({ mode: st.mode, last_copy_at: st.last_copy_at, user: publicUser(req.user) });
    } catch (e) { next(e); }
  });
  // stessa forma che il front-end dell'app si aspetta da /auth/me
  r.get('/auth/me', (req, res) => res.json({ user: publicUser(req.user), authMethod: 'SUITE', onboarding: null }));
  r.get('/auth/config', (_req, res) => res.json({ appName: config.appName, entraEnabled: false }));

  // A3 (08/11/2026, decisione 3 del CEO): "Sedi TD in locazione" in sola lettura per TUTTI gli utenti del modulo, dai dati di Sedi e
  // Finance Management (canone, scadenze, disdetta, locatore, PDF del contratto, fascicolo). Si modifica solo in Amministrazione > Sedi.
  r.get('/sedi-locazione', async (req, res, next) => {
    try {
      const { sediInLocazione } = await import('../../lib/sedeBusiness.js');
      const lvl = req.suiteUser?.level;
      res.json({ sedi: await sediInLocazione(), amministratore: lvl === 'OWNER' || lvl === 'ADMIN' });
    } catch (e) { next(e); }
  });
  r.get('/sedi-locazione/:id/contratto', async (req, res, next) => {
    try {
      const { one } = await import('../../db.js');
      const { sendFile } = await import('../../lib/moduleStorage.js');
      const d = await one(`SELECT d.* FROM public.site_documents d JOIN public.sites s ON s.id=d.site_id WHERE d.site_id=$1 AND d.kind='CONTRATTO_LOCAZIONE' AND s.kind <> 'SERVICE' ORDER BY d.created_at DESC LIMIT 1`, [Number(req.params.id)]);
      if (!d) throw new HttpError(404, 'Nessun contratto in PDF per questa sede');
      await sendFile(res, d, { inline: req.query.download !== '1' });
    } catch (e) { next(e); }
  });

  r.use(blockWritesInMirror);
  r.use(adminRoutes);            // settings, organizations (org_ext), sites, audit (gli utenti li gestisce la Suite)
  r.use('/contracts', contractRoutes);
  r.use('/dossiers', dossierRoutes);
  r.use(filesRouter);            // GET /contract-files/:id
  r.use(dossierFilesRouter);     // GET /dossier-files/:id
  r.use('/stats', statsRoutes);
  r.use(importRoutes);           // POST /import/pack (pacchetti dello status quo), GET /import/runs
  r.use('/hub', crmRoutes);      // v0.99.85: Oggi, gestionale del cliente (tutti i dati Synclab), clienti del gestionale senza account
  r.use('/hub', hubRoutes);      // CRM: account, fasi, cliente attivo, diario, referenti, criticità, documenti, email, cruscotto
  r.use('/hub', opportunitaRoutes); // vista DB Opportunità con export, import del file del CEO
  r.use('/hub', pacchettoRoutes);   // Pacchetto di benvenuto: composizione, generazione del PDF unico, modelli dei testi
  r.use('/hub', listinoRoutes);     // Listino StudioLAB per cliente (versioni) e Offerta economica in PDF
  r.use('/hub', processoRoutes);    // processo Service: kit di proposta, form online, contrattualizzazione, clienti, richiamo dei prospect
  r.use('/scouting', scoutingRoutes); // Ricerca prospect: scoperta, profilo dal sito, key people, coorti, promozione in pipeline
  r.use(caselleRoutes);          // /hub/caselle (stato e prove), /inbox/simula (collaudo)
  r.use((_req, _res, next) => next(new HttpError(404, 'Endpoint inesistente')));

  // Errori propri del modulo (multer, duplicati): il resto lo gestisce l'error handler della Suite
  r.use((err, req, _res, next) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `File troppo grande (max ${config.maxUploadMb} MB)`));
    if (err?.code === '23505') return next(new HttpError(409, 'Elemento duplicato'));
    next(err);
  });

  app.use(`/api/${KEY}`, r);

  // Caselle di linea (ogni 10 minuti) e avvisi agli owner degli account (scheduler della Suite, disattivabile con DISABLE_SCHEDULER)
  const live = async () => (await getModuleState(KEY)).mode === 'LIVE';
  registerJob(`${KEY}:inbox`, config.inboxMinutes, async () => (await live() ? pollCaselle() : { skipped: true, reason: 'modulo non LIVE' }));
  registerJob(`${KEY}:avvisi`, config.avvisiMinutes, async () => (await live() ? inviaAvvisi() : { skipped: true, reason: 'modulo non LIVE' }));
  // Richiamo dei prospect: controllo ogni ora, invio una volta al giorno dopo le 9 e solo con l'interruttore acceso (lib/richiamo.js)
  // Ricerca prospect: raccolta da OpenStreetMap nelle ore di minor carico (tra l'una e le sei), poche richieste per giro
  registerJob(`${KEY}:scout-osm`, 30, async () => {
    if (!(await live())) return { skipped: true, reason: 'modulo non LIVE' };
    const ora = Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false }));
    if (ora < 1 || ora >= 6) return { skipped: true, reason: 'fuori dalla finestra notturna' };
    const { raccoltaOsm } = await import('./lib/scouting/store.js');
    return raccoltaOsm({ massimo: 12 });
  });
  registerJob(`${KEY}:richiamo-prospect`, 60, async () => (await live() ? eseguiRichiamo() : { skipped: true, reason: 'modulo non LIVE' }));
  // Punti Prelievo: ripresa dei passi dell'avvio in attesa della sede o della data (mai i non riusciti, che aspettano "Riprova")
  registerJob(`${KEY}:avvio-pp`, 30, async () => (await live() ? riprendiAvvii() : { skipped: true, reason: 'modulo non LIVE' }));
  // Schede dei clienti dai contratti (CEO, 08/11/2026): ogni contratto SRV/MDL con controparte ha il suo account nella sezione della
  // linea; il controllo gira ogni 6 ore e crea le schede mancanti (idempotente; anche in Diagnostica D12b)
  registerJob(`${KEY}:schede-dai-contratti`, 360, async () => {
    if (!(await live())) return { skipped: true, reason: 'modulo non LIVE' };
    const { contrattiSenzaAccount } = await import('./lib/contrattualizza.js');
    const out = await contrattiSenzaAccount({ esegui: true });
    return { create: out.filter((x) => /creata/.test(x.esito)).length, errori: out.filter((x) => x.esito === 'errore').length };
  });
  // Legal entity cliente sempre nel Business Hub (CEO, 09/11/2026): ogni Legal entity CLIENTE attiva senza account riceve la sua scheda
  // (prospect censito, linea dal codice), all'avvio e ogni ora; alla creazione e al cambio di tipo la crea già il core con l'hook
  registerJob(`${KEY}:schede-da-anagrafica`, 60, async () => {
    if (!(await live())) return { skipped: true, reason: 'modulo non LIVE' };
    const { schedeDaAnagrafica } = await import('./lib/schedeAnagrafica.js');
    const out = await schedeDaAnagrafica({ esegui: true });
    return { create: out.filter((x) => /creata/.test(x.esito)).length, errori: out.filter((x) => x.esito === 'errore').length };
  }, { runAtStart: true });
}

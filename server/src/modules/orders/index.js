// Modulo Orders (Ordini e Magazzino, Orders Management v2): montaggio dentro la Suite TD.
// Le route sono quelle dell'app di origine, montate sotto /api/orders; autenticazione, utenti, profili e sedi sono della Suite.
// Canali macchina (Silva Group, StudioLab HL7): sotto /api/orders/integrations, con chiave API e senza sessione.
import express, { Router } from 'express';
import { requireAuth } from '../../lib/access.js';
import { requireModuleReady, blockWritesInMirror, getModuleState } from '../../lib/modules.js';
import { registerJob } from '../../lib/jobs.js';
import synclabRoutes from './routes/synclab.js';
import { aggiornaProduzioneSynclab, synclabDisponibile } from './lib/synclab.js';
import { one } from './db.js';
import { ah } from './lib/util.js';
import { requireRole, isOps, OPS_ROLES, strutturaDiUtente } from './lib/access.js';
import { runDailyAlerts } from './lib/alerts.js';
import { sincronizzaCatalogo, statoCatalogo } from './lib/silvaCatalog.js';
import { pushPendingOrders, aggiornaStatiSilva, aggiornaDestinazioniEAbbina } from './lib/silva.js';
import silvaRoutes from './routes/silva.js';
import { getConnector } from '../../lib/connectors.js';
import adminRoutes from './routes/admin.js';
import orderRoutes from './routes/orders.js';
import stockRoutes from './routes/stock.js';
import productionRoutes from './routes/production.js';
import statsRoutes from './routes/stats.js';
import warehouseRoutes from './routes/warehouse.js';
import tdRoutes from './routes/td.js';
import amazonRoutes from './routes/amazon.js';
import unicoRoutes from './routes/unico.js';
import cicloRoutes from './routes/ciclo.js';
import documentiRoutes from './routes/documenti.js';
import { mountOfferta } from './routes/offerta.js';
import { sincronizzaBolle } from './lib/bolle.js';
import { lavoroAmazon, aggiornaOfferteAmazon } from './lib/amazonBusiness.js';
import labRoutes from './routes/lab.js';
import labOrdineRoutes from './routes/labOrdine.js';
import valoreRoutes from './routes/valore.js';
import integrationRoutes from './routes/integrations.js';
import dotazioneRoutes, { badgeDotazione } from './routes/dotazione.js';
// Importazione del catalogo articoli dall'app originale (Amministrazione > Attivazione moduli > Importa i contenuti)
export { legacyMatch, legacyImport } from './lib/legacyImport.js';

const KEY = 'orders';
// Opzioni dell'utente del modulo (moduleUser): usate anche dal Portale Service per "Il mio spazio"
export const OPZIONI_UTENTE = { roleColumn: 'role', extraColumns: { defaultAdminRole: 'SUPERADMIN' } };

// Utente come lo vede il front-end dell'app: riga users del modulo + profilo Suite + sede di appartenenza (anagrafica unica)
const publicUser = (u) => ({
  id: u.id, email: u.email, full_name: u.full_name, first_name: u.first_name || null, last_name: u.last_name || null, role: u.role, struttura_id: u.struttura_id ?? null,
  struttura_name: u.struttura_name || null, struttura_code: u.struttura_code || null, struttura_kind: u.struttura_kind || null, struttura_origin: u.struttura_origin || null, struttura_site_kind: u.struttura_site_kind || null, stock_deadline_day: u.stock_deadline_day ?? null,
  is_referente: Boolean(u.is_referente), active: true, auth_provider: 'SUITE', totp_enabled: false, must_change_password: false,
  suite_user_id: u.suite_user_id, suite_level: u.suite_level, person_id: u.person_id ?? null, site_ids: u.site_ids || [],
});

// Perimetro: per i profili di struttura (CLIENTE, SEDE, LAB) la struttura è quella dell'ambito del grant Suite: la sede
// (req.user.site_ids[0], id di public.sites; se è un punto SERVICE la struttura è la sua Legal entity, chiave -organization_id)
// oppure, senza sedi nell'ambito, la Legal entity dell'utente o del suo ambito ORG (chiave -org_id, vista strutture_v).
// Il laboratorio TD è unico: senza ambito si prende la struttura configurata come LAB. Senza alcuna assegnazione l'utente
// non ha struttura e le route di struttura rispondono "Sede obbligatoria".
async function resolveStruttura(req, _res, next) {
  try {
    const u = req.moduleUser;
    u.struttura_id = await strutturaDiUtente(u, req.user);
    if (u.struttura_id != null) {
      const s = await one('SELECT name, code, kind, origin, site_kind, stock_deadline_day FROM strutture_v WHERE id=$1', [u.struttura_id]);
      // site_kind (tipo di sede dell'anagrafica) sceglie la colonna di visibilità degli articoli (quattro tipologie, lib/dotazione.js)
      if (s) { u.struttura_name = s.name; u.struttura_code = s.code; u.struttura_kind = s.kind; u.struttura_origin = s.origin; u.struttura_site_kind = s.site_kind; u.stock_deadline_day = s.stock_deadline_day; }
      else u.struttura_id = null;
    }
    req.suiteUser = req.user;
    req.user = u;
    next();
  } catch (e) { next(e); }
}

// ---- Canali macchina: chiave API nell'header X-API-KEY, nessuna sessione, nessun controllo CSRF.
// La Suite li monta prima della sessione (mountPublic), come /api/ingest.
export function mountPublic(app) {
  const machine = Router();
  machine.use(express.json({ limit: '5mb' }));
  // In MIRROR i dati arrivano dall'app originale: anche gli avanzamenti e i feed dei fornitori si rifiutano (423), come le altre scritture
  machine.use(ah(async (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return next(Object.assign(new Error('Modulo in sola lettura: fino al passaggio definitivo i fornitori chiamano le API dell\'app originale'), { status: 423, code: 'MODULE_MIRROR' }));
    next();
  }));
  machine.use(integrationRoutes);
  machine.use((_req, _res, next) => next(Object.assign(new Error('Endpoint inesistente'), { status: 404 })));

  app.use(`/api/${KEY}/integrations`, machine);
  mountOfferta(app);   // pagina di offerta dei fornitori per le indagini di mercato: pubblica, con collegamento personale (v0.99.78)
}

export default function mount(app) {
  // ---- Route dell'app, con l'utente della Suite
  const r = Router();
  r.use(requireAuth, requireModuleReady(KEY, OPZIONI_UTENTE));
  r.use(resolveStruttura);
  // Contatori per la sidebar della Suite (voci di menu con badge in meta.js)
  r.get('/badges', async (req, res, next) => {
    try {
      const { one } = await import('./db.js');
      // v0.99.13: un contatore per ogni fase con ordini fermi (verifica, trasmissione al magazzino, consegne): la Home somma queste voci
      const r = await one(`SELECT count(*) FILTER (WHERE status='INVIATO')::int AS verifica, count(*) FILTER (WHERE status IN ('APPROVATO','PRESO_IN_CARICO') AND channel='SILVA')::int AS trasmissione, count(*) FILTER (WHERE status IN ('APPROVATO','PRESO_IN_CARICO') AND channel='TD')::int AS magazzino_td, count(*) FILTER (WHERE status='SPEDITO' AND channel <> 'AMAZON')::int AS consegne, count(*) FILTER (WHERE status IN ('APPROVATO','PRESO_IN_CARICO','SPEDITO') AND channel='AMAZON')::int AS amazon FROM orders`);
      const d = await one(`SELECT count(*)::int AS n FROM issues WHERE status='APERTA'`).catch(() => ({ n: 0 }));
      // Dotazione di avvio: sedi e Legal entity che aprono entro 60 giorni (o già aperte) senza Giacenza 0 registrata (solo Area Operations)
      // v0.83.0 (richiesta del CEO): nessun contatore sul menu Dotazione di avvio; le strutture da attenzionare restano nella pagina
      const dotazione = 0;
      // v0.99.62: ordini mensili del laboratorio in attesa dell'approvazione del COO
      const ol = await one(`SELECT count(*)::int AS n FROM lab_orders WHERE status='DA_APPROVARE'`).catch(() => ({ n: 0 }));
      // v0.99.76: una voce di menu per gruppo, il contatore è la somma delle fasi del gruppo
      const amzInviare = (await one(`SELECT count(*)::int AS n FROM orders WHERE status='APPROVATO' AND channel='AMAZON'`)).n;
      const oa = await one(`SELECT count(*) FILTER (WHERE status='BOZZA')::int AS bozze, count(*) FILTER (WHERE status IN ('INVIATO','PARZIALE'))::int AS attesi FROM purchase_orders`).catch(() => ({ bozze: 0, attesi: 0 }));
      const doc = await one(`SELECT (SELECT count(*) FROM delivery_notes WHERE status='DA_VERIFICARE')::int AS bolle, (SELECT count(*) FROM supplier_invoices WHERE status IN ('DA_RISCONTRARE','DIFFORME','CONFORME'))::int AS fatture, (SELECT count(*) FROM market_surveys WHERE status='APERTA')::int AS indagini`).catch(() => ({ bolle: 0, fatture: 0, indagini: 0 }));
      const g = { bolle: doc.bolle, fatture: doc.fatture, indagini: doc.indagini, acquisti: oa.bozze, acquisti_attesi: oa.attesi, g_ordini: r.verifica + r.trasmissione + amzInviare + ol.n + oa.bozze, g_entrate: r.consegne + (r.amazon - amzInviare) + d.n + oa.attesi + doc.bolle + doc.fatture, g_giacenze: r.magazzino_td };
      res.json({ ...g, verifica: r.verifica, trasmissione: r.trasmissione, magazzino_td: r.magazzino_td, consegne: r.consegne, amazon: r.amazon, difformita: d.n, dotazione, ordine_lab: ol.n });
    } catch (e) { next(e); }
  });
  r.get('/state', ah(async (req, res) => {
    const st = await getModuleState(KEY);
    res.json({ mode: st.mode, last_copy_at: st.last_copy_at, user: publicUser(req.user) });
  }));
  r.get('/auth/me', (req, res) => res.json({ user: publicUser(req.user), authMethod: 'SUITE', onboarding: null }));
  r.get('/auth/config', (_req, res) => res.json({ entraEnabled: false, studiolabEnabled: false, appName: 'Toscana Diagnostica · Orders Management' }));
  r.use(blockWritesInMirror);
  r.use(synclabRoutes);   // fonte Synclab: produzione e contenitori → correlazioni (v0.67.1)
  r.use(adminRoutes);
  r.use('/silva', silvaRoutes);   // destinazioni, abbinamento strutture, stato dell'integrazione, automatismo (v0.68.2)
  r.use('/orders', orderRoutes);
  r.use('/stock', stockRoutes);
  r.use('/production', productionRoutes);
  r.use('/stats', statsRoutes);
  r.use('/warehouse', warehouseRoutes);
  r.use('/td', tdRoutes);   // Magazzino TD: articoli interni, giacenza a movimenti, ordini da evadere (v0.99.14)
  r.use('/documenti', documentiRoutes);   // bolle di consegna, fatture dei fornitori, indagini di mercato (v0.99.78)
  r.use('/ciclo', cicloRoutes);   // ciclo passivo: quadratura, riordino, livelli, listini, ordini d'acquisto, budget (v0.99.77)
  r.use('/unico', unicoRoutes);   // modello unico: da fare, giacenze di tutte le ubicazioni, registro dei movimenti, fornitori (v0.99.76)
  r.use('/amazon', amazonRoutes);   // Amazon Business: spese minute e cancelleria via Ordering API (v0.99.75)
  r.use('/lab-ordine', labOrdineRoutes);   // ordine mensile del laboratorio: conta, approvazione del COO, XLSX e PDF (v0.99.62)
  r.use('/lab', labRoutes);   // Magazzino Laboratorio: Cold Room e Warm Room (v0.99.38)
  r.use('/valore', valoreRoutes);   // Valore di magazzino: i tre magazzini, prezzi e chiusure per il bilancio (v0.99.40)
  r.use('/dotazione', dotazioneRoutes);
  r.post('/alerts/run', requireRole(...OPS_ROLES), ah(async (_req, res) => res.json(await runDailyAlerts({ force: true }))));
  app.use(`/api/${KEY}`, r);

  // ---- Lavori di sfondo: solleciti giornalieri (giacenze mensili, carichi mancanti, ordini da verificare), solo con modulo LIVE
  registerJob(`${KEY}:alerts`, 15, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    return (await runDailyAlerts()) || { skipped: 'not_due' };
  });
  // Catalogo e giacenze dall'API Silva (chiave X-API-KEY del connettore): completo la prima volta per anno, poi sole modifiche.
  // Il job gira ogni 10 minuti e sincronizza quando è passato l'intervallo impostato nel connettore (sync_minutes, default 60).
  // Trasmissione in API degli ordini approvati non ancora ricevuti da Silva (ritentativi)
  // Produzione dalla copia Synclab del gestionale (ogni ora, solo con la Data API abilitata e dati importati; righe MANUALE/IMPORT intatte)
  registerJob(`${KEY}:produzione-synclab`, 60, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    const d = await synclabDisponibile();
    if (!d.ok) return { skipped: d.motivo };
    return aggiornaProduzioneSynclab();
  }, { runAtStart: false });
  // Trasmissione a Silva (Guida tecnica API ordini v1): ritentativi degli ordini in coda e invio di quelli approvati, solo con
  // l'automatismo attivo (push_orders e primo invio concordato confermato nel connettore)
  registerJob(`${KEY}:silva-push`, 5, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    return pushPendingOrders();
  });
  // Bolle di consegna (v0.99.78): la casella bolle@ si legge ogni 5 minuti
  registerJob(`${KEY}:bolle`, 5, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    return sincronizzaBolle();
  }, { runAtStart: false });
  // Offerte di Amazon Business (v0.99.78): una volta al giorno rilegge il prezzo degli articoli Amazon e segna quelli in offerta
  registerJob(`${KEY}:amazon-offerte`, 24 * 60, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    return aggiornaOfferteAmazon();
  }, { runAtStart: false });
  // Registro unico (v0.99.77): le variazioni del Magazzino Esterno lette da Silva diventano movimenti del registro
  registerJob(`${KEY}:registro-esterno`, 15, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    return { variazioni: (await one('SELECT allinea_esterno() AS n')).n };
  }, { runAtStart: false });
  // Amazon Business (v0.99.75): invio degli ordini approvati in attesa (solo con l'invio automatico acceso e fuori dalla modalità di
  // prova) e rilettura di spedizioni e consegna prevista degli ordini in arrivo
  registerJob(`${KEY}:amazon`, 30, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    return lavoroAmazon();
  }, { runAtStart: false });
  // Stato presso Silva (GET /api/v1/ordini/{numero}/stato) degli ordini ricevuti e non ancora consegnati: IN_PREPARAZIONE → presa in
  // carico, EVASO → spedito (DDT emesso), ANNULLATO e 404 → segnalazione all'Area Operations
  registerJob(`${KEY}:silva-stato`, 30, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    return aggiornaStatiSilva();
  }, { runAtStart: false });
  // Destinazioni Silva (v0.68.3): ogni 6 ore rilegge GET /api/v1/destinazioni e abbina in automatico le unità (sedi TD, Legal entity
  // senza punti, punti service) con una sola destinazione coincidente per CAP + via e civico o CAP + nome, se il codice è libero.
  // Solo con modulo LIVE e connettore Silva attivo con la chiave.
  registerJob(`${KEY}:silva-destinazioni`, 360, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    return aggiornaDestinazioniEAbbina();
  }, { runAtStart: false });
  registerJob(`${KEY}:silva-catalogo`, 10, async () => {
    const st = await getModuleState(KEY);
    if (st.mode !== 'LIVE') return { skipped: 'not_live' };
    const c = await getConnector('SILVA');
    if (!c.enabled || !c.credentials?.api_key) return { skipped: 'silva_api_key_assente' };
    const every = (Number(c.settings?.sync_minutes) || 60) * 60_000;
    const last = c.settings?.last_sync_at ? new Date(c.settings.last_sync_at).getTime() : 0;
    if (c.settings?.last_sync_status === 'OK' && Date.now() - last < every) return { skipped: 'not_due' };
    return sincronizzaCatalogo();
  });
}


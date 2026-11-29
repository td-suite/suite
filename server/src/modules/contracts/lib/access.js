// Permessi del modulo Contracts. L'autenticazione la fa la Suite: req.user qui è la riga della tabella users dell'app
// (schema contracts) con role = profilo del grant Suite (ADMIN, HR, VIEWER). Login, Entra, TOTP e gestione utenti non si portano.
import { readLog as suiteReadLog } from '../../../lib/util.js';
import { forbidden } from './util.js';
import { one } from '../db.js';

export class Params {
  constructor() { this.values = []; }
  add(v) { this.values.push(v); return `$${this.values.length}`; }
}

// Utente senza campi riservati (per /auth/me e /state)
export function publicUser(u) {
  if (!u) return null;
  const { password_hash, totp_secret, entra_oid, failed_logins, locked_until, ...rest } = u;
  return rest;
}

export const requireRole = (...roles) => (req, _res, next) => (roles.includes(req.user?.role) ? next() : next(forbidden()));
// ADMIN e HR possono scrivere; VIEWER è in sola lettura. Il profilo LP scrive SOLO sui liberi professionisti (v0.99.12): il perimetro
// lo decide lpGuard, che gira prima di ogni route del modulo, quindi qui basta lasciarlo passare.
export const canWrite = (u) => ['ADMIN', 'HR', 'LP', 'ANAG'].includes(u?.role);
export const requireWrite = (req, _res, next) => (canWrite(req.user) ? next() : next(forbidden('Profilo in sola lettura')));
export const isAdmin = (u) => u?.role === 'ADMIN';
// Casella People: approvano l'upload nel dossier e la chiusura della scadenza il CEO (titolare della Suite, OWNER) e l'HR Manager
// (profilo HR o ADMIN del modulo). VIEWER mai.
export const canApprove = (u) => u?.suite_level === 'OWNER' || ['ADMIN', 'HR'].includes(u?.role);
export const requireApprover = (req, _res, next) => (canApprove(req.user) ? next() : next(forbidden('Solo il CEO o l\'HR Manager approvano i documenti della casella People')));

// Audit di lettura della Suite (read_log, modulo contracts): ogni consultazione di una scheda del personale viene registrata
// con l'utente Suite (req.suiteUser), non con la riga users dello schema del modulo.
export async function readLog(req, entity, entityId) {
  await suiteReadLog({ user: req.suiteUser || req.user, ip: req.ip }, { module: 'contracts', entity, entityId });
}

// ---------------------------------------------------------------- profilo LP: GESTIONE dei SOLI liberi professionisti
// Decisione del CEO (14/11/2026): chi ha il profilo LP non deve avere "possibilità alcuna" di vedere i dati dei dipendenti. Perciò il
// controllo è un elenco CHIUSO: tutto ciò che non è qui sotto risponde 403, comprese le route che nasceranno in futuro.
// Decisione del CEO (27/11/2026, v0.99.12): il profilo non è più in sola lettura, è EDITOR dei liberi professionisti: li aggiunge,
// li corregge, li modifica, li cessa, li riattiva e li elimina, con dossier, scadenze e contratto di incarico ("altrimenti Room
// Planning non è usabile": i professionisti dei turni vengono da questa anagrafica). Resta chiuso tutto ciò che riguarda dipendenti
// e tirocinanti. Le route con una persona o un documento nell'indirizzo passano solo se la persona è un LP (kind della vista
// resources_v); una persona nuova o modificata deve essere, e restare, un LP; elenchi ed estratto sono filtrati dalle route (soloLp).
export const soloLp = (u) => u?.role === 'LP';
// ---------------------------------------------------------------- profilo ANAG: liberi professionisti + anagrafica dei dipendenti
// Richiesta del CEO (29/11/2026): chi amministra le sedi (es. per Room Planning) deve poter INSERIRE i dipendenti, ma "NON vedere e
// non poter decidere le politiche retributive: solo anagrafica, sede, ruolo". Il profilo ANAG fa tutto ciò che fa il profilo LP sui
// liberi professionisti e in più, sui dipendenti: elenco e scheda senza alcun dato economico o contrattuale, nuova persona (senza
// contratto di lavoro) e modifica di anagrafica, sede, categoria e ruolo. Mai contratto, RAL, costi, busta paga, MBO, benefit,
// lettere di impegno, dossier, scadenze, cessazione, eliminazione. Elenco chiuso come per LP: ciò che non è previsto risponde 403.
export const anagrafica = (u) => u?.role === 'ANAG';
/** Profili che dei costi e dei compensi vedono solo quelli dei liberi professionisti (elenchi, scadenze, estratto) */
export const limitatoLp = (u) => soloLp(u) || anagrafica(u);
const DIP_PERSONA = /^\/resources\/(\d+)$/;
const ECONOMICI = ['ral', 'ral_current', 'cost_annual', 'cost_monthly', 'cost_mbo_max', 'cost_year', 'est_monthly_cost', 'iban', 'level', 'contract_type', 'monthly_payments', 'mbo_pct', 'mbo_amount', 'mbo_enabled', 'ral_steps', 'probation_end', 'weekly_hours', 'cost_coefficient', 'cost_coefficient_used', 'emp_end', 'tir_indennita', 'termination_reason', 'termination_notes', 'interview_notes', 'notes', 'suspension_reason', 'suspension_note'];
/** Toglie da una riga di elenco o da una scheda di un NON libero professionista tutto ciò che è retributivo o contrattuale */
export function senzaEconomici(x) { for (const k of ECONOMICI) delete x[k]; return x; }
const LP_LIBERE = [/^\/badges$/, /^\/state$/, /^\/auth\/(me|config)$/, /^\/areas$/, /^\/work-sites$/, /^\/job-roles$/, /^\/resources\/?$/, /^\/stats\/(deadlines|costs\.xlsx)$/];
// letture e scritture sulla scheda di una persona: anagrafica, incarico, cessazione e riattivazione, dossier, scadenze, contratto di incarico
const LP_PERSONA = [/^\/resources\/(\d+)$/, /^\/resources\/(\d+)\/(lp|terminate|reactivate)$/, /^\/resources\/(\d+)\/attachments(?:\/analyze|\/analyze-all|\/\d+(?:\/download|\/analyze)?)?$/,
  /^\/resources\/(\d+)\/deadlines(?:\/\d+)?$/, /^\/resources\/(\d+)\/documents\/generate$/];
const LP_DOCUMENTO = [/^\/documents\/(\d+)(?:\/download|\/archive)?$/];
const LP_NUOVA = [/^\/resources$/, /^\/resources\/parse-document$/];   // POST: nuova persona (solo LP) e lettura del documento da cui precompilarla
const NIENTE = 'Il tuo profilo gestisce i soli liberi professionisti';
const tipoHr = (k) => (['DIPENDENTE', 'DIRIGENTE'].includes(k) ? 'DIPENDENTE' : k === 'TIROCINANTE' ? 'TIROCINANTE' : 'LP');   // come hrKind di lib/people.js
// ---------------------------------------------------------------- profilo MDL: sola lettura delle scadenze di medicina del lavoro
// Richiesta del CEO (17/11/2026), per il responsabile HQS. Elenco chiuso come per il profilo LP: vede soltanto il calendario della
// sorveglianza (persona, mansione, sede, ultima visita, prossima visita, visita fissata). Mai il giudizio di idoneità né le prescrizioni,
// mai schede, dossier, contratti o dati economici. Non convoca.
export const soloMdlProfilo = (u) => u?.role === 'MDL';
const MDL_LIBERE = [/^\/badges$/, /^\/state$/, /^\/auth\/(me|config)$/, /^\/mdl\/scadenze$/];
const NIENTE_MDL = 'Il tuo profilo consente la sola consultazione delle scadenze di medicina del lavoro';
// ---------------------------------------------------------------- profilo CV: sola valutazione delle candidature della propria funzione
// Richiesta del CEO (29/11/2026): i responsabili di funzione entrano nel modulo "con la sola funzione di valutazione del profilo".
// Elenco chiuso: contatori, stato e le route /scouting/valutazioni (elenco, file del CV, propria valutazione), che a loro volta
// rispondono solo sulle candidature delle funzioni di cui l'utente è responsabile. Tutto il resto 403, comprese le route future.
// Le stesse route restano aperte ai profili LP e MDL, perché un responsabile di funzione può avere già uno di quei profili.
export const soloCv = (u) => u?.role === 'CV';
const VALUTAZIONE = [/^\/scouting\/valutazioni$/, /^\/scouting\/valutazioni\/\d+$/, /^\/scouting\/valutazioni\/\d+\/cv$/];
const CV_LIBERE = [/^\/badges$/, /^\/state$/, /^\/auth\/(me|config)$/];
const NIENTE_CV = 'Il tuo profilo consente la sola valutazione delle candidature della tua funzione';
export async function lpGuard(req, _res, next) {
  try {
    {
      const path = req.path.replace(/\/+$/, '') || '/';
      const valutazione = ['GET', 'PUT'].includes(req.method) && VALUTAZIONE.some((re) => re.test(path));
      if (valutazione && (soloCv(req.user) || soloLp(req.user) || soloMdlProfilo(req.user))) return next();
      if (soloCv(req.user)) return next(req.method === 'GET' && CV_LIBERE.some((re) => re.test(path)) ? undefined : forbidden(NIENTE_CV));
    }
    if (soloMdlProfilo(req.user)) {
      const path = req.path.replace(/\/+$/, '') || '/';
      return next(req.method === 'GET' && MDL_LIBERE.some((re) => re.test(path)) ? undefined : forbidden(NIENTE_MDL));
    }
    if (!soloLp(req.user) && !anagrafica(req.user)) return next();
    const path = req.path.replace(/\/+$/, '') || '/';
    if (anagrafica(req.user)) {
      // dipendenti: scheda (lettura senza dati economici, la filtra la route) e modifica dell'anagrafica; nuova persona senza contratto
      const m = path.match(DIP_PERSONA);
      if (m && ['GET', 'PUT'].includes(req.method)) {
        const r = await one('SELECT kind FROM resources_v WHERE id=$1', [Number(m[1])]);
        if (r && r.kind === 'DIPENDENTE') {
          if (req.method === 'PUT') { if (req.body?.kind && tipoHr(req.body.kind) !== 'DIPENDENTE') return next(forbidden('Con questo profilo un dipendente resta un dipendente')); delete req.body.iban; delete req.body.notes; delete req.body.status; delete req.body.terminated_at; }
          return next();
        }
      }
      if (req.method === 'POST' && path === '/resources' && tipoHr(req.body?.person?.kind) === 'DIPENDENTE') {
        if (req.body.employment || req.body.tirocinio || req.body.lp) return next(forbidden('Con questo profilo il dipendente si inserisce con anagrafica, sede e ruolo: il contratto di lavoro lo registra chi gestisce le retribuzioni'));
        delete req.body.person.iban; delete req.body.person.notes;
        return next();
      }
    }
    if (req.method === 'GET' && LP_LIBERE.some((re) => re.test(path))) return next();
    // nuova persona: deve essere un libero professionista, senza rapporto di lavoro dipendente né tirocinio
    if (req.method === 'POST' && LP_NUOVA.some((re) => re.test(path))) {
      if (path === '/resources') { const k = req.body?.person?.kind; if (!k || tipoHr(k) !== 'LP' || req.body?.employment || req.body?.tirocinio) return next(forbidden('Con questo profilo si inseriscono solo liberi professionisti')); }
      return next();
    }
    for (const re of LP_PERSONA) {
      const m = path.match(re);
      if (!m) continue;
      const r = await one('SELECT kind FROM resources_v WHERE id=$1', [Number(m[1])]);
      if (r?.kind !== 'LP') return next(forbidden(NIENTE));
      // una modifica non può trasformare il professionista in un dipendente o in un tirocinante
      if (req.method !== 'GET' && req.body?.kind && tipoHr(req.body.kind) !== 'LP') return next(forbidden('Con questo profilo la persona resta un libero professionista'));
      return next();
    }
    for (const re of LP_DOCUMENTO) {
      const m = path.match(re);
      if (m) { const r = await one('SELECT r.kind FROM generated_documents g JOIN resources_v r ON r.id=g.resource_id WHERE g.id=$1', [Number(m[1])]); return next(r?.kind === 'LP' ? undefined : forbidden(NIENTE)); }
    }
    return next(forbidden(NIENTE));
  } catch (e) { return next(e); }
}

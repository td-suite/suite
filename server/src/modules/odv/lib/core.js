// Organismo di Vigilanza: contesto di accesso e funzioni comuni.
// Riservatezza (decisione del CEO, 03/12/2026: "Membri + CEO in lettura"): verbali, presenze, audizioni e piano di vigilanza sono dei
// membri dell'ODV; il titolare della Suite (CEO) legge i verbali APPROVATI; la Direzione (profilo DIREZIONE, Owner e Admin della Suite)
// gestisce membri, documenti, calendario e flussi informativi e legge i rilievi, senza aprire i contenuti riservati.
import { one, many, q } from '../db.js';
import { forbidden } from '../../../lib/util.js';

export const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
export const oraRoma = (d = new Date()) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
export const itData = (d) => { const s = String(d || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : ''; };
export const itDataOra = (d) => (d ? new Date(d).toLocaleString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
export const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
export const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
export const dataEstesa = (iso) => { const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`); return `${GIORNI[d.getUTCDay()]} ${d.getUTCDate()} ${MESI[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const meseEsteso = (mk) => `${MESI[Number(mk.slice(5, 7)) - 1]} ${mk.slice(0, 4)}`;
export const nomeMembro = (m) => `${m.nome} ${m.cognome}`.trim();
export const COLS_MEMBRO = `id, cognome, nome, tipo, carica, email, telefono, qualifica, profilo, person_id, nominato_il, scadenza, attivo, cessato_il, cv_nome, cv_at, (cv IS NOT NULL) AS ha_cv`;

/** Chi è l'utente per l'ODV. Membro = profilo MEMBRO oppure email di un membro attivo. */
export async function contesto(req) {
  if (req.odvCtx) return req.odvCtx;
  const su = req.suiteUser || req.user; const email = String(su.email || '').toLowerCase();
  // membro = stessa email oppure stessa persona dell'anagrafica (v0.99.51: le schede dei membri sono collegate all'anagrafica)
  const membro = await one(`SELECT ${COLS_MEMBRO} FROM membri WHERE attivo AND (lower(email)=$1 OR (person_id IS NOT NULL AND person_id=$2)) ORDER BY (lower(email)=$1) DESC LIMIT 1`, [email, su.person_id || null]);
  const profilo = req.moduleUser?.role || 'DIREZIONE';
  const isMembro = Boolean(membro) || (profilo === 'MEMBRO' && !su.vedi_come);
  // v0.99.56 (CEO, 03/12/2026): tutto il personale consulta il widget con il profilo implicito PERSONALE
  const personale = !isMembro && profilo === 'PERSONALE';
  const titolare = su.level === 'OWNER';
  const ctx = { email, nome: su.full_name || email, suiteUserId: su.id, profilo: isMembro ? 'MEMBRO' : personale ? 'PERSONALE' : 'DIREZIONE', isMembro, membro, titolare, personale,
    direzione: (!isMembro && !personale) || titolare || su.level === 'ADMIN', adminSuite: su.level === 'OWNER' || su.level === 'ADMIN',
    leggeVerbaliApprovati: isMembro || titolare,
    // v0.99.55 (CEO, 03/12/2026: "Abilita anche me"): il titolare della Suite registra le presenze e redige i verbali come i componenti.
    // Chiusura con firma e approvazione restano dei componenti dell'Organismo.
    redige: isMembro || titolare };
  req.odvCtx = ctx; return ctx;
}
export const soloMembri = async (req, _res, next) => { try { (await contesto(req)).isMembro ? next() : next(forbidden('Sezione riservata ai membri dell\'Organismo di Vigilanza')); } catch (e) { next(e); } };
export const chiRedige = async (req, _res, next) => { try { (await contesto(req)).redige ? next() : next(forbidden('Presenze e verbali li gestiscono i componenti dell\'Organismo di Vigilanza e il titolare della Suite')); } catch (e) { next(e); } };
export const membriODirezione = async (req, _res, next) => { try { await contesto(req); next(); } catch (e) { next(e); } };

export async function registra(req, azione, entita = null, entitaId = null, dettaglio = null) {
  try { const c = await contesto(req); await q('INSERT INTO registro (utente, azione, entita, entita_id, dettaglio) VALUES ($1,$2,$3,$4,$5)', [c.nome, azione, entita, entitaId, dettaglio ? JSON.stringify(dettaglio) : null]); }
  catch (e) { console.warn('[odv] registro:', e.message); }
}
export const membriAttivi = () => many(`SELECT ${COLS_MEMBRO} FROM membri WHERE attivo ORDER BY (carica='PRESIDENTE') DESC, cognome, nome`);
export async function impostazione(key, def = null) { const r = await one('SELECT value FROM impostazioni WHERE key=$1', [key]); return r ? r.value : def; }
export const salvaImpostazione = (key, value) => q('INSERT INTO impostazioni (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()', [key, JSON.stringify(value)]);

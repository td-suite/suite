// Modulo Personale sanitario (gestione): schede Room dei professionisti dell'anagrafica unica, documenti, disponibilità, turni, presenze, rendiconti, bacheca, fabbisogno, statistiche.
import { Router } from 'express';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { ah, bad, notFound, forbidden, audit, parse, getSetting, r2, eur, itDate, HttpError } from '../lib/util.js';
import { fiscaleContratto } from '../lib/personaleHr.js';
import { fiscaleDaContratto, avvisiFiscali } from '../../contracts/lib/fiscaleLp.js';
import { isGestione, canSeeStruttura, canConfirmPresenze, siteManagerSedi, canModificarePresenzaInRendiconto, REND_APERTI } from '../lib/access.js';
import { sendMail } from '../lib/mailer.js';
import { computePlan, m2t as m2tE } from '../lib/engine.js';
import { impegniSettimana, impegniDelGiorno, personeDiSede } from '../lib/impegni.js';
import { joinStruttura, mutateStruttura, loadSedi } from '../lib/strutture.js';
import { FATTURAZIONE_PREDEFINITA, personKey, stessaPersona, indicePersone, isAttivita, calcolaRendiconto, applicaFiscaleContratto, oreTra, validMese, dow, meseTxt, sediMap, profLite, isoDate, PROFILI, DOC_TIPI, tariffaPerSede, discipline, PROF_COLS, KIND_LABEL, RUOLO_SANITARIO_RE, agganciatore, assicuraSchedeRoom, LINK_D52 } from '../lib/personale.js';
import { pdfTurniPersona, testoComunicazioneTurni } from '../lib/turniPdf.js';
import { festiviRoom, turniScopertiMese } from '../lib/festivi.js';
import { config as suiteConfig } from '../../../config.js';
import { servFile } from '../../../lib/servFile.js';

const r = Router();
const gest = (req, _res, next) => (isGestione(req.user) ? next() : next(forbidden('Riservato alla gestione del personale sanitario')));
// Chi decide chi è pianificabile: gestione del personale sanitario e pianificatori (non chi è in sola consultazione)
const plan = (req, _res, next) => (isGestione(req.user) || req.user?.role === 'PLANNER' ? next() : next(forbidden('Profilo in sola consultazione')));
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'orario hh:mm');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data aaaa-mm-gg');
const mese = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'mese aaaa-mm');
const ordered = (d) => d.ora_a > d.ora_da;

// ---------- Professionisti ----------
// Le persone vivono in public.people (Amministrazione > Persone, Gestione del personale): qui si legge l'elenco (vista professionisti_v,
// TUTTE le persone dell'anagrafica unica, qualunque tipo) e si modifica solo la scheda Room (person_ext: tipo, profilo, compenso, contratto,
// assicurazione, competenze, sedi abilitate, recapiti integrativi) e il flag di esclusione dalla pianificazione (planning_excluded).
const siteRef = z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().positive().nullable());
const extSchema = z.object({
  tipo: z.enum(['medico', 'sanitario']), profilo: z.string().trim().max(60).optional().nullable(), dati: z.record(z.any()).optional(),
});
// Riferimenti alle sedi dentro la scheda (sedi abilitate, eccezioni di tariffa): id di public.sites come numeri
function normDati(dati) {
  const d = { ...(dati || {}) };
  const num = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  d.sediAbilitate = [...new Set((d.sediAbilitate || []).map(num).filter(Boolean))];
  if (d.compenso) d.compenso = { ...d.compenso, eccezioniSede: (d.compenso.eccezioniSede || []).map((e) => ({ ...e, sedeId: num(e.sedeId) })).filter((e) => e.sedeId) };
  // i dati anagrafici dell'anagrafica unica non si duplicano nella scheda Room
  if (d.anagrafica) { d.anagrafica = { ...d.anagrafica }; for (const k of ['cognome', 'nome', 'codiceFiscale', 'email', 'telefono', 'cellulare', 'sesso', 'dataNascita', 'luogoNascita', 'partitaIva', 'indirizzo', 'cap', 'citta', 'provincia']) delete d.anagrafica[k]; }
  return d;
}
const SUITE_USER = `(SELECT json_build_object('id', u.id, 'email', u.email, 'status', u.status, 'last_login_at', u.last_login_at, 'profile', g.profile, 'proposed', g.proposed)
    FROM public.users u LEFT JOIN public.grants g ON g.user_id = u.id AND g.module_key = 'room' WHERE u.person_id = p.id ORDER BY u.id LIMIT 1) AS suite_user`;

// ?pianificabili=1 restituisce solo chi può essere scelto in turni, disponibilità, presenze e calendario (attivo e non escluso)
r.get('/professionisti', ah(async (req, res) => {
  const soloPian = ['1', 'true'].includes(String(req.query.pianificabili || ''));
  const rows = await many(`SELECT ${PROF_COLS}, ${SUITE_USER} FROM professionisti_v p WHERE p.professionista AND ($1::bool IS FALSE OR p.pianificabile) ORDER BY lower(p.nome)`, [soloPian]);   // gli esterni senza ruolo sanitario (referenti dei clienti) non compaiono
  if (!isGestione(req.user)) return res.json(rows.filter((p) => p.attivo).map(profLite));
  const docs = await many('SELECT person_id, count(*)::int AS n, min(scadenza) FILTER (WHERE scadenza IS NOT NULL) AS prossima_scadenza FROM professionista_docs GROUP BY person_id');
  const dm = Object.fromEntries(docs.map((d) => [d.person_id, d]));
  res.json(rows.map((p) => ({ ...profLite(p), dati: p.dati, userId: p.suite_user?.id || null, userActive: p.suite_user ? p.suite_user.status === 'ACTIVE' : null, userProfile: p.suite_user?.profile || null, lastLoginAt: p.suite_user?.last_login_at || null,
    nDocs: dm[p.id]?.n || 0, prossimaScadenza: dm[p.id]?.prossima_scadenza || null, updatedAt: p.updated_at })));
}));
// Opzioni dei filtri della pagina Professionisti: tipi di persona, sedi TD (non i punti dei clienti service), ruoli del catalogo, discipline in uso
r.get('/professionisti/opzioni', ah(async (_req, res) => {
  const sedi = await many(`SELECT id, name, short_name, code FROM public.sites WHERE active AND kind <> 'SERVICE' ORDER BY lower(name)`);
  const ruoli = await many(`SELECT id, name FROM public.job_roles WHERE active ORDER BY lower(name)`);
  const disc = await many(`SELECT DISTINCT discipline AS d FROM public.people WHERE coalesce(discipline, '') <> '' ORDER BY 1`);
  res.json({ profili: PROFILI, docTipi: DOC_TIPI, kinds: Object.entries(KIND_LABEL).map(([k, label]) => ({ k, label })), sedi, ruoli, discipline: disc.map((x) => x.d) });
}));
// Esclusione dalla pianificazione di una persona (e rientro): la riga person_ext nasce anche senza scheda Room, solo per il flag
r.put('/professionisti/:id/pianificazione', plan, ah(async (req, res) => {
  const d = parse(z.object({ excluded: z.boolean() }), req.body);
  const p = await one(`SELECT ${PROF_COLS} FROM professionisti_v p WHERE p.id=$1`, [req.params.id]); if (!p) throw notFound('Persona non trovata nell\'anagrafica');
  await q(`INSERT INTO person_ext (person_id, planning_excluded, updated_by) VALUES ($1,$2,$3)
    ON CONFLICT (person_id) DO UPDATE SET planning_excluded=EXCLUDED.planning_excluded, updated_at=now(), updated_by=EXCLUDED.updated_by`, [p.id, d.excluded, req.user.id]);
  if (!d.excluded) await q(`DELETE FROM person_ext WHERE person_id=$1 AND tipo IS NULL AND dati = '{}'::jsonb`, [p.id]);   // riga nata solo per il flag
  await audit(req, d.excluded ? 'PROF_ESCLUDI' : 'PROF_INCLUDI', 'professionista', p.id, { nome: p.nome });
  res.json({ ok: true, planningExcluded: d.excluded });
}));
// Azioni di massa: "Escludi tutti i non sanitari" (kind DIPENDENTE/ESTERNO senza disciplina, senza ruolo sanitario e senza scheda
// Room compilata; MEDICO, SANITARIO e LP restano dentro) e "Includi tutti" (riporta dentro chiunque).
r.post('/professionisti/pianificazione/massa', plan, ah(async (req, res) => {
  const d = parse(z.object({ azione: z.enum(['ESCLUDI_NON_SANITARI', 'INCLUDI_TUTTI']) }), req.body);
  let n = 0;
  if (d.azione === 'ESCLUDI_NON_SANITARI') {
    const rows = await many(`SELECT p.id FROM professionisti_v p WHERE p.attivo AND NOT p.planning_excluded AND NOT p.in_room
      AND p.kind IN ('DIPENDENTE', 'ESTERNO') AND coalesce(p.discipline, '') = '' AND NOT coalesce(p.role_name, '') ~* $1`, [RUOLO_SANITARIO_RE]);
    for (const { id } of rows) await q(`INSERT INTO person_ext (person_id, planning_excluded, updated_by) VALUES ($1,TRUE,$2) ON CONFLICT (person_id) DO UPDATE SET planning_excluded=TRUE, updated_at=now(), updated_by=EXCLUDED.updated_by`, [id, req.user.id]);
    n = rows.length;
  } else {
    n = (await q(`UPDATE person_ext SET planning_excluded=FALSE, updated_at=now(), updated_by=$1 WHERE planning_excluded`, [req.user.id])).rowCount;
    await q(`DELETE FROM person_ext WHERE tipo IS NULL AND NOT planning_excluded AND dati = '{}'::jsonb`);   // righe nate solo per il flag
  }
  await audit(req, 'PROF_PIANIFICAZIONE_MASSA', 'professionista', null, { azione: d.azione, n });
  res.json({ ok: true, n });
}));
r.get('/professionisti/:id', gest, ah(async (req, res) => {
  const p = await one(`SELECT ${PROF_COLS}, ${SUITE_USER} FROM professionisti_v p WHERE p.id=$1`, [req.params.id]);
  if (!p) throw notFound('Persona non trovata nell\'anagrafica unica');
  const docs = await many('SELECT id, tipo, nome, mime, size, scadenza, note, created_at FROM professionista_docs WHERE person_id=$1 ORDER BY created_at DESC', [p.id]);
  // Presenza nelle schede di sede (stessa persona: prima person_id della riga, poi chiave del nome, v0.68.1)
  const sedi = (await loadSedi()).filter((x) => (x.lite.personale || []).some((y) => stessaPersona(y, p))).map((x) => ({ id: x.row.id, label: x.lite.denominazione }));
  // dati fiscali dal contratto (Gestione del Personale): se ci sono, la scheda di Room li mostra in sola lettura
  const lpFisc = await fiscaleContratto(p.id); const fisc = fiscaleDaContratto(lpFisc);
  res.json({ ...p, anagrafica: p.dati?.anagrafica || {}, discipline: discipline(p), docs, sediPresente: sedi, suiteUser: p.suite_user, suite_user: undefined, fiscaleContratto: fisc, fiscaleAvvisi: avvisiFiscali(lpFisc), haContrattoLp: Boolean(lpFisc) });
}));
// Le persone si creano in Amministrazione > Persone o in Gestione del personale
r.post('/professionisti', gest, ah(async () => { throw new HttpError(405, 'Le persone si creano in Amministrazione > Persone (o in Gestione del personale): qui si compila solo la scheda Room'); }));
r.put('/professionisti/:id', gest, ah(async (req, res) => {
  const d = parse(extSchema, req.body);
  const p = await one(`SELECT ${PROF_COLS} FROM professionisti_v p WHERE p.id=$1`, [req.params.id]); if (!p) throw notFound();
  const dati = normDati(d.dati);
  const profilo = d.profilo || (d.tipo === 'medico' ? 'Medico' : null);
  await q(`INSERT INTO person_ext (person_id, tipo, profilo, dati, updated_by) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (person_id) DO UPDATE SET tipo=EXCLUDED.tipo, profilo=EXCLUDED.profilo, dati=EXCLUDED.dati, updated_at=now(), updated_by=EXCLUDED.updated_by`, [p.id, d.tipo, profilo, JSON.stringify(dati), req.user.id]);
  // La stessa persona nelle schede di sede: email (dall'anagrafica unica) e profilo del personale sanitario seguono la scheda
  let sediAggiornate = 0;
  for (const s of await loadSedi()) {
    const ok = await mutateStruttura(s.row.id, (data) => {
      let ch = false;
      for (const x of data.personale || []) {
        if (!stessaPersona(x, p)) continue;
        if (p.email && (p.email || '') !== (x.email || '')) { x.email = p.email; ch = true; }
        if (d.tipo === 'sanitario' && profilo && x.profilo !== profilo) { x.profilo = profilo; ch = true; }
      }
      return ch;
    }, req.user, `scheda Room di ${p.nome}`);
    if (ok) sediAggiornate++;
  }
  await audit(req, 'PROF_UPDATE', 'professionista', p.id, { nome: p.nome, sediAggiornate });
  res.json({ ok: true, sediAggiornate });
}));
// Collega alle schede di sede: per il personale sanitario censito nelle sedi e già presente in public.people crea la scheda Room se manca.
// Non tocca mai chi ha già la scheda. Le persone delle sedi che non esistono nell'anagrafica vengono segnalate (si creano in Amministrazione).
r.post('/professionisti/importa-da-sedi', gest, ah(async (req, res) => {
  const sedi = await loadSedi();
  const people = await many(`SELECT ${PROF_COLS} FROM professionisti_v p WHERE p.attivo`);
  const trova = indicePersone(people);   // prima person_id della riga di sede, poi chiave del nome (v0.68.1)
  const seen = new Map();
  for (const s of sedi) for (const p of s.lite.personale || []) {
    if (!p.nome?.trim() || p.tipo !== 'sanitario' || isAttivita(p.nome)) continue;
    const ex0 = trova(p);
    const key = ex0 ? `id:${ex0.id}` : `k:${personKey(p.nome)}`;
    if (seen.has(key)) { const x = seen.get(key); if (!x.sedi.includes(s.row.id)) x.sedi.push(s.row.id); continue; }
    seen.set(key, { key, ex: ex0, nome: p.nome.trim(), profilo: p.profilo || null, disc: p.discipline || (p.disciplina ? [p.disciplina] : []), attr: p.attrezzature || [], sedi: [s.row.id] });
  }
  let created = 0; const nonCensiti = [];
  for (const x of seen.values()) {
    const ex = x.ex;
    if (!ex) { nonCensiti.push(x.nome); continue; }
    if (ex.in_room) continue;
    const dati = { professionale: { discipline: x.disc, attrezzature: x.attr }, sediAbilitate: x.sedi, compenso: { tipo: 'ORARIO' } };
    await q('INSERT INTO person_ext (person_id, tipo, profilo, dati, updated_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (person_id) DO UPDATE SET tipo=EXCLUDED.tipo, profilo=EXCLUDED.profilo, dati=EXCLUDED.dati, updated_at=now(), updated_by=EXCLUDED.updated_by WHERE person_ext.tipo IS NULL', [ex.id, 'sanitario', x.profilo || ex.profilo, JSON.stringify(dati), req.user.id]);
    created++;
  }
  await audit(req, 'PROF_IMPORT', 'professionista', null, { created, nonCensiti: nonCensiti.length });
  res.json({ created, riattivati: 0, totale: seen.size, nonCensiti });
}));
// Rimozione della scheda Room di una persona: solo se non ha dati collegati. La persona resta nell'anagrafica unica.
r.delete('/professionisti/:id', gest, ah(async (req, res) => {
  const p = await one(`SELECT ${PROF_COLS} FROM professionisti_v p WHERE p.id=$1`, [req.params.id]); if (!p) throw notFound();
  const dip = await one(`SELECT (SELECT count(*) FROM presenze WHERE prof_id=$1) AS presenze, (SELECT count(*) FROM turni WHERE prof_id=$1) AS turni, (SELECT count(*) FROM rendiconti WHERE prof_id=$1) AS rendiconti, (SELECT count(*) FROM candidature WHERE prof_id=$1) AS candidature`, [p.id]);
  const n = Object.values(dip).reduce((a, v) => a + Number(v), 0);
  if (n > 0) throw bad(`La persona ha dati collegati (${Object.entries(dip).filter(([, v]) => Number(v)).map(([k, v]) => `${v} ${k}`).join(', ')}): la scheda Room non si può rimuovere; lo stato della persona si cambia in Amministrazione > Persone`);
  await tx(async (c) => {
    await c.query('DELETE FROM professionista_docs WHERE person_id=$1', [p.id]); await c.query('DELETE FROM disponibilita WHERE prof_id=$1', [p.id]);
    // se la persona è esclusa dalla pianificazione la riga resta, svuotata, per conservare il flag
    await c.query(`UPDATE person_ext SET tipo=NULL, profilo=NULL, dati='{}'::jsonb, updated_at=now(), updated_by=$2 WHERE person_id=$1 AND planning_excluded`, [p.id, req.user.id]);
    await c.query('DELETE FROM person_ext WHERE person_id=$1 AND NOT planning_excluded', [p.id]);
  });
  await audit(req, 'PROF_DELETE', 'professionista', p.id, { nome: p.nome }); res.json({ ok: true });
}));

// Accesso al portale: l'utente Suite collegato alla persona (public.users.person_id) con il profilo Professionista sul modulo Room Planning.
// Utenti, grant e collegamento alla persona si gestiscono in Amministrazione > Utenti: qui si legge solo lo stato.
r.get('/professionisti/:id/accesso', gest, ah(async (req, res) => {
  const p = await one(`SELECT ${PROF_COLS}, ${SUITE_USER} FROM professionisti_v p WHERE p.id=$1`, [req.params.id]); if (!p) throw notFound();
  const su = p.suite_user;
  const byEmail = !su && p.email ? await one(`SELECT u.id, u.email, u.status, g.profile FROM public.users u LEFT JOIN public.grants g ON g.user_id = u.id AND g.module_key = 'room' WHERE lower(u.email) = lower($1) AND u.person_id IS NULL`, [p.email]) : null;
  const linked = Boolean(su && su.profile === 'PROF' && !su.proposed && su.status === 'ACTIVE');
  const hint = linked ? `Accesso attivo: ${su.email} entra nella Suite e vede il proprio portale.`
    : su ? (su.profile ? `L'utente ${su.email} ha il profilo ${su.profile}${su.proposed ? ' (proposto, da confermare)' : ''} su Room Planning: per il portale serve il profilo Professionista attivo (Amministrazione > Utenti).` : `L'utente ${su.email} è collegato alla persona ma non ha un profilo su Room Planning: assegnare "Professionista" da Amministrazione > Utenti.`)
      : byEmail ? `Esiste l'utente ${byEmail.email} con la stessa email ma non è collegato a questa persona: collegarlo da Amministrazione > Utenti (campo Persona).`
        : p.email ? `Nessun utente Suite collegato: crearlo da Amministrazione > Utenti con email ${p.email}, persona collegata e profilo Professionista su Room Planning.` : 'La persona non ha email nell\'anagrafica: inserirla in Amministrazione > Persone, poi creare l\'utente.';
  res.json({ linked, suiteUser: su, byEmail, hint });
}));

// Documenti del professionista (binari in tabella, max 8 MB ciascuno)
r.get('/professionisti/:id/docs/:docId', gest, ah(async (req, res) => {
  const d = await one('SELECT * FROM professionista_docs WHERE id=$1 AND person_id=$2', [req.params.docId, req.params.id]); if (!d) throw notFound();
  await servFile(res, { filename: d.nome, data: Buffer.from(d.data, 'base64'), mime: d.mime }, { inline: false });   // lib/servFile.js
}));
r.post('/professionisti/:id/docs', gest, ah(async (req, res) => {
  const d = parse(z.object({ tipo: z.enum(DOC_TIPI), nome: z.string().min(1).max(200), mime: z.string().min(3).max(100), base64: z.string().min(4), scadenza: date.optional().nullable().or(z.literal('')), note: z.string().max(500).optional().nullable() }), req.body);
  const size = Math.floor(d.base64.length * 3 / 4); if (size > 8 * 1024 * 1024) throw bad('File troppo grande (max 8 MB)');
  if (!(await one('SELECT id FROM professionisti_v WHERE id=$1', [req.params.id]))) throw notFound();
  const row = await one('INSERT INTO professionista_docs (person_id, tipo, nome, mime, size, scadenza, note, data, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', [req.params.id, d.tipo, d.nome, d.mime, size, d.scadenza || null, d.note || null, d.base64, req.user.id]);
  await audit(req, 'PROF_DOC_ADD', 'professionista', req.params.id, { tipo: d.tipo, nome: d.nome });
  res.status(201).json({ id: row.id });
}));
r.delete('/professionisti/:id/docs/:docId', gest, ah(async (req, res) => {
  await q('DELETE FROM professionista_docs WHERE id=$1 AND person_id=$2', [req.params.docId, req.params.id]);
  await audit(req, 'PROF_DOC_DEL', 'professionista', req.params.id, { docId: req.params.docId }); res.json({ ok: true });
}));

// ---------- Disponibilità (gestione: tutte) ----------
export const dispSchema = z.object({
  kind: z.enum(['SETTIMANALE', 'DATA']), giorno: z.number().int().min(0).max(6).optional().nullable(), data: date.optional().nullable(),
  valid_dal: date.optional().nullable().or(z.literal('')), valid_al: date.optional().nullable().or(z.literal('')), ora_da: time, ora_a: time,
  sedi: z.array(z.union([z.number().int(), z.string()])).optional(), nota: z.string().max(300).optional().nullable(),
}).refine(ordered, { message: "L'ora di fine deve seguire quella di inizio" }).refine((d) => (d.kind === 'SETTIMANALE' ? d.giorno != null : !!d.data), { message: 'Indica il giorno della settimana o la data' });
export async function saveDisp(profId, d, id = null) {
  const sedi = [...new Set((d.sedi || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];   // id di public.sites; JSONB (vedi migrazione 004)
  const vals = [profId, d.kind, d.kind === 'SETTIMANALE' ? d.giorno : null, d.kind === 'DATA' ? d.data : null, d.valid_dal || null, d.valid_al || null, d.ora_da, d.ora_a, JSON.stringify(sedi), d.nota || null];
  if (id) { await q('UPDATE disponibilita SET kind=$2, giorno=$3, data=$4, valid_dal=$5, valid_al=$6, ora_da=$7, ora_a=$8, sedi=$9, nota=$10, updated_at=now() WHERE id=$11 AND prof_id=$1', [...vals, id]); return id; }
  return (await one('INSERT INTO disponibilita (prof_id, kind, giorno, data, valid_dal, valid_al, ora_da, ora_a, sedi, nota) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', vals)).id;
}
r.get('/disponibilita', gest, ah(async (req, res) => {
  const pid = req.query.prof_id ? Number(req.query.prof_id) : null;
  res.json(await many(`SELECT d.*, p.nome, p.tipo, p.profilo FROM disponibilita d JOIN professionisti_v p ON p.id=d.prof_id WHERE ($1::int IS NULL OR d.prof_id=$1) AND p.attivo AND ($1::int IS NOT NULL OR NOT p.planning_excluded) ORDER BY p.nome, d.kind, d.giorno, d.data, d.ora_da`, [pid]));
}));
r.post('/disponibilita', gest, ah(async (req, res) => {
  const { prof_id, ...rest } = req.body || {}; const d = parse(dispSchema, rest);
  const pr = await one('SELECT id, planning_excluded FROM professionisti_v WHERE id=$1', [prof_id]); if (!pr) throw bad('Professionista non valido');
  if (pr.planning_excluded) throw bad('La persona è esclusa dalla pianificazione: riportala tra i pianificabili prima di registrare disponibilità');
  res.status(201).json({ id: await saveDisp(Number(prof_id), d) });
}));
r.put('/disponibilita/:id', gest, ah(async (req, res) => {
  const row = await one('SELECT prof_id FROM disponibilita WHERE id=$1', [req.params.id]); if (!row) throw notFound();
  const d = parse(dispSchema, req.body); await saveDisp(row.prof_id, d, Number(req.params.id)); res.json({ ok: true });
}));
r.delete('/disponibilita/:id', gest, ah(async (req, res) => { await q('DELETE FROM disponibilita WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

/** Disponibilità attive in una data e fascia (prof disponibili): ritorna [{prof_id, ora_da, ora_a, sedi}] */
export async function dispOn(iso, sedeId = null) {
  const g = dow(iso);
  return many(`SELECT d.*, p.nome, p.tipo, p.profilo FROM disponibilita d JOIN professionisti_v p ON p.id=d.prof_id WHERE p.pianificabile AND (
      (d.kind='DATA' AND d.data=$1::date) OR (d.kind='SETTIMANALE' AND d.giorno=$2 AND (d.valid_dal IS NULL OR d.valid_dal<=$1::date) AND (d.valid_al IS NULL OR d.valid_al>=$1::date)))
    AND ($3::int IS NULL OR jsonb_array_length(d.sedi)=0 OR d.sedi @> to_jsonb($3::int))`, [iso, g, sedeId == null ? null : Number(sedeId)]);
}

// ---------- Turni ----------
const turnoSchema = z.object({ sede_id: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().positive()), data: date, ora_da: time, ora_a: time, prof_id: z.number().int().optional().nullable(), profilo: z.string().max(60).optional().nullable(), attivita: z.string().max(120).optional().nullable(), room_id: z.string().max(40).optional().nullable(), nota: z.string().max(300).optional().nullable() }).refine(ordered, { message: "L'ora di fine deve seguire quella di inizio" });
async function meseStato(m) { return (await one('SELECT * FROM turni_mesi WHERE mese=$1', [m])) || { mese: m, stato: 'BOZZA' }; }
r.get('/turni/mesi', ah(async (_req, res) => res.json(await many('SELECT t.*, u.full_name AS confermato_da_nome FROM turni_mesi t LEFT JOIN users u ON u.id=t.confermato_da ORDER BY mese DESC'))));
r.get('/turni', ah(async (req, res) => {
  const m = String(req.query.mese || ''); if (!validMese(m)) throw bad('mese richiesto (aaaa-mm)');
  const st = await meseStato(m);
  if (!isGestione(req.user) && st.stato !== 'CONFERMATO') return res.json({ mese: st, turni: [] });
  const sede = req.query.sede_id ? Number(req.query.sede_id) : null;
  let turni = await many(`SELECT t.*, s.name AS sede, p.nome AS prof_nome, p.profilo AS prof_profilo, p.tipo AS prof_tipo FROM turni t LEFT JOIN professionisti_v p ON p.id=t.prof_id LEFT JOIN public.sites s ON s.id=t.sede_id WHERE t.mese=$1 AND ($2::int IS NULL OR t.sede_id=$2) ORDER BY t.data, t.sede_id, t.ora_da`, [m, sede]);
  if (!isGestione(req.user)) turni = turni.filter((t) => canSeeStruttura(req.user, t.sede_id));
  // v0.99.43: festività dal Piano Ferie. Un turno in un giorno festivo si segnala e non conta tra gli scoperti
  const [fy, fm] = m.split('-').map(Number);
  const F = await festiviRoom(`${m}-01`, `${m}-${String(new Date(Date.UTC(fy, fm, 0)).getUTCDate()).padStart(2, '0')}`);
  turni = turni.map((t) => ({ ...t, festivo: F.nome(t.sede_id, isoDate(t.data)) }));
  res.json({ mese: st, turni, festivi: F.elenco().filter((f) => !f.sede_id || !sede || f.sede_id === sede), festivi_fonte: F.fonte });
}));
r.post('/turni', gest, ah(async (req, res) => {
  const d = parse(turnoSchema, req.body);
  if (d.prof_id) await checkSovrapposizione(d.prof_id, d.data, d.ora_da, d.ora_a, null);
  const row = await one('INSERT INTO turni (mese, sede_id, data, ora_da, ora_a, prof_id, profilo, attivita, room_id, nota, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
    [d.data.slice(0, 7), d.sede_id, d.data, d.ora_da, d.ora_a, d.prof_id || null, d.profilo || null, d.attivita || null, d.room_id || null, d.nota || null, req.user.id]);
  res.status(201).json({ id: row.id });
}));
r.put('/turni/:id', gest, ah(async (req, res) => {
  const d = parse(turnoSchema, req.body);
  if (d.prof_id) await checkSovrapposizione(d.prof_id, d.data, d.ora_da, d.ora_a, Number(req.params.id));
  await q('UPDATE turni SET mese=$2, sede_id=$3, data=$4, ora_da=$5, ora_a=$6, prof_id=$7, profilo=$8, attivita=$9, room_id=$10, nota=$11, updated_at=now() WHERE id=$1',
    [req.params.id, d.data.slice(0, 7), d.sede_id, d.data, d.ora_da, d.ora_a, d.prof_id || null, d.profilo || null, d.attivita || null, d.room_id || null, d.nota || null]);
  if (d.prof_id) await q("UPDATE posizioni SET stato='ASSEGNATA', updated_at=now() WHERE turno_id=$1 AND stato='APERTA'", [req.params.id]);
  res.json({ ok: true });
}));
r.delete('/turni/:id', gest, ah(async (req, res) => { await q('DELETE FROM turni WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));
async function checkSovrapposizione(profId, data, da, a, excludeId) {
  const pr = await one('SELECT nome, planning_excluded FROM professionisti_v WHERE id=$1', [profId]);
  if (!pr) throw bad('Persona non trovata nell\'anagrafica');
  if (pr.planning_excluded) throw bad(`${pr.nome} è esclusa dalla pianificazione: riportala tra i pianificabili dalla pagina Professionisti`);
  const rows = await many('SELECT id, ora_da, ora_a, sede_id FROM turni WHERE prof_id=$1 AND data=$2 AND ($3::int IS NULL OR id<>$3)', [profId, data, excludeId]);
  const o = rows.find((t) => t.ora_da < a && t.ora_a > da);
  if (o) { const sm = await sediMap(); throw bad(`Il professionista ha già un turno ${o.ora_da}–${o.ora_a} in quella data (${sm[o.sede_id] || 'sede ' + o.sede_id})`); }
}
r.post('/turni/mesi/:mese/conferma', gest, ah(async (req, res) => {
  const m = req.params.mese; if (!validMese(m)) throw bad('mese non valido');
  await q(`INSERT INTO turni_mesi (mese, stato, confermato_da, confermato_at, nota) VALUES ($1,'CONFERMATO',$2,now(),$3) ON CONFLICT (mese) DO UPDATE SET stato='CONFERMATO', confermato_da=$2, confermato_at=now(), nota=$3`, [m, req.user.id, req.body?.nota || null]);
  await audit(req, 'TURNI_CONFERMA', 'turni_mesi', m);
  // Comunicazione alle persone in turno (v0.79.0, CEO 17/11/2026): testo con la pianificazione e, in allegato, il prospetto del mese in PDF
  const profs = await many(`SELECT DISTINCT p.id, p.nome, p.email, p.profilo FROM turni t JOIN professionisti_v p ON p.id=t.prof_id WHERE t.mese=$1 AND p.email IS NOT NULL AND p.attivo`, [m]);
  let notified = 0; const esiti = [];
  if (req.body?.notifica !== false && profs.length) {
    const sm = await sediMap();
    const confermatoIl = new Date().toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' });
    for (const p of profs) {
      const mine = (await many('SELECT t.data, t.ora_da, t.ora_a, t.sede_id, t.attivita, t.nota FROM turni t WHERE t.mese=$1 AND t.prof_id=$2 ORDER BY t.data, t.ora_da', [m, p.id]))
        .map((t) => ({ ...t, data: isoDate(t.data), sede: sm[t.sede_id] || String(t.sede_id) }));
      let attachment = null;
      try { attachment = { filename: `Turni_${m}_${String(p.nome).replace(/[^\w]+/g, '_')}.pdf`, contentType: 'application/pdf', base64: (await pdfTurniPersona({ mese: m, nome: p.nome, profilo: p.profilo, turni: mine, confermatoIl })).toString('base64') }; }
      catch (e) { console.error('[room turni] PDF non generato per', p.id, e.message); }
      const rr = await sendMail({ kind: 'TURNI_MESE', refKey: `TURNI:${m}:${p.id}:${Date.now()}`, to: p.email, subject: `Pianificazione dei turni di ${meseTxt(m)} · Toscana Diagnostica`, title: `Turni di ${meseTxt(m)}`,
        body: testoComunicazioneTurni({ nome: p.nome, mese: m, turni: mine, base: suiteConfig.baseUrl || '' }), attachment, sentBy: req.user.id });
      if (rr.status === 'INVIATA') notified++;
      esiti.push({ id: p.id, nome: p.nome, stato: rr.status, allegato: Boolean(attachment) });
    }
  }
  res.json({ ok: true, professionisti: profs.length, notificati: notified, esiti });
}));
r.post('/turni/mesi/:mese/riapri', gest, ah(async (req, res) => {
  await q(`INSERT INTO turni_mesi (mese, stato) VALUES ($1,'BOZZA') ON CONFLICT (mese) DO UPDATE SET stato='BOZZA', confermato_da=NULL, confermato_at=NULL`, [req.params.mese]);
  await audit(req, 'TURNI_RIAPRI', 'turni_mesi', req.params.mese); res.json({ ok: true });
}));
// ---------- Piano della sede → turni, presenze (v0.68.4) ----------
// Causa delle segnalazioni del 10/11/2026: la generazione dei turni e la giornata delle presenze leggevano dal piano solo le assegnazioni
// medico → ambulatorio (e il sanitario di supporto): il personale di accettazione (turni del desk) e la copertura del Punto prelievi non
// diventavano mai turni né presenze, e chi era nel personale di sede ma senza scheda Room (es. ESTERNO senza ruolo) restava "non censito".
// Ora gli impegni vengono da lib/impegni.js (tutti i gruppi) e l'aggancio da agganciatore() (persona attiva e non esclusa = pianificabile).
const personeTutte = () => many(`SELECT ${PROF_COLS} FROM professionisti_v p`);
function pianoDi(s) {
  try { const str = joinStruttura(s.lite, {}); const plan = computePlan(str); return { str, plan, settimana: impegniSettimana(str, plan), errore: null }; }
  catch (e) { return { str: null, plan: null, settimana: [], errore: `piano della sede non calcolabile (${e.message})` }; }
}
// Fasce contigue o sovrapposte della stessa persona nella stessa giornata: un turno solo, con le attività elencate e l'ambulatorio della
// parte più lunga (il Cockpit misura la copertura degli ambulatori sui turni con room_id)
const accorpa = (list) => {
  const merged = [];
  for (const it of [...list].sort((a, b) => a.s - b.s)) {
    const last = merged[merged.length - 1];
    if (last && it.s <= last.e) { last.e = Math.max(last.e, it.e); if (!last.attivita.includes(it.attivita)) last.attivita += ', ' + it.attivita; if (it.e - it.s > last._lung) { last._lung = it.e - it.s; last.roomId = it.roomId; } }
    else merged.push({ ...it, _lung: it.e - it.s });
  }
  return merged;
};
const GRUPPO_TIPO = { tutti: null, medici: ['medico'], sanitari: ['sanitario'], accettazione: ['accettazione'] };
/** Persone della sede: agganciate (con la scheda Room creata se manca) e non agganciabili con il motivo. */
async function personaleDiSede(s, piano, aggancia, userId = null) {
  const doc = piano.str?.personale || [];
  const righe = (piano.str ? personeDiSede(piano.str) : []).map((r) => { const riga = doc.find((x) => x.id === r.rowId) || r; return { ...r, riga, ...aggancia(riga) }; });
  const schede = userId === false ? 0 : await assicuraSchedeRoom(s.id, righe.filter((x) => x.persona), userId);
  return { righe, schede };
}

// Genera i turni dalla pianificazione delle sedi: il mese (o una settimana) con gli impegni della settimana-tipo di ogni sede applicati
// alle date, saltando i giorni chiusi e le chiusure di sede. Accettazione, personale sanitario e medici con ambulatorio e fascia.
r.post('/turni/genera', gest, ah(async (req, res) => {
  const d = parse(z.object({ mese: mese.optional(), settimana: date.optional(), sede_id: siteRef.optional(), tipo: z.enum(['tutti', 'medici', 'sanitari', 'accettazione']).default('tutti'), sovrascrivi: z.boolean().default(false) })
    .refine((x) => x.mese || x.settimana, { message: 'Indica il mese (aaaa-mm) o la settimana (lunedì aaaa-mm-gg)' }), req.body);
  let giorni;
  if (d.settimana) { const l = new Date(`${d.settimana}T12:00:00Z`); l.setUTCDate(l.getUTCDate() - dow(d.settimana)); giorni = Array.from({ length: 7 }, (_, i) => { const x = new Date(l); x.setUTCDate(l.getUTCDate() + i); return x.toISOString().slice(0, 10); }); }
  else { const [y, mm] = d.mese.split('-').map(Number); giorni = Array.from({ length: new Date(Date.UTC(y, mm, 0)).getUTCDate() }, (_, i) => `${d.mese}-${String(i + 1).padStart(2, '0')}`); }
  const dal = giorni[0], al = giorni[giorni.length - 1];
  const sedi = (await loadSedi({ ids: d.sede_id ? [d.sede_id] : null })).map((x) => ({ id: x.row.id, lite: x.lite, nome: x.lite.denominazione }));
  if (d.sede_id && !sedi.length) throw bad('Sede non configurata in Room Planning (Sedi e ambulatori)');
  const aggancia = agganciatore(await personeTutte());
  const chiusure = await many("SELECT sede_id, dal::text AS dal, al::text AS al FROM eventi WHERE kind='CHIUSURA' AND al >= $1 AND dal <= $2", [dal, al]);
  const F = await festiviRoom(dal, al);   // v0.99.43: i festivi del Piano Ferie valgono come chiusura della sede
  const gruppi = GRUPPO_TIPO[d.tipo];
  let created = 0, skipped = 0, schede = 0, rimossiFestivi = 0;
  const nonAgganciati = [], senzaImpegni = [], sediSenzaPiano = [], perSede = [];
  for (const s of sedi) {
    const piano = pianoDi(s);
    if (piano.errore) { sediSenzaPiano.push({ sede_id: s.id, sede: s.nome, motivo: piano.errore }); continue; }
    const { righe, schede: n } = await personaleDiSede(s, piano, aggancia, req.user.id); schede += n;
    const byRow = new Map(righe.map((x) => [x.rowId, x]));
    for (const x of righe) {
      if (gruppi && !gruppi.includes(x.gruppo)) continue;
      if (!x.persona) nonAgganciati.push({ sede_id: s.id, sede: s.nome, nome: x.nome, gruppo: x.gruppo, motivo: x.motivo, link: `/room/sedi/${s.id}`, diagnostica: LINK_D52 });
      else if (!piano.settimana.some((i) => i.rowId === x.rowId)) senzaImpegni.push({ sede_id: s.id, sede: s.nome, nome: x.nome, gruppo: x.gruppo, motivo: x.gruppo === 'accettazione' ? 'nessun turno di desk nel piano (ore a contratto non indicate?)' : x.gruppo === 'medico' ? 'nessuna sessione allocata (disponibilità, ambulatori compatibili)' : 'nessun supporto né fascia prelievi nel piano' });
    }
    if (d.sovrascrivi) await q("DELETE FROM turni WHERE sede_id=$1 AND data BETWEEN $2 AND $3 AND nota='generato dalla pianificazione' AND id NOT IN (SELECT turno_id FROM presenze WHERE turno_id IS NOT NULL)", [s.id, dal, al]);
    // turni generati in passato nei giorni festivi (prima della v0.99.43 i festivi non si leggevano): si tolgono, salvo quelli con una presenza
    const festiviSede = giorni.filter((iso) => F.nome(s.id, iso));
    if (festiviSede.length) rimossiFestivi += (await q("DELETE FROM turni WHERE sede_id=$1 AND data = ANY($2::date[]) AND nota='generato dalla pianificazione' AND id NOT IN (SELECT turno_id FROM presenze WHERE turno_id IS NOT NULL)", [s.id, festiviSede])).rowCount || 0;
    let cs = 0;
    for (const iso of giorni) {
      const g = dow(iso);
      if (!piano.plan.open[g]) continue;
      if (chiusure.some((c) => c.sede_id === s.id && c.dal <= iso && c.al >= iso)) continue;
      if (F.nome(s.id, iso)) continue;
      const per = new Map();
      for (const it of impegniDelGiorno(piano.str, piano.plan, iso, piano.settimana)) {
        if (gruppi && !gruppi.includes(it.gruppo)) continue;
        const x = byRow.get(it.rowId); if (!x?.persona) continue;
        (per.get(x.persona.id) || per.set(x.persona.id, []).get(x.persona.id)).push(it);
      }
      for (const [profId, list] of per) {
        for (const mrg of accorpa(list)) {
          const da = m2tE(mrg.s), a = m2tE(mrg.e);
          if (await one('SELECT id FROM turni WHERE sede_id=$1 AND data=$2 AND prof_id=$3 AND ora_da<$5 AND ora_a>$4', [s.id, iso, profId, da, a])) { skipped++; continue; }
          await q("INSERT INTO turni (mese, sede_id, data, ora_da, ora_a, prof_id, profilo, attivita, room_id, nota, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'generato dalla pianificazione',$10)",
            [iso.slice(0, 7), s.id, iso, da, a, profId, mrg.gruppo === 'accettazione' ? 'Accettazione' : mrg.profilo || null, mrg.attivita.slice(0, 120), mrg.roomId || null, req.user.id]);
          created++; cs++;
        }
      }
    }
    perSede.push({ sede_id: s.id, sede: s.nome, creati: cs });
  }
  await audit(req, 'TURNI_GENERA', 'turni_mesi', d.mese || d.settimana, { dal, al, created, skipped, schede, nonAgganciati: nonAgganciati.length, rimossiFestivi });
  res.json({ dal, al, created, skipped, festivi: F.elenco().filter((f) => !f.sede_id || sedi.some((s) => s.id === f.sede_id)), festivi_fonte: F.fonte, rimossi_festivi: rimossiFestivi, schede_create: schede, perSede, nonAgganciati, senzaImpegni, sediSenzaPiano, nonCensiti: [...new Set(nonAgganciati.map((x) => x.nome))], diagnostica: LINK_D52 });
}));

// ---------- Presenze ----------
r.get('/presenze/sedi-gestite', ah(async (req, res) => {
  const sm = await sediMap();
  const all = (await loadSedi()).map((x) => ({ id: x.row.id, label: sm[x.row.id] || x.lite.denominazione }));
  const ids = isGestione(req.user) ? all.map((s) => s.id) : await siteManagerSedi(req.user);
  res.json(all.filter((s) => ids.includes(s.id)).sort((a, b) => a.label.localeCompare(b.label, 'it')));
}));
// Giornata di una sede: turni previsti, presenze già confermate, impegni del piano della sede per quel giorno (tutte le persone del
// personale di sede: medici, sanitari, accettazione) e chi della sede non è agganciabile, con il motivo
r.get('/presenze/giorno', ah(async (req, res) => {
  const sede_id = Number(req.query.sede_id), data = req.query.data; if (!sede_id || !/^\d{4}-\d{2}-\d{2}$/.test(String(data))) throw bad('sede_id e data richiesti');
  if (!(await canConfirmPresenze(req.user, sede_id))) throw forbidden('Non sei il gestore di questa sede');
  const turni = await many('SELECT t.*, p.nome AS prof_nome, p.profilo AS prof_profilo FROM turni t LEFT JOIN professionisti_v p ON p.id=t.prof_id WHERE t.sede_id=$1 AND t.data=$2 ORDER BY t.ora_da', [sede_id, data]);
  const presenze = (await many('SELECT pr.*, p.nome AS prof_nome, p.profilo AS prof_profilo, u.full_name AS confermato_da_nome, rd.stato AS rendiconto_stato FROM presenze pr JOIN professionisti_v p ON p.id=pr.prof_id LEFT JOIN users u ON u.id=pr.confermato_da LEFT JOIN rendiconti rd ON rd.id=pr.rendiconto_id WHERE pr.sede_id=$1 AND pr.data=$2 ORDER BY pr.ora_da', [sede_id, data]))
    .map((p) => ({ ...p, modificabile: !p.rendiconto_id || canModificarePresenzaInRendiconto(req.user, p.rendiconto_stato) }));
  const tutte = await personeTutte();
  const profs = tutte.filter((p) => p.pianificabile).sort((a, b) => Number(b.in_room) - Number(a.in_room) || a.nome.localeCompare(b.nome, 'it')).map((p) => ({ id: p.id, nome: p.nome, tipo: p.tipo, profilo: p.profilo }));
  const pianificati = [], nonAgganciati = [];
  const s = (await loadSedi({ ids: [sede_id] }))[0];
  let pianoErrore = null;
  if (s) {
    const piano = pianoDi({ id: s.row.id, lite: s.lite });
    pianoErrore = piano.errore;
    if (!piano.errore) {
      const { righe } = await personaleDiSede({ id: sede_id }, piano, agganciatore(tutte), false);
      const byRow = new Map(righe.map((x) => [x.rowId, x]));
      const festa = (await festiviRoom(data, data)).nome(sede_id, data);
      const chiusa = festa ? { nota: null, festivo: festa } : await one("SELECT nota FROM eventi WHERE kind='CHIUSURA' AND sede_id=$1 AND $2::date BETWEEN dal AND al LIMIT 1", [sede_id, data]);
      const per = new Map();
      if (!chiusa) for (const it of impegniDelGiorno(piano.str, piano.plan, data, piano.settimana)) { const x = byRow.get(it.rowId); const k = x?.persona ? x.persona.id : `r:${it.rowId}`; (per.get(k) || per.set(k, []).get(k)).push(it); }
      for (const [k, list] of per) {
        const x = byRow.get(list[0].rowId);
        for (const m of accorpa(list)) pianificati.push({ nome: x?.persona?.nome || m.nome, prof_id: x?.persona?.id || null, profilo: x?.persona?.profilo || m.profilo || (m.gruppo === 'accettazione' ? 'Accettazione' : ''), gruppo: m.gruppo, ora_da: m2tE(m.s), ora_a: m2tE(m.e), attivita: m.attivita, motivo: x?.motivo || null, chiave: String(k) });
      }
      for (const x of righe) if (!x.persona) nonAgganciati.push({ nome: x.nome, gruppo: x.gruppo, motivo: x.motivo, link: `/room/sedi/${sede_id}`, diagnostica: LINK_D52 });
      if (chiusa) pianoErrore = chiusa.festivo ? `Giorno festivo: ${chiusa.festivo} (Piano Ferie). Nessun impegno previsto` : `Sede chiusa in questa data${chiusa.nota ? `: ${chiusa.nota}` : ''} (Calendario)`;
    }
  }
  res.json({ turni, presenze, professionisti: profs, pianificati, nonAgganciati, pianoErrore, locked: presenze.some((p) => !p.modificabile) });
}));
// Mese di una sede: le persone assegnate alla sede (personale di sede agganciato) con turni previsti e presenze confermate del mese,
// più chi ha turni o presenze nella sede senza esserne nel personale; e chi della sede non è agganciabile (motivo, link a D52)
r.get('/presenze/mese', ah(async (req, res) => {
  const sede_id = Number(req.query.sede_id), m = String(req.query.mese || '');
  if (!sede_id || !validMese(m)) throw bad('sede_id e mese (aaaa-mm) richiesti');
  if (!(await canConfirmPresenze(req.user, sede_id))) throw forbidden('Non sei il gestore di questa sede');
  const tutte = await personeTutte();
  const byId = new Map(tutte.map((p) => [p.id, p]));
  const turni = await many("SELECT prof_id, count(*)::int AS n, sum(EXTRACT(EPOCH FROM (ora_a::time - ora_da::time)) / 3600)::float AS ore FROM turni WHERE sede_id=$1 AND mese=$2 AND prof_id IS NOT NULL GROUP BY prof_id", [sede_id, m]);
  const pres = await many("SELECT prof_id, count(*) FILTER (WHERE stato='CONFERMATA')::int AS n, count(*) FILTER (WHERE stato='ASSENTE')::int AS assenze, coalesce(sum(EXTRACT(EPOCH FROM (ora_a::time - ora_da::time)) / 3600) FILTER (WHERE stato='CONFERMATA'), 0)::float AS ore FROM presenze WHERE sede_id=$1 AND to_char(data,'YYYY-MM')=$2 GROUP BY prof_id", [sede_id, m]);
  const T = new Map(turni.map((x) => [x.prof_id, x])), P = new Map(pres.map((x) => [x.prof_id, x]));
  const persone = new Map(); const nonAgganciati = [];
  const s = (await loadSedi({ ids: [sede_id] }))[0];
  if (s) {
    const piano = pianoDi({ id: s.row.id, lite: s.lite });
    const str = piano.str || joinStruttura(s.lite, {});
    const aggancia = agganciatore(tutte);
    for (const r0 of personeDiSede(str)) {
      const riga = (str.personale || []).find((x) => x.id === r0.rowId) || r0;
      const { persona, motivo } = aggancia(riga);
      if (!persona) { nonAgganciati.push({ nome: r0.nome, gruppo: r0.gruppo, motivo, link: `/room/sedi/${sede_id}`, diagnostica: LINK_D52 }); continue; }
      if (persone.has(persona.id)) continue;
      const ore = piano.settimana.filter((i) => i.rowId === r0.rowId && (i.sett == null || i.sett === 0)).reduce((a, i) => a + (i.e - i.s), 0) / 60;
      persone.set(persona.id, { prof_id: persona.id, nome: persona.nome, profilo: persona.profilo || (r0.gruppo === 'accettazione' ? 'Accettazione' : ''), gruppo: r0.gruppo, in_sede: true, ore_settimana_piano: r2(ore) });
    }
  }
  for (const id of new Set([...T.keys(), ...P.keys()])) if (!persone.has(id)) { const p = byId.get(id); persone.set(id, { prof_id: id, nome: p?.nome || `persona ${id}`, profilo: p?.profilo || '', gruppo: p?.tipo || '', in_sede: false, ore_settimana_piano: null }); }
  const out = [...persone.values()].map((x) => ({ ...x, turni: T.get(x.prof_id)?.n || 0, ore_turni: r2(T.get(x.prof_id)?.ore || 0), presenze: P.get(x.prof_id)?.n || 0, assenze: P.get(x.prof_id)?.assenze || 0, ore_presenze: r2(P.get(x.prof_id)?.ore || 0) }))
    .sort((a, b) => Number(b.in_sede) - Number(a.in_sede) || a.nome.localeCompare(b.nome, 'it'));
  res.json({ mese: m, persone: out, nonAgganciati, diagnostica: LINK_D52 });
}));
r.post('/presenze/conferma', ah(async (req, res) => {
  const d = parse(z.object({ sede_id: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().positive()), data: date, items: z.array(z.object({ id: z.number().int().optional().nullable(), prof_id: z.number().int(), ora_da: time, ora_a: time, stato: z.enum(['CONFERMATA', 'ASSENTE']).default('CONFERMATA'), turno_id: z.number().int().optional().nullable(), origine: z.enum(['TURNO', 'PIANIFICAZIONE', 'EXTRA']).default('TURNO'), attivita: z.string().max(120).optional().nullable(), nota: z.string().max(300).optional().nullable() }).refine(ordered, { message: "L'ora di fine deve seguire quella di inizio" })).max(200) }), req.body);
  if (!(await canConfirmPresenze(req.user, d.sede_id))) throw forbidden('Non sei il gestore di questa sede');
  const ids = [], daRicalcolare = new Set(), corrette = [];
  const mm = d.data.slice(0, 7);
  await tx(async (c) => {
    // Rendiconto del mese di una persona: se c'è ed è aperto, chi gestisce il personale sanitario può ancora correggerne le presenze
    const rendDi = async (profId) => (await c.query('SELECT id, stato FROM rendiconti WHERE prof_id=$1 AND mese=$2', [profId, mm])).rows[0] || null;
    for (const it of d.items) {
      if (it.id) {
        const cur = (await c.query('SELECT pr.*, rd.stato AS rendiconto_stato FROM presenze pr LEFT JOIN rendiconti rd ON rd.id=pr.rendiconto_id WHERE pr.id=$1 AND pr.sede_id=$2 AND pr.data=$3', [it.id, d.sede_id, d.data])).rows[0];
        if (!cur) continue;
        let rid = cur.rendiconto_id;
        if (cur.rendiconto_id) {
          if (!canModificarePresenzaInRendiconto(req.user, cur.rendiconto_stato)) throw bad(isGestione(req.user) ? 'Presenza in un rendiconto già approvato o inviato: non modificabile' : 'Presenza già inclusa in un rendiconto: può correggerla il Responsabile del personale sanitario, finché il rendiconto non è approvato');
          const uguale = Number(cur.prof_id) === it.prof_id && String(cur.ora_da).slice(0, 5) === it.ora_da && String(cur.ora_a).slice(0, 5) === it.ora_a && cur.stato === it.stato && (cur.attivita || '') === (it.attivita || '') && (cur.nota || '') === (it.nota || '');
          if (uguale) continue; // riga in rendiconto riproposta senza modifiche: resta la conferma originale (chi e quando)
          if (Number(cur.prof_id) !== it.prof_id) { // cambio di persona: la presenza passa al rendiconto aperto dell'altra persona, se c'è
            const altro = await rendDi(it.prof_id);
            if (altro && !REND_APERTI.includes(altro.stato)) throw bad('La persona indicata ha già il rendiconto del mese approvato o inviato');
            rid = altro ? altro.id : null; if (altro) daRicalcolare.add(altro.id);
          }
          daRicalcolare.add(cur.rendiconto_id);
          corrette.push({ id: cur.id, rendiconto_id: cur.rendiconto_id, prima: { prof_id: cur.prof_id, ora_da: String(cur.ora_da).slice(0, 5), ora_a: String(cur.ora_a).slice(0, 5), stato: cur.stato, confermato_da: cur.confermato_da }, dopo: { prof_id: it.prof_id, ora_da: it.ora_da, ora_a: it.ora_a, stato: it.stato } });
        }
        await c.query('UPDATE presenze SET prof_id=$2, ora_da=$3, ora_a=$4, stato=$5, attivita=$6, nota=$7, confermato_da=$8, confermato_at=now(), rendiconto_id=$9 WHERE id=$1', [it.id, it.prof_id, it.ora_da, it.ora_a, it.stato, it.attivita || null, it.nota || null, req.user.id, rid]); ids.push(it.id);
      } else {
        const dup = (await c.query('SELECT id FROM presenze WHERE prof_id=$1 AND sede_id=$2 AND data=$3 AND ora_da<$5 AND ora_a>$4', [it.prof_id, d.sede_id, d.data, it.ora_da, it.ora_a])).rows[0];
        if (dup) throw bad('Presenza sovrapposta a una già registrata per lo stesso professionista');
        // Presenza nuova inserita dalla gestione in un mese con rendiconto aperto: entra subito nel rendiconto, che viene ricalcolato
        const rd = isGestione(req.user) ? await rendDi(it.prof_id) : null;
        const rid = rd && REND_APERTI.includes(rd.stato) ? rd.id : null; if (rid) daRicalcolare.add(rid);
        const row = (await c.query('INSERT INTO presenze (prof_id, sede_id, data, ora_da, ora_a, origine, turno_id, stato, attivita, nota, confermato_da, rendiconto_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id', [it.prof_id, d.sede_id, d.data, it.ora_da, it.ora_a, it.origine, it.turno_id || null, it.stato, it.attivita || null, it.nota || null, req.user.id, rid])).rows[0]; ids.push(row.id);
      }
    }
  });
  for (const rid of daRicalcolare) await ricalcolaRendiconto(rid, req.user.id);
  await audit(req, 'PRESENZE_CONFERMA', 'presenze', `${d.sede_id}:${d.data}`, { n: ids.length });
  if (corrette.length) await audit(req, 'PRESENZE_CORREZIONE_IN_RENDICONTO', 'presenze', `${d.sede_id}:${d.data}`, { corrette, rendiconti: [...daRicalcolare] });
  res.json({ ids, rendicontiRicalcolati: daRicalcolare.size });
}));
r.delete('/presenze/:id', ah(async (req, res) => {
  const p = await one('SELECT pr.*, rd.stato AS rendiconto_stato FROM presenze pr LEFT JOIN rendiconti rd ON rd.id=pr.rendiconto_id WHERE pr.id=$1', [req.params.id]); if (!p) throw notFound();
  if (!(await canConfirmPresenze(req.user, p.sede_id))) throw forbidden();
  if (p.rendiconto_id && !canModificarePresenzaInRendiconto(req.user, p.rendiconto_stato)) throw bad(isGestione(req.user) ? 'Presenza in un rendiconto già approvato o inviato: non eliminabile' : 'Presenza già in un rendiconto: può toglierla il Responsabile del personale sanitario, finché il rendiconto non è approvato');
  await q('DELETE FROM presenze WHERE id=$1', [p.id]);
  if (p.rendiconto_id) {
    await ricalcolaRendiconto(p.rendiconto_id, req.user.id);
    await audit(req, 'PRESENZE_CORREZIONE_IN_RENDICONTO', 'presenze', p.id, { eliminata: { prof_id: p.prof_id, sede_id: p.sede_id, data: isoDate(p.data), ora_da: String(p.ora_da).slice(0, 5), ora_a: String(p.ora_a).slice(0, 5), stato: p.stato, confermato_da: p.confermato_da }, rendiconti: [p.rendiconto_id] });
  }
  res.json({ ok: true, rendicontiRicalcolati: p.rendiconto_id ? 1 : 0 });
}));
r.get('/presenze', ah(async (req, res) => {
  const { dal, al, sede_id, prof_id } = req.query;
  const ids = isGestione(req.user) ? null : await siteManagerSedi(req.user);
  if (ids && !ids.length) throw forbidden();
  const rows = await many(`SELECT pr.*, p.nome AS prof_nome, p.profilo AS prof_profilo, u.full_name AS confermato_da_nome FROM presenze pr JOIN professionisti_v p ON p.id=pr.prof_id LEFT JOIN users u ON u.id=pr.confermato_da
    WHERE ($1::date IS NULL OR pr.data>=$1) AND ($2::date IS NULL OR pr.data<=$2) AND ($3::int IS NULL OR pr.sede_id=$3) AND ($4::int IS NULL OR pr.prof_id=$4) ORDER BY pr.data DESC, pr.sede_id, pr.ora_da`, [dal || null, al || null, sede_id ? Number(sede_id) : null, prof_id ? Number(prof_id) : null]);
  res.json(ids ? rows.filter((x) => ids.includes(x.sede_id)) : rows);
}));

// ---------- Rendiconti ----------
async function buildRendiconto(profId, m) {
  const prof = await one(`SELECT ${PROF_COLS} FROM professionisti_v p WHERE p.id=$1`, [profId]); if (!prof) throw notFound();
  const pres = await many("SELECT * FROM presenze WHERE prof_id=$1 AND to_char(data,'YYYY-MM')=$2 AND (rendiconto_id IS NULL OR rendiconto_id = (SELECT id FROM rendiconti WHERE prof_id=$1 AND mese=$2)) ORDER BY data, ora_da", [profId, m]);
  // regime, cassa, IVA e ritenuta dal contratto in Gestione del Personale, se impostati (v0.99.45)
  const conFiscale = applicaFiscaleContratto(prof, await fiscaleContratto(prof.id));
  return { prof, pres, calc: calcolaRendiconto(conFiscale, pres, await sediMap()) };
}
/** v0.99.92 · Il calcolo del rendiconto di una persona per un mese, senza salvarlo: lo legge il conto economico di Finance. */
export async function calcoloRendiconto(profId, m) { return (await buildRendiconto(profId, m)).calc; }
/** Dopo una modifica dei dati fiscali sul contratto: ricalcola i rendiconti ancora aperti della persona. Ritorna quanti. */
export async function ricalcolaRendicontiAperti(personId, userId = null) {
  const aperti = await many('SELECT id FROM rendiconti WHERE prof_id=$1 AND stato = ANY($2::text[])', [personId, REND_APERTI]);
  let n = 0; for (const x of aperti) if (await ricalcolaRendiconto(x.id, userId)) n++;
  return n;
}
const dettaglioRendiconto = (b) => JSON.stringify({ ...b.calc, professionista: { nome: b.prof.nome, profilo: b.prof.profilo, email: b.prof.email, cf: b.prof.tax_code || '', piva: b.prof.dati?.anagrafica?.partitaIva || '' } });
// Ricalcolo di un rendiconto aperto dopo la correzione di una presenza (v0.99.42): stessi criteri della generazione, lo stato resta
// quello che è (Bozza, Da approvare, Respinto). Un rendiconto approvato o inviato non si ricalcola mai.
async function ricalcolaRendiconto(rid, userId) {
  const x = await one('SELECT id, prof_id, mese, stato FROM rendiconti WHERE id=$1', [rid]);
  if (!x || !REND_APERTI.includes(x.stato)) return false;
  const b = await buildRendiconto(x.prof_id, x.mese);
  await q('UPDATE rendiconti SET ore=$2, importo=$3, dettaglio=$4, generato_da=$5, generato_at=now() WHERE id=$1', [x.id, b.calc.ore, b.calc.oneri.imponibile, dettaglioRendiconto(b), userId]);
  await q("UPDATE presenze SET rendiconto_id=$1 WHERE prof_id=$2 AND to_char(data,'YYYY-MM')=$3", [x.id, x.prof_id, x.mese]);
  return true;
}
r.get('/rendiconti', gest, ah(async (req, res) => {
  const m = req.query.mese || null;
  res.json(await many(`SELECT r.id, r.prof_id, r.mese, r.stato, r.ore, r.importo, r.nota, r.generato_at, r.approvato_at, r.inviato_at, p.nome, p.profilo, p.tipo, p.email, ua.full_name AS approvato_da_nome, (r.dettaglio->'oneri'->>'totaleFattura')::numeric AS totale_fattura
    FROM rendiconti r JOIN professionisti_v p ON p.id=r.prof_id LEFT JOIN users ua ON ua.id=r.approvato_da WHERE ($1::text IS NULL OR r.mese=$1) ORDER BY r.mese DESC, lower(p.nome)`, [m]));
}));
r.get('/rendiconti/anteprima', gest, ah(async (req, res) => {
  const m = String(req.query.mese || ''); if (!validMese(m)) throw bad('mese');
  const profs = await many(`SELECT DISTINCT p.id FROM professionisti_v p WHERE p.attivo AND (p.dati->'compenso'->>'tipo'='FISSO' OR EXISTS (SELECT 1 FROM presenze pr WHERE pr.prof_id=p.id AND to_char(pr.data,'YYYY-MM')=$1 AND pr.stato='CONFERMATA'))`, [m]);
  const esistenti = new Set((await many('SELECT prof_id FROM rendiconti WHERE mese=$1', [m])).map((x) => x.prof_id));
  const out = [];
  for (const { id } of profs) { const b = await buildRendiconto(id, m); out.push({ prof_id: id, nome: b.prof.nome, profilo: b.prof.profilo, tipo: b.calc.tipo, ore: b.calc.ore, importo: b.calc.importo, totaleFattura: b.calc.oneri.totaleFattura, presenze: b.pres.length, esiste: esistenti.has(id), tariffaMancante: b.calc.tipo === 'ORARIO' && b.calc.righe.some((x) => !x.tariffa) }); }
  res.json(out.sort((a, b) => a.nome.localeCompare(b.nome, 'it')));
}));
r.post('/rendiconti/genera', gest, ah(async (req, res) => {
  const d = parse(z.object({ mese, prof_ids: z.array(z.number().int()).optional() }), req.body);
  let ids = d.prof_ids;
  if (!ids) ids = (await many(`SELECT DISTINCT p.id FROM professionisti_v p WHERE p.attivo AND (p.dati->'compenso'->>'tipo'='FISSO' OR EXISTS (SELECT 1 FROM presenze pr WHERE pr.prof_id=p.id AND to_char(pr.data,'YYYY-MM')=$1 AND pr.stato='CONFERMATA'))`, [d.mese])).map((x) => x.id);
  let created = 0, updated = 0;
  for (const id of ids) {
    const ex = await one('SELECT id, stato FROM rendiconti WHERE prof_id=$1 AND mese=$2', [id, d.mese]);
    if (ex && !['BOZZA', 'RESPINTO'].includes(ex.stato)) continue;
    const b = await buildRendiconto(id, d.mese);
    const det = dettaglioRendiconto(b);
    let rid;
    if (ex) { await q("UPDATE rendiconti SET stato='BOZZA', ore=$2, importo=$3, dettaglio=$4, generato_da=$5, generato_at=now(), approvato_da=NULL, approvato_at=NULL WHERE id=$1", [ex.id, b.calc.ore, b.calc.oneri.imponibile, det, req.user.id]); rid = ex.id; updated++; }
    else { rid = (await one('INSERT INTO rendiconti (prof_id, mese, ore, importo, dettaglio, generato_da) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [id, d.mese, b.calc.ore, b.calc.oneri.imponibile, det, req.user.id])).id; created++; }
    await q("UPDATE presenze SET rendiconto_id=$1 WHERE prof_id=$2 AND to_char(data,'YYYY-MM')=$3", [rid, id, d.mese]);
  }
  await audit(req, 'RENDICONTI_GENERA', 'rendiconti', d.mese, { created, updated });
  res.json({ created, updated });
}));
r.get('/rendiconti/:id', gest, ah(async (req, res) => {
  const x = await one('SELECT r.*, p.nome, p.profilo, p.email, p.tax_code, p.dati AS prof_dati, ug.full_name AS generato_da_nome, ua.full_name AS approvato_da_nome FROM rendiconti r JOIN professionisti_v p ON p.id=r.prof_id LEFT JOIN users ug ON ug.id=r.generato_da LEFT JOIN users ua ON ua.id=r.approvato_da WHERE r.id=$1', [req.params.id]);
  if (!x) throw notFound(); res.json(x);
}));
r.post('/rendiconti/:id/stato', gest, ah(async (req, res) => {
  const d = parse(z.object({ stato: z.enum(['DA_APPROVARE', 'RESPINTO', 'BOZZA']), nota: z.string().max(500).optional().nullable() }), req.body);
  const x = await one('SELECT * FROM rendiconti WHERE id=$1', [req.params.id]); if (!x) throw notFound();
  if (x.stato === 'INVIATO') throw bad('Rendiconto già inviato');
  // Tornare a Bozza o Respinto fa decadere l'approvazione già data (v0.99.42): il rendiconto si può correggere e riapprovare finché non è inviato
  await q("UPDATE rendiconti SET stato=$2, nota=coalesce($3, nota), approvato_da=CASE WHEN $2 IN ('BOZZA','RESPINTO') THEN NULL ELSE approvato_da END, approvato_at=CASE WHEN $2 IN ('BOZZA','RESPINTO') THEN NULL ELSE approvato_at END WHERE id=$1", [x.id, d.stato, d.nota || null]);
  await audit(req, 'RENDICONTO_STATO', 'rendiconti', x.id, { stato: d.stato }); res.json({ ok: true });
}));
// Approvazione del Responsabile del personale sanitario (o admin): approva e invia il rendiconto al professionista con copia ad amministrazione/backoffice
r.post('/rendiconti/:id/approva', gest, ah(async (req, res) => {
  const d = parse(z.object({ attachment: z.object({ filename: z.string().min(1), base64: z.string().min(10) }).optional(), invia: z.boolean().default(true), nota: z.string().max(500).optional().nullable() }), req.body);
  const x = await one('SELECT r.*, p.nome, p.email FROM rendiconti r JOIN professionisti_v p ON p.id=r.prof_id WHERE r.id=$1', [req.params.id]); if (!x) throw notFound();
  if (x.stato === 'INVIATO') throw bad('Rendiconto già inviato');
  await q("UPDATE rendiconti SET stato='APPROVATO', approvato_da=$2, approvato_at=now(), nota=coalesce($3, nota) WHERE id=$1", [x.id, req.user.id, d.nota || null]);
  await audit(req, 'RENDICONTO_APPROVA', 'rendiconti', x.id);
  let mail = null;
  if (d.invia) {
    if (!x.email) throw bad('Rendiconto approvato, ma la persona non ha un indirizzo email nell\'anagrafica: inserirlo in Amministrazione > Persone e poi usare "Invia"');
    const cc = String(await getSetting('rendiconto_cc', '')).split(/[;,]/).map((s) => s.trim()).filter(Boolean);
    const det = x.dettaglio || {};
    // v0.99.59: gli stessi dati per la fatturazione e le stesse scadenze stampati sul PDF
    const fatt = { dati: String(await getSetting('rendiconto_fatturazione', FATTURAZIONE_PREDEFINITA) ?? '').trim(), scadenze: String(await getSetting('rendiconto_scadenze', '') || '').trim() };
    mail = await sendMail({ kind: 'RENDICONTO', refKey: `REND:${x.id}:${Date.now()}`, to: x.email, cc, subject: `Rendiconto compensi ${meseTxt(x.mese)} · Toscana Diagnostica`, title: `Rendiconto di ${meseTxt(x.mese)}`,
      body: `Gentile ${x.nome},\n\nin allegato il rendiconto delle prestazioni di ${meseTxt(x.mese)}, controllato e approvato dal Responsabile del personale sanitario (${await getSetting('resp_san_nome', '')}).\n\nOre: ${Number(x.ore).toLocaleString('it-IT')} · Imponibile: ${eur(x.importo)}${det.oneri ? ` · Totale fattura indicativo: ${eur(det.oneri.totaleFattura)}` : ''}\n\nTi chiediamo di emettere fattura per l'importo indicato, allegando il rendiconto, all'indirizzo di amministrazione in copia.${fatt.scadenze ? `\n\nScadenze per l'invio della fattura:\n${fatt.scadenze}` : ''}${fatt.dati ? `\n\nDati per la fatturazione:\n${fatt.dati}` : ''}`, attachment: d.attachment ? { filename: d.attachment.filename, base64: d.attachment.base64 } : undefined, sentBy: req.user.id });
    if (mail.status === 'INVIATA') await q("UPDATE rendiconti SET stato='INVIATO', inviato_at=now(), email_log_id=$2 WHERE id=$1", [x.id, mail.id]);
  }
  res.json({ ok: true, mail: mail?.status || null, error: mail?.error || null });
}));
r.delete('/rendiconti/:id', gest, ah(async (req, res) => {
  const x = await one('SELECT * FROM rendiconti WHERE id=$1', [req.params.id]); if (!x) throw notFound();
  if (x.stato === 'INVIATO') throw bad('Rendiconto già inviato: non eliminabile');
  await q('UPDATE presenze SET rendiconto_id=NULL WHERE rendiconto_id=$1', [x.id]); await q('DELETE FROM rendiconti WHERE id=$1', [x.id]); res.json({ ok: true });
}));

// ---------- Bacheca (posizioni aperte) ----------
const posSchema = z.object({ titolo: z.string().trim().min(3).max(140), sede_id: siteRef.optional(), profilo: z.string().max(60).optional().nullable(), descrizione: z.string().max(2000).optional().nullable(), dal: date.optional().nullable().or(z.literal('')), al: date.optional().nullable().or(z.literal('')), giorni: z.array(z.number().int().min(0).max(6)).optional(), ora_da: time.optional().nullable().or(z.literal('')), ora_a: time.optional().nullable().or(z.literal('')), stato: z.enum(['APERTA', 'ASSEGNATA', 'CHIUSA']).optional(), turno_id: z.number().int().optional().nullable() });
r.get('/posizioni', ah(async (req, res) => {
  const rows = await many(`SELECT po.*, (SELECT count(*)::int FROM candidature c WHERE c.posizione_id=po.id) AS n_candidature, (SELECT count(*)::int FROM candidature c WHERE c.posizione_id=po.id AND c.stato='INVIATA') AS n_nuove FROM posizioni po ORDER BY (po.stato='APERTA') DESC, po.created_at DESC`);
  res.json(isGestione(req.user) ? rows : rows.filter((x) => x.stato === 'APERTA'));
}));
r.post('/posizioni', gest, ah(async (req, res) => {
  const d = parse(posSchema, req.body);
  const row = await one('INSERT INTO posizioni (titolo, sede_id, profilo, descrizione, dal, al, giorni, ora_da, ora_a, turno_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id', [d.titolo, d.sede_id || null, d.profilo || null, d.descrizione || null, d.dal || null, d.al || null, JSON.stringify(d.giorni || []), d.ora_da || null, d.ora_a || null, d.turno_id || null, req.user.id]);
  res.status(201).json({ id: row.id });
}));
r.put('/posizioni/:id', gest, ah(async (req, res) => {
  const d = parse(posSchema, req.body);
  await q('UPDATE posizioni SET titolo=$2, sede_id=$3, profilo=$4, descrizione=$5, dal=$6, al=$7, giorni=$8, ora_da=$9, ora_a=$10, stato=coalesce($11, stato), updated_at=now() WHERE id=$1', [req.params.id, d.titolo, d.sede_id || null, d.profilo || null, d.descrizione || null, d.dal || null, d.al || null, JSON.stringify(d.giorni || []), d.ora_da || null, d.ora_a || null, d.stato || null]);
  res.json({ ok: true });
}));
r.delete('/posizioni/:id', gest, ah(async (req, res) => { await q('DELETE FROM posizioni WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));
r.get('/posizioni/:id/candidature', gest, ah(async (req, res) => res.json(await many('SELECT c.*, p.nome, p.profilo, p.email, p.tipo FROM candidature c JOIN professionisti_v p ON p.id=c.prof_id WHERE c.posizione_id=$1 ORDER BY c.created_at', [req.params.id]))));
r.post('/candidature/:id/:esito', gest, ah(async (req, res) => {
  const esito = req.params.esito; if (!['accetta', 'rifiuta'].includes(esito)) throw bad('esito');
  const c = await one('SELECT c.*, po.turno_id, po.id AS pid FROM candidature c JOIN posizioni po ON po.id=c.posizione_id WHERE c.id=$1', [req.params.id]); if (!c) throw notFound();
  await q('UPDATE candidature SET stato=$2 WHERE id=$1', [c.id, esito === 'accetta' ? 'ACCETTATA' : 'RIFIUTATA']);
  if (esito === 'accetta') {
    if (c.turno_id) await q('UPDATE turni SET prof_id=$2, updated_at=now() WHERE id=$1 AND prof_id IS NULL', [c.turno_id, c.prof_id]);
    await q("UPDATE posizioni SET stato='ASSEGNATA', updated_at=now() WHERE id=$1", [c.pid]);
    await q("UPDATE candidature SET stato='RIFIUTATA' WHERE posizione_id=$1 AND id<>$2 AND stato='INVIATA'", [c.pid, c.id]);
  }
  await audit(req, 'CANDIDATURA_' + esito.toUpperCase(), 'candidature', c.id); res.json({ ok: true });
}));

// ---------- Fabbisogno ----------
// Per ogni sede: turni scoperti del mese, sessioni della pianificazione senza supporto sanitario, e per ciascuna
// scopertura i professionisti che hanno offerto disponibilità compatibile.
r.get('/fabbisogno', ah(async (req, res) => {
  if (!isGestione(req.user) && req.user.role === 'PROF') throw forbidden();
  const m = String(req.query.mese || ''); if (!validMese(m)) throw bad('mese');
  const sm = await sediMap();
  // v0.99.43: un turno senza persona in un giorno festivo (Piano Ferie) non è un turno scoperto. v0.99.46: regola unica con il contatore del menu
  const scoperti = await turniScopertiMese(m);
  const out = [];
  for (const t of scoperti) {
    const cand = (await dispOn(isoDate(t.data), t.sede_id)).filter((d) => d.ora_da <= t.ora_da && d.ora_a >= t.ora_a && (!t.profilo || (d.profilo || '').toLowerCase() === t.profilo.toLowerCase() || (t.profilo === 'Medico' && d.tipo === 'medico')));
    out.push({ kind: 'TURNO', turnoId: t.id, sedeId: t.sede_id, sede: sm[t.sede_id] || t.sede_id, data: isoDate(t.data), ora_da: t.ora_da, ora_a: t.ora_a, profilo: t.profilo || '', attivita: t.attivita || '', ore: r2(oreTra(t.ora_da, t.ora_a)), candidati: cand.map((c) => ({ prof_id: c.prof_id, nome: c.nome, profilo: c.profilo, ora_da: c.ora_da, ora_a: c.ora_a })) });
  }
  // dalla pianificazione: sessioni mediche senza sanitario di supporto (settimana-tipo)
  const sedi = (await loadSedi()).map((x) => ({ id: x.row.id, lite: x.lite }));
  const pian = [];
  for (const s of sedi) { let plan, str; try { str = joinStruttura(s.lite, {}); plan = computePlan(str); } catch { continue; }
    const byId = Object.fromEntries((str.personale || []).map((p) => [p.id, p]));
    for (const u of plan.unassigned.filter((x) => /sanitario/.test(x.reason))) pian.push({ kind: 'PIANIFICAZIONE', sedeId: s.id, sede: sm[s.id], giorno: u.d, ora_da: m2tE(u.s), ora_a: m2tE(u.e), medico: byId[u.medId]?.nome || '', motivo: u.reason, ore: r2((u.e - u.s) / 60) });
  }
  // riepilogo per profilo
  const perProfilo = {};
  for (const t of out) { const k = t.profilo || 'non specificato'; (perProfilo[k] ||= { profilo: k, turni: 0, ore: 0, conCandidati: 0 }); perProfilo[k].turni++; perProfilo[k].ore = r2(perProfilo[k].ore + t.ore); if (t.candidati.length) perProfilo[k].conCandidati++; }
  // offerta complessiva: ore settimanali di disponibilità per profilo
  const disp = await many('SELECT d.*, p.profilo, p.tipo FROM disponibilita d JOIN professionisti_v p ON p.id=d.prof_id WHERE p.pianificabile AND d.kind=\'SETTIMANALE\'');
  const offerta = {};
  for (const d of disp) { const k = d.profilo || (d.tipo === 'medico' ? 'Medico' : 'altro'); (offerta[k] ||= { profilo: k, oreSettimana: 0, professionisti: new Set() }); offerta[k].oreSettimana = r2(offerta[k].oreSettimana + oreTra(d.ora_da, d.ora_a)); offerta[k].professionisti.add(d.prof_id); }
  res.json({ mese: m, turniScoperti: out, pianificazione: pian, perProfilo: Object.values(perProfilo), offerta: Object.values(offerta).map((o) => ({ ...o, professionisti: o.professionisti.size })) });
}));

// ---------- Statistiche ----------
r.get('/statistiche', gest, ah(async (req, res) => {
  const dal = req.query.dal || `${new Date().getFullYear()}-01-01`, al = req.query.al || new Date().toISOString().slice(0, 10);
  const sm = await sediMap();
  const pres = await many("SELECT pr.*, p.nome, p.profilo, p.tipo, p.dati FROM presenze pr JOIN professionisti_v p ON p.id=pr.prof_id WHERE pr.data BETWEEN $1 AND $2 AND pr.stato='CONFERMATA'", [dal, al]);
  const turni = await many('SELECT t.*, p.profilo, p.tipo FROM turni t LEFT JOIN professionisti_v p ON p.id=t.prof_id WHERE t.data BETWEEN $1 AND $2', [dal, al]);
  const rend = await many('SELECT r.*, p.nome FROM rendiconti r JOIN professionisti_v p ON p.id=r.prof_id WHERE r.mese BETWEEN $1 AND $2', [dal.slice(0, 7), al.slice(0, 7)]);
  const perSede = {}, perProf = {}, perProfilo = {}, perMese = {};
  for (const p of pres) { const h = oreTra(p.ora_da, p.ora_a); const c = r2(h * (p.dati?.compenso?.tipo === 'FISSO' ? 0 : tariffaPerSede(p.dati, p.sede_id)));
    const S = (perSede[p.sede_id] ||= { sedeId: p.sede_id, sede: sm[p.sede_id] || p.sede_id, ore: 0, costo: 0, presenze: 0, professionisti: new Set() }); S.ore = r2(S.ore + h); S.costo = r2(S.costo + c); S.presenze++; S.professionisti.add(p.prof_id);
    const P = (perProf[p.prof_id] ||= { prof_id: p.prof_id, nome: p.nome, profilo: p.profilo, ore: 0, costo: 0, presenze: 0, sedi: new Set() }); P.ore = r2(P.ore + h); P.costo = r2(P.costo + c); P.presenze++; P.sedi.add(p.sede_id);
    const k = p.profilo || (p.tipo === 'medico' ? 'Medico' : 'altro'); const F = (perProfilo[k] ||= { profilo: k, ore: 0, costo: 0, professionisti: new Set() }); F.ore = r2(F.ore + h); F.costo = r2(F.costo + c); F.professionisti.add(p.prof_id);
    const mk = isoDate(p.data).slice(0, 7); const M = (perMese[mk] ||= { mese: mk, ore: 0, costo: 0, oreTurni: 0, turniScoperti: 0 }); M.ore = r2(M.ore + h); M.costo = r2(M.costo + c);
  }
  for (const t of turni) { const mk = isoDate(t.data).slice(0, 7); const M = (perMese[mk] ||= { mese: mk, ore: 0, costo: 0, oreTurni: 0, turniScoperti: 0 }); M.oreTurni = r2(M.oreTurni + oreTra(t.ora_da, t.ora_a)); if (!t.prof_id) M.turniScoperti++; }
  const fix = (o) => Object.values(o).map((x) => ({ ...x, professionisti: x.professionisti ? x.professionisti.size : undefined, sedi: x.sedi ? x.sedi.size : undefined }));
  const oreTurniTot = r2(turni.reduce((a, t) => a + oreTra(t.ora_da, t.ora_a), 0)), orePresTot = r2(pres.reduce((a, p) => a + oreTra(p.ora_da, p.ora_a), 0));
  const disp = await many("SELECT d.*, p.profilo FROM disponibilita d JOIN professionisti_v p ON p.id=d.prof_id WHERE p.pianificabile AND d.kind='SETTIMANALE'");
  res.json({ dal, al, totali: { orePresenze: orePresTot, oreTurni: oreTurniTot, turni: turni.length, turniScoperti: turni.filter((t) => !t.prof_id).length, costo: r2(pres.reduce((a, p) => a + oreTra(p.ora_da, p.ora_a) * (p.dati?.compenso?.tipo === 'FISSO' ? 0 : tariffaPerSede(p.dati, p.sede_id)), 0)), fissiMensili: r2(rend.filter((x) => x.dettaglio?.tipo === 'FISSO').reduce((a, x) => a + Number(x.importo), 0)), professionisti: new Set(pres.map((p) => p.prof_id)).size, copertura: oreTurniTot ? Math.round(orePresTot / oreTurniTot * 100) : null, disponibilitaOreSett: r2(disp.reduce((a, d) => a + oreTra(d.ora_da, d.ora_a), 0)) },
    perSede: fix(perSede).sort((a, b) => b.ore - a.ore), perProf: fix(perProf).sort((a, b) => b.ore - a.ore), perProfilo: fix(perProfilo).sort((a, b) => b.ore - a.ore), perMese: Object.values(perMese).sort((a, b) => a.mese.localeCompare(b.mese)), rendiconti: { n: rend.length, inviati: rend.filter((x) => x.stato === 'INVIATO').length, importo: r2(rend.reduce((a, x) => a + Number(x.importo), 0)) } });
}));

export default r;

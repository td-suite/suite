// Organismo di Vigilanza: API del modulo (membri, documenti, riunioni e presenze, convocazioni, verbali con firma e approvazione,
// flussi informativi e report mensile, piano di vigilanza e rilievi). Regole di accesso in lib/core.js.
import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { z } from 'zod';
import { one, many, q, tx } from './db.js';
import { one as coreOne, many as coreMany, q as coreQ } from '../../db.js';
import { ah, bad, forbidden, notFound, parse } from '../../lib/util.js';
import { sendMail, layout } from '../../lib/mailer.js';
import { config } from './config.js';
import { contesto, soloMembri, chiRedige, registra, membriAttivi, COLS_MEMBRO, oggi, oraRoma, itData, itDataOra, dataEstesa, meseEsteso, nomeMembro } from './lib/core.js';
import { documentoConvocazione, documentoVerbale, contenutoIniziale, titoloRiunione } from './lib/atti.js';
import { generaBozza, applicaBozza, bozzaDisponibile, SEGNAPOSTO } from './lib/bozzaAi.js';
import { datiReport, documentoReport, nomeReport, validoMese, mesePrecedente, SEZIONI_REPORT, cockpitFlussi } from './lib/report.js';

// Gli id BIGINT tornano dal database come stringhe e il modulo li rimanda così: si accettano in entrambe le forme (v0.99.52).
const idOpz = z.preprocess((v) => (v === '' || v == null ? null : (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v)), z.number().int().nullable()).optional();
const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data non valida');
const ora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'ora non valida');
const testo = (n) => z.string().max(n).nullable().optional();
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const invia = (res, buf, mime, nome, inline = true) => res.type(mime).set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${String(nome).replace(/[^\w.\- ]+/g, '_')}"`).send(buf);
const direzione = async (req, _res, next) => { try { (await contesto(req)).direzione ? next() : next(forbidden('Riservato alla Direzione')); } catch (e) { next(e); } };
const posta = (a) => sendMail({ ...a, from: config.mailbox }).catch((e) => ({ ok: false, error: e.message }));

// ---------- Cruscotto ----------
// ---------------------------------------------------------------- personale (v0.99.56, CEO 03/12/2026)
// Tutto il personale consulta: cruscotto, componenti, Modello 231 e documenti in vigore, date delle riunioni, canale di segnalazione.
// Qui le sole letture ammesse, già ridotte; ogni altra richiesta del profilo PERSONALE è rifiutata, anche quelle aggiunte in futuro.
const perPersonale = Router();
const membriPubblici = async () => (await membriAttivi()).map((m) => ({ id: m.id, cognome: m.cognome, nome: m.nome, tipo: m.tipo, carica: m.carica, qualifica: m.qualifica, profilo: m.profilo, attivo: true }));
const DOC_PUBBLICI = `corrente AND kind IN ('MODELLO_231','CODICE_ETICO','REGOLAMENTO_ODV')`;
perPersonale.get('/home', ah(async (_req, res) => {
  const o = oggi(); const anno = Number(o.slice(0, 4));
  const prossime = await many(`SELECT id, anno, numero, data::text AS data, ora_inizio, stato, tipo FROM riunioni WHERE data >= $1::date AND stato <> 'ANNULLATA' ORDER BY data, ora_inizio LIMIT 5`, [o]);
  const k = await one(`SELECT (SELECT count(*)::int FROM riunioni WHERE anno=$1 AND stato='SVOLTA') AS svolte, (SELECT count(*)::int FROM riunioni WHERE anno=$1 AND stato <> 'ANNULLATA') AS previste`, [anno]);
  const documenti = await many(`SELECT kind, titolo, revisione, data_doc::text AS data_doc FROM documenti WHERE ${DOC_PUBBLICI}`);
  res.json({ personale: true, anno, prossime, k, documenti, membri: (await membriPubblici()).map((m) => ({ id: m.id, nome: nomeMembro(m), carica: m.carica, tipo: m.tipo })), da_approvare: [], mancanti: [], segnalazioni_url: config.segnalazioniUrl });
}));
perPersonale.get('/membri', ah(async (_req, res) => res.json(await membriPubblici())));
perPersonale.get('/documenti', ah(async (_req, res) => res.json(await many(`SELECT id, kind, titolo, revisione, data_doc::text AS data_doc, nome, mime, bytes, corrente FROM documenti WHERE ${DOC_PUBBLICI} ORDER BY kind`))));
perPersonale.get('/documenti/:id/file', ah(async (req, res) => { const d = await one(`SELECT file, nome, mime FROM documenti WHERE id=$1 AND ${DOC_PUBBLICI}`, [Number(req.params.id)]); if (!d) throw notFound();
  invia(res, d.file, d.mime || 'application/octet-stream', d.nome); }));
perPersonale.get('/riunioni', ah(async (req, res) => {
  const anno = Number(req.query.anno) || Number(oggi().slice(0, 4));
  res.json(await many(`SELECT r.id, r.anno, r.numero, r.data::text AS data, r.ora_inizio, r.ora_fine, r.tipo, r.stato FROM riunioni r WHERE r.stato <> 'ANNULLATA' AND r.data BETWEEN make_date($1,1,1) - 31 AND make_date($1,12,31) + 31 ORDER BY r.data, r.ora_inizio`, [anno]));
}));
perPersonale.use((_req, _res, next) => next(forbidden('Sezione non disponibile per il tuo profilo')));
r.use(async (req, res, next) => { try { (await contesto(req)).personale ? perPersonale(req, res, next) : next(); } catch (e) { next(e); } });

r.get('/home', ah(async (req, res) => {
  const c = await contesto(req); const o = oggi();
  const prossime = await many(`SELECT id, anno, numero, data::text AS data, ora_inizio, luogo, modalita, stato, tipo FROM riunioni WHERE data >= $1::date AND stato <> 'ANNULLATA' ORDER BY data, ora_inizio LIMIT 5`, [o]);
  const anno = Number(o.slice(0, 4));
  const k = await one(`SELECT (SELECT count(*)::int FROM riunioni WHERE anno=$1 AND stato='SVOLTA') AS svolte, (SELECT count(*)::int FROM riunioni WHERE anno=$1 AND stato <> 'ANNULLATA') AS previste,
    (SELECT count(*)::int FROM verbali WHERE stato='BOZZA') AS verbali_bozza, (SELECT count(*)::int FROM verbali WHERE stato='IN_APPROVAZIONE') AS verbali_approvazione, (SELECT count(*)::int FROM verbali WHERE stato='APPROVATO' AND anno=$1) AS verbali_approvati,
    (SELECT count(*)::int FROM rilievi WHERE stato <> 'CHIUSO') AS rilievi_aperti, (SELECT count(*)::int FROM rilievi WHERE stato <> 'CHIUSO' AND scadenza < $2::date) AS rilievi_scaduti,
    (SELECT count(*)::int FROM attivita WHERE anno=$1 AND stato IN ('PIANIFICATA','IN_CORSO')) AS attivita_aperte, (SELECT count(*)::int FROM attivita WHERE anno=$1 AND stato='CONCLUSA') AS attivita_concluse,
    (SELECT max(periodo) FROM flussi WHERE tipo='REPORT_MENSILE') AS ultimo_report`, [anno, o]);
  const documenti = await many(`SELECT kind, titolo, revisione, data_doc::text AS data_doc FROM documenti WHERE corrente AND kind IN ('MODELLO_231','CODICE_ETICO','REGOLAMENTO_ODV')`);
  const membri = await membriAttivi();
  const miei = c.membro ? await many(`SELECT v.id, v.numero, v.anno FROM verbale_firme f JOIN verbali v ON v.id=f.verbale_id WHERE f.membro_id=$1 AND f.ruolo='APPROVATORE' AND f.firmato_at IS NULL AND v.stato='IN_APPROVAZIONE'`, [c.membro.id]) : [];
  res.json({ anno, prossime, k, documenti, membri: membri.map((m) => ({ id: m.id, nome: nomeMembro(m), carica: m.carica, tipo: m.tipo, scadenza: m.scadenza })), da_approvare: miei,
    mancanti: ['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV'].filter((x) => !documenti.some((d) => d.kind === x)), segnalazioni_url: config.segnalazioniUrl, casella: config.mailbox });
}));

// ---------- Membri ----------
const membroSchema = z.object({ cognome: z.string().min(1).max(80), nome: z.string().min(1).max(80), tipo: z.enum(['INTERNO', 'ESTERNO']), carica: z.enum(['PRESIDENTE', 'MEMBRO']).default('MEMBRO'),
  email: z.string().email().max(160).nullable().optional().or(z.literal('')), telefono: testo(40), qualifica: testo(200), profilo: testo(6000), person_id: idOpz,
  nominato_il: iso.nullable().optional().or(z.literal('')), scadenza: iso.nullable().optional().or(z.literal('')), attivo: z.boolean().default(true), cessato_il: iso.nullable().optional().or(z.literal('')) });
const accessoMembro = async (m) => ((m.email || m.person_id) ? coreOne(`SELECT u.id, u.email, u.status, (SELECT profile FROM grants g WHERE g.user_id=u.id AND g.module_key='odv') AS profilo FROM users u
  WHERE lower(u.email)=lower($1) OR ($2::int IS NOT NULL AND u.person_id=$2) ORDER BY (lower(u.email)=lower($1)) DESC, (u.status='ACTIVE') DESC LIMIT 1`, [m.email || '', m.person_id || null]) : null);
// Collegamento all'anagrafica unica (v0.99.51, CEO 03/12/2026: "ha già un profilo, è già tra gli utenti, è membro interno: collega le
// schede"). La scheda del membro si aggancia alla persona (per email, altrimenti per cognome e nome se la persona è una sola) e ne
// prende email, telefono e qualifica dove mancano. Il membro interno che ha già un utente riceve il profilo Membro senza altri passaggi.
async function collegaAnagrafica(req, m) {
  const c = await contesto(req);
  if (!m.person_id) {
    let p = m.email ? await coreMany(`SELECT id FROM people WHERE lower(email)=lower($1) OR id IN (SELECT person_id FROM users WHERE lower(email)=lower($1) AND person_id IS NOT NULL)`, [m.email]) : [];
    if (p.length !== 1) p = await coreMany(`SELECT id FROM people WHERE status='ATTIVO' AND lower(btrim(last_name))=lower(btrim($1)) AND lower(btrim(first_name))=lower(btrim($2))`, [m.cognome, m.nome]);
    if (p.length === 1) { m.person_id = p[0].id; await q('UPDATE membri SET person_id=$2, updated_at=now() WHERE id=$1', [m.id, m.person_id]); await allineaPartecipanti(m.id); await registra(req, 'MEMBRO_COLLEGATO_ANAGRAFICA', 'membro', m.id, { persona: m.person_id }); }
  }
  if (!m.person_id) return null;
  const p = await coreOne(`SELECT p.id, p.email, p.phone, p.job_title, p.kind, p.status, s.name AS sede, (SELECT u.email FROM users u WHERE u.person_id=p.id AND u.status='ACTIVE' ORDER BY u.id LIMIT 1) AS email_utente FROM people p LEFT JOIN sites s ON s.id=p.site_id WHERE p.id=$1`, [m.person_id]);
  if (!p) return null;
  const nuovi = { email: m.email || p.email_utente || p.email || null, telefono: m.telefono || p.phone || null, qualifica: m.qualifica || p.job_title || null };
  if (nuovi.email !== m.email || nuovi.telefono !== m.telefono || nuovi.qualifica !== m.qualifica) { await q('UPDATE membri SET email=$2, telefono=$3, qualifica=$4, updated_at=now() WHERE id=$1', [m.id, nuovi.email ? String(nuovi.email).toLowerCase() : null, nuovi.telefono, nuovi.qualifica]); await allineaPartecipanti(m.id); Object.assign(m, nuovi); }
  const u = await accessoMembro(m);
  if (u && u.status === 'ACTIVE' && u.profilo !== 'MEMBRO' && m.tipo === 'INTERNO' && m.attivo && c.adminSuite) {
    if (u.profilo) await coreQ(`UPDATE grants SET profile='MEMBRO', proposed=FALSE, updated_at=now() WHERE user_id=$1 AND module_key='odv'`, [u.id]); else await coreQ(`INSERT INTO grants (user_id, module_key, profile, created_by) VALUES ($1,'odv','MEMBRO',$2)`, [u.id, c.suiteUserId]);
    await registra(req, 'MEMBRO_ACCESSO', 'membro', m.id, { creato: false, automatico: true });
  }
  return { person_id: p.id, sede: p.sede, qualifica: p.job_title, rapporto: p.kind };
}
r.get('/membri', ah(async (req, res) => {
  const rows = await many(`SELECT ${COLS_MEMBRO} FROM membri ORDER BY attivo DESC, (carica='PRESIDENTE') DESC, cognome, nome`);
  for (const m of rows) { m.anagrafica = await collegaAnagrafica(req, m).catch((e) => { console.warn('[odv] collegamento anagrafica:', e.message); return null; }); const u = await accessoMembro(m); m.accesso = u ? { utente: true, attivo: u.status === 'ACTIVE', profilo: u.profilo || null } : { utente: false }; }
  res.json(rows);
}));
// I componenti tra i partecipanti delle riunioni seguono la scheda (email, nome, carica) finché il verbale non è approvato (v0.99.54).
const allineaPartecipanti = (membroId) => q(`UPDATE partecipanti p SET email = m.email, cognome = m.cognome, nome = m.nome, person_id = m.person_id,
       ruolo = CASE WHEN m.carica = 'PRESIDENTE' THEN 'Presidente' WHEN m.tipo = 'INTERNO' THEN 'Membro interno' ELSE 'Membro' END
  FROM membri m
 WHERE p.tipo = 'MEMBRO' AND p.membro_id = m.id
   AND NOT EXISTS (SELECT 1 FROM verbali v WHERE v.riunione_id = p.riunione_id AND v.stato = 'APPROVATO')
   AND m.id = $1`, [membroId]);
const salvaMembro = async (req, id) => {
  const d = parse(membroSchema, req.body); const v = (x) => (x === '' || x == null ? null : x);
  const email = v(d.email) ? String(d.email).toLowerCase() : null;
  if (d.carica === 'PRESIDENTE' && d.attivo && await one('SELECT 1 FROM membri WHERE carica=$1 AND attivo AND id IS DISTINCT FROM $2', ['PRESIDENTE', id])) throw bad('C\'è già un Presidente in carica: cambia prima la sua carica');
  const vals = [d.cognome.trim(), d.nome.trim(), d.tipo, d.carica, email, v(d.telefono), v(d.qualifica), v(d.profilo), d.person_id ?? null, v(d.nominato_il), v(d.scadenza), d.attivo, v(d.cessato_il)];
  const row = id ? await one(`UPDATE membri SET cognome=$1, nome=$2, tipo=$3, carica=$4, email=$5, telefono=$6, qualifica=$7, profilo=$8, person_id=$9, nominato_il=$10, scadenza=$11, attivo=$12, cessato_il=$13, updated_at=now() WHERE id=$14 RETURNING id`, [...vals, id])
    : await one(`INSERT INTO membri (cognome, nome, tipo, carica, email, telefono, qualifica, profilo, person_id, nominato_il, scadenza, attivo, cessato_il) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, vals);
  if (!row) throw notFound();
  await allineaPartecipanti(row.id);
  await registra(req, id ? 'MEMBRO_MODIFICATO' : 'MEMBRO_AGGIUNTO', 'membro', row.id, { nome: `${d.nome} ${d.cognome}`, carica: d.carica, attivo: d.attivo });
  return row;
};
r.post('/membri', direzione, ah(async (req, res) => res.status(201).json(await salvaMembro(req, null))));
r.put('/membri/:id', direzione, ah(async (req, res) => res.json(await salvaMembro(req, Number(req.params.id)))));
r.post('/membri/:id/cv', upload.single('file'), ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id);
  if (!c.direzione && c.membro?.id !== id) throw forbidden('Il CV lo carica il membro stesso o la Direzione');
  if (!req.file) throw bad('File mancante');
  const row = await one('UPDATE membri SET cv=$2, cv_nome=$3, cv_mime=$4, cv_at=now(), updated_at=now() WHERE id=$1 RETURNING id', [id, req.file.buffer, req.file.originalname, req.file.mimetype]);
  if (!row) throw notFound(); await registra(req, 'MEMBRO_CV', 'membro', id, { file: req.file.originalname }); res.json({ ok: true });
}));
r.get('/membri/:id/cv', ah(async (req, res) => { const m = await one('SELECT cv, cv_nome, cv_mime FROM membri WHERE id=$1', [Number(req.params.id)]); if (!m?.cv) throw notFound('CV non caricato'); invia(res, m.cv, m.cv_mime || 'application/octet-stream', m.cv_nome || 'cv'); }));
// Accesso alla Suite del membro (CEO: "ai membri esterni crea l'utente con il ruolo"): se l'utente esiste gli si assegna il profilo MEMBRO;
// se non esiste (membro esterno) si crea la persona in anagrafica e l'utente con il profilo MEMBRO; l'invito parte dalla Suite.
r.post('/membri/:id/accesso', direzione, ah(async (req, res) => {
  const c = await contesto(req); if (!c.adminSuite) throw forbidden('Gli accessi li crea un amministratore della Suite');
  const m = await one(`SELECT ${COLS_MEMBRO} FROM membri WHERE id=$1`, [Number(req.params.id)]);
  if (!m) throw notFound(); if (!m.email) throw bad('Inserisci prima l\'email del membro');
  const u = await accessoMembro(m);
  let esito;
  if (u) {
    const g = await coreOne(`SELECT id, profile FROM grants WHERE user_id=$1 AND module_key='odv'`, [u.id]);
    if (g) await coreQ(`UPDATE grants SET profile='MEMBRO', proposed=FALSE, updated_at=now() WHERE id=$1`, [g.id]); else await coreQ(`INSERT INTO grants (user_id, module_key, profile, created_by) VALUES ($1,'odv','MEMBRO',$2)`, [u.id, c.suiteUserId]);
    esito = { creato: false, messaggio: `${nomeMembro(m)} ha già un accesso alla Suite: gli è stato assegnato il profilo Membro dell'Organismo di Vigilanza` };
  } else {
    let p = await coreOne('SELECT id FROM people WHERE lower(email)=lower($1)', [m.email]);
    if (!p) p = await coreOne(`INSERT INTO people (kind, status, last_name, first_name, email) VALUES ($1,'ATTIVO',$2,$3,$4) RETURNING id`, [m.tipo === 'ESTERNO' ? 'ESTERNO' : 'DIPENDENTE', m.cognome, m.nome, m.email]);
    await q('UPDATE membri SET person_id=$2 WHERE id=$1', [m.id, p.id]);
    const { createUserAccount } = await import('../../routes/users.js');
    const out = await createUserAccount(req, { email: m.email, full_name: `${m.cognome} ${m.nome}`, first_name: m.nome, last_name: m.cognome, level: 'USER', grants: [{ module_key: 'odv', profile: 'MEMBRO' }], send_invite: true });
    esito = { creato: true, messaggio: `Accesso creato per ${nomeMembro(m)} con il profilo Membro dell'Organismo di Vigilanza`, invitato: out?.invited ?? null, password_provvisoria: out?.temporaryPassword ?? null };
  }
  await registra(req, 'MEMBRO_ACCESSO', 'membro', m.id, { creato: esito.creato }); res.json(esito);
}));

// ---------- Documenti (Modello 231, Codice etico, Regolamento ODV, atti di nomina) ----------
const KIND_DOC = ['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV', 'NOMINA', 'ALTRO'];
r.get('/documenti', ah(async (_req, res) => res.json(await many(`SELECT id, kind, titolo, revisione, data_doc::text AS data_doc, approvato_da, note, nome, mime, bytes, corrente, caricato_da, created_at FROM documenti ORDER BY kind, corrente DESC, created_at DESC`))));
r.post('/documenti', upload.single('file'), ah(async (req, res) => {
  const c = await contesto(req); if (!req.file) throw bad('File mancante');
  const d = parse(z.object({ kind: z.enum(KIND_DOC), titolo: z.string().min(2).max(200), revisione: testo(40), data_doc: iso.nullable().optional().or(z.literal('')), approvato_da: testo(200), note: testo(1000) }), req.body);
  const unico = ['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV'].includes(d.kind);
  const row = await tx(async (cl) => {
    if (unico) await cl.query('UPDATE documenti SET corrente=false WHERE kind=$1 AND corrente', [d.kind]);   // la revisione precedente resta in archivio
    return (await cl.query(`INSERT INTO documenti (kind, titolo, revisione, data_doc, approvato_da, note, file, nome, mime, bytes, sha256, caricato_da) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [d.kind, d.titolo.trim(), d.revisione || null, d.data_doc || null, d.approvato_da || null, d.note || null, req.file.buffer, req.file.originalname, req.file.mimetype, req.file.size, crypto.createHash('sha256').update(req.file.buffer).digest('hex'), c.nome])).rows[0];
  });
  await registra(req, 'DOCUMENTO_CARICATO', 'documento', row.id, { kind: d.kind, titolo: d.titolo, revisione: d.revisione || null, file: req.file.originalname }); res.status(201).json(row);
}));
r.get('/documenti/:id/file', ah(async (req, res) => { const d = await one('SELECT file, nome, mime FROM documenti WHERE id=$1', [Number(req.params.id)]); if (!d) throw notFound(); invia(res, d.file, d.mime || 'application/octet-stream', d.nome); }));
// Correzione dei dati di un documento già caricato (titolo, revisione, data, approvazione, note), senza ricaricare il file (v0.99.60).
// Resta nel registro chi ha cambiato cosa.
r.put('/documenti/:id', direzione, ah(async (req, res) => {
  const id = Number(req.params.id);
  const d = parse(z.object({ titolo: z.string().min(2).max(200), revisione: testo(40), data_doc: iso.nullable().optional().or(z.literal('')), approvato_da: testo(200), note: testo(1000) }), req.body);
  const prima = await one('SELECT titolo, revisione, data_doc::text AS data_doc, approvato_da, note FROM documenti WHERE id=$1', [id]); if (!prima) throw notFound();
  const dopo = { titolo: d.titolo.trim(), revisione: d.revisione || null, data_doc: d.data_doc || null, approvato_da: d.approvato_da || null, note: d.note || null };
  await q('UPDATE documenti SET titolo=$2, revisione=$3, data_doc=$4, approvato_da=$5, note=$6 WHERE id=$1', [id, dopo.titolo, dopo.revisione, dopo.data_doc, dopo.approvato_da, dopo.note]);
  const cambi = Object.fromEntries(Object.keys(dopo).filter((k) => (prima[k] || null) !== dopo[k]).map((k) => [k, { da: prima[k] || null, a: dopo[k] }]));
  await registra(req, 'DOCUMENTO_DATI_MODIFICATI', 'documento', id, cambi);
  res.json({ id, cambi });
}));
r.delete('/documenti/:id', direzione, ah(async (req, res) => {
  const d = await one('SELECT id, kind, titolo, corrente FROM documenti WHERE id=$1', [Number(req.params.id)]); if (!d) throw notFound();
  if (d.corrente && ['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV'].includes(d.kind)) throw bad('La revisione in vigore non si elimina: carica la nuova revisione, questa passa in archivio');
  await q('DELETE FROM documenti WHERE id=$1', [d.id]); await registra(req, 'DOCUMENTO_ELIMINATO', 'documento', d.id, { titolo: d.titolo }); res.json({ ok: true });
}));

// ---------- Persone dell'anagrafica (audizioni di personale interno) ----------
r.get('/persone', ah(async (req, res) => {
  const t = `%${String(req.query.q || '').trim().toLowerCase()}%`;
  res.json(await coreMany(`SELECT p.id, p.last_name AS cognome, p.first_name AS nome, p.email, p.kind, s.name AS sede FROM people p LEFT JOIN sites s ON s.id = p.site_id
    WHERE p.status = 'ATTIVO' AND p.kind <> 'ESTERNO' AND (lower(p.last_name || ' ' || p.first_name) LIKE $1 OR lower(p.first_name || ' ' || p.last_name) LIKE $1) ORDER BY p.last_name, p.first_name LIMIT 40`, [t]));
}));

// ---------- Riunioni ----------
const riunioneSchema = z.object({ data: iso, ora_inizio: ora, ora_fine: ora.nullable().optional().or(z.literal('')), luogo: testo(200), modalita: z.enum(['PRESENZA', 'REMOTO', 'MISTA']).default('PRESENZA'), collegamento: testo(400),
  tipo: z.enum(['ORDINARIA', 'STRAORDINARIA']).default('ORDINARIA'), note: testo(3000), odg: z.array(z.object({ titolo: z.string().min(1).max(300), relatore: z.string().max(120).nullable().optional() })).max(40).default([]) });
const COLS_R = `id, anno, numero, data::text AS data, ora_inizio, ora_fine, luogo, modalita, collegamento, tipo, odg, note, stato, convocata_at, convocata_da, convocazione_destinatari, ora_inizio_effettiva, ora_fine_effettiva, (convocazione_pdf IS NOT NULL) AS ha_convocazione_pdf, (convocazione_docx IS NOT NULL) AS ha_convocazione, created_by, created_at`;
const caricaTesto = (m) => (m.carica === 'PRESIDENTE' ? 'Presidente' : m.tipo === 'INTERNO' ? 'Membro interno' : 'Membro');
async function riunioneCompleta(id, c) {
  const x = await one(`SELECT ${COLS_R} FROM riunioni WHERE id=$1`, [id]); if (!x) throw notFound('Riunione non trovata');
  let p = await many(`SELECT id, tipo, membro_id, person_id, cognome, nome, ruolo, email, documento_tipo, documento_numero, invitato, presente, collegato, nota FROM partecipanti WHERE riunione_id=$1 ORDER BY (tipo='MEMBRO') DESC, id`, [id]);
  // la Direzione vede convocati e invitati, non le presenze né i documenti delle persone audite
  if (!c.redige) p = p.filter((y) => y.tipo === 'MEMBRO' || y.invitato).map((y) => ({ ...y, presente: null, collegato: false, nota: null, documento_tipo: null, documento_numero: null }));
  const v = await one('SELECT id, stato, numero, anno FROM verbali WHERE riunione_id=$1', [id]);
  return { ...x, partecipanti: p, verbale: v && (c.redige || (c.leggeVerbaliApprovati && v.stato === 'APPROVATO')) ? v : (v ? { stato: v.stato } : null), riservato: !c.redige };
}
const gestisceRiunioni = async (req, _res, next) => { try { const c = await contesto(req); (c.isMembro || c.titolare) ? next() : next(forbidden('Le riunioni le gestiscono i membri dell\'Organismo di Vigilanza')); } catch (e) { next(e); } };
r.get('/riunioni', ah(async (req, res) => {
  const anno = Number(req.query.anno) || Number(oggi().slice(0, 4));
  res.json(await many(`SELECT r.id, r.anno, r.numero, r.data::text AS data, r.ora_inizio, r.ora_fine, r.luogo, r.modalita, r.tipo, r.stato, jsonb_array_length(r.odg) AS punti, r.convocata_at, v.stato AS verbale_stato, v.id AS verbale_id
    FROM riunioni r LEFT JOIN verbali v ON v.riunione_id = r.id WHERE r.data BETWEEN make_date($1,1,1) - 31 AND make_date($1,12,31) + 31 ORDER BY r.data, r.ora_inizio`, [anno]));
}));
r.get('/riunioni/:id', ah(async (req, res) => res.json(await riunioneCompleta(Number(req.params.id), await contesto(req)))));
r.post('/riunioni', gestisceRiunioni, ah(async (req, res) => {
  const c = await contesto(req); const d = parse(riunioneSchema, req.body); const anno = Number(d.data.slice(0, 4));
  const id = await tx(async (cl) => {
    const numero = (await cl.query('SELECT coalesce(max(numero),0)+1 AS n FROM riunioni WHERE anno=$1', [anno])).rows[0].n;
    const row = (await cl.query(`INSERT INTO riunioni (anno, numero, data, ora_inizio, ora_fine, luogo, modalita, collegamento, tipo, note, odg, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [anno, numero, d.data, d.ora_inizio, d.ora_fine || null, d.luogo || null, d.modalita, d.collegamento || null, d.tipo, d.note || null, JSON.stringify(d.odg), c.nome])).rows[0];
    // i membri in carica sono convocati di diritto
    for (const m of (await cl.query(`SELECT id, cognome, nome, email, person_id, carica, tipo FROM membri WHERE attivo ORDER BY (carica='PRESIDENTE') DESC, id`)).rows)
      await cl.query(`INSERT INTO partecipanti (riunione_id, tipo, membro_id, person_id, cognome, nome, ruolo, email, invitato) VALUES ($1,'MEMBRO',$2,$3,$4,$5,$6,$7,true)`, [row.id, m.id, m.person_id, m.cognome, m.nome, caricaTesto(m), m.email]);
    return row.id;
  });
  await registra(req, 'RIUNIONE_CREATA', 'riunione', id, { data: d.data }); res.status(201).json(await riunioneCompleta(id, c));
}));
r.put('/riunioni/:id', gestisceRiunioni, ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id); const d = parse(riunioneSchema, req.body);
  const x = await one('SELECT stato, anno FROM riunioni WHERE id=$1', [id]); if (!x) throw notFound();
  if (await one(`SELECT 1 FROM verbali WHERE riunione_id=$1 AND stato <> 'BOZZA'`, [id])) throw bad('Il verbale è già stato chiuso: la riunione non si modifica più');
  if (Number(d.data.slice(0, 4)) !== x.anno) throw bad('La riunione non si sposta in un altro anno: annullala e creane una nuova');
  await q(`UPDATE riunioni SET data=$2, ora_inizio=$3, ora_fine=$4, luogo=$5, modalita=$6, collegamento=$7, tipo=$8, note=$9, odg=$10, updated_at=now() WHERE id=$1`, [id, d.data, d.ora_inizio, d.ora_fine || null, d.luogo || null, d.modalita, d.collegamento || null, d.tipo, d.note || null, JSON.stringify(d.odg)]);
  // verbale ancora in bozza: i punti seguono l'ordine del giorno (quelli già scritti restano, i nuovi si aggiungono, quelli tolti e vuoti spariscono)
  const vb = await one(`SELECT id, contenuto FROM verbali WHERE riunione_id=$1 AND stato='BOZZA'`, [id]);
  if (vb) { const vecchi = vb.contenuto?.punti || []; const punti = d.odg.map((o) => { const g = vecchi.find((x) => x.titolo === o.titolo); return g ? { ...g, relatore: o.relatore || '' } : { titolo: o.titolo, relatore: o.relatore || '', discussione: '', decisioni: '' }; });
    for (const x of vecchi) if (!punti.some((y) => y.titolo === x.titolo) && (String(x.discussione || '').trim() || String(x.decisioni || '').trim())) punti.push(x);
    await q('UPDATE verbali SET contenuto=$2, updated_at=now() WHERE id=$1', [vb.id, JSON.stringify({ ...vb.contenuto, punti })]); }
  await registra(req, 'RIUNIONE_MODIFICATA', 'riunione', id); res.json(await riunioneCompleta(id, c));
}));
r.post('/riunioni/:id/stato', gestisceRiunioni, ah(async (req, res) => {
  const id = Number(req.params.id); const d = parse(z.object({ stato: z.enum(['PIANIFICATA', 'SVOLTA', 'ANNULLATA']), ora_inizio_effettiva: ora.nullable().optional().or(z.literal('')), ora_fine_effettiva: ora.nullable().optional().or(z.literal('')) }), req.body);
  if (d.stato === 'SVOLTA' && !(await contesto(req)).isMembro) throw forbidden('Lo svolgimento lo registrano i membri');
  if (d.stato === 'ANNULLATA' && await one('SELECT 1 FROM verbali WHERE riunione_id=$1', [id])) throw bad('La riunione ha un verbale: non si annulla');
  const row = await one('UPDATE riunioni SET stato=$2, ora_inizio_effettiva=coalesce($3, ora_inizio_effettiva), ora_fine_effettiva=coalesce($4, ora_fine_effettiva), updated_at=now() WHERE id=$1 RETURNING id', [id, d.stato, d.ora_inizio_effettiva || null, d.ora_fine_effettiva || null]);
  if (!row) throw notFound(); await registra(req, `RIUNIONE_${d.stato}`, 'riunione', id); res.json(await riunioneCompleta(id, await contesto(req)));
}));
// Invitati e persone audite: personale interno dall'elenco dell'anagrafica; esterni con cognome, nome e documento di identità
const partSchema = z.object({ tipo: z.enum(['INTERNO', 'ESTERNO']), person_id: idOpz, cognome: z.string().max(80).optional(), nome: z.string().max(80).optional(), ruolo: testo(200), email: z.string().email().max(160).nullable().optional().or(z.literal('')),
  documento_tipo: testo(60), documento_numero: testo(60), invitato: z.boolean().default(true) });
r.post('/riunioni/:id/partecipanti', gestisceRiunioni, ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id); const d = parse(partSchema, req.body);
  if (!(await one('SELECT 1 FROM riunioni WHERE id=$1', [id]))) throw notFound();
  let cognome = (d.cognome || '').trim(), nome = (d.nome || '').trim(), email = d.email || null, ruolo = d.ruolo || null;
  if (d.tipo === 'INTERNO') {
    const p = d.person_id ? await coreOne(`SELECT p.id, p.last_name, p.first_name, p.email FROM people p WHERE p.id=$1 AND p.status='ATTIVO'`, [d.person_id]) : null;
    if (!p) throw bad('Scegli la persona dall\'elenco del personale');
    if (await one('SELECT 1 FROM partecipanti WHERE riunione_id=$1 AND person_id=$2', [id, p.id])) throw bad('La persona è già tra i partecipanti');
    cognome = p.last_name; nome = p.first_name; email = email || p.email;
  } else if (!cognome || !nome) throw bad('Per una persona esterna servono cognome e nome');
  const row = await one(`INSERT INTO partecipanti (riunione_id, tipo, person_id, cognome, nome, ruolo, email, documento_tipo, documento_numero, invitato) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [id, d.tipo, d.tipo === 'INTERNO' ? d.person_id : null, cognome, nome, ruolo, email, c.redige ? d.documento_tipo || null : null, c.redige ? d.documento_numero || null : null, d.invitato]);
  await registra(req, 'PARTECIPANTE_AGGIUNTO', 'riunione', id, { tipo: d.tipo, nome: `${nome} ${cognome}` }); res.status(201).json(row);
}));
r.delete('/riunioni/:id/partecipanti/:pid', gestisceRiunioni, ah(async (req, res) => {
  const row = await one(`DELETE FROM partecipanti WHERE id=$1 AND riunione_id=$2 AND tipo <> 'MEMBRO' RETURNING id`, [Number(req.params.pid), Number(req.params.id)]);
  if (!row) throw bad('I membri dell\'Organismo non si tolgono dalla riunione: se assenti, si registra l\'assenza'); res.json({ ok: true });
}));
// Presenze: i membri si cliccano; per gli esterni presenti serve il documento di identità
r.put('/riunioni/:id/presenze', chiRedige, ah(async (req, res) => {
  const id = Number(req.params.id);
  const d = parse(z.object({ presenze: z.array(z.object({ id: z.coerce.number().int(), presente: z.boolean().nullable(), collegato: z.boolean().optional(), nota: testo(200), documento_tipo: testo(60), documento_numero: testo(60), ruolo: testo(200) })).max(80),
    ora_inizio_effettiva: ora.nullable().optional().or(z.literal('')), ora_fine_effettiva: ora.nullable().optional().or(z.literal('')) }), req.body);
  if (await one(`SELECT 1 FROM verbali WHERE riunione_id=$1 AND stato <> 'BOZZA'`, [id])) throw bad('Il verbale è già stato chiuso: le presenze non si modificano più');
  const att = await many('SELECT id, tipo, cognome, nome, documento_numero FROM partecipanti WHERE riunione_id=$1', [id]);
  for (const x of d.presenze) {
    const p = att.find((y) => y.id === x.id); if (!p) throw bad('Partecipante non di questa riunione');
    if (p.tipo === 'ESTERNO' && x.presente === true && !String(x.documento_numero ?? p.documento_numero ?? '').trim()) throw bad(`Per ${p.nome} ${p.cognome} (esterno) indica il documento di identità`);
    await q(`UPDATE partecipanti SET presente=$2, collegato=$3, nota=$4, documento_tipo=coalesce($5, documento_tipo), documento_numero=coalesce($6, documento_numero), ruolo=coalesce($7, ruolo) WHERE id=$1`,
      [x.id, x.presente, Boolean(x.collegato) && x.presente === true, x.nota || null, x.documento_tipo || null, x.documento_numero || null, x.ruolo || null]);
  }
  await q(`UPDATE riunioni SET ora_inizio_effettiva=coalesce($2, ora_inizio_effettiva), ora_fine_effettiva=coalesce($3, ora_fine_effettiva), stato=CASE WHEN stato IN ('PIANIFICATA','CONVOCATA') AND data <= $4::date THEN 'SVOLTA' ELSE stato END, updated_at=now() WHERE id=$1`,
    [id, d.ora_inizio_effettiva || null, d.ora_fine_effettiva || null, oggi()]);
  await registra(req, 'PRESENZE_REGISTRATE', 'riunione', id, { presenti: d.presenze.filter((x) => x.presente === true).length }); res.json(await riunioneCompleta(id, await contesto(req)));
}));
// Convocazione: documento (DOCX e PDF) e email da odv@ ai membri e agli invitati con indirizzo
r.post('/riunioni/:id/convoca', gestisceRiunioni, ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id); const soloDocumento = Boolean(req.body?.solo_documento);
  const x = await one(`SELECT ${COLS_R} FROM riunioni WHERE id=$1`, [id]); if (!x) throw notFound(); if (x.stato === 'ANNULLATA') throw bad('Riunione annullata');
  if (!(x.odg || []).length && !req.body?.senza_odg) throw bad('Inserisci almeno un punto all\'ordine del giorno prima di convocare');
  const p = await many('SELECT tipo, cognome, nome, ruolo, email, invitato FROM partecipanti WHERE riunione_id=$1 ORDER BY (tipo=\'MEMBRO\') DESC, id', [id]);
  // la convocazione la firma il Presidente (CEO, 03/12/2026: "firma: Il Presidente, Enrico Scopesi"); senza Presidente indicato, il membro che convoca
  const pres = (await membriAttivi()).find((m) => m.carica === 'PRESIDENTE');
  const firmatario = pres ? { ruolo: 'Il Presidente', nome: nomeMembro(pres) } : c.membro ? { ruolo: 'Per l\'Organismo di Vigilanza', nome: nomeMembro(c.membro) } : null;
  const { docx, pdf } = await documentoConvocazione(x, p, firmatario);
  let esito = { inviata: false, destinatari: [] };
  if (!soloDocumento) {
    const dest = [...new Set(p.filter((y) => (y.tipo === 'MEMBRO' || y.invitato) && y.email).map((y) => y.email.toLowerCase()))];
    const senza = p.filter((y) => (y.tipo === 'MEMBRO' || y.invitato) && !y.email).map((y) => `${y.nome} ${y.cognome}`);
    if (!dest.length) throw bad('Nessun destinatario con indirizzo email: completa le email dei membri');
    // v0.99.55: una riunione non risulta "Convocata" se un componente dell'Organismo non può ricevere la convocazione
    const membriSenza = p.filter((y) => y.tipo === 'MEMBRO' && !y.email).map((y) => `${y.nome} ${y.cognome}`);
    if (membriSenza.length) throw bad(`Convocazione non inviata: manca l'email di ${membriSenza.join(', ')}. Completa la scheda in Componenti e riprova.`);
    const odg = (x.odg || []).map((o, i) => `<li>${esc(o.titolo)}${o.relatore ? ` <i>(relatore: ${esc(o.relatore)})</i>` : ''}</li>`).join('');
    const html = layout(`Convocazione · ${titoloRiunione(x)}`, `<p>È convocata la riunione dell'Organismo di Vigilanza di ${esc(config.societa)}.</p>
      <p><b>Data</b>: ${esc(dataEstesa(x.data))}, ore ${esc(x.ora_inizio)}<br><b>Luogo</b>: ${esc(x.luogo || 'da definire')}${x.collegamento ? `<br><b>Collegamento</b>: ${esc(x.collegamento)}` : ''}</p>
      <p><b>Ordine del giorno</b></p><ol>${odg}</ol>${x.note ? `<p>${esc(x.note)}</p>` : ''}<p>La convocazione è in allegato. Chi non può partecipare è pregato di rispondere a questa email.</p>`);
    const out = await posta({ to: dest, subject: `Convocazione Organismo di Vigilanza · ${itData(x.data)} ore ${x.ora_inizio}`, html, ref: `odv:convocazione:${id}`,
      attachments: [pdf ? { filename: `Convocazione_ODV_${x.numero}-${x.anno}.pdf`, content: pdf, contentType: 'application/pdf' } : { filename: `Convocazione_ODV_${x.numero}-${x.anno}.docx`, content: docx, contentType: DOCX }] });
    if (!out.ok) throw bad(`Convocazione non inviata da ${config.mailbox}: ${out.error || 'invio non riuscito'}`);
    esito = { inviata: true, destinatari: dest, senza_email: senza, registrata: Boolean(out.logged) };
  }
  await q(`UPDATE riunioni SET convocazione_docx=$2, convocazione_pdf=$3, convocata_at=CASE WHEN $4 THEN now() ELSE convocata_at END, convocata_da=CASE WHEN $4 THEN $5 ELSE convocata_da END,
    convocazione_destinatari=CASE WHEN $4 THEN $6 ELSE convocazione_destinatari END, stato=CASE WHEN $4 AND stato='PIANIFICATA' THEN 'CONVOCATA' ELSE stato END, updated_at=now() WHERE id=$1`, [id, docx, pdf, esito.inviata, c.nome, esito.destinatari.join(', ')]);
  await registra(req, esito.inviata ? 'CONVOCAZIONE_INVIATA' : 'CONVOCAZIONE_GENERATA', 'riunione', id, { destinatari: esito.destinatari.length });
  res.json({ ...esito, riunione: await riunioneCompleta(id, c) });
}));
r.get('/riunioni/:id/convocazione.:est', ah(async (req, res) => {
  const x = await one('SELECT numero, anno, convocazione_pdf, convocazione_docx FROM riunioni WHERE id=$1', [Number(req.params.id)]); if (!x?.convocazione_docx) throw notFound('Convocazione non ancora generata');
  if (req.params.est === 'pdf') { if (!x.convocazione_pdf) throw notFound('PDF non disponibile: scarica il DOCX'); return invia(res, x.convocazione_pdf, 'application/pdf', `Convocazione_ODV_${x.numero}-${x.anno}.pdf`); }
  invia(res, x.convocazione_docx, DOCX, `Convocazione_ODV_${x.numero}-${x.anno}.docx`, false);
}));

// ---------- Verbali ----------
const COLS_V = `v.id, v.riunione_id, v.anno, v.numero, v.stato, v.redatto_da, v.chiuso_at, v.approvato_at, v.sha256, (v.pdf IS NOT NULL) AS ha_pdf, (v.docx IS NOT NULL) AS ha_docx, v.updated_at, r.data::text AS data, r.ora_inizio, r.luogo, r.tipo`;
const firmeDi = (id) => many(`SELECT f.membro_id, f.ruolo, f.esito, f.firmato_at, f.nota, m.cognome, m.nome, m.carica FROM verbale_firme f JOIN membri m ON m.id=f.membro_id WHERE f.verbale_id=$1 ORDER BY (f.ruolo='REDATTORE') DESC, m.cognome`, [id]);
async function verbaleCompleto(id, c) {
  const v = await one(`SELECT ${COLS_V}, v.contenuto FROM verbali v JOIN riunioni r ON r.id=v.riunione_id WHERE v.id=$1`, [id]); if (!v) throw notFound('Verbale non trovato');
  if (!c.redige && !(c.leggeVerbaliApprovati && v.stato === 'APPROVATO')) throw forbidden('Il verbale è riservato ai membri dell\'Organismo di Vigilanza');
  return { ...v, firme: await firmeDi(id), sola_lettura: !c.redige };
}
async function rigenera(id) {
  const v = await one('SELECT * FROM verbali WHERE id=$1', [id]);
  const x = await one(`SELECT ${COLS_R} FROM riunioni WHERE id=$1`, [v.riunione_id]);
  const p = await many('SELECT * FROM partecipanti WHERE riunione_id=$1 ORDER BY (tipo=\'MEMBRO\') DESC, id', [v.riunione_id]);
  const membri = await many(`SELECT ${COLS_MEMBRO} FROM membri ORDER BY (carica='PRESIDENTE') DESC, cognome`);
  const { docx, pdf } = await documentoVerbale(x, p, v, membri, await firmeDi(id));
  await q('UPDATE verbali SET docx=$2, pdf=$3, sha256=$4, updated_at=now() WHERE id=$1', [id, docx, pdf, crypto.createHash('sha256').update(pdf || docx).digest('hex')]);
  return { docx, pdf, riunione: x, verbale: v };
}
r.get('/verbali', ah(async (req, res) => {
  const c = await contesto(req);
  if (!c.leggeVerbaliApprovati) return res.json({ riservato: true, verbali: [] });
  const rows = await many(`SELECT ${COLS_V}, (SELECT count(*)::int FROM verbale_firme f WHERE f.verbale_id=v.id AND f.firmato_at IS NOT NULL AND f.esito='APPROVATO') AS firme, (SELECT count(*)::int FROM verbale_firme f WHERE f.verbale_id=v.id) AS firme_attese
    FROM verbali v JOIN riunioni r ON r.id=v.riunione_id ${c.redige ? '' : `WHERE v.stato='APPROVATO'`} ORDER BY r.data DESC, v.numero DESC`);
  // per i membri: le riunioni svolte o di oggi che non hanno ancora un verbale
  const senza = c.redige ? await many(`SELECT r.id, r.anno, r.numero, r.data::text AS data, r.ora_inizio, r.stato FROM riunioni r WHERE r.stato <> 'ANNULLATA' AND r.data <= $1::date AND NOT EXISTS (SELECT 1 FROM verbali v WHERE v.riunione_id=r.id) ORDER BY r.data DESC`, [oggi()]) : [];
  res.json({ riservato: false, solo_approvati: !c.redige, verbali: rows, senza_verbale: senza, bozza_ai: bozzaDisponibile() });
}));
r.get('/verbali/:id', ah(async (req, res) => res.json(await verbaleCompleto(Number(req.params.id), await contesto(req)))));
r.post('/riunioni/:id/verbale', chiRedige, ah(async (req, res) => {
  const c = await contesto(req); const rid = Number(req.params.id);
  const x = await one(`SELECT ${COLS_R} FROM riunioni WHERE id=$1`, [rid]); if (!x) throw notFound(); if (x.stato === 'ANNULLATA') throw bad('Riunione annullata');
  const gia = await one('SELECT id FROM verbali WHERE riunione_id=$1', [rid]); if (gia) return res.json(await verbaleCompleto(gia.id, c));
  const row = await one('INSERT INTO verbali (riunione_id, anno, numero, contenuto, redatto_da) VALUES ($1,$2,$3,$4,$5) RETURNING id', [rid, x.anno, x.numero, JSON.stringify(contenutoIniziale(x)), c.membro?.id || null]);
  await registra(req, 'VERBALE_CREATO', 'verbale', row.id); res.status(201).json(await verbaleCompleto(row.id, c));
}));
const contenutoSchema = z.object({ premessa: z.string().max(8000).default(''), varie: z.string().max(8000).default(''), chiusura: z.string().max(4000).default(''),
  punti: z.array(z.object({ titolo: z.string().min(1).max(300), relatore: z.string().max(120).default(''), discussione: z.string().max(20000).default(''), decisioni: z.string().max(10000).default('') })).max(40) });
r.put('/verbali/:id', chiRedige, ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id); const d = parse(contenutoSchema, req.body?.contenuto);
  const v = await one('SELECT stato FROM verbali WHERE id=$1', [id]); if (!v) throw notFound(); if (v.stato !== 'BOZZA') throw bad('Il verbale è chiuso: non si modifica più');
  await q('UPDATE verbali SET contenuto=$2, redatto_da=coalesce(redatto_da, $3), updated_at=now() WHERE id=$1', [id, JSON.stringify(d), c.membro?.id || null]);
  res.json(await verbaleCompleto(id, c));
}));
// Bozza con Claude: dagli appunti del redattore, un testo per ogni punto dell'ordine del giorno. Riempie i campi vuoti; non salva nulla
// di definitivo (resta una bozza da rileggere) e non scrive ciò che gli appunti non dicono.
r.post('/verbali/:id/bozza-ai', chiRedige, ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id);
  const d = parse(z.object({ appunti: z.string().max(30000).default(''), sovrascrivi: z.boolean().default(false), contenuto: contenutoSchema.optional() }), req.body);
  if (!bozzaDisponibile()) throw bad('La bozza automatica non è disponibile: la chiave Anthropic non è configurata (Amministrazione > Impostazioni > Claude)');
  const v = await one('SELECT * FROM verbali WHERE id=$1', [id]); if (!v) throw notFound(); if (v.stato !== 'BOZZA') throw bad('Il verbale è chiuso: non si modifica più');
  const x = await one(`SELECT ${COLS_R} FROM riunioni WHERE id=$1`, [v.riunione_id]);
  const p = await many('SELECT tipo, cognome, nome, ruolo, presente FROM partecipanti WHERE riunione_id=$1 ORDER BY id', [v.riunione_id]);
  const bozza = await generaBozza({ riunione: x, partecipanti: p, appunti: d.appunti, userId: c.suiteUserId });
  const out = applicaBozza(d.contenuto || v.contenuto, bozza, { sovrascrivi: d.sovrascrivi });
  await q('UPDATE verbali SET contenuto=$2, redatto_da=coalesce(redatto_da, $3), updated_at=now() WHERE id=$1', [id, JSON.stringify(out.contenuto), c.membro?.id || null]);
  await registra(req, 'VERBALE_BOZZA_AI', 'verbale', id, { riempiti: out.riempiti, saltati: out.saltati, segnaposti: out.segnaposti });
  res.json({ ...(await verbaleCompleto(id, c)), bozza: { riempiti: out.riempiti, saltati: out.saltati, segnaposti: out.segnaposti } });
}));
r.get('/verbali/:id/file.:est', ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id); const m = await verbaleCompleto(id, c);
  let v = await one('SELECT docx, pdf, numero, anno, stato FROM verbali WHERE id=$1', [id]);
  if (m.stato === 'BOZZA' || !v.docx) { const g = await rigenera(id); v = { ...v, docx: g.docx, pdf: g.pdf }; }   // l'anteprima della bozza si rigenera a ogni apertura
  const nome = `Verbale_ODV_${v.numero}-${v.anno}${v.stato === 'BOZZA' ? '_bozza' : ''}`;
  if (req.params.est === 'pdf') { if (!v.pdf) throw notFound('PDF non disponibile: scarica il DOCX'); return invia(res, v.pdf, 'application/pdf', `${nome}.pdf`); }
  invia(res, v.docx, DOCX, `${nome}.docx`, false);
}));
// Chiusura: il redattore firma (giorno e ora) e il verbale va in approvazione agli altri membri, con email da odv@
r.post('/verbali/:id/chiudi', soloMembri, ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id); if (!c.membro) throw forbidden('Il verbale lo chiude un membro dell\'Organismo con la propria utenza');
  const v = await one('SELECT * FROM verbali WHERE id=$1', [id]); if (!v) throw notFound(); if (v.stato !== 'BOZZA') throw bad('Il verbale è già stato chiuso');
  const punti = v.contenuto?.punti || []; const vuoti = punti.filter((x) => !String(x.discussione || '').trim()).map((x) => x.titolo);
  if (vuoti.length) throw bad(`Manca la discussione di: ${vuoti.join('; ')}`);
  const daCompletare = [...punti.filter((x) => SEGNAPOSTO.test(`${x.discussione} ${x.decisioni}`)).map((x) => x.titolo), ...(SEGNAPOSTO.test(`${v.contenuto?.premessa || ''} ${v.contenuto?.varie || ''}`) ? ['premessa o varie'] : [])];
  if (daCompletare.length) throw bad(`Nel verbale restano parti "[da completare" della bozza: ${daCompletare.join('; ')}`);
  const pres = await many(`SELECT presente FROM partecipanti WHERE riunione_id=$1 AND tipo='MEMBRO'`, [v.riunione_id]);
  if (pres.some((x) => x.presente == null)) throw bad('Registra prima le presenze dei membri nella riunione');
  const altri = (await membriAttivi()).filter((m) => m.id !== c.membro.id);
  await tx(async (cl) => {
    await cl.query(`UPDATE verbali SET stato=$2, redatto_da=$3, chiuso_at=now(), approvato_at=CASE WHEN $2='APPROVATO' THEN now() ELSE NULL END, updated_at=now() WHERE id=$1`, [id, altri.length ? 'IN_APPROVAZIONE' : 'APPROVATO', c.membro.id]);
    await cl.query('DELETE FROM verbale_firme WHERE verbale_id=$1', [id]);
    await cl.query(`INSERT INTO verbale_firme (verbale_id, membro_id, ruolo, esito, firmato_at) VALUES ($1,$2,'REDATTORE','APPROVATO',now())`, [id, c.membro.id]);
    for (const m of altri) await cl.query(`INSERT INTO verbale_firme (verbale_id, membro_id, ruolo) VALUES ($1,$2,'APPROVATORE')`, [id, m.id]);
    await cl.query(`UPDATE riunioni SET stato='SVOLTA' WHERE id=$1 AND stato IN ('PIANIFICATA','CONVOCATA')`, [v.riunione_id]);
  });
  const g = await rigenera(id);
  const dest = altri.filter((m) => m.email).map((m) => m.email);
  let mail = { ok: false, skipped: true };
  if (dest.length) mail = await posta({ to: dest, subject: `Verbale n. ${v.numero}/${v.anno} dell'Organismo di Vigilanza: da approvare`, ref: `odv:verbale:${id}`,
    html: layout(`Verbale n. ${v.numero}/${v.anno} da approvare`, `<p>${esc(nomeMembro(c.membro))} ha chiuso e firmato il verbale della riunione del ${esc(itData(g.riunione.data))} (${esc(itDataOra(new Date()))}).</p>
      <p>Il verbale è in allegato. Per approvarlo, o per chiedere una modifica, apri la Suite: <a href="${config.baseUrl}/verbali/${id}">${config.baseUrl}/verbali/${id}</a>. L'approvazione registra il giorno e l'ora.</p>`),
    attachments: [g.pdf ? { filename: `Verbale_ODV_${v.numero}-${v.anno}.pdf`, content: g.pdf, contentType: 'application/pdf' } : { filename: `Verbale_ODV_${v.numero}-${v.anno}.docx`, content: g.docx, contentType: DOCX }] });
  await registra(req, 'VERBALE_CHIUSO', 'verbale', id, { in_approvazione_a: altri.map(nomeMembro), email: Boolean(mail.ok) });
  res.json({ ...(await verbaleCompleto(id, c)), email: { inviata: Boolean(mail.ok), destinatari: dest, senza_email: altri.filter((m) => !m.email).map(nomeMembro), errore: mail.ok ? null : mail.error || null } });
}));
// Approvazione (o richiesta di modifica) di un altro membro: giorno e ora registrati. Con una richiesta di modifica il verbale torna in bozza.
r.post('/verbali/:id/approva', soloMembri, ah(async (req, res) => {
  const c = await contesto(req); const id = Number(req.params.id); if (!c.membro) throw forbidden('Approva un membro dell\'Organismo con la propria utenza');
  const d = parse(z.object({ esito: z.enum(['APPROVATO', 'RESPINTO']), nota: testo(2000) }), req.body);
  const v = await one('SELECT * FROM verbali WHERE id=$1', [id]); if (!v) throw notFound(); if (v.stato !== 'IN_APPROVAZIONE') throw bad('Il verbale non è in approvazione');
  const f = await one(`SELECT id, firmato_at FROM verbale_firme WHERE verbale_id=$1 AND membro_id=$2 AND ruolo='APPROVATORE'`, [id, c.membro.id]);
  if (!f) throw forbidden('Non sei tra i membri che devono approvare questo verbale'); if (f.firmato_at) throw bad('Hai già approvato questo verbale');
  if (d.esito === 'RESPINTO') {
    if (!String(d.nota || '').trim()) throw bad('Indica la modifica richiesta');
    await tx(async (cl) => { await cl.query(`UPDATE verbali SET stato='BOZZA', chiuso_at=NULL, approvato_at=NULL, updated_at=now() WHERE id=$1`, [id]); await cl.query('DELETE FROM verbale_firme WHERE verbale_id=$1', [id]); });
    const red = await one('SELECT email, nome, cognome FROM membri WHERE id=$1', [v.redatto_da]);
    if (red?.email) await posta({ to: red.email, subject: `Verbale n. ${v.numero}/${v.anno}: richiesta di modifica`, ref: `odv:verbale:${id}`, html: layout('Richiesta di modifica al verbale', `<p>${esc(nomeMembro(c.membro))} chiede una modifica al verbale n. ${v.numero}/${v.anno} (${esc(itDataOra(new Date()))}):</p><blockquote>${esc(d.nota)}</blockquote><p>Il verbale è tornato in bozza: <a href="${config.baseUrl}/verbali/${id}">apri il verbale</a>.</p>`) });
    await registra(req, 'VERBALE_MODIFICA_RICHIESTA', 'verbale', id, { nota: d.nota });
    return res.json(await verbaleCompleto(id, c));
  }
  await q(`UPDATE verbale_firme SET esito='APPROVATO', firmato_at=now(), nota=$2 WHERE id=$1`, [f.id, d.nota || null]);
  const mancano = (await one(`SELECT count(*)::int AS n FROM verbale_firme WHERE verbale_id=$1 AND firmato_at IS NULL`, [id])).n;
  if (!mancano) await q(`UPDATE verbali SET stato='APPROVATO', approvato_at=now(), updated_at=now() WHERE id=$1`, [id]);
  const g = await rigenera(id);
  if (!mancano) {
    const dest = (await membriAttivi()).filter((m) => m.email).map((m) => m.email);
    if (dest.length) await posta({ to: dest, subject: `Verbale n. ${v.numero}/${v.anno} dell'Organismo di Vigilanza: approvato`, ref: `odv:verbale:${id}`, html: layout(`Verbale n. ${v.numero}/${v.anno} approvato`, `<p>Il verbale della riunione del ${esc(itData(g.riunione.data))} è stato approvato da tutti i componenti ed è in archivio.</p>`),
      attachments: g.pdf ? [{ filename: `Verbale_ODV_${v.numero}-${v.anno}.pdf`, content: g.pdf, contentType: 'application/pdf' }] : [] });
  }
  await registra(req, 'VERBALE_APPROVATO', 'verbale', id, { completo: !mancano }); res.json(await verbaleCompleto(id, c));
}));

// ---------- Flussi informativi e report mensile ----------
async function generaReport(mk, chi, origine = 'MANUALE') {
  const dati = await datiReport(mk); const { docx, pdf } = await documentoReport(dati);
  return one(`INSERT INTO flussi (tipo, periodo, titolo, origine, dati, docx, pdf, generato_da) VALUES ('REPORT_MENSILE',$1,$2,$3,$4,$5,$6,$7) RETURNING id, periodo, titolo`, [mk, `Report mensile · ${meseEsteso(mk)}`, origine, JSON.stringify(dati), docx, pdf, chi]);
}
async function inviaFlusso(id) {
  const f = await one('SELECT * FROM flussi WHERE id=$1', [id]); if (!f) throw notFound();
  const dest = (await membriAttivi()).filter((m) => m.email).map((m) => m.email);
  if (!dest.length) { await q(`UPDATE flussi SET invio_esito=$2 WHERE id=$1`, [id, 'Nessun membro con indirizzo email']); return { inviato: false, motivo: 'Nessun membro con indirizzo email' }; }
  const nd = (f.dati?.sezioni || []).filter((s) => !s.disponibile).map((s) => s.titolo);
  const all = f.tipo === 'REPORT_MENSILE' ? [f.pdf ? { filename: nomeReport(f.periodo, 'pdf'), content: f.pdf, contentType: 'application/pdf' } : { filename: nomeReport(f.periodo, 'docx'), content: f.docx, contentType: DOCX }]
    : (f.allegato ? [{ filename: f.allegato_nome || 'allegato', content: f.allegato, contentType: f.allegato_mime || 'application/octet-stream' }] : []);
  const corpo = f.tipo === 'REPORT_MENSILE' ? `<p>In allegato il report mensile di ${esc(meseEsteso(f.periodo))} verso l'Organismo di Vigilanza, con i dati essenziali estratti dalla Suite TD.</p>${nd.length ? `<p>Sezioni senza dati in questo report: ${esc(nd.join('; '))}.</p>` : ''}<p>Il report è archiviato nella sezione Flussi informativi del widget Organismo di Vigilanza.</p>`
    : `<p>${esc(f.testo || '').replace(/\n/g, '<br>')}</p>`;
  const out = await posta({ to: dest, subject: `Flusso informativo all'Organismo di Vigilanza · ${f.titolo}`, html: layout(f.titolo, corpo), ref: `odv:flusso:${id}`, attachments: all });
  await q(`UPDATE flussi SET inviato_at=CASE WHEN $2 THEN now() ELSE inviato_at END, destinatari=$3, invio_esito=$4 WHERE id=$1`, [id, Boolean(out.ok), dest.join(', '), out.ok ? (out.logged ? 'Registrato (posta in modalità registro)' : 'Inviato') : `Non inviato: ${out.error || 'errore'}`]);
  return { inviato: Boolean(out.ok), destinatari: dest, motivo: out.ok ? null : out.error || 'invio non riuscito' };
}
/** Job: dal giorno configurato del mese, dopo l'ora configurata, genera e invia il report del mese precedente (una volta sola). */
export async function reportMensileAutomatico() {
  const o = oggi(); const h = Number(oraRoma().slice(0, 2));
  if (Number(o.slice(8, 10)) < config.reportGiorno || h < config.reportOra) return { skipped: true, reason: 'prima del giorno o dell\'ora previsti' };
  const mk = mesePrecedente(o);
  if (await one(`SELECT 1 FROM flussi WHERE tipo='REPORT_MENSILE' AND periodo=$1 AND origine='AUTOMATICO'`, [mk])) return { skipped: true, reason: 'già generato' };
  const f = await generaReport(mk, 'Suite TD (automatico)', 'AUTOMATICO'); const inv = await inviaFlusso(f.id);
  return { ok: true, periodo: mk, flusso: f.id, inviato: inv.inviato };
}
r.get('/flussi', ah(async (_req, res) => res.json({ sezioni: SEZIONI_REPORT, mese_proposto: mesePrecedente(oggi()), giorno_invio: config.reportGiorno, casella: config.mailbox,
  flussi: await many(`SELECT id, tipo, periodo, titolo, origine, testo, generato_da, generato_at, inviato_at, destinatari, invio_esito, (pdf IS NOT NULL) AS ha_pdf, (docx IS NOT NULL) AS ha_docx, allegato_nome,
    (SELECT count(*)::int FROM jsonb_array_elements(coalesce(dati->'sezioni','[]'::jsonb)) s WHERE (s->>'disponibile')::boolean IS FALSE) AS sezioni_senza_dati FROM flussi ORDER BY generato_at DESC LIMIT 200`) })));
// Cockpit dei flussi: ultimo mese trasmesso e semestre, serie numeriche e sintesi in parole (cache di 10 minuti)
let cacheCockpit = { at: 0, giorno: null, dati: null };
r.get('/flussi/cockpit', ah(async (req, res) => {
  const o = oggi();
  if (!cacheCockpit.dati || cacheCockpit.giorno !== o || Date.now() - cacheCockpit.at > 600_000 || req.query.fresco) cacheCockpit = { at: Date.now(), giorno: o, dati: await cockpitFlussi(o) };
  res.json(cacheCockpit.dati);
}));
r.post('/flussi/report', ah(async (req, res) => {
  const c = await contesto(req); const d = parse(z.object({ periodo: z.string(), invia: z.boolean().default(false) }), req.body);
  if (!validoMese(d.periodo)) throw bad('Mese non valido'); if (d.periodo > oggi().slice(0, 7)) throw bad('Il mese non è ancora iniziato');
  const f = await generaReport(d.periodo, c.nome); const inv = d.invia ? await inviaFlusso(f.id) : null;
  await registra(req, 'REPORT_GENERATO', 'flusso', f.id, { periodo: d.periodo, inviato: inv?.inviato ?? false }); res.status(201).json({ ...f, invio: inv });
}));
r.post('/flussi/comunicazione', upload.single('file'), ah(async (req, res) => {
  const c = await contesto(req); const d = parse(z.object({ titolo: z.string().min(3).max(200), testo: z.string().min(3).max(8000), invia: z.string().optional() }), req.body);
  const f = await one(`INSERT INTO flussi (tipo, titolo, origine, testo, allegato, allegato_nome, allegato_mime, generato_da) VALUES ('COMUNICAZIONE',$1,'MANUALE',$2,$3,$4,$5,$6) RETURNING id`, [d.titolo, d.testo, req.file?.buffer || null, req.file?.originalname || null, req.file?.mimetype || null, c.nome]);
  const inv = d.invia === 'true' ? await inviaFlusso(f.id) : null; await registra(req, 'FLUSSO_COMUNICAZIONE', 'flusso', f.id, { titolo: d.titolo }); res.status(201).json({ ...f, invio: inv });
}));
r.post('/flussi/:id/invia', ah(async (req, res) => { const out = await inviaFlusso(Number(req.params.id)); await registra(req, 'FLUSSO_INVIATO', 'flusso', Number(req.params.id), out); res.json(out); }));
r.get('/flussi/:id/file.:est', ah(async (req, res) => {
  const f = await one('SELECT tipo, periodo, docx, pdf, allegato, allegato_nome, allegato_mime FROM flussi WHERE id=$1', [Number(req.params.id)]); if (!f) throw notFound();
  if (req.params.est === 'allegato') { if (!f.allegato) throw notFound(); return invia(res, f.allegato, f.allegato_mime || 'application/octet-stream', f.allegato_nome || 'allegato'); }
  if (req.params.est === 'pdf') { if (!f.pdf) throw notFound('PDF non disponibile: scarica il DOCX'); return invia(res, f.pdf, 'application/pdf', nomeReport(f.periodo, 'pdf')); }
  if (!f.docx) throw notFound(); invia(res, f.docx, DOCX, nomeReport(f.periodo, 'docx'), false);
}));
r.get('/flussi/note/:periodo', ah(async (req, res) => { if (!validoMese(req.params.periodo)) throw bad('Mese non valido'); res.json((await one('SELECT periodo, operazioni_straordinarie, note, updated_by, updated_at FROM report_note WHERE periodo=$1', [req.params.periodo])) || { periodo: req.params.periodo, operazioni_straordinarie: '', note: '' }); }));
r.put('/flussi/note/:periodo', direzione, ah(async (req, res) => {
  const c = await contesto(req); if (!validoMese(req.params.periodo)) throw bad('Mese non valido'); const d = parse(z.object({ operazioni_straordinarie: z.string().max(8000).default(''), note: z.string().max(8000).default('') }), req.body);
  await q(`INSERT INTO report_note (periodo, operazioni_straordinarie, note, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (periodo) DO UPDATE SET operazioni_straordinarie=EXCLUDED.operazioni_straordinarie, note=EXCLUDED.note, updated_by=EXCLUDED.updated_by, updated_at=now()`, [req.params.periodo, d.operazioni_straordinarie, d.note, c.nome]);
  res.json({ ok: true });
}));

// ---------- Piano di vigilanza e rilievi ----------
const attSchema = z.object({ anno: z.number().int().min(2024).max(2100), area: testo(200), titolo: z.string().min(2).max(300), descrizione: testo(4000), membro_id: idOpz, scadenza: iso.nullable().optional().or(z.literal('')),
  stato: z.enum(['PIANIFICATA', 'IN_CORSO', 'CONCLUSA', 'ANNULLATA']).default('PIANIFICATA'), esito: testo(6000), riunione_id: idOpz });
r.get('/attivita', soloMembri, ah(async (req, res) => res.json(await many(`SELECT a.*, a.scadenza::text AS scadenza, a.conclusa_il::text AS conclusa_il, m.cognome, m.nome FROM attivita a LEFT JOIN membri m ON m.id=a.membro_id WHERE a.anno=$1 ORDER BY a.scadenza NULLS LAST, a.id`, [Number(req.query.anno) || Number(oggi().slice(0, 4))]))));
const salvaAtt = async (req, id) => { const d = parse(attSchema, req.body); const vals = [d.anno, d.area || null, d.titolo, d.descrizione || null, d.membro_id ?? null, d.scadenza || null, d.stato, d.esito || null, d.riunione_id ?? null, d.stato === 'CONCLUSA' ? oggi() : null];
  const row = id ? await one(`UPDATE attivita SET anno=$1, area=$2, titolo=$3, descrizione=$4, membro_id=$5, scadenza=$6, stato=$7, esito=$8, riunione_id=$9, conclusa_il=coalesce(conclusa_il, $10::date), updated_at=now() WHERE id=$11 RETURNING id`, [...vals, id])
    : await one(`INSERT INTO attivita (anno, area, titolo, descrizione, membro_id, scadenza, stato, esito, riunione_id, conclusa_il) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, vals);
  if (!row) throw notFound(); await registra(req, id ? 'ATTIVITA_MODIFICATA' : 'ATTIVITA_AGGIUNTA', 'attivita', row.id, { titolo: d.titolo, stato: d.stato }); return row; };
r.post('/attivita', soloMembri, ah(async (req, res) => res.status(201).json(await salvaAtt(req, null))));
r.put('/attivita/:id', soloMembri, ah(async (req, res) => res.json(await salvaAtt(req, Number(req.params.id)))));
r.delete('/attivita/:id', soloMembri, ah(async (req, res) => { await q('DELETE FROM attivita WHERE id=$1', [Number(req.params.id)]); res.json({ ok: true }); }));
const rilSchema = z.object({ titolo: z.string().min(2).max(300), descrizione: testo(6000), gravita: z.enum(['BASSA', 'MEDIA', 'ALTA']).default('MEDIA'), destinatario: testo(200), azione: testo(4000), scadenza: iso.nullable().optional().or(z.literal('')),
  stato: z.enum(['APERTO', 'IN_CORSO', 'CHIUSO']).default('APERTO'), riscontro: testo(6000), riunione_id: idOpz });
r.get('/rilievi', ah(async (_req, res) => res.json(await many(`SELECT x.*, x.scadenza::text AS scadenza, x.chiuso_il::text AS chiuso_il FROM rilievi x ORDER BY (x.stato='CHIUSO'), x.scadenza NULLS LAST, x.id DESC`))));
const salvaRil = async (req, id) => { const d = parse(rilSchema, req.body); const vals = [d.titolo, d.descrizione || null, d.gravita, d.destinatario || null, d.azione || null, d.scadenza || null, d.stato, d.riscontro || null, d.riunione_id ?? null, d.stato === 'CHIUSO' ? oggi() : null];
  const row = id ? await one(`UPDATE rilievi SET titolo=$1, descrizione=$2, gravita=$3, destinatario=$4, azione=$5, scadenza=$6, stato=$7, riscontro=$8, riunione_id=$9, chiuso_il=CASE WHEN $7='CHIUSO' THEN coalesce(chiuso_il, $10::date) ELSE NULL END, updated_at=now() WHERE id=$11 RETURNING id`, [...vals, id])
    : await one(`INSERT INTO rilievi (titolo, descrizione, gravita, destinatario, azione, scadenza, stato, riscontro, riunione_id, chiuso_il) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, vals);
  if (!row) throw notFound(); await registra(req, id ? 'RILIEVO_MODIFICATO' : 'RILIEVO_APERTO', 'rilievo', row.id, { titolo: d.titolo, stato: d.stato }); return row; };
r.post('/rilievi', soloMembri, ah(async (req, res) => res.status(201).json(await salvaRil(req, null))));
r.put('/rilievi/:id', soloMembri, ah(async (req, res) => res.json(await salvaRil(req, Number(req.params.id)))));
// la Direzione risponde al rilievo (riscontro), senza poterlo chiudere né cambiare
r.put('/rilievi/:id/riscontro', direzione, ah(async (req, res) => {
  const d = parse(z.object({ riscontro: z.string().min(2).max(6000) }), req.body);
  const row = await one(`UPDATE rilievi SET riscontro=$2, stato=CASE WHEN stato='APERTO' THEN 'IN_CORSO' ELSE stato END, updated_at=now() WHERE id=$1 AND stato <> 'CHIUSO' RETURNING id`, [Number(req.params.id), d.riscontro]);
  if (!row) throw bad('Rilievo non trovato o già chiuso'); await registra(req, 'RILIEVO_RISCONTRO', 'rilievo', row.id); res.json(row);
}));
r.get('/registro', soloMembri, ah(async (_req, res) => res.json(await many('SELECT id, at, utente, azione, entita, entita_id, dettaglio FROM registro ORDER BY id DESC LIMIT 300'))));

export default r;

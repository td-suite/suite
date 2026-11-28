// API del widget Comunicazione (sotto /api/comms, sessione della Suite). Profili: ADMIN (tutto, approva, impostazioni), EDITOR
// (contatti, liste, modelli, campagne), VIEWER (sola lettura).
import { Router } from 'express';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { many as suiteMany } from '../../../db.js';
import { ah, HttpError } from '../../../lib/util.js';
import { config } from '../config.js';
import { normEmail, normTelefono, leggiIncollati, CANALI, FINALITA, contaSms, indirizzoDi } from '../lib/regole.js';
import { destinatariLista, descriviRegola, personale, TIPI_PERSONALE, TIPI_CONTATTO } from '../lib/destinatari.js';
import { statoCanali, aliasSkebby, emailHtml, corpoHtml, verificaCollegamento, modelliWhatsapp, numeriTwilio, fornitoreSms } from '../lib/invio.js';
import { destinatariCampagna, riepilogo, urlWebhook } from '../lib/statistiche.js';
import { verifica, avvia, spedisci, esitoCampagna, impostazioni, registra } from '../lib/campagne.js';
import { personalizza } from '../lib/regole.js';

const r = Router();
const bad = (m) => new HttpError(400, m);
const parse = (schema, data) => { const x = schema.safeParse(data); if (!x.success) throw bad(x.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')); return x.data; };
const scrive = (req, _res, next) => (['ADMIN', 'EDITOR'].includes(req.user.role) ? next() : next(new HttpError(403, 'Profilo di sola lettura')));
const admin = (req, _res, next) => (req.user.role === 'ADMIN' ? next() : next(new HttpError(403, 'Riservato all\'amministratore del widget')));
const vuoto = (s) => s.optional().nullable().transform((v) => (v === '' || v === undefined ? null : v));

// ---------------------------------------------------------------- cruscotto e riferimenti
r.get('/cruscotto', ah(async (_req, res) => {
  const n = await one(`SELECT (SELECT count(*)::int FROM contatti WHERE attivo) AS contatti, (SELECT count(*)::int FROM liste WHERE attiva) AS liste, (SELECT count(*)::int FROM esclusioni) AS esclusioni,
      (SELECT count(*)::int FROM campagne WHERE stato='IN_APPROVAZIONE') AS da_approvare, (SELECT count(*)::int FROM campagne WHERE stato='IN_INVIO') AS in_invio,
      (SELECT count(*)::int FROM invii WHERE stato='INVIATO' AND inviato_il >= date_trunc('month', now())) AS inviati_mese`);
  const recenti = await many(`SELECT k.id, k.nome, k.canale, k.finalita, k.stato, k.destinatari_n, k.avviata_il, k.programmata_il, k.updated_at FROM campagne k ORDER BY k.updated_at DESC LIMIT 8`);
  res.json({ numeri: n, recenti, canali: statoCanali(), mittente_email: config.mittenteEmail });
}));
r.get('/riferimenti', ah(async (req, res) => {
  res.json({ canali: statoCanali(), tipi_personale: TIPI_PERSONALE, tipi_contatto: TIPI_CONTATTO, impostazioni: await impostazioni(),
    sedi: await suiteMany(`SELECT id, name, kind, city FROM public.sites WHERE active ORDER BY name`),
    mittenti: await many('SELECT * FROM mittenti WHERE attivo ORDER BY canale, predefinito DESC, etichetta'),
    webhook_email: req.user.role === 'ADMIN' ? await urlWebhook() : null });
}));

// ---------------------------------------------------------------- contatti e consensi
const CONS = `(SELECT json_object_agg(x.canale, json_build_object('stato', x.stato, 'fonte', x.fonte, 'raccolto_il', x.raccolto_il)) FROM (SELECT DISTINCT ON (canale) canale, stato, fonte, raccolto_il FROM consensi WHERE contatto_id = c.id ORDER BY canale, raccolto_il DESC, id DESC) x) AS consensi`;
r.get('/contatti', ah(async (req, res) => {
  const cerca = String(req.query.q || '').trim(); const tipo = TIPI_CONTATTO.includes(req.query.tipo) ? req.query.tipo : null;
  const rows = await many(`SELECT c.*, ${CONS}, (SELECT count(*)::int FROM lista_contatti lc WHERE lc.contatto_id = c.id) AS liste_n FROM contatti c
     WHERE c.attivo AND ($1::text IS NULL OR c.tipo = $1) AND ($2 = '' OR concat_ws(' ', c.nome, c.cognome, c.organizzazione, c.email, c.telefono) ILIKE '%' || $2 || '%')
     ORDER BY c.cognome NULLS LAST, c.nome NULLS LAST, c.id LIMIT 500`, [tipo, cerca]);
  res.json({ rows, totale: (await one('SELECT count(*)::int AS n FROM contatti WHERE attivo')).n });
}));
const contattoSchema = z.object({ tipo: z.enum(TIPI_CONTATTO), nome: vuoto(z.string().trim().max(120)), cognome: vuoto(z.string().trim().max(120)), organizzazione: vuoto(z.string().trim().max(200)),
  email: vuoto(z.string().trim().max(200)), telefono: vuoto(z.string().trim().max(40)), note: vuoto(z.string().trim().max(500)) });
function pulisci(d) {
  const email = d.email ? normEmail(d.email) : null; const telefono = d.telefono ? normTelefono(d.telefono) : null;
  if (d.email && !email) throw bad(`Email non valida: ${d.email}`);
  if (d.telefono && !telefono) throw bad(`Telefono non valido: ${d.telefono}. Scrivilo con il prefisso, per esempio +39 347 1234567`);
  if (!email && !telefono) throw bad('Serve almeno un\'email o un telefono');
  return { ...d, email, telefono };
}
const doppione = (d, id = 0) => one(`SELECT id, nome, cognome FROM contatti WHERE attivo AND id <> $3 AND (($1::text IS NOT NULL AND lower(email) = $1) OR ($2::text IS NOT NULL AND telefono = $2)) LIMIT 1`, [d.email, d.telefono, id]);
r.post('/contatti', scrive, ah(async (req, res) => {
  const d = pulisci(parse(contattoSchema, req.body));
  const gia = await doppione(d);
  if (gia) throw bad(`Esiste già un contatto con questa email o questo telefono: ${[gia.nome, gia.cognome].filter(Boolean).join(' ') || `n. ${gia.id}`}`);
  const row = await one(`INSERT INTO contatti (tipo, nome, cognome, organizzazione, email, telefono, note, fonte, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'MANUALE',$8) RETURNING id`, [d.tipo, d.nome, d.cognome, d.organizzazione, d.email, d.telefono, d.note, req.user.id]);
  await registra(req, 'CONTATTO_CREA', 'contatto', row.id, { tipo: d.tipo });
  res.status(201).json(row);
}));
r.put('/contatti/:id', scrive, ah(async (req, res) => {
  const d = pulisci(parse(contattoSchema, req.body));
  if (await doppione(d, Number(req.params.id))) throw bad('Un altro contatto ha già questa email o questo telefono');
  const out = await q(`UPDATE contatti SET tipo=$2, nome=$3, cognome=$4, organizzazione=$5, email=$6, telefono=$7, note=$8, updated_at=now() WHERE id=$1 AND attivo`, [req.params.id, d.tipo, d.nome, d.cognome, d.organizzazione, d.email, d.telefono, d.note]);
  if (!out.rowCount) throw new HttpError(404, 'Contatto non trovato');
  await registra(req, 'CONTATTO_MODIFICA', 'contatto', req.params.id);
  res.json({ ok: true });
}));
// Il contatto si toglie dall'uso (non compare più, esce dalle liste); consensi e invii restano come prova
r.delete('/contatti/:id', scrive, ah(async (req, res) => {
  await tx(async (c) => { await c.query('UPDATE contatti SET attivo=FALSE, updated_at=now() WHERE id=$1', [req.params.id]); await c.query('DELETE FROM lista_contatti WHERE contatto_id=$1', [req.params.id]); });
  await registra(req, 'CONTATTO_TOGLI', 'contatto', req.params.id);
  res.json({ ok: true });
}));
// Consenso promozionale: si registra con la fonte che lo ha raccolto; ogni registrazione resta in storia
r.post('/contatti/:id/consenso', scrive, ah(async (req, res) => {
  const d = parse(z.object({ canale: z.enum(CANALI), stato: z.enum(['CONCESSO', 'NEGATO', 'REVOCATO']), fonte: z.string().trim().min(2).max(120), raccolto_il: vuoto(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)), nota: vuoto(z.string().trim().max(300)) }), req.body);
  if (!(await one('SELECT 1 FROM contatti WHERE id=$1 AND attivo', [req.params.id]))) throw new HttpError(404, 'Contatto non trovato');
  await q(`INSERT INTO consensi (contatto_id, canale, stato, fonte, raccolto_il, nota, created_by) VALUES ($1,$2,$3,$4,coalesce($5::date, current_date),$6,$7)`, [req.params.id, d.canale, d.stato, d.fonte, d.raccolto_il, d.nota, req.user.id]);
  await registra(req, 'CONSENSO', 'contatto', req.params.id, { canale: d.canale, stato: d.stato, fonte: d.fonte });
  res.status(201).json({ ok: true });
}));
r.get('/contatti/:id/consensi', ah(async (req, res) => res.json(await many(`SELECT k.*, u.full_name AS registrato_da FROM consensi k LEFT JOIN users u ON u.id = k.created_by WHERE k.contatto_id=$1 ORDER BY k.raccolto_il DESC, k.id DESC`, [req.params.id]))));

/**
 * Importazione da elenco incollato: prima l'anteprima (conferma = false), poi il salvataggio. Chi esiste già (stessa email o stesso
 * telefono) non si duplica: entra nella lista com'è. Il consenso si registra solo se dichiarato con la sua fonte.
 */
r.post('/contatti/importa', scrive, ah(async (req, res) => {
  const d = parse(z.object({ testo: z.string().max(400000), tipo: z.enum(TIPI_CONTATTO), organizzazione: vuoto(z.string().trim().max(200)), lista_id: vuoto(z.coerce.number().int()), conferma: z.boolean().optional(),
    consenso: z.object({ canali: z.array(z.enum(CANALI)).min(1), fonte: z.string().trim().min(2).max(120), raccolto_il: vuoto(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)) }).optional().nullable() }), req.body);
  const { validi, scarti } = leggiIncollati(d.testo);
  if (validi.length > 5000) throw bad('Massimo 5.000 righe per importazione');
  if (!d.conferma) return res.json({ validi: validi.length, scarti, esempio: validi.slice(0, 20) });
  if (d.lista_id && !(await one(`SELECT 1 FROM liste WHERE id=$1 AND tipo='STATICA'`, [d.lista_id]))) throw bad('La lista scelta non è una lista statica');
  const out = { nuovi: 0, esistenti: 0, in_lista: 0, scarti: scarti.length };
  await tx(async (c) => {
    for (const v of validi) {
      let row = (await c.query(`SELECT id FROM contatti WHERE attivo AND (($1::text IS NOT NULL AND lower(email) = $1) OR ($2::text IS NOT NULL AND telefono = $2)) LIMIT 1`, [v.email, v.telefono])).rows[0];
      if (row) out.esistenti++;
      else { row = (await c.query(`INSERT INTO contatti (tipo, nome, cognome, organizzazione, email, telefono, fonte, created_by) VALUES ($1,$2,$3,$4,$5,$6,'IMPORT',$7) RETURNING id`, [d.tipo, v.nome, v.cognome, d.organizzazione, v.email, v.telefono, req.user.id])).rows[0]; out.nuovi++; }
      if (d.consenso) for (const canale of d.consenso.canali) if ((canale === 'EMAIL' ? v.email : v.telefono)) await c.query(`INSERT INTO consensi (contatto_id, canale, stato, fonte, raccolto_il, created_by) VALUES ($1,$2,'CONCESSO',$3,coalesce($4::date, current_date),$5)`, [row.id, canale, d.consenso.fonte, d.consenso.raccolto_il, req.user.id]);
      if (d.lista_id) out.in_lista += (await c.query('INSERT INTO lista_contatti (lista_id, contatto_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [d.lista_id, row.id])).rowCount;
    }
  });
  await registra(req, 'CONTATTI_IMPORTA', 'contatto', null, { ...out, tipo: d.tipo, lista_id: d.lista_id, consenso: d.consenso || null });
  res.json(out);
}));

// ---------------------------------------------------------------- esclusioni
r.get('/esclusioni', ah(async (_req, res) => res.json(await many('SELECT * FROM esclusioni ORDER BY created_at DESC LIMIT 1000'))));
r.post('/esclusioni', scrive, ah(async (req, res) => {
  const d = parse(z.object({ canale: z.enum(CANALI), indirizzo: z.string().trim().min(3).max(200), nota: vuoto(z.string().trim().max(300)) }), req.body);
  const ind = d.canale === 'EMAIL' ? normEmail(d.indirizzo) : normTelefono(d.indirizzo);
  if (!ind) throw bad('Indirizzo non valido');
  await q(`INSERT INTO esclusioni (canale, indirizzo, motivo, nota, created_by) VALUES ($1,$2,'MANUALE',$3,$4) ON CONFLICT (canale, indirizzo) DO NOTHING`, [d.canale, ind, d.nota, req.user.id]);
  await registra(req, 'ESCLUSIONE_AGGIUNGI', 'esclusione', null, { canale: d.canale });
  res.status(201).json({ ok: true });
}));
// Togliere un'esclusione: solo l'amministratore, e solo quelle messe a mano o per rimbalzo (una disiscrizione o un reclamo non si annullano)
r.delete('/esclusioni/:id', admin, ah(async (req, res) => {
  const e = await one('SELECT * FROM esclusioni WHERE id=$1', [req.params.id]);
  if (!e) throw new HttpError(404, 'Esclusione non trovata');
  if (['DISISCRIZIONE', 'RECLAMO'].includes(e.motivo)) throw bad('Una disiscrizione chiesta dalla persona non si annulla: serve una nuova richiesta di iscrizione da parte sua');
  await q('DELETE FROM esclusioni WHERE id=$1', [e.id]);
  await registra(req, 'ESCLUSIONE_TOGLI', 'esclusione', e.id, { canale: e.canale, motivo: e.motivo });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- liste
const regolaSchema = z.object({ fonte: z.enum(['PERSONALE', 'CLIENTI', 'CONTATTI']), tipi: z.array(z.string()).optional(), sedi: z.array(z.coerce.number().int()).optional(), sedi_service: z.boolean().optional() });
const listaSchema = z.object({ nome: z.string().trim().min(2).max(120), descrizione: vuoto(z.string().trim().max(400)), tipo: z.enum(['STATICA', 'DINAMICA']), regola: regolaSchema.optional().nullable(), per_circolari: z.boolean().optional() });
const conta = (dest) => ({ totale: dest.length, con_email: dest.filter((d) => indirizzoDi(d, 'EMAIL')).length, con_cellulare: dest.filter((d) => indirizzoDi(d, 'SMS')).length });
r.get('/liste', ah(async (_req, res) => {
  const liste = await many(`SELECT l.*, u.full_name AS creata_da FROM liste l LEFT JOIN users u ON u.id = l.created_by WHERE l.attiva ORDER BY lower(l.nome)`);
  for (const l of liste) { l.numeri = conta(await destinatariLista(l)); l.regola_testo = l.tipo === 'DINAMICA' ? await descriviRegola(l.regola) : null; }
  res.json(liste);
}));
r.get('/liste/:id', ah(async (req, res) => {
  const l = await one('SELECT * FROM liste WHERE id=$1 AND attiva', [req.params.id]);
  if (!l) throw new HttpError(404, 'Lista non trovata');
  const dest = await destinatariLista(l);
  res.json({ ...l, numeri: conta(dest), regola_testo: l.tipo === 'DINAMICA' ? await descriviRegola(l.regola) : null, destinatari: dest.slice(0, 2000) });
}));
// Anteprima di una regola prima di salvarla (quante persone, chi)
r.post('/liste/anteprima', scrive, ah(async (req, res) => {
  const regola = parse(regolaSchema, req.body);
  const dest = await destinatariLista({ tipo: 'DINAMICA', regola });
  res.json({ numeri: conta(dest), regola_testo: await descriviRegola(regola), destinatari: dest.slice(0, 500) });
}));
r.post('/liste', scrive, ah(async (req, res) => {
  const d = parse(listaSchema, req.body);
  if (d.tipo === 'DINAMICA' && !d.regola) throw bad('La lista dinamica vuole la sua regola');
  if (await one('SELECT 1 FROM liste WHERE lower(nome)=lower($1)', [d.nome])) throw bad(`Esiste già una lista "${d.nome}"`);
  const row = await one(`INSERT INTO liste (nome, descrizione, tipo, regola, per_circolari, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [d.nome, d.descrizione, d.tipo, JSON.stringify(d.tipo === 'DINAMICA' ? d.regola : {}), Boolean(d.per_circolari), req.user.id]);
  await registra(req, 'LISTA_CREA', 'lista', row.id, { nome: d.nome, tipo: d.tipo, regola: d.regola || null });
  res.status(201).json(row);
}));
r.put('/liste/:id', scrive, ah(async (req, res) => {
  const d = parse(listaSchema.omit({ tipo: true }), req.body);
  const l = await one('SELECT * FROM liste WHERE id=$1 AND attiva', [req.params.id]);
  if (!l) throw new HttpError(404, 'Lista non trovata');
  if (await one('SELECT 1 FROM liste WHERE lower(nome)=lower($1) AND id<>$2', [d.nome, l.id])) throw bad(`Esiste già una lista "${d.nome}"`);
  await q(`UPDATE liste SET nome=$2, descrizione=$3, regola=$4, per_circolari=$5, updated_at=now() WHERE id=$1`, [l.id, d.nome, d.descrizione, JSON.stringify(l.tipo === 'DINAMICA' ? (d.regola || l.regola) : {}), Boolean(d.per_circolari)]);
  await registra(req, 'LISTA_MODIFICA', 'lista', l.id, { nome: d.nome, regola: d.regola || null, per_circolari: Boolean(d.per_circolari) });
  res.json({ ok: true });
}));
r.delete('/liste/:id', scrive, ah(async (req, res) => {
  const uso = await one(`SELECT nome FROM campagne WHERE $1 = ANY(liste) AND stato IN ('IN_APPROVAZIONE','APPROVATA','IN_INVIO') LIMIT 1`, [Number(req.params.id)]);
  if (uso) throw bad(`La lista è usata dalla campagna "${uso.nome}" in corso: non si può togliere adesso`);
  await q(`UPDATE liste SET attiva=FALSE, nome = nome || ' (tolta ' || to_char(now(), 'DD/MM/YYYY HH24:MI') || ')', updated_at=now() WHERE id=$1`, [req.params.id]);
  await registra(req, 'LISTA_TOGLI', 'lista', req.params.id);
  res.json({ ok: true });
}));
r.post('/liste/:id/contatti', scrive, ah(async (req, res) => {
  const d = parse(z.object({ aggiungi: z.array(z.coerce.number().int()).optional(), togli: z.array(z.coerce.number().int()).optional() }), req.body);
  if (!(await one(`SELECT 1 FROM liste WHERE id=$1 AND tipo='STATICA' AND attiva`, [req.params.id]))) throw bad('Solo le liste statiche hanno contatti scelti a mano');
  for (const id of d.aggiungi || []) await q('INSERT INTO lista_contatti (lista_id, contatto_id) SELECT $1, id FROM contatti WHERE id=$2 AND attivo ON CONFLICT DO NOTHING', [req.params.id, id]);
  if ((d.togli || []).length) await q('DELETE FROM lista_contatti WHERE lista_id=$1 AND contatto_id = ANY($2::int[])', [req.params.id, d.togli]);
  await registra(req, 'LISTA_CONTATTI', 'lista', req.params.id, { aggiunti: (d.aggiungi || []).length, tolti: (d.togli || []).length });
  res.json({ ok: true });
}));
// Personale della Suite per comporre una lista: tipi e strutture in cui lavora
r.get('/personale', ah(async (req, res) => {
  const tipi = String(req.query.tipi || '').split(',').filter(Boolean); const sedi = String(req.query.sedi || '').split(',').map(Number).filter(Boolean);
  res.json(await personale({ tipi, sedi }));
}));

// ---------------------------------------------------------------- modelli
r.get('/modelli', ah(async (_req, res) => res.json(await many('SELECT * FROM modelli ORDER BY canale, sistema DESC, lower(nome)'))));
const modelloSchema = z.object({ canale: z.enum(CANALI), nome: z.string().trim().min(2).max(120), categoria: z.enum(FINALITA), oggetto: vuoto(z.string().trim().max(200)), corpo: z.string().min(1).max(20000) });
r.post('/modelli', scrive, ah(async (req, res) => {
  const d = parse(modelloSchema, req.body);
  const row = await one(`INSERT INTO modelli (canale, nome, categoria, oggetto, corpo, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [d.canale, d.nome, d.categoria, d.canale === 'EMAIL' ? d.oggetto : null, d.corpo, req.user.id]);
  await registra(req, 'MODELLO_CREA', 'modello', row.id, { nome: d.nome });
  res.status(201).json(row);
}));
r.put('/modelli/:id', scrive, ah(async (req, res) => {
  const d = parse(modelloSchema, req.body);
  const out = await q(`UPDATE modelli SET nome=$2, categoria=$3, oggetto=$4, corpo=$5, updated_at=now() WHERE id=$1`, [req.params.id, d.nome, d.categoria, d.canale === 'EMAIL' ? d.oggetto : null, d.corpo]);
  if (!out.rowCount) throw new HttpError(404, 'Modello non trovato');
  await registra(req, 'MODELLO_MODIFICA', 'modello', req.params.id);
  res.json({ ok: true });
}));
r.delete('/modelli/:id', scrive, ah(async (req, res) => {
  const out = await q('DELETE FROM modelli WHERE id=$1 AND NOT sistema', [req.params.id]);
  if (!out.rowCount) throw bad('I modelli di partenza non si eliminano: si possono modificare');
  res.json({ ok: true });
}));
// Anteprima di un testo: HTML dell'email oppure conteggio degli SMS
r.post('/anteprima', ah(async (req, res) => {
  const d = parse(z.object({ canale: z.enum(CANALI), oggetto: vuoto(z.string().max(200)), corpo: z.string().max(20000), finalita: z.enum(FINALITA).optional() }), req.body);
  const dati = { nome: 'Maria', cognome: 'Rossi', organizzazione: 'Studio Rossi' };
  if (d.canale === 'EMAIL') return res.json({ oggetto: personalizza(d.oggetto, dati), html: emailHtml({ oggetto: personalizza(d.oggetto, dati), corpo: personalizza(d.corpo, dati), urlDisiscrizione: '#', finalita: d.finalita || 'ISTITUZIONALE' }) });
  res.json({ testo: personalizza(d.corpo, dati), sms: contaSms(personalizza(d.corpo, dati)), html: corpoHtml(personalizza(d.corpo, dati)) });
}));

// ---------------------------------------------------------------- mittenti
// Mittenti aggiunti a mano: alias alfanumerico degli SMS (va registrato presso il fornitore prima dell'uso), numero WhatsApp collegato
r.post('/mittenti', admin, ah(async (req, res) => {
  const d = parse(z.object({ canale: z.enum(['SMS', 'WHATSAPP']), etichetta: vuoto(z.string().trim().max(60)), valore: z.string().trim().min(2).max(20) }), req.body);
  const numero = normTelefono(d.valore);
  if (d.canale === 'WHATSAPP' && !numero) throw bad('Il mittente WhatsApp è un numero con prefisso, per esempio +39 055 776511');
  if (d.canale === 'SMS' && !numero && !/^(?=.*[A-Za-z])[A-Za-z0-9 ]{2,11}$/.test(d.valore)) throw bad('Il mittente SMS è un numero con prefisso oppure un nome di al massimo 11 caratteri, lettere e cifre');
  const valore = numero || d.valore;
  const row = await one(`INSERT INTO mittenti (canale, etichetta, valore, fornitore) VALUES ($1,$2,$3,'Twilio') ON CONFLICT (canale, valore) DO UPDATE SET attivo = TRUE, etichetta = EXCLUDED.etichetta RETURNING id`, [d.canale, d.etichetta || valore, valore]);
  await registra(req, 'MITTENTE_AGGIUNGI', 'mittente', row.id, { canale: d.canale, valore });
  res.status(201).json(row);
}));
r.delete('/mittenti/:id', admin, ah(async (req, res) => {
  const out = await q(`UPDATE mittenti SET attivo = FALSE WHERE id=$1 AND canale <> 'EMAIL'`, [req.params.id]);
  if (!out.rowCount) throw bad('Mittente non trovato');
  await registra(req, 'MITTENTE_TOGLI', 'mittente', req.params.id);
  res.json({ ok: true });
}));
// Modelli WhatsApp del conto Twilio, con lo stato dell'approvazione di Meta
r.get('/whatsapp/modelli', ah(async (_req, res) => {
  const out = await modelliWhatsapp();
  if (!out.ok) return res.json({ collegato: false, errore: out.errore, modelli: [] });
  res.json({ collegato: true, modelli: out.modelli });
}));
r.post('/mittenti/sms/aggiorna', admin, ah(async (req, res) => {
  if (fornitoreSms() === 'TWILIO') {
    const n = await numeriTwilio();
    if (!n.ok) throw bad(`Numeri non letti da Twilio: ${n.errore}`);
    for (const x of n.numeri) await q(`INSERT INTO mittenti (canale, etichetta, valore, fornitore) VALUES ('SMS', $1, $2, 'Twilio') ON CONFLICT (canale, valore) DO UPDATE SET attivo = TRUE`, [x.nome, x.numero]);
    await registra(req, 'MITTENTI_SMS', 'mittente', null, { numeri: n.numeri.map((x) => x.numero) });
    return res.json({ alias: n.numeri.map((x) => x.numero), tutti: [] });
  }
  const out = await aliasSkebby();
  if (!out.ok) throw bad(`Alias non letti da Skebby: ${out.errore}`);
  for (const a of out.alias) await q(`INSERT INTO mittenti (canale, etichetta, valore, fornitore) VALUES ('SMS', $1, $1, 'Skebby') ON CONFLICT (canale, valore) DO UPDATE SET attivo = TRUE`, [a]);
  if (out.alias.length) await q(`UPDATE mittenti SET attivo = FALSE WHERE canale='SMS' AND fornitore='Skebby' AND NOT (valore = ANY($1::text[]))`, [out.alias]);
  await registra(req, 'MITTENTI_SMS', 'mittente', null, { alias: out.alias });
  res.json({ alias: out.alias, tutti: out.tutti });
}));
r.put('/impostazioni', admin, ah(async (req, res) => {
  const d = parse(z.object({ soglia_approvazione: z.coerce.number().int().min(1).max(100000).optional(), tetto_settimanale: z.coerce.number().int().min(1).max(20).optional(), ora_da: z.coerce.number().int().min(7).max(12).optional(),
    ora_a: z.coerce.number().int().min(13).max(21).optional(), costo_sms: z.coerce.number().min(0).max(1).optional(), costo_whatsapp: z.coerce.number().min(0).max(1).optional() }), req.body);
  for (const [k, v] of Object.entries(d)) await q('INSERT INTO impostazioni (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(v)]);
  await registra(req, 'IMPOSTAZIONI', 'impostazioni', null, d);
  res.json(await impostazioni());
}));

// ---------------------------------------------------------------- campagne
const campagnaSchema = z.object({ nome: z.string().trim().min(2).max(160), finalita: z.enum(FINALITA), canale: z.enum(CANALI), liste: z.array(z.coerce.number().int()).max(30), oggetto: vuoto(z.string().trim().max(200)), corpo: z.string().max(20000),
  mittente_id: vuoto(z.coerce.number().int()), programmata_il: vuoto(z.string().datetime({ offset: true })),
  wa_modello_sid: vuoto(z.string().trim().max(64)), wa_variabili: z.record(z.string().max(20), z.string().max(300)).optional().nullable() });
/** WhatsApp: il modello si rilegge da Twilio al salvataggio (deve essere approvato); testo e categoria della campagna sono i suoi. */
async function datiWhatsapp(d) {
  if (d.canale !== 'WHATSAPP' || !d.wa_modello_sid) return { sid: null, nome: null, categoria: null, variabili: {}, corpo: d.canale === 'WHATSAPP' ? '' : d.corpo };
  const out = await modelliWhatsapp();
  if (!out.ok) throw bad(`Modelli WhatsApp non letti: ${out.errore}`);
  const m = out.modelli.find((x) => x.sid === d.wa_modello_sid);
  if (!m) throw bad('Il modello WhatsApp scelto non esiste più sul conto Twilio');
  if (!m.approvato) throw bad(`Il modello "${m.nome}" non è approvato da Meta (stato: ${m.stato})`);
  const variabili = Object.fromEntries(m.variabili.map((k) => [k, String((d.wa_variabili || {})[k] ?? m.predefiniti[k] ?? '').trim()]));
  const vuote = m.variabili.filter((k) => !variabili[k]);
  if (vuote.length) throw bad(`Compila le variabili del modello: ${vuote.map((k) => `{{${k}}}`).join(', ')}`);
  return { sid: m.sid, nome: m.nome, categoria: m.categoria, variabili, corpo: m.corpo.replace(/\{\{\s*(\w+)\s*\}\}/g, (_x, k) => variabili[k] || '') };
}
const carica = async (id) => { const c = await one(`SELECT k.*, m.valore AS mittente, cu.full_name AS creata_da_nome, ru.full_name AS richiesta_da_nome, au.full_name AS approvata_da_nome FROM campagne k LEFT JOIN mittenti m ON m.id = k.mittente_id
    LEFT JOIN users cu ON cu.id = k.created_by LEFT JOIN users ru ON ru.id = k.richiesta_da LEFT JOIN users au ON au.id = k.approvata_da WHERE k.id=$1`, [id]); if (!c) throw new HttpError(404, 'Campagna non trovata'); return c; };
async function mittenteValido(d) {
  if (d.canale === 'EMAIL') return (await one(`SELECT id FROM mittenti WHERE canale='EMAIL' AND attivo ORDER BY predefinito DESC LIMIT 1`))?.id || null;
  if (!d.mittente_id) return null;
  if (!(await one('SELECT 1 FROM mittenti WHERE id=$1 AND canale=$2 AND attivo', [d.mittente_id, d.canale]))) throw bad('Mittente non valido per questo canale');
  return d.mittente_id;
}
r.get('/campagne', ah(async (_req, res) => res.json(await many(`SELECT k.id, k.nome, k.finalita, k.canale, k.stato, k.destinatari_n, k.esclusi_n, k.programmata_il, k.avviata_il, k.conclusa_il, k.updated_at, u.full_name AS creata_da,
    (SELECT count(*)::int FROM invii i WHERE i.campagna_id = k.id AND i.stato='INVIATO') AS inviati FROM campagne k LEFT JOIN users u ON u.id = k.created_by ORDER BY k.updated_at DESC LIMIT 300`))));
r.get('/campagne/:id', ah(async (req, res) => {
  const c = await carica(req.params.id);
  const inCorso = ['IN_INVIO', 'INVIATA'].includes(c.stato);
  res.json({ ...c, verifica: inCorso || c.stato === 'ANNULLATA' ? null : await verifica(c), esito: inCorso ? await esitoCampagna(c.id, c.canale) : null,
    esclusi: inCorso ? await many(`SELECT nome, indirizzo, motivo FROM invii WHERE campagna_id=$1 AND stato IN ('ESCLUSO','FALLITO') ORDER BY id LIMIT 500`, [c.id]) : [],
    puo_approvare: req.user.role === 'ADMIN' && (c.richiesta_da !== req.user.id || req.user.suite_level === 'OWNER') });
}));
r.post('/campagne', scrive, ah(async (req, res) => {
  const d = parse(campagnaSchema, req.body);
  const wa = await datiWhatsapp(d);
  const row = await one(`INSERT INTO campagne (nome, finalita, canale, liste, oggetto, corpo, mittente_id, programmata_il, created_by, wa_modello_sid, wa_modello_nome, wa_categoria, wa_variabili) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [d.nome, d.finalita, d.canale, d.liste, d.canale === 'EMAIL' ? d.oggetto : null, wa.corpo, await mittenteValido(d), d.programmata_il, req.user.id, wa.sid, wa.nome, wa.categoria, JSON.stringify(wa.variabili)]);
  await registra(req, 'CAMPAGNA_CREA', 'campagna', row.id, { nome: d.nome, canale: d.canale, finalita: d.finalita });
  res.status(201).json(row);
}));
// Ogni modifica riporta la campagna in bozza e annulla prova e approvazione: si approva ciò che parte
r.put('/campagne/:id', scrive, ah(async (req, res) => {
  const c = await carica(req.params.id);
  if (!['BOZZA', 'IN_APPROVAZIONE', 'APPROVATA'].includes(c.stato)) throw bad('La campagna è già partita: non si modifica');
  const d = parse(campagnaSchema, req.body);
  const wa = await datiWhatsapp(d); d.corpo = wa.corpo;
  const cambiato = ['finalita', 'canale', 'oggetto', 'corpo'].some((k) => (d[k] || null) !== (c[k] || null)) || JSON.stringify(d.liste) !== JSON.stringify(c.liste) || (wa.sid || null) !== (c.wa_modello_sid || null) || JSON.stringify(wa.variabili) !== JSON.stringify(c.wa_variabili || {});
  await q(`UPDATE campagne SET nome=$2, finalita=$3, canale=$4, liste=$5, oggetto=$6, corpo=$7, mittente_id=$8, programmata_il=$9, updated_at=now(), wa_modello_sid=$11, wa_modello_nome=$12, wa_categoria=$13, wa_variabili=$14,
      stato = CASE WHEN $10 THEN 'BOZZA' ELSE stato END, prova_il = CASE WHEN $10 THEN NULL ELSE prova_il END, approvata_da = CASE WHEN $10 THEN NULL ELSE approvata_da END, approvata_il = CASE WHEN $10 THEN NULL ELSE approvata_il END WHERE id=$1`,
  [c.id, d.nome, d.finalita, d.canale, d.liste, d.canale === 'EMAIL' ? d.oggetto : null, d.corpo, await mittenteValido(d), d.programmata_il, cambiato, wa.sid, wa.nome, wa.categoria, JSON.stringify(wa.variabili)]);
  await registra(req, 'CAMPAGNA_MODIFICA', 'campagna', c.id, { tornata_in_bozza: cambiato && c.stato !== 'BOZZA' });
  res.json({ ok: true, tornata_in_bozza: cambiato && c.stato !== 'BOZZA' });
}));
// Invio di prova a un indirizzo di chi sta lavorando (l'email dell'utente, o un cellulare indicato)
r.post('/campagne/:id/prova', scrive, ah(async (req, res) => {
  const c = await carica(req.params.id);
  if (!['BOZZA', 'IN_APPROVAZIONE', 'APPROVATA'].includes(c.stato)) throw bad('La campagna è già partita');
  const d = parse(z.object({ telefono: vuoto(z.string().max(40)) }), req.body || {});
  const indirizzo = c.canale === 'EMAIL' ? normEmail(req.user.email) : normTelefono(d.telefono);
  if (!indirizzo) throw bad(c.canale === 'EMAIL' ? 'Il tuo utente non ha un\'email valida' : 'Indica il cellulare su cui ricevere la prova');
  const canale = statoCanali()[c.canale];
  if (!canale.collegato) throw bad(`Canale non collegato: ${canale.manca}`);
  const out = await spedisci(c, { indirizzo, dati: { nome: req.user.first_name || 'Maria', cognome: req.user.last_name || 'Rossi', organizzazione: 'Toscana Diagnostica' }, mittente: c.mittente, prova: true });
  if (!out.ok) throw bad(`Prova non inviata: ${out.errore}`);
  await q('UPDATE campagne SET prova_il=now() WHERE id=$1', [c.id]);
  await registra(req, 'CAMPAGNA_PROVA', 'campagna', c.id, { canale: c.canale });
  res.json({ ok: true, indirizzo });
}));
// Richiesta di invio: se serve l'approvazione va a un amministratore diverso da chi chiede; altrimenti parte (o resta programmata)
r.post('/campagne/:id/invia', scrive, ah(async (req, res) => {
  const c = await carica(req.params.id);
  if (c.stato !== 'BOZZA' && c.stato !== 'APPROVATA') throw bad(`La campagna è ${c.stato.toLowerCase().replace('_', ' ')}`);
  const d = parse(z.object({ conferma_destinatari: z.coerce.number().int() }), req.body);
  const v = await verifica(c);
  if (v.blocchi.length) throw bad(v.blocchi.join('. '));
  if (d.conferma_destinatari !== v.destinatari) throw bad(`I destinatari sono cambiati: ora sono ${v.destinatari}. Ricontrolla e conferma di nuovo`);
  if (v.serve_approvazione && c.stato !== 'APPROVATA') {
    await q(`UPDATE campagne SET stato='IN_APPROVAZIONE', richiesta_da=$2, richiesta_il=now(), destinatari_n=$3, esclusi_n=$4, costo_stimato=$5, updated_at=now() WHERE id=$1`, [c.id, req.user.id, v.destinatari, v.esclusi, v.costo_stimato]);
    await registra(req, 'CAMPAGNA_RICHIESTA', 'campagna', c.id, { destinatari: v.destinatari });
    return res.json({ stato: 'IN_APPROVAZIONE' });
  }
  if (c.programmata_il && new Date(c.programmata_il) > new Date()) {
    await q(`UPDATE campagne SET stato='APPROVATA', approvata_da=coalesce(approvata_da, $2), approvata_il=coalesce(approvata_il, now()), destinatari_n=$3, updated_at=now() WHERE id=$1`, [c.id, req.user.id, v.destinatari]);
    await registra(req, 'CAMPAGNA_PROGRAMMATA', 'campagna', c.id, { quando: c.programmata_il });
    return res.json({ stato: 'APPROVATA', programmata_il: c.programmata_il });
  }
  const out = await avvia(c, req.user.id).catch((e) => { throw bad(e.message); });
  await registra(req, 'CAMPAGNA_AVVIO', 'campagna', c.id, out);
  res.json({ stato: 'IN_INVIO', ...out });
}));
r.post('/campagne/:id/approva', admin, ah(async (req, res) => {
  const c = await carica(req.params.id);
  if (c.stato !== 'IN_APPROVAZIONE') throw bad('La campagna non è in attesa di approvazione');
  if (c.richiesta_da === req.user.id && req.user.suite_level !== 'OWNER') throw bad('Chi chiede l\'invio non può approvarlo: serve un secondo amministratore');
  const d = parse(z.object({ approva: z.boolean(), nota: vuoto(z.string().trim().max(300)) }), req.body);
  await q(`UPDATE campagne SET stato=$2, approvata_da=$3, approvata_il=now(), updated_at=now() WHERE id=$1`, [c.id, d.approva ? 'APPROVATA' : 'BOZZA', d.approva ? req.user.id : null]);
  await registra(req, d.approva ? 'CAMPAGNA_APPROVATA' : 'CAMPAGNA_RESPINTA', 'campagna', c.id, { nota: d.nota });
  res.json({ stato: d.approva ? 'APPROVATA' : 'BOZZA' });
}));
// Fermare: prima dell'avvio annulla; durante l'invio blocca ciò che è ancora in coda
r.post('/campagne/:id/annulla', scrive, ah(async (req, res) => {
  const c = await carica(req.params.id);
  if (['INVIATA', 'ANNULLATA'].includes(c.stato)) throw bad('La campagna è già conclusa');
  await tx(async (k) => {
    const n = await k.query(`UPDATE invii SET stato='ESCLUSO', motivo='campagna fermata' WHERE campagna_id=$1 AND stato='IN_CODA'`, [c.id]);
    await k.query(`UPDATE campagne SET stato = CASE WHEN stato='IN_INVIO' THEN 'INVIATA' ELSE 'ANNULLATA' END, conclusa_il=now(), updated_at=now() WHERE id=$1`, [c.id]);
    await k.query('INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, data) VALUES ($1,$2,$3,$4,$5,$6)', [req.user.id, req.user.full_name, 'CAMPAGNA_FERMATA', 'campagna', String(c.id), JSON.stringify({ non_inviati: n.rowCount })]);
  });
  res.json({ ok: true });
}));
// ---------------------------------------------------------------- statistiche
r.get('/statistiche', ah(async (req, res) => res.json(await riepilogo(req.query.giorni))));
const FILTRI = ['tutti', 'consegnati', 'aperti', 'cliccati', 'non_aperti', 'non_consegnati', 'in_attesa', 'non_partiti', 'reclami'];
r.get('/campagne/:id/destinatari', ah(async (req, res) => {
  const c = await carica(req.params.id);
  res.json(await destinatariCampagna(c.id, FILTRI.includes(req.query.filtro) ? req.query.filtro : 'tutti', 2000));
}));
// Esito per destinatario in CSV (separatore punto e virgola, per Excel)
r.get('/campagne/:id/destinatari.csv', scrive, ah(async (req, res) => {
  const c = await carica(req.params.id);
  const righe = await destinatariCampagna(c.id, FILTRI.includes(req.query.filtro) ? req.query.filtro : 'tutti', 100000);
  const it = (d) => (d ? new Date(d).toLocaleString('it-IT', { timeZone: 'Europe/Rome' }) : '');
  const cella = (v) => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; };
  const csv = [['Nome', 'Indirizzo', 'Lista', 'Inviato', 'Consegnato', 'Aperto', 'Aperture', 'Primo clic', 'Clic', 'Esito', 'Disiscritto', 'Reclamo'].map(cella).join(';'),
    ...righe.map((x) => [x.nome, x.indirizzo, x.lista, it(x.inviato_il), it(x.consegnato_il), it(x.aperto_il), x.aperture, it(x.clic_il), x.clic, x.rimbalzo ? `non consegnato: ${x.esito || x.rimbalzo.toLowerCase()}` : x.stato === 'ESCLUSO' ? `non partito: ${x.motivo}` : x.stato === 'FALLITO' ? `respinto: ${x.motivo}` : x.esito || '', x.disiscritto ? 'sì' : '', x.reclamo_il ? 'sì' : ''].map(cella).join(';'))].join('\r\n');
  await registra(req, 'CAMPAGNA_ESPORTA', 'campagna', c.id, { righe: righe.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="campagna-${c.id}-esiti.csv"`);
  res.send(`\ufeff${csv}`);
}));
// Verifica del collegamento a un fornitore (non invia nulla)
r.post('/canali/:canale/verifica', admin, ah(async (req, res) => {
  const canale = String(req.params.canale).toUpperCase();
  if (!CANALI.includes(canale)) throw bad('Canale sconosciuto');
  const out = await verificaCollegamento(canale);
  await registra(req, 'CANALE_VERIFICA', 'canale', canale, { ok: out.ok });
  res.json(out);
}));

r.get('/registro', admin, ah(async (_req, res) => res.json(await many('SELECT id, at, user_name, action, entity, entity_id, data FROM audit_log ORDER BY id DESC LIMIT 300'))));

export default r;

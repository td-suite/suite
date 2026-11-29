import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { one, many, q } from '../db.js';
import { ah, bad, notFound, audit, parse, HttpError } from '../lib/util.js';
import { requireWrite, requireRole, readLog } from '../lib/access.js';
import { renderDocx, docxToPdf, pdfAvailable } from '../lib/docgen.js';
import { missingFields, contractData, mboData, dirigenteData, mboDirigenteData, commitmentData, lpData, fullName } from '../lib/docdata.js';
import { getSettings } from '../lib/payroll.js';
import { siteLabel } from '../lib/people.js';

const r = Router();
const dateRe = /^\d{4}-\d{2}-\d{2}$/;

const TITLES = {
  CONTRATTO: (r_, e) => `${r_.last_name} - Lettera di assunzione${e?.contract_type === 'DIRIGENTE' ? ' Dirigente' : ''}`,
  MBO: (r_) => `MBO - ${fullName(r_)}`,
  LETTERA_IMPEGNO: (r_) => `Lettera di Impegno - ${fullName(r_)}`,
  CONTRATTO_LP: (r_) => `Contratto LP - ${fullName(r_)}`,
};

export async function generateDocument({ req, resourceId, kind, refId = null, letterDate = null }) {
  const resource = await one('SELECT * FROM resources_v WHERE id=$1', [resourceId]);
  if (!resource) throw notFound('Risorsa non trovata');
  const S = await getSettings();
  let data; let template = kind; let employment = null;
  if (kind === 'CONTRATTO' || kind === 'MBO') {
    employment = await one('SELECT * FROM employments WHERE resource_id=$1', [resourceId]);
    if (!employment) throw bad('Dati del rapporto di lavoro mancanti');
    employment.work_site = await siteLabel(employment.work_site_id);   // sede di lavoro dall'anagrafica unica (public.sites)
    if (kind === 'MBO' && !employment.mbo_enabled) throw bad('MBO non previsto per questa risorsa');
    const dir = employment.contract_type === 'DIRIGENTE';
    data = kind === 'CONTRATTO' ? (dir ? dirigenteData : contractData)({ resource, employment, settings: S, letterDate }) : (dir ? mboDirigenteData : mboData)({ resource, employment, settings: S, letterDate });
    template = dir ? (kind === 'CONTRATTO' ? 'CONTRATTO_DIRIGENTE' : 'MBO_DIRIGENTE') : kind;
  } else if (kind === 'CONTRATTO_LP') {
    const lp = await one('SELECT * FROM lp_contracts WHERE resource_id=$1', [resourceId]);
    if (!lp) throw bad('Dati dell\'incarico mancanti');
    data = lpData({ resource, lp, settings: S, letterDate });
  } else if (kind === 'LETTERA_IMPEGNO') {
    const letter = await one('SELECT * FROM commitment_letters WHERE id=$1 AND resource_id=$2', [refId, resourceId]);
    if (!letter) throw notFound('Lettera di impegno non trovata');
    letter.work_site = await siteLabel(letter.work_site_id);
    data = commitmentData({ resource, letter, settings: S });
  } else throw bad('Tipo documento non valido');
  const missing = missingFields(data);
  data._missing = missing;
  const docx = renderDocx(template, data);
  let pdf = null;
  if (await pdfAvailable()) {
    try { pdf = await docxToPdf(docx); } catch (e) { console.error('[pdf]', e.message); }
  }
  const ver = (await one('SELECT coalesce(max(version),0)+1 AS v FROM generated_documents WHERE resource_id=$1 AND kind=$2 AND coalesce(ref_id,0)=coalesce($3,0)', [resourceId, kind, refId])).v;
  const row = await one(`INSERT INTO generated_documents (resource_id, kind, ref_id, version, title, docx, pdf, data, generated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, version`, [resourceId, kind, refId, ver, TITLES[kind](resource, employment), docx, pdf, JSON.stringify(data), req.user.id]);
  await audit(req, 'DOCUMENT_GENERATE', 'document', row.id, { resource_id: resourceId, kind, version: ver, missing });
  return { id: row.id, version: ver, has_pdf: Boolean(pdf), missing };
}

r.post('/resources/:id/documents/generate', requireWrite, ah(async (req, res) => {
  const d = parse(z.object({ kind: z.enum(['CONTRATTO', 'MBO', 'CONTRATTO_LP']), letter_date: z.string().regex(dateRe).optional().nullable() }), req.body);
  res.status(201).json(await generateDocument({ req, resourceId: Number(req.params.id), kind: d.kind, letterDate: d.letter_date || null }));
}));

r.get('/documents/:id/download', ah(async (req, res) => {
  const fmt = req.query.format === 'pdf' ? 'pdf' : 'docx';
  const d = await one('SELECT title, version, docx, pdf FROM generated_documents WHERE id=$1', [Number(req.params.id)]);
  if (!d) throw notFound();
  const buf = fmt === 'pdf' ? d.pdf : d.docx;
  if (!buf) throw notFound('PDF non disponibile per questo documento');
  await readLog(req, 'document', req.params.id);
  const name = `${d.title} v${d.version}.${fmt}`;
  const inline = req.query.inline === '1' && fmt === 'pdf';
  res.set('Content-Type', fmt === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    .set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`).send(buf);
}));

r.get('/documents/:id', ah(async (req, res) => {
  const d = await one('SELECT id, resource_id, kind, ref_id, version, title, data, generated_at, (pdf IS NOT NULL) AS has_pdf FROM generated_documents WHERE id=$1', [Number(req.params.id)]);
  if (!d) throw notFound();
  res.json(d);
}));

// ---------------- Invio al candidato (v0.99.29, CEO 29/11/2026)
// Lettera di impegno e proposta di contratto partono dalla casella di selezione (recruitment@) al candidato, con il CEO in copia.
// GET prepara destinatario, copia, oggetto e testo; POST invia (PDF allegato, DOCX se il PDF non c'è) e registra l'invio sul documento.
// Mai automatico: lo conferma chi scrive, dopo aver letto l'anteprima.
const INVIABILI = { LETTERA_IMPEGNO: 'Lettera di impegno all\'assunzione', CONTRATTO: 'Proposta di contratto di lavoro', APPRENDISTATO: 'Proposta di contratto di apprendistato', CONTRATTO_LP: 'Proposta di contratto di collaborazione professionale' };
const escH = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function bozzaInvio(id, tipo = 'DEFINITIVA') {
  const d = await one(`SELECT g.id, g.kind, g.ref_id, g.version, g.title, (g.pdf IS NOT NULL) AS has_pdf, g.sent_at, g.sent_to, g.sent_cc, g.sent_from, r.id AS resource_id, r.last_name, r.first_name, r.email, r.sex
      FROM generated_documents g JOIN resources_v r ON r.id = g.resource_id WHERE g.id=$1`, [id]);
  if (!d) throw notFound();
  if (!INVIABILI[d.kind]) throw bad('Questo documento non si invia al candidato da qui');
  const { mittenteCv } = await import('../lib/candidature.js');
  const ceo = await one(`SELECT email, full_name FROM public.users WHERE level='OWNER' AND status='ACTIVE' ORDER BY id LIMIT 1`);
  const lettera = d.kind === 'LETTERA_IMPEGNO' && d.ref_id ? await one('SELECT valid_until FROM commitment_letters WHERE id=$1', [d.ref_id]) : null;
  const nome = `${d.first_name || ''} ${d.last_name || ''}`.trim();
  const entro = lettera?.valid_until ? ` entro il ${String(lettera.valid_until).slice(0, 10).split('-').reverse().join('/')}` : '';
  const cosa = d.kind === 'LETTERA_IMPEGNO' ? 'la lettera di impegno all\'assunzione' : `la ${INVIABILI[d.kind].charAt(0).toLowerCase()}${INVIABILI[d.kind].slice(1)}`;
  const testo = `Gentile ${nome},\n\nin allegato trova ${cosa} di Toscana Diagnostica, con le condizioni che Le proponiamo.\n\nLa preghiamo di restituircela firmata per accettazione${entro}, rispondendo a questa email.\n\nRestiamo a disposizione per ogni chiarimento.\n\nCordiali saluti\n${ceo?.full_name ? ceo.full_name.split(' ').reverse().join(' ') : 'La Direzione'}\nToscana Diagnostica`;
  // v0.99.30 (testo del CEO): la PRIMA BOZZA parte in Word, non firmata, per raccogliere un primo riscontro del candidato
  const firma = `${ceo?.full_name ? ceo.full_name.split(' ').reverse().join(' ') : 'La Direzione'}\nToscana Diagnostica`;
  const nomeDoc = `${INVIABILI[d.kind].charAt(0).toLowerCase()}${INVIABILI[d.kind].slice(1)}`;
  if (tipo === 'BOZZA') {
    const testoBozza = `Gentile ${nome},\nin allegato trova la prima bozza della ${nomeDoc} di Toscana Diagnostica, con le condizioni che Le proponiamo.\nLa preghiamo di restituirci i suoi feedback, rispondendo a questa email.\nRestiamo a disposizione per ogni chiarimento.\nCordiali saluti\n${firma}`;
    return { tipo, documento: { id: d.id, titolo: d.title, versione: d.version, formato: 'DOCX', kind: d.kind }, da: await mittenteCv(), a: d.email || '', cc: ceo?.email || '', oggetto: `Toscana Diagnostica · Prima bozza della ${nomeDoc}`, testo: testoBozza,
      gia_inviato: d.sent_at ? { il: d.sent_at, a: d.sent_to, cc: d.sent_cc, da: d.sent_from } : null, _d: d };
  }
  return { tipo: 'DEFINITIVA', documento: { id: d.id, titolo: d.title, versione: d.version, formato: d.has_pdf ? 'PDF' : 'DOCX', kind: d.kind }, da: await mittenteCv(), a: d.email || '', cc: ceo?.email || '', oggetto: `Toscana Diagnostica · ${INVIABILI[d.kind]}`, testo,
    gia_inviato: d.sent_at ? { il: d.sent_at, a: d.sent_to, cc: d.sent_cc, da: d.sent_from } : null, _d: d };
}
r.get('/documents/:id/invio', requireRole('ADMIN', 'HR'), ah(async (req, res) => { const { _d, ...b } = await bozzaInvio(Number(req.params.id), req.query.tipo === 'BOZZA' ? 'BOZZA' : 'DEFINITIVA'); res.json(b); }));
r.post('/documents/:id/invio', requireRole('ADMIN', 'HR'), ah(async (req, res) => {
  const id = Number(req.params.id);
  const email = z.string().trim().email();
  const b = parse(z.object({ a: email, cc: z.array(email).max(5).default([]), oggetto: z.string().trim().min(3).max(200), testo: z.string().trim().min(10).max(6000), tipo: z.enum(['BOZZA', 'DEFINITIVA']).default('DEFINITIVA') }), req.body);
  const bozza = await bozzaInvio(id, b.tipo);
  const g = await one('SELECT title, version, pdf, docx FROM generated_documents WHERE id=$1', [id]);
  const pdf = Boolean(g.pdf) && b.tipo !== 'BOZZA';   // la prima bozza parte in Word
  if (!pdf && !g.docx) throw bad('Il documento non ha il file Word: rigeneralo');
  const { sendMail, layout } = await import('../../../lib/mailer.js');
  const html = layout(bozza.oggetto.replace(/^Toscana Diagnostica · /, ''), b.testo.split(/\n{2,}/).map((par) => `<p>${escH(par).replace(/\n/g, '<br>')}</p>`).join(''), { footer: 'Toscana Diagnostica S.r.l. · Selezione del personale. Per rispondere scriva a questo stesso indirizzo.' });
  const allegato = [{ filename: `${g.title} v${g.version}.${pdf ? 'pdf' : 'docx'}`, content: pdf ? g.pdf : g.docx, contentType: pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }];
  // dalla casella di selezione; se Microsoft la rifiuta come mittente, NON si ripiega su un'altra casella: una proposta al candidato
  // deve partire dall'indirizzo giusto, quindi l'invio si ferma con l'errore
  const out = await sendMail({ from: bozza.da, to: b.a, cc: b.cc, subject: b.oggetto, html, text: b.testo, attachments: allegato, ref: `documento:${id}`, logSubject: `${INVIABILI[bozza.documento.kind]} al candidato` });
  if (!out.ok) throw new HttpError(424, `Invio non riuscito da ${bozza.da}: ${out.error || 'errore del servizio di posta'}. Se manca il permesso di invio su quella casella va aggiunto all'app della Suite in Microsoft Entra.`);
  await q('UPDATE generated_documents SET sent_at=now(), sent_to=$2, sent_cc=$3, sent_from=$4, sent_by=$5 WHERE id=$1', [id, b.a, b.cc.join(', ') || null, bozza.da, req.user.id]);
  if (b.tipo !== 'BOZZA' && bozza._d.kind === 'LETTERA_IMPEGNO' && bozza._d.ref_id) await q(`UPDATE commitment_letters SET status = CASE WHEN status='BOZZA' THEN 'INVIATA' ELSE status END, updated_at=now() WHERE id=$1`, [bozza._d.ref_id]);
  await audit(req, 'DOCUMENT_SENT', 'document', id, { kind: bozza._d.kind, tipo: b.tipo, resource_id: bozza._d.resource_id, cc: b.cc.length, registro: Boolean(out.logged) });
  res.json({ ok: true, tipo: b.tipo, formato: pdf ? 'PDF' : 'DOCX', da: bozza.da, a: b.a, cc: b.cc, solo_registro: Boolean(out.logged) });
}));

// Archivia il documento generato nel dossier (PDF se disponibile, altrimenti DOCX)
r.post('/documents/:id/archive', requireWrite, ah(async (req, res) => {
  const d = parse(z.object({ category: z.string().min(2).max(40).default('CONTRATTO_FIRMATO'), signed: z.boolean().default(false), expires_at: z.string().regex(dateRe).optional().nullable() }), req.body);
  const doc = await one('SELECT * FROM generated_documents WHERE id=$1', [Number(req.params.id)]);
  if (!doc) throw notFound();
  const buf = doc.pdf || doc.docx;
  const ext = doc.pdf ? 'pdf' : 'docx';
  const mime = doc.pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const row = await one(`INSERT INTO attachments (resource_id, category, filename, mime, size, data, sha256, expires_at, signed, notes, uploaded_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [doc.resource_id, d.category, `${doc.title} v${doc.version}.${ext}`, mime, buf.length, buf, sha, d.expires_at || null, d.signed, `Generato dall'applicazione (documento #${doc.id})`, req.user.id]);
  await audit(req, 'DOCUMENT_ARCHIVE', 'attachment', row.id, { document_id: doc.id });
  res.status(201).json({ id: row.id });
}));

r.delete('/documents/:id', requireRole('ADMIN', 'LP'), ah(async (req, res) => {
  const d = await one('DELETE FROM generated_documents WHERE id=$1 RETURNING resource_id, title', [Number(req.params.id)]);
  if (!d) throw notFound();
  await audit(req, 'DOCUMENT_DELETE', 'document', req.params.id, d);
  res.json({ ok: true });
}));

r.get('/documents', ah(async (req, res) => {
  const rows = await many(`SELECT g.id, g.resource_id, g.kind, g.version, g.title, g.generated_at, (g.pdf IS NOT NULL) AS has_pdf, r.last_name, r.first_name, r.kind AS resource_kind
    FROM generated_documents g JOIN resources_v r ON r.id=g.resource_id ORDER BY g.generated_at DESC LIMIT 300`);
  res.json(rows);
}));

export default r;

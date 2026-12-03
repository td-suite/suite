// Moduli (home a widget), anagrafiche (sedi, organizzazioni, persone), rubrica, notifiche, audit
import { getSetting, normName } from '../lib/util.js';
import { getCompany, COMPANY_FIELDS, companyOrgId, propostaCompanyOrg, orgFieldsFromCompany, aggiornaOrgTd } from '../lib/company.js';
import { ensureUserForPerson, autoAccountForPerson, createMissingAccounts, syncUserFromPerson } from '../lib/accounts.js';
import { funzioniDi, aggiungiFunzione, togliFunzione, unisciPersone } from '../lib/funzioni.js';
import { syncPositionFromPerson, ensureSiteNodes } from './orgcat.js';
import { geocodeAddress, autoGeocodeSite } from '../lib/geocode.js';
import { applyCentralino } from '../lib/centralino.js';
import { resolveCatalog } from './orgcat.js';
import { Router } from 'express';
import { activeModuleKeys, moduleHref } from '../lib/modules.js';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { ah, bad, audit, parse, notFound, forbidden, readLog } from '../lib/util.js';
import { requireAdmin, isAdmin, hasModule, isDipendente } from '../lib/access.js';
import { indexPersonById, indexSite, indexOrg, removeFromIndex } from '../lib/search.js';
import { isExternal, esternoInAttesa, filterRubricaRow, RUBRICA_PUBLIC_SQL, realignOrgPerimeters } from '../lib/esterni.js';
import multer from 'multer';
import { storeBuffer, sendFile, dropBlobs } from '../lib/moduleStorage.js';
import { extractText, analyzeText, buildProposal, mockEnabled, landlordOrg, AI_NOT_CONFIGURED } from '../lib/leaseAnalysis.js';
import { aiEnabled } from '../lib/claude.js';
import { registryLease, LEASE_SITE_KEYS } from '../lib/leaseSync.js';
import { saveSite, hoursText, impattoChiusura } from '../lib/sites.js';
import { createOrganization, hookBusinessLegalEntity } from '../lib/organizations.js';
import { allineaSediDaOrg } from '../lib/clienti.js';
import { effettiCessazione, adminDaConfermare } from '../lib/cessazione.js';
import { stepAt, parseDate as fParse } from '../modules/finance/lib/schedule.js';
import { storePlan, listPlans, planFile, deletePlan, PLAN_MAX_BYTES } from '../lib/roomPlan.js';

const r = Router();

// ---- Home: i moduli visibili all'utente, raggruppati per area, con contatori (riempiti dal modulo cockpit/legacy quando disponibili)
export const AREAS = [
  { key: 'DIREZIONE', name: 'Direzione', color: '#01212C' },
  { key: 'FINANCE', name: 'Finance', color: '#1C505E' },
  { key: 'RETAIL_FLOW', name: 'Retail and Flow Management', color: '#C77D2A' },
  { key: 'OPERATIONS', name: 'Operations', color: '#2F7D5B' },
  { key: 'HQS', name: 'HQS · Qualità, Sicurezza, SGI', color: '#71B1BD' },
  { key: 'PEOPLE', name: 'People', color: '#8E5BA6' },
];

// Moduli aperti a tutti gli INTERNI ma non agli accessi esterni (salvo grant esplicito): Piano Ferie, Guida GIPO (v0.70.0). Il server li
// rifiuta comunque (soloInterni dei moduli); qui spariscono anche dalla Home e dal catalogo dell'esterno.
export const SOLO_INTERNI = ['ferie', 'gipoguida', 'odv'];   // odv (v0.99.56): il personale lo consulta, gli accessi esterni solo con il profilo (componenti esterni)
// Moduli SOLO per i dipendenti (v0.72.0, Rimborso Spese: "accessibile SOLO ai dipendenti e a nessun altro"): regola più stretta di
// SOLO_INTERNI, apertura automatica senza grant per chi è dipendente (lib/access.js isDipendente: persona DIPENDENTE, ATTIVO o IMPEGNO,
// accesso interno) e chiusura per tutti gli altri, amministratori e titolare compresi se non sono dipendenti. Il server del
// modulo risponde comunque 403 (soloDipendenti); qui il widget sparisce dalla Home e dal catalogo.
export const SOLO_DIPENDENTI = ['rimborsi'];

r.get('/home/modules', ah(async (req, res) => {
  const mods = await many('SELECT key, area, name, tagline, icon, kind, legacy_url, route, restricted, sort_order, scope_type, open_to_all FROM modules WHERE active ORDER BY area, sort_order');
  const u = req.user;
  const active = await activeModuleKeys();   // moduli travasati (MIRROR/LIVE): si aprono dentro la Suite
  const external = isExternal(u);   // esterno (partner ospitante, cliente service): solo i widget con grant o aperti a tutti
  const inAttesa = esternoInAttesa(u);   // accesso di un prospect prima della firma: nessun widget, nemmeno quelli aperti a tutti
  // Non conformità (v0.93.0): chi è responsabile di un'azione correttiva o preventiva vede il widget anche senza profilo (solo "Le mie azioni")
  const ncAzioni = !u.grants.nc && !isAdmin(u) && u.level !== 'OWNER' && active.has('nc') ? await (await import('../modules/nc/lib/azioni.js')).haAzioni(u.person_id).catch(() => false) : false;
  const visible = mods.filter((m) => {
    if (m.key === 'admin') return isAdmin(u);
    if (m.key === 'nc' && ncAzioni) return true;
    if (m.kind === 'PUBLIC') return external ? Boolean(u.grants[m.key]) : true;   // vetrine pubbliche: sempre raggiungibili dagli interni
    if (SOLO_DIPENDENTI.includes(m.key)) return isDipendente(u);   // solo dipendenti: nessun grant, nessuna eccezione per livello
    if (m.open_to_all && external && SOLO_INTERNI.includes(m.key)) return Boolean(u.grants[m.key]);   // aperti a tutti gli interni, non agli esterni
    if (m.open_to_all) return !inAttesa;                  // moduli aperti a tutti gli utenti autenticati (Ticket, Circolari)
    return Boolean(u.grants[m.key]) || (isAdmin(u) && !m.restricted) || (u.level === 'OWNER');
  }).map((m) => ({ ...m, profile: u.grants[m.key]?.profile || (isAdmin(u) ? 'ADMIN' : m.key === 'nc' && ncAzioni ? 'AZIONI' : null), href: m.key === 'nc' && ncAzioni ? '/nc/mie-azioni' : moduleHref(m, active), inside: m.kind === 'NATIVE' || active.has(m.key), module_mode: active.get(m.key) || null }));
  const areas = AREAS.map((a) => ({ ...a, modules: visible.filter((m) => m.area === a.key) })).filter((a) => a.modules.length);
  res.json({ areas, in_attesa_contratto: inAttesa || undefined });
}));

// Catalogo dei moduli (L7): completo agli amministratori; agli altri interni senza URL delle app e configurazione SSO; agli esterni
// solo i moduli che hanno (grant) o aperti a tutti, con nome, icona e profili (servono a mostrare "I miei moduli")
r.get('/modules', ah(async (req, res) => {
  const rows = await many('SELECT * FROM modules ORDER BY area, sort_order');
  if (isAdmin(req.user)) return res.json(rows.map((m) => ({ ...m, sso_secret: undefined, sso_configured: Boolean(m.sso_secret) })));   // catalogo completo per l'amministrazione
  const pub = (m) => ({ key: m.key, area: m.area, name: m.name, tagline: m.tagline, icon: m.icon, kind: m.kind, profiles: m.profiles, open_to_all: m.open_to_all, active: m.active, sort_order: m.sort_order });
  const esterno = isExternal(req.user);
  const inAttesa = esternoInAttesa(req.user);
  res.json(rows.filter((m) => m.active && (!SOLO_DIPENDENTI.includes(m.key) || isDipendente(req.user)) && (!esterno || req.user.grants?.[m.key] || (m.open_to_all && !inAttesa && !SOLO_INTERNI.includes(m.key)))).map(pub));
}));
r.put('/modules/:key', requireAdmin, ah(async (req, res) => {
  const b = parse(z.object({ name: z.string().min(2).optional(), tagline: z.string().nullable().optional(), legacy_url: z.string().url().nullable().optional(),
    active: z.boolean().optional(), sort_order: z.number().int().optional(), sso_secret: z.string().min(24).nullable().optional() }), req.body);
  if (b.sso_secret !== undefined && req.user.level !== 'OWNER') throw bad('Il segreto SSO lo imposta solo il titolare');
  const sets = []; const params = [req.params.key];
  for (const [k, v] of Object.entries(b)) { params.push(v); sets.push(`${k}=$${params.length}`); }
  if (!sets.length) return res.json({ ok: true });
  await q(`UPDATE modules SET ${sets.join(', ')}, updated_at=now() WHERE key=$1`, params);
  await audit(req, 'MODULE_UPDATED', { module: req.params.key, data: { ...b, sso_secret: b.sso_secret ? '(impostato)' : undefined } });
  res.json({ ok: true });
}));

// ---- Sedi: schema, orari e regole del titolo sono in lib/sites.js (funzione unica saveSite, correzione A0)
export { hoursText };
r.get('/sites', ah(async (req, res) => {
  const all = isAdmin(req.user) || req.query.all === '1';
  // Responsabile di sede: dall'organigramma (responsabile del nodo Sede collegato), mai testo libero
  const rows = await many(`SELECT s.*, o.name AS organization_name, ho.name AS host_organization_name, lo.name AS lease_landlord_name, (SELECT count(*)::int FROM users u WHERE u.site_id=s.id AND u.status='ACTIVE') AS users_count,
      (SELECT json_build_object('id', d.id, 'filename', d.filename, 'size', d.size, 'model', d.model, 'created_at', d.created_at) FROM site_documents d WHERE d.site_id=s.id AND d.kind='CONTRATTO_LOCAZIONE' ORDER BY d.created_at DESC LIMIT 1) AS lease_document,
      (SELECT json_build_object('id', d.id, 'filename', d.filename, 'mime', d.mime, 'size', d.size, 'created_at', d.created_at, 'published_room_at', d.published_room_at,
         'versions', (SELECT count(*)::int FROM site_documents v WHERE v.site_id=s.id AND v.kind='PLANIMETRIA'))
         FROM site_documents d WHERE d.site_id=s.id AND d.kind='PLANIMETRIA' ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS planimetria,
      h.person_id AS manager_person_id, h.person_name AS manager_name, h.role_name AS manager_role, h.unit_id AS org_unit_id,
      CASE WHEN s.kind='SERVICE' THEN public.cliente_livello(s.organization_id) END AS cliente_livello   -- stato del cliente letto dal Business Hub (CEO, 08/11/2026)
    FROM sites s LEFT JOIN organizations o ON o.id=s.organization_id LEFT JOIN organizations ho ON ho.id=s.host_organization_id LEFT JOIN organizations lo ON lo.id=s.lease_landlord_org_id
    LEFT JOIN LATERAL (SELECT op.person_id, op.unit_id, pp.last_name || ' ' || pp.first_name AS person_name, jr.name AS role_name FROM org_units u JOIN org_positions op ON op.unit_id=u.id AND op.is_head
        JOIN people pp ON pp.id=op.person_id AND pp.status='ATTIVO' LEFT JOIN job_roles jr ON jr.id=op.role_id WHERE u.kind='SEDE' AND u.site_id=s.id ORDER BY op.sort_order, op.id LIMIT 1) h ON TRUE   -- A8: solo responsabili attivi
    ${all ? '' : 'WHERE s.active'} ORDER BY lower(s.name)`);
  // esterni: solo le sedi del proprio perimetro (ambiti dei grant e sedi della Legal entity), senza responsabile né note
  if (isExternal(req.user)) {
    const mine = new Set((req.user.site_ids || []).map(Number));
    return res.json(rows.filter((s) => mine.has(Number(s.id)) || (req.user.organization_id && Number(s.organization_id) === Number(req.user.organization_id)))
      .map((s) => ({ id: s.id, code: s.code, name: s.name, short_name: s.short_name, kind: s.kind, city: s.city, province: s.province, address: s.address, zip: s.zip, phone: s.phone, email: s.email, opening_hours: s.opening_hours, organization_id: s.organization_id, organization_name: s.organization_name, active: s.active })));
  }
  // canone, garanzie, contratto e metadati della planimetria: solo agli amministratori (Finance Management e Facility li leggono con i propri permessi;
  // il file della planimetria lo scarica ogni utente interno da GET /sites/:id/planimetria)
  const hide = Object.fromEntries([...LEASE_SITE_KEYS.filter((k) => k !== 'tenure'), 'lease_landlord_name', 'lease_document', 'planimetria'].map((k) => [k, undefined]));
  res.json(rows.map((s) => (isAdmin(req.user) ? s : { ...s, ...hide, legacy_refs: undefined, notes: undefined })));
}));
const saveCoords = (id, g) => q('UPDATE sites SET lat=$2, lng=$3, updated_at=now() WHERE id=$1 AND (lat IS NULL OR lng IS NULL)', [id, g.lat, g.lng]);
// Coordinate dall'indirizzo (pulsante nel form Sedi). Non salva: restituisce lat/lng da confermare nel form.
r.post('/geocode', requireAdmin, ah(async (req, res) => {
  const b = parse(z.object({ address: z.string().max(250).nullable().optional(), zip: z.string().max(10).nullable().optional(), city: z.string().max(120).nullable().optional(), province: z.string().max(4).nullable().optional() }), req.body);
  const g = await geocodeAddress(b);
  if (!g) throw bad('Indirizzo non trovato: controlla via, civico e città');
  res.json(g);
}));
// Completa le coordinate mancanti di tutte le sedi (una al secondo, in coda)
r.post('/sites/geocode-missing', requireAdmin, ah(async (req, res) => {
  const rows = await many(`SELECT id, address, zip, city, province FROM sites WHERE (lat IS NULL OR lng IS NULL) AND (address IS NOT NULL OR city IS NOT NULL) ORDER BY id`);
  (async () => { for (const s of rows) { try { const g = await geocodeAddress(s); if (g) await saveCoords(s.id, g); } catch (e) { console.warn('[geocode]', s.id, e.message); } } })();
  res.json({ queued: rows.length });
}));
// Creazione e modifica passano dalla funzione unica del core (lib/sites.js, A0): regole del titolo, audit, Cash, Finance Management,
// organigramma, coordinate, perimetri degli accessi esterni e quadro d'impatto alla chiusura
r.post('/sites', requireAdmin, ah(async (req, res) => {
  const s = await saveSite({ data: req.body, origine: 'Amministrazione > Sedi', req });
  res.status(201).json(s);
}));
r.put('/sites/:id', requireAdmin, ah(async (req, res) => {
  const s = await saveSite({ id: Number(req.params.id), data: req.body, origine: 'Amministrazione > Sedi', req });
  res.json(s);
}));

// B17: quadro d'impatto prima di chiudere una sede (cosa resta collegato: Finance Management, persone, utenti, perimetri, nodo, account e contratti
// PP). Solo lettura: la chiusura vera passa dal PUT (active=false) che imposta closed_at e restituisce lo stesso quadro.
r.get('/sites/:id/impatto-chiusura', requireAdmin, ah(async (req, res) => {
  const s = await one('SELECT id, code, name, active, closed_at FROM sites WHERE id=$1', [Number(req.params.id)]);
  if (!s) throw notFound('Sede non trovata');
  res.json({ sede: s, ...(await impattoChiusura(s.id)) });
}));

// ---- Contratto di locazione in PDF della sede (fonte unica del file: public.site_documents) letto con Claude
const uploadPdf = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
const SITE_DOC_COLS = 'id, site_id, kind, filename, mime, size, sha256, (extracted IS NOT NULL) AS analyzed, extracted_at, model, ocr, created_at';
async function siteOr404(id) { const s = await one('SELECT id, code, name FROM sites WHERE id=$1', [id]); if (!s) throw notFound('Sede non trovata'); return s; }
const pdfOnly = (req, res, next) => uploadPdf.single('file')(req, res, (e) => (e ? next(e.code === 'LIMIT_FILE_SIZE' ? bad('File troppo grande (massimo 20 MB)') : bad(e.message)) : next()));
// Carica il PDF, estrae il testo, chiede a Claude i dati del contratto e restituisce la proposta dei campi della sede. Niente salvataggio
// dei campi: l'utente controlla nel form e salva (al salvataggio il PDF viene collegato anche al contratto di Finance Management).
r.post('/sites/:id/lease-document', requireAdmin, pdfOnly, ah(async (req, res) => {
  const site = await siteOr404(Number(req.params.id));
  if (!req.file) throw bad('Carica il contratto in PDF (campo "file")');
  if (!(req.file.mimetype === 'application/pdf' || /\.pdf$/i.test(req.file.originalname))) throw bad('Formato ammesso: PDF');
  if (!mockEnabled() && !aiEnabled()) throw bad(AI_NOT_CONFIGURED);
  const text = await extractText(req.file.buffer);
  const avvisi = [...text.avvisi];
  const { extracted, model } = await analyzeText(text.text, { userId: req.user.id });
  const stored = await storeBuffer('sites', 'contratti', req.file.originalname, 'application/pdf', req.file.buffer);
  const doc = await one(`INSERT INTO site_documents (site_id, kind, filename, mime, size, sha256, data, blob_path, extracted, extracted_at, model, text_chars, ocr, uploaded_by)
    VALUES ($1,'CONTRATTO_LOCAZIONE',$2,'application/pdf',$3,$4,$5,$6,$7,now(),$8,$9,$10,$11) RETURNING ${SITE_DOC_COLS}`,
  [site.id, req.file.originalname, stored.size, stored.sha256, stored.data, stored.blob_path, JSON.stringify(extracted), model, text.chars, text.ocr, req.user.id]);
  const p = await buildProposal(extracted, { avvisi });
  // avviso sui campi a bassa confidenza con i nomi del form Sedi (quello di buildProposal usa i campi di Finance Management)
  const LABEL = { rent_amount: 'canone', rent_period: 'periodicità', rent_vat: 'IVA', rent_vat_rate: 'aliquota IVA', lease_start: 'decorrenza', lease_years: 'durata', lease_renewal_years: 'rinnovo', lease_notice_months: 'preavviso', lease_end: 'fine del primo periodo', lease_landlord_org_id: 'locatore', lease_registration: 'registrazione', guarantee_bank_amount: 'fideiussione bancaria', guarantee_insurance_amount: 'fideiussione assicurativa', deposit_amount: 'caparra / deposito' };
  const low = Object.entries(p.site_confidence || {}).filter(([, c]) => c.level === 'bassa').map(([k]) => LABEL[k] || k);
  for (let i = avvisi.length - 1; i >= 0; i--) if (/^Campi letti con bassa confidenza/.test(avvisi[i])) avvisi.splice(i, 1);
  if (low.length) avvisi.push(`Campi letti con bassa confidenza, da verificare sul contratto: ${low.join(', ')}`);
  if (p.site_id && p.site_id !== site.id) avvisi.push(`L'immobile del contratto sembra la sede ${p.site_label} (${p.site_how}), non ${site.name}: controlla di aver aperto la sede giusta`);
  if (model === 'mock') avvisi.unshift('Lettura di prova (FINANCE_AI_MOCK): estrattore a espressioni regolari, non il modello Anthropic');
  await audit(req, 'SITE_LEASE_DOCUMENT', { entity: 'site', entityId: site.id, label: `${site.code} ${site.name}`, data: { document_id: doc.id, filename: doc.filename, size: doc.size, model, ocr: text.ocr, chars: text.chars } });
  res.status(201).json({ document_id: doc.id, document: doc, extracted, avvisi, model, pages: text.pages, ocr: text.ocr, text_chars: text.chars,
    proposta: { fields: p.site_fields, confidence: p.site_confidence, landlord: { id: p.landlord_org_id, label: p.landlord_label, how: p.landlord_how, read: extracted?.locatore?.ragione_sociale || null }, initial_steps: p.initial_steps } });
}));
async function siteDoc(req) {
  const siteId = Number(req.params.id);
  const docId = req.query.doc ? Number(req.query.doc) : null;
  const d = await one(`SELECT * FROM site_documents WHERE site_id=$1 AND kind='CONTRATTO_LOCAZIONE' ${docId ? 'AND id=$2' : ''} ORDER BY created_at DESC LIMIT 1`, docId ? [siteId, docId] : [siteId]);
  if (!d) throw notFound('Nessun contratto in PDF per questa sede');
  return d;
}
r.get('/sites/:id/lease-document', requireAdmin, ah(async (req, res) => { await sendFile(res, await siteDoc(req), { inline: req.query.download !== '1' }); }));
r.delete('/sites/:id/lease-document', requireAdmin, ah(async (req, res) => {
  const d = await siteDoc(req);
  await q('DELETE FROM site_documents WHERE id=$1', [d.id]);   // in Finance Management il collegamento (finance.lease_documents) cade in cascata
  await dropBlobs('sites', [d.blob_path]);
  await audit(req, 'SITE_LEASE_DOCUMENT_DELETED', { entity: 'site', entityId: d.site_id, data: { document_id: d.id, filename: d.filename } });
  res.json({ ok: true });
}));
// Legal entity del locatore letto nel PDF (esistente per P.IVA/CF/nome, altrimenti creata da rivedere)
r.post('/sites/:id/lease-document/landlord', requireAdmin, ah(async (req, res) => {
  const d = await siteDoc(req);
  if (!d.extracted?.locatore) throw bad('Il documento non ha dati del locatore');
  const o = await landlordOrg(d.extracted.locatore, { source: 'Amministrazione > Sedi', req });   // B5: FORNITORE, audit e indice in createOrganization
  res.status(o.existing ? 200 : 201).json(o);
}));
// Contratto di Finance Management collegato alla sede (per la scheda Sedi): canone vigente, scatti, documenti
r.get('/sites/:id/lease', requireAdmin, ah(async (req, res) => {
  const l = await registryLease(Number(req.params.id));
  if (!l) return res.json({ lease: null });
  const steps = await many('SELECT valid_from, amount, reason, notes FROM finance.lease_steps WHERE lease_id=$1 ORDER BY valid_from', [l.id]);
  const cur = stepAt(steps, fParse(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })));
  res.json({ lease: { id: l.id, registry_sync: l.registry_sync, kind: l.kind, start_date: l.start_date, period_months: l.period_months, landlord: l.landlord_label, istat: l.istat, current_amount: cur ? Number(cur.amount) : null, steps } });
}));

// ---- Planimetria della sede: fonte unica per tutta la Suite (public.site_documents kind PLANIMETRIA, lib/roomPlan.js). La corrente è la
// più recente; a ogni caricamento va in Room Planning (se avviato) e Facility la mostra nella scheda dell'immobile.
const uploadPlan = multer({ storage: multer.memoryStorage(), limits: { fileSize: PLAN_MAX_BYTES, files: 1 } });
const planOnly = (req, res, next) => uploadPlan.single('file')(req, res, (e) => (e ? next(e.code === 'LIMIT_FILE_SIZE' ? bad(`File troppo grande (massimo ${PLAN_MAX_BYTES / 1024 / 1024} MB)`) : bad(e.message)) : next()));
r.post('/sites/:id/planimetria', requireAdmin, planOnly, ah(async (req, res) => {
  const site = await siteOr404(Number(req.params.id));
  if (!req.file) throw bad('Carica la planimetria in PDF o come immagine (campo "file")');
  const out = await storePlan(site.id, req.file, { userId: req.user.id, source: 'Amministrazione > Sedi' });
  await audit(req, 'SITE_PLANIMETRIA', { entity: 'site', entityId: site.id, label: `${site.code} ${site.name}`, data: { document_id: out.document.id, filename: out.document.filename, size: out.document.size, room: out.room?.published || false } });
  res.status(201).json(out);
}));
// File inline (corrente o ?doc=id) oppure ?list=1 per l'elenco delle versioni. Lettura per tutti gli utenti interni (non gli esterni).
r.get('/sites/:id/planimetria', ah(async (req, res) => {
  if (isExternal(req.user)) throw forbidden('Planimetria non disponibile per gli accessi esterni');
  const site = await siteOr404(Number(req.params.id));
  if (req.query.list === '1') return res.json({ site_id: site.id, rows: await listPlans(site.id) });
  const d = await planFile(site.id, req.query.doc ? Number(req.query.doc) : null);
  await sendFile(res, d, { inline: req.query.download !== '1' });
}));
r.delete('/sites/:id/planimetria', requireAdmin, ah(async (req, res) => {
  const site = await siteOr404(Number(req.params.id));
  const out = await deletePlan(site.id, req.query.doc ? Number(req.query.doc) : null);
  await audit(req, 'SITE_PLANIMETRIA_DELETED', { entity: 'site', entityId: site.id, label: `${site.code} ${site.name}`, data: { document_id: out.deleted.id, filename: out.deleted.filename, was_current: out.deleted.was_current, room_republished: out.room?.republished_id || null } });
  res.json({ ok: true, ...out });
}));
// Unione di due sedi duplicate: la sorgente confluisce nella destinazione (riferimenti legacy, utenti, persone)

// ---- Organizzazioni
const orgSchema = z.object({
  kind: z.enum(['GRUPPO', 'SOCIETA', 'CLIENTE', 'PARTNER', 'FORNITORE', 'TARGET', 'ALTRO']).optional(), code: z.string().max(40).nullable().optional(), name: z.string().min(2).max(250),
  vat_number: z.string().max(20).nullable().optional(), tax_code: z.string().max(20).nullable().optional(), sdi: z.string().max(10).nullable().optional(), pec: z.string().nullable().optional(),
  email: z.string().nullable().optional(), phone: z.string().nullable().optional(), address: z.string().nullable().optional(), zip: z.string().nullable().optional(), city: z.string().nullable().optional(),
  province: z.string().max(4).nullable().optional(), website: z.string().nullable().optional(), active: z.boolean().optional(), needs_review: z.boolean().optional(), notes: z.string().nullable().optional(),
  // coordinate bancarie della Legal entity (lette da Business e Cash)
  iban: z.string().max(40).nullable().optional().transform((v) => (v ? v.replace(/\s+/g, '').toUpperCase() : v)).refine((v) => !v || /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v), 'IBAN non valido'),
  bic: z.string().max(11).nullable().optional().transform((v) => (v ? v.replace(/\s+/g, '').toUpperCase() : v)), bank_name: z.string().max(160).nullable().optional(),
});
// Openapi (v0.80.0): dopo la risposta, senza mai bloccare né far fallire il salvataggio
function registroInBackground(orgId, req) {
  setTimeout(() => import('../lib/openapi.js').then(async (m) => { const S = await m.impostazioniOpenapi(); if (S.attivo && S.verifica_automatica) await m.verificaOrganizzazione(orgId, { req: { user: req.user, ip: req.ip }, origine: 'salvataggio della Legal entity' }); }).catch((e) => console.warn('[openapi] verifica', orgId, e.message)), 50);
}
r.get('/organizations', ah(async (req, res) => {
  // hosted_sites_count: punti prelievo TD ospitati dalla Legal entity (cash.site_ext.host_org_id), se Cash è avviato
  const hosted = `(SELECT count(*)::int FROM sites hs WHERE hs.host_organization_id=o.id AND hs.active)`;
  const rows = await many(`SELECT o.*, (SELECT count(*)::int FROM sites s WHERE s.organization_id=o.id) AS sites_count, (SELECT count(*)::int FROM users u WHERE u.organization_id=o.id) AS users_count, ${hosted} AS hosted_sites_count FROM organizations o ORDER BY lower(o.name)`);
  // un accesso esterno (partner, cliente service) vede solo la propria Legal entity e le società del gruppo: mai l'elenco dei clienti
  const visibili = isExternal(req.user) ? rows.filter((o) => o.id === req.user.organization_id || ['GRUPPO', 'SOCIETA'].includes(o.kind)) : rows;
  res.json(isAdmin(req.user) ? rows : visibili.map((o) => ({ id: o.id, kind: o.kind, code: o.code, name: o.name, city: o.city, province: o.province })));
}));
// B5: la creazione passa da createOrganization (lib/organizations.js): se esiste già una Legal entity con la stessa P.IVA, lo stesso codice
// fiscale o lo stesso nome la risposta è 409 con la riga esistente (forza_duplicato: true crea comunque, con la spunta "da rivedere");
// un nome molto simile crea la riga con la spunta "da rivedere" e la nota del possibile doppione.
r.post('/organizations', requireAdmin, ah(async (req, res) => {
  const b = parse(orgSchema, req.body);
  const forza = req.body?.forza_duplicato === true;
  const out = await createOrganization(b, { origine: 'Amministrazione > Legal entity', req, dedupe: !forza, needsReview: forza });
  if (!out.created) return res.status(409).json({ error: `Esiste già la Legal entity "${out.org.name}" (#${out.org.id}) con ${out.come === 'nome' ? 'lo stesso nome' : `la stessa ${out.come}`}: usa quella oppure conferma la creazione del doppione`, code: 'DUPLICATO', esistente: { id: out.org.id, name: out.org.name, kind: out.org.kind }, come: out.come });
  registroInBackground(out.org.id, req);   // Openapi: compila dal registro imprese i campi rimasti vuoti (se il connettore è attivo)
  res.status(201).json({ ...out.org, simili: out.simili, scheda_business: out.scheda_business || null });
}));
r.put('/organizations/:id', requireAdmin, ah(async (req, res) => {
  const b = parse(orgSchema.partial(), req.body);
  const sets = []; const params = [Number(req.params.id)];
  for (const [k, v] of Object.entries(b)) { params.push(v); sets.push(`${k}=$${params.length}`); }
  if (!sets.length) return res.json({ ok: true });
  const prima = await one('SELECT kind, active, vat_number, tax_code FROM organizations WHERE id=$1', [Number(req.params.id)]);
  const o = await one(`UPDATE organizations SET ${sets.join(', ')}, updated_at=now() WHERE id=$1 RETURNING *`, params);
  if (!o) throw notFound();
  // Legal entity diventata CLIENTE (o riattivata): scheda nel Business Hub se manca (hook senza dipendenza rigida, CEO 09/11/2026)
  let scheda_business = null;
  if (o.kind === 'CLIENTE' && o.active !== false && (prima?.kind !== 'CLIENTE' || prima?.active === false)) scheda_business = await hookBusinessLegalEntity(o.id, { evento: 'cambio di tipo' });
  await audit(req, 'ORG_UPDATED', { entity: 'organization', entityId: o.id, label: o.name, data: b });
  if ((b.vat_number !== undefined && (b.vat_number || '') !== (prima?.vat_number || '')) || (b.tax_code !== undefined && (b.tax_code || '') !== (prima?.tax_code || ''))) registroInBackground(o.id, req);   // partita IVA o codice fiscale cambiati: nuova verifica sul registro
  indexOrg(o).catch(() => {});
  // A7 (d): le sedi SERVICE con l'indirizzo ereditato seguono il nuovo indirizzo della Legal entity (saveSite, audit SITE_UPDATED)
  let sedi_service_allineate = 0;
  if (['address', 'zip', 'city', 'province'].some((k) => b[k] !== undefined)) sedi_service_allineate = await allineaSediDaOrg(o.id, { req }).catch((e) => { console.warn('[sedi SERVICE]', o.id, e.message); return 0; });
  res.json({ ...o, sedi_service_allineate, scheda_business });
}));

// ---- Scheda Legal entity ↔ Business Hub (CEO, 09/11/2026): account della Legal entity per "Apri nel Business Hub" e "Aggiungi la linea …".
// Import dinamico del modulo: senza Business Hub LIVE la sezione dice "modulo non avviato".
async function businessLegalEntity() {
  const { getModuleState } = await import('../lib/modules.js');
  const st = await getModuleState('business');
  if (st.mode !== 'LIVE' || st.schema_ready === false) return null;
  return import('../modules/business/lib/schedeAnagrafica.js');
}
r.get('/organizations/:id/business', requireAdmin, ah(async (req, res) => {
  const m = await businessLegalEntity();
  if (!m) return res.json({ disponibile: false, motivo: 'Business Hub non avviato', accounts: [], aggiungibili: [] });
  res.json({ disponibile: true, ...(await m.accountsDiLegalEntity(Number(req.params.id))) });
}));
r.post('/organizations/:id/business', requireAdmin, ah(async (req, res) => {
  const b = parse(z.object({ linea: z.enum(['SRV', 'MDL']) }), req.body);
  const m = await businessLegalEntity();
  if (!m) throw bad('Business Hub non avviato');
  const o = await one('SELECT id, name FROM organizations WHERE id=$1', [Number(req.params.id)]);
  if (!o) throw notFound();
  const out = await m.creaScheda(o.id, { linea: b.linea, fonte: 'Amministrazione > Legal entity, "Aggiungi la linea"' });
  await audit(req, 'BUSINESS_LINEA_AGGIUNTA', { entity: 'organization', entityId: o.id, label: o.name, data: out });
  res.status(out.creato ? 201 : 200).json(out);
}));

// ---- B5b: fusione di Legal entity duplicate (decisione 9). Anteprima (prova, nessuna scrittura) e poi esecuzione con conferma "UNISCI".
// Amministratori; l'esecuzione la fanno il titolare e gli Admin (livelli OWNER e ADMIN), come le correzioni della Diagnostica.
const fusioneSchema = z.object({ tieni: z.coerce.number().int().positive(), assorbi: z.coerce.number().int().positive(), conferma: z.string().optional() });
r.post('/organizations/fusione/anteprima', requireAdmin, ah(async (req, res) => {
  const b = parse(fusioneSchema, req.body);
  const { fondiLegalEntity } = await import('../lib/fusioneOrg.js');
  res.json(await fondiLegalEntity(b.tieni, b.assorbi, { prova: true, req }));
}));
r.post('/organizations/fusione', requireAdmin, ah(async (req, res) => {
  const b = parse(fusioneSchema, req.body);
  if (!['OWNER', 'ADMIN'].includes(req.user.level)) throw forbidden('La fusione la eseguono il titolare e gli amministratori Admin');
  if (b.conferma !== 'UNISCI') throw bad('Conferma mancante: scrivi UNISCI');
  const { fondiLegalEntity } = await import('../lib/fusioneOrg.js');
  const rep = await fondiLegalEntity(b.tieni, b.assorbi, { prova: false, req });
  if (!rep.eseguita) return res.status(409).json({ error: `Fusione non eseguita: ${rep.conflitti.map((x) => `${x.tabella} (${x.motivo})`).join('; ')}`, code: 'CONFLITTO', rapporto: rep });
  res.json(rep);
}));

// ---- Persone e rubrica (modulo "rubrica"; i dati contrattuali restano in Contracts: qui solo chi è, dove, cosa fa)
const personSchema = z.object({
  kind: z.enum(['DIPENDENTE', 'LP', 'MEDICO', 'SANITARIO', 'TIROCINANTE', 'ESTERNO']).optional(), status: z.enum(['CANDIDATO', 'IMPEGNO', 'ATTIVO', 'CESSATO']).optional(),
  last_name: z.string().trim().min(1).max(120), first_name: z.string().trim().min(1).max(120), title: z.string().max(20).nullable().optional(),   // max: L12 sex: z.enum(['F', 'M']).nullable().optional(),
  email: z.string().email().max(200).nullable().optional(), phone: z.string().max(40).nullable().optional(), phone_office: z.string().max(40).nullable().optional(), phone_ext: z.string().max(10).nullable().optional(), area: z.string().max(160).nullable().optional(),
  job_title: z.string().nullable().optional(), role_id: z.number().int().nullable().optional(), unit_id: z.number().int().nullable().optional(), unit: z.string().max(160).nullable().optional(), discipline: z.string().nullable().optional(), manager_person_id: z.number().int().nullable().optional(), no_manager: z.boolean().optional(), site_id: z.number().int().nullable().optional(),
  organization_id: z.number().int().nullable().optional(), tax_code: z.string().max(16).nullable().optional(), needs_review: z.boolean().optional(),
  birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), birth_place: z.string().max(120).nullable().optional(), vat_number: z.string().max(20).nullable().optional(),
  address: z.string().max(250).nullable().optional(), zip: z.string().max(10).nullable().optional(), city: z.string().max(120).nullable().optional(), province: z.string().max(4).nullable().optional(),
  hired_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), terminated_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});
// Rubrica completa (cellulare personale compreso) solo con il widget Rubrica o agli amministratori (M10)
const senzaRubrica = (u) => !isAdmin(u) && !u?.grants?.rubrica;
const senzaCellulare = (row) => (row ? { ...row, phone: null } : row);
const PERSONAL_COLS = 'p.sex, p.birth_date, p.birth_place, p.tax_code, p.vat_number, p.address, p.zip, p.city, p.province, p.hired_at, p.terminated_at';
const RUBRICA_COLS = `p.id, p.kind, p.status, p.last_name, p.first_name, p.title, p.email, p.phone, p.phone_office, p.phone_ext, p.area, p.job_title, p.role_id, p.unit_id, (SELECT name FROM org_units ou WHERE ou.id=p.unit_id) AS unit_name, org_unit_path(p.unit_id) AS unit_path, p.discipline, people_manager(p.id) AS manager_person_id, p.manager_person_id AS manager_override_id, p.no_manager, people_manager_auto(p.id) AS manager_auto_id, (SELECT ma.last_name || ' ' || ma.first_name FROM people ma WHERE ma.id = people_manager_auto(p.id)) AS manager_auto_name, p.site_id, p.organization_id, p.photo_file_id,
  s.name AS site_name, s.city AS site_city, o.name AS organization_name, (SELECT mm.last_name || ' ' || mm.first_name FROM people mm WHERE mm.id = people_manager(p.id)) AS manager_name,
  (SELECT u.id FROM users u WHERE u.person_id=p.id LIMIT 1) AS user_id, (SELECT u.level FROM users u WHERE u.person_id=p.id LIMIT 1) AS user_level, (SELECT u.avatar_file_id FROM users u WHERE u.person_id=p.id LIMIT 1) AS avatar_file_id,
  (SELECT coalesce(json_agg(json_build_object('id', op.id, 'unit_id', op.unit_id, 'unit_name', ou.name, 'unit_kind', ou.kind, 'parent_name', pu.name, 'role_id', op.role_id, 'role_name', jr.name, 'is_head', op.is_head) ORDER BY op.is_head DESC, ou.kind, ou.name), '[]')
     FROM org_positions op JOIN org_units ou ON ou.id=op.unit_id LEFT JOIN org_units pu ON pu.id=ou.parent_id LEFT JOIN job_roles jr ON jr.id=op.role_id WHERE op.person_id=p.id) AS positions`;
r.get('/people', ah(async (req, res) => {
  const { qtext = '', area = '', role_id = '', kind = '', site_id = '', unit_id = '', status = 'ATTIVO', all = '' } = req.query;
  const params = []; const where = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (qtext) where.push(`lower(unaccent(p.last_name || ' ' || p.first_name || ' ' || coalesce(p.email,'') || ' ' || coalesce(p.job_title,'') || ' ' || coalesce(p.area,''))) LIKE lower(unaccent(${p(`%${qtext}%`)}))`);
  if (area) where.push(`p.area = ${p(area)}`);
  if (role_id) where.push(`p.role_id = ${p(Number(role_id))}`);
  if (kind) where.push(`p.kind = ${p(kind)}`);
  if (site_id) where.push(`p.site_id = ${p(Number(site_id))}`);
  if (unit_id) where.push(`(p.unit_id = ${p(Number(unit_id))} OR EXISTS (SELECT 1 FROM org_positions op WHERE op.person_id=p.id AND op.unit_id = ${p(Number(unit_id))}))`);
    // Chi è in fase "Lettera di impegno" (stato IMPEGNO) non figura in nessun elenco della Suite: vive solo in Gestione del Personale >
  // Lettere di impegno finché non viene assunto (CEO, 20/11/2026; sostituisce la regola dell'08/11/2026)
  if (status && !all) where.push(`p.status = ${p(status)}`);
  where.push(`p.status <> 'IMPEGNO'`);
  // Esterni (partner ospitanti, clienti service): solo le persone attive delle unità con "contatto pubblico", e di ciascuna solo
  // nome, ruolo, email e telefono ufficio (lib/esterni.js). Nessuna ricerca fuori da quel perimetro.
  const external = isExternal(req.user);
  if (external) { where.push(RUBRICA_PUBLIC_SQL); where.push(`p.status = 'ATTIVO'`); }
  const rows = await many(`SELECT ${RUBRICA_COLS}${isAdmin(req.user) ? `, ${PERSONAL_COLS}` : ''} FROM people p LEFT JOIN sites s ON s.id=p.site_id LEFT JOIN organizations o ON o.id=p.organization_id LEFT JOIN people m ON m.id=p.manager_person_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY lower(p.last_name), lower(p.first_name) LIMIT 1000`, params);
  // Dati personali minimi per chi non è amministratore: niente codice fiscale, niente date; telefoni visibili (rubrica aziendale)
  // solo a chi ha il widget Rubrica: senza grant restano i contatti d'ufficio, mai il cellulare personale (debug pre-produzione, M10)
  res.json(external ? rows.map(filterRubricaRow) : senzaRubrica(req.user) ? rows.map(senzaCellulare) : rows);
}));
// Accesso dalla persona (amministratori): crea o aggancia l'utente, con password provvisoria per gli esterni
r.post('/people/accounts/missing', requireAdmin, ah(async (req, res) => {
  const out = await createMissingAccounts({ actor: req.user, sendInvite: req.body?.send_invite === true });
  await audit(req, 'ACCOUNTS_CREATED_BULK', { entity: 'user', label: `${out.created} accessi creati`, data: out });
  res.json(out);
}));
r.post('/people/:id/account', requireAdmin, ah(async (req, res) => {
  try {
    const out = await ensureUserForPerson(Number(req.params.id), { actor: req.user, onlyIfActive: false, sendInvite: req.body?.send_invite !== false });
    res.status(out.created ? 201 : 200).json({ user_id: out.user.id, created: out.created, provider: out.provider, temporaryPassword: out.temporaryPassword });
  } catch (e) { throw bad(e.message); }
}));
// ---- v0.99.35 · Funzioni della persona: una persona, più funzioni, ciascuna con la propria mail e il proprio accesso
r.get('/people/:id/functions', requireAdmin, ah(async (req, res) => { res.json(await funzioniDi(Number(req.params.id))); }));
r.post('/people/:id/functions', requireAdmin, ah(async (req, res) => {
  const b = parse(z.object({ label: z.string().trim().min(2).max(120), email: z.string().trim().email(), site_id: z.number().int().nullable().optional(), crea_accesso: z.boolean().optional(), send_invite: z.boolean().optional() }), req.body);
  const id = Number(req.params.id);
  const f = await aggiungiFunzione(id, b, req.user);
  await audit(req, 'PERSON_FUNCTION_ADDED', { entity: 'person', entityId: id, label: `${b.label} · ${f.email}`, data: { function_id: f.id } });
  let accesso = null;
  if (b.crea_accesso) { try { const out = await ensureUserForPerson(id, { actor: req.user, onlyIfActive: false, sendInvite: b.send_invite !== false, functionId: f.id }); accesso = { user_id: out.user.id, created: out.created, temporaryPassword: out.temporaryPassword }; } catch (e) { accesso = { errore: e.message }; } }
  res.status(201).json({ ...f, accesso });
}));
r.put('/people/:id/function-label', requireAdmin, ah(async (req, res) => {
  const b = parse(z.object({ label: z.string().trim().max(120).nullable() }), req.body);
  const r2 = await q('UPDATE people SET function_label=$2, updated_at=now() WHERE id=$1', [Number(req.params.id), b.label || null]);
  if (!r2.rowCount) throw notFound();
  res.json({ ok: true });
}));
r.post('/people/:id/functions/:fid/account', requireAdmin, ah(async (req, res) => {
  try {
    const out = await ensureUserForPerson(Number(req.params.id), { actor: req.user, onlyIfActive: false, sendInvite: req.body?.send_invite !== false, functionId: Number(req.params.fid) });
    res.status(out.created ? 201 : 200).json({ user_id: out.user.id, created: out.created, provider: out.provider, temporaryPassword: out.temporaryPassword });
  } catch (e) { throw bad(e.message); }
}));
r.delete('/people/:id/functions/:fid', requireAdmin, ah(async (req, res) => {
  const f = await togliFunzione(Number(req.params.id), Number(req.params.fid));
  await audit(req, 'PERSON_FUNCTION_REMOVED', { entity: 'person', entityId: Number(req.params.id), label: `${f.label} · ${f.email}` });
  res.json({ ok: true });
}));
// Unisce un'altra scheda della stessa persona in questa: la mail dell'altra diventa una funzione, il suo utente resta. dry: anteprima.
r.post('/people/:id/merge', requireAdmin, ah(async (req, res) => {
  const b = parse(z.object({ from_id: z.number().int().positive(), label: z.string().trim().max(120).optional(), label_keep: z.string().trim().max(120).optional(), dry: z.boolean().optional(), nomi_diversi_ok: z.boolean().optional() }), req.body);
  const id = Number(req.params.id);
  const out = await unisciPersone(id, b.from_id, b, req.user);
  if (!out.dry) {
    await removeFromIndex('person', b.from_id).catch(() => {});
    await syncUserFromPerson(id).catch(() => {});
    await indexPersonById(id).catch(() => {});
    await audit(req, 'PEOPLE_MERGED', { entity: 'person', entityId: id, label: `${out.assorbita.nome} (#${out.assorbita.id}) unita a #${id}`, data: out });
  }
  res.json(out);
}));

// ---- Eliminazioni (amministratori). Un elemento referenziato da dati operativi non si elimina: si disattiva.
async function moduleRefs(table, col, id, estensioni = null) {
  // tabelle di qualsiasi schema (moduli compresi) con FK verso public.<table>: quante righe puntano a questo id
  const fks = (await q(`SELECT tc.table_schema, tc.table_name, kcu.column_name FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON kcu.constraint_name=tc.constraint_name AND kcu.constraint_schema=tc.constraint_schema
      JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=tc.constraint_name AND ccu.constraint_schema=tc.constraint_schema
      WHERE tc.constraint_type='FOREIGN KEY' AND ccu.table_schema='public' AND ccu.table_name=$1 AND ccu.column_name=$2`, [table, col])).rows;
  const out = [];
  for (const f of fks) {
    if (f.table_schema === 'public' && ['grant_scopes', 'users', 'people', 'sites', 'read_log', 'audit_log', 'search_index', 'notifications', 'files', 'api_keys', 'ingest_batches', 'module_state', 'grants', 'app_settings', 'org_units', 'org_positions'].includes(f.table_name)) continue;
    // C4: le estensioni dei moduli (<schema>.*_ext) vanno via in cascata: si contano a parte (estensioni) e chiedono la conferma
    if (/_ext$/.test(f.table_name) || f.table_name === 'person_areas') {
      if (estensioni) { const n = (await q(`SELECT count(*)::int AS n FROM "${f.table_schema}"."${f.table_name}" WHERE "${f.column_name}"=$1`, [id]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n; if (n) estensioni.push(`${f.table_schema === 'public' ? '' : f.table_schema + ': '}impostazioni del modulo (${f.table_name})`); }
      continue;
    }
    const n = (await q(`SELECT count(*)::int AS n FROM "${f.table_schema}"."${f.table_name}" WHERE "${f.column_name}"=$1`, [id]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n;
    if (n) out.push(`${f.table_schema === 'public' ? '' : f.table_schema + ': '}${f.table_name} (${n})`);
  }
  return out;
}
r.delete('/sites/:id', requireAdmin, ah(async (req, res) => {
  const id = Number(req.params.id);
  const s = await one('SELECT * FROM sites WHERE id=$1', [id]); if (!s) throw notFound();
  const ext = [];
  const refs = await moduleRefs('sites', 'id', id, ext);
  if (refs.length) throw bad(`La sede ha dati collegati (${refs.join(', ')}): disattivala invece di eliminarla`);
  if (ext.length && req.query.conferma !== '1') return res.status(409).json({ error: `Eliminando la sede si cancellano anche: ${ext.join(', ')}`, code: 'ESTENSIONI', estensioni: ext });
  await q('UPDATE people SET site_id=NULL WHERE site_id=$1', [id]); await q('UPDATE users SET site_id=NULL WHERE site_id=$1', [id]);
  await q('DELETE FROM grant_scopes WHERE scope_type=\'SITE\' AND scope_id=$1', [id]);
  await q('DELETE FROM sites WHERE id=$1', [id]);
  await audit(req, 'SITE_DELETED', { entity: 'site', entityId: id, label: `${s.code} · ${s.name}`, data: { estensioni: ext } });
  res.json({ ok: true });
}));
r.delete('/organizations/:id', requireAdmin, ah(async (req, res) => {
  const id = Number(req.params.id);
  const o = await one('SELECT * FROM organizations WHERE id=$1', [id]); if (!o) throw notFound();
  // Sedi collegate (anche disattivate: l'elenco Sedi le nasconde, qui contano). Se non hanno dati nei moduli si eliminano insieme alla
  // Legal entity dopo la conferma; se li hanno, il messaggio dice quale sede e perché (09/11/2026, "se ti dico elimina, elimina").
  const sedi = await many('SELECT id, code, name, active FROM sites WHERE organization_id=$1 ORDER BY id', [id]);
  const ext = [];
  const refs = await moduleRefs('organizations', 'id', id, ext);
  if (refs.length) throw bad(`L'organizzazione ha dati collegati (${refs.join(', ')}): disattivala invece di eliminarla`);
  const sediExt = [];
  for (const sd of sedi) {
    const extS = [];
    const refsS = await moduleRefs('sites', 'id', sd.id, extS);
    const etichetta = `${sd.code} · ${sd.name}${sd.active ? '' : ' (disattivata)'}`;
    if (refsS.length) throw bad(`La sede collegata ${etichetta} ha dati nei moduli (${refsS.join(', ')}): spostala o disattiva la Legal entity`);
    sediExt.push({ ...sd, etichetta, ext: extS });
  }
  const avvisi = [...sediExt.map((sd) => `la sede ${sd.etichetta}${sd.ext.length ? ` (con ${sd.ext.join(', ')})` : ''}`), ...ext];
  if (avvisi.length && req.query.conferma !== '1') return res.status(409).json({ error: `Eliminando la Legal entity si cancellano anche: ${avvisi.join(', ')}`, code: 'ESTENSIONI', estensioni: avvisi, sedi: sediExt.map((sd) => ({ id: sd.id, code: sd.code, name: sd.name, active: sd.active })) });
  for (const sd of sediExt) {
    await q('UPDATE people SET site_id=NULL WHERE site_id=$1', [sd.id]); await q('UPDATE users SET site_id=NULL WHERE site_id=$1', [sd.id]);
    await q('DELETE FROM grant_scopes WHERE scope_type=\'SITE\' AND scope_id=$1', [sd.id]);
    await q('DELETE FROM sites WHERE id=$1', [sd.id]);
    await audit(req, 'SITE_DELETED', { entity: 'site', entityId: sd.id, label: sd.etichetta, data: { estensioni: sd.ext, con_legal_entity: o.name } });
  }
  await q('UPDATE people SET organization_id=NULL WHERE organization_id=$1', [id]); await q('UPDATE users SET organization_id=NULL WHERE organization_id=$1', [id]);
  await q('DELETE FROM grant_scopes WHERE scope_type=\'ORG\' AND scope_id=$1', [id]);
  await q('DELETE FROM organizations WHERE id=$1', [id]);
  await audit(req, 'ORGANIZATION_DELETED', { entity: 'organization', entityId: id, label: o.name, data: { estensioni: ext } });
  res.json({ ok: true });
}));
// Duplicati: stessa persona (cognome e nome, email e CF compatibili) caricata più volte. Si tiene la scheda più vecchia,
// le copie senza dati collegati vengono eliminate; il responsabile e gli utenti che puntavano alle copie passano alla scheda tenuta.
r.post('/people/dedupe', requireAdmin, ah(async (req, res) => {
  const rows = await many(`SELECT id, last_name, first_name, lower(email) AS email, upper(tax_code) AS cf FROM people ORDER BY id`);
  const groups = new Map();
  for (const p of rows) {
    const key = `${normName(p.last_name)}|${normName(p.first_name)}`;
    const g = groups.get(key) || []; g.push(p); groups.set(key, g);
  }
  let removed = 0, kept = 0; const blocked = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const keep = g[0]; kept++;
    for (const dup of g.slice(1)) {
      // omonimi veri: email o CF diversi e valorizzati su entrambi → non si toccano
      if ((dup.email && keep.email && dup.email !== keep.email) || (dup.cf && keep.cf && dup.cf !== keep.cf)) continue;
      const refs = await moduleRefs('people', 'id', dup.id);
      if (refs.length) { blocked.push(`${dup.last_name} ${dup.first_name} (${refs.join(', ')})`); continue; }
      await q('UPDATE people SET manager_person_id=$2 WHERE manager_person_id=$1', [dup.id, keep.id]);
      await q('UPDATE users SET person_id=$2 WHERE person_id=$1 AND NOT EXISTS (SELECT 1 FROM users x WHERE x.person_id=$2)', [dup.id, keep.id]);
      await q('UPDATE users SET person_id=NULL WHERE person_id=$1', [dup.id]);
      // campi vuoti della scheda tenuta completati dalla copia
      await q(`UPDATE people k SET email=coalesce(k.email,d.email), tax_code=coalesce(k.tax_code,d.tax_code), phone=coalesce(k.phone,d.phone), phone_office=coalesce(k.phone_office,d.phone_office), phone_ext=coalesce(k.phone_ext,d.phone_ext),
        area=coalesce(k.area,d.area), job_title=coalesce(k.job_title,d.job_title), discipline=coalesce(k.discipline,d.discipline), site_id=coalesce(k.site_id,d.site_id), manager_person_id=coalesce(k.manager_person_id,d.manager_person_id), title=coalesce(k.title,d.title), updated_at=now()
        FROM people d WHERE k.id=$1 AND d.id=$2`, [keep.id, dup.id]);
      await q('DELETE FROM people WHERE id=$1', [dup.id]);
      await removeFromIndex('person', dup.id).catch(() => {});
      removed++;
    }
  }
  await audit(req, 'PEOPLE_DEDUPED', { entity: 'person', label: `${removed} copie eliminate`, data: { removed, blocked } });
  res.json({ removed, groups: kept, blocked });
}));
r.delete('/people/:id', requireAdmin, ah(async (req, res) => {
  const id = Number(req.params.id);
  const p = await one('SELECT * FROM people WHERE id=$1', [id]); if (!p) throw notFound();
  const u = await one('SELECT id, level FROM users WHERE person_id=$1', [id]);
  if (u?.level === 'OWNER') throw bad('La persona del titolare non si elimina');
  const refs = await moduleRefs('people', 'id', id);
  // Omonimo (stesso cognome e nome, altra scheda): i dati collegati passano a lui invece di sparire (caso del doppione da importazione)
  const omonimo = await one(`SELECT id, last_name, first_name, email FROM people WHERE id<>$1 AND lower(unaccent(last_name))=lower(unaccent($2)) AND lower(unaccent(first_name))=lower(unaccent($3)) ORDER BY (status='ATTIVO') DESC, id LIMIT 1`, [id, p.last_name, p.first_name])
    .catch(() => one(`SELECT id, last_name, first_name, email FROM people WHERE id<>$1 AND lower(last_name)=lower($2) AND lower(first_name)=lower($3) ORDER BY (status='ATTIVO') DESC, id LIMIT 1`, [id, p.last_name, p.first_name]));
  let spostati = null, cancellati = null;
  if (refs.length) {
    // "Se ti dico elimina, elimina" (CEO, 08/11/2026): con ?forza=1 si procede comunque; prima la conferma con il quadro di ciò che succede
    if (req.query.forza !== '1') {
      return res.status(409).json({ code: 'DATI_COLLEGATI', error: `La persona ha dati collegati (${refs.join(', ')})`, dati: refs,
        omonimo: omonimo ? { id: omonimo.id, nome: `${omonimo.last_name} ${omonimo.first_name}`, email: omonimo.email } : null,
        effetto: omonimo ? `Eliminando comunque, i dati collegati passano a ${omonimo.last_name} ${omonimo.first_name}${omonimo.email ? ` (${omonimo.email})` : ''}.` : 'Eliminando comunque, i dati collegati vengono cancellati in modo definitivo.' });
    }
    spostati = []; cancellati = [];
    const fks = (await q(`SELECT tc.table_schema, tc.table_name, kcu.column_name FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu ON kcu.constraint_name=tc.constraint_name AND kcu.constraint_schema=tc.constraint_schema
        JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=tc.constraint_name AND ccu.constraint_schema=tc.constraint_schema
        WHERE tc.constraint_type='FOREIGN KEY' AND ccu.table_schema='public' AND ccu.table_name='people' AND ccu.column_name='id'`)).rows;
    for (const f of fks) {
      if (f.table_schema === 'public' && ['users', 'people', 'grant_scopes', 'org_positions', 'search_index', 'audit_log', 'notifications', 'read_log'].includes(f.table_name)) continue;
      const tab = `"${f.table_schema}"."${f.table_name}"`; const col = `"${f.column_name}"`;
      const n = (await q(`SELECT count(*)::int AS n FROM ${tab} WHERE ${col}=$1`, [id]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n;
      if (!n) continue;
      let mossi = 0;
      if (omonimo) {
        // riga per riga: se la stessa riga esiste già per l'omonimo (vincolo di unicità) la copia si cancella
        const ids = (await q(`SELECT ctid::text AS t FROM ${tab} WHERE ${col}=$1`, [id])).rows.map((r) => r.t);
        for (const t of ids) {
          try { await q(`UPDATE ${tab} SET ${col}=$2 WHERE ctid=$1::tid`, [t, omonimo.id]); mossi++; }
          catch { await q(`DELETE FROM ${tab} WHERE ctid=$1::tid`, [t]).catch(() => {}); }
        }
        spostati.push(`${f.table_schema}.${f.table_name} (${mossi})`);
        if (mossi < n) cancellati.push(`${f.table_schema}.${f.table_name} (${n - mossi}, già presenti per l'omonimo)`);
      } else {
        await q(`DELETE FROM ${tab} WHERE ${col}=$1`, [id]);
        cancellati.push(`${f.table_schema}.${f.table_name} (${n})`);
      }
    }
  }
  await q('UPDATE people SET manager_person_id=$2 WHERE manager_person_id=$1', [id, omonimo?.id || null]);
  await q('DELETE FROM org_positions WHERE person_id=$1', [id]).catch(() => {});
  if (u) { await q('DELETE FROM grants WHERE user_id=$1', [u.id]); await q('DELETE FROM users WHERE id=$1', [u.id]); }
  await q('DELETE FROM people WHERE id=$1', [id]);
  await removeFromIndex('person', id).catch(() => {});
  await audit(req, 'PERSON_DELETED', { entity: 'person', entityId: id, label: `${p.last_name} ${p.first_name}`, data: { user_deleted: Boolean(u), forzata: Boolean(spostati), omonimo_id: omonimo?.id || null, spostati, cancellati } });
  res.json({ ok: true, spostati, cancellati, omonimo: omonimo ? `${omonimo.last_name} ${omonimo.first_name}` : null });
}));

// Centralino, aree e organigramma: non per gli esterni (vedono solo i contatti pubblici)
const noExternal = (req, _res, next) => (isExternal(req.user) ? next(forbidden('Sezione non disponibile per gli accessi esterni')) : next());
r.get('/people/switchboard', ah(async (req, res) => { res.json(isExternal(req.user) ? null : await getSetting('community.switchboard', null)); }));
r.get('/people/areas', noExternal, ah(async (_req, res) => {
  res.json(await many(`SELECT area, count(*)::int AS n FROM people WHERE area IS NOT NULL AND status='ATTIVO' GROUP BY area ORDER BY area`));
}));
r.get('/people/org-chart', noExternal, ah(async (_req, res) => {
  const rows = await many(`SELECT ${RUBRICA_COLS} FROM people p LEFT JOIN sites s ON s.id=p.site_id LEFT JOIN organizations o ON o.id=p.organization_id LEFT JOIN people m ON m.id=p.manager_person_id WHERE p.status='ATTIVO' ORDER BY lower(p.last_name)`);
  res.json(senzaRubrica(_req.user) ? rows.map(senzaCellulare) : rows);
}));
r.get('/people/:id', ah(async (req, res) => {
  const row = await one(`SELECT ${RUBRICA_COLS}, ${PERSONAL_COLS}, p.legacy_refs, p.needs_review FROM people p LEFT JOIN sites s ON s.id=p.site_id LEFT JOIN organizations o ON o.id=p.organization_id LEFT JOIN people m ON m.id=p.manager_person_id WHERE p.id=$1`, [Number(req.params.id)]);
  if (!row) throw notFound();
  if (isExternal(req.user)) {
    // esterno: la scheda esiste solo se la persona è attiva in un'unità con contatto pubblico, e mostra i soli contatti d'ufficio
    const ok = await one(`SELECT 1 FROM people p WHERE p.id=$1 AND p.status='ATTIVO' AND ${RUBRICA_PUBLIC_SQL}`, [row.id]);
    if (!ok) throw notFound();
    await readLog(req, { module: 'rubrica', entity: 'person', entityId: row.id });
    return res.json({ ...filterRubricaRow(row), reports: [], positions: [], bio: null, external_view: true });
  }
  if (!isAdmin(req.user)) { for (const k of ['legacy_refs', 'hired_at', 'terminated_at', 'sex', 'birth_date', 'birth_place', 'tax_code', 'vat_number', 'address', 'zip', 'city', 'province']) delete row[k]; }
  const reports = await many(`SELECT id, last_name, first_name, job_title FROM people WHERE people_manager(id)=$1 AND status='ATTIVO' ORDER BY last_name`, [row.id]);
  // Presentazione scritta dalla persona stessa nel proprio profilo Suite
  const bio = row.user_id ? (await one('SELECT bio FROM users WHERE id=$1', [row.user_id]))?.bio || null : null;
  await readLog(req, { module: 'rubrica', entity: 'person', entityId: row.id });
  res.json({ ...(senzaRubrica(req.user) && row.id !== req.user.person_id ? senzaCellulare(row) : row), reports, bio });
}));
r.post('/people', requireAdmin, ah(async (req, res) => {
  const b = await resolveCatalog(parse(personSchema, req.body));
  const cols = Object.keys(b); const vals = Object.values(b);
  const row = await one(`INSERT INTO people (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals);
  await audit(req, 'PERSON_CREATED', { entity: 'person', entityId: row.id, label: `${row.last_name} ${row.first_name}` });
  indexPersonById(row.id).catch(() => {});
  autoAccountForPerson(row.id, req.user);   // ogni utente è una persona: l'accesso nasce dalla persona attiva con email
  await syncPositionFromPerson(row);        // reparto + ruolo della scheda = incarico nell'organigramma
  await applyCentralino(row.id);
  res.status(201).json(row);
}));
// Campi che il profilo Rubrica "Aggiornamento schede" (EDITOR) può cambiare (debug pre-produzione, A2): solo i dati di rubrica.
// Legal entity, tipo, stato, sede, email e dati personali restano agli amministratori.
const RUBRICA_EDITABILI = ['title', 'phone', 'phone_office', 'phone_ext', 'job_title', 'role_id', 'unit_id', 'unit', 'area', 'discipline'];
r.put('/people/:id', ah(async (req, res) => {
  const admin = isAdmin(req.user);
  if (!admin && !hasModule(req.user, 'rubrica', 'EDITOR')) throw forbidden('Operazione riservata');
  if (!admin) {
    const fuori = Object.keys(req.body || {}).filter((k) => !RUBRICA_EDITABILI.includes(k));
    if (fuori.length) throw forbidden(`Con il profilo Rubrica "Aggiornamento schede" si modificano solo telefoni, interno, ruolo, reparto e titolo: ${fuori.join(', ')} li cambia un amministratore`);
  }
  const prima = await one('SELECT id, organization_id, status, site_id FROM people WHERE id=$1', [Number(req.params.id)]);
  if (!prima) throw notFound();
  const b = await resolveCatalog(parse(personSchema.partial(), req.body));
  // C13: con un contratto di lavoro in corso la sede della persona è la sede di lavoro del contratto (Gestione del personale)
  if (b.site_id !== undefined && Number(b.site_id || 0) !== Number(prima.site_id || 0)) {
    const ws = (await one(`SELECT to_regclass('contracts.employments') IS NOT NULL AS ok`))?.ok ? await one(`SELECT e.work_site_id, s.name FROM contracts.employments e JOIN sites s ON s.id=e.work_site_id
        WHERE e.resource_id=$1 AND e.work_site_id IS NOT NULL AND (e.end_date IS NULL OR e.end_date >= CURRENT_DATE)`, [prima.id]) : null;
    if (ws && Number(b.site_id) !== Number(ws.work_site_id)) throw bad(`La sede di questa persona è quella del contratto di lavoro (${ws.name}): si cambia nel contratto, in Gestione del personale`);
  }
  // A11: cessazione manuale di una persona con accesso da amministratore: serve la conferma esplicita (conferma_disattivazione_admin)
  const cessa = b.status === 'CESSATO' && prima.status !== 'CESSATO';
  if (cessa && !req.body?.conferma_disattivazione_admin) {
    const adm = (await adminDaConfermare(prima.id)).filter((u) => u.level === 'ADMIN');
    if (adm.length) throw bad(`La persona ha un accesso da amministratore (${adm.map((u) => u.email).join(', ')}): conferma la disattivazione dell'accesso insieme alla cessazione`, { richiede_conferma: 'conferma_disattivazione_admin', utenti: adm });
  }
  const sets = []; const params = [Number(req.params.id)];
  for (const [k, v] of Object.entries(b)) { params.push(v); sets.push(`${k}=$${params.length}`); }
  if (!sets.length) return res.json({ ok: true });
  const row = await one(`UPDATE people SET ${sets.join(', ')}, updated_at=now() WHERE id=$1 RETURNING *`, params);
  if (!row) throw notFound();
  await audit(req, 'PERSON_UPDATED', { entity: 'person', entityId: row.id, label: `${row.last_name} ${row.first_name}`, data: b });
  indexPersonById(row.id).catch(() => {});
  if (admin) autoAccountForPerson(row.id, req.user);
  // Legal entity cambiata (solo amministratori): gli accessi esterni collegati restano esterni (users.is_external) e i loro ambiti si
  // ricalcolano dalla nuova Legal entity (A2)
  if (b.organization_id !== undefined && Number(b.organization_id) !== Number(prima.organization_id)) {
    await syncUserFromPerson(row.id);
    const esterni = await many(`SELECT id, email FROM users WHERE person_id=$1 AND is_external`, [row.id]);
    if (esterni.length && row.organization_id) {
      const rep = await realignOrgPerimeters(row.organization_id, { actorId: req.user.id }).catch((e) => ({ error: e.message }));
      await audit(req, 'EXTERNAL_PERIMETERS_REALIGNED', { entity: 'person', entityId: row.id, label: `${row.last_name} ${row.first_name}: Legal entity cambiata, ${esterni.length} accessi esterni ricalcolati`, data: { from: prima.organization_id, to: row.organization_id, users: esterni.map((u) => u.id), changed: rep?.changed ?? null, error: rep?.error } });
    }
  }
  if (b.unit_id !== undefined || b.role_id !== undefined) await syncPositionFromPerson(row);
  if (b.phone_ext !== undefined) await applyCentralino(row.id);
  // A11: persona cessata → accessi disattivati, incarichi chiusi, avviso se era responsabile di sede
  const cessazione = cessa ? await effettiCessazione(row.id, { req, confermaAdmin: Boolean(req.body?.conferma_disattivazione_admin), origine: 'Amministrazione > Persone' }) : undefined;
  res.json(cessazione ? { ...row, cessazione } : row);
}));

// ---- Notifiche
r.get('/notifications', ah(async (req, res) => {
  // v0.99.3: la pagina Notifiche chiede di più (limit fino a 300) e le sole non lette (solo=nonlette); la campanella resta a 50
  const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 50));
  const solo = req.query.solo === 'nonlette';
  const rows = await many(`SELECT n.*, m.name AS module_name FROM notifications n LEFT JOIN modules m ON m.key = n.module_key WHERE n.user_id=$1 ${solo ? 'AND n.read_at IS NULL' : ''} ORDER BY n.created_at DESC LIMIT $2`, [req.user.id, limit]);
  const c = await one('SELECT count(*)::int AS totale, count(*) FILTER (WHERE read_at IS NULL)::int AS n FROM notifications WHERE user_id=$1', [req.user.id]);
  res.json({ unread: c.n, totale: c.totale, rows });
}));
r.post('/notifications/read', ah(async (req, res) => {
  const b = parse(z.object({ ids: z.array(z.number().int()).optional(), all: z.boolean().optional() }), req.body);
  if (b.all) await q('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL', [req.user.id]);
  else if (b.ids?.length) await q('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND id = ANY($2::bigint[])', [req.user.id, b.ids]);
  res.json({ ok: true });
}));

// ---- Audit e impostazioni (amministrazione)
r.get('/audit', requireAdmin, ah(async (req, res) => {
  const { action = '', user_id = '', qtext = '', page = 1 } = req.query;
  const params = []; const where = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (action) where.push(`a.action = ${p(action)}`);
  if (user_id) where.push(`a.user_id = ${p(Number(user_id))}`);
  if (qtext) where.push(`(lower(coalesce(a.label,'')) LIKE ${p(`%${String(qtext).toLowerCase()}%`)} OR lower(coalesce(u.full_name,'')) LIKE ${p(`%${String(qtext).toLowerCase()}%`)})`);
  const rows = await many(`SELECT a.*, u.full_name AS user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.at DESC LIMIT 100 OFFSET ${p((Math.max(1, Number(page)) - 1) * 100)}`, params);
  res.json(rows);
}));
r.get('/read-log', requireAdmin, ah(async (req, res) => {
  if (req.user.level !== 'OWNER') throw bad('Riservato al titolare');
  res.json(await many('SELECT r.*, u.full_name AS user_name FROM read_log r LEFT JOIN users u ON u.id=r.user_id ORDER BY r.at DESC LIMIT 200'));
}));
// Dati aziendali (app_settings.company): letti da tutti i moduli per carte intestate e piè di pagina; editor in Impostazioni
r.get('/company', ah(async (_req, res) => { res.json({ company: await getCompany(), fields: COMPANY_FIELDS }); }));
r.get('/settings', requireAdmin, ah(async (_req, res) => {
  res.json(Object.fromEntries((await many(`SELECT key, value FROM app_settings WHERE key NOT LIKE 'reset:%' AND key NOT LIKE 'secret:%'`)).map((s) => [s.key, s.value])));
}));
r.put('/settings/:key', requireAdmin, ah(async (req, res) => {
  if (req.params.key.startsWith('reset:') || req.params.key.startsWith('secret:')) throw bad('Chiave non valida');
  if (req.params.key === 'company_org_id') throw bad('La Legal entity di TD si imposta da Impostazioni > Dati aziendali (PUT /api/company/org)');
  // A9: il salvataggio dei Dati aziendali aggiorna nella stessa transazione la Legal entity di TD (company_org_id)
  const out = await tx(async (c) => {
    await c.query(`INSERT INTO app_settings (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(), updated_by=EXCLUDED.updated_by`, [req.params.key, JSON.stringify(req.body.value), req.user.id]);
    return req.params.key === 'company' ? aggiornaOrgTd(c, req.body.value) : null;
  });
  await audit(req, 'SETTING_UPDATED', { entity: 'setting', entityId: req.params.key, data: out?.org_id ? { legal_entity_td: out } : undefined });
  if (out?.org_id && Object.keys(out.modifiche || {}).length) {
    await audit(req, 'ORG_UPDATED', { entity: 'organization', entityId: out.org_id, label: 'Legal entity TD allineata ai Dati aziendali', data: { origine: 'Impostazioni > Dati aziendali', modifiche: out.modifiche } });
    const o = await one('SELECT * FROM organizations WHERE id=$1', [out.org_id]); if (o) indexOrg(o).catch(() => {});
  }
  res.json({ ok: true, legal_entity_td: out || undefined });
}));
// A9: Legal entity di Toscana Diagnostica (app_settings.company_org_id) con proposta automatica e anteprima dell'allineamento
r.get('/company/org', requireAdmin, ah(async (_req, res) => {
  const id = await companyOrgId();
  const company = await getCompany();
  const org = id ? await one('SELECT id, name, kind, vat_number, tax_code, address, zip, city, province, pec, sdi FROM organizations WHERE id=$1', [id]) : null;
  const proposta = await propostaCompanyOrg(company);
  const f = orgFieldsFromCompany(company);
  const base = org || (proposta ? await one('SELECT * FROM organizations WHERE id=$1', [proposta.id]) : null);
  const anteprima = base ? Object.fromEntries(Object.entries(f).filter(([k, v]) => String(base[k] ?? '') !== String(v)).map(([k, v]) => [k, [base[k] ?? null, v]])) : {};
  res.json({ company_org_id: id, org, proposta, anteprima });
}));
r.put('/company/org', requireAdmin, ah(async (req, res) => {
  const b = parse(z.object({ org_id: z.number().int().nullable() }), req.body);
  if (b.org_id != null && !(await one('SELECT 1 FROM organizations WHERE id=$1', [b.org_id]))) throw bad('Legal entity inesistente');
  const out = await tx(async (c) => {
    await c.query(`INSERT INTO app_settings (key, value, updated_by) VALUES ('company_org_id',$1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(), updated_by=EXCLUDED.updated_by`, [JSON.stringify(b.org_id), req.user.id]);
    if (b.org_id == null) return { org_id: null };
    const saved = (await c.query(`SELECT value FROM app_settings WHERE key='company'`)).rows[0]?.value || null;
    return aggiornaOrgTd(c, saved);
  });
  await audit(req, 'COMPANY_ORG_SET', { entity: 'organization', entityId: b.org_id, label: b.org_id ? 'Legal entity di TD impostata (Dati aziendali)' : 'Legal entity di TD tolta', data: out });
  res.json({ ok: true, ...out });
}));

export default r;

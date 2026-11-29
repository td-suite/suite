// Connettore StudioLab ServiceNET (CB Sistemi).
//
// 1) REST, header X-API-KEY (swagger: https://servicenet.studiolab.it/swagger/ui/index): GET /api/whoami (prova di collegamento),
//    GET /api/esami?CodiceCliente=TD (catalogo esami con materiale), GET /api/esami/Materiali. Nessun endpoint restituisce la
//    produzione per cliente e periodo: la sola interrogazione per accettazione è GET /api/accettazioni/{id}.
// 2) HL7 over HTTPS in ingresso (Appendice B della specifica): StudioLab invia a un nostro URL i messaggi OML_O21 (notifica
//    cambio stato), MDM_T02/T10 (referti) e OUL_R22 come testo; noi rispondiamo con l'ACK. Da ogni esame notificato si ricava
//    la produzione mensile per codice cliente (ORC-13, in subordine MSH-4/MSH-6), che alimenta la verifica degli ordini.
// 3) Import da file e inserimento manuale restano disponibili (pagina Produzione).
import { struttureGemelle } from './transcodifica.js';
import { config } from '../config.js';
import { many, one, q } from '../db.js';
import { connectorSync, logConnector, studiolabClientToken, studiolabExtraHeaders } from '../../../lib/connectors.js';
import { consumoDaCampioni, SEP_ETICHETTE } from './synclab.js';

export const studiolabStatus = () => { const c = connectorSync('STUDIOLAB'); return { configured: config.studiolab.enabled, baseUrl: config.studiolab.baseUrl, clientCode: config.studiolab.clientCode, inboundConfigured: Boolean(config.studiolab.inboundKey), connector: { source: c.source, configured: c.configured, active: c.active, last_test_at: c.last_test_at, last_status: c.last_status } }; };

async function call(path, params = {}) {
  if (!config.studiolab.enabled) throw new Error('StudioLab non collegato: configurare il connettore StudioLAB in Amministrazione > Connettori');
  const url = new URL(`${config.studiolab.baseUrl}${path}`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const t0 = Date.now();
  const log = (status, message) => logConnector({ kind: 'STUDIOLAB', direction: 'OUT', module: 'orders', endpoint: `GET ${path}`, status, ms: Date.now() - t0, message });
  let res, txt;
  try {
    // chiave API oppure token Bearer del client registrato (connettore CLIENT_JWT, 08/11/2026), con un secondo tentativo su 401
    const jwt = connectorSync('STUDIOLAB').auth_kind === 'CLIENT_JWT';
    const auth = { ...(jwt ? { Authorization: `Bearer ${(await studiolabClientToken()).accessToken}` } : { 'X-API-KEY': config.studiolab.apiKey }), ...studiolabExtraHeaders() };
    res = await fetch(url, { headers: { ...auth, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    txt = await res.text();
    if (res.status === 401 && jwt) { res = await fetch(url, { headers: { Authorization: `Bearer ${(await studiolabClientToken({ forza: true })).accessToken}`, ...studiolabExtraHeaders(), accept: 'application/json' }, signal: AbortSignal.timeout(20_000) }); txt = await res.text(); }
  } catch (e) { const msg = `ServiceNET non raggiungibile: ${e.cause?.message || e.message}`; log('ERRORE', msg); throw new Error(msg); }
  let j; try { j = JSON.parse(txt); } catch { j = txt; }
  if (!res.ok) { const msg = `ServiceNET ${res.status} su ${path}: ${typeof j === 'string' ? j.slice(0, 200) : j.Message || j.message || JSON.stringify(j).slice(0, 200)}`; log(String(res.status), msg); throw new Error(msg); }
  log('OK', null);
  return j;
}

export const whoAmI = () => call('/api/whoami');

/**
 * Sincronizza il catalogo esami nella tabella exam_catalog. Con la Synclab Data API abilitata e il catalogo già importato (schema
 * synclab, insieme exams) la fonte è Synclab: code = examCode, description, sector = category (in mancanza branchCode); materiale e
 * "esame service" non sono nel DTO e restano quelli già presenti. Altrimenti ServiceNET /api/esami (codice, descrizione, materiale).
 */
export async function syncExamCatalog() {
  const syn = await catalogoDaSynclab().catch((e) => { console.warn(`[orders] catalogo da Synclab non letto: ${e.message}`); return null; });
  if (syn) {
    // v0.68.4: testo delle etichette per esame da ServiceNET, se il connettore risponde (seconda fonte dopo synclab.samples.container)
    if (config.studiolab.enabled) syn.etichette = await etichetteDaServiceNet().catch((e) => ({ errore: e.message }));
    return syn;
  }
  const esami = await call('/api/esami', { CodiceCliente: config.studiolab.clientCode, IncludiEtichette: true });
  if (!Array.isArray(esami)) throw new Error('Risposta inattesa da /api/esami');
  let n = 0;
  for (const e of esami) {
    const code = String(e.CodEsame ?? e.Codice ?? e.Code ?? '').trim();
    if (!code) continue;
    // il materiale può arrivare come campo diretto o dentro le etichette/campioni: si prende il primo disponibile
    const et = Array.isArray(e.Etichette) ? e.Etichette[0] : Array.isArray(e.Campioni) ? e.Campioni[0] : null;
    const matCode = e.CodiceMateriale ?? e.Materiale ?? et?.CodiceMateriale ?? et?.Materiale ?? null;
    const matDesc = e.DescrizioneMateriale ?? et?.DescrizioneMateriale ?? et?.Descrizione ?? null;
    await q(`INSERT INTO exam_catalog (code, description, material_code, material_desc, sector, is_service, label_text, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,now())
             ON CONFLICT (code) DO UPDATE SET description=EXCLUDED.description, material_code=coalesce(EXCLUDED.material_code, exam_catalog.material_code), material_desc=coalesce(EXCLUDED.material_desc, exam_catalog.material_desc), sector=EXCLUDED.sector, is_service=EXCLUDED.is_service, label_text=coalesce(EXCLUDED.label_text, exam_catalog.label_text), updated_at=now()`,
    [code, e.Descrizione ?? e.DescBreve ?? e.Description ?? null, matCode ? String(matCode) : null, matDesc ? String(matDesc) : null, e.SettoreCommerciale ?? e.Settore ?? null, e.EsameService ?? e.IsService ?? null, testoEtichette(e)]);
    n++;
  }
  return { exams: n, fonte: 'SERVICENET', etichette: { esami: (await one(`SELECT count(*)::int AS n FROM exam_catalog WHERE label_text IS NOT NULL`))?.n ?? 0 } };
}

/**
 * Testo delle etichette di un esame di /api/esami (IncludiEtichette): Etichette[] come stringhe o oggetti; del singolo oggetto si prende
 * la descrizione dell'etichetta (DescrizioneEtichetta, Descrizione, Etichetta, Testo, nell'ordine). Più etichette distinte unite da " | ".
 * null se l'esame non ne ha. Funzione pura (test).
 */
export function testoEtichette(e) {
  const et = Array.isArray(e?.Etichette) ? e.Etichette : [];
  const t = et.map((x) => (x && typeof x === 'object' ? x.DescrizioneEtichetta ?? x.Descrizione ?? x.Etichetta ?? x.Testo ?? '' : x ?? ''))
    .map((v) => String(v).trim().replace(/\s+/g, ' ')).filter(Boolean);
  const uniche = []; for (const v of t) if (!uniche.some((u) => u.toUpperCase() === v.toUpperCase())) uniche.push(v);   // la prima scrittura vince
  return uniche.length ? uniche.join(SEP_ETICHETTE) : null;
}

/** Solo il testo delle etichette per esame da ServiceNET (catalogo già letto da Synclab): aggiorna exam_catalog.label_text. */
async function etichetteDaServiceNet() {
  const esami = await call('/api/esami', { CodiceCliente: config.studiolab.clientCode, IncludiEtichette: true });
  if (!Array.isArray(esami)) throw new Error('Risposta inattesa da /api/esami');
  let n = 0;
  for (const e of esami) {
    const code = String(e.CodEsame ?? e.Codice ?? e.Code ?? '').trim();
    const label = testoEtichette(e);
    if (!code || !label) continue;
    await q(`INSERT INTO exam_catalog (code, description, label_text, updated_at) VALUES ($1,$2,$3,now())
             ON CONFLICT (code) DO UPDATE SET label_text = EXCLUDED.label_text, updated_at = now()`, [code, e.Descrizione ?? e.DescBreve ?? e.Description ?? null, label]);
    n++;
  }
  return { esami: n, fonte: 'SERVICENET' };
}

async function catalogoDaSynclab() {
  const c = connectorSync('STUDIOLAB');
  if (!(c.settings?.data_api_enabled === true || c.settings?.data_api_enabled === 'true')) return null;
  const n0 = await one(`SELECT count(*)::int AS n FROM synclab.exams WHERE disponibilita = 'ATTIVO' AND coalesce(exam_code, '') <> ''`);
  if (!n0?.n) return null;
  // un codice può comparire su più id (esami non più utilizzati): vale quello attivo, poi il più recente
  const r = await q(`INSERT INTO exam_catalog (code, description, sector, updated_at)
      SELECT DISTINCT ON (trim(exam_code)) trim(exam_code), description, coalesce(nullif(category, ''), nullif(branch_code, '')), now()
        FROM synclab.exams WHERE disponibilita = 'ATTIVO' AND coalesce(trim(exam_code), '') <> '' ORDER BY trim(exam_code), active DESC NULLS LAST, updated_at DESC
      ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description, sector = EXCLUDED.sector, updated_at = now()`);
  logConnector({ kind: 'STUDIOLAB', direction: 'OUT', module: 'orders', endpoint: 'catalogo esami da Synclab (copia locale)', status: 'OK', ms: 0, message: `${r.rowCount} esami` });
  return { exams: r.rowCount, fonte: 'SYNCLAB' };
}

export const listMaterials = () => call('/api/esami/Materiali', { CodiceCliente: config.studiolab.clientCode });

// ---------------- HL7 in ingresso ----------------
const esc = (s) => String(s ?? '');
function parseHl7(text) {
  const segs = esc(text).replace(/^[\x0b]+/, '').replace(/[\x1c\x0d]+$/, '').split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);
  const msh = segs.find((s) => s.startsWith('MSH|'));
  if (!msh) throw new Error('Segmento MSH mancante');
  const fs = msh[3];
  const f = (seg, i) => (seg ? esc(seg.split(fs)[i]) : '');
  const comp = (v, i) => esc(v).split('^')[i] ?? '';
  const mshF = msh.split(fs); // MSH-1 è il separatore: gli indici sono sfalsati di uno
  const head = { sendingApp: mshF[2], sendingFacility: mshF[3], receivingApp: mshF[4], receivingFacility: mshF[5], ts: mshF[6], type: mshF[8], controlId: mshF[9], version: mshF[11] };
  const pv1 = segs.find((s) => s.startsWith('PV1' + fs));
  const accDateRaw = f(pv1, 44);
  const acceptanceId = comp(f(pv1, 19), 0);
  const exams = [];
  let currentOrc = null;
  for (const s of segs) {
    if (s.startsWith('ORC' + fs)) currentOrc = s;
    else if (s.startsWith('OBR' + fs) && currentOrc) {
      exams.push({ orderControl: f(currentOrc, 1), placerId: comp(f(currentOrc, 2), 0), groupId: comp(f(currentOrc, 4), 0) || acceptanceId, status: f(currentOrc, 5), transDate: f(currentOrc, 9), clientCode: comp(f(currentOrc, 13), 0), examCode: comp(f(s, 4), 0), examDesc: comp(f(s, 4), 1) });
    }
  }
  return { head, acceptanceId, accDate: accDateRaw, exams, fs };
}

function hl7Date(raw) {
  const m = esc(raw).match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function buildAck(head, code, controlId, text) {
  const now = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const trig = (head?.type || 'OML^O21').split('^')[1] || 'O21';
  return `MSH|^~\\&|TDORDERS|TOSCANADIAGNOSTICA|${head?.sendingApp || 'STUDIOLAB'}|${head?.sendingFacility || ''}|${now}||ACK^${trig}|ACK-${Date.now()}|P|2.5\rMSA|${code}|${controlId || ''}${text ? '|' + text : ''}\r`;
}

/**
 * Elabora un messaggio HL7 ricevuto da StudioLab: ogni esame con stato attivo conta +1 nella produzione del cliente e del mese
 * dell'accettazione, un esame cancellato conta -1. Idempotente per (accettazione, esame, evento, stato).
 */
export async function ingestHl7(text) {
  const msg = parseHl7(text);
  const type = msg.head.type?.split('^').slice(0, 2).join('^') || '';
  if (!/^(OML\^O21|MDM\^T02|MDM\^T10|OUL\^R22|ORL\^O22)$/.test(type)) {
    return { ack: buildAck(msg.head, 'AA', msg.head.controlId), ignored: true, type };
  }
  const accDate = hl7Date(msg.accDate) || hl7Date(msg.exams[0]?.transDate) || new Date().toISOString().slice(0, 10);
  const month = `${accDate.slice(0, 7)}-01`;
  let counted = 0, ignored = 0;
  for (const e of msg.exams) {
    const client = e.clientCode || msg.head.receivingFacility || msg.head.sendingFacility || '';
    let delta = 0;
    if (['NW', 'SC', 'SN', 'OK'].includes(e.orderControl) && ['IP', 'SC', 'CM', 'A', ''].includes(e.status)) delta = 1;
    else if (e.orderControl === 'CA' || e.orderControl === 'OC' || e.status === 'CA') delta = -1;
    const r = await q(`INSERT INTO studiolab_events (msg_control_id, msg_type, acceptance_id, exam_placer_id, client_code, exam_code, order_control, order_status, acc_date, counted)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (acceptance_id, exam_placer_id, order_control, order_status) DO NOTHING RETURNING id`,
    [msg.head.controlId, type, e.groupId || msg.acceptanceId, e.placerId || e.examCode, client, e.examCode, e.orderControl, e.status, accDate, delta]);
    if (!r.rowCount) { ignored++; continue; }
    if (delta === 0) { ignored++; continue; }
    // un esame conteggiato una volta sola: se lo stesso esame è già stato contato (+1) per la stessa accettazione, non si somma di nuovo
    if (delta > 0) {
      const dup = await one(`SELECT count(*)::int AS n FROM studiolab_events WHERE acceptance_id=$1 AND exam_placer_id=$2 AND counted > 0`, [e.groupId || msg.acceptanceId, e.placerId || e.examCode]);
      if (dup.n > 1) { await q('UPDATE studiolab_events SET counted=0 WHERE id=$1', [r.rows[0].id]); ignored++; continue; }
    }
    const s = await one("SELECT id FROM strutture_v WHERE studiolab_code=$1 OR code=$1 OR upper(silva_code)=upper($1) ORDER BY (studiolab_code=$1) DESC, origin DESC, configured DESC, id LIMIT 1", [client]);
    if (!s) { ignored++; continue; }
    await q(`INSERT INTO production (struttura_id, month, exam_code, exam_name, qty, source) VALUES ($1,$2,$3,$4,GREATEST($5,0),'STUDIOLAB')
             ON CONFLICT (struttura_id, month, exam_code) DO UPDATE SET qty = GREATEST(production.qty + $5, 0), exam_name = coalesce(production.exam_name, EXCLUDED.exam_name), source='STUDIOLAB', updated_at=now()`,
    [s.id, month, e.examCode, e.examDesc || null, delta]);
    counted++;
  }
  return { ack: buildAck(msg.head, 'AA', msg.head.controlId), counted, ignored, type, acceptanceId: msg.acceptanceId };
}

// ---------------- Produzione: salvataggio e consumo ----------------
export async function saveProduction(strutturaId, monthIso, items, source) {
  const month = `${monthIso.slice(0, 7)}-01`;
  let n = 0;
  for (const it of items) {
    if (!it.examCode) continue;
    await q(`INSERT INTO production (struttura_id, month, exam_code, exam_name, qty, source) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (struttura_id, month, exam_code) DO UPDATE SET qty=EXCLUDED.qty, exam_name=coalesce(EXCLUDED.exam_name, production.exam_name), source=EXCLUDED.source, updated_at=now()`,
    [strutturaId, month, String(it.examCode).trim(), it.examName || null, Math.max(0, Math.round(Number(it.qty) || 0)), source]);
    n++;
  }
  return n;
}

/**
 * Strutture su cui sta la produzione di una struttura: la struttura stessa più, per una Legal entity (chiave negativa), i suoi
 * punti service (sites kind SERVICE con organization_id), perché il flusso HL7 di StudioLab attribuisce gli esami al codice
 * cliente del punto. Così la verifica dell'ordine della Legal entity confronta con la produzione di tutti i suoi punti.
 */
export async function productionStrutture(strutturaId) {
  const una = async (id) => {
    if (!(id < 0)) return [id];
    const pts = await many("SELECT id FROM public.sites WHERE organization_id=$1 AND kind='SERVICE'", [-id]);
    return [id, ...pts.map((p) => p.id)];
  };
  const id = Number(strutturaId);
  const ids = await una(id);
  // v0.98.1: lo stesso cliente con più codici (es. sede TD04 e Legal entity SER0011) è un cliente solo: la produzione si somma
  for (const g of await struttureGemelle(id).catch(() => [])) for (const x of await una(g.id)) if (!ids.includes(x)) ids.push(x);
  return ids;
}

/**
 * Consumo medio mensile di materiale per struttura (unità e confezioni) dagli ultimi N mesi.
 * v0.68.4: quando la struttura ha campioni nella copia Synclab, gli articoli abbinati a un'etichetta (contenitori) si misurano dai
 * CAMPIONI (pivot per articolo, lib/synclab.js consumoDaCampioni: un campione = un contenitore, anche se serve più esami) e non più da
 * esami × correlazione, che sovrastima quando più esami condividono la provetta. Esami × correlazione resta per le strutture senza
 * campioni e, nelle altre, per i soli articoli non abbinati ad alcuna etichetta (materiale che un campione non misura). Ogni voce porta
 * fonte 'CAMPIONI' o 'ESAMI'.
 */
export async function consumptionByArticle(strutturaId, months = 3) {
  const ids = await productionStrutture(strutturaId);
  const camp = await consumoDaCampioni(ids, months).catch((e) => { console.warn(`[orders] consumo dai campioni non calcolato: ${e.message}`); return null; });
  // v0.99.0: le correlazioni "materiale in più" (contenitore = FALSE) si contano sempre esami × unità; i contenitori si contano dai
  // campioni quando la struttura ne ha (camp.articoliEtichetta) e da esami × unità altrimenti. Lo stesso articolo può avere le due parti.
  const rows = await many(`
    WITH mesi AS (SELECT DISTINCT month FROM production WHERE struttura_id = ANY($1::int[]) ORDER BY month DESC LIMIT $2)
    SELECT m.article_id, m.contenitore, (a.pack_size * coalesce(a.unit_pieces, 1))::int AS pack_size, sum(p.qty * m.qty_per_exam)::numeric AS units, count(DISTINCT p.month)::int AS n_months,
           json_agg(json_build_object('exam_code', p.exam_code, 'exam_name', coalesce(p.exam_name, m.exam_name), 'month', p.month, 'qty', p.qty, 'qty_per_exam', m.qty_per_exam) ORDER BY p.month DESC, p.exam_code) AS detail
      FROM production p JOIN mesi ON mesi.month = p.month
      JOIN exam_mappings m ON m.exam_code = p.exam_code AND m.active
      JOIN articles a ON a.id = m.article_id
     WHERE p.struttura_id = ANY($1::int[]) GROUP BY m.article_id, m.contenitore, a.pack_size, a.unit_pieces`, [ids, months]);
  const nMonths = (await one(`SELECT count(*)::int AS n FROM (SELECT DISTINCT month FROM production WHERE struttura_id = ANY($1::int[]) ORDER BY month DESC LIMIT $2) x`, [ids, months]))?.n || 0;
  const r2 = (v) => Math.round(v * 100) / 100;
  const map = new Map();
  if (camp) for (const [id, v] of camp.map) map.set(id, v);
  // finché nessuna etichetta dei campioni della struttura è abbinata a un articolo, il consumo resta quello di prima (esami ×
  // correlazione) ed è dichiarato provvisorio: la verifica degli ordini non resta senza numeri in attesa degli abbinamenti
  const conEtichette = Boolean(camp && camp.map.size > 0);
  const nonContati = [];   // correlazioni "contenitore" non contate perché la struttura ha i campioni: si mostrano, non entrano nel consumo
  for (const r of rows) {
    // v0.99.1: con i campioni i contenitori si contano SOLO dalle etichette (una regola sola, le due viste tornano); le correlazioni
    // contano i soli materiali in più. Senza campioni (struttura fuori da Synclab) tutto resta esami × correlazione.
    if (conEtichette && r.contenitore) { nonContati.push({ article_id: r.article_id, units: r2(Number(r.units) / Math.max(1, nMonths)) }); continue; }
    const units = Number(r.units) / Math.max(1, nMonths);
    const gia = map.get(r.article_id);
    if (!gia) { map.set(r.article_id, { units: r2(units), packs: r2(units / r.pack_size), months: nMonths, fonte: 'ESAMI', detail: r.detail }); continue; }
    const tot = gia.units + units;
    map.set(r.article_id, { ...gia, units: r2(tot), packs: r2(tot / r.pack_size), fonte: gia.fonte === 'CAMPIONI' ? 'CAMPIONI+ESAMI' : gia.fonte, detail: [...(gia.detail || []), ...r.detail] });
  }
  return { provvisorio: Boolean(camp && !conEtichette), nonContati: nonContati.filter((x) => !map.has(x.article_id)), map, months: camp ? Math.max(camp.months, nMonths) : nMonths, fonte: camp ? 'CAMPIONI' : 'ESAMI', mesi_campioni: camp?.months ?? 0, mesi_esami: nMonths };
}

export { parseHl7 };

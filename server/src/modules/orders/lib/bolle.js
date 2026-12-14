// Bolle di consegna (v0.99.78, CEO 14/12/2026): "in ascolto continuo di bolle@toscanadiagnostica.it; chiediamo a Silva di
// scannerizzare e inviare la bolla alla mail. Tu ascolti, analizzi, archivi e ribalti il contenuto in rapporto alla giacenza aggiornata,
// in modo da verificare da un lato il carico ma soprattutto l'evidenza dell'ordine di partenza effettuato al fornitore."
//  - la casella si legge ogni 5 minuti (Microsoft Graph, come la casella degli scontrini POS); lo stesso file non si rilegge (SHA-256);
//  - la lettura è di Claude (PDF o immagine): fornitore, numero e data della bolla, riferimento d'ordine, righe con codice, quantità,
//    lotto e scadenza. Nulla viene inventato: ciò che non si legge resta vuoto e la bolla va verificata da una persona;
//  - abbinamento: fornitore per partita IVA o nome; articoli per codice del fornitore, codice Silva, codice o GTIN; ordine d'acquisto per
//    numero scritto sulla bolla, altrimenti l'ordine aperto di quel fornitore che contiene quegli articoli;
//  - riscontro: riga per riga contro il residuo dell'ordine e, per la merce custodita da Silva, contro la variazione della giacenza
//    letta da Silva dopo la data della bolla. Una bolla senza ordine d'acquisto è il caso che il CEO vuole vedere: resta in evidenza.
import crypto from 'node:crypto';
import { one, many, q } from '../db.js';
import { bad, notFound, getSetting, todayRome } from './util.js';
import { aiEnabled, askJson } from '../../../lib/claude.js';
import { graphConfigured, graph, resolveMailbox, messaggiDa, motivoLettura } from '../../../lib/graphInbox.js';
import { entrataAcquisto } from './ciclo.js';

export const CASELLA_PREDEFINITA = 'bolle@toscanadiagnostica.it';
export const casellaBolle = async () => String((await getSetting('ddt_mailbox', CASELLA_PREDEFINITA)) || CASELLA_PREDEFINITA).trim().toLowerCase();
const MOCK = () => process.env.ORDERS_DOC_MOCK === '1';
const set = (key, value) => q('INSERT INTO app_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [key, String(value ?? '')]);
const SISTEMA = `Leggi il documento allegato, che dovrebbe essere un documento di trasporto (DDT, bolla di consegna) italiano. Rispondi con il solo JSON:
{"e_bolla": true|false, "motivo": "se non è una bolla, che cos'è", "fornitore": {"nome": "", "partita_iva": ""}, "destinatario": "", "numero": "", "data": "AAAA-MM-GG", "riferimento_ordine": "",
 "righe": [{"codice": "", "descrizione": "", "quantita": 0, "unita": "", "lotto": "", "scadenza": "AAAA-MM-GG"}]}
Regole: il fornitore è il mittente (cedente) della merce, non il vettore e non il destinatario. Non inventare nulla: un dato che non leggi con certezza resta stringa vuota o null. Le quantità sono numeri. Trascrivi i codici articolo esattamente come sono scritti.`;

// ---------------------------------------------------------------- regole pure
export function tipoFile(buf, nome = '') {
  if (!buf || buf.length < 8) return null;
  if (buf.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (MOCK() && /\.json$/i.test(nome)) return 'application/json';
  return null;
}
const data = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : (String(v || '').match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})$/) ? String(v).replace(/^(\d{2})[/.-](\d{2})[/.-](\d{4})$/, '$3-$2-$1') : null));
const testo = (v, max = 200) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
/** Normalizza la lettura: mai dati inventati, righe senza quantità scartate. */
export function validaBolla(j) {
  if (!j || typeof j !== 'object') throw new Error('lettura non valida');
  if (j.e_bolla === false) return { e_bolla: false, motivo: testo(j.motivo, 300) || 'non è una bolla di consegna' };
  const righe = (Array.isArray(j.righe) ? j.righe : []).map((r) => ({ codice: testo(r.codice, 80), descrizione: testo(r.descrizione, 300), qty: Number(String(r.quantita ?? r.qty ?? '').replace(',', '.')) || 0, unita: testo(r.unita, 30), lotto: testo(r.lotto, 60), scadenza: data(r.scadenza) }))
    .filter((r) => r.qty > 0 && (r.codice || r.descrizione));
  return { e_bolla: true, supplier_name: testo(j.fornitore?.nome), supplier_vat: (String(j.fornitore?.partita_iva || '').replace(/\D/g, '') || null), destination: testo(j.destinatario), ddt_number: testo(j.numero, 60), ddt_date: data(j.data),
    order_ref: testo(j.riferimento_ordine, 80), righe };
}
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/**
 * Riscontro di una bolla con l'ordine d'acquisto. righe: quelle della bolla con article_id (null = non riconosciuto);
 * ordine: righe dell'ordine [{ id, article_id, name, qty, qty_received }] oppure null; variazioni: Map(article_id → variazione della
 * giacenza di Silva dopo la data della bolla). Ritorna { conforme, righe:[...], non_consegnate:[...], senza_ordine }.
 */
export function riscontraBolla({ righe, ordine = null, variazioni = new Map() }) {
  const usate = new Map();
  const out = righe.map((r, i) => {
    const base = { idx: i, codice: r.codice, descrizione: r.descrizione, qty: r.qty, article_id: r.article_id || null, lotto: r.lotto || null, scadenza: r.scadenza || null, silva: r.article_id && variazioni.has(r.article_id) ? variazioni.get(r.article_id) : null };
    if (!r.article_id) return { ...base, esito: 'NON_RICONOSCIUTO', testo: 'articolo non riconosciuto: va abbinato a mano' };
    const l = ordine?.find((x) => x.article_id === r.article_id);
    if (!ordine) return { ...base, esito: 'SENZA_ORDINE', testo: 'nessun ordine d\'acquisto a cui riferire la consegna' };
    if (!l) return { ...base, esito: 'NON_ORDINATO', testo: 'articolo non presente nell\'ordine' };
    const residuo = l.qty - l.qty_received - (usate.get(l.id) || 0); usate.set(l.id, (usate.get(l.id) || 0) + r.qty);
    if (r.qty > residuo) return { ...base, po_line_id: l.id, ordinate: l.qty, residuo, esito: 'ECCEDENZA', testo: `consegnate ${r.qty}, da ricevere ${Math.max(0, residuo)}` };
    return { ...base, po_line_id: l.id, ordinate: l.qty, residuo, esito: 'OK', testo: r.qty < residuo ? `consegna parziale: ${r.qty} di ${residuo}` : 'come da ordine' };
  });
  const non_consegnate = (ordine || []).filter((l) => l.qty - l.qty_received - (usate.get(l.id) || 0) > 0 && !usate.has(l.id)).map((l) => ({ po_line_id: l.id, name: l.name, residuo: l.qty - l.qty_received }));
  return { conforme: Boolean(ordine) && out.length > 0 && out.every((r) => r.esito === 'OK'), senza_ordine: !ordine, righe: out, non_consegnate };
}

// ---------------------------------------------------------------- lettura e abbinamento
export async function leggiBolla(buffer, mime, { userId = null, rif = '' } = {}) {
  if (MOCK()) { try { const t = buffer.toString('utf8'); return { lettura: validaBolla(JSON.parse(t.slice(t.indexOf('{')))), metodo: 'MOCK' }; } catch { return { errore: 'collaudo: il file non è il JSON atteso', metodo: 'MOCK' }; } }
  if (!aiEnabled()) return { errore: 'lettura automatica non disponibile (chiave di Claude non impostata): la bolla è archiviata e va inserita a mano', metodo: null };
  if (buffer.length > (mime === 'application/pdf' ? 12_000_000 : 3_700_000)) return { errore: 'file troppo grande per la lettura automatica', metodo: null };
  try {
    const d64 = buffer.toString('base64');
    const blocco = mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d64 } } : { type: 'image', source: { type: 'base64', media_type: mime, data: d64 } };
    const j = await askJson({ kind: 'orders_bolla', system: SISTEMA, user: [blocco, { type: 'text', text: 'Leggi la bolla e rispondi con il solo JSON.' }], maxTokens: 4000, userId, query: `orders bolla ${rif}`, timeoutMs: 90_000 });
    return { lettura: validaBolla(j), metodo: 'CLAUDE' };
  } catch (e) { return { errore: `lettura non riuscita: ${String(e.message).slice(0, 200)}`, metodo: 'CLAUDE' }; }
}
async function abbina(l) {
  let f = null;
  if (l.supplier_vat) f = await one(`SELECT id, name FROM suppliers WHERE regexp_replace(coalesce(vat_number, ''), '\\D', '', 'g') = $1 LIMIT 1`, [l.supplier_vat]);
  if (!f && l.supplier_name) f = await one(`SELECT id, name FROM suppliers WHERE lower(name) = lower($1) OR lower($1) LIKE lower(name) || '%' OR lower(name) LIKE lower($1) || '%' ORDER BY (lower(name) = lower($1)) DESC LIMIT 1`, [l.supplier_name]);
  const righe = [];
  for (const r of l.righe) {
    let a = null; let come = null; const c = norm(r.codice);
    if (c) {
      a = f ? await one(`SELECT a.id, a.name FROM supplier_prices sp JOIN articles a ON a.id=sp.article_id WHERE sp.supplier_id=$1 AND regexp_replace(upper(coalesce(sp.supplier_code, '')), '[^A-Z0-9]', '', 'g') = $2 LIMIT 1`, [f.id, c]) : null; if (a) come = 'codice a listino';
      if (!a) { const tutti = await many(`SELECT id, name FROM articles WHERE active AND $1 IN (regexp_replace(upper(coalesce(supplier_code, '')), '[^A-Z0-9]', '', 'g'), regexp_replace(upper(coalesce(silva_code, '')), '[^A-Z0-9]', '', 'g'), regexp_replace(upper(code), '[^A-Z0-9]', '', 'g'), regexp_replace(upper(coalesce(gtin, '')), '[^A-Z0-9]', '', 'g')) LIMIT 2`, [c]); if (tutti.length === 1) { a = tutti[0]; come = 'codice'; } }
    }
    if (!a && r.descrizione) { const tutti = await many('SELECT id, name FROM articles WHERE active AND lower(name) = lower($1) LIMIT 2', [r.descrizione]); if (tutti.length === 1) { a = tutti[0]; come = 'descrizione'; } }
    righe.push({ ...r, article_id: a?.id || null, article_name: a?.name || null, come });
  }
  let po = null;
  const num = String(l.order_ref || '').toUpperCase().match(/OA-\d{4}-\d{3,}/)?.[0];
  if (num) po = await one('SELECT id, number, supplier_id FROM purchase_orders WHERE number=$1', [num]);
  const ids = righe.map((r) => r.article_id).filter(Boolean);
  if (!po && f && ids.length) po = await one(`SELECT po.id, po.number, po.supplier_id FROM purchase_orders po WHERE po.supplier_id=$1 AND po.status IN ('INVIATO','PARZIALE')
      AND EXISTS (SELECT 1 FROM purchase_order_lines pl WHERE pl.po_id=po.id AND pl.article_id = ANY($2::int[]) AND pl.qty > pl.qty_received) ORDER BY po.sent_at DESC NULLS LAST LIMIT 1`, [f.id, ids]);
  if (po && !f) f = await one('SELECT id, name FROM suppliers WHERE id=$1', [po.supplier_id]);
  return { fornitore: f, righe, po };
}
async function calcolaRiscontro(righe, poId, ddtDate) {
  const ordine = poId ? await many('SELECT l.id, l.article_id, a.name, l.qty, l.qty_received FROM purchase_order_lines l JOIN articles a ON a.id=l.article_id WHERE l.po_id=$1', [poId]) : null;
  const ids = righe.map((r) => r.article_id).filter(Boolean);
  const dal = ddtDate || new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  const v = ids.length ? await many(`SELECT article_id, sum(qty)::float AS d FROM stock_ledger WHERE ubicazione='ESTERNO' AND tipo IN ('LETTURA','INIZIALE') AND article_id = ANY($1::int[]) AND at >= ($2::date - 2) GROUP BY article_id`, [ids, dal]) : [];
  return riscontraBolla({ righe, ordine, variazioni: new Map(v.map((x) => [x.article_id, x.d])) });
}

// ---------------------------------------------------------------- registro
/** Registra un file arrivato alla casella o caricato a mano. Lo stesso file (SHA-256) non entra due volte. */
export async function ingestBolla({ buffer, filename = '', mime = null, source = 'CASELLA', graphId = null, receivedAt = null, fromEmail = null, subject = null, userId = null }) {
  const tipo = mime || tipoFile(buffer, filename); if (!tipo) throw bad('Il file non è un PDF né un\'immagine');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const gia = await one('SELECT id FROM delivery_notes WHERE sha256=$1', [sha]); if (gia) return { id: gia.id, doppio: true };
  const { lettura, errore, metodo } = await leggiBolla(buffer, tipo, { userId, rif: filename });
  let campi = { status: 'NON_LEGGIBILE', motivo: errore || null, lines: [], supplier_id: null, po_id: null, riscontro: null };
  if (lettura && lettura.e_bolla === false) campi = { ...campi, status: 'NON_BOLLA', motivo: lettura.motivo };
  else if (lettura) {
    const ab = await abbina(lettura);
    campi = { status: 'DA_VERIFICARE', motivo: null, lines: ab.righe, supplier_id: ab.fornitore?.id || null, po_id: ab.po?.id || null, riscontro: await calcolaRiscontro(ab.righe, ab.po?.id || null, lettura.ddt_date),
      supplier_name: lettura.supplier_name, supplier_vat: lettura.supplier_vat, ddt_number: lettura.ddt_number, ddt_date: lettura.ddt_date, order_ref: lettura.order_ref, destination: lettura.destination };
  }
  const row = await one(`INSERT INTO delivery_notes (source, graph_id, received_at, from_email, subject, filename, mime, sha256, file, status, metodo, motivo, supplier_name, supplier_vat, supplier_id, ddt_number, ddt_date, order_ref, destination, lines, po_id, riscontro)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::date,$18,$19,$20,$21,$22) RETURNING id`,
  [source, graphId, receivedAt || new Date().toISOString(), fromEmail ? String(fromEmail).toLowerCase().slice(0, 200) : null, subject ? String(subject).slice(0, 300) : null, String(filename || 'bolla').slice(0, 200), tipo, sha, buffer, campi.status, metodo, campi.motivo,
    campi.supplier_name || null, campi.supplier_vat || null, campi.supplier_id, campi.ddt_number || null, campi.ddt_date || null, campi.order_ref || null, campi.destination || null, JSON.stringify(campi.lines), campi.po_id, campi.riscontro ? JSON.stringify(campi.riscontro) : null]);
  return { id: row.id, status: campi.status, doppio: false };
}
const SEL = `SELECT d.id, d.source, d.received_at, d.from_email, d.subject, d.filename, d.mime, d.status, d.metodo, d.motivo, d.supplier_name, d.supplier_vat, d.supplier_id, f.name AS fornitore, d.ddt_number, d.ddt_date::text AS ddt_date, d.order_ref, d.destination,
    d.lines, d.po_id, po.number AS po_number, po.status AS po_status, d.riscontro, d.reviewed_by_name, d.reviewed_at, d.note, d.created_at
  FROM delivery_notes d LEFT JOIN suppliers f ON f.id=d.supplier_id LEFT JOIN purchase_orders po ON po.id=d.po_id`;
export const elencoBolle = ({ stato = null } = {}) => many(`${SEL} WHERE ($1::text IS NULL OR d.status=$1) ORDER BY (d.status='DA_VERIFICARE') DESC, d.created_at DESC LIMIT 300`, [stato]);
export async function bolla(id) { const d = await one(`${SEL} WHERE d.id=$1`, [id]); if (!d) throw notFound('Bolla non trovata'); return d; }
export const fileBolla = (id) => one('SELECT filename, mime, file FROM delivery_notes WHERE id=$1', [id]);
/** Correzione a mano: fornitore, ordine d'acquisto, articoli delle righe, dati della bolla. Ricalcola il riscontro. */
export async function correggiBolla(id, { supplier_id, po_id, ddt_number, ddt_date, righe }) {
  const d = await bolla(id); if (['RISCONTRATA', 'ARCHIVIATA'].includes(d.status)) throw bad('Bolla già chiusa');
  let lines = d.lines || [];
  if (Array.isArray(righe)) lines = righe.map((r) => ({ codice: r.codice || null, descrizione: r.descrizione || null, qty: Number(r.qty) || 0, unita: r.unita || null, lotto: r.lotto || null, scadenza: r.scadenza || null, article_id: r.article_id ? Number(r.article_id) : null, come: r.come || (r.article_id ? 'a mano' : null) })).filter((r) => r.qty > 0);
  for (const r of lines) if (r.article_id) r.article_name = (await one('SELECT name FROM articles WHERE id=$1', [r.article_id]))?.name || null;
  const po = po_id === undefined ? d.po_id : (po_id || null); const giorno = ddt_date === undefined ? d.ddt_date : (ddt_date || null);
  await q(`UPDATE delivery_notes SET supplier_id=$2, po_id=$3, ddt_number=$4, ddt_date=$5::date, lines=$6, riscontro=$7, status='DA_VERIFICARE', motivo=NULL WHERE id=$1`,
    [id, supplier_id === undefined ? d.supplier_id : (supplier_id || null), po, ddt_number === undefined ? d.ddt_number : (ddt_number || null), giorno, JSON.stringify(lines), JSON.stringify(await calcolaRiscontro(lines, po, giorno))]);
  return bolla(id);
}
/** Conferma: registra l'entrata sull'ordine d'acquisto per le righe a posto (mai oltre il residuo) e chiude la bolla. */
export async function confermaBolla(id, user, { nota = null } = {}) {
  const d = await bolla(id); if (d.status !== 'DA_VERIFICARE') throw bad('La bolla non è da verificare');
  if (!d.po_id) throw bad('Bolla senza ordine d\'acquisto: abbinala a un ordine, oppure archiviala indicando perché non c\'è');
  const r = await calcolaRiscontro(d.lines || [], d.po_id, d.ddt_date);
  const perRiga = new Map();
  for (const x of r.righe) if (x.po_line_id && ['OK', 'ECCEDENZA'].includes(x.esito)) { const n = Math.min(x.qty, Math.max(0, x.residuo)); if (n > 0) perRiga.set(x.po_line_id, { line_id: x.po_line_id, qty: (perRiga.get(x.po_line_id)?.qty || 0) + n, lot: x.lotto, expiry: x.scadenza }); }
  if (!perRiga.size) throw bad('Nessuna riga della bolla corrisponde a merce ancora da ricevere su questo ordine');
  const giorno = d.ddt_date && d.ddt_date <= todayRome() ? d.ddt_date : todayRome();
  const out = await entrataAcquisto(d.po_id, { righe: [...perRiga.values()], data: giorno, ddt: d.ddt_number, bolla: d.id }, user);
  await q(`UPDATE delivery_notes SET status='RISCONTRATA', riscontro=$2, reviewed_by=$3, reviewed_by_name=$4, reviewed_at=now(), note=$5 WHERE id=$1`, [id, JSON.stringify({ ...r, entrata: out }), user?.id || null, user?.full_name || null, nota]);
  return { ok: true, ...out, eccedenze: r.righe.filter((x) => x.esito === 'ECCEDENZA').length, da_guardare: r.righe.filter((x) => !['OK', 'ECCEDENZA'].includes(x.esito)).length };
}
export async function archiviaBolla(id, user, nota) {
  const d = await bolla(id); if (d.status === 'RISCONTRATA') throw bad('Bolla già riscontrata');
  if (d.status === 'DA_VERIFICARE' && !String(nota || '').trim()) throw bad('Archiviare una bolla senza riscontro vuole il motivo');
  await q(`UPDATE delivery_notes SET status='ARCHIVIATA', reviewed_by=$2, reviewed_by_name=$3, reviewed_at=now(), note=$4 WHERE id=$1`, [id, user?.id || null, user?.full_name || null, nota || null]);
  return { ok: true };
}

// ---------------------------------------------------------------- casella
let inCorso = null;
export async function sincronizzaBolle({ userId = null } = {}) {
  if (!graphConfigured()) return { letta: false, motivo: 'lettura della posta non configurata sulla Suite (credenziali Microsoft)' };
  if (inCorso) return inCorso;
  const casella = await casellaBolle();
  inCorso = (async () => {
    let messaggi = 0, file = 0;
    try {
      const mb = await resolveMailbox(casella);
      const salvato = await getSetting('ddt_casella_since');
      const since = salvato ? new Date(new Date(salvato).getTime() - 10 * 60_000).toISOString() : new Date(Date.now() - 7 * 86400000).toISOString();
      let last = salvato || since;
      for (const m of await messaggiDa(mb.id, since, { top: 40 })) {
        if (await one('SELECT 1 AS x FROM delivery_note_messages WHERE graph_id=$1', [m.id])) { if (m.receivedDateTime > last) last = m.receivedDateTime; continue; }
        messaggi++; const esiti = [];
        const atts = await graph(`/users/${encodeURIComponent(mb.id)}/messages/${m.id}/attachments?$select=id,name,contentType,size,isInline`);
        for (const a of atts.value || []) {
          if (a['@odata.type'] !== '#microsoft.graph.fileAttachment' || Number(a.size || 0) > 15_000_000 || (a.isInline && Number(a.size || 0) < 15_000)) continue;
          const full = await graph(`/users/${encodeURIComponent(mb.id)}/messages/${m.id}/attachments/${a.id}`);
          const buffer = full.contentBytes ? Buffer.from(full.contentBytes, 'base64') : null; const mime = tipoFile(buffer, a.name || '');
          if (!mime) { esiti.push(`${a.name || 'file'}: non è un PDF né un'immagine`); continue; }
          const r = await ingestBolla({ buffer, filename: a.name, mime, graphId: m.id, receivedAt: m.receivedDateTime, fromEmail: m.from?.emailAddress?.address, subject: m.subject, userId });
          file++; esiti.push(`${a.name || 'file'}: ${r.doppio ? 'già registrato' : r.status}`);
        }
        await q(`INSERT INTO delivery_note_messages (graph_id, received_at, from_email, subject, esito) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (graph_id) DO NOTHING`, [m.id, m.receivedDateTime, m.from?.emailAddress?.address ? String(m.from.emailAddress.address).toLowerCase().slice(0, 200) : null, String(m.subject || '').slice(0, 300), (esiti.join(' · ') || 'nessun file nel messaggio').slice(0, 1000)]);
        if (m.receivedDateTime > last) last = m.receivedDateTime;
        await set('ddt_casella_since', last);
      }
      await set('ddt_casella_since', last); await set('ddt_casella_ultima_lettura', new Date().toISOString()); await set('ddt_casella_errore', '');
      return { letta: true, messaggi, file };
    } catch (e) {
      const motivo = (() => { try { return motivoLettura(e.message, casella) || e.message; } catch { return e.message; } })();
      await set('ddt_casella_errore', String(motivo).slice(0, 500));
      return { letta: false, motivo: String(motivo).slice(0, 500) };
    } finally { inCorso = null; }
  })();
  return inCorso;
}
export async function statoCasellaBolle() {
  return { casella: await casellaBolle(), configurata: graphConfigured(), lettura_automatica: aiEnabled() || MOCK(), ultima_lettura: await getSetting('ddt_casella_ultima_lettura', null), errore: (await getSetting('ddt_casella_errore', '')) || null,
    da_verificare: (await one(`SELECT count(*)::int AS n FROM delivery_notes WHERE status='DA_VERIFICARE'`)).n, senza_ordine: (await one(`SELECT count(*)::int AS n FROM delivery_notes WHERE status='DA_VERIFICARE' AND po_id IS NULL`)).n };
}

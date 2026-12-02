// Casella pos@toscanadiagnostica.it → Scontrini POS del rendiconto (v0.99.47, CEO 02/12/2026).
// Alla casella arrivano le foto o le scansioni dello scontrino di CHIUSURA GIORNALIERA del POS. Mentre un rendiconto è in compilazione
// la pagina chiede ogni minuto (e con il pulsante "Recupera chiusura del …") di leggere la casella: ogni allegato nuovo viene letto
// (numero TML, data, totali per circuito) e registrato in pos_inbox; al rendiconto si propongono SOLO le chiusure con il TML della sede
// (Sedi e fondo cassa > Terminali POS) e con la data del rendiconto. Un TML = un terminale = una sede: abbinamento uno a uno.
// Lettura dell'immagine: Claude (lib/claude.js della Suite) quando la chiave è configurata; altrimenti, o se fallisce, OCR locale
// (tesseract) con un lettore a regole. CASH_POS_LETTURA_MOCK=1 fuori produzione: il "file" è il JSON atteso (collaudo e prove).
// Nei log del server solo id e conteggi.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { one, many, q } from '../db.js';
import { getSetting } from './util.js';
import { CIRCUITS } from './cash.js';
import { aiEnabled, askJson } from '../../../lib/claude.js';
import { graphConfigured, graph, resolveMailbox, messaggiDa, motivoLettura } from '../../../lib/graphInbox.js';

const run = promisify(execFile);
export const MAILBOX = (process.env.CASH_POS_MAILBOX || 'pos@toscanadiagnostica.it').trim().toLowerCase();
export const INTERVALLO_SECONDI = 60;
const MOCK = () => process.env.CASH_POS_LETTURA_MOCK === '1' && process.env.NODE_ENV !== 'production';
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;

// ======================= Regole pure =======================
/** Numero TML normalizzato: solo cifre, senza zeri iniziali ("TML 00012345" → "12345"). */
export const normTml = (s) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '');
/** TML di una sede dal campo "Terminali POS" (separati da virgola, punto e virgola o spazio), normalizzati e senza doppi. */
export const tmlDellaSede = (posTerminals) => [...new Set(String(posTerminals || '').split(/[,;\s]+/).map(normTml).filter(Boolean))];

const numero = (v) => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? r2(v) : null;
  let s = String(v).replace(/[^\d.,-]/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = Number(s); return Number.isFinite(n) ? r2(n) : null;
};
/** Data in AAAA-MM-GG da "01/12/26", "01-12-2026", "2026-12-01"; null se non è una data vera. */
export function dataIso(v) {
  const s = String(v ?? '').trim(); let y, m, d;
  let k = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (k) [, y, m, d] = k;
  else { k = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/); if (!k) return null; [, d, m, y] = k; if (y.length === 2) y = `20${y}`; }
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}
const circuito = (v) => {
  const s = String(v || '').toUpperCase();
  if (CIRCUITS.includes(s)) return s;
  if (/BANCOMAT|PAGOBANC|MAESTRO|V\s?PAY|DEBIT/.test(s)) return 'BANCOMAT';
  if (/VISA|MASTER|AMEX|AMERICAN|DINERS|JCB|UNIONPAY|CREDIT|CARTA/.test(s)) return 'CARTA_CREDITO';
  if (/BUON|TICKET|EDENRED|PELLEGRINI|SODEXO/.test(s)) return 'BUONI_PASTO';
  if (/SATISPAY|BANCOMAT\s?PAY|APP|WALLET|ALIPAY|WECHAT/.test(s)) return 'APP';
  return 'ALTRO';
};

/**
 * Lettura grezza (da Claude, dall'OCR o dal collaudo) → forma controllata, oppure { chiusura: false, motivo }.
 * Una chiusura vale solo con TML e data leggibili: senza, non si può abbinare a una sede e a un giorno.
 */
export function validaLettura(j) {
  if (!j || typeof j !== 'object') return { chiusura: false, motivo: 'lettura vuota' };
  if (j.chiusura === false) return { chiusura: false, motivo: String(j.motivo || 'non è uno scontrino di chiusura POS').slice(0, 300) };
  const tml = normTml(j.tml), data = dataIso(j.data), totale = numero(j.totale);
  const righe = (Array.isArray(j.righe) ? j.righe : []).map((x) => ({ circuito: circuito(x?.circuito || x?.descrizione), descrizione: String(x?.descrizione || x?.circuito || '').slice(0, 80), n: Number.isFinite(Number(x?.n)) ? Number(x.n) : null, importo: numero(x?.importo) }))
    .filter((x) => x.importo != null && x.importo > 0);
  const somma = r2(righe.reduce((a, x) => a + x.importo, 0));
  const tot = totale != null ? totale : (righe.length ? somma : null);
  const manca = [!tml && 'numero TML', !data && 'data', tot == null && 'totale'].filter(Boolean);
  if (manca.length) return { chiusura: true, leggibile: false, motivo: `Scontrino di chiusura letto senza ${manca.join(', ')}`, tml, tml_letto: String(j.tml || '').trim().slice(0, 40), data, totale: tot, righe };
  if (tot < 0 || tot > 1_000_000) return { chiusura: true, leggibile: false, motivo: 'Totale non plausibile', tml, tml_letto: String(j.tml || '').trim().slice(0, 40), data, totale: tot, righe };
  return { chiusura: true, leggibile: true, tml, tml_letto: String(j.tml || '').trim().slice(0, 40), data, ora: j.ora ? String(j.ora).slice(0, 8) : null, numero: j.numero ? String(j.numero).slice(0, 40) : null,
    totale: tot, righe, quadra: !righe.length || Math.abs(somma - tot) <= 0.01 };
}

/**
 * Righe "Scontrini POS" del rendiconto da una chiusura: una per circuito quando il dettaglio quadra con il totale, altrimenti una
 * sola riga con il totale (circuito "Altro", da correggere a mano). Una chiusura a zero non genera righe.
 */
export function righeRendiconto(c) {
  const base = { terminal_id: c.tml_letto || c.tml || '', receipt_number: c.numero || '', auth_code: '', inbox_id: c.inbox_id ?? null, note: `Chiusura POS da ${MAILBOX}` };
  if (!(Number(c.totale) > 0)) return [];
  const per = {};
  for (const x of c.righe || []) per[x.circuito] = r2((per[x.circuito] || 0) + Number(x.importo));
  const somma = r2(Object.values(per).reduce((a, x) => a + x, 0));
  if (Object.keys(per).length && Math.abs(somma - Number(c.totale)) <= 0.01) return CIRCUITS.filter((k) => per[k] > 0).map((k) => ({ ...base, circuit: k, amount: per[k] }));
  return [{ ...base, circuit: 'ALTRO', amount: r2(c.totale) }];
}

/** Lettore a regole del testo OCR di uno scontrino di chiusura (riserva quando Claude non è disponibile). */
export function leggiTestoOcr(testo) {
  const t = String(testo || '');
  if (!/CHIUSURA|TOTAL[EI]/i.test(t)) return { chiusura: false, motivo: 'nel testo non compaiono "chiusura" o "totali"' };
  const tml = (t.match(/\bT(?:ML|ERM(?:INALE)?\.?|ID)\b[\s.:nN°]*([0-9][0-9 ]{4,11})/i) || [])[1];
  const data = (t.match(/\b(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})\b/) || [])[1];
  const importi = (r) => [...r.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/g)].map((m) => numero(m[1]));
  let totale = null;
  for (const r of t.split(/\r?\n/)) if (/TOTALE\s+(GENERALE|COMPLESSIVO|GIORNALIERO|POS|EUR|EURO)|TOT\.?\s*GEN/i.test(r)) { const v = importi(r); if (v.length) totale = v[v.length - 1]; }
  if (totale == null) for (const r of t.split(/\r?\n/)) if (/^\s*TOTALE\b/i.test(r)) { const v = importi(r); if (v.length) totale = v[v.length - 1]; }
  return { chiusura: true, tml, data, totale, righe: [] };
}

// ======================= Lettura del file =======================
const SISTEMA = `Leggi la foto o la scansione di uno scontrino stampato da un terminale POS italiano e rispondi SOLO con un oggetto JSON.
Interessa solo lo scontrino di CHIUSURA GIORNALIERA (detto anche "chiusura contabile", "totali", "totali giornalieri", "chiusura cassa POS"): riporta i totali della giornata del terminale.
Se l'immagine non è uno scontrino di chiusura POS (scontrino di un singolo pagamento, logo, firma, documento diverso, immagine illeggibile) rispondi {"chiusura": false, "motivo": "..."}.
Altrimenti rispondi:
{"chiusura": true,
 "tml": "numero del terminale stampato dopo la sigla TML (o Term., TID, Terminale), cifre come stampate",
 "data": "data della chiusura in formato AAAA-MM-GG",
 "ora": "HH:MM oppure null",
 "numero": "numero della chiusura o della sessione contabile, oppure null",
 "totale": numero con punto decimale: il totale generale degli incassi della giornata,
 "righe": [{"circuito": "BANCOMAT | CARTA_CREDITO | BUONI_PASTO | APP | ALTRO", "descrizione": "come stampato, es. PAGOBANCOMAT, VISA, MASTERCARD", "n": numero di operazioni o null, "importo": numero}]}
Regole: trascrivi solo ciò che è stampato, non stimare e non completare cifre che non si leggono; se TML, data o totale non si leggono con certezza metti null in quel campo. PagoBancomat, Maestro, V Pay e carte di debito = BANCOMAT; Visa, Mastercard, American Express e carte di credito = CARTA_CREDITO. Gli storni riducono il totale e non vanno tra le righe.`;

async function riduci(buffer, mime) {
  // foto del telefono: raddrizzata secondo EXIF e ridotta (lato lungo 2000 px, JPEG) per stare nei limiti di lettura e di archivio
  if (!/^image\//.test(mime)) return { buffer, mime };
  try { const sharp = (await import('sharp')).default; return { buffer: await sharp(buffer).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer(), mime: 'image/jpeg' }; }
  catch { return { buffer, mime }; }
}
async function ocr(buffer, mime) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pos-')); const est = mime === 'application/pdf' ? 'pdf' : 'jpg';
  try {
    let img = path.join(dir, `s.${est}`); await fs.writeFile(img, buffer);
    if (est === 'pdf') { await run(process.env.PDFTOPPM_BIN || 'pdftoppm', ['-r', '200', '-png', '-f', '1', '-l', '1', img, path.join(dir, 'p')], { timeout: 30_000 }); img = path.join(dir, (await fs.readdir(dir)).find((f) => f.startsWith('p') && f.endsWith('.png'))); }
    const { stdout } = await run(process.env.TESSERACT_BIN || 'tesseract', [img, 'stdout', '-l', process.env.OCR_LANG || 'ita', '--psm', '6'], { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
const TIPI_CLAUDE = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** Legge un allegato: { lettura (validaLettura), metodo, file: { buffer, mime } }. Non lancia: un file non leggibile torna con il motivo. */
export async function leggiScontrino(bufferOrig, mimeOrig, { userId = null, rif = '' } = {}) {
  if (MOCK()) {
    try { const t = bufferOrig.toString('latin1'); return { lettura: validaLettura(JSON.parse(Buffer.from(t.slice(t.indexOf('{')), 'latin1').toString('utf8'))), metodo: 'MOCK', file: { buffer: bufferOrig, mime: mimeOrig } }; }
    catch { return { lettura: { chiusura: false, motivo: 'collaudo: il file non è il JSON atteso' }, metodo: 'MOCK', file: { buffer: bufferOrig, mime: mimeOrig } }; }
  }
  const file = await riduci(bufferOrig, mimeOrig); let errAi = null;
  if (aiEnabled() && (TIPI_CLAUDE.includes(file.mime) || file.mime === 'application/pdf') && file.buffer.length <= 3_700_000) {
    try {
      const data = file.buffer.toString('base64');
      const blocco = file.mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } : { type: 'image', source: { type: 'base64', media_type: file.mime, data } };
      const j = await askJson({ kind: 'cash_pos', system: SISTEMA, user: [blocco, { type: 'text', text: 'Leggi lo scontrino e rispondi con il solo JSON.' }], maxTokens: 1500, userId, query: `cash scontrino POS ${rif}`, timeoutMs: 60_000 });
      return { lettura: validaLettura(j), metodo: 'CLAUDE', file };
    } catch (e) { errAi = e.message; }
  }
  try { const l = validaLettura(leggiTestoOcr(await ocr(file.buffer, file.mime))); return { lettura: l, metodo: 'OCR', file }; }
  catch (e) { return { lettura: { chiusura: true, leggibile: false, motivo: `File non leggibile${errAi ? ` (Claude: ${errAi.slice(0, 120)})` : ''}: ${String(e.message).slice(0, 160)}` }, metodo: 'OCR', file }; }
}

// ======================= Registro =======================
const set = (key, value) => q('INSERT INTO app_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [key, String(value ?? '')]);

/** Registra un allegato arrivato alla casella (o caricato in collaudo). Lo stesso file (sha256) non si rilegge. */
export async function ingestAllegato({ graphId = null, messageId = null, receivedAt = null, fromEmail = null, subject = '', filename = '', mime = '', buffer, simulato = false, userId = null }) {
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const gia = await one('SELECT id, esito FROM pos_inbox WHERE sha256=$1', [sha]);
  if (gia) return { id: gia.id, esito: gia.esito, doppio: true };
  const { lettura: l, metodo, file } = await leggiScontrino(buffer, mime, { userId, rif: sha.slice(0, 8) });
  const esito = !l.chiusura ? 'NON_CHIUSURA' : l.leggibile ? 'LETTO' : 'NON_LETTO';
  const row = await one(`INSERT INTO pos_inbox (graph_id, message_id, received_at, from_email, subject, filename, mime, sha256, file, esito, metodo, tml, tml_letto, closing_date, closing_time, closing_number, total, lines, dettaglio, simulato)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT (sha256) DO NOTHING RETURNING id`,
  [graphId, messageId, receivedAt || new Date(), fromEmail ? String(fromEmail).toLowerCase().slice(0, 200) : null, String(subject || '').slice(0, 300), String(filename || '').slice(0, 200), file.mime, sha,
    esito === 'NON_CHIUSURA' ? null : file.buffer, esito, metodo, l.tml || null, l.tml_letto || null, l.data || null, l.ora || null, l.numero || null, l.totale ?? null, JSON.stringify(l.righe || []),
    [l.motivo, l.leggibile && l.quadra === false ? 'il dettaglio per circuito non quadra con il totale' : null].filter(Boolean).join('; ') || null, simulato]);
  return { id: row?.id ?? null, esito, doppio: !row };
}

/** Tipo vero del file dai primi byte (il tipo dichiarato dalla posta non è affidabile: spesso application/octet-stream). */
export function tipoFile(buf, nome = '') {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 3).toString('latin1') === 'GIF') return 'image/gif';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp' && /hei[cfx]|mif1|msf1/.test(buf.subarray(8, 12).toString('latin1'))) return 'image/heic';
  if (/\.(tiff?|bmp)$/i.test(nome)) return `image/${nome.split('.').pop().toLowerCase()}`;
  return null;
}
/**
 * Un file del messaggio va in lettura? Gli allegati veri sempre (fino a 15 MB); le immagini nel corpo della mail solo sopra 15 KB,
 * per lasciare fuori i loghi delle firme. Il tipo si decide poi dai byte (tipoFile).
 */
export const daLeggere = (a) => a['@odata.type'] === '#microsoft.graph.fileAttachment' && Number(a.size || 0) <= 15_000_000 && (!a.isInline || Number(a.size || 0) >= 15_000);
let inCorso = null;

/**
 * Legge i messaggi nuovi della casella. Non più di una lettura ogni 50 secondi in tutta la Suite (più operatori con il rendiconto
 * aperto non moltiplicano le letture). Non lancia: l'esito resta nelle impostazioni (pos_casella_ultima_lettura, pos_casella_errore).
 * v0.99.48: si guardano i file di OGNI messaggio (una foto nel corpo della mail non risulta tra gli "allegati" di Microsoft); ogni
 * messaggio lascia una riga in pos_inbox_messaggi; la finestra di lettura si sovrappone di 10 minuti e i messaggi già letti si saltano.
 */
export async function sincronizza({ forza = false, userId = null } = {}) {
  if (!graphConfigured()) return { letta: false, motivo: 'lettura della posta non configurata sulla Suite (credenziali Microsoft)' };
  if (inCorso) return inCorso;
  const ora = new Date(), soglia = new Date(ora.getTime() - (forza ? 5_000 : 50_000)).toISOString();
  await q("INSERT INTO app_settings (key, value) VALUES ('pos_casella_turno', '') ON CONFLICT (key) DO NOTHING");
  const turno = await one("UPDATE app_settings SET value=$1 WHERE key='pos_casella_turno' AND value < $2 RETURNING key", [ora.toISOString(), soglia]);
  if (!turno) return { letta: false, motivo: 'letta da meno di un minuto' };
  inCorso = (async () => {
    let messaggi = 0, allegati = 0, letti = 0;
    try {
      const mb = await resolveMailbox(MAILBOX);
      const salvato = await getSetting('pos_casella_since');
      const since = salvato ? new Date(new Date(salvato).getTime() - 10 * 60_000).toISOString() : new Date(Date.now() - 7 * 86400000).toISOString();
      let last = salvato || since;
      for (const m of await messaggiDa(mb.id, since, { top: 40 })) {
        if (await one('SELECT 1 AS x FROM pos_inbox_messaggi WHERE graph_id=$1', [m.id])) { if (m.receivedDateTime > last) last = m.receivedDateTime; continue; }
        messaggi++;
        const atts = await graph(`/users/${encodeURIComponent(mb.id)}/messages/${m.id}/attachments?$select=id,name,contentType,size,isInline`);
        const tutti = atts.value || []; let presi = 0; const esiti = [];
        for (const a of tutti) {
          if (!daLeggere(a)) { esiti.push(`${a.name || 'file'}: ${a['@odata.type'] !== '#microsoft.graph.fileAttachment' ? 'non è un file' : a.isInline ? 'immagine piccola nel corpo (firma)' : 'oltre 15 MB'}`); continue; }
          const full = await graph(`/users/${encodeURIComponent(mb.id)}/messages/${m.id}/attachments/${a.id}`);
          const buffer = full.contentBytes ? Buffer.from(full.contentBytes, 'base64') : null;
          const mime = tipoFile(buffer, a.name || '');
          if (!mime) { esiti.push(`${a.name || 'file'}: non è un'immagine né un PDF`); continue; }
          allegati++; presi++;
          const r = await ingestAllegato({ graphId: m.id, messageId: m.internetMessageId, receivedAt: m.receivedDateTime, fromEmail: m.from?.emailAddress?.address, subject: m.subject, filename: a.name, mime, buffer, userId });
          if (r.esito === 'LETTO' && !r.doppio) letti++;
          const riga = r.id ? await one(`SELECT esito, tml_letto, to_char(closing_date,'DD/MM/YYYY') AS d, total, dettaglio FROM pos_inbox WHERE id=$1`, [r.id]) : null;
          esiti.push(`${a.name || 'file'}: ${!riga ? r.esito : riga.esito === 'LETTO' ? `chiusura TML ${riga.tml_letto} del ${riga.d}, totale ${Number(riga.total).toFixed(2).replace('.', ',')} €` : riga.esito === 'NON_CHIUSURA' ? `non è uno scontrino di chiusura (${riga.dettaglio || 'non riconosciuto'})` : `non leggibile (${riga.dettaglio || 'TML, data o totale mancanti'})`}${r.doppio ? ' (file già arrivato)' : ''}`);
        }
        await q(`INSERT INTO pos_inbox_messaggi (graph_id, received_at, from_email, subject, allegati, immagini, esito) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (graph_id) DO NOTHING`,
          [m.id, m.receivedDateTime, m.from?.emailAddress?.address ? String(m.from.emailAddress.address).toLowerCase().slice(0, 200) : null, String(m.subject || '').slice(0, 300), tutti.length, presi, (esiti.join(' · ') || 'nessun file nel messaggio').slice(0, 1000)]);
        if (m.receivedDateTime > last) last = m.receivedDateTime;
        await set('pos_casella_since', last);
      }
      await set('pos_casella_since', last);
      await set('pos_casella_ultima_lettura', new Date().toISOString()); await set('pos_casella_errore', '');
      if (messaggi) console.log(`[cash] casella POS: ${messaggi} messaggi, ${allegati} file, ${letti} chiusure lette`);
      return { letta: true, messaggi, allegati, letti };
    } catch (e) {
      const motivo = (() => { try { return motivoLettura(e.message, MAILBOX) || e.message; } catch { return e.message; } })();
      await set('pos_casella_errore', String(motivo).slice(0, 500));
      console.warn(`[cash] casella POS non letta: ${String(e.message).slice(0, 200)}`);
      return { letta: false, motivo: String(motivo).slice(0, 500) };
    } finally { inCorso = null; }
  })();
  return inCorso;
}

const chiusura = (x) => ({ inbox_id: x.id, tml: x.tml, tml_letto: x.tml_letto || x.tml, data: typeof x.closing_date === 'string' ? x.closing_date.slice(0, 10) : x.closing_date, ora: x.closing_time, numero: x.closing_number,
  totale: x.total == null ? null : Number(x.total), righe: x.lines || [], ricevuta_il: x.received_at, mittente: x.from_email, filename: x.filename, metodo: x.metodo, dettaglio: x.dettaglio, report_id: x.report_id, simulato: x.simulato });

/**
 * Chiusure arrivate per un rendiconto: stesso giorno e TML della sede. In più, per aiutare a completare le impostazioni, le chiusure
 * del giorno con un TML che non appartiene a NESSUNA sede (mai quelle di un'altra sede) e gli scontrini del giorno non leggibili.
 */
export async function chiusurePer(rep) {
  const sede = await one('SELECT pos_terminals FROM sites_v WHERE id=$1', [rep.site_id]);
  const miei = tmlDellaSede(sede?.pos_terminals);
  const tutti = new Set((await many('SELECT pos_terminals FROM sites_v WHERE pos_terminals IS NOT NULL')).flatMap((s) => tmlDellaSede(s.pos_terminals)));
  const delGiorno = await many(`SELECT id, tml, tml_letto, to_char(closing_date,'YYYY-MM-DD') AS closing_date, closing_time, closing_number, total, lines, received_at, from_email, filename, metodo, dettaglio, report_id, simulato, esito
    FROM pos_inbox WHERE closing_date=$1 AND esito IN ('LETTO','NON_LETTO') ORDER BY received_at, id`, [rep.report_date]);
  const letti = delGiorno.filter((x) => x.esito === 'LETTO');
  // scontrini arrivati nelle ultime 24 ore che non si sono potuti leggere (senza TML o data non si sa di chi sono): solo il numero
  const nonLetti = (await one("SELECT count(*)::int AS n FROM pos_inbox WHERE esito='NON_LETTO' AND received_at > now() - interval '24 hours'")).n;
  return {
    non_letti_24h: nonLetti,
    tml_sede: miei,
    chiusure: letti.filter((x) => miei.includes(x.tml)).map((x) => ({ ...chiusura(x), righe_rendiconto: righeRendiconto({ ...chiusura(x) }), in_altro_rendiconto: x.report_id != null && x.report_id !== rep.id })),
    senza_sede: letti.filter((x) => !tutti.has(x.tml)).map((x) => ({ inbox_id: x.id, tml_letto: x.tml_letto || x.tml, totale: Number(x.total), ricevuta_il: x.received_at })),
  };
}

export async function statoCasella() {
  const [ultima, errore] = await Promise.all([getSetting('pos_casella_ultima_lettura'), getSetting('pos_casella_errore')]);
  const messaggi = await many("SELECT received_at, from_email, subject, allegati, immagini, esito FROM pos_inbox_messaggi WHERE received_at > now() - interval '48 hours' ORDER BY received_at DESC LIMIT 5");
  return { messaggi, casella: MAILBOX, configurata: graphConfigured(), ultima_lettura: ultima || null, errore: errore || null, intervallo_secondi: INTERVALLO_SECONDI, lettura: MOCK() ? 'MOCK' : aiEnabled() ? 'CLAUDE' : 'OCR' };
}

/** La chiusura appartiene a questo rendiconto? (stessa data, TML della sede) */
export async function chiusuraDelRendiconto(rep, inboxId) {
  const x = await one(`SELECT id, tml, to_char(closing_date,'YYYY-MM-DD') AS d, esito, mime, filename, (file IS NOT NULL) AS ha_file FROM pos_inbox WHERE id=$1`, [inboxId]);
  if (!x || x.esito !== 'LETTO' || x.d !== String(rep.report_date).slice(0, 10)) return null;
  const sede = await one('SELECT pos_terminals FROM sites_v WHERE id=$1', [rep.site_id]);
  return tmlDellaSede(sede?.pos_terminals).includes(x.tml) ? x : null;
}

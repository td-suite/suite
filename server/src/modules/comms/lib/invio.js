// Fornitori di invio del widget Comunicazione, sostituibili canale per canale.
//   EMAIL    → Brevo (API transazionale v3, POST /smtp/email), mittente info@toscanadiagnostica.it
//   SMS      → Skebby (API REST v1.0: login con Basic, POST /sms con message_type GP = Classic+, alias mittente da GET /alias)
//   WHATSAPP → nessun fornitore collegato: il canale è predisposto e resta spento
// Senza credenziali un canale è "non collegato": la campagna si prepara, si prova e si approva, ma non parte.
import { config } from '../config.js';

const scaduto = (ms) => AbortSignal.timeout(ms);
export const statoCanali = () => ({
  EMAIL: { fornitore: 'Brevo', collegato: Boolean(config.brevoKey), manca: config.brevoKey ? null : 'chiave COMMS_BREVO_API_KEY non impostata nel servizio' },
  SMS: { fornitore: 'Skebby', collegato: Boolean(config.skebbyUser && config.skebbyPassword), manca: config.skebbyUser && config.skebbyPassword ? null : 'credenziali COMMS_SKEBBY_USER e COMMS_SKEBBY_PASSWORD non impostate nel servizio' },
  WHATSAPP: { fornitore: null, collegato: false, manca: 'nessun fornitore WhatsApp scelto: serve un fornitore con dati nell\'Unione Europea' },
});

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/**
 * Testo della campagna → HTML dell'email. Regole di scrittura: una riga vuota separa i paragrafi; "## Titolo" è un titolo;
 * **grassetto**; una riga "[Testo del pulsante](https://…)" diventa un pulsante; gli indirizzi https:// diventano collegamenti.
 */
export function corpoHtml(testo) {
  const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" style="color:#1C505E">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" style="color:#1C505E">$2</a>');
  return String(testo || '').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const btn = b.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (btn) return `<p style="margin:22px 0"><a href="${esc(btn[2])}" style="background:#1C505E;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;display:inline-block">${esc(btn[1])}</a></p>`;
    if (b.startsWith('## ')) return `<h2 style="margin:22px 0 8px;font-size:19px;color:#01212C">${inline(b.slice(3))}</h2>`;
    return `<p style="margin:0 0 14px">${inline(b).replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
}
export function emailHtml({ oggetto, corpo, urlDisiscrizione, finalita, azienda = {} }) {
  const piede = [azienda.ragione_sociale || 'Toscana Diagnostica S.r.l.', azienda.indirizzo || 'Via di Pratignone 13/4, 50019 Sesto Fiorentino (FI)', azienda.piva ? `P.IVA ${azienda.piva}` : 'P.IVA 07528130482'].join(' · ');
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(oggetto)}</title></head>
<body style="margin:0;background:#f3f6f6;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#0f2a33">
<div style="max-width:620px;margin:24px auto;background:#ffffff;border:1px solid #dbe5e7;border-radius:12px;overflow:hidden">
  <div style="background:#01212C;padding:20px 28px;color:#FFFAE3;font-weight:700;font-size:16px;letter-spacing:.3px">TOSCANA DIAGNOSTICA</div>
  <div style="padding:28px;font-size:15px;line-height:1.55">${corpoHtml(corpo)}</div>
  <div style="padding:16px 28px;border-top:1px solid #dbe5e7;color:#5b6f75;font-size:12px;line-height:1.5">${esc(piede)}<br>
    ${finalita === 'PROMOZIONALE' ? 'Ricevi questa email perché hai dato il consenso a ricevere comunicazioni da Toscana Diagnostica.' : 'Comunicazione di Toscana Diagnostica.'}
    ${urlDisiscrizione ? `<a href="${esc(urlDisiscrizione)}" style="color:#5b6f75">Non voglio più ricevere queste comunicazioni</a>.` : ''}</div>
</div></body></html>`;
}

/** Invio di una email con Brevo. Ritorna { ok, id } oppure { ok: false, errore, definitivo } (definitivo = indirizzo rifiutato). */
export async function inviaEmail({ to, nome, oggetto, html, testo, urlDisiscrizione, tag }) {
  if (!config.brevoKey) return { ok: false, errore: 'email non collegata', definitivo: false };
  try {
    const res = await fetch(`${config.brevoUrl}/smtp/email`, { method: 'POST', signal: scaduto(20000), headers: { 'api-key': config.brevoKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { email: config.mittenteEmail, name: config.mittenteNome }, to: [{ email: to, ...(nome ? { name: nome } : {}) }], subject: oggetto, htmlContent: html, textContent: testo,
        ...(urlDisiscrizione ? { headers: { 'List-Unsubscribe': `<${urlDisiscrizione}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}), ...(tag ? { tags: [tag] } : {}) }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, id: j.messageId || null };
    return { ok: false, errore: `Brevo ${res.status}: ${String(j.message || j.code || 'invio rifiutato').slice(0, 200)}`, definitivo: res.status === 400 };
  } catch (e) { return { ok: false, errore: `Brevo non raggiungibile: ${e.message}`, definitivo: false }; }
}

// ---------------------------------------------------------------- Skebby
let sessione = { chiavi: null, fino: 0 };
async function skebbyChiavi() {
  if (sessione.chiavi && Date.now() < sessione.fino) return sessione.chiavi;
  const res = await fetch(`${config.skebbyUrl}/login`, { signal: scaduto(15000), headers: { authorization: `Basic ${Buffer.from(`${config.skebbyUser}:${config.skebbyPassword}`).toString('base64')}` } });
  const t = (await res.text()).trim();
  if (!res.ok || !t.includes(';')) throw new Error(`accesso a Skebby rifiutato (${res.status})`);
  const [user_key, Session_key] = t.split(';');
  sessione = { chiavi: { user_key, Session_key }, fino: Date.now() + 20 * 60 * 1000 };
  return sessione.chiavi;
}
async function skebby(method, path, body) {
  const k = await skebbyChiavi();
  const res = await fetch(`${config.skebbyUrl}${path}`, { method, signal: scaduto(20000), headers: { ...k, 'content-type': 'application/json', accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401) sessione = { chiavi: null, fino: 0 };
  const j = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, j };
}
/** Invio di un SMS di qualità Classic+ (rapporto di consegna e mittente personalizzato). */
export async function inviaSms({ to, testo, mittente }) {
  if (!statoCanali().SMS.collegato) return { ok: false, errore: 'SMS non collegati', definitivo: false };
  try {
    const r = await skebby('POST', '/sms', { message_type: 'GP', message: testo, recipient: [to], ...(mittente ? { sender: mittente } : {}), returnCredits: false });
    if (r.ok && r.j.result === 'OK') return { ok: true, id: r.j.order_id || r.j.internal_order_id || null };
    return { ok: false, errore: `Skebby ${r.status}: ${String(r.j.result || r.j.message || 'invio rifiutato').slice(0, 200)}`, definitivo: r.status === 400 };
  } catch (e) { return { ok: false, errore: `Skebby non raggiungibile: ${e.message}`, definitivo: false }; }
}
/** Alias mittente approvati sul conto Skebby (registrati presso AGCOM): sono i mittenti SMS selezionabili. */
export async function aliasSkebby() {
  if (!statoCanali().SMS.collegato) return { ok: false, errore: statoCanali().SMS.manca, alias: [] };
  try {
    const r = await skebby('GET', '/alias?pageNumber=1&pageSize=50&hide-not-approved=true');
    if (!r.ok) return { ok: false, errore: `Skebby ${r.status}`, alias: [] };
    const lista = Array.isArray(r.j.alias) ? r.j.alias : Array.isArray(r.j.result) ? r.j.result : [];
    return { ok: true, alias: lista.map((a) => String(a.alias || a.name || '').trim()).filter(Boolean) };
  } catch (e) { return { ok: false, errore: e.message, alias: [] }; }
}

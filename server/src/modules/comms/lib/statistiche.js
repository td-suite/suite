// Statistiche del widget Comunicazione: cosa succede a ogni messaggio dopo la partenza.
//  - EMAIL: il fornitore (Brevo) chiama la Suite a ogni evento (webhook): consegnato, aperto, clic, rimbalzo, reclamo, disiscrizione.
//    Un rimbalzo definitivo, un indirizzo non valido, un reclamo o una disiscrizione fatta dal programma di posta mettono l'indirizzo
//    nella lista di esclusione, da soli.
//  - SMS: lo stato di consegna si legge da Skebby per ogni messaggio partito (job comms:esiti), finché non è definitivo.
// Le aperture sono un dato per difetto e per eccesso insieme: chi blocca le immagini non risulta, alcuni programmi di posta aprono
// da soli. I clic sono il dato affidabile.
import crypto from 'node:crypto';
import { one, many, q } from '../db.js';
import { config } from '../config.js';
import { statoCanali, statoSms, leggiStatoTwilio } from './invio.js';

/** Segreto dell'indirizzo che riceve gli eventi del fornitore email: creato una volta, sta nelle impostazioni. */
export async function segretoWebhook() {
  const r = await one(`SELECT value FROM impostazioni WHERE key='webhook_segreto'`);
  if (typeof r?.value === 'string' && r.value.length >= 24) return r.value;
  const s = crypto.randomBytes(24).toString('base64url');
  await q(`INSERT INTO impostazioni (key, value) VALUES ('webhook_segreto', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [JSON.stringify(s)]);
  return s;
}
export const urlWebhook = async () => `${String(config.baseUrl || '').replace(/\/+$/, '')}/api/comms/pub/eventi/brevo/${await segretoWebhook()}`;

/** Indirizzo a cui Twilio comunica lo stato di ogni messaggio (StatusCallback): viaggia con ogni invio, non va configurato in Twilio. */
export const urlEsitoTwilio = async () => `${String(config.baseUrl || '').replace(/\/+$/, '')}/api/comms/pub/eventi/twilio/${await segretoWebhook()}`;

const escludi = (canale, indirizzo, motivo, campagnaId, nota) => q(`INSERT INTO esclusioni (canale, indirizzo, motivo, campagna_id, nota) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (canale, indirizzo) DO NOTHING`, [canale, indirizzo, motivo, campagnaId, nota || null]);
const quando = (ev) => { const s = Number(ev.ts_event || ev.ts_epoch && ev.ts_epoch / 1000 || ev.ts); return s > 1e9 ? new Date(s * 1000) : new Date(); };

/** Regola pura: evento di Brevo → cosa registrare. null = evento che non interessa. */
export function leggiEventoBrevo(ev) {
  const tipo = String(ev?.event || '').toLowerCase();
  const m = { delivered: 'CONSEGNATO', opened: 'APERTO', unique_opened: 'APERTO', proxy_open: 'APERTO', unique_proxy_open: 'APERTO', click: 'CLIC', hard_bounce: 'RIMBALZO_DEFINITIVO', invalid_email: 'RIMBALZO_DEFINITIVO',
    blocked: 'RIMBALZO_DEFINITIVO', error: 'RIMBALZO_TEMPORANEO', soft_bounce: 'RIMBALZO_TEMPORANEO', deferred: 'RIMANDATO', spam: 'RECLAMO', unsubscribed: 'DISISCRITTO' }[tipo];
  if (!m) return null;
  const tag = [].concat(ev.tags || ev.tag || []).map(String).find((t) => /^campagna-\d+$/.test(t));
  return { tipo: m, email: String(ev.email || '').trim().toLowerCase(), messageId: ev['message-id'] ? String(ev['message-id']) : null, campagnaId: tag ? Number(tag.slice(9)) : null,
    link: m === 'CLIC' ? String(ev.link || '').slice(0, 1000) : null, motivo: ev.reason ? String(ev.reason).slice(0, 200) : null, at: quando(ev) };
}

/** Applica un evento di Brevo all'invio a cui si riferisce. Ritorna il tipo registrato oppure null se l'invio non si trova. */
export async function registraEventoBrevo(ev) {
  const e = leggiEventoBrevo(ev);
  if (!e || !e.email) return null;
  const i = (e.messageId && await one(`SELECT i.id, i.campagna_id, i.indirizzo FROM invii i WHERE i.fornitore_id = $1 AND i.indirizzo = $2`, [e.messageId, e.email]))
    || (e.campagnaId && await one(`SELECT i.id, i.campagna_id, i.indirizzo FROM invii i WHERE i.campagna_id = $1 AND i.indirizzo = $2`, [e.campagnaId, e.email]));
  if (!i) return null;
  if (e.tipo === 'CONSEGNATO') await q(`UPDATE invii SET consegnato_il = coalesce(consegnato_il, $2), esito='consegnato', rimbalzo = CASE WHEN rimbalzo='TEMPORANEO' THEN NULL ELSE rimbalzo END WHERE id=$1`, [i.id, e.at]);
  else if (e.tipo === 'APERTO') await q(`UPDATE invii SET aperto_il = coalesce(aperto_il, $2), aperture = aperture + 1, consegnato_il = coalesce(consegnato_il, $2) WHERE id=$1`, [i.id, e.at]);
  else if (e.tipo === 'CLIC') {
    await q(`UPDATE invii SET clic_il = coalesce(clic_il, $2), clic = clic + 1, aperto_il = coalesce(aperto_il, $2), consegnato_il = coalesce(consegnato_il, $2) WHERE id=$1`, [i.id, e.at]);
    if (e.link && !/\/api\/comms\/pub\/d\//.test(e.link)) await q(`INSERT INTO clic (campagna_id, invio_id, link, primo_il) VALUES ($1,$2,$3,$4) ON CONFLICT (invio_id, link) DO UPDATE SET n = clic.n + 1`, [i.campagna_id, i.id, e.link, e.at]);
  } else if (e.tipo === 'RIMBALZO_DEFINITIVO') {
    await q(`UPDATE invii SET rimbalzo='DEFINITIVO', esito=$2 WHERE id=$1`, [i.id, e.motivo || 'indirizzo respinto']);
    await escludi('EMAIL', i.indirizzo, 'RIMBALZO', i.campagna_id, e.motivo);
  } else if (e.tipo === 'RIMBALZO_TEMPORANEO') await q(`UPDATE invii SET rimbalzo = coalesce(rimbalzo, 'TEMPORANEO'), esito=$2 WHERE id=$1 AND consegnato_il IS NULL`, [i.id, e.motivo || 'consegna non riuscita']);
  else if (e.tipo === 'RIMANDATO') await q(`UPDATE invii SET esito=$2 WHERE id=$1 AND consegnato_il IS NULL AND rimbalzo IS NULL`, [i.id, e.motivo || 'consegna rimandata']);
  else if (e.tipo === 'RECLAMO') { await q(`UPDATE invii SET reclamo_il = coalesce(reclamo_il, $2) WHERE id=$1`, [i.id, e.at]); await escludi('EMAIL', i.indirizzo, 'RECLAMO', i.campagna_id, 'segnalata come posta indesiderata'); }
  else if (e.tipo === 'DISISCRITTO') await escludi('EMAIL', i.indirizzo, 'DISISCRIZIONE', i.campagna_id, 'dal programma di posta');
  return e.tipo;
}

/** Applica a un invio lo stato dichiarato da Twilio (SMS o WhatsApp). canale serve per l'esclusione di un numero che non riceverà mai. */
async function applicaStatoTwilio(i, stato, codice) {
  const s = leggiStatoTwilio(stato, codice);
  await q(`UPDATE invii SET verificato_il=now(), esito=$2, consegnato_il = CASE WHEN $3 THEN coalesce(consegnato_il, now()) ELSE consegnato_il END,
      aperto_il = CASE WHEN $4 THEN coalesce(aperto_il, now()) ELSE aperto_il END, aperture = aperture + CASE WHEN $4 AND aperto_il IS NULL THEN 1 ELSE 0 END,
      rimbalzo = CASE WHEN $3 THEN NULL ELSE coalesce($5, rimbalzo) END WHERE id=$1`, [i.id, s.esito, s.consegnato, s.letto, s.rimbalzo]);
  if (s.rimbalzo === 'DEFINITIVO') await escludi(i.canale, i.indirizzo, 'RIMBALZO', i.campagna_id, s.esito);
  return s;
}
/** Evento di stato di Twilio (corpo del StatusCallback: MessageSid, MessageStatus, ErrorCode). Ritorna l'esito oppure null. */
export async function registraEventoTwilio(ev) {
  const sid = String(ev?.MessageSid || ev?.SmsSid || '').trim(); const stato = String(ev?.MessageStatus || ev?.SmsStatus || '').trim();
  if (!sid || !stato) return null;
  const i = await one(`SELECT i.id, i.campagna_id, i.indirizzo, k.canale FROM invii i JOIN campagne k ON k.id = i.campagna_id WHERE i.fornitore_id = $1`, [sid]);
  if (!i) return null;
  return (await applicaStatoTwilio(i, stato, ev.ErrorCode)).esito;
}

// Stati di Skebby (nome e sigla): consegnato, definitivamente non consegnato (numero sbagliato → esclusione), non consegnato, in corso
const SMS_OK = new Set(['DELIVERY_RECEIVED', 'DLVRD']);
const SMS_NUMERO = new Set(['UNPARSABLE_RCPT', 'UNKNRCPT', 'UNKNOWN_PREFIX', 'UNKNPFX', 'INVALID_DESTINATION', 'INVALIDDST']);
const SMS_KO = new Set(['ERROR', 'TIMEOUT', 'SMSC_REJECTED', 'KO', 'TOO_MANY_SMS_FROM_USER', 'TOOM4USER', 'TOO_MANY_SMS_FOR_NUMBER', 'TOOM4NUM', 'NUMBER_BLACKLISTED', 'NUMBER_USER_BLACKLISTED', 'BLACKLISTED', 'INVALID_CONTENTS', 'INVALIDCONTENTS']);
/** Regola pura: stato di Skebby → { consegnato, rimbalzo, definitivo, esito }. */
export function leggiStatoSms(stato) {
  const s = String(stato || '').toUpperCase();
  if (SMS_OK.has(s)) return { consegnato: true, rimbalzo: null, definitivo: true, esito: 'consegnato' };
  if (SMS_NUMERO.has(s)) return { consegnato: false, rimbalzo: 'DEFINITIVO', definitivo: true, esito: 'numero non valido' };
  if (SMS_KO.has(s)) return { consegnato: false, rimbalzo: 'TEMPORANEO', definitivo: true, esito: `non consegnato (${s})` };
  return { consegnato: false, rimbalzo: null, definitivo: false, esito: s ? `in consegna (${s})` : 'in consegna' };
}
/**
 * Job comms:esiti: legge dal fornitore lo stato degli SMS partiti negli ultimi tre giorni e non ancora definitivi. Con Twilio lo stato
 * arriva già da solo (StatusCallback): questa lettura copre gli eventi persi.
 */
export async function aggiornaEsitiSms({ limite = 150 } = {}) {
  if (!statoCanali().SMS.collegato) return { skipped: 'SMS non collegati' };
  const righe = await many(`SELECT i.id, i.campagna_id, i.indirizzo, i.fornitore_id FROM invii i JOIN campagne k ON k.id = i.campagna_id AND k.canale = 'SMS'
     WHERE i.stato = 'INVIATO' AND i.fornitore_id IS NOT NULL AND i.consegnato_il IS NULL AND i.rimbalzo IS NULL AND i.inviato_il >= now() - interval '3 days'
       AND (i.verificato_il IS NULL OR i.verificato_il < now() - interval '10 minutes') ORDER BY i.verificato_il NULLS FIRST, i.id LIMIT $1`, [limite]);
  const out = { letti: 0, consegnati: 0, non_consegnati: 0 };
  for (const i of righe) {
    const r = await statoSms(i.fornitore_id);
    if (!r.ok) { if (r.fermo) break; await q('UPDATE invii SET verificato_il=now() WHERE id=$1', [i.id]); continue; }
    out.letti++;
    let s;
    if (r.fornitore === 'TWILIO') s = await applicaStatoTwilio({ ...i, canale: 'SMS' }, r.stato, r.codice);
    else {
      s = leggiStatoSms(r.stato);
      await q(`UPDATE invii SET verificato_il=now(), esito=$2, consegnato_il = CASE WHEN $3 THEN coalesce($4::timestamptz, now()) ELSE consegnato_il END, rimbalzo=$5 WHERE id=$1`, [i.id, s.esito, s.consegnato, r.consegnato_il, s.rimbalzo]);
      if (s.rimbalzo === 'DEFINITIVO') await escludi('SMS', i.indirizzo, 'RIMBALZO', i.campagna_id, s.esito);
    }
    if (s.consegnato) out.consegnati++;
    if (s.rimbalzo) out.non_consegnati++;
  }
  return out;
}

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const NUMERI = `count(*) FILTER (WHERE i.stato='INVIATO')::int AS inviati, count(*) FILTER (WHERE i.stato='IN_CODA')::int AS in_coda, count(*) FILTER (WHERE i.stato='ESCLUSO')::int AS esclusi,
  count(*) FILTER (WHERE i.stato='FALLITO')::int AS falliti, count(*) FILTER (WHERE i.consegnato_il IS NOT NULL)::int AS consegnati, count(*) FILTER (WHERE i.aperto_il IS NOT NULL)::int AS aperti,
  count(*) FILTER (WHERE i.clic_il IS NOT NULL)::int AS cliccati, count(*) FILTER (WHERE i.rimbalzo='DEFINITIVO')::int AS rimbalzi, count(*) FILTER (WHERE i.rimbalzo='TEMPORANEO')::int AS non_consegnati,
  count(*) FILTER (WHERE i.reclamo_il IS NOT NULL)::int AS reclami, count(*) FILTER (WHERE i.stato='INVIATO' AND i.consegnato_il IS NULL AND i.rimbalzo IS NULL)::int AS in_attesa`;
/** Tassi sugli inviati e sui consegnati. Finché il fornitore non ha comunicato nessun esito, i tassi non si dichiarano. */
export function conTassi(x, canale) {
  const esiti = x.consegnati + x.rimbalzi + x.non_consegnati > 0;
  const base = esiti ? x.consegnati : 0;
  return { ...x, esiti_ricevuti: esiti, tasso_consegna: esiti ? pct(x.consegnati, x.inviati) : null, tasso_apertura: canale !== 'SMS' && base ? pct(x.aperti, base) : null,
    tasso_clic: canale === 'EMAIL' && base ? pct(x.cliccati, base) : null, tasso_rimbalzo: esiti ? pct(x.rimbalzi + x.non_consegnati, x.inviati) : null, tasso_disiscrizione: x.inviati ? pct(x.disiscritti || 0, x.inviati) : null };
}
export async function numeriCampagna(id, canale) {
  const x = await one(`SELECT ${NUMERI}, (SELECT count(*)::int FROM esclusioni e WHERE e.campagna_id=$1 AND e.motivo='DISISCRIZIONE') AS disiscritti FROM invii i WHERE i.campagna_id=$1`, [id]);
  const link = canale === 'EMAIL' ? await many(`SELECT link, count(*)::int AS persone, sum(n)::int AS clic FROM clic WHERE campagna_id=$1 GROUP BY link ORDER BY persone DESC, clic DESC LIMIT 30`, [id]) : [];
  const liste = await many(`SELECT coalesce(i.lista, '–') AS lista, ${NUMERI} FROM invii i WHERE i.campagna_id=$1 AND i.stato='INVIATO' GROUP BY 1 ORDER BY 2 DESC`, [id]);
  return { ...conTassi(x, canale), link, liste: liste.map((l) => conTassi({ ...l, disiscritti: 0 }, canale)) };
}
/** Destinatari di una campagna con l'esito di ciascuno. filtro: tutti, consegnati, aperti, cliccati, non_consegnati, in_attesa, non_partiti. */
export async function destinatariCampagna(id, filtro = 'tutti', limite = 2000) {
  const dove = { consegnati: `i.consegnato_il IS NOT NULL`, aperti: `i.aperto_il IS NOT NULL`, cliccati: `i.clic_il IS NOT NULL`, non_consegnati: `(i.rimbalzo IS NOT NULL OR i.stato='FALLITO')`,
    in_attesa: `i.stato='INVIATO' AND i.consegnato_il IS NULL AND i.rimbalzo IS NULL`, non_aperti: `i.consegnato_il IS NOT NULL AND i.aperto_il IS NULL`, non_partiti: `i.stato='ESCLUSO'`, reclami: `i.reclamo_il IS NOT NULL` }[filtro] || `i.stato <> 'ESCLUSO'`;
  return many(`SELECT i.nome, i.indirizzo, i.lista, i.stato, i.motivo, i.inviato_il, i.consegnato_il, i.aperto_il, i.aperture, i.clic_il, i.clic, i.rimbalzo, i.reclamo_il, i.esito,
      EXISTS (SELECT 1 FROM esclusioni e WHERE e.campagna_id = i.campagna_id AND e.indirizzo = i.indirizzo AND e.motivo='DISISCRIZIONE') AS disiscritto
    FROM invii i WHERE i.campagna_id=$1 AND ${dove} ORDER BY i.clic_il DESC NULLS LAST, i.aperto_il DESC NULLS LAST, i.id LIMIT $2`, [id, limite]);
}
/** Riepilogo per la pagina Statistiche: totali per canale nel periodo e una riga per campagna partita. */
export async function riepilogo(giorni = 90) {
  const g = Math.min(730, Math.max(7, Number(giorni) || 90));
  const campagne = (await many(`SELECT k.id, k.nome, k.canale, k.finalita, k.stato, k.avviata_il, ${NUMERI},
      (SELECT count(*)::int FROM esclusioni e WHERE e.campagna_id=k.id AND e.motivo='DISISCRIZIONE') AS disiscritti
    FROM campagne k JOIN invii i ON i.campagna_id = k.id WHERE k.avviata_il >= now() - ($1 || ' days')::interval GROUP BY k.id ORDER BY k.avviata_il DESC LIMIT 300`, [String(g)])).map((c) => conTassi(c, c.canale));
  const canali = {};
  for (const c of campagne) {
    const t = canali[c.canale] || (canali[c.canale] = { canale: c.canale, campagne: 0, inviati: 0, consegnati: 0, aperti: 0, cliccati: 0, rimbalzi: 0, non_consegnati: 0, reclami: 0, disiscritti: 0, in_coda: 0, esclusi: 0, falliti: 0, in_attesa: 0 });
    t.campagne++; for (const k of ['inviati', 'consegnati', 'aperti', 'cliccati', 'rimbalzi', 'non_consegnati', 'reclami', 'disiscritti']) t[k] += c[k];
  }
  const mesi = await many(`SELECT to_char(date_trunc('month', i.inviato_il), 'YYYY-MM') AS mese, k.canale, count(*)::int AS inviati FROM invii i JOIN campagne k ON k.id = i.campagna_id
     WHERE i.stato='INVIATO' AND i.inviato_il >= date_trunc('month', now()) - interval '11 months' GROUP BY 1, 2 ORDER BY 1`);
  return { giorni: g, canali: Object.values(canali).map((t) => conTassi(t, t.canale)), campagne, mesi };
}

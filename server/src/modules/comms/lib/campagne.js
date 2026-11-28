// Campagne: chi riceve e chi resta fuori (con il motivo), fotografia all'avvio, invio a scaglioni dal job del modulo.
import crypto from 'node:crypto';
import { one, many, q, tx } from '../db.js';
import { config } from '../config.js';
import { destinatariListe } from './destinatari.js';
import { filtraDestinatari, personalizza, controllaTesto, serveApprovazione, costoStimato, inFascia, PREDEFINITE } from './regole.js';
import { statoCanali, inviaEmail, inviaSms, inviaWhatsapp, emailHtml } from './invio.js';
import { urlEsitoTwilio } from './statistiche.js';

export async function impostazioni() {
  const r = Object.fromEntries((await many('SELECT key, value FROM impostazioni')).map((x) => [x.key, x.value]));
  return { ...PREDEFINITE, ...r };
}
export async function registra(req, action, entity, entityId, data) {
  await q('INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, data) VALUES ($1,$2,$3,$4,$5,$6)', [req?.user?.id || null, req?.user?.full_name || null, action, entity, entityId == null ? null : String(entityId), data ? JSON.stringify(data) : null]);
}

/** Chi riceve la campagna adesso: destinatari delle liste passati dai controlli (indirizzo, doppioni, esclusioni, consenso, frequenza). */
export async function preparaDestinatari(c) {
  const imp = await impostazioni();
  const tutti = (c.liste || []).length ? await destinatariListe(c.liste) : [];
  const esclusioni = new Set((await many('SELECT indirizzo FROM esclusioni WHERE canale = $1', [c.canale])).map((x) => x.indirizzo));
  const ids = tutti.filter((d) => d.origine === 'CONTATTO').map((d) => d.ref);
  const consensi = new Map((ids.length ? await many(`SELECT DISTINCT ON (contatto_id) contatto_id, stato FROM consensi WHERE canale = $1 AND contatto_id = ANY($2::int[]) ORDER BY contatto_id, raccolto_il DESC, id DESC`, [c.canale, ids]) : []).map((x) => [x.contatto_id, x.stato]));
  const recenti = new Map((await many(`SELECT i.indirizzo, count(*)::int AS n FROM invii i JOIN campagne k ON k.id = i.campagna_id WHERE i.stato = 'INVIATO' AND k.finalita = 'PROMOZIONALE' AND k.canale = $1 AND i.inviato_il >= now() - interval '7 days' AND k.id <> $2 GROUP BY i.indirizzo`, [c.canale, c.id || 0])).map((x) => [x.indirizzo, x.n]));
  const f = filtraDestinatari(tutti, { canale: c.canale, finalita: c.finalita, esclusioni, consensi, recenti, tetto: Number(imp.tetto_settimanale) });
  const motivi = {}; for (const e of f.esclusi) motivi[e.motivo] = (motivi[e.motivo] || 0) + 1;
  return { ...f, totale: tutti.length, motivi, imp };
}

/** Tutto ciò che serve sapere prima di inviare: numeri, avvisi sul testo, canale collegato, approvazione, costo, fascia oraria. */
export async function verifica(c) {
  const p = await preparaDestinatari(c);
  const canale = statoCanali()[c.canale];
  const avvisi = controllaTesto(c);
  const blocchi = avvisi.filter((a) => a.bloccante).map((a) => a.testo);
  if (!(c.liste || []).length) blocchi.push('Nessuna lista scelta');
  else if (!p.ok.length) blocchi.push('Nessun destinatario supera i controlli');
  if (!canale.collegato) blocchi.push(`Canale ${c.canale === 'EMAIL' ? 'email' : c.canale === 'SMS' ? 'SMS' : 'WhatsApp'} non collegato: ${canale.manca}`);
  if (c.canale !== 'EMAIL' && !c.mittente_id) blocchi.push('Scegli il mittente');
  if (c.canale === 'WHATSAPP') {
    if (!c.wa_modello_sid) blocchi.push('Scegli un modello WhatsApp approvato da Meta');
    // un modello di categoria marketing è una comunicazione promozionale: deve passare dai controlli sul consenso
    else if (c.wa_categoria === 'MARKETING' && c.finalita !== 'PROMOZIONALE') blocchi.push('Il modello scelto è di categoria marketing: la campagna va impostata come promozionale, così vale il controllo sul consenso');
  }
  if (!c.prova_il) blocchi.push('Manca l\'invio di prova: prima di chiedere l\'invio la campagna va provata su un indirizzo tuo');
  return { destinatari: p.ok.length, esclusi: p.esclusi.length, totale: p.totale, motivi: p.motivi, avvisi: avvisi.filter((a) => !a.bloccante).map((a) => a.testo), blocchi, canale,
    serve_approvazione: serveApprovazione(p.ok.length, c.finalita, p.imp), soglia_approvazione: Number(p.imp.soglia_approvazione), costo_stimato: costoStimato(c.canale, p.ok.length, c.corpo, p.imp),
    in_fascia: inFascia(c.canale, new Date(), p.imp), fascia: c.canale === 'EMAIL' ? null : `${p.imp.ora_da}:00–${p.imp.ora_a}:00, esclusa la domenica`,
    anteprima: p.ok.slice(0, 200).map((d) => ({ nome: [d.nome, d.cognome].filter(Boolean).join(' '), indirizzo: d.indirizzo, dettaglio: d.dettaglio, lista: d.lista })),
    anteprima_esclusi: p.esclusi.slice(0, 200).map((d) => ({ nome: [d.nome, d.cognome].filter(Boolean).join(' '), indirizzo: d.indirizzo, motivo: d.motivo })) };
}

export const urlDisiscrizione = (token) => `${String(config.baseUrl || '').replace(/\/+$/, '')}/api/comms/pub/d/${token}`;
/** Invio di un messaggio (prova o campagna). dati = { nome, cognome, organizzazione }. */
export async function spedisci(c, { indirizzo, dati = {}, token = null, mittente = null, prova = false }) {
  const corpo = personalizza(c.corpo, dati);
  if (c.canale === 'EMAIL') {
    const oggetto = `${prova ? '[PROVA] ' : ''}${personalizza(c.oggetto, dati)}`;
    const url = token ? urlDisiscrizione(token) : null;
    return inviaEmail({ to: indirizzo, nome: [dati.nome, dati.cognome].filter(Boolean).join(' '), oggetto, html: emailHtml({ oggetto, corpo, urlDisiscrizione: url, finalita: c.finalita }),
      testo: `${corpo}\n\n${url ? `Per non ricevere più queste comunicazioni: ${url}` : ''}`, urlDisiscrizione: url, tag: `campagna-${c.id}` });
  }
  if (c.canale === 'SMS') return inviaSms({ to: indirizzo, testo: `${prova ? 'PROVA ' : ''}${corpo}`, mittente, urlEsito: await urlEsitoTwilio() });
  // WhatsApp: il testo è quello del modello approvato; qui si compilano solo le sue variabili (testo fisso o campi del destinatario)
  const variabili = Object.fromEntries(Object.entries(c.wa_variabili || {}).map(([k, v]) => [k, personalizza(v, dati).trim() || '-']));
  return inviaWhatsapp({ to: indirizzo, mittente, modelloSid: c.wa_modello_sid, variabili, urlEsito: await urlEsitoTwilio() });
}

/** Avvio: rifà i controlli, fotografa destinatari ed esclusi in `invii` e mette la campagna in invio (il job la porta a termine). */
export async function avvia(c, userId) {
  const p = await preparaDestinatari(c);
  if (!p.ok.length) throw Object.assign(new Error('Nessun destinatario supera i controlli'), { status: 400 });
  await tx(async (k) => {
    const agg = await k.query(`UPDATE campagne SET stato='IN_INVIO', avviata_da=$2, avviata_il=now(), destinatari_n=$3, esclusi_n=$4, costo_stimato=$5, updated_at=now() WHERE id=$1 AND stato IN ('BOZZA','APPROVATA')`,
      [c.id, userId, p.ok.length, p.esclusi.length, costoStimato(c.canale, p.ok.length, c.corpo, p.imp)]);
    if (!agg.rowCount) throw Object.assign(new Error('La campagna è già partita o non è più inviabile'), { status: 400 });
    for (const d of p.ok) await k.query(`INSERT INTO invii (campagna_id, indirizzo, nome, dati, stato, token, lista) VALUES ($1,$2,$3,$4,'IN_CODA',$5,$6) ON CONFLICT (campagna_id, indirizzo) DO NOTHING`,
      [c.id, d.indirizzo, [d.nome, d.cognome].filter(Boolean).join(' ') || null, JSON.stringify({ nome: d.nome || '', cognome: d.cognome || '', organizzazione: d.organizzazione || '', origine: d.origine, ref: d.ref }), crypto.randomBytes(18).toString('base64url'), d.lista || null]);
    for (const d of p.esclusi.filter((x) => x.indirizzo)) await k.query(`INSERT INTO invii (campagna_id, indirizzo, nome, stato, motivo) VALUES ($1,$2,$3,'ESCLUSO',$4) ON CONFLICT (campagna_id, indirizzo) DO NOTHING`, [c.id, d.indirizzo, [d.nome, d.cognome].filter(Boolean).join(' ') || null, d.motivo]);
  });
  return { destinatari: p.ok.length, esclusi: p.esclusi.length };
}

/**
 * Job (ogni minuto): avvia le campagne approvate arrivate all'ora programmata e spedisce un lotto per ogni campagna in invio.
 * Prima di ogni messaggio ricontrolla la lista di esclusione (chi si è disiscritto mentre la campagna era in coda non riceve).
 * SMS e WhatsApp si fermano fuori fascia e riprendono al giro utile. Tre errori di collegamento di fila sospendono il giro.
 */
export async function eseguiCoda() {
  const out = { avviate: 0, inviati: 0, falliti: 0, concluse: 0 };
  for (const c of await many(`SELECT * FROM campagne WHERE stato='APPROVATA' AND programmata_il IS NOT NULL AND programmata_il <= now()`)) {
    try { await avvia(c, c.approvata_da); out.avviate++; } catch (e) { console.warn(`[comms] campagna ${c.id} non avviata: ${e.message}`); }
  }
  const imp = await impostazioni();
  for (const c of await many(`SELECT k.*, m.valore AS mittente FROM campagne k LEFT JOIN mittenti m ON m.id = k.mittente_id WHERE k.stato='IN_INVIO' ORDER BY k.avviata_il`)) {
    if (!statoCanali()[c.canale].collegato || !inFascia(c.canale, new Date(), imp)) continue;
    const coda = await many(`SELECT * FROM invii WHERE campagna_id=$1 AND stato='IN_CODA' ORDER BY id LIMIT $2`, [c.id, config.lotto]);
    let guasti = 0;
    for (const i of coda) {
      if (await one('SELECT 1 FROM esclusioni WHERE canale=$1 AND indirizzo=$2', [c.canale, i.indirizzo])) { await q(`UPDATE invii SET stato='ESCLUSO', motivo='in lista di esclusione' WHERE id=$1`, [i.id]); continue; }
      const r = await spedisci(c, { indirizzo: i.indirizzo, dati: i.dati || {}, token: i.token, mittente: c.mittente });
      if (r.ok) { await q(`UPDATE invii SET stato='INVIATO', inviato_il=now(), fornitore_id=$2 WHERE id=$1`, [i.id, r.id || null]); out.inviati++; guasti = 0; }
      else if (r.definitivo) { await q(`UPDATE invii SET stato='FALLITO', motivo=$2 WHERE id=$1`, [i.id, r.errore]); out.falliti++; }
      else { guasti++; console.warn(`[comms] campagna ${c.id}: ${r.errore}`); if (guasti >= 3) break; }
      if (config.pausaMs) await new Promise((ok) => setTimeout(ok, config.pausaMs));
    }
    if (!(await one(`SELECT 1 FROM invii WHERE campagna_id=$1 AND stato='IN_CODA' LIMIT 1`, [c.id]))) { await q(`UPDATE campagne SET stato='INVIATA', conclusa_il=now(), updated_at=now() WHERE id=$1`, [c.id]); out.concluse++; }
  }
  return out;
}

export { numeriCampagna as esitoCampagna } from './statistiche.js';

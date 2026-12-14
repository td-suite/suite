// Amazon Business · Ordering API (v0.99.75, CEO 14/12/2026): spese minute e cancelleria ordinate dalla Suite.
//  - Articoli con source 'AMAZON' e ASIN. Un ordine approvato con articoli Amazon ha canale 'AMAZON' (misto: ordine figlio <numero>-AMZ).
//  - placeOrder: POST {base}/ordering/2022-10-30/orders; orderDetails: GET {base}/ordering/2022-10-30/orders/{externalId}.
//    Autenticazione Login with Amazon: refresh token → access token (intestazione x-amz-access-token); x-amz-user-email = email
//    dell'acquirente del gruppo. Regione EU: https://eu.business-api.amazon.com. Fonte: documentazione Amazon Business Ordering API v1.
//  - Modalità di prova (attributo TrialMode): Amazon esegue tutti i controlli e NON crea l'ordine. È il valore predefinito.
//  - La API non comunica la consegna avvenuta: dà spedizioni, corriere, numero di tracciamento e finestra di consegna prevista.
//    La giacenza si carica quando la sede conferma l'arrivo (registraArrivoAmazon).
// Le funzioni "pure" (componiOrdineAmazon, leggiEsitoAmazon, leggiDettagliAmazon) non toccano né rete né database: sono coperte dai test.
import { one, many, q, tx } from '../db.js';
import { bad, notFound } from './util.js';
import { getConnector, logConnector } from '../../../lib/connectors.js';
import { event, markPicked, markShipped, markDelivered, ORDER_COLS, ORDER_JOINS } from './orderflow.js';

export const BASE_PREDEFINITA = 'https://eu.business-api.amazon.com';
export const PERCORSO = '/ordering/2022-10-30/orders';
// Login with Amazon: endpoint del token per regione (EU: api.amazon.co.uk)
const TOKEN_URL = { EU: 'https://api.amazon.co.uk/auth/o2/token', NA: 'https://api.amazon.com/auth/o2/token', FE: 'https://api.amazon.co.jp/auth/o2/token' };
const AREA = { IT: 'EU', DE: 'EU', FR: 'EU', ES: 'EU', UK: 'EU', IN: 'EU', US: 'NA', CA: 'NA', MX: 'NA', JP: 'FE', AU: 'FE' };
const VALUTA = { IT: 'EUR', DE: 'EUR', FR: 'EUR', ES: 'EUR', UK: 'GBP', IN: 'INR', US: 'USD', CA: 'CAD', MX: 'MXN', JP: 'JPY', AU: 'AUD' };
export const ASIN_RE = /^[A-Z0-9]{10}$/;
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const vero = (v, def) => (v === undefined || v === null || v === '' ? def : v === true || String(v).toLowerCase() === 'true');

/** Impostazioni lette dal connettore, con i valori predefiniti prudenti: spento, in prova, senza invio automatico. */
export function impostazioniAmazon(c) {
  const s = c?.settings || {};
  const region = String(s.region || 'IT').toUpperCase();
  return {
    region, valuta: VALUTA[region] || 'EUR', base: String(c?.base_url || BASE_PREDEFINITA).replace(/\/+$/, ''),
    group_id: String(s.group_id || '').trim(), buyer_email: String(s.buyer_email || '').trim(),
    trial: vero(s.trial_mode, true), push: vero(s.push_orders, false),
    tetto_ordine: Number(s.tetto_ordine) > 0 ? Number(s.tetto_ordine) : null,
    telefono: String(s.telefono || '').trim(),
    credenziali: Boolean(c?.credentials?.client_id && c?.credentials?.client_secret && c?.credentials?.refresh_token),
    abilitato: Boolean(c?.enabled),
  };
}
/** Cosa manca per poter trasmettere: elenco di testi per l'interfaccia (vuoto = pronto). */
export function mancanzeAmazon(imp) {
  const m = [];
  if (!imp.abilitato) m.push('connettore Amazon Business spento (Amministrazione › Connettori)');
  if (!imp.credenziali) m.push('credenziali Login with Amazon non impostate (client id, client secret, refresh token)');
  if (!imp.group_id) m.push('identificativo del gruppo di acquisto non impostato');
  if (!imp.buyer_email) m.push('email dell\'acquirente del gruppo non impostata');
  return m;
}
export const tokenUrlAmazon = (c) => String(c?.settings?.token_url || TOKEN_URL[AREA[String(c?.settings?.region || 'IT').toUpperCase()] || 'EU']);

// ---------------------------------------------------------------- regole pure
/** Identificativo nostro dell'ordine presso Amazon: il numero dell'ordine, più il tentativo dal secondo invio (Amazon rifiuta un externalId già usato). */
export const externalIdAmazon = (numero, tentativo = 0) => `${String(numero).replace(/[^A-Za-z0-9-]/g, '-')}${tentativo > 0 ? `-R${tentativo}` : ''}`.slice(0, 64);

/**
 * PlaceOrderRequest dall'ordine della Suite. ordine: { number, struttura_name, ops_notes }; righe: [{ id, asin, qty, prezzo }]
 * (prezzo = prezzo unitario atteso IVA esclusa, facoltativo: se c'è diventa l'ExpectedUnitPrice della salvaguardia);
 * indirizzo: { fullName, companyName, addressLine1, addressLine2, city, stateOrRegion, postalCode, countryCode, phoneNumber }.
 * Ritorna { richiesta, problemi }: con problemi non vuoti la richiesta non va inviata.
 */
export function componiOrdineAmazon({ ordine, righe, indirizzo, imp, tentativo = 0 }) {
  const problemi = [];
  const piene = (righe || []).filter((r) => Number(r.qty) > 0);
  if (!piene.length) problemi.push('nessuna riga con quantità');
  for (const r of piene) if (!ASIN_RE.test(String(r.asin || '').toUpperCase())) problemi.push(`articolo ${r.codice || r.id} senza ASIN valido`);
  for (const k of ['fullName', 'addressLine1', 'city', 'postalCode', 'countryCode']) if (!String(indirizzo?.[k] || '').trim()) problemi.push(`indirizzo di consegna incompleto (${k})`);
  if (!imp.group_id) problemi.push('identificativo del gruppo di acquisto mancante');
  if (!imp.buyer_email) problemi.push('email dell\'acquirente mancante');
  const atteso = r2(piene.reduce((a, r) => a + (Number(r.prezzo) > 0 ? Number(r.prezzo) * Number(r.qty) : 0), 0));
  if (imp.tetto_ordine && atteso > imp.tetto_ordine) problemi.push(`totale atteso ${atteso.toFixed(2)} oltre il tetto per ordine di ${imp.tetto_ordine.toFixed(2)}`);
  const pulito = Object.fromEntries(Object.entries({ addressType: 'PhysicalAddress', ...indirizzo }).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '').map(([k, v]) => [k, String(v).trim()]));
  const attributes = [
    { attributeType: 'PurchaseOrderNumber', purchaseOrderNumber: String(ordine.number) },
    { attributeType: 'BuyerReference', userReference: { userReferenceType: 'UserEmail', emailAddress: imp.buyer_email } },
    { attributeType: 'BuyingGroupReference', groupReference: { groupReferenceType: 'GroupIdentity', identifier: imp.group_id } },
    { attributeType: 'Region', region: imp.region },
    { attributeType: 'SelectedPaymentMethodReference', paymentMethodReference: { paymentMethodReferenceType: 'StoredPaymentMethod' } },
    { attributeType: 'ShippingAddress', address: pulito },
    ...(imp.trial ? [{ attributeType: 'TrialMode' }] : []),
  ];
  const lineItems = piene.map((r) => ({
    externalId: `L${r.id}`, quantity: Number(r.qty),
    attributes: [{ attributeType: 'SelectedProductReference', productReference: { productReferenceType: 'ProductIdentifier', id: String(r.asin).toUpperCase() } }],
    expectations: Number(r.prezzo) > 0 ? [{ expectationType: 'ExpectedUnitPrice', amount: { currencyCode: imp.valuta, amount: r2(r.prezzo) } }] : [],
  }));
  return { richiesta: { externalId: externalIdAmazon(ordine.number, tentativo), lineItems, attributes, expectations: [] }, problemi, totale_atteso: atteso };
}

const motivo = (artifacts = []) => {
  const piatti = artifacts.flatMap((a) => (a.rejectionArtifactType === 'RejectionGroup' ? a.supportingArtifacts || [] : [a]));
  const msg = piatti.find((a) => a.rejectionArtifactType === 'RejectionMessage')?.message;
  const code = piatti.find((a) => a.rejectionArtifactType === 'RejectionCode')?.code;
  return [msg, code ? `(${code})` : null].filter(Boolean).join(' ') || 'rifiutato da Amazon Business';
};
/**
 * Esito di placeOrder o orderDetails in forma piatta. Per riga: quantità accettata e rifiutata, prezzo unitario, numeri d'ordine Amazon,
 * finestra di consegna prevista. { righe: [{ line_id, accettate, rifiutate, prezzo, totale, ordini, consegna_da, consegna_a, motivo }],
 *   ordini: [numeri Amazon], totale, accettate, rifiutate, stato: 'ACCETTATO' | 'PARZIALE' | 'RIFIUTATO', motivi: [testi] }
 */
export function leggiEsitoAmazon(res) {
  const righe = [];
  for (const li of res?.lineItems || []) {
    const id = Number(String(li.externalId || '').replace(/^L/, '')) || null;
    let acc = 0, rif = 0, totale = 0, prezzo = null, da = null, a = null; const ordini = new Set(); const motivi = [];
    for (const it of li.acceptedItems || []) {
      acc += Number(it.quantity || 0);
      for (const x of it.artifacts || []) {
        if (x.acceptanceArtifactType === 'OrderIdentifier' && x.identifier) ordini.add(x.identifier);
        if (x.acceptanceArtifactType === 'UnitPrice' && x.amount) prezzo = Number(x.amount.amount);
        if (x.acceptanceArtifactType === 'Charge' && x.category === 'SUBTOTAL' && x.amount) totale += Number(x.amount.amount);
        if (x.acceptanceArtifactType === 'DeliveryTimeRange') { if (x.lowerBoundary && (!da || x.lowerBoundary < da)) da = x.lowerBoundary; if (x.upperBoundary && (!a || x.upperBoundary > a)) a = x.upperBoundary; }
      }
    }
    for (const it of li.rejectedItems || []) { rif += Number(it.quantity || 0); motivi.push(motivo(it.artifacts)); }
    righe.push({ line_id: id, accettate: acc, rifiutate: rif, prezzo, totale: r2(totale), ordini: [...ordini], consegna_da: da, consegna_a: a, motivo: [...new Set(motivi)].join('; ') || null });
  }
  const accettate = righe.reduce((s, r) => s + r.accettate, 0), rifiutate = righe.reduce((s, r) => s + r.rifiutate, 0);
  const motivi = [...new Set([...(res?.rejectionArtifacts?.length ? [motivo(res.rejectionArtifacts)] : []), ...righe.map((r) => r.motivo).filter(Boolean)])];
  const spese = (res?.acceptanceArtifacts || []).filter((x) => x.acceptanceArtifactType === 'Charge' && x.amount);
  const totaleOrdine = spese.find((x) => x.category === 'TOTAL' || x.type === 'TOTAL')?.amount?.amount;
  return {
    righe, ordini: [...new Set(righe.flatMap((r) => r.ordini))], accettate, rifiutate, motivi,
    totale: totaleOrdine != null ? r2(totaleOrdine) : r2(righe.reduce((s, r) => s + r.totale, 0)),
    stato: accettate > 0 && rifiutate === 0 ? 'ACCETTATO' : accettate > 0 ? 'PARZIALE' : 'RIFIUTATO',
  };
}
/** Spedizioni da orderDetails: [{ id, corriere, tracking, consegna_da, consegna_a }] (artifact Shipment a livello di ordine). */
export function leggiSpedizioniAmazon(res) {
  const out = [];
  for (const s of (res?.acceptanceArtifacts || []).filter((x) => x.acceptanceArtifactType === 'Shipment')) {
    for (const p of s.packages || []) {
      const t = (p.packageAttributes || []).find((x) => x.packageAttributeType === 'PackageTrackingAttribute') || {};
      out.push({ id: s.identifier || null, corriere: t.carrierName || null, tracking: p.packageReference?.value || null,
        consegna_da: t.deliveryDateRange?.startDateTime || null, consegna_a: t.deliveryDateRange?.endDateTime || null });
    }
  }
  return out;
}

// ---------------------------------------------------------------- rete
let tokenCache = { token: null, fino: 0, chiave: null };
/** Access token Login with Amazon dal refresh token (in memoria fino a un minuto prima della scadenza). */
export async function tokenAmazon(c, { forza = false } = {}) {
  const cr = c.credentials || {};
  if (!cr.client_id || !cr.client_secret || !cr.refresh_token) throw new Error('Credenziali Amazon Business non impostate (client id, client secret, refresh token)');
  const chiave = `${cr.client_id}:${String(cr.refresh_token).slice(-8)}`;
  if (!forza && tokenCache.token && tokenCache.chiave === chiave && Date.now() < tokenCache.fino) return tokenCache.token;
  const url = tokenUrlAmazon(c);
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: cr.refresh_token, client_id: cr.client_id, client_secret: cr.client_secret }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error(`Login with Amazon ha risposto ${res.status}: ${String(j.error_description || j.error || 'token non rilasciato').slice(0, 200)}`);
  tokenCache = { token: j.access_token, fino: Date.now() + (Number(j.expires_in || 3600) - 60) * 1000, chiave };
  return j.access_token;
}
async function chiamaAmazon(c, imp, metodo, percorso, corpo = null) {
  const t0 = Date.now(); let stato = 'ERRORE', msg = null;
  try {
    const token = await tokenAmazon(c);
    const res = await fetch(`${imp.base}${percorso}`, { method: metodo, signal: AbortSignal.timeout(30000),
      headers: { 'x-amz-access-token': token, 'x-amz-user-email': imp.buyer_email, Accept: 'application/json', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined });
    const testo = await res.text(); let j = null; try { j = testo ? JSON.parse(testo) : null; } catch { /* non JSON */ }
    if (!res.ok) { msg = `Amazon Business ha risposto ${res.status}: ${String(j?.errors?.[0]?.message || testo || '').slice(0, 300)}`; const e = new Error(msg); e.httpStatus = res.status; throw e; }
    stato = 'OK'; return j || {};
  } catch (e) { msg = msg || e.message; throw e; } finally {
    await logConnector({ kind: 'AMAZON', direction: 'OUT', module: 'orders', endpoint: `${metodo} ${percorso}`, status: stato, ms: Date.now() - t0, message: msg }).catch(() => {});
  }
}

// ---------------------------------------------------------------- flusso
const ordineCompleto = (id) => one(`SELECT ${ORDER_COLS}, s.address AS struttura_address, s.zip AS struttura_zip, s.province AS struttura_province ${ORDER_JOINS} WHERE o.id=$1`, [id]);
const righeAmazon = (id) => many(`SELECT l.id, l.article_id, coalesce(l.qty_approved, l.qty_requested, 0)::int AS qty, a.code AS codice, a.name, a.asin, a.amazon_price AS prezzo
  FROM order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=$1 ORDER BY a.name`, [id]);
/** Indirizzo di consegna dell'ordine: il punto di consegna se indicato, altrimenti la sede. */
export function indirizzoOrdine(o, imp, company = 'Toscana Diagnostica S.r.l.') {
  const p = Boolean(o.delivery_site_id);
  return { fullName: String(p ? o.delivery_site_name : o.struttura_name || '').slice(0, 50), companyName: company, addressLine1: p ? o.delivery_site_address : o.struttura_address,
    city: p ? o.delivery_site_city : o.struttura_city, stateOrRegion: p ? o.delivery_site_province : o.struttura_province, postalCode: p ? o.delivery_site_zip : o.struttura_zip, countryCode: 'IT', phoneNumber: imp.telefono || null };
}

/** Stato dell'integrazione per l'interfaccia (mai le credenziali). */
export async function statoAmazon() {
  const c = await getConnector('AMAZON'); const imp = impostazioniAmazon(c);
  const n = await one(`SELECT count(*) FILTER (WHERE source='AMAZON' AND active)::int AS articoli, count(*) FILTER (WHERE source='AMAZON' AND active AND asin IS NULL)::int AS senza_asin FROM articles`);
  const o = await one(`SELECT count(*) FILTER (WHERE status='APPROVATO' AND amazon_sent_at IS NULL)::int AS da_inviare, count(*) FILTER (WHERE status IN ('PRESO_IN_CARICO','SPEDITO'))::int AS in_arrivo FROM orders WHERE channel='AMAZON'`);
  return { pronto: mancanzeAmazon(imp).length === 0, mancanze: mancanzeAmazon(imp), prova: imp.trial, invio_automatico: imp.push, region: imp.region, tetto_ordine: imp.tetto_ordine, ...n, ...o };
}

/** Anteprima: la richiesta che partirebbe, senza inviarla. */
export async function anteprimaAmazon(orderId) {
  const o = await ordineCompleto(orderId); if (!o) throw notFound();
  const c = await getConnector('AMAZON'); const imp = impostazioniAmazon(c);
  const out = componiOrdineAmazon({ ordine: o, righe: await righeAmazon(orderId), indirizzo: indirizzoOrdine(o, imp), imp, tentativo: o.amazon_send_attempts || 0 });
  return { ...out, mancanze: mancanzeAmazon(imp), prova: imp.trial };
}

/**
 * Trasmette l'ordine ad Amazon Business. In modalità di prova Amazon non crea l'ordine: la Suite registra l'esito e l'ordine resta
 * "da inviare". Ordine reale accettato: PRESO_IN_CARICO con i numeri d'ordine Amazon; le quantità rifiutate riducono l'approvato.
 */
export async function inviaOrdineAmazon(orderId, { actor = 'sistema', userId = null, manuale = false } = {}) {
  const o = await ordineCompleto(orderId); if (!o) throw notFound();
  if (o.channel !== 'AMAZON') return { ok: false, skipped: 'non è un ordine Amazon Business' };
  if (o.status !== 'APPROVATO') return { ok: false, skipped: `stato ${o.status}` };
  if (o.amazon_sent_at && !o.amazon_trial) return { ok: false, skipped: 'già trasmesso' };
  const c = await getConnector('AMAZON'); const imp = impostazioniAmazon(c);
  const manca = mancanzeAmazon(imp);
  if (manca.length) { if (manuale) throw bad(`Amazon Business non è pronto: ${manca.join('; ')}`); return { ok: false, skipped: manca.join('; ') }; }
  if (!manuale && !imp.push) return { ok: false, skipped: 'invio automatico spento' };
  // v0.99.77 · budget mensile delle spese minute della struttura: sopra il budget l'invio automatico si ferma e decide l'Area Operations
  if (!manuale) {
    const { fuoriBudget } = await import('./ciclo.js');
    const sforo = await fuoriBudget(o.struttura_id);
    if (sforo) {
      if (o.amazon_last_error !== sforo) { await q(`UPDATE orders SET amazon_last_error=$2, updated_at=now() WHERE id=$1`, [orderId, sforo]); await event(orderId, userId, `Invio automatico ad Amazon Business fermato: ${sforo}`, { actor }); }
      return { ok: false, skipped: sforo };
    }
  }
  const righe = await righeAmazon(orderId);
  const comp = componiOrdineAmazon({ ordine: o, righe, indirizzo: indirizzoOrdine(o, imp), imp, tentativo: o.amazon_send_attempts || 0 });
  if (comp.problemi.length) {
    await q(`UPDATE orders SET amazon_status='ERRORE', amazon_last_error=$2, updated_at=now() WHERE id=$1`, [orderId, comp.problemi.join('; ')]);
    if (manuale) throw bad(`Ordine non trasmesso: ${comp.problemi.join('; ')}`);
    return { ok: false, error: comp.problemi.join('; ') };
  }
  let res;
  try { res = await chiamaAmazon(c, imp, 'POST', PERCORSO, comp.richiesta); } catch (e) {
    await q(`UPDATE orders SET amazon_status='ERRORE', amazon_last_error=$2, amazon_send_attempts=amazon_send_attempts+1, updated_at=now() WHERE id=$1`, [orderId, String(e.message).slice(0, 500)]);
    await event(orderId, userId, `Trasmissione ad Amazon Business non riuscita: ${String(e.message).slice(0, 200)}`, { actor });
    if (manuale) throw bad(e.message);
    return { ok: false, error: e.message };
  }
  const esito = leggiEsitoAmazon(res);
  if (imp.trial) {
    await q(`UPDATE orders SET amazon_status='PROVA', amazon_trial=TRUE, amazon_external_id=NULL, amazon_result=$2, amazon_total=$3, amazon_last_error=$4, amazon_checked_at=now(), amazon_send_attempts=amazon_send_attempts+1, updated_at=now() WHERE id=$1`,
      [orderId, JSON.stringify({ ...esito, prova: true }), esito.totale, esito.stato === 'RIFIUTATO' ? esito.motivi.join('; ') : null]);
    await event(orderId, userId, `Prova con Amazon Business (nessun ordine creato): ${esito.stato === 'RIFIUTATO' ? `rifiutato, ${esito.motivi.join('; ')}` : `${esito.accettate} confezioni accettabili${esito.rifiutate ? `, ${esito.rifiutate} rifiutate` : ''}, totale ${esito.totale.toFixed(2)}`}`, { actor });
    return { ok: true, prova: true, esito };
  }
  if (esito.stato === 'RIFIUTATO') {
    await q(`UPDATE orders SET amazon_status='RIFIUTATO', amazon_result=$2, amazon_last_error=$3, amazon_checked_at=now(), amazon_send_attempts=amazon_send_attempts+1, updated_at=now() WHERE id=$1`, [orderId, JSON.stringify(esito), esito.motivi.join('; ').slice(0, 500)]);
    await event(orderId, userId, `Amazon Business ha rifiutato l'ordine: ${esito.motivi.join('; ')}`, { actor });
    if (manuale) throw bad(`Amazon Business ha rifiutato l'ordine: ${esito.motivi.join('; ')}`);
    return { ok: false, rifiutato: true, esito };
  }
  await tx(async (cx) => {
    for (const r of esito.righe) if (r.line_id) await cx.query('UPDATE order_lines SET qty_approved=$2, note_ops = CASE WHEN $3::text IS NULL THEN note_ops ELSE concat_ws(\' · \', note_ops, $3::text) END WHERE id=$1 AND order_id=$4',
      [r.line_id, r.accettate, r.rifiutate ? `Amazon: ${r.rifiutate} non disponibili (${r.motivo || 'rifiutate'})` : null, orderId]);
    await cx.query(`UPDATE orders SET amazon_status=$2, amazon_trial=FALSE, amazon_external_id=$3, amazon_order_ids=$4, amazon_result=$5, amazon_total=$6, amazon_sent_at=now(), amazon_checked_at=now(), amazon_last_error=NULL, updated_at=now() WHERE id=$1`,
      [orderId, esito.stato, comp.richiesta.externalId, esito.ordini, JSON.stringify(esito), esito.totale]);
  });
  await markPicked(o, { reference: esito.ordini.join(', ') || comp.richiesta.externalId, userId, actor: 'Amazon Business',
    label: `Ordine ricevuto da Amazon Business${esito.ordini.length ? ` (n. ${esito.ordini.join(', ')})` : ''}: ${esito.accettate} confezioni, totale ${esito.totale.toFixed(2)}${esito.rifiutate ? ` · ${esito.rifiutate} non disponibili` : ''}` });
  return { ok: true, esito };
}

/** Rilegge lo stato presso Amazon di un ordine trasmesso: spedizioni e consegna prevista. SPEDITO alla prima spedizione. */
export async function sincronizzaOrdineAmazon(orderId, { userId = null } = {}) {
  const o = await ordineCompleto(orderId); if (!o) throw notFound();
  if (o.channel !== 'AMAZON' || !o.amazon_external_id) return { ok: false, skipped: 'non trasmesso' };
  const c = await getConnector('AMAZON'); const imp = impostazioniAmazon(c);
  const res = await chiamaAmazon(c, imp, 'GET', `${PERCORSO}/${encodeURIComponent(o.amazon_external_id)}`);
  const esito = leggiEsitoAmazon(res); const spedizioni = leggiSpedizioniAmazon(res);
  await q(`UPDATE orders SET amazon_result=$2, amazon_order_ids = CASE WHEN cardinality($3::text[]) > 0 THEN $3::text[] ELSE amazon_order_ids END, amazon_checked_at=now(), amazon_status = CASE WHEN $4 THEN 'SPEDITO' ELSE amazon_status END WHERE id=$1`,
    [orderId, JSON.stringify({ ...esito, spedizioni }), esito.ordini, spedizioni.length > 0]);
  if (spedizioni.length && ['APPROVATO', 'PRESO_IN_CARICO'].includes(o.status)) {
    const t = spedizioni.map((s) => [s.corriere, s.tracking].filter(Boolean).join(' ')).filter(Boolean).join(', ');
    await markShipped(o, { ddt: spedizioni[0].tracking || null, userId, actor: 'Amazon Business', label: `Spedito da Amazon Business${t ? ` (${t})` : ''}`, data: { spedizioni } });
  }
  return { ok: true, esito, spedizioni };
}

/** Job: invia gli ordini approvati in attesa (solo con l'invio automatico acceso) e rilegge quelli in arrivo. */
export async function lavoroAmazon() {
  const c = await getConnector('AMAZON'); const imp = impostazioniAmazon(c);
  if (mancanzeAmazon(imp).length) return { skipped: 'non configurato' };
  const out = { inviati: 0, letti: 0, errori: 0 };
  if (imp.push && !imp.trial) for (const r of await many(`SELECT id FROM orders WHERE channel='AMAZON' AND status='APPROVATO' AND amazon_sent_at IS NULL AND amazon_send_attempts < 5 ORDER BY approved_at LIMIT 10`)) {
    const x = await inviaOrdineAmazon(r.id, { actor: 'invio automatico' }).catch((e) => ({ ok: false, error: e.message }));
    if (x.ok) out.inviati++; else if (x.error) out.errori++;
  }
  for (const r of await many(`SELECT id FROM orders WHERE channel='AMAZON' AND status IN ('PRESO_IN_CARICO','SPEDITO') AND amazon_external_id IS NOT NULL AND (amazon_checked_at IS NULL OR amazon_checked_at < now() - interval '2 hours') ORDER BY amazon_checked_at NULLS FIRST LIMIT 20`)) {
    await sincronizzaOrdineAmazon(r.id).then(() => { out.letti++; }).catch(() => { out.errori++; });
  }
  return out;
}

/**
 * Arrivo della merce: la sede conferma le confezioni arrivate per riga e la giacenza si carica subito (le confezioni nascono
 * RICEVUTE). righe: [{ line_id, confezioni }]; senza righe vale tutto l'approvato. Arrivo parziale: l'ordine resta SPEDITO con il
 * residuo da ricevere; a zero residuo l'ordine si chiude.
 */
export async function registraArrivoAmazon(orderId, { righe = null, userId = null, nota = null } = {}) {
  const o = await ordineCompleto(orderId); if (!o) throw notFound();
  if (o.channel !== 'AMAZON') throw bad('Non è un ordine Amazon Business');
  if (!['PRESO_IN_CARICO', 'SPEDITO'].includes(o.status)) throw bad(o.status === 'APPROVATO' ? 'L\'ordine non è ancora stato trasmesso ad Amazon Business' : `Arrivo non registrabile nello stato "${o.status}"`);
  const linee = await many(`SELECT l.id, l.article_id, coalesce(l.qty_approved, 0)::int AS approvate, coalesce(l.qty_received, 0)::int AS ricevute, a.name FROM order_lines l JOIN articles a ON a.id=l.article_id WHERE l.order_id=$1`, [orderId]);
  const chiesto = new Map((righe || []).map((r) => [Number(r.line_id), Math.max(0, Math.round(Number(r.confezioni) || 0))]));
  const arrivi = linee.map((l) => ({ ...l, n: righe ? (chiesto.get(l.id) || 0) : Math.max(0, l.approvate - l.ricevute) })).filter((l) => l.n > 0);
  if (!arrivi.length) throw bad('Indica almeno una confezione arrivata');
  for (const l of arrivi) if (l.ricevute + l.n > l.approvate) throw bad(`${l.name}: arrivate ${l.ricevute + l.n} confezioni su ${l.approvate} ordinate`);
  let residuo = 0;
  await tx(async (cx) => {
    for (const l of arrivi) {
      for (let i = 1; i <= l.n; i++) await cx.query(`INSERT INTO packages (struttura_id, article_id, order_id, line_id, seq, status, origin, delivery_site_id, received_at) VALUES ($1,$2,$3,$4,$5,'RICEVUTO','ORDINE',$6, now())`,
        [o.struttura_id, l.article_id, orderId, l.id, l.ricevute + i, o.delivery_site_id || null]);
      await cx.query('UPDATE order_lines SET qty_delivered = coalesce(qty_delivered,0) + $2, qty_received = coalesce(qty_received,0) + $2 WHERE id=$1', [l.id, l.n]);
    }
    residuo = Number((await cx.query('SELECT coalesce(sum(greatest(coalesce(qty_approved,0) - coalesce(qty_received,0), 0)),0)::int AS n FROM order_lines WHERE order_id=$1', [orderId])).rows[0].n);
    const tot = arrivi.reduce((s, l) => s + l.n, 0);
    if (residuo === 0) await cx.query(`UPDATE orders SET status='CHIUSO', delivered_at=coalesce(delivered_at, now()), shipped_at=coalesce(shipped_at, now()), received_by=$2, closed_at=now(), closed_by=$2, updated_at=now() WHERE id=$1`, [orderId, userId]);
    else await cx.query(`UPDATE orders SET status='SPEDITO', shipped_at=coalesce(shipped_at, now()), updated_at=now() WHERE id=$1`, [orderId]);
    await cx.query('INSERT INTO order_events (order_id, user_id, event, data) VALUES ($1,$2,$3,$4)', [orderId, userId, `Arrivo da Amazon Business: ${tot} ${tot === 1 ? 'confezione caricata' : 'confezioni caricate'} in giacenza${residuo ? ` · ${residuo} ancora da ricevere` : ' · ordine concluso'}${nota ? ` · ${nota}` : ''}`,
      JSON.stringify({ righe: arrivi.map((l) => ({ line_id: l.id, confezioni: l.n })) })]);
  });
  return { ok: true, caricate: arrivi.reduce((s, l) => s + l.n, 0), residuo, status: residuo === 0 ? 'CHIUSO' : 'SPEDITO' };
}
/**
 * Amazon Business senza API (v0.99.78): l'Area Operations ordina a mano sul sito e registra qui numero d'ordine e totale. Da quel
 * momento l'ordine segue lo stesso percorso (in preparazione, arrivo confermato dalla sede, carico in giacenza).
 */
export async function registraOrdineManualeAmazon(orderId, { numero, totale = null, consegna = null }, { userId = null, actor = 'Area Operations' } = {}) {
  const o = await ordineCompleto(orderId); if (!o) throw notFound();
  if (o.channel !== 'AMAZON') throw bad('Non è un ordine Amazon Business');
  if (o.status !== 'APPROVATO') throw bad(`Ordine ${o.status}: si registra solo un ordine approvato e non ancora ordinato`);
  const n = String(numero || '').trim(); if (!/^[0-9A-Za-z-]{6,40}$/.test(n)) throw bad('Numero d\'ordine Amazon non valido (es. 405-1234567-1234567)');
  const tot = totale === null || totale === '' ? null : Number(totale); if (tot !== null && !(tot >= 0)) throw bad('Totale non valido');
  await q(`UPDATE orders SET amazon_manual=TRUE, amazon_trial=FALSE, amazon_status='ACCETTATO', amazon_order_ids=$2, amazon_sent_at=now(), amazon_total=$3, amazon_last_error=NULL,
      amazon_result=$4, updated_at=now() WHERE id=$1`, [orderId, [n], tot, JSON.stringify({ manuale: true, righe: consegna ? [{ consegna_a: consegna }] : [], spedizioni: [] })]);
  await markPicked(o, { reference: n, userId, actor, label: `Ordinato a mano su Amazon Business (n. ${n}${tot !== null ? `, totale ${tot.toFixed(2)}` : ''})` });
  return { ok: true, numero: n };
}
/** Righe dell'ordine con ASIN e collegamento al prodotto, per ordinare a mano sul sito. */
export const righeDaOrdinareAmazon = async (orderId) => (await righeAmazon(orderId)).filter((r) => r.qty > 0).map((r) => ({ ...r, prezzo: r.prezzo != null ? Number(r.prezzo) : null, url: r.asin ? `https://www.amazon.it/dp/${String(r.asin).toUpperCase()}` : null }));

/**
 * Prezzo e offerte di un articolo su Amazon Business (Product Search API, GET /products/2020-08-26/products/{asin}). Richiede le API
 * abilitate. La struttura della risposta è letta in modo tollerante: prezzo dell'offerta in evidenza, prezzo di listino, sconti a quantità.
 */
export function leggiOffertaAmazon(res, prezzoAtteso = null) {
  const offerte = res?.includedDataTypes?.OFFERS || res?.includedDataTypes?.offers || [];
  const o = offerte[0] || null; if (!o) return null;
  const num = (x) => (x == null ? null : Number(x?.value?.amount ?? x?.amount ?? x));
  const price = num(o.price); const list = num(o.listPrice);
  const scaglioni = (o.quantityPrice?.quantityPriceTiers || []).map((t) => ({ da: Number(t.quantityDisplay ?? t.quantity ?? 0), prezzo: num(t.price) })).filter((t) => t.prezzo != null);
  if (price == null) return null;
  const riferimento = prezzoAtteso != null && Number(prezzoAtteso) > 0 ? Number(prezzoAtteso) : list;
  const risparmio = riferimento && price < riferimento ? Math.round((1 - price / riferimento) * 1000) / 10 : 0;
  return { price, list_price: list, scaglioni, disponibile: !/OUT_OF_STOCK/i.test(String(o.availability || '')), venditore: o.merchant?.name || null,
    in_offerta: risparmio >= 5 || (list != null && price < list * 0.95), risparmio_pct: risparmio, titolo: res?.title || null, url: res?.url || null };
}
export async function offertaAmazon(asin, prezzoAtteso = null) {
  const c = await getConnector('AMAZON'); const imp = impostazioniAmazon(c);
  const manca = mancanzeAmazon(imp).filter((m) => !/gruppo/.test(m)); if (manca.length) return { disponibile: false, motivo: manca.join('; ') };
  const res = await chiamaAmazon(c, imp, 'GET', `/products/2020-08-26/products/${encodeURIComponent(String(asin).toUpperCase())}?productRegion=${imp.region}&locale=it_IT&facets=OFFERS`);
  return { disponibile: true, offerta: leggiOffertaAmazon(res, prezzoAtteso) };
}
/** Ricerca di prodotti su Amazon Business per parole (indagini di mercato). */
export async function cercaAmazon(parole, { righe = 5 } = {}) {
  const c = await getConnector('AMAZON'); const imp = impostazioniAmazon(c);
  const manca = mancanzeAmazon(imp).filter((m) => !/gruppo/.test(m)); if (manca.length) return { disponibile: false, motivo: manca.join('; '), prodotti: [] };
  const res = await chiamaAmazon(c, imp, 'GET', `/products/2020-08-26/products?keywords=${encodeURIComponent(parole)}&productRegion=${imp.region}&locale=it_IT&facets=OFFERS&pageSize=${righe}`);
  return { disponibile: true, prodotti: (res?.products || []).slice(0, righe).map((p) => ({ asin: p.asin, titolo: p.title, url: p.url || (p.asin ? `https://www.amazon.it/dp/${p.asin}` : null), ...(leggiOffertaAmazon(p) || {}) })) };
}
/** Job: rilegge il prezzo degli articoli Amazon e segna quelli in offerta (solo con le API abilitate). */
export async function aggiornaOfferteAmazon({ max = 40 } = {}) {
  const c = await getConnector('AMAZON'); const imp = impostazioniAmazon(c);
  if (mancanzeAmazon(imp).filter((m) => !/gruppo/.test(m)).length) return { skipped: 'API non configurate' };
  const out = { letti: 0, in_offerta: 0, errori: 0 };
  for (const a of await many(`SELECT id, asin, amazon_price FROM articles WHERE source='AMAZON' AND active AND asin IS NOT NULL ORDER BY (amazon_offer->>'at') NULLS FIRST LIMIT $1`, [max])) {
    try { const r = await offertaAmazon(a.asin, a.amazon_price); const o = r.offerta ? { ...r.offerta, at: new Date().toISOString() } : { at: new Date().toISOString(), non_trovato: true };
      await q('UPDATE articles SET amazon_offer=$2 WHERE id=$1', [a.id, JSON.stringify(o)]); out.letti++; if (o.in_offerta) out.in_offerta++; } catch { out.errori++; }
    await new Promise((ok) => setTimeout(ok, 2100));   // limite dichiarato da Amazon: mezza richiesta al secondo
  }
  return out;
}
export { markDelivered };   // riesportato per chi vuole il percorso in due tempi (consegna, poi carico)

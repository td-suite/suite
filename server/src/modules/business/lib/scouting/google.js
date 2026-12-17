// Ricerca prospect · GOOGLE PLACES, ricerca "dal vivo". Regola di Google (Places API Policies, verificata il 16/11/2026): dei contenuti
// dell'API si può conservare SOLO l'identificativo del luogo (place ID). Perciò i risultati si mostrano a chi cerca e NON si salvano;
// quando una struttura viene scelta la Suite conserva il place ID e legge il sito della struttura: nome, partita IVA, recapiti e
// persone arrivano da lì, cioè dal sito dell'azienda, non da Google. È un servizio a pagamento a consumo sul conto Google di TD.
// Chiave: connettore GOOGLE (Amministrazione > Connettori) oppure la chiave server di Google Maps già usata dalla Suite.
import { getConnector, logConnector } from '../../../../lib/connectors.js';
import { PROVINCE } from './scoperta.js';

const CAMPI = 'places.id,places.displayName,places.formattedAddress,places.websiteUri,places.nationalPhoneNumber,places.primaryTypeDisplayName,places.businessStatus,nextPageToken';
/** Ricerca testuale: { luoghi: [{ id, nome, indirizzo, sito, telefono, tipo }], altre } — solo per la visualizzazione immediata */
export async function cercaGoogle(testo, { provincia = null, pagine = 2, fetchFn = fetch } = {}) {
  const c = await getConnector('GOOGLE');
  const chiave = c.credentials.api_key;
  if (!chiave) throw Object.assign(new Error('Chiave Google non impostata: inseriscila in Amministrazione > Connettori > Google Places (deve avere "Places API (New)" abilitata)'), { status: 400 });
  const base = String(c.base_url || 'https://places.googleapis.com').replace(/\/+$/, '');
  const query = `${String(testo).trim()}${provincia && PROVINCE[provincia] ? ` provincia di ${PROVINCE[provincia]}` : ''}`;
  const luoghi = []; let token = null; let altre = false;
  for (let i = 0; i < Math.max(1, Math.min(3, pagine)); i += 1) {
    const t0 = Date.now(); let r; let j = null;
    try {
      r = await fetchFn(`${base}/v1/places:searchText`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': chiave, 'X-Goog-FieldMask': CAMPI },
        body: JSON.stringify({ textQuery: query, languageCode: 'it', regionCode: 'IT', pageSize: 20, ...(token ? { pageToken: token } : {}) }), signal: AbortSignal.timeout(20_000) });
      j = await r.json().catch(() => null);
    } catch (e) { await logConnector({ kind: 'GOOGLE', direction: 'OUT', module: 'business', endpoint: 'POST places:searchText', status: 'ERRORE', ms: Date.now() - t0, message: e.message }); throw new Error(`Google non raggiungibile (${e.name === 'TimeoutError' ? 'nessuna risposta in tempo' : e.cause?.code || e.message})`); }
    await logConnector({ kind: 'GOOGLE', direction: 'OUT', module: 'business', endpoint: 'POST places:searchText', status: r.ok ? 'OK' : 'ERRORE', ms: Date.now() - t0, message: r.ok ? null : String(j?.error?.message || r.status).slice(0, 200) });
    if (!r.ok) {
      const m = String(j?.error?.message || `risposta ${r.status}`);
      throw Object.assign(new Error(`Google: ${/has not been used|is disabled|not enabled|SERVICE_DISABLED/i.test(m) ? 'sulla chiave non è abilitata "Places API (New)": abilitala nella console Google Cloud del progetto' : /API key not valid|API_KEY_INVALID/i.test(m) ? 'chiave non valida' : /billing/i.test(m) ? 'fatturazione non attiva sul progetto Google Cloud' : m.slice(0, 200)}`), { status: 400 });
    }
    for (const p of j?.places || []) {
      if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') continue;
      luoghi.push({ id: p.id, nome: p.displayName?.text || '', indirizzo: p.formattedAddress || '', sito: p.websiteUri || null, telefono: p.nationalPhoneNumber || null, tipo: p.primaryTypeDisplayName?.text || null });
    }
    token = j?.nextPageToken || null; altre = Boolean(token);
    if (!token) break;
  }
  return { luoghi, altre, query };
}

// v0.99.85 · Lead intorno a un punto (una sede TD o un indirizzo): stessa ricerca dal vivo, ordinata per distanza, entro un raggio.
// Come sopra: i risultati si mostrano e NON si salvano; di un luogo scelto resta solo l'identificativo.
const distM = (a, b) => { const R = 6_371_000; const rad = (x) => (Number(x) * Math.PI) / 180; const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2; return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h)))); };
const CAMPI_INTORNO = `${CAMPI.replace(',nextPageToken', '')},places.location,places.rating,places.userRatingCount,places.googleMapsUri,nextPageToken`;
/** { luoghi: [{ id, nome, indirizzo, sito, telefono, tipo, distanza_m, rating, recensioni, mappa, lat, lng }], altre, query, centro, raggio_m } */
export async function cercaGoogleIntorno(testo, { lat, lng, raggio = 3000, pagine = 3, fetchFn = fetch } = {}) {
  const c = await getConnector('GOOGLE');
  const chiave = c.credentials.api_key;
  if (!chiave) throw Object.assign(new Error('Chiave Google non impostata: inseriscila in Amministrazione > Connettori > Google Places (deve avere "Places API (New)" abilitata)'), { status: 400 });
  const base = String(c.base_url || 'https://places.googleapis.com').replace(/\/+$/, '');
  const centro = { lat: Number(lat), lng: Number(lng) }; const r = Math.min(50_000, Math.max(200, Number(raggio) || 3000));
  const luoghi = []; const visti = new Set(); let token = null; let altre = false;
  for (let i = 0; i < Math.max(1, Math.min(3, pagine)); i += 1) {
    const t0 = Date.now(); let res; let j = null;
    try {
      res = await fetchFn(`${base}/v1/places:searchText`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': chiave, 'X-Goog-FieldMask': CAMPI_INTORNO },
        body: JSON.stringify({ textQuery: String(testo).trim(), languageCode: 'it', regionCode: 'IT', pageSize: 20, rankPreference: 'DISTANCE',
          locationBias: { circle: { center: { latitude: centro.lat, longitude: centro.lng }, radius: r } }, ...(token ? { pageToken: token } : {}) }), signal: AbortSignal.timeout(20_000) });
      j = await res.json().catch(() => null);
    } catch (e) { await logConnector({ kind: 'GOOGLE', direction: 'OUT', module: 'business', endpoint: 'POST places:searchText (intorno)', status: 'ERRORE', ms: Date.now() - t0, message: e.message }); throw new Error(`Google non raggiungibile (${e.name === 'TimeoutError' ? 'nessuna risposta in 20 secondi' : e.message})`); }
    await logConnector({ kind: 'GOOGLE', direction: 'OUT', module: 'business', endpoint: 'POST places:searchText (intorno)', status: res.ok ? 'OK' : 'ERRORE', ms: Date.now() - t0, message: res.ok ? null : String(j?.error?.message || res.status).slice(0, 200) });
    if (!res.ok) throw Object.assign(new Error(`Google: ${String(j?.error?.message || `risposta ${res.status}`).slice(0, 200)}`), { status: 502 });
    let fuori = 0;
    for (const p of j?.places || []) {
      if (!p.id || visti.has(p.id) || (p.businessStatus && p.businessStatus !== 'OPERATIONAL')) continue;
      visti.add(p.id);
      const pos = p.location ? { lat: p.location.latitude, lng: p.location.longitude } : null;
      const d = pos ? distM(centro, pos) : null;
      if (d != null && d > r) { fuori += 1; continue; }
      luoghi.push({ id: p.id, nome: p.displayName?.text || '', indirizzo: p.formattedAddress || '', sito: p.websiteUri || null, telefono: p.nationalPhoneNumber || null, tipo: p.primaryTypeDisplayName?.text || null,
        distanza_m: d, rating: p.rating ?? null, recensioni: p.userRatingCount ?? null, mappa: p.googleMapsUri || null, lat: pos?.lat ?? null, lng: pos?.lng ?? null });
    }
    token = j?.nextPageToken || null; altre = Boolean(token);
    // la ricerca è ordinata per distanza: quando una pagina esce dal raggio le successive sono più lontane ancora
    if (!token || fuori > 0) { altre = altre && fuori === 0; break; }
  }
  luoghi.sort((a, b) => (a.distanza_m ?? 1e9) - (b.distanza_m ?? 1e9));
  return { luoghi, altre, query: String(testo).trim(), centro, raggio_m: r };
}

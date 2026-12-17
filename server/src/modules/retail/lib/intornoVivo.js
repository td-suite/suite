// Retail v0.99.87 · Dettagli di Google "dal vivo". I dettagli di un luogo (nome, indirizzo, voto, recensioni, orari, sito, telefono, stato)
// non stanno nel database: restano in memoria del server per poco (30 minuti) dopo una lettura da Google, il tempo di consultare la pagina,
// e spariscono al riavvio. Il database tiene solo l'identificativo del luogo e le nostre misure (migrazione 019).
export const TTL_MS = 30 * 60 * 1000;
export const CAMPI_VIVI = ['nome', 'indirizzo', 'lat', 'lng', 'tipi', 'tipo_principale', 'rating', 'n_recensioni', 'orari', 'sito', 'telefono', 'stato_attivita'];
/** Campi di Google che non si scrivono mai nel database (le coordinate sì, per 30 giorni al massimo) */
export const CAMPI_NON_CONSERVATI = ['nome', 'indirizzo', 'tipi', 'tipo_principale', 'rating', 'n_recensioni', 'orari', 'sito', 'telefono', 'stato_attivita', 'cambiamenti'];
const memoria = new Map();   // place_id -> { dati, scade }

export function ricorda(luoghi, ora = Date.now()) {
  for (const l of luoghi || []) { if (!l?.place_id || !l.nome) continue; memoria.set(l.place_id, { dati: Object.fromEntries(CAMPI_VIVI.map((k) => [k, l[k] ?? null])), scade: ora + TTL_MS }); }
  if (memoria.size > 20000) for (const [k, v] of memoria) if (v.scade < ora) memoria.delete(k);
}
export function dimentica() { memoria.clear(); }
/** Riga del database + dettagli in memoria (se ci sono ancora). dal_vivo dice se la riga ha i dettagli. Pura rispetto al database. */
export function idrata(righe, ora = Date.now()) {
  return (righe || []).map((r) => {
    const m = memoria.get(r.place_id);
    if (!m || m.scade < ora) return { ...r, dal_vivo: false };
    const d = m.dati;
    return { ...r, ...Object.fromEntries(CAMPI_VIVI.filter((k) => !['lat', 'lng'].includes(k)).map((k) => [k, d[k]])), lat: r.lat ?? d.lat, lng: r.lng ?? d.lng, dal_vivo: true };
  });
}
export const copertura = (righe) => { const p = (righe || []).filter((r) => r.presente !== false); return { luoghi: p.length, con_dettagli: p.filter((r) => r.dal_vivo).length, completa: p.length > 0 && p.every((r) => r.dal_vivo) }; };
/** Riga da scrivere nel database: senza i campi di Google */
export const spoglia = (l) => ({ ...l, ...Object.fromEntries(CAMPI_NON_CONSERVATI.map((k) => [k, k === 'tipi' ? [] : null])) });

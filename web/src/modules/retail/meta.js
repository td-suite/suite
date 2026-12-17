// Retail Assistant dentro la Suite: voci di menu disegnate dalla Suite (nessuna sidebar propria).
// Riordino del 09/11/2026 (decisione del CEO): un cruscotto complessivo e due sezioni separate, B2C (TuoTempo + GIPO) e B2B (tutto da
// StudioLab), più i dati e l'amministrazione. Mappa del modulo: docs/RETAIL.md.
// Profili: ADMIN (tutto), RETAIL (tutto tranne connettori, impostazioni e registro), SEDE (lettura e book della propria sede), VIEWER (sola lettura).
// 17/12/2026 (CEO: "Rivedere interamente e profondamente il widget Retail … deve servire a due cose"): il menu passa da 29 a 11 voci in
// due aree, Sviluppo (pianificare e progettare nuove opportunità B2C e B2B) e Gestione (posizionamento, campagne, andamenti, sedi e
// vetrine, produzione e margine). Le pagine di uno stesso compito sono schede in testa alla pagina (lib/gruppi.js). Anagrafica,
// contratti e listini dei clienti B2B stanno nel Business Hub e non sono più replicati qui. I percorsi delle pagine non cambiano.
const WRITERS = ['ADMIN', 'RETAIL'];
export default {
  key: 'retail',
  title: 'Retail Assistant',
  kicker: 'Retail and Flow',
  area: 'RETAIL_FLOW',
  nav: [
    { to: '', icon: 'home', label: 'Andamento', end: true, match: ['b2c', 'b2b', 'b2c/incassi', 'b2c/budget', 'b2b/budget'], exact: true },
    { group: 'Sviluppo · pianificare e progettare' },
    { to: 'rete/mercato', icon: 'pin', label: 'Mercato e nuove aperture', match: ['rete/lead', 'rete/valuta', 'rete/dove-aprire', 'intorno'] },
    { group: 'Gestione · analizzare e governare' },
    { to: 'rete/posizionamento', icon: 'stats', label: 'Posizionamento' },
    { to: 'b2c/campagne', icon: 'megaphone', label: 'Campagne e promozioni', badge: 'campagne_attive', match: ['b2c/promozioni'] },
    { to: 'b2c/sedi', icon: 'building', label: 'Sedi e vetrine', match: ['b2c/esposizione'] },
    { to: 'b2c/prodotti', icon: 'list', label: 'Produzione e margine', match: ['b2c/costi', 'b2c/vendite', 'b2c/listino-online', 'b2c/prenotazioni', 'b2c/laboratorio', 'b2b/produzione', 'b2b/fatturato'] },
    { to: 'b2c/clienti', icon: 'users', label: 'Clienti', badge: 'richiami_scaduti', match: ['b2c/richiami', 'b2b/clienti', 'b2b/profilo-pazienti', 'b2b/codici'] },
    { group: 'Dati e amministrazione' },
    { to: 'import', icon: 'upload', label: 'Import dai gestionali', profiles: WRITERS },
    { to: 'connettori', icon: 'cloud', label: 'Connettori', profiles: ['ADMIN'] },
    { to: 'impostazioni', icon: 'gear', label: 'Impostazioni', profiles: ['ADMIN'] },
    { to: 'audit', icon: 'shield', label: 'Registro attività', profiles: ['ADMIN'] },
  ],
};

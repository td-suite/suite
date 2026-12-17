// Retail v0.99.86 (CEO, 17/12/2026: "Rivedere interamente e profondamente il widget Retail"): il menu ha poche voci, una per compito;
// le pagine dello stesso compito sono schede in testa alla pagina. Due aree: Sviluppo (pianificare e progettare nuove opportunità) e
// Gestione (analizzare posizionamento, campagne, andamenti, sedi e vetrine, produzione e margine). I percorsi delle pagine non cambiano.
// [percorso, etichetta, flag facoltativo di /badges]
export const GRUPPI = {
  andamento: { titolo: 'Andamento', schede: [['', 'Complessivo'], ['b2c/incassi', 'Incassi B2C'], ['b2c', 'B2C'], ['b2b', 'B2B'], ['b2c/budget', 'Budget B2C'], ['b2b/budget', 'Budget B2B']] },
  sviluppo: { titolo: 'Mercato e nuove aperture', schede: [['rete/mercato', 'Mercato intorno alle sedi'], ['rete/lead', 'Lead intorno a me'], ['rete/valuta', 'Valuta un indirizzo'], ['rete/dove-aprire', 'Dove aprire']] },
  campagne: { titolo: 'Campagne e promozioni', schede: [['b2c/campagne', 'Campagne'], ['b2c/promozioni', 'Calendario promozionale']] },
  sedi: { titolo: 'Sedi e vetrine', schede: [['b2c/sedi', 'Sedi del network'], ['b2c/esposizione', 'Vetrine e allestimento']] },
  produzione: { titolo: 'Produzione e margine', schede: [['b2c/prodotti', 'Prestazioni e margine'], ['b2c/costi', 'Costo per test'], ['b2c/vendite', 'Vendite'], ['b2c/listino-online', 'Listino online'], ['b2c/prenotazioni', 'Prenotazioni'],
    ['b2c/laboratorio', 'Laboratorio in sede', 'laboratorio_in_sede'], ['b2b/produzione', 'Produzione B2B'], ['b2b/fatturato', 'Documenti B2B']] },
  clienti: { titolo: 'Clienti', schede: [['b2c/clienti', 'Clienti B2C'], ['b2c/richiami', 'Richiami'], ['b2b/clienti', 'Clienti B2B'], ['b2b/profilo-pazienti', 'Profilo dei pazienti']] },
};
export const percorsi = (g) => GRUPPI[g].schede.map(([p]) => p).filter(Boolean);

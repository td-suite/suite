// v0.99.76 · Riorganizzazione sul modello SAP (CEO, 14/12/2026): il menu dell'Area Operations ha una voce per gruppo; le pagine del
// gruppo sono schede in testa alla pagina. I percorsi delle pagine non cambiano: ogni collegamento esistente continua a funzionare.
// [percorso, etichetta, contatore del menu (facoltativo), solo super amministratore]
export const GRUPPI = {
  ordini: { titolo: 'Fabbisogni e ordini', schede: [['fabbisogni', 'Proposte di riordino'], ['verifica', 'Da approvare', 'verifica'], ['fornitore', 'Da evadere', 'trasmissione'], ['acquisti', 'Ordini d\'acquisto', 'acquisti'], ['indagini', 'Indagini di mercato', 'indagini'], ['amazon-business', 'Amazon Business', 'amazon'], ['ordine-laboratorio', 'Ordine del laboratorio', 'ordine_lab'], ['dotazione', 'Dotazione di avvio'], ['ordini', 'Tutti gli ordini'], ['catalogo', 'Nuovo ordine']] },
  entrate: { titolo: 'Entrate merci', schede: [['consegne', 'In consegna', 'consegne'], ['bolle', 'Bolle di consegna', 'bolle'], ['fatture', 'Fatture dei fornitori', 'fatture'], ['carico', 'Carico in sede'], ['difformita', 'Difformità', 'difformita']] },
  giacenze: { titolo: 'Giacenze', schede: [['giacenze-uniche', 'Tutte le giacenze'], ['movimenti', 'Registro dei movimenti'], ['magazzino', 'Magazzino Esterno'], ['magazzino-td', 'Magazzino TD', 'magazzino_td'], ['magazzino-laboratorio', 'Magazzino Laboratorio'], ['giacenza', 'Confezioni per sede'], ['scarico', 'Scarico']] },
  inventari: { titolo: 'Inventari', schede: [['giacenze', 'Giacenze mensili'], ['valore-magazzino', 'Valore e chiusure']] },
  analisi: { titolo: 'Analisi', schede: [['consumi', 'Consumi'], ['cruscotto', 'Andamento'], ['rete', 'Scorte della rete'], ['produzione', 'Produzione StudioLab']] },
  anagrafiche: { titolo: 'Anagrafiche e registri', schede: [['fornitori', 'Fornitori e listini'], ['budget', 'Budget spese minute'], ['strutture', 'Strutture'], ['correlazioni', 'Correlazione esami e materiali'], ['invii', 'Registro invii'], ['audit', 'Registro attività'], ['impostazioni', 'Impostazioni', null, true]] },
};
export const percorsi = (g) => GRUPPI[g].schede.map(([p]) => p);

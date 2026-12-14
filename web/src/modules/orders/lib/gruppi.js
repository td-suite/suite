// v0.99.76 · Riorganizzazione sul modello SAP (CEO, 14/12/2026): il menu dell'Area Operations ha una voce per gruppo; le pagine del
// gruppo sono schede in testa alla pagina. I percorsi delle pagine non cambiano: ogni collegamento esistente continua a funzionare.
// [percorso, etichetta, contatore del menu (facoltativo), solo super amministratore]
export const GRUPPI = {
  ordini: { titolo: 'Fabbisogni e ordini', schede: [['fabbisogni', 'Riordino'], ['verifica', 'Da approvare', 'verifica'], ['fornitore', 'Da evadere', 'trasmissione'], ['acquisti', 'Acquisti', 'acquisti'], ['indagini', 'Indagini', 'indagini'], ['amazon-business', 'Amazon', 'amazon'], ['ordine-laboratorio', 'Laboratorio', 'ordine_lab'], ['dotazione', 'Dotazione'], ['ordini', 'Tutti gli ordini'], ['catalogo', 'Nuovo ordine']] },
  entrate: { titolo: 'Entrate merci', schede: [['consegne', 'In consegna', 'consegne'], ['bolle', 'Bolle di consegna', 'bolle'], ['fatture', 'Fatture dei fornitori', 'fatture'], ['carico', 'Carico in sede'], ['difformita', 'Difformità', 'difformita']] },
  giacenze: { titolo: 'Giacenze', schede: [['giacenze-uniche', 'Tutte le giacenze'], ['movimenti', 'Movimenti'], ['magazzino', 'Esterno'], ['magazzino-td', 'TD', 'magazzino_td'], ['magazzino-laboratorio', 'Laboratorio'], ['giacenza', 'Sedi'], ['scarico', 'Scarico']] },
  inventari: { titolo: 'Inventari', schede: [['giacenze', 'Giacenze mensili'], ['valore-magazzino', 'Valore e chiusure']] },
  analisi: { titolo: 'Analisi', schede: [['consumi', 'Consumi'], ['cruscotto', 'Andamento'], ['rete', 'Scorte della rete'], ['produzione', 'Produzione StudioLab']] },
  anagrafiche: { titolo: 'Anagrafiche e registri', schede: [['fornitori', 'Fornitori'], ['budget', 'Budget'], ['strutture', 'Strutture'], ['correlazioni', 'Correlazioni'], ['invii', 'Invii'], ['audit', 'Attività'], ['impostazioni', 'Impostazioni', null, true]] },
};
export const percorsi = (g) => GRUPPI[g].schede.map(([p]) => p);

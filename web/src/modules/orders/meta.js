import { percorsi } from './lib/gruppi.js';
// Voci di menu del modulo Orders nella sidebar della Suite (percorsi relativi a /orders), al posto della sidebar dell'app.
// Profili: SUPERADMIN e PROCUREMENT (Area Operations) gestiscono la filiera; CLIENTE ordina dal catalogo e segue i propri ordini;
// SEDE e LAB (strutture TD) caricano, scaricano e dichiarano la giacenza mensile. Le voci di struttura sono nascoste a OWNER/ADMIN
// (onlyProfiles) perché per loro il modulo si comporta da super amministratore.
const OPS = ['SUPERADMIN', 'PROCUREMENT'];
const TD = ['SEDE', 'LAB'];
export default {
  key: 'orders',
  title: 'Ordini e Magazzino',
  kicker: 'Operations',
  area: 'OPERATIONS',
  nav: [
    // v0.99.76 · Riorganizzazione sul modello SAP (CEO, 14/12/2026): per l'Area Operations una voce per gruppo, nell'ordine del processo.
    // Le pagine del gruppo sono schede in testa alla pagina (lib/gruppi.js); "match" tiene accesa la voce su tutte le pagine del gruppo.
    { to: '', icon: 'home', label: 'Da fare', end: true, profiles: OPS },
    { to: 'verifica', icon: 'orders', label: 'Fabbisogni e ordini', badge: 'g_ordini', profiles: OPS, match: percorsi('ordini').concat(['dotazione']) },
    { to: 'consegne', icon: 'import', label: 'Entrate merci', badge: 'g_entrate', profiles: OPS, match: percorsi('entrate') },
    { to: 'giacenze-uniche', icon: 'folder', label: 'Giacenze', badge: 'g_giacenze', profiles: OPS, match: percorsi('giacenze') },
    { to: 'giacenze', icon: 'calendar', label: 'Inventari', profiles: OPS, match: percorsi('inventari') },
    { to: 'consumi', icon: 'stats', label: 'Analisi', profiles: OPS, match: percorsi('analisi') },
    { to: 'fornitori', icon: 'gear', label: 'Anagrafiche e registri', profiles: OPS, match: percorsi('anagrafiche') },

    { to: '', icon: 'home', label: 'Cruscotto', end: true, profiles: ['CLIENTE', ...TD], onlyProfiles: true },
    { group: 'Ordini', profiles: ['CLIENTE'], onlyProfiles: true },
    { to: 'catalogo', icon: 'plus', label: '1 · Nuovo ordine', profiles: ['CLIENTE'], onlyProfiles: true },
    { to: 'ordini', icon: 'list', label: 'I miei ordini', profiles: ['CLIENTE'], onlyProfiles: true },
    { to: 'giacenza', icon: 'orders', label: 'Materiale ricevuto', profiles: ['CLIENTE'], onlyProfiles: true },
    { to: 'difformita', icon: 'alert', label: 'Difformità', profiles: ['CLIENTE'], onlyProfiles: true },

    // v0.99.77: per una sede il lavoro è in tre gesti (è arrivato, ho usato, inventario) più ciò che serve per controllare
    { group: 'Ogni giorno', profiles: TD, onlyProfiles: true },
    { to: 'carico', icon: 'import', label: 'È arrivato · carico', profiles: TD, onlyProfiles: true },
    { to: 'scarico', icon: 'send', label: 'Ho usato · scarico', profiles: TD, onlyProfiles: true },
    { to: 'difformita', icon: 'alert', label: 'Segnala una difformità', profiles: TD, onlyProfiles: true },
    { group: 'Ogni mese', profiles: TD, onlyProfiles: true },
    { to: 'giacenze', icon: 'calendar', label: 'Inventario del mese', profiles: TD, onlyProfiles: true },
    { group: 'Controllo', profiles: TD, onlyProfiles: true },
    { to: 'giacenze-uniche', icon: 'folder', label: 'La mia giacenza', profiles: TD, onlyProfiles: true, match: ['giacenza'] },
    { to: 'movimenti', icon: 'list', label: 'I miei movimenti', profiles: TD, onlyProfiles: true },
    { to: 'ordini', icon: 'orders', label: 'Ordini in arrivo', profiles: TD, onlyProfiles: true },
    { to: 'consumi', icon: 'stats', label: 'Consumi', profiles: TD, onlyProfiles: true },
    { to: 'produzione', icon: 'stats', label: 'Produzione', profiles: TD, onlyProfiles: true },
  ],
};

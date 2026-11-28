// Comunicazione dentro la Suite (area Direzione, v0.99.15): liste di distribuzione uniche e campagne email, SMS e WhatsApp.
// Profili: ADMIN (approva, impostazioni), EDITOR (contatti, liste, modelli, campagne), VIEWER (sola lettura).
const REDAZIONE = ['ADMIN', 'EDITOR'];
export default {
  key: 'comms',
  title: 'Comunicazione',
  kicker: 'Direzione',
  area: 'DIREZIONE',
  nav: [
    { to: '', icon: 'home', label: 'Cruscotto', end: true },
    { group: 'Campagne' },
    { to: 'campagne', icon: 'send', label: 'Campagne', badge: 'da_approvare' },
    { to: 'modelli', icon: 'doc', label: 'Modelli' },
    { to: 'statistiche', icon: 'stats', label: 'Statistiche' },
    { group: 'Destinatari' },
    { to: 'liste', icon: 'list', label: 'Liste di distribuzione' },
    { to: 'contatti', icon: 'users', label: 'Contatti e consensi' },
    { to: 'esclusioni', icon: 'shield', label: 'Esclusioni' },
    { group: 'Gestione', profiles: ['ADMIN'] },
    { to: 'impostazioni', icon: 'gear', label: 'Canali e controlli', profiles: ['ADMIN'] },
  ],
};
export { REDAZIONE };

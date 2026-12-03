// Organismo di Vigilanza dentro la Suite (area Direzione), v0.99.49. I flag (GET /api/odv/badges) nascondono le voci riservate:
// "membro" = componente dell'ODV, "verbali_visibili" = membri e titolare (che legge i soli verbali approvati).
export default {
  key: 'odv',
  title: 'Organismo di Vigilanza',
  kicker: 'Direzione',
  area: 'DIREZIONE',   // v0.99.56: aperto a tutto il personale in consultazione; flag 'gestione' = chi non è solo in consultazione
  nav: [
    { to: '', icon: 'shield', label: 'Cruscotto', end: true, badge: 'da_approvare' },
    { to: 'membri', icon: 'users', label: 'Membri' },
    { to: 'documenti', icon: 'folder', label: 'Modello 231 e documenti' },
    { group: 'Riunioni' },
    { to: 'calendario', icon: 'calendar', label: 'Calendario delle riunioni', badge: 'prossime' },
    { to: 'verbali', icon: 'doc', label: 'Verbali', badge: 'verbali', flag: 'verbali_visibili' },
    { group: 'Vigilanza' },
    { to: 'flussi', icon: 'send', label: 'Flussi informativi e report', flag: 'gestione' },
    { to: 'piano', icon: 'list', label: 'Piano di vigilanza', flag: 'membro' },
    { to: 'rilievi', icon: 'alert', label: 'Rilievi e azioni', badge: 'rilievi', flag: 'gestione' },
    { to: 'segnalazioni', icon: 'external', label: 'Segnalazioni' },
    { group: 'Controllo', flag: 'membro' },
    { to: 'registro', icon: 'clock', label: 'Registro attività', flag: 'membro' },
  ],
};

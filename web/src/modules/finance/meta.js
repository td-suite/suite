// Modulo Finance (Finance Management): voci di menu disegnate dalla Suite.
// v0.99.90 (CEO, 19/12/2026: "Rivedi interamente il widget Finance Management... organizzate, semplificate e rese utili"): sei voci,
// una per compito; le pagine dello stesso compito sono schede in testa alla pagina (components/Schede.jsx).
// profiles: profili del grant che vedono la voce (OWNER e ADMIN della Suite le vedono tutte).
export default {
  key: 'finance',
  title: 'Finance Management',
  kicker: 'Finance',
  area: 'FINANCE',
  nav: [
    { to: '', icon: 'home', label: 'Oggi', end: true },
    { to: 'istanze', icon: 'edit', label: 'Autorizzazioni di spesa', badge: 'autorizzazioni', match: ['da-firmare', 'in-firma', 'da-eseguire', 'archivio', 'andamento'] },
    { to: 'tesoreria', icon: 'building', label: 'Conti e tesoreria', profiles: ['CEO', 'CFO', 'SUPPORT'], match: ['banca', 'quadratura'] },
    { to: 'conto-economico', icon: 'stats', label: 'Conto economico di sede', match: ['margine-service'] },
    { to: 'impegni', icon: 'calendar', label: 'Scadenze e impegni', badge: 'scadenziario', match: ['scadenziario'] },
    { to: 'beneficiari', icon: 'users', label: 'Anagrafiche e amministrazione', match: ['impostazioni', 'audit'] },
  ],
};

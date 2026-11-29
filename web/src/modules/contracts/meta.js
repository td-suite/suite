// Modulo Contracts (Gestione del Personale, già Contratti del Personale): voci di navigazione disegnate dalla Suite (la sidebar dell'app non si porta).
// Le voci di inserimento sono riservate ai profili che scrivono (ADMIN, HR); Registro al solo ADMIN. Impostazioni: ADMIN tutto,
// HR solo la sezione Casella People. Profilo LP (solo liberi professionisti, sola lettura): vede soltanto Elenco LP e scadenze degli LP. Casella People (documenti da approvare): ADMIN e HR (il titolare della Suite entra come ADMIN).
// Profilo LP: restano solo "Elenco LP" e il calendario delle scadenze (degli LP); vale anche per un amministratore della Suite con quel profilo
const nonLp = (u) => u?.grants?.contracts?.profile !== 'LP';
const PER_LP = ['lp', 'lp/nuovo', 'scadenze'];
// Profilo MDL (scadenze di medicina del lavoro, sola lettura, per il responsabile HQS): vede soltanto la sua pagina
const soloMdl = (u) => u?.grants?.contracts?.profile === 'MDL';
const nonMdl = (u) => !soloMdl(u);
// Profilo CV (v0.99.19, responsabili di funzione): vede soltanto "Candidature da valutare". La stessa voce resta visibile a tutti gli
// altri profili, perché un responsabile di funzione può avere già un profilo diverso (es. LP); chi non è responsabile trova la pagina vuota.
const soloCv = (u) => u?.grants?.contracts?.profile === 'CV';
const nonCv = (u) => !soloCv(u);
// Profilo ANAG (v0.99.23): le voci del profilo LP più elenco persone, elenco dipendenti e nuovo dipendente (solo anagrafica)
const soloAnag = (u) => u?.grants?.contracts?.profile === 'ANAG';
const PER_ANAG = ['risorse', 'dipendenti', 'dipendenti/nuovo'];
const conLp = (nav) => [{ to: 'scadenze-mdl', icon: 'shield', label: 'Scadenze medicina del lavoro', badge: 'mdl_in_scadenza', when: soloMdl },
  ...nav.map((i) => (i.sempre ? i
    : (i.group ? i.group === 'Liberi professionisti' : PER_LP.includes(i.to)) ? { ...i, when: (u) => nonMdl(u) && nonCv(u) }
      : (i.group ? i.group === 'Dipendenti' : PER_ANAG.includes(i.to)) ? { ...i, when: (u) => nonLp(u) && nonMdl(u) && nonCv(u) }
        : { ...i, when: (u) => nonLp(u) && nonMdl(u) && nonCv(u) && !soloAnag(u) }))];

export default {
  key: 'contracts',
  title: 'Gestione del Personale',
  kicker: 'People',
  area: 'PEOPLE',
  nav: conLp([
    { to: '', icon: 'home', label: 'Cruscotto', end: true },
    { to: 'risorse/nuova', icon: 'plus', label: 'Nuova persona', profiles: ['ADMIN', 'HR'] },
    { to: 'risorse', icon: 'users', label: 'Elenco persone', end: true },
    { to: 'scadenze', icon: 'calendar', label: 'Calendario delle scadenze', badge: 'scadenze' },
    { to: 'casella-people', icon: 'mail', label: 'Casella People', badge: 'people_da_approvare', profiles: ['ADMIN', 'HR'] },
    { group: 'Scouting' },
    { to: 'scouting/cv', icon: 'import', label: 'CV Box', badge: 'cv_nuovi' },
    { to: 'scouting/valutazioni', icon: 'star', label: 'Candidature da valutare', badge: 'cv_da_valutare', sempre: true },
    { to: 'scouting/lettere/nuova', icon: 'mail', label: 'Lettere di impegno', profiles: ['ADMIN', 'HR'] },
    { to: 'scouting/lettere', icon: 'list', label: 'Elenco lettere di impegno', end: true, badge: 'lettere_aperte' },
    { group: 'Dipendenti' },
    { to: 'dipendenti/nuovo', icon: 'plus', label: 'Nuovo dipendente', profiles: ['ADMIN', 'HR', 'ANAG'] },
    { to: 'dipendenti', icon: 'doc', label: 'Elenco dipendenti', end: true },
    { to: 'ccnl', icon: 'file', label: 'CCNL di riferimento' },
    { to: 'busta-paga', icon: 'stats', label: 'Simulatore busta paga' },
    { group: 'Liberi professionisti' },
    { to: 'lp/nuovo', icon: 'plus', label: 'Nuovo professionista', profiles: ['ADMIN', 'HR', 'LP', 'ANAG'] },
    { to: 'lp', icon: 'user', label: 'Elenco LP', end: true },
    { group: 'Tirocinanti' },
    { to: 'tirocinanti/nuovo', icon: 'plus', label: 'Nuovo tirocinante', profiles: ['ADMIN', 'HR'] },
    { to: 'tirocinanti', icon: 'user', label: 'Elenco tirocinanti', end: true },
    { group: 'Formazione e tutela' },
    { to: 'formazione-ecm', icon: 'stats', label: 'Formazione ed ECM' },
    { to: 'medicina-lavoro', icon: 'shield', label: 'Medicina del lavoro', profiles: ['ADMIN', 'HR'], badge: 'mdl_in_scadenza' },
    { group: 'Amministrazione', profiles: ['ADMIN', 'HR'] },
    { to: 'impostazioni', icon: 'gear', label: 'Impostazioni e import', profiles: ['ADMIN', 'HR'] },
    { to: 'audit', icon: 'shield', label: 'Registro attività', profiles: ['ADMIN'] },
  ]),
};

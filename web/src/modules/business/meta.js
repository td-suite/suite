// Modulo Business Hub (ex "Contratti B2C/B2B", 06/11/2026): voci di navigazione disegnate dalla Suite (la sidebar dell'app non si porta).
// La chiave resta `business`: percorsi /business, API /api/business, grant e profili invariati.
// 06/11/2026, sera: "gli altri [le altre linee] non servono qui, semmai replicalo per ogni sezione": Cruscotto, Pipeline, Clienti e prospect,
// Email da assegnare e Clienti sono replicati in ogni sezione con la linea fissa nell'indirizzo (?linea=…); nessuna vista "tutte le linee".
// 07/11/2026: niente elenchi di contratti per linea ("una replica" di Tutti i contratti, CEO): i contratti si leggono nella scheda
// dell'account (Clienti e prospect), dove si apre il dettaglio senza uscire dall'account (/business/account/:id/contratti/:cid).
// 07/11/2026: 'DB Opportunità' tolto dal menu (il file è assorbito negli account): la stampa PDF/XLSX a 49 colonne sta in Pipeline e in
// Clienti e prospect (pulsanti Stampa PDF / XLSX / Tabella); la tabella completa resta raggiungibile da lì (/business/db-opportunita).
// Menu del CEO (06/11/2026): "Prima sezione: Management con Panoramica contratti e Tutti i contratti e Organizzazione e Sedi. Poi Service di
// Laboratorio con Cruscotto, Pipeline, Clienti e prospect, DB Opportunità, Email da assegnare, Clienti. Poi Punti Prelievo con Punti Prelievo
// e Sedi TD in locazione. Poi Medicina del Lavoro. Infine Amministrazione." Cruscotto e Pipeline della sezione Service sono filtrati sulla
// linea SRV (?linea=SRV, dalla pagina si vedono anche tutte le linee); i Fascicoli autorizzazione si aprono dalla pagina Punti Prelievo.
// 09/11/2026 (CEO: "Sedi TD in locazione non serve. I punti prelievo/centri medici li hai già: sono sedi"): via "Sedi TD in locazione" (la pagina
// /business/sedi resta raggiungibile da Amministrazione > Sedi, link "Locazioni") e "Punti e centri attivi" e "Punti Prelievo" diventano una
// pagina sola, "Punti Prelievo e Centri", che parte dalle sedi dell'anagrafica. Il contatore resta "fascicoli aperti".
// 15/11/2026: 'Ricerca prospect' in ogni sezione, prima della Pipeline (fase 1: scoperta, profilo dal sito, key people, coorti).
// Una voce con `to` che inizia per "?" resta sulla pagina principale del modulo con il filtro nell'indirizzo (components/Shell.jsx).
// 17/12/2026 (CEO: "Rivedere interamente Business Hub sul modello di Salesforce … le cose ci siano una volta sola e in un posto solo"):
// sette voci, una per oggetto. La linea di business non è più una sezione del menu ma un filtro in testa alla pagina
// (components/Hubbar.jsx): sostituisce le decisioni del 06/11/2026 sulle voci replicate per linea. I vecchi indirizzi restano validi
// (index.jsx li porta alla pagina nuova con gli stessi parametri).
export default {
  key: 'business',
  title: 'Business Hub',
  kicker: 'Business',
  area: 'RETAIL_FLOW',
  nav: [
    { to: '', icon: 'home', label: 'Oggi', end: true, badge: 'oggi' },
    { to: 'lead', icon: 'search', label: 'Lead' },
    { to: 'account', icon: 'users', label: 'Account', badge: 'da_confermare' },
    { to: 'pipeline', icon: 'stats', label: 'Opportunità' },
    { to: 'contratti', icon: 'list', label: 'Contratti', badge: 'contratti_in_scadenza' },
    { to: 'aperture', icon: 'pin', label: 'Aperture', badge: 'fascicoli_aperti' },
    { to: 'analisi', icon: 'grid', label: 'Analisi' },
    { group: 'Anagrafica e amministrazione' },
    { to: 'organizzazioni', icon: 'building', label: 'Organizzazioni e sedi' },
    { to: 'impostazioni', icon: 'gear', label: 'Impostazioni', profiles: ['ADMIN'] },
    { to: 'audit', icon: 'shield', label: 'Registro attività', profiles: ['ADMIN'] },
  ],
};

const numFmt = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' });
export const num = (n) => numFmt.format(Number(n || 0));
export const dec = (n, d = 1) => (n == null ? '–' : Number(n).toLocaleString('it-IT', { maximumFractionDigits: d, minimumFractionDigits: 0 }));
export const pct = (n) => (n == null ? '–' : `${Number(n) > 0 ? '+' : ''}${Number(n).toLocaleString('it-IT', { maximumFractionDigits: 0 })}%`);
export const itDate = (iso) => { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
export const itDateTime = (d) => (d ? new Date(d).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
export const currentMonth = () => today().slice(0, 7);
export const monthLabel = (m) => { if (!m) return ''; const [y, mm] = String(m).slice(0, 7).split('-'); return new Date(Number(y), Number(mm) - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }); };

// v0.99.77 · cinque fasi (richiesto, approvato, ordinato, ricevuto, chiuso): gli stati interni restano nove, l'etichetta dice la fase
export const STATUS = {
  BOZZA: { label: 'Bozza', tone: 'grey', fase: 'RICHIESTO' },
  INVIATO: { label: 'Richiesto · da approvare', tone: 'blue', fase: 'RICHIESTO' },
  APPROVATO: { label: 'Approvato · da evadere', tone: 'teal', fase: 'APPROVATO' },
  PRESO_IN_CARICO: { label: 'Ordinato · in preparazione', tone: 'mauve', fase: 'ORDINATO' },
  SPEDITO: { label: 'Ordinato · spedito', tone: 'mauve', fase: 'ORDINATO' },
  CONSEGNATO: { label: 'Ricevuto · da caricare', tone: 'green', fase: 'RICEVUTO' },
  IMMAGAZZINATO: { label: 'Ricevuto · caricato', tone: 'green', fase: 'RICEVUTO' },
  CHIUSO: { label: 'Chiuso', tone: 'grey', fase: 'CHIUSO' },
  ANNULLATO: { label: 'Annullato', tone: 'red', fase: null },
};
export const FASI = [['RICHIESTO', 'Richiesto'], ['APPROVATO', 'Approvato'], ['ORDINATO', 'Ordinato'], ['RICEVUTO', 'Ricevuto'], ['CHIUSO', 'Chiuso']];
export const statiDellaFase = (fase) => Object.entries(STATUS).filter(([, v]) => v.fase === fase).map(([k]) => k).join(',');

export const STATUS_LONG = {
  BOZZA: 'Bozza, non ancora inviata', INVIATO: 'Fase 2: in verifica all\'Area Operations', APPROVATO: 'Fase 3: approvato, in attesa che il magazzino lo prenda in carico',
  PRESO_IN_CARICO: 'Fase 3: preso in carico dal magazzino, in preparazione', SPEDITO: 'Fase 4: spedito, in consegna', CONSEGNATO: 'Fase 4: consegnato; fase 5 da fare (carico nel magazzino interno)',
  IMMAGAZZINATO: 'Fase 5: caricato nel magazzino interno', CHIUSO: 'Processo concluso', ANNULLATO: 'Annullato',
};
// Fasi del flusso: numero, etichetta, stati che vi appartengono
export const PHASES = [
  { n: 1, key: 'ordine', label: 'Ordine', statuses: ['BOZZA'] },
  { n: 2, key: 'verifica', label: 'Verifica TD', statuses: ['INVIATO'] },
  { n: 3, key: 'magazzino', label: 'Al magazzino', statuses: ['APPROVATO', 'PRESO_IN_CARICO'] },
  { n: 4, key: 'consegna', label: 'Consegna', statuses: ['SPEDITO', 'CONSEGNATO'] },
  { n: 5, key: 'carico', label: 'Carico interno', statuses: ['IMMAGAZZINATO'], tdOnly: true },
  { n: 9, key: 'chiuso', label: 'Chiuso', statuses: ['CHIUSO'] },
];
export const phaseOf = (status) => PHASES.find((p) => p.statuses.includes(status)) || null;
export const KIND = { CLIENTE: 'Cliente Service', SEDE: 'Sede del network', LAB: 'Laboratorio TD' };
// Origine della struttura nell'anagrafica unica: sede TD (public.sites) o Legal entity (public.organizations)
export const STRUTTURA_ORIGIN = { SITE: 'Sede TD', ORG: 'Legal entity' };
export const ORG_KIND = { GRUPPO: 'Gruppo', SOCIETA: 'Società del gruppo', CLIENTE: 'Cliente service', PARTNER: 'Partner', FORNITORE: 'Fornitore', TARGET: 'Target', ALTRO: 'Altro' };
export const SITE_KIND = { HEADQUARTER: 'Direzione', LABORATORIO: 'Laboratorio', CENTRO_DIAGNOSTICO: 'Centro diagnostico', POLIAMBULATORIO: 'Poliambulatorio', PUNTO_PRELIEVI: 'Punto prelievi', SERVICE: 'Punto cliente service', CENTRO_MEDICO: 'Centro medico', ALTRO: 'Altro' };
// Etichetta della struttura nei selettori: nome, codice e per le Legal entity il tipo
export const strutturaLabel = (s) => `${s.name} (${s.code})${s.origin === 'ORG' && s.org_kind ? ` · ${ORG_KIND[s.org_kind] || s.org_kind}` : ''}`;
export const ORIGIN = { CLIENTE: 'Richiesta del cliente', SISTEMA: 'Generato dalla giacenza', OPERATIONS: 'Area Operations' };
export const ROLE = { SUPERADMIN: 'Super amministratore', PROCUREMENT: 'Area Operations (Procurement)', CLIENTE: 'Cliente', SEDE: 'Sede TD', LAB: 'Laboratorio TD' };
export const ROLE_HELP = {
  SUPERADMIN: 'Crea strutture, utenti e catalogo; vede e fa tutto.',
  PROCUREMENT: 'Area Operations Management: verifica e approva gli ordini, li trasmette al fornitore, controlla giacenze e difformità, gestisce produzione e correlazioni.',
  CLIENTE: 'Cliente Service: ordina dal catalogo, conferma la ricezione, consulta il proprio archivio.',
  SEDE: 'Struttura del network: giacenza mensile entro il 15, ricezione e messa in uso del materiale.',
  LAB: 'Laboratorio di analisi TD: giacenza mensile entro il 30, ricezione e messa in uso; l\'ordine lo compila l\'Area Operations.',
};
export const PKG_STATUS = { ATTESO: { label: 'Da caricare', tone: 'grey' }, RICEVUTO: { label: 'In giacenza', tone: 'green' }, IN_USO: { label: 'In uso', tone: 'blue' }, NON_RICEVUTO: { label: 'Non ricevuto', tone: 'red' }, RETTIFICATO: { label: 'Rettificato', tone: 'mauve' } };
export const ISSUE_KIND = { MANCANTE: 'Materiale mancante', DANNEGGIATO: 'Materiale danneggiato', ERRATO: 'Articolo errato', ALTRO: 'Altro' };
export const PROVIDER = { LOCAL: 'Email e password', ENTRA: 'Solo Microsoft 365', BOTH: 'Microsoft 365 o password', STUDIOLAB: 'Credenziali StudioLab' };
// Punto di consegna (v0.68.3): "Villa dei Pini · Via Roma 1, 55100 Lucca"
export const puntoLabel = (p) => { const ind = [p.address, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', '); return `${p.name}${ind ? ` · ${ind}` : ''}`; };

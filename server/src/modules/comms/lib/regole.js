// Regole pure del widget Comunicazione (nessun accesso a database o rete): indirizzi, personalizzazione, SMS, controlli prima dell'invio.
export const CANALI = ['EMAIL', 'SMS', 'WHATSAPP'];
export const FINALITA = ['ISTITUZIONALE', 'PROMOZIONALE'];
export const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;

export const normEmail = (v) => { const s = String(v || '').trim().toLowerCase(); return EMAIL_RE.test(s) ? s : null; };
/** Telefono in formato internazionale (+39… per i numeri italiani scritti senza prefisso); null se non è un numero plausibile. */
export function normTelefono(v) {
  let s = String(v || '').replace(/[\s().\-/]/g, '');
  if (!s) return null;
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (!s.startsWith('+')) { if (/^3\d{8,9}$/.test(s) || /^0\d{5,10}$/.test(s)) s = `+39${s}`; else return null; }
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}
/** Un cellulare italiano (+393…) o un numero estero: gli SMS e WhatsApp non partono verso i fissi italiani. */
export const cellulare = (tel) => Boolean(tel) && (!tel.startsWith('+39') || /^\+393\d{8,9}$/.test(tel));
export const indirizzoDi = (d, canale) => (canale === 'EMAIL' ? normEmail(d.email) : (() => { const t = normTelefono(d.telefono); return cellulare(t) ? t : null; })());

/** Righe incollate (una per riga: "Nome Cognome <email>", "email; telefono; nome", solo email o solo telefono) → contatti e scarti. */
export function leggiIncollati(testo) {
  const validi = []; const scarti = []; const visti = new Set();
  for (const riga of String(testo || '').split(/\r?\n/).map((r) => r.trim()).filter(Boolean)) {
    const pezzi = riga.split(/[;\t,]|\s+<|>\s*/).map((p) => p.trim()).filter(Boolean);
    let email = null; let telefono = null; const resto = [];
    for (const p of pezzi) { const e = normEmail(p.replace(/[<>]/g, '')); const t = e ? null : normTelefono(p); if (e && !email) email = e; else if (t && !telefono) telefono = t; else resto.push(p.replace(/[<>]/g, '')); }
    if (!email && !telefono) { scarti.push(riga); continue; }
    const k = `${email || ''}|${telefono || ''}`; if (visti.has(k)) continue; visti.add(k);
    const nomeIntero = resto.join(' ').trim(); const i = nomeIntero.lastIndexOf(' ');
    validi.push({ email, telefono, nome: i > 0 ? nomeIntero.slice(0, i) : nomeIntero || null, cognome: i > 0 ? nomeIntero.slice(i + 1) : null });
  }
  return { validi, scarti };
}

// ---------------------------------------------------------------- testi
export const CAMPI = ['nome', 'cognome', 'organizzazione'];
/** Sostituisce {nome}, {cognome}, {organizzazione}; un campo vuoto sparisce insieme allo spazio che lo precede. */
export function personalizza(testo, dati = {}) {
  return String(testo || '').replace(/ ?\{(nome|cognome|organizzazione)\}/g, (m, k) => { const v = String(dati[k] || '').trim(); return v ? (m.startsWith(' ') ? ` ${v}` : v) : ''; });
}
const GSM7 = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'.split(''));
const GSM7_EXT = new Set('^{}\\[~]|€'.split(''));
/** Lunghezza e numero di SMS: alfabeto GSM (160, poi 153 per parte) oppure Unicode (70, poi 67) se c'è un carattere fuori alfabeto. */
export function contaSms(testo) {
  const t = String(testo || ''); let unicode = false; let n = 0;
  for (const ch of t) { if (GSM7.has(ch)) n += 1; else if (GSM7_EXT.has(ch)) n += 2; else { unicode = true; break; } }
  if (unicode) { const l = [...t].length; return { caratteri: l, unicode: true, parti: l <= 70 ? (l ? 1 : 0) : Math.ceil(l / 67) }; }
  return { caratteri: n, unicode: false, parti: n <= 160 ? (n ? 1 : 0) : Math.ceil(n / 153) };
}
// parole che fanno pensare a un dato sanitario nel testo: una comunicazione di massa non deve contenerne
const SANITARIE = /\b(referto|referti|esito|esiti|diagnosi|positiv[oaie]|negativ[oaie]|patologi[ae]|terapi[ae]|biopsi[ae]|tumor[ei]|hiv|gravidanz[ae])\b/i;
/** Avvisi sul testo (non bloccanti tranne `bloccante`): campi sconosciuti, dato sanitario, SMS lungo, email senza oggetto. */
export function controllaTesto({ canale, oggetto, corpo }) {
  const avvisi = [];
  const t = `${oggetto || ''}\n${corpo || ''}`;
  if (canale !== 'WHATSAPP' && !String(corpo || '').trim()) avvisi.push({ bloccante: true, testo: 'Il testo è vuoto' });   // WhatsApp: il testo è quello del modello approvato
  if (canale === 'EMAIL' && !String(oggetto || '').trim()) avvisi.push({ bloccante: true, testo: 'Manca l\'oggetto dell\'email' });
  const ignoti = [...t.matchAll(/\{([^{}\s]{1,30})\}/g)].map((m) => m[1]).filter((k) => !CAMPI.includes(k));
  if (ignoti.length) avvisi.push({ bloccante: true, testo: `Campi non riconosciuti: ${[...new Set(ignoti)].map((k) => `{${k}}`).join(', ')}. Disponibili: ${CAMPI.map((k) => `{${k}}`).join(', ')}` });
  const san = t.match(SANITARIE);
  if (san) avvisi.push({ bloccante: false, testo: `Il testo contiene "${san[0]}": una comunicazione di massa non deve riportare dati sanitari di una persona` });
  if (canale === 'SMS') { const c = contaSms(corpo); if (c.parti > 1) avvisi.push({ bloccante: c.parti > 4, testo: `Il messaggio occupa ${c.parti} SMS per destinatario (${c.caratteri} caratteri${c.unicode ? ', con caratteri speciali che riducono lo spazio a 70 per SMS' : ''})${c.parti > 4 ? ': massimo 4' : ''}` }); }
  return avvisi;
}

// ---------------------------------------------------------------- chi riceve
/**
 * Filtra i destinatari di una campagna. destinatari: [{ origine: 'CONTATTO' | 'PERSONALE' | 'CLIENTE', ref, nome, cognome,
 * organizzazione, email, telefono }]. esclusioni: Set di indirizzi; consensi: Map contatto_id → stato dell'ultimo consenso sul canale;
 * recenti: Map indirizzo → messaggi promozionali ricevuti negli ultimi 7 giorni; tetto: massimo per settimana.
 * Regole: indirizzo valido per il canale; mai due volte lo stesso indirizzo; mai un indirizzo escluso; campagna PROMOZIONALE: un
 * contatto serve il consenso CONCESSO, il personale la riceve come comunicazione interna, un cliente dell'anagrafica solo per email.
 */
export function filtraDestinatari(destinatari, { canale, finalita, esclusioni = new Set(), consensi = new Map(), recenti = new Map(), tetto = 2 } = {}) {
  const ok = []; const esclusi = []; const visti = new Set();
  const via = (d, indirizzo, motivo) => esclusi.push({ ...d, indirizzo, motivo });
  for (const d of destinatari) {
    const indirizzo = indirizzoDi(d, canale);
    if (!indirizzo) { via(d, null, canale === 'EMAIL' ? 'email mancante o non valida' : 'cellulare mancante o non valido'); continue; }
    if (visti.has(indirizzo)) { via(d, indirizzo, 'doppione: indirizzo già presente'); continue; }
    visti.add(indirizzo);
    if (esclusioni.has(indirizzo)) { via(d, indirizzo, 'in lista di esclusione'); continue; }
    if (finalita === 'PROMOZIONALE') {
      if (d.origine === 'CONTATTO') {
        const st = consensi.get(d.ref);
        if (st !== 'CONCESSO') { via(d, indirizzo, st ? `consenso ${st.toLowerCase()}` : 'consenso promozionale non registrato'); continue; }
      } else if (d.origine === 'CLIENTE' && canale !== 'EMAIL') { via(d, indirizzo, 'cliente senza consenso registrato: promozione solo per email'); continue; }
      if ((recenti.get(indirizzo) || 0) >= tetto) { via(d, indirizzo, `già ${recenti.get(indirizzo)} messaggi promozionali negli ultimi 7 giorni`); continue; }
    }
    ok.push({ ...d, indirizzo });
  }
  return { ok, esclusi };
}

export const PREDEFINITE = { soglia_approvazione: 100, tetto_settimanale: 2, ora_da: 9, ora_a: 20, costo_sms: 0.09, costo_whatsapp: 0.08 };
/** Serve l'approvazione di un secondo profilo: sempre per le campagne promozionali, sopra la soglia per le altre. */
export const serveApprovazione = (n, finalita, imp = PREDEFINITE) => finalita === 'PROMOZIONALE' || n > Number(imp.soglia_approvazione ?? PREDEFINITE.soglia_approvazione);
/** SMS e WhatsApp partono solo nei giorni feriali e nella fascia oraria (ora italiana); l'email non ha fascia. */
export function inFascia(canale, quando = new Date(), imp = PREDEFINITE) {
  if (canale === 'EMAIL') return true;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(quando).map((x) => [x.type, x.value]));
  const h = Number(p.hour) % 24;
  return p.weekday !== 'Sun' && h >= Number(imp.ora_da ?? 9) && h < Number(imp.ora_a ?? 20);
}
export function costoStimato(canale, n, corpo, imp = PREDEFINITE) {
  if (canale === 'SMS') return Math.round(n * Math.max(1, contaSms(corpo).parti) * Number(imp.costo_sms ?? 0.05) * 100) / 100;
  if (canale === 'WHATSAPP') return Math.round(n * Number(imp.costo_whatsapp ?? 0.08) * 100) / 100;
  return 0;
}

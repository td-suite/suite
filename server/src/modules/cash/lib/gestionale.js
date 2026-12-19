// Lettura del PDF "Stampa cassa" del gestionale (chiusura per operatore).
// Fonte dei valori: la tabella finale "Totali per modalità di pagamento" (colonna Totali = Priv. + Conv.)
// e la riga "Totale incassato". Se il tracciato non viene riconosciuto, ripiega sulla lettura euristica per parole chiave.
const AMOUNT = /(-?\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})|-?\d+(?:\.\d{2}))\s*(?:€|eur)?/gi;

function amounts(line) {
  return [...line.matchAll(AMOUNT)].map((m) => {
    let s = m[1].replace(/\s/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }).filter((n) => n != null);
}
const lastAmount = (line) => { const a = amounts(line); return a.length ? a[a.length - 1] : null; };
const r2 = (n) => Math.round(n * 100) / 100;

// Classificazione delle modalità di pagamento del gestionale
export function classifyMode(label) {
  const l = String(label || '').toLowerCase();
  if (/contant|cash|denaro/.test(l)) return 'cash';
  if (/bonific|cro\b|trn\b|rid\b|sdd|addebito|banca/.test(l)) return 'transfer';
  if (/pos|bancomat|pagobancomat|cart[ae]|credito|debito|satispay|apple|google|elettronic|digitale|app\b|paypal|nexi|sumup/.test(l)) return 'pos';
  return 'other';
}

function parseModes(lines) {
  const start = lines.findIndex((l) => /totali?\s+per\s+modalit/i.test(l));
  if (start < 0) return null;
  const out = { cash: 0, pos: 0, transfer: 0, other: 0, modes: [] };
  let found = 0;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^--\s*\d+\s+of\s+\d+\s*--$/.test(line) || /^(priv\.?|conv\.?|totali)(\s|$)/i.test(line)) continue;
    const a = amounts(line);
    if (!a.length) { if (found) break; continue; }
    const label = line.replace(AMOUNT, '').replace(/[€]/g, '').trim();
    if (!label) continue;
    const total = a[a.length - 1];
    const kind = classifyMode(label);
    out[kind] = r2(out[kind] + total);
    out.modes.push({ label, kind, amount: total, priv: a.length >= 3 ? a[0] : null, conv: a.length >= 3 ? a[1] : null });
    found++;
  }
  return found ? out : null;
}

const RULES = [
  ['total', /\btotale\s+(incass|giornat|cassa|generale|complessivo|chiusura)|\btotale\b(?!.*\b(pos|contant|bonific|iva)\b)/i],
  ['cash', /\bcontant|\bcash\b|\bdenaro\b/i],
  ['pos', /\bpos\b|\bbancomat\b|\bcarte?\b|\belettronic/i],
  ['transfer', /\bbonific|\bcro\b|\btrn\b/i],
];

// v0.99.67 · "Riepilogo di analitico fatturazione per data" (CEO, 10/12/2026): tabulato che alcune strutture allegano al posto
// della stampa cassa. Una riga per documento; la colonna "Pag." dice come è stato pagato: 1 contante, 2 POS/carte, 4 bonifico.
// Colonne dopo la ragione sociale: Pag. Caus. Trasp. Imb. S.Banc. S.Gener. Bol/Eff. Bol.Es+Ef Impon. Imposta Tot.Doc. P.No. Var Coge
export const PAG_ANALITICO = { 1: ['cash', 'Contante'], 2: ['pos', 'POS/Carte'], 4: ['transfer', 'Bonifico'] };
// v0.99.81 (CEO, 14/12/2026: "questo il rendiconto che cash non prende"): il numero delle colonne in coda alla riga cambia da una
// stampa all'altra (P.No. e Var una o due volte, con o senza Coge), quindi la riga non si legge più con un numero fisso di colonne.
// Si prende la serie di numeri che chiude la riga e la si legge da sinistra, nell'ordine dell'intestazione: Pag. è il primo,
// Bol/Eff. il settimo, Tot.Doc. l'undicesimo. Controllo: imponibile + imposta = totale del documento.
export const bolloValido = (b, tot) => Number.isFinite(b) && (b === 0 || (b > 0 && b <= 8 && Number.isInteger(b / 2) && b < Math.abs(tot)));
/** I bolli di una giornata non superano mai una piccola parte dell'incasso (2 euro per documento sopra 77,47 euro). */
export const bolliPlausibili = (bolli, totale) => bolli == null || (Number(bolli) >= 0 && Number(bolli) <= 0.05 * Math.abs(Number(totale) || 0) + 2);
const NUM_ANALITICO = /^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/;
const TESTA_ANALITICO = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d+)\s+(.*)$/;
export function rigaAnalitico(l) {
  const m = String(l).trim().match(TESTA_ANALITICO);
  if (!m) return null;
  const t = m[5].split(/\s+/);
  if (t.length && /^[A-Za-z]$/.test(t[t.length - 1])) t.pop();   // lettera finale (Coge)
  let k = t.length; while (k > 0 && NUM_ANALITICO.test(t[k - 1])) k--;
  const serie = t.slice(k).map(numIt);
  // il nome può finire con un numero: si cerca lo scostamento in cui imponibile + imposta fa il totale
  for (let o = 0; o + 11 <= serie.length; o++) {
    const pag = serie[o], caus = serie[o + 1], tot = serie[o + 10];
    if (!Number.isInteger(pag) || !Number.isInteger(caus) || pag < 0 || pag > 99) continue;
    if (Math.abs(serie[o + 8] + serie[o + 9] - tot) > 0.005) continue;
    // v0.99.92: il bollo di un documento è 0 o un multiplo di 2 euro, sempre molto più piccolo del totale. Un valore diverso vuol dire
    // che in questa stampa la colonna Bol/Eff. non è la settima: il bollo resta non letto (null), mai un numero sbagliato.
    return { numero: m[4], pag, tot, bollo: bolloValido(serie[o + 6], tot) ? serie[o + 6] : null };
  }
  return null;
}
const numIt = (t) => Number(String(t).replace(/\./g, '').replace(',', '.'));

function parseAnalitico(lines, text) {
  if (!/analitico\s+fatturazione/i.test(text) && !lines.some((l) => /\bPag\.?\s*Caus\b.*\bTot\.?\s*Doc/i.test(l))) return null;
  const out = { format: 'analitico_fatturazione', total: 0, cash: 0, pos: 0, transfer: 0, other: 0, stamps: 0, documents: 0, lines: {}, modes: [], warnings: [], docs: [] };
  const per = new Map();
  for (const l of lines) {
    const m = rigaAnalitico(l);
    if (!m) continue;
    const { pag, tot, bollo } = m;
    out.docs.push({ n: m.numero, pag, tot, bollo });   // v0.99.82: solo numero, codice di pagamento e importi, mai il nome
    const [kind, label] = PAG_ANALITICO[pag] || ['other', `Pag. ${pag} (non previsto)`];
    out[kind] = r2(out[kind] + tot); out.total = r2(out.total + tot); out.stamps = r2(out.stamps + (bollo || 0)); out.documents++;
    const k = per.get(pag) || { label: `${label} · Pag. ${pag}`, kind, amount: 0, n: 0 };
    k.amount = r2(k.amount + tot); k.n++; per.set(pag, k);
  }
  if (!out.documents) return null;
  if (out.docs.some((d) => d.bollo == null) || !bolliPlausibili(out.stamps, out.total)) { out.stamps = null; out.bolli_non_letti = true; }
  out.modes = [...per.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  for (const k of ['cash', 'pos', 'transfer', 'total']) out.lines[k] = 'Riepilogo di analitico fatturazione, colonna Pag.';
  // riscontro con la riga dei totali del tabulato: numero dei documenti e totale
  const fine = lines.find((l) => /^N\.?\s*Documenti/i.test(l));
  if (fine) {
    const n = Number((fine.match(/Documenti:?\s*(\d+)/i) || [])[1]);
    const a = fine.split(/\s+/).filter((t) => /^-?[\d.]+(,\d{1,2})?$/.test(t)).map(numIt); const totStampa = a.length > 1 ? a[a.length - 1] : null;
    if (Number.isFinite(n) && n !== out.documents) out.warnings.push(`Il tabulato dichiara ${n} documenti, ne ho letti ${out.documents}`);
    if (totStampa != null && Math.abs(totStampa - out.total) > 0.005) out.warnings.push(`Il tabulato dichiara un totale di ${totStampa.toFixed(2).replace('.', ',')} euro, la somma delle righe lette è ${out.total.toFixed(2).replace('.', ',')}`);
  } else out.warnings.push('Riga dei totali ("N. Documenti") non trovata: controlla che il tabulato sia completo');
  if (out.other) out.warnings.push(`Ci sono documenti con un codice di pagamento non previsto (né 1, né 2, né 4) per ${out.other.toFixed(2).replace('.', ',')} euro`);
  const dal = text.match(/\bdalla\s+data\s+(\d{2})\/(\d{2})\/(\d{4})\s+alla\s+data\s+(\d{2})\/(\d{2})\/(\d{4})/i);
  if (dal) { out.date = `${dal[3]}-${dal[2]}-${dal[1]}`; out.date_to = `${dal[6]}-${dal[5]}-${dal[4]}`; }
  out.confidence = out.warnings.length ? 0.5 : 1;
  return out;
}

export function extractCashFigures(text) {
  const analitico = parseAnalitico(String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean), String(text || ''));
  if (analitico) return analitico;
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = { total: null, cash: null, pos: null, transfer: null, other: null, lines: {}, modes: [], format: 'euristico' };
  const modes = parseModes(lines);
  if (modes) {
    out.format = 'stampa_cassa';
    out.cash = modes.cash; out.pos = modes.pos; out.transfer = modes.transfer; out.other = modes.other; out.modes = modes.modes;
    out.lines = { cash: 'Totali per modalità di pagamento', pos: 'Totali per modalità di pagamento', transfer: 'Totali per modalità di pagamento' };
    const inc = lines.find((l) => /^totale\s+incassato/i.test(l));
    out.total = inc ? lastAmount(inc) : r2(modes.cash + modes.pos + modes.transfer + modes.other);
    out.lines.total = inc ? 'Totale incassato' : 'somma delle modalità di pagamento';
    const notInc = lines.find((l) => /^totale\s+non\s+incassato/i.test(l));
    if (notInc) out.not_collected = lastAmount(notInc);
  } else {
    for (const line of lines) {
      for (const [key, re] of RULES) {
        if (out[key] == null && re.test(line)) {
          const v = lastAmount(line);
          if (v != null) { out[key] = v; out.lines[key] = line.slice(0, 120); }
        }
      }
    }
    if (out.total == null && (out.cash != null || out.pos != null || out.transfer != null)) {
      out.total = r2((out.cash || 0) + (out.pos || 0) + (out.transfer || 0));
      out.lines.total = 'somma delle voci riconosciute';
    }
  }
  // v0.99.66: bolli della giornata (riga "Totale bolli"), esclusi dalla base delle royalty di sede
  const bolli = lines.find((l) => /^totale\s+bolli/i.test(l));
  out.stamps = bolli ? lastAmount(bolli) : null;
  if (!bolliPlausibili(out.stamps, out.total)) { out.stamps = null; out.bolli_non_letti = true; }
  const dal = String(text || '').match(/\bdal\s+(\d{2})[/.-](\d{2})[/.-](\d{4})/i) || String(text || '').match(/\b(\d{2})[/.-](\d{2})[/.-](\d{4})\b/);
  if (dal) out.date = `${dal[3]}-${dal[2]}-${dal[1]}`;
  const al = String(text || '').match(/\bal\s+(\d{2})[/.-](\d{2})[/.-](\d{4})/i);
  if (al) out.date_to = `${al[3]}-${al[2]}-${al[1]}`;
  out.confidence = out.format === 'stampa_cassa' ? 1 : ['total', 'cash', 'pos', 'transfer'].filter((k) => out[k] != null).length / 4;
  return out;
}

// v0.99.82 (CEO, 15/12/2026) · Due chiusure nello stesso giorno e nella stessa sede. Il software di accettazione stampa il tabulato
// dell'intera giornata: il secondo operatore carica il file autentico e la Suite toglie i documenti già presenti nel tabulato della
// chiusura precedente (per numero di documento). I controlli sul tabulato (numero dei documenti, totale dichiarato) restano sul file
// intero; gli importi attesi del rendiconto sono quelli dei soli documenti rimasti.
// gia = Map(numero documento -> { tot, report_id, operatore }).
export function nettoAnalitico(x, gia) {
  if (!x || x.format !== 'analitico_fatturazione' || !Array.isArray(x.docs) || !gia?.size) return x;
  const tolti = x.docs.filter((d) => gia.has(String(d.n)));
  if (!tolti.length) return x;
  const out = { ...x, total: 0, cash: 0, pos: 0, transfer: 0, other: 0, stamps: 0, documents: 0, warnings: [...(x.warnings || [])] };
  const per = new Map();
  for (const d of x.docs) {
    if (gia.has(String(d.n))) continue;
    const [kind, label] = PAG_ANALITICO[d.pag] || ['other', `Pag. ${d.pag} (non previsto)`];
    out[kind] = r2(out[kind] + d.tot); out.total = r2(out.total + d.tot); out.stamps = r2(out.stamps + (d.bollo || 0)); out.documents++;
    const k = per.get(d.pag) || { label: `${label} · Pag. ${d.pag}`, kind, amount: 0, n: 0 };
    k.amount = r2(k.amount + d.tot); k.n++; per.set(d.pag, k);
  }
  out.modes = [...per.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const diversi = tolti.filter((d) => Math.abs(Number(gia.get(String(d.n)).tot) - d.tot) > 0.005);
  for (const d of diversi) out.warnings.push(`Il documento ${d.n} è nella chiusura precedente con un importo diverso (${Number(gia.get(String(d.n)).tot).toFixed(2).replace('.', ',')} contro ${d.tot.toFixed(2).replace('.', ',')} euro)`);
  if (x.other && !out.other) out.warnings = out.warnings.filter((w) => !/codice di pagamento non previsto/.test(w));
  const chi = new Map(); for (const d of tolti) { const g = gia.get(String(d.n)); const k = g.report_id; const c = chi.get(k) || { report_id: k, operatore: g.operatore || null, documenti: 0, totale: 0 }; c.documenti++; c.totale = r2(c.totale + d.tot); chi.set(k, c); }
  if (x.stamps == null || out.docs?.some?.((d) => d.bollo == null)) out.stamps = null;
  out.giornata = { documenti: x.documents, totale: x.total, bolli: x.stamps };
  out.tolti = { documenti: tolti.length, totale: r2(tolti.reduce((t, d) => t + d.tot, 0)), bolli: r2(tolti.reduce((t, d) => t + (d.bollo || 0), 0)), numeri: tolti.map((d) => String(d.n)), da: [...chi.values()] };
  out.confidence = out.warnings.length ? 0.5 : 1;
  return out;
}

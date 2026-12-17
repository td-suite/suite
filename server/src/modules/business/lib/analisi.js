// Business Hub v0.99.86 · Analisi: conversione per fase e previsione della pipeline. Funzioni pure sugli account
// ({ fase_corrente, phase_dates, cliente_attivo, fatturato_fy_atteso, owner_name, linea }).
//  - Conversione: di quanti account hanno raggiunto la fase N, quanti hanno raggiunto la N+1 (per date di fase o per fase corrente).
//    Chi è ancora nella fase N da meno del tempo mediano di passaggio non conta contro: è "in corso".
//  - Tempo di passaggio: giorni tra la data della fase N e quella della N+1, mediana.
//  - Probabilità di chiusura dalla fase N = prodotto delle conversioni da N alla firma (fase 6). Con meno di 5 casi su un passaggio
//    vale la probabilità di riferimento dichiarata (PROBABILITA_RIFERIMENTO), e il risultato lo dice.
//  - Previsione: fatturato FY atteso × probabilità, collocato nel mese in cui la firma è attesa (oggi + tempi mediani rimanenti).
export const PROBABILITA_RIFERIMENTO = { 1: 0.10, 2: 0.20, 3: 0.35, 4: 0.50, 5: 0.70, 6: 1 };
export const CASI_MINIMI = 5;
const iso = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : null);
const data = (a, n) => iso(a.phase_dates?.[n] ?? a.phase_dates?.[String(n)]);
const giorniTra = (da, a) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${da}T00:00:00Z`)) / 86400000);
const mediana = (xs) => { if (!xs.length) return null; const s = [...xs].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const raggiunta = (a, n) => Number(a.fase_corrente) >= n || Boolean(data(a, n));
const piuGiorni = (isoD, gg) => { const d = new Date(`${isoD}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + gg); return d.toISOString().slice(0, 10); };

/** Passaggi da 1→2 a 5→6: { da, a, raggiunta, passati, in_corso, persi_o_fermi, tasso, giorni_mediana, casi_tempo, affidabile } */
export function conversione(accounts, { oggi }) {
  const out = [];
  for (let n = 1; n <= 5; n += 1) {
    const dentro = accounts.filter((a) => raggiunta(a, n));
    const tempi = dentro.map((a) => (data(a, n) && data(a, n + 1) ? giorniTra(data(a, n), data(a, n + 1)) : null)).filter((g) => g != null && g >= 0);
    const med = mediana(tempi);
    const passati = dentro.filter((a) => raggiunta(a, n + 1));
    // ancora nella fase N da poco (meno della mediana, o senza data): non sono né passati né fermi
    const inCorso = dentro.filter((a) => !raggiunta(a, n + 1) && (!data(a, n) || med == null || giorniTra(data(a, n), oggi) <= med));
    const base = dentro.length - inCorso.length;
    out.push({ da: n, a: n + 1, raggiunta: dentro.length, passati: passati.length, in_corso: inCorso.length, fermi: Math.max(0, base - passati.length),
      tasso: base > 0 ? Math.round((passati.length / base) * 1000) / 1000 : null, giorni_mediana: med, casi_tempo: tempi.length, affidabile: base >= CASI_MINIMI });
  }
  return out;
}

/** Probabilità di arrivare alla firma da ogni fase: { fase: { p, fonte: 'STORICO' | 'RIFERIMENTO' | 'MISTA' } } */
export function probabilita(conv) {
  const out = { 6: { p: 1, fonte: 'STORICO' } };
  for (let n = 5; n >= 1; n -= 1) {
    const c = conv.find((x) => x.da === n);
    const usa = c && c.affidabile && c.tasso != null;
    // senza storico sul passaggio: rapporto tra le probabilità di riferimento delle due fasi
    const passo = usa ? c.tasso : PROBABILITA_RIFERIMENTO[n] / PROBABILITA_RIFERIMENTO[n + 1];
    const seg = out[n + 1];
    out[n] = { p: Math.round(passo * seg.p * 1000) / 1000, fonte: usa ? (seg.fonte === 'STORICO' ? 'STORICO' : 'MISTA') : (seg.fonte === 'RIFERIMENTO' || n === 5 ? 'RIFERIMENTO' : 'MISTA') };
  }
  return out;
}

/** Giorni mediani dalla fase N alla firma (somma dei passaggi; un passaggio senza tempi vale `predefinito` giorni). */
export function giorniAllaFirma(conv, fase, predefinito = 30) {
  let g = 0;
  for (let n = Number(fase); n <= 5; n += 1) g += conv.find((x) => x.da === n)?.giorni_mediana ?? predefinito;
  return g;
}

/**
 * Previsione della pipeline (fasi 1-6, non attivi): per account { probabilita, valore_pesato, firma_attesa }, totali per fase, per
 * owner e per mese (i prossimi `mesi` mesi; ciò che cade oltre va in "oltre"). I firmati in avvio (fase 6) valgono per intero.
 */
export function previsione(accounts, { oggi, mesi = 6 }) {
  const conv = conversione(accounts, { oggi });
  const prob = probabilita(conv);
  const aperti = accounts.filter((a) => !a.cliente_attivo && Number(a.fase_corrente) >= 1 && Number(a.fase_corrente) <= 6);
  const righe = aperti.map((a) => {
    const f = Number(a.fase_corrente); const v = Number(a.fatturato_fy_atteso || 0);
    const dal = data(a, f) || oggi;
    // il tempo già passato nella fase si toglie da quello atteso, ma la firma non può essere nel passato
    const attesa = f === 6 ? (data(a, 6) || oggi) : piuGiorni(oggi, Math.max(7, giorniAllaFirma(conv, f) - Math.max(0, giorniTra(dal, oggi))));
    return { id: a.id, org_name: a.org_name, linea: a.linea, fase: f, owner_name: a.owner_name || null, valore: v, probabilita: prob[f].p, valore_pesato: Math.round(v * prob[f].p), firma_attesa: attesa, senza_valore: !v };
  });
  const somma = (xs, k) => xs.reduce((t, x) => t + Number(x[k] || 0), 0);
  const perFase = [1, 2, 3, 4, 5, 6].map((f) => { const l = righe.filter((r) => r.fase === f); return { fase: f, n: l.length, valore: somma(l, 'valore'), pesato: somma(l, 'valore_pesato'), probabilita: prob[f].p, fonte: prob[f].fonte }; });
  const elencoMesi = Array.from({ length: mesi }, (_, i) => { const d = new Date(Date.UTC(Number(oggi.slice(0, 4)), Number(oggi.slice(5, 7)) - 1 + i, 1)); return d.toISOString().slice(0, 7); });
  const inTrattativa = righe.filter((r) => r.fase <= 5);
  const perMese = elencoMesi.map((mk) => { const l = inTrattativa.filter((r) => r.firma_attesa.slice(0, 7) === mk); return { mese: mk, n: l.length, valore: somma(l, 'valore'), pesato: somma(l, 'valore_pesato') }; });
  const oltre = inTrattativa.filter((r) => r.firma_attesa.slice(0, 7) > elencoMesi[elencoMesi.length - 1]);
  const owners = [...new Set(righe.map((r) => r.owner_name || 'Senza owner'))].sort();
  const perOwner = owners.map((o) => { const l = righe.filter((r) => (r.owner_name || 'Senza owner') === o); return { owner: o, n: l.length, valore: somma(l, 'valore'), pesato: somma(l, 'valore_pesato') }; }).sort((x, y) => y.pesato - x.pesato);
  return { conversione: conv, probabilita: prob, righe: righe.sort((x, y) => y.valore_pesato - x.valore_pesato), per_fase: perFase, per_mese: perMese,
    oltre: { n: oltre.length, valore: somma(oltre, 'valore'), pesato: somma(oltre, 'valore_pesato') }, per_owner: perOwner,
    totale: { n: righe.length, valore: somma(righe, 'valore'), pesato: somma(righe, 'valore_pesato'), firmati_in_avvio: somma(righe.filter((r) => r.fase === 6), 'valore'), senza_valore: righe.filter((r) => r.senza_valore).length },
    riferimento: PROBABILITA_RIFERIMENTO, casi_minimi: CASI_MINIMI };
}

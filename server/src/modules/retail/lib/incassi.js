// Retail · Incassi B2C da Cash Management (v0.99.87, CEO 17/12/2026). GIPO non è collegato: le vendite B2C di Retail sono vuote. Finché non
// arrivano, il consuntivo B2C per sede è l'INCASSO dei rendiconti di cassa chiusi (regola unica in lib/incassiCash.js, la stessa del Conto
// economico di Finance), al netto dei bolli. Limite dichiarato: Cash dà sede, giorno e forma di pagamento; non dà prestazione né cliente.
import { incassiPerGiorno, canaliDigitali } from '../../../lib/incassiCash.js';

const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
export const varPct = (c, p) => (p == null || Number(p) === 0 || c == null ? null : Math.round(((Number(c) - Number(p)) / Number(p)) * 1000) / 10);
const VUOTO = () => ({ incassi: 0, netto: 0, contanti: 0, pos: 0, bonifici: 0, bolli: 0, rendiconti: 0, senza_bolli: 0, giorni: 0 });

/** Somma righe sede×giorno: totali, netto dei bolli, giorni con incasso. Pura. */
export function totale(rows) {
  const t = VUOTO(); const giorni = new Set();
  for (const r of rows) {
    for (const k of ['incassi', 'contanti', 'pos', 'bonifici', 'bolli']) t[k] += Number(r[k]) || 0;
    t.rendiconti += Number(r.rendiconti) || 0; t.senza_bolli += Number(r.senza_bolli) || 0; giorni.add(r.giorno);
  }
  for (const k of ['incassi', 'contanti', 'pos', 'bonifici', 'bolli']) t[k] = r2(t[k]);
  t.netto = r2(t.incassi - t.bolli); t.giorni = giorni.size;
  t.media_giorno = t.giorni ? r2(t.netto / t.giorni) : null;
  t.quota_pos = t.incassi ? Math.round((t.pos / t.incassi) * 1000) / 10 : null;
  t.quota_contanti = t.incassi ? Math.round((t.contanti / t.incassi) * 1000) / 10 : null;
  t.quota_bonifici = t.incassi ? Math.round((t.bonifici / t.incassi) * 1000) / 10 : null;
  return t;
}
const per = (rows, chiave) => { const m = new Map(); for (const r of rows) { const k = chiave(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };

/** Quadro del periodo dalle righe sede×giorno (periodo, periodo prima, anno prima). Pura: la prova la usa senza database. */
export function quadro({ rows, prima = [], annoPrima = [], sedi = [] }) {
  const tot = totale(rows), tp = totale(prima), ta = totale(annoPrima);
  const perSede = per(rows, (r) => r.site_id), perSedePrima = per(prima, (r) => r.site_id);
  const ids = new Set([...sedi.map((s) => s.id), ...perSede.keys()]);
  const nomi = new Map(sedi.map((s) => [s.id, s]));
  const per_sede = [...ids].map((id) => {
    const t = totale(perSede.get(id) || []), p = totale(perSedePrima.get(id) || []); const s = nomi.get(id);
    return { site_id: id, sede: s?.name || `Sede ${id}`, code: s?.code || null, kind: s?.kind || null, city: s?.city || null, ...t,
      quota: tot.netto ? Math.round((t.netto / tot.netto) * 1000) / 10 : null, prima: p.netto, var_prima: varPct(t.netto, p.netto) };
  }).sort((a, b) => b.netto - a.netto || String(a.sede).localeCompare(String(b.sede)));
  const giornaliero = [...per(rows, (r) => r.giorno)].map(([giorno, rr]) => { const t = totale(rr); return { giorno, netto: t.netto, incassi: t.incassi, rendiconti: t.rendiconti, sedi: new Set(rr.map((x) => x.site_id)).size }; }).sort((a, b) => a.giorno.localeCompare(b.giorno));
  const NOMI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
  const settimana = [1, 2, 3, 4, 5, 6, 0].map((g) => {
    const gg = giornaliero.filter((x) => new Date(`${x.giorno}T12:00:00Z`).getUTCDay() === g); const netto = r2(gg.reduce((a, x) => a + x.netto, 0));
    return { giorno: NOMI[g], giorni: gg.length, netto, media: gg.length ? r2(netto / gg.length) : null };
  });
  return { totale: { ...tot, var_prima: varPct(tot.netto, tp.netto), var_anno_prima: varPct(tot.netto, ta.netto) }, prima: tp, anno_prima: ta, per_sede, giornaliero, settimana,
    sedi_senza_rendiconti: per_sede.filter((s) => !s.rendiconti && s.kind !== 'HEADQUARTER').map((s) => s.sede) };
}

/** Netto dei bolli per sede e mese di un anno: consuntivo del budget B2C quando le vendite non ci sono. Map `${site_id}|${mese}` → importo. */
export async function nettoPerSedeMese(anno) {
  const x = await incassiPerGiorno({ da: `${anno}-01-01`, a: `${anno}-12-31` });
  const m = new Map(); const giorni = new Map();
  for (const r of x.rows) {
    const mese = Number(r.giorno.slice(5, 7)); const k = `${r.site_id}|${mese}`;
    m.set(k, r2((m.get(k) || 0) + r.incassi - r.bolli));
    if (!giorni.has(mese)) giorni.set(mese, new Set()); giorni.get(mese).add(r.giorno);
  }
  return { ok: x.ok, nota: x.nota, importi: m, giorni: new Map([...giorni].map(([k, v]) => [k, v.size])) };
}

export { incassiPerGiorno, canaliDigitali };

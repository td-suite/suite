// Retail · Andamento · "Incassi B2C" (v0.99.87): consuntivo B2C per sede dagli incassi di Cash Management, con accanto ciò che TuoTempo dà
// (prima disponibilità e prestazioni prenotabili per sede) e, sul mese, il budget di sede. GET /api/retail/incassi?periodo=&site_id=
import { Router } from 'express';
import { one, many } from '../db.js';
import { ah } from '../lib/util.js';
import { periodoProfilo, annoPrima } from '../../../lib/synclab/letture.js';
import { incassiPerGiorno, canaliDigitali, quadro, totale, varPct } from '../lib/incassi.js';

const r = Router();
const oggiRoma = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const piu = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

r.get('/', ah(async (req, res) => {
  const oggi = oggiRoma();
  const per = periodoProfilo({ periodo: req.query.periodo || oggi.slice(0, 7), da: req.query.da || null, a: req.query.a || null, oggi });
  if (per.a > oggi && per.da <= oggi) { per.a = oggi; per.prec = { da: annoPrima(per.da), a: annoPrima(oggi) }; per.troncato = true; }
  const siteId = req.query.site_id ? Number(req.query.site_id) : null;
  // periodo immediatamente precedente, della stessa durata: la rete è nata nel 2026, l'anno prima spesso non c'è
  const giorni = Math.round((new Date(per.a) - new Date(per.da)) / 86400000) + 1;
  const prima = { da: piu(per.da, -giorni), a: piu(per.da, -1) };
  const [cur, pr, ap] = await Promise.all([incassiPerGiorno({ da: per.da, a: per.a, siteId }), incassiPerGiorno({ da: prima.da, a: prima.a, siteId }), incassiPerGiorno({ da: per.prec.da, a: per.prec.a, siteId })]);
  const sedi = await many(`SELECT id, code, name, kind, city FROM sites_v WHERE active AND in_network ${siteId ? 'AND id = $1' : ''} ORDER BY sort_order, name`, siteId ? [siteId] : []);
  const q = quadro({ rows: cur.rows, prima: pr.rows, annoPrima: ap.rows, sedi });

  // ultimi 13 mesi (fino al mese del periodo)
  const fine = per.a; const inizio = `${piu(`${fine.slice(0, 7)}-01`, -366).slice(0, 7)}-01`;
  const lungo = await incassiPerGiorno({ da: inizio, a: fine, siteId });
  const mesi = new Map(); for (const x of lungo.rows) { const k = x.giorno.slice(0, 7); if (!mesi.has(k)) mesi.set(k, []); mesi.get(k).push(x); }
  const mensile = [...mesi].sort((a, b) => a[0].localeCompare(b[0])).map(([mese, rr]) => { const t = totale(rr); return { mese, netto: t.netto, incassi: t.incassi, giorni: t.giorni, rendiconti: t.rendiconti, media_giorno: t.media_giorno, sedi: new Set(rr.map((x) => x.site_id)).size }; });

  // TuoTempo accanto: prima disponibilità (mediana dell'ultimo giorno) e prestazioni prenotabili per sede
  const tt = await one('SELECT max(data) AS d FROM tuotempo_attivita').catch(() => null);
  const ttSede = tt?.d ? await many(`SELECT site_id, count(*)::int AS prestazioni, percentile_cont(0.5) WITHIN GROUP (ORDER BY giorni_attesa) AS mediana FROM tuotempo_attivita WHERE data = $1 AND site_id IS NOT NULL GROUP BY 1`, [tt.d]).catch(() => []) : [];
  const ttMap = new Map(ttSede.map((x) => [x.site_id, x]));
  const ttRete = tt?.d ? await one('SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY giorni_attesa) AS mediana, count(*)::int AS prestazioni FROM tuotempo_attivita WHERE data = $1', [tt.d]).catch(() => null) : null;
  const r1 = (x) => (x == null ? null : Math.round(Number(x) * 10) / 10);

  // budget di sede, solo quando il periodo è un mese intero di calendario
  const mese = per.tipo === 'mese' ? per.da.slice(0, 7) : null;
  // mese in corso: budget pro rata sui giorni di calendario trascorsi (dichiarato in pagina)
  const giorniMese = mese ? new Date(Date.UTC(Number(mese.slice(0, 4)), Number(mese.slice(5, 7)), 0)).getUTCDate() : null;
  const quotaMese = mese && per.troncato ? Math.min(1, giorni / giorniMese) : 1;
  const bud = mese ? await many('SELECT site_id, amount FROM budgets WHERE year = $1 AND month = $2 AND site_id IS NOT NULL AND line_id IS NULL', [Number(mese.slice(0, 4)), Number(mese.slice(5, 7))]) : [];
  const budMap = new Map(bud.map((b) => [b.site_id, Math.round(Number(b.amount) * quotaMese)]));
  const per_sede = q.per_sede.map((s) => { const b = budMap.get(s.site_id) ?? null; const t = ttMap.get(s.site_id);
    return { ...s, budget: b, var_budget: b ? varPct(s.netto, b) : null, tt_attesa: r1(t?.mediana), tt_prestazioni: t?.prestazioni ?? null }; });
  const budTot = bud.length ? Math.round(bud.reduce((a, b) => a + Number(b.amount), 0) * quotaMese) : null;

  res.json({
    periodo: { ...per, prima }, oggi, site_id: siteId, disponibile: cur.ok, nota: cur.nota,
    fonte: 'Cash Management: rendiconti di cassa chiusi (contanti da versare + POS + bonifici), al netto dei bolli',
    totale: { ...q.totale, budget: budTot, var_budget: budTot ? varPct(q.totale.netto, budTot) : null }, prima: q.prima, anno_prima: q.anno_prima,
    per_sede, giornaliero: q.giornaliero, settimana: q.settimana, mensile, sedi_senza_rendiconti: q.sedi_senza_rendiconti,
    canali: await canaliDigitali({ da: per.da, a: per.a, siteId }),
    tuotempo: { ultimo_giorno: tt?.d || null, attesa_mediana: r1(ttRete?.mediana), prestazioni: ttRete?.prestazioni || 0,
      nota: 'TuoTempo dà la prima disponibilità e le prestazioni prenotabili; il numero delle prenotazioni non c\'è: Docplanner non ha aperto le API (Fase 2)' },
    budget_mese: mese, budget_pro_rata: quotaMese < 1 ? Math.round(quotaMese * 1000) / 10 : null,
    limiti: ['Sono incassi, non produzione: una prestazione pagata in un giorno diverso da quello di erogazione cade nel giorno del pagamento.',
      'Cash Management dà sede, giorno e forma di pagamento: non la prestazione né il cliente. Prestazioni vendute, clienti, scontrino medio e margine restano vuoti finché non arrivano le vendite del gestionale.',
      'I bolli si tolgono dove il rendiconto li riporta; dove non sono noti l\'incasso resta lordo dei bolli.'],
  });
}));

export default r;

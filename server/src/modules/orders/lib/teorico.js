// Consumo teorico dagli esami (v0.99.78, CEO 14/12/2026): "proponi un consumo teorico mensile sulla base degli esami e dei consumi
// standard e segnala differenze rispetto alla giacenza inserita".
//  - consumo standard: la correlazione tra esame e materiale (exam_mappings.qty_per_exam, pezzi per esame);
//  - consumo teorico del mese = somma (esami del mese × pezzi per esame) / pezzi per confezione dell'articolo;
//  - consumo effettivo = quanto esce dal registro nel mese (scarichi e confezioni trovate in meno all'inventario);
//  - giacenza attesa = giacenza dell'inventario precedente + entrate del mese - consumo teorico; si confronta con la giacenza inserita.
import { many } from '../db.js';
import { bad, todayRome } from './util.js';

/**
 * Regola pura del segnale. teorico ed effettivo in confezioni; attesa e inserita giacenze (null se manca un inventario).
 * Soglia: almeno 1 confezione e almeno il 25% del teorico.
 */
export function segnaleTeorico({ teorico, effettivo, attesa = null, inserita = null }) {
  const soglia = Math.max(1, teorico * 0.25); const out = [];
  if (attesa != null && inserita != null) {
    const d = Math.round((inserita - attesa) * 10) / 10;
    if (d <= -soglia) out.push({ tipo: 'MANCA', testo: `in giacenza ${inserita}, attese ${Math.round(attesa * 10) / 10}: mancano ${Math.abs(d)} confezioni rispetto agli esami eseguiti` });
    else if (d >= soglia) out.push({ tipo: 'AVANZA', testo: `in giacenza ${inserita}, attese ${Math.round(attesa * 10) / 10}: ${d} confezioni in più rispetto agli esami eseguiti` });
  } else {
    const d = Math.round((effettivo - teorico) * 10) / 10;
    if (d >= soglia) out.push({ tipo: 'CONSUMO_ALTO', testo: `consumate ${effettivo}, teoriche ${Math.round(teorico * 10) / 10}: ${d} in più` });
    else if (d <= -soglia && teorico >= 1) out.push({ tipo: 'CONSUMO_BASSO', testo: `consumate ${effettivo}, teoriche ${Math.round(teorico * 10) / 10}: ${Math.abs(d)} in meno (scarichi o inventario mancanti)` });
  }
  return out;
}

const SQL = `
WITH teo AS (
  SELECT p.struttura_id, m.article_id, sum(p.qty * m.qty_per_exam)::float AS pezzi, sum(p.qty)::int AS esami
    FROM production p JOIN exam_mappings m ON m.exam_code = p.exam_code AND m.active WHERE p.month = $1::date AND ($2::int IS NULL OR p.struttura_id = $2) GROUP BY p.struttura_id, m.article_id
), mov AS (
  SELECT l.struttura_id, l.article_id,
         -sum(l.qty) FILTER (WHERE l.tipo = 'CONSUMO' OR (l.tipo = 'RETTIFICA' AND l.qty < 0))::float AS effettivo,
         sum(l.qty) FILTER (WHERE l.tipo IN ('ENTRATA', 'INIZIALE') OR (l.tipo = 'RETTIFICA' AND l.qty > 0))::float AS entrate
    FROM stock_ledger l WHERE l.kind = 'SEDE' AND l.at >= ($1::date::timestamp AT TIME ZONE 'Europe/Rome') AND l.at < (($1::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Rome')
     AND ($2::int IS NULL OR l.struttura_id = $2) GROUP BY l.struttura_id, l.article_id
), conta AS (
  SELECT c.struttura_id, cl.article_id, cl.counted_qty, c.month FROM stock_counts c JOIN stock_count_lines cl ON cl.count_id = c.id
   WHERE c.status IN ('BOZZA', 'CONFERMATO') AND c.month IN ($1::date, ($1::date - interval '1 month')::date)
)
SELECT k.struttura_id, s.name AS struttura, a.id AS article_id, a.code, a.name, (a.pack_size * coalesce(a.unit_pieces, 1))::int AS pezzi_confezione,
       coalesce(t.pezzi, 0) AS pezzi, coalesce(t.esami, 0) AS esami, coalesce(mv.effettivo, 0) AS effettivo, coalesce(mv.entrate, 0) AS entrate,
       (SELECT counted_qty FROM conta c WHERE c.struttura_id = k.struttura_id AND c.article_id = k.article_id AND c.month = ($1::date - interval '1 month')::date) AS conta_prima,
       (SELECT counted_qty FROM conta c WHERE c.struttura_id = k.struttura_id AND c.article_id = k.article_id AND c.month = $1::date) AS conta_mese
  FROM (SELECT struttura_id, article_id FROM teo UNION SELECT struttura_id, article_id FROM mov WHERE effettivo > 0) k
  JOIN strutture_v s ON s.id = k.struttura_id JOIN articles a ON a.id = k.article_id
  LEFT JOIN teo t ON t.struttura_id = k.struttura_id AND t.article_id = k.article_id LEFT JOIN mov mv ON mv.struttura_id = k.struttura_id AND mv.article_id = k.article_id
 ORDER BY s.name, a.name`;

export async function consumoTeorico({ mese = null, struttura_id = null } = {}) {
  let m = mese;
  if (!m) { const d = new Date(`${todayRome().slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); m = d.toISOString().slice(0, 7); }   // predefinito: l'ultimo mese concluso
  if (!/^\d{4}-\d{2}$/.test(m)) throw bad('Mese non valido');
  const rows = await many(SQL, [`${m}-01`, struttura_id || null]);
  const r1 = (n) => Math.round(n * 10) / 10;
  const righe = rows.map((x) => {
    const teorico = r1(x.pezzi / Math.max(1, x.pezzi_confezione));
    const attesa = x.conta_prima != null ? r1(Number(x.conta_prima) + x.entrate - teorico) : null;
    const inserita = x.conta_mese != null ? Number(x.conta_mese) : null;
    return { ...x, teorico, effettivo: r1(x.effettivo), differenza: r1(x.effettivo - teorico), giacenza_attesa: attesa, giacenza_inserita: inserita,
      differenza_giacenza: attesa != null && inserita != null ? r1(inserita - attesa) : null, senza_correlazione: x.esami === 0,
      segnali: x.esami === 0 ? [] : segnaleTeorico({ teorico, effettivo: x.effettivo, attesa, inserita }) };
  });
  return { mese: m, righe, totali: { teorico: r1(righe.reduce((s, x) => s + x.teorico, 0)), effettivo: r1(righe.reduce((s, x) => s + x.effettivo, 0)), segnali: righe.reduce((s, x) => s + x.segnali.length, 0),
    senza_correlazione: righe.filter((x) => x.senza_correlazione).length, sedi_senza_produzione: (await many(`SELECT s.name FROM strutture_v s WHERE s.active AND s.configured AND s.kind = 'SEDE' AND NOT EXISTS (SELECT 1 FROM production p WHERE p.struttura_id = s.id AND p.month = $1::date) ORDER BY s.name`, [`${m}-01`])).map((x) => x.name) } };
}

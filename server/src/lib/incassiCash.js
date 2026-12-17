// Regola unica degli incassi di Cash Management (v0.99.87, CEO 17/12/2026: "Per ora da Cash Management e TuoTempo, che sono già nella
// Suite"). La usano Finance (Conto economico) e Retail (Incassi B2C): un rendiconto conta da CLOSED in poi; l'incasso è contanti da versare
// + POS + bonifici; i bolli (2 euro sulle fatture esenti sopra soglia) sono incassati ma non sono ricavo e si tolgono quando sono noti.
import { getModuleState, moduleDb } from './modules.js';

export const STATI_INCASSO = ['CLOSED', 'PROCESSED', 'PICKED_UP', 'VERIFIED', 'DEPOSITED'];
export const STATI_INCASSO_SQL = `(${STATI_INCASSO.map((s) => `'${s}'`).join(',')})`;
export const IMPORTO_INCASSO_SQL = 'pos_total + cash_to_deposit + transfer_total';

export async function cashAttivo() {
  const st = await getModuleState('cash').catch(() => null);
  return Boolean(st && st.mode === 'LIVE' && st.schema_ready);
}

/** Incassi per sede e giorno nel periodo (rendiconti da CLOSED in poi, più casse dello stesso giorno sommate). { ok, nota, rows } */
export async function incassiPerGiorno({ da, a, siteId = null }) {
  if (!(await cashAttivo())) return { ok: false, nota: 'Cash Management: modulo non attivo (LIVE) nella Suite', rows: [] };
  try {
    const rows = await moduleDb('cash').many(`SELECT site_id, to_char(report_date, 'YYYY-MM-DD') AS giorno, count(*)::int AS rendiconti,
        coalesce(sum(cash_to_deposit), 0) AS contanti, coalesce(sum(pos_total), 0) AS pos, coalesce(sum(transfer_total), 0) AS bonifici,
        coalesce(sum(${IMPORTO_INCASSO_SQL}), 0) AS incassi, coalesce(sum(stamps_total), 0) AS bolli, count(*) FILTER (WHERE stamps_total IS NULL)::int AS senza_bolli
      FROM cash_reports WHERE report_date BETWEEN $1::date AND $2::date AND status IN ${STATI_INCASSO_SQL} ${siteId ? 'AND site_id = $3' : ''}
     GROUP BY 1, 2 ORDER BY 2, 1`, siteId ? [da, a, siteId] : [da, a]);
    return { ok: true, nota: null, rows: rows.map((r) => ({ ...r, contanti: Number(r.contanti), pos: Number(r.pos), bonifici: Number(r.bonifici), incassi: Number(r.incassi), bolli: Number(r.bolli) })) };
  } catch (e) { return { ok: false, nota: `Cash Management: lettura non riuscita (${e.message})`, rows: [] }; }
}

/** Incassi dai canali digitali registrati in Cash (pagamenti online): per canale nel periodo. */
export async function canaliDigitali({ da, a, siteId = null }) {
  if (!(await cashAttivo())) return [];
  try {
    const rows = await moduleDb('cash').many(`SELECT channel AS canale, count(*)::int AS movimenti, coalesce(sum(gross_amount), 0) AS lordo, count(DISTINCT site_id)::int AS sedi
      FROM channel_revenues WHERE rev_date BETWEEN $1::date AND $2::date ${siteId ? 'AND site_id = $3' : ''} GROUP BY 1 ORDER BY 3 DESC`, siteId ? [da, a, siteId] : [da, a]);
    return rows.map((r) => ({ ...r, lordo: Number(r.lordo) }));
  } catch { return []; }
}

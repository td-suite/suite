// Dati fiscali dell'incarico libero professionale (v0.99.45, CEO 01/12/2026): regime, cassa previdenziale, IVA e ritenuta d'acconto
// si impostano una volta sola sul contratto in Gestione del Personale; i rendiconti di Room li leggono da qui.
//
// La cassa previdenziale NON è una ritenuta: si somma al compenso. Cambia però la base della ritenuta d'acconto:
//  - cassa professionale (ENPAPI, ENPAB, ENPAP, altre casse di categoria): il contributo integrativo si aggiunge al compenso, entra
//    nella base IVA ma NON nella base della ritenuta (la ritenuta si calcola sul solo compenso);
//  - rivalsa INPS gestione separata (4%): è parte del compenso, entra nella base IVA E nella base della ritenuta.
// File puro, copiato tale e quale in web/src/modules/contracts/fiscaleLp.js.

export const REGIMI = { FORFETTARIO: 'Forfettario (senza IVA e senza ritenuta)', ORDINARIO: 'Ordinario (ritenuta d\'acconto; IVA se dovuta)' };

/** Casse: percentuale abituale in fattura e tipo (PROFESSIONALE = fuori dalla base della ritenuta; RIVALSA_INPS = dentro). */
export const CASSE = {
  NESSUNA: { nome: 'Nessuna', label: 'Nessun contributo in fattura', pct: 0, tipo: null },
  ENPAPI: { nome: 'ENPAPI', label: 'ENPAPI (infermieri) · contributo integrativo 4%', pct: 4, tipo: 'PROFESSIONALE' },
  ENPAB: { nome: 'ENPAB', label: 'ENPAB (biologi) · contributo integrativo 4%', pct: 4, tipo: 'PROFESSIONALE' },
  ENPAP: { nome: 'ENPAP', label: 'ENPAP (psicologi) · contributo integrativo 2%', pct: 2, tipo: 'PROFESSIONALE' },
  ENPAM: { nome: 'ENPAM', label: 'ENPAM (medici e odontoiatri) · nessun contributo in fattura', pct: 0, tipo: null },
  INPS_GS: { nome: 'INPS gestione separata', label: 'INPS gestione separata · rivalsa 4%', pct: 4, tipo: 'RIVALSA_INPS' },
  ALTRA: { nome: 'Altra cassa professionale', label: 'Altra cassa professionale · percentuale da indicare', pct: null, tipo: 'PROFESSIONALE' },
};
export const CODICI_CASSA = Object.keys(CASSE);
const n = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;

/**
 * Dati fiscali del contratto → forma usata dai calcoli, oppure null se sul contratto non è impostato nulla.
 * Ingresso: { tax_regime, pension_fund, pension_percent, vat_percent, withholding_percent } (colonne di lp_contracts).
 */
export function fiscaleDaContratto(lp) {
  if (!lp) return null;
  const regime = REGIMI[lp.tax_regime] ? lp.tax_regime : null;
  const codice = CASSE[lp.pension_fund] ? lp.pension_fund : null;
  const pct = n(lp.pension_percent), iva = n(lp.vat_percent), rit = n(lp.withholding_percent);
  if (!regime && !codice && pct == null && iva == null && rit == null) return null;
  const cassa = codice ? CASSE[codice] : null;
  const cassaPct = cassa && cassa.tipo == null ? 0 : (pct != null ? pct : (cassa?.pct ?? 0));
  return { regime, cassaCodice: codice, cassaNome: cassa ? cassa.nome : null, cassaTipo: cassaPct > 0 ? (cassa?.tipo || null) : null, cassaPct,
    ivaPct: regime === 'FORFETTARIO' ? 0 : (iva ?? 0), ritPct: regime === 'FORFETTARIO' ? 0 : (rit ?? 0) };
}

/**
 * Oneri della fattura dal compenso. cassaTipo: 'PROFESSIONALE' → ritenuta sul solo compenso; 'RIVALSA_INPS' → ritenuta su compenso + cassa.
 * Senza tipo (schede di Room non ancora collegate a un contratto) resta la regola precedente: ritenuta su compenso + cassa.
 */
export function calcolaOneri(compenso, { cassaPct = 0, cassaTipo = null, ivaPct = 0, ritPct = 0 } = {}) {
  const c = r2(compenso || 0);
  const cassa = r2(c * (Number(cassaPct) || 0) / 100);
  const imponibile = r2(c + cassa);                       // base IVA: la cassa c'è sempre
  const baseRitenuta = cassaTipo === 'PROFESSIONALE' ? c : imponibile;
  const iva = r2(imponibile * (Number(ivaPct) || 0) / 100);
  const ritenuta = r2(baseRitenuta * (Number(ritPct) || 0) / 100);
  const totaleFattura = r2(imponibile + iva);
  return { compenso: c, cassa, imponibile, iva, baseRitenuta, ritenuta, totaleFattura, netto: r2(totaleFattura - ritenuta) };
}

/** Avvisi (non bloccanti) sui dati fiscali del contratto: valori che di solito sono un errore di compilazione. */
export function avvisiFiscali(lp) {
  const out = []; if (!lp) return out;
  const pct = n(lp.pension_percent), iva = n(lp.vat_percent), rit = n(lp.withholding_percent); const cassa = CASSE[lp.pension_fund] || null;
  if (rit != null && rit !== 0 && rit !== 20) out.push(`Ritenuta d'acconto al ${rit}%: di norma è 20% (ordinario) oppure 0. Se è il contributo della cassa, va nel campo della cassa previdenziale.`);
  if (lp.tax_regime === 'FORFETTARIO' && ((iva || 0) > 0 || (rit || 0) > 0)) out.push('Regime forfettario: niente IVA e niente ritenuta d\'acconto; i valori indicati vengono ignorati.');
  if (lp.tax_regime === 'ORDINARIO' && (rit == null || rit === 0)) out.push('Regime ordinario senza ritenuta d\'acconto: di norma la ritenuta è del 20%.');
  if (cassa && cassa.tipo == null && (pct || 0) > 0) out.push(`${cassa.nome}: non è previsto un contributo in fattura; la percentuale indicata viene ignorata.`);
  if (cassa && cassa.pct != null && cassa.tipo && pct != null && pct !== cassa.pct) out.push(`${cassa.nome}: la percentuale abituale è ${cassa.pct}%, sul contratto è indicato ${pct}%.`);
  if (lp.pension_fund === 'ALTRA' && pct == null) out.push('Altra cassa professionale: indica la percentuale del contributo.');
  if (!cassa && (pct || 0) > 0) out.push('Percentuale della cassa indicata senza il tipo di cassa: scegli la cassa, da cui dipende la base della ritenuta.');
  return out;
}

/** Etichetta della riga "cassa" nei rendiconti. */
export const etichettaCassa = ({ cassaTipo, cassaNome, cassaPct } = {}) => (cassaTipo === 'RIVALSA_INPS' ? `Rivalsa INPS gestione separata ${cassaPct}%` : `Cassa previdenziale${cassaNome && cassaNome !== 'Altra cassa professionale' ? ` ${cassaNome}` : ''} ${cassaPct}%`);

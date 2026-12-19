// Finance Management · Conti e tesoreria (v0.99.90, CEO 19/12/2026). Tre cose:
//  1. riconciliazione attiva: ogni movimento contabilizzato del conto è CHIUSO (spiegato da un documento della Suite o classificato a
//     mano), PROPOSTO (la Suite suggerisce una spiegazione da confermare) o APERTO (lavoro da fare);
//  2. previsione di cassa a 13 settimane: saldo di oggi, più le entrate attese, meno gli impegni noti;
//  3. impegni: tutto ciò che è da pagare, da ogni widget, in un elenco solo.
// La prima parte del file è fatta di regole pure (provate senza database).
import { many, one } from '../db.js';
import { moduleDb } from '../../../lib/modules.js';
import { leggi, impostazioniControllo, apertureSedi } from './controlloData.js';
import { abbinaUscite } from './quadratura.js';
import { buildEvents, parseDate, toIso } from './schedule.js';
import { loadScheduleData } from './scheduleData.js';
import { todayRome } from './util.js';
import * as CE from './contoEconomico.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const CATEGORIE = {
  ISTANZA: { label: 'Pagamento autorizzato (istanza)', segno: -1 }, SCADENZA: { label: 'Affitto o utenza', segno: -1 }, FORNITORE: { label: 'Fornitore', segno: -1 },
  STIPENDI: { label: 'Stipendi', segno: -1 }, COMPENSI_LP: { label: 'Compensi a professionisti', segno: -1 }, IMPOSTE: { label: 'Imposte e contributi (F24, INPS, INAIL)', segno: -1 },
  FINANZIAMENTO: { label: 'Finanziamenti, mutui, leasing', segno: 0 }, COMMISSIONI: { label: 'Commissioni e spese bancarie', segno: -1 }, GIROCONTO: { label: 'Giroconto tra conti propri', segno: 0 },
  INCASSO_POS: { label: 'Accredito POS', segno: 1 }, INCASSO_CASSA: { label: 'Versamento di cassa', segno: 1 }, INCASSO_CLIENTI: { label: 'Incasso da clienti', segno: 1 },
  SOCI: { label: 'Soci e capitale', segno: 0 }, ALTRO: { label: 'Altro', segno: 0 },
};
const REGOLE = [
  ['STIPENDI', /\b(stipend|emolument|salari|retribuzion|cedolin)/i], ['IMPOSTE', /\b(f24|agenzia (delle )?entrate|inps|inail|erario|tribut|iva trimestr)/i],
  ['COMMISSIONI', /\b(commission|canone (conto|mensile|pos)|imposta di bollo|spese (tenuta|invio|incasso)|competenze)/i],
  ['INCASSO_POS', /\b(pos|nexi|worldline|sumup|accredito (carte|pos)|pagobancomat|incasso carte)/i], ['INCASSO_CASSA', /\b(versamento|mondialpol|contant|cassa continua)/i],
  ['GIROCONTO', /\b(giroconto|girofond|giro fondi)/i], ['FINANZIAMENTO', /\b(mutuo|finanziamento|leasing|rata n)/i],
];
/** Pura: categoria suggerita dal testo del movimento (causale e controparte), nel verso giusto. null se nulla di riconoscibile. */
export function categoriaDaTesto(mov) {
  const t = `${mov.causale || ''} ${mov.controparte || ''}`; const entra = Number(mov.importo) > 0;
  for (const [k, re] of REGOLE) { if (!re.test(t)) continue; const s = CATEGORIE[k].segno; if (s === 0 || (s > 0) === entra) return k; }
  return null;
}
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(srl|spa|sas|snc|s r l|s p a|societa|studio|dott|dr)\b/g, ' ').replace(/\s+/g, ' ').trim();
/** Pura: quanto il nome della controparte contiene le parole del nome cercato (0..1). */
export function somiglia(nome, controparte) {
  const a = norm(nome).split(' ').filter((x) => x.length > 2); const b = ` ${norm(controparte)} `;
  if (!a.length) return 0;
  return a.filter((x) => b.includes(` ${x} `)).length / a.length;
}
const giorni = (a, b) => Math.round((parseDate(String(b).slice(0, 10)) - parseDate(String(a).slice(0, 10))) / 86400000);
/**
 * Pura: per ogni uscita, la fattura del fornitore che la spiega: stesso totale, fornitore riconoscibile nella controparte (o candidato
 * unico), pagamento tra 60 giorni prima e 120 dopo la data della fattura. Una fattura chiude un solo movimento.
 */
export function abbinaFornitori(uscite, fatture) {
  const coppie = [];
  for (const f of fatture) for (const u of uscite) {
    if (r2(u.importo) !== r2(f.total)) continue;
    const g = giorni(f.invoice_date, u.data); if (g < -60 || g > 120) continue;
    const s = somiglia(f.supplier, u.controparte);
    coppie.push({ fattura: f.id, uscita: u.id, p: s >= 0.6 ? 90 : 40, per: s >= 0.6 ? 'importo e nome del fornitore' : 'solo importo', distanza: Math.abs(g) });
  }
  const nF = new Map(), nU = new Map();
  for (const c of coppie) { nF.set(c.fattura, (nF.get(c.fattura) || 0) + 1); nU.set(c.uscita, (nU.get(c.uscita) || 0) + 1); }
  const valide = coppie.filter((c) => c.p > 40 || (nF.get(c.fattura) === 1 && nU.get(c.uscita) === 1)).sort((a, b) => b.p - a.p || a.distanza - b.distanza);
  const usF = new Set(), usU = new Set(), out = [];
  for (const c of valide) { if (usF.has(c.fattura) || usU.has(c.uscita)) continue; usF.add(c.fattura); usU.add(c.uscita); out.push(c); }
  return out;
}
/** Pura: versamenti di cassa (distinte accreditate o ritirate) contro le entrate: stesso importo entro 10 giorni dal versamento. */
export function abbinaVersamenti(entrate, versamenti) {
  const out = []; const usati = new Set();
  for (const v of versamenti) {
    const c = entrate.filter((e) => !usati.has(e.id) && r2(e.importo) === r2(v.importo) && giorni(v.data, e.data) >= 0 && giorni(v.data, e.data) <= 10).sort((a, b) => giorni(v.data, a.data) - giorni(v.data, b.data))[0];
    if (c) { usati.add(c.id); out.push({ versamento: v.id, entrata: c.id, numero: v.numero }); }
  }
  return out;
}
/**
 * Pura: stato di un movimento dalle spiegazioni disponibili. Ordine: chiusura registrata, documenti della Suite che lo chiudono con
 * certezza (scadenza verificata, incasso abbinato dal Recupero Crediti, istanza per IBAN o CRO), proposte da confermare, testo.
 */
export function statoMovimento(m, { recon, scadenza, credito, istanza, fornitore, versamento }) {
  const base = { id: m.id, data: m.data, importo: Number(m.importo), controparte: m.controparte, causale: m.causale, iban: m.iban };
  if (recon) return { ...base, stato: 'CHIUSO', come: 'MANUALE', categoria: recon.categoria, site_id: recon.site_id, rif_tipo: recon.rif_tipo, rif_id: recon.rif_id, nota: recon.nota, da: recon.user_name, il: recon.at };
  if (scadenza) return { ...base, stato: 'CHIUSO', come: 'AUTOMATICO', categoria: 'SCADENZA', rif_tipo: 'SCADENZA', rif_id: scadenza.event_key, site_id: scadenza.site_id, nota: 'scadenza verificata sul conto' };
  // v0.99.91: il Recupero Crediti è l'unico posto in cui un'entrata si abbina alle fatture dei clienti; ciò che lì è stato qualificato
  // "non è una fattura cliente" (POS, giroconto, rimborso...) qui è chiuso con la stessa spiegazione
  if (credito && credito.stato === 'IGNORATO') return { ...base, stato: 'CHIUSO', come: 'AUTOMATICO', categoria: categoriaDaTesto({ importo: m.importo, causale: `${credito.nota || ''} ${m.causale || ''}`, controparte: m.controparte }) || 'ALTRO', rif_tipo: 'CREDITI', rif_id: String(m.id), nota: `qualificato nel Recupero Crediti: ${credito.nota || 'non è una fattura cliente'}` };
  if (credito && credito.stato === 'ABBINATO') return { ...base, stato: 'CHIUSO', come: 'AUTOMATICO', categoria: 'INCASSO_CLIENTI', rif_tipo: 'INCASSO_CLIENTE', rif_id: String(credito.organization_id || ''), nota: `incasso abbinato dal Recupero Crediti${credito.cliente ? `: ${credito.cliente}` : ''}` };
  if (istanza && istanza.p >= 95) return { ...base, stato: 'CHIUSO', come: 'AUTOMATICO', categoria: 'ISTANZA', rif_tipo: 'ISTANZA', rif_id: String(istanza.istanza), site_id: istanza.site_id ?? null, nota: `${istanza.protocol || `istanza n. ${istanza.istanza}`}: ${istanza.per}` };
  const proposte = [];
  if (istanza) proposte.push({ categoria: 'ISTANZA', rif_tipo: 'ISTANZA', rif_id: String(istanza.istanza), site_id: istanza.site_id ?? null, per: `${istanza.protocol || `istanza n. ${istanza.istanza}`}: ${istanza.per}` });
  if (fornitore) proposte.push({ categoria: 'FORNITORE', rif_tipo: 'FATTURA_FORNITORE', rif_id: String(fornitore.fattura), per: `fattura ${fornitore.numero} di ${fornitore.supplier}: ${fornitore.per}` });
  if (versamento) proposte.push({ categoria: 'INCASSO_CASSA', rif_tipo: 'VERSAMENTO_CASSA', rif_id: String(versamento.versamento), per: `distinta di versamento ${versamento.numero}: stesso importo` });
  // la proposta di un incasso da cliente non si conferma qui: si abbina alle fatture nel Recupero Crediti (in_crediti)
  if (credito && credito.stato === 'PROPOSTO') proposte.unshift({ categoria: 'INCASSO_CLIENTI', rif_tipo: 'INCASSO_CLIENTE', rif_id: String(credito.organization_id || ''), in_crediti: true, per: `il Recupero Crediti propone le fatture${credito.cliente ? ` di ${credito.cliente}` : ''}: si conferma lì` });
  const t = categoriaDaTesto(m); if (t && !proposte.some((x) => x.categoria === t)) proposte.push({ categoria: t, rif_tipo: null, rif_id: null, per: 'dal testo della causale' });
  const inCrediti = Boolean(credito && Number(m.importo) > 0 && ['PROPOSTO', 'DA_ABBINARE'].includes(credito.stato));
  return proposte.length ? { ...base, stato: 'PROPOSTO', proposta: proposte[0], altre: proposte.slice(1), in_crediti: inCrediti } : { ...base, stato: 'APERTO', in_crediti: inCrediti };
}

// ---------------------------------------------------------------------------------------------------------------- lettura
const conti = () => many(`SELECT a.id, a.iban, a.name, a.saldo, a.saldo_at, a.last_sync_ok_at, a.last_error, c.aspsp_name, c.status, c.valid_until,
      (SELECT min(t.booking_date)::text FROM bank_transactions t WHERE t.iban = a.iban) AS primo, (SELECT max(t.booking_date)::text FROM bank_transactions t WHERE t.iban = a.iban) AS ultimo,
      (SELECT count(*)::int FROM bank_transactions t WHERE t.iban = a.iban AND t.stato = 'BOOK') AS movimenti
    FROM public.bank_accounts a JOIN public.bank_connections c ON c.id = a.connection_id WHERE a.attivo ORDER BY c.aspsp_name, a.iban`).catch(() => []);
export const mascheraIban = (i) => (i ? `${String(i).slice(0, 4)} … ${String(i).slice(-4)}` : '');

/** Riconciliazione del periodo: ogni movimento con il suo stato; totali per stato e per categoria. */
export async function riconciliazione({ da, a }) {
  const cc = await conti();
  const mov = await many(`SELECT t.id, t.iban, t.booking_date::text AS data, t.importo, t.controparte, t.controparte_iban, t.causale FROM public.bank_transactions t
      WHERE t.stato = 'BOOK' AND t.booking_date BETWEEN $1::date AND $2::date ORDER BY t.booking_date DESC, t.id DESC`, [da, a]).catch(() => []);
  const ids = mov.map((m) => m.id);
  const recon = new Map((ids.length ? await many('SELECT * FROM bank_recon WHERE bank_tx_id = ANY($1::bigint[])', [ids]) : []).map((x) => [String(x.bank_tx_id), x]));
  const scad = new Map((ids.length ? await many('SELECT bank_tx_id, event_key, site_id FROM schedule_done WHERE bank_tx_id = ANY($1::bigint[])', [ids]) : []).map((x) => [String(x.bank_tx_id), x]));
  const cre = await leggi('crediti', `SELECT m.bank_transaction_id, m.stato, m.organization_id, m.nota, o.name AS cliente FROM movimenti m LEFT JOIN public.organizations o ON o.id = m.organization_id WHERE m.bank_transaction_id = ANY($1::bigint[])`, [ids.length ? ids : [0]]);
  const credito = new Map(cre.rows.map((x) => [String(x.bank_transaction_id), x]));
  const uscite = mov.filter((m) => Number(m.importo) < 0).map((m) => ({ ...m, importo: -Number(m.importo) }));
  const entrate = mov.filter((m) => Number(m.importo) > 0).map((m) => ({ ...m, importo: Number(m.importo) }));
  const ist = await many(`SELECT r.id, r.protocol, r.status, r.amount, r.beneficiary_name, r.beneficiary_iban, r.purpose, r.executed_at::text AS executed_at, to_char(r.signed_at, 'YYYY-MM-DD') AS signed_at,
        r.request_date::text AS request_date, r.cro_trn, r.site_id FROM payment_requests r WHERE (r.status = 'ESEGUITA' AND r.executed_at BETWEEN $1::date - 10 AND $2::date + 10) OR r.status = 'FIRMATA'`, [da, a]);
  const istanza = new Map(abbinaUscite(uscite, ist).map((c) => { const i = ist.find((x) => x.id === c.istanza); return [String(c.uscita), { ...c, protocol: i.protocol, site_id: i.site_id }]; }));
  const fat = await leggi('orders', `SELECT i.id, i.number AS numero, i.invoice_date::text AS invoice_date, i.total, s.name AS supplier FROM supplier_invoices i JOIN suppliers s ON s.id = i.supplier_id
      WHERE i.status <> 'ANNULLATA' AND i.invoice_date BETWEEN $1::date - 120 AND $2::date + 60`, [da, a]);
  const fornitore = new Map(abbinaFornitori(uscite, fat.rows).map((c) => { const f = fat.rows.find((x) => x.id === c.fattura); return [String(c.uscita), { ...c, numero: f.numero, supplier: f.supplier }]; }));
  const ver = await leggi('cash', `SELECT id, number AS numero, coalesce(bank_date, deposit_date)::text AS data, coalesce(bank_amount, total_amount) AS importo FROM cash_deposits WHERE deposit_date BETWEEN $1::date - 15 AND $2::date`, [da, a]);
  const versamento = new Map(abbinaVersamenti(entrate, ver.rows).map((c) => [String(c.entrata), c]));
  const righe = mov.map((m) => { const k = String(m.id); return statoMovimento(m, { recon: recon.get(k), scadenza: scad.get(k), credito: credito.get(k), istanza: istanza.get(k), fornitore: fornitore.get(k), versamento: versamento.get(k) }); });
  const tot = (f) => { const x = righe.filter(f); return { n: x.length, entrate: r2(x.filter((y) => y.importo > 0).reduce((s, y) => s + y.importo, 0)), uscite: r2(-x.filter((y) => y.importo < 0).reduce((s, y) => s + y.importo, 0)) }; };
  const perCategoria = Object.keys(CATEGORIE).map((k) => ({ categoria: k, label: CATEGORIE[k].label, ...tot((y) => y.stato === 'CHIUSO' && y.categoria === k) })).filter((x) => x.n);
  return { periodo: { da, a }, conti: cc.map((c) => ({ ...c, iban: mascheraIban(c.iban), saldo: c.saldo == null ? null : Number(c.saldo) })),
    totali: { tutti: tot(() => true), chiusi: tot((y) => y.stato === 'CHIUSO'), proposti: tot((y) => y.stato === 'PROPOSTO'), aperti: tot((y) => y.stato === 'APERTO') },
    per_categoria: perCategoria, righe: righe.map((x) => ({ ...x, iban: mascheraIban(x.iban) })), categorie: Object.entries(CATEGORIE).map(([k, v]) => ({ chiave: k, ...v })),
    fonti: { crediti: cre.ok, ordini: fat.ok, cash: ver.ok },
    crediti: { attivo: cre.ok, da_abbinare: righe.filter((x) => x.in_crediti).length } };
}

/** Impegni: tutto ciò che è da pagare, da ogni widget, con la data attesa. [{ tipo, data, importo, stima, descrizione, site_id, link }] */
export async function impegni({ oggi = todayRome(), fino = null } = {}) {
  const a = fino || toIso(parseDate(oggi) + 100 * 86400000); const out = []; const fonti = {};
  const ist = await many(`SELECT r.id, r.protocol, r.status, r.amount, r.beneficiary_name, r.purpose, r.site_id, coalesce(r.value_date, r.request_date)::text AS data FROM payment_requests r WHERE r.status IN ('FIRMATA','IN_FIRMA')`).catch(() => []);
  for (const r of ist) out.push({ tipo: 'ISTANZA', data: r.data && r.data > oggi ? r.data : oggi, importo: Number(r.amount), stima: false, certo: r.status === 'FIRMATA', descrizione: `${r.protocol || `Istanza n. ${r.id}`} · ${r.beneficiary_name} · ${r.purpose}${r.status === 'FIRMATA' ? '' : ' (in firma)'}`, site_id: r.site_id, link: `/finance/istanze/${r.id}` });
  const data = await loadScheduleData(null);
  for (const e of buildEvents({ ...data, from: toIso(parseDate(oggi) - 60 * 86400000), to: a, today: oggi })) {
    if (e.done || e.amount == null || !['canone', 'registro', 'bolletta', 'istat'].includes(e.kind) || e.kind === 'istat') continue;
    out.push({ tipo: e.cat === 'AFFITTO' ? 'AFFITTO' : 'UTENZA', data: e.date < oggi ? oggi : e.date, scaduto: e.date < oggi, importo: Number(e.amount), stima: Boolean(e.estimate), descrizione: `${e.title}${e.desc ? ` · ${e.desc}` : ''}`, site_id: e.site_id, link: '/finance/scadenziario' });
  }
  const fat = await leggi('orders', `SELECT i.id, i.number, i.invoice_date::text AS invoice_date, coalesce(i.due_date, i.invoice_date + 30)::text AS scadenza, i.total, i.status, s.name AS supplier FROM supplier_invoices i JOIN suppliers s ON s.id = i.supplier_id
      WHERE i.status IN ('DA_RISCONTRARE','CONFORME','DIFFORME','APPROVATA') AND i.paid_at IS NULL`);
  fonti.fornitori = { disponibile: fat.ok, nota: fat.nota };
  for (const f of fat.rows) out.push({ tipo: 'FORNITORE', data: f.scadenza < oggi ? oggi : f.scadenza, scaduto: f.scadenza < oggi, importo: Number(f.total), stima: false, certo: f.status === 'APPROVATA', descrizione: `Fattura ${f.number} di ${f.supplier}${f.status === 'APPROVATA' ? ' · approvata al pagamento' : ' · da approvare in Ordini'}`, site_id: null, link: '/orders' });
  const lp = await leggi('room', `SELECT r.id, r.mese, r.importo, r.dettaglio, p.last_name, p.first_name, p.site_id FROM rendiconti r JOIN public.people p ON p.id = r.prof_id WHERE r.stato IN ('APPROVATO','INVIATO') AND r.mese >= to_char($1::date - 62, 'YYYY-MM')`, [oggi]);
  fonti.lp = { disponibile: lp.ok, nota: lp.nota };
  for (const r of lp.rows) {
    // il compenso del mese si paga il mese dopo, a fattura ricevuta: data attesa = fine del mese successivo
    const [y, m] = r.mese.split('-').map(Number); const scad = toIso(Date.UTC(y, m + 1, 0));
    if (scad < toIso(parseDate(oggi) - 20 * 86400000)) continue;
    const c = CE.costoRendiconto(r.dettaglio, r.importo, 'COSTO');
    out.push({ tipo: 'COMPENSI_LP', data: scad < oggi ? oggi : scad, importo: r2(c.quote.reduce((s, q) => s + q.importo, 0)), stima: true, descrizione: `${r.last_name} ${r.first_name} · rendiconto ${r.mese.slice(5)}/${r.mese.slice(0, 4)} approvato`, site_id: r.site_id, link: '/room' });
  }
  // stipendi: costo aziendale mensile dei dipendenti in forza (RAL × coefficiente / 12), al 27 di ogni mese; è una stima dell'uscita complessiva
  const imp = await impostazioniControllo();
  const dip = await leggi('contracts', `SELECT e.resource_id, coalesce(e.start_date, p.hired_at)::text AS inizio, least(e.end_date, p.terminated_at)::text AS fine, e.ral, e.ral_steps, e.cost_coefficient, coalesce(e.work_site_id, p.site_id) AS site_id
      FROM employments e JOIN public.people p ON p.id = e.resource_id WHERE p.status <> 'CANDIDATO'`);
  // v0.99.91: chi lavora in una sede non ancora attiva entra negli stipendi dal giorno in cui la sede parte
  const aperture = await apertureSedi(oggi);
  const forza = dip.rows.map((e) => { const ap = e.site_id == null ? null : aperture.get(e.site_id); return ap ? (ap.mai || !ap.dal ? null : { ...e, inizio: CE.dopo(e.inizio, ap.dal) }) : e; }).filter(Boolean);
  fonti.stipendi = { disponibile: dip.ok, nota: dip.nota };
  if (dip.ok) {
    for (let t = parseDate(`${oggi.slice(0, 7)}-01`), n = 0; n < 5; n++, t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + 1, 1)) {
      const mk = toIso(t).slice(0, 7); const giorno = `${mk}-27`; if (giorno < oggi || giorno > a) continue;
      const costi = forza.map((e) => CE.costoDipendenteMese(e, mk, imp.coefficiente).importo).filter((x) => x > 0); const tot = costi.reduce((s, x) => s + x, 0);
      if (tot) out.push({ tipo: 'STIPENDI', data: giorno, importo: r2(tot), stima: true, descrizione: `Stipendi e contributi di ${CE.MESI_LUNGHI[Number(mk.slice(5)) - 1]} (${costi.length} dipendenti in forza, costo aziendale)`, site_id: null, link: '/people' });
    }
  }
  return { oggi, fino: a, righe: out.filter((x) => x.data <= a).sort((x, y) => x.data.localeCompare(y.data) || y.importo - x.importo), fonti };
}

/** Pura: settimane di previsione dal saldo, dagli impegni e dalla media settimanale delle entrate. */
export function settimanePrevisione({ oggi, saldo, impegni: imp = [], entrataSettimanale = 0, settimane = 13 }) {
  const lun = (() => { const t = parseDate(oggi); const g = new Date(t).getUTCDay(); return t - ((g + 6) % 7) * 86400000; })();
  const out = []; let corrente = saldo == null ? null : r2(saldo);
  for (let i = 0; i < settimane; i++) {
    const da = toIso(lun + i * 7 * 86400000), a = toIso(lun + (i * 7 + 6) * 86400000);
    const righe = imp.filter((x) => x.data >= da && x.data <= a);
    const uscite = r2(righe.reduce((s, x) => s + x.importo, 0));
    // la prima settimana è già in corso: l'entrata attesa vale per i giorni che restano
    const quota = i === 0 ? Math.max(0, 7 - Math.round((parseDate(oggi) - lun) / 86400000)) / 7 : 1;
    const entrate = r2(entrataSettimanale * quota);
    if (corrente != null) corrente = r2(corrente + entrate - uscite);
    out.push({ n: i + 1, da, a, entrate, uscite, di_cui_stimate: r2(righe.filter((x) => x.stima).reduce((s, x) => s + x.importo, 0)), saldo_fine: corrente,
      per_tipo: Object.fromEntries(Object.entries(righe.reduce((m, x) => { m[x.tipo] = r2((m[x.tipo] || 0) + x.importo); return m; }, {}))), voci: righe.length });
  }
  const minimo = out.filter((x) => x.saldo_fine != null).sort((x, y) => x.saldo_fine - y.saldo_fine)[0] || null;
  return { settimane: out, minimo: minimo && { settimana: minimo.n, da: minimo.da, saldo: minimo.saldo_fine }, sotto_zero: out.find((x) => x.saldo_fine != null && x.saldo_fine < 0)?.n || null };
}

export async function previsione({ settimane = 13 } = {}) {
  const oggi = todayRome(); const cc = await conti();
  const saldo = cc.length && cc.some((c) => c.saldo != null) ? r2(cc.reduce((s, c) => s + Number(c.saldo || 0), 0)) : null;
  const imp = await impegni({ oggi, fino: toIso(parseDate(oggi) + (settimane * 7 + 7) * 86400000) });
  // entrate attese: media settimanale delle entrate contabilizzate nelle ultime 8 settimane, senza giroconti, finanziamenti e soci
  const ent = await many(`SELECT t.id, t.importo, t.controparte, t.causale FROM public.bank_transactions t WHERE t.stato = 'BOOK' AND t.importo > 0 AND t.booking_date BETWEEN $1::date - 56 AND $1::date - 1`, [oggi]).catch(() => []);
  const esclusi = new Set((ent.length ? await many(`SELECT bank_tx_id FROM bank_recon WHERE bank_tx_id = ANY($1::bigint[]) AND categoria IN ('GIROCONTO','FINANZIAMENTO','SOCI')`, [ent.map((e) => e.id)]) : []).map((x) => String(x.bank_tx_id)));
  const buone = ent.filter((e) => !esclusi.has(String(e.id)) && !['GIROCONTO', 'FINANZIAMENTO'].includes(categoriaDaTesto(e)));
  const media = r2(buone.reduce((s, e) => s + Number(e.importo), 0) / 8);
  const p = settimanePrevisione({ oggi, saldo, impegni: imp.righe, entrataSettimanale: media, settimane });
  return { oggi, saldo, conti: cc.map((c) => ({ id: c.id, banca: c.aspsp_name, nome: c.name, iban: mascheraIban(c.iban), saldo: c.saldo == null ? null : Number(c.saldo), saldo_at: c.saldo_at, ultimo: c.ultimo, stato: c.status })),
    entrata_settimanale: media, entrate_base: { movimenti: buone.length, settimane: 8 }, ...p, impegni: imp.righe, fonti: imp.fonti,
    ipotesi: ['Saldo di partenza: somma dei saldi letti dalla banca.', 'Entrate attese: media settimanale delle entrate contabilizzate nelle ultime 8 settimane, senza giroconti e finanziamenti.',
      'Uscite: istanze da eseguire, affitti e utenze dello Scadenziario, fatture dei fornitori non pagate, compensi dei professionisti dai rendiconti approvati, stipendi e contributi come costo aziendale al 27 del mese.',
      'Imposte, rate di finanziamenti e spese non registrate nella Suite non ci sono.'] };
}

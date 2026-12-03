// Report mensile verso l'Organismo di Vigilanza (flusso informativo, v0.99.49). Per un mese AAAA-MM legge dagli altri moduli della
// Suite i dati essenziali e compone un documento DOCX/PDF: risultato (ricavi), costi, incassi e recupero crediti, audit, circolari,
// stato del SGI, integrazione delle target e operazioni straordinarie, nuovi clienti B2B, saturazione degli ambulatori per struttura,
// ordini ed evasione, valore di magazzino, non conformità per tipologia, ingressi e uscite del personale.
// Ogni sezione legge da sola e non blocca le altre: se un modulo non è attivo o la lettura fallisce, la sezione lo dichiara nel report
// ("dato non disponibile") invece di sparire. Nessun dato di pazienti.
import { moduleDb, getModuleState } from '../../../lib/modules.js';
import { many as coreMany } from '../../../db.js';
import { one } from '../db.js';
import { config } from '../config.js';
import { componiDocx, inPdf } from './docx.js';
import { itData, itDataOra, meseEsteso, MESI } from './core.js';

const r2 = (x) => Math.round((Number(x || 0) + Number.EPSILON) * 100) / 100;
export const eur = (v) => (v == null ? 'n.d.' : `${Number(v).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' })} €`);
const num = (v) => (v == null ? 'n.d.' : Number(v).toLocaleString('it-IT', { useGrouping: 'always' }));
const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toLocaleString('it-IT')}%` : 'n.d.');
const delta = (cur, prev) => (prev ? `${cur >= prev ? '+' : ''}${(Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10).toLocaleString('it-IT')}%` : 'n.d.');

/** Mese AAAA-MM → primo e ultimo giorno, e gli stessi del mese precedente. */
export function periodoMese(mk) {
  const [y, m] = mk.split('-').map(Number); const ult = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; const k = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}`;
  return { mk, da: `${mk}-01`, a: `${mk}-${String(ult(y, m)).padStart(2, '0')}`, prec: { mk: k(py, pm), da: `${k(py, pm)}-01`, a: `${k(py, pm)}-${String(ult(py, pm)).padStart(2, '0')}` } };
}
export const mesePrecedente = (oggiIso) => { const [y, m] = oggiIso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
export const validoMese = (mk) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(mk || ''));

const LETTORI = [
  ['risultato', 'Risultato: ricavi del mese', ['retail', 'crediti'], async (P, db) => {
    const out = { kpi: [], blocchi: [] };
    if (db.retail) {
      const W = `s.source <> 'DEMO' AND s.b2b_customer_id IS NULL`;
      const tot = async (da, a) => Number((await db.retail.one(`SELECT coalesce(sum(s.net_amount),0) AS v FROM sales s WHERE ${W} AND s.sale_date BETWEEN $1::date AND $2::date`, [da, a])).v);
      const cur = await tot(P.da, P.a), prev = await tot(P.prec.da, P.prec.a);
      const sedi = await db.retail.many(`SELECT coalesce(si.name, 'Senza sede') AS sede, sum(s.net_amount) AS v, count(*)::int AS n FROM sales s LEFT JOIN public.sites si ON si.id = s.site_id WHERE ${W} AND s.sale_date BETWEEN $1::date AND $2::date GROUP BY 1 ORDER BY v DESC`, [P.da, P.a]);
      out.kpi.push(['Ricavi B2C (accettazioni)', eur(cur)], ['Variazione sul mese precedente', delta(cur, prev)]);
      out.blocchi.push({ h2: 'Ricavi B2C per struttura' }, sedi.length ? { tabella: { head: ['Struttura', 'Prestazioni', 'Ricavi'], rows: [...sedi.map((s) => [s.sede, num(s.n), eur(s.v)]), ['Totale', num(sedi.reduce((t, s) => t + s.n, 0)), eur(cur)]], widths: [56, 18, 26] } } : { p: 'Nessuna vendita registrata nel mese.' });
    } else out.blocchi.push({ p: 'Ricavi B2C: modulo Retail non attivo.', italic: true });
    if (db.crediti) {
      const f = await db.crediti.many(`SELECT coalesce(linea, 'Non indicata') AS linea, count(*)::int AS n, sum(importo) AS v FROM fatture WHERE data BETWEEN $1::date AND $2::date AND stato <> 'ANNULLATA' GROUP BY 1 ORDER BY v DESC`, [P.da, P.a]);
      const tot = r2(f.reduce((t, x) => t + Number(x.v), 0));
      out.kpi.push(['Fatturato B2B (fatture emesse)', eur(tot)]);
      out.blocchi.push({ h2: 'Fatturato B2B per linea' }, f.length ? { tabella: { head: ['Linea', 'Fatture', 'Importo'], rows: [...f.map((x) => [x.linea, num(x.n), eur(x.v)]), ['Totale', num(f.reduce((t, x) => t + x.n, 0)), eur(tot)]], widths: [56, 18, 26] } } : { p: 'Nessuna fattura B2B emessa nel mese.' });
    } else out.blocchi.push({ p: 'Fatturato B2B: modulo Recupero crediti non attivo.', italic: true });
    return out;
  }],
  ['costi', 'Costi: pagamenti del mese', ['finance'], async (P, db) => {
    const e = await db.finance.one(`SELECT count(*)::int AS n, coalesce(sum(amount),0) AS v FROM payment_requests WHERE status = 'ESEGUITA' AND executed_at BETWEEN $1::date AND $2::date`, [P.da, P.a]);
    const ep = await db.finance.one(`SELECT coalesce(sum(amount),0) AS v FROM payment_requests WHERE status = 'ESEGUITA' AND executed_at BETWEEN $1::date AND $2::date`, [P.prec.da, P.prec.a]);
    const coda = await db.finance.many(`SELECT status, count(*)::int AS n, coalesce(sum(amount),0) AS v FROM payment_requests WHERE status IN ('IN_FIRMA','FIRMATA') GROUP BY status ORDER BY status`);
    return { kpi: [['Pagamenti eseguiti', eur(e.v)], ['Numero di pagamenti', num(e.n)], ['Variazione sul mese precedente', delta(Number(e.v), Number(ep.v))]],
      blocchi: [{ p: 'Uscite autorizzate ed eseguite tramite Finance Management nel mese. Il conto economico completo resta in Finance.' },
        coda.length ? { tabella: { head: ['Richieste ancora da chiudere', 'Numero', 'Importo'], rows: coda.map((c) => [c.status === 'IN_FIRMA' ? 'In firma' : 'Firmate, da eseguire', num(c.n), eur(c.v)]), widths: [56, 18, 26] } } : { p: 'Nessuna richiesta di pagamento in firma o da eseguire alla data del report.' }] };
  }],
  ['incassi', 'Incassi delle strutture', ['cash'], async (P, db) => {
    const S = `('CLOSED','PROCESSED','PICKED_UP','VERIFIED','DEPOSITED')`;
    const r = await db.cash.many(`SELECT s.name AS sede, count(*)::int AS n, sum(r.cash_to_deposit) AS contanti, sum(r.pos_total) AS pos, sum(r.transfer_total) AS bonifici FROM cash_reports r JOIN public.sites s ON s.id = r.site_id
      WHERE r.status IN ${S} AND r.report_date BETWEEN $1::date AND $2::date GROUP BY s.name ORDER BY sum(r.cash_to_deposit + r.pos_total + r.transfer_total) DESC`, [P.da, P.a]);
    const prev = Number((await db.cash.one(`SELECT coalesce(sum(cash_to_deposit + pos_total + transfer_total),0) AS v FROM cash_reports WHERE status IN ${S} AND report_date BETWEEN $1::date AND $2::date`, [P.prec.da, P.prec.a])).v);
    const t = (k) => r2(r.reduce((x, y) => x + Number(y[k] || 0), 0)); const tot = r2(t('contanti') + t('pos') + t('bonifici'));
    const bozze = (await db.cash.one(`SELECT count(*)::int AS n FROM cash_reports WHERE status = 'DRAFT' AND report_date BETWEEN $1::date AND $2::date`, [P.da, P.a])).n;
    return { kpi: [['Incassi rendicontati', eur(tot)], ['Variazione sul mese precedente', delta(tot, prev)], ['Rendiconti ancora in bozza', num(bozze)]],
      blocchi: [r.length ? { tabella: { head: ['Struttura', 'Rendiconti', 'Contanti', 'POS', 'Bonifici', 'Totale'], rows: [...r.map((x) => [x.sede, num(x.n), eur(x.contanti), eur(x.pos), eur(x.bonifici), eur(Number(x.contanti) + Number(x.pos) + Number(x.bonifici))]),
        ['Totale', num(r.reduce((x, y) => x + y.n, 0)), eur(t('contanti')), eur(t('pos')), eur(t('bonifici')), eur(tot)]], widths: [30, 12, 14, 14, 14, 16] } } : { p: 'Nessun rendiconto di cassa chiuso nel mese.' }] };
  }],
  ['crediti', 'Recupero crediti', ['crediti'], async (P, db) => {
    const sc = await db.crediti.one(`SELECT count(*)::int AS n, coalesce(sum(importo - coalesce(incassato,0)),0) AS v, count(DISTINCT organization_id)::int AS clienti FROM fatture WHERE stato IN ('APERTA','PARZIALE') AND scadenza <= $1::date`, [P.a]);
    const ap = await db.crediti.one(`SELECT coalesce(sum(importo - coalesce(incassato,0)),0) AS v FROM fatture WHERE stato IN ('APERTA','PARZIALE')`);
    const inc = await db.crediti.one(`SELECT count(*)::int AS n, coalesce(sum(importo),0) AS v FROM incassi WHERE stato = 'CONFERMATO' AND data BETWEEN $1::date AND $2::date`, [P.da, P.a]);
    const sol = await db.crediti.one(`SELECT count(*)::int AS n FROM comunicazioni WHERE stato IN ('INVIATA','REGISTRATA') AND (coalesce(inviata_at, creata_at) AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date`, [P.da, P.a]);
    const leg = await db.crediti.many(`SELECT stato, count(*)::int AS n, coalesce(sum(totale),0) AS v FROM pratiche_legali GROUP BY stato ORDER BY stato`);
    const top = await db.crediti.many(`SELECT cliente_nome, count(*)::int AS n, sum(importo - coalesce(incassato,0)) AS v, min(scadenza)::text AS dal FROM fatture WHERE stato IN ('APERTA','PARZIALE') AND scadenza <= $1::date GROUP BY cliente_nome ORDER BY v DESC LIMIT 10`, [P.a]);
    return { kpi: [['Crediti aperti', eur(ap.v)], ['Di cui scaduti a fine mese', eur(sc.v)], ['Incassi del mese', eur(inc.v)], ['Solleciti inviati', num(sol.n)]],
      blocchi: [{ p: `Fatture scadute e non incassate a fine mese: ${num(sc.n)} per ${num(sc.clienti)} clienti. Incassi registrati nel mese: ${num(inc.n)}.` },
        ...(top.length ? [{ h2: 'Principali posizioni scadute' }, { tabella: { head: ['Cliente', 'Fatture', 'Scaduto', 'Scaduto dal'], rows: top.map((x) => [x.cliente_nome, num(x.n), eur(x.v), itData(x.dal)]), widths: [46, 14, 22, 18] } }] : []),
        ...(leg.length ? [{ h2: 'Pratiche in area legale' }, { tabella: { head: ['Stato', 'Pratiche', 'Importo'], rows: leg.map((x) => [x.stato, num(x.n), eur(x.v)]), widths: [56, 18, 26] } }] : [{ p: 'Nessuna pratica in area legale.' }])] };
  }],
  ['audit', 'Audit', ['audit'], async (P, db) => {
    const r = await db.audit.many(`SELECT kind, status, count(*)::int AS n, avg(score) AS punteggio FROM audits WHERE deleted_at IS NULL AND (period BETWEEN $1::date AND $2::date OR (conducted_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date) GROUP BY kind, status ORDER BY kind, status`, [P.da, P.a]);
    const el = await db.audit.many(`SELECT a.kind, a.status, a.score, s.name AS sede, a.ncs FROM audits a LEFT JOIN public.sites s ON s.id = a.site_id WHERE a.deleted_at IS NULL AND a.status <> 'BOZZA' AND (a.period BETWEEN $1::date AND $2::date OR (a.conducted_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date) ORDER BY s.name NULLS LAST LIMIT 60`, [P.da, P.a]);
    const tot = r.reduce((t, x) => t + x.n, 0);
    const nNc = (x) => (Array.isArray(x.ncs) ? x.ncs.length : 0);
    return { kpi: [['Audit del mese', num(tot)], ['Rilievi di non conformità negli audit', num(el.reduce((t, x) => t + nNc(x), 0))]],
      blocchi: [r.length ? { tabella: { head: ['Tipo', 'Stato', 'Numero', 'Punteggio medio'], rows: r.map((x) => [x.kind, x.status, num(x.n), x.punteggio == null ? 'n.d.' : `${Math.round(Number(x.punteggio) * 10) / 10}`]), widths: [30, 30, 18, 22] } } : { p: 'Nessun audit nel mese.' },
        ...(el.length ? [{ h2: 'Dettaglio per struttura' }, { tabella: { head: ['Struttura', 'Tipo', 'Stato', 'Punteggio', 'NC'], rows: el.map((x) => [x.sede || 'n.d.', x.kind, x.status, x.score == null ? 'n.d.' : String(x.score), num(nNc(x))]), widths: [36, 16, 20, 14, 14] } }] : [])] };
  }],
  ['circolari', 'Circolari', ['circolari'], async (P, db) => {
    const r = await db.circolari.many(`SELECT protocollo, titolo, tipo, (published_at AT TIME ZONE 'Europe/Rome')::date::text AS d FROM circolari WHERE stato = 'PUBBLICATA' AND (published_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date ORDER BY published_at`, [P.da, P.a]);
    return { kpi: [['Circolari pubblicate', num(r.length)]], blocchi: [r.length ? { tabella: { head: ['Protocollo', 'Data', 'Tipo', 'Titolo'], rows: r.map((x) => [x.protocollo || '', itData(x.d), x.tipo || '', x.titolo || '']), widths: [18, 14, 16, 52] } } : { p: 'Nessuna circolare pubblicata nel mese.' }] };
  }],
  ['sgi', 'Stato del Sistema di Gestione Integrato', ['sgi'], async (P, db) => {
    const s = await db.sgi.one('SELECT build, reg006_rev, reg006_data::text AS reg006_data, ultimo_cambio, ultimo_errore FROM stato ORDER BY id LIMIT 1');
    if (!s) return { blocchi: [{ p: 'Portale SGI non ancora caricato nella Suite.' }] };
    return { kpi: [['Registro dei documenti (REG006)', `rev. ${s.reg006_rev ?? 'n.d.'}`]], blocchi: [{ kv: [['Registro dei documenti del SGI (REG006)', `revisione ${s.reg006_rev ?? 'n.d.'}${s.reg006_data ? ` del ${itData(s.reg006_data)}` : ''}`], ['Ultimo aggiornamento del Portale SGI', s.ultimo_cambio ? itDataOra(s.ultimo_cambio) : 'n.d.'], ['Versione pubblicata', String(s.build ?? 'n.d.')], ...(s.ultimo_errore ? [['Ultimo errore di lettura', String(s.ultimo_errore).slice(0, 200)]] : [])] },
      { p: 'Audit e non conformità del mese sono nelle sezioni dedicate di questo report.' }] };
  }],
  ['integrazione', 'Integrazione delle società target', ['integration'], async (P, db) => {
    const r = await db.integration.many(`SELECT o.name AS target, count(*)::int AS tot, count(*) FILTER (WHERE a.st = 3)::int AS concluse, count(*) FILTER (WHERE a.st IN (1,2))::int AS in_corso,
      count(*) FILTER (WHERE a.st < 3 AND a.fine ~ '^\\d{4}-\\d{2}-\\d{2}$' AND a.fine::date < $1::date)::int AS ritardo FROM activities a JOIN public.organizations o ON o.id = a.target_id GROUP BY o.name ORDER BY o.name`, [P.a]);
    return { kpi: [['Target con piano di integrazione', num(r.length)], ['Attività in ritardo', num(r.reduce((t, x) => t + x.ritardo, 0))]],
      blocchi: [r.length ? { tabella: { head: ['Società target', 'Attività', 'Concluse', 'In corso', 'In ritardo', 'Avanzamento'], rows: r.map((x) => [x.target, num(x.tot), num(x.concluse), num(x.in_corso), num(x.ritardo), pct(x.concluse, x.tot)]), widths: [34, 12, 13, 13, 13, 15] } } : { p: 'Nessun piano di integrazione avviato.' }] };
  }],
  ['straordinarie', 'Operazioni straordinarie', [], async (P) => {
    const n = await one('SELECT operazioni_straordinarie, note, updated_by, updated_at FROM report_note WHERE periodo=$1', [P.mk]);
    return { blocchi: [{ p: n?.operazioni_straordinarie?.trim() || 'Nessuna operazione straordinaria comunicata dalla Direzione per il mese.' }, ...(n?.note?.trim() ? [{ h2: 'Altre informazioni della Direzione' }, { p: n.note.trim() }] : []),
      ...(n?.updated_by ? [{ p: `Informazioni inserite da ${n.updated_by} il ${itDataOra(n.updated_at)}.`, italic: true, size: 18 }] : [])] };
  }],
  ['clienti_b2b', 'Nuovi clienti B2B', ['business'], async (P, db) => {
    const L = { PP: 'Punto prelievi', SRV: 'Service di laboratorio', MDL: 'Medicina del lavoro', SEDE: 'Sede' };
    const r = await db.business.many(`SELECT c.kind, o.name AS cliente, c.signed_at::text AS d FROM contracts c LEFT JOIN public.organizations o ON o.id = c.org_id WHERE c.kind IN ('PP','SRV','MDL') AND c.status IN ('FIRMATO','AUTORIZZATO','ATTIVO','CESSATO') AND c.signed_at BETWEEN $1::date AND $2::date ORDER BY c.signed_at`, [P.da, P.a]);
    return { kpi: [['Contratti B2B firmati', num(r.length)]], blocchi: [r.length ? { tabella: { head: ['Cliente', 'Linea', 'Firma'], rows: r.map((x) => [x.cliente || 'n.d.', L[x.kind] || x.kind, itData(x.d)]), widths: [52, 30, 18] } } : { p: 'Nessun contratto B2B firmato nel mese.' }] };
  }],
  ['saturazione', 'Saturazione degli ambulatori', ['room'], async (P, db) => {
    const { coperturaAmbulatori } = await import('../../../lib/cockpitMonitor.js');
    const { loadSedi, joinStruttura } = await import('../../room/lib/strutture.js');
    const { festiviRoom } = await import('../../room/lib/festivi.js');
    const sedi = (await loadSedi({ onlyConfigured: true })).map((x) => { const s = joinStruttura(x.lite, {}); return { id: x.row.id, nome: x.row.name, hours: s.hours, ambulatori: s.ambulatori || [] }; });
    const turni = await db.room.many(`SELECT sede_id, data::text AS data, ora_da, ora_a, room_id, prof_id, profilo FROM turni WHERE mese = $1`, [P.mk]);
    const chiusure = [...await db.room.many(`SELECT sede_id, dal::text AS dal, al::text AS al FROM eventi WHERE kind = 'CHIUSURA' AND al >= $1::date AND dal <= $2::date`, [P.da, P.a]), ...(await festiviRoom(P.da, P.a)).chiusure()];
    const giorni = []; for (let d = new Date(`${P.da}T12:00:00Z`); d.toISOString().slice(0, 10) <= P.a; d.setUTCDate(d.getUTCDate() + 1)) giorni.push(d.toISOString().slice(0, 10));
    const tot = coperturaAmbulatori({ sedi, turni, chiusure, giorni });
    const righe = sedi.map((s) => { const c = coperturaAmbulatori({ sedi: [s], turni: turni.filter((t) => t.sede_id === s.id), chiusure: chiusure.filter((c2) => c2.sede_id == null || c2.sede_id === s.id), giorni }); return [s.nome, num(c.ambulatori), `${num(Math.round(c.ore_aperte || 0))} h`, `${num(Math.round(c.ore_coperte || 0))} h`, c.pct == null ? 'n.d.' : `${String(c.pct).replace('.', ',')}%`]; });
    return { kpi: [['Saturazione complessiva', tot.pct == null ? 'n.d.' : `${String(tot.pct).replace('.', ',')}%`], ['Ambulatori considerati', num(tot.ambulatori)]],
      blocchi: [{ p: 'Ore degli ambulatori coperte da un professionista a turno sul totale delle ore prenotabili del mese (orario di apertura, senza chiusure e festivi), da Room Planning.' },
        righe.length ? { tabella: { head: ['Struttura', 'Ambulatori', 'Ore prenotabili', 'Ore coperte', 'Saturazione'], rows: righe, widths: [36, 14, 17, 17, 16] } } : { p: 'Nessuna struttura configurata in Room Planning.' }] };
  }],
  ['ordini', 'Ordini ed evasione', ['orders'], async (P, db) => {
    const L = { INVIATO: 'Inviati, da approvare', APPROVATO: 'Approvati', TRASMESSO: 'Trasmessi al magazzino', CONSEGNATO: 'Consegnati', CHIUSO: 'Chiusi', ANNULLATO: 'Annullati' };
    const r = await db.orders.many(`SELECT status, count(*)::int AS n FROM orders WHERE status <> 'BOZZA' AND (submitted_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date GROUP BY status`, [P.da, P.a]);
    const n = (s) => r.filter((x) => s.includes(x.status)).reduce((t, x) => t + x.n, 0);
    const validi = n(['INVIATO', 'APPROVATO', 'TRASMESSO', 'CONSEGNATO', 'CHIUSO']), evasi = n(['CONSEGNATO', 'CHIUSO']);
    const ap = await db.orders.one(`SELECT avg(extract(epoch FROM (approved_at - submitted_at)) / 3600.0) AS ore FROM orders WHERE approved_at IS NOT NULL AND submitted_at IS NOT NULL AND approved_at >= submitted_at AND (submitted_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date`, [P.da, P.a]);
    return { kpi: [['Ordini del mese', num(validi)], ['Evasi (consegnati o chiusi)', `${num(evasi)} (${pct(evasi, validi)})`], ['Tempo medio di approvazione', ap.ore == null ? 'n.d.' : `${Math.round(Number(ap.ore) * 10) / 10} h`.replace('.', ',')]],
      blocchi: [r.length ? { tabella: { head: ['Stato alla data del report', 'Ordini', 'Quota'], rows: Object.keys(L).filter((k) => n([k])).map((k) => [L[k], num(n([k])), pct(n([k]), validi + n(['ANNULLATO']))]), widths: [56, 20, 24] } } : { p: 'Nessun ordine inviato nel mese.' }] };
  }],
  ['magazzino', 'Valore di magazzino', ['orders'], async () => {
    const { quadro } = await import('../../orders/lib/valoreMagazzino.js');
    const Q = await quadro(); const T = Q.totali;
    const riga = (nome, t) => [nome, num(t.articoli), eur(t.valore), num(t.senza_prezzo)];
    return { kpi: [['Valore totale di magazzino', eur(T.totale.valore)], ['Articoli senza prezzo', num(T.totale.senza_prezzo)]],
      blocchi: [{ p: `Valore alla data di generazione del report (${itData(Q.oggi)}), dalla sezione Valore di magazzino di Ordini e Magazzino. Il valore a bilancio è quello delle chiusure registrate.` },
        { tabella: { head: ['Magazzino', 'Articoli', 'Valore', 'Senza prezzo'], rows: [riga('Magazzino Esterno', T.ESTERNO), riga('Magazzino TD', T.TD), riga('Magazzino Laboratorio', T.LAB), riga('   di cui Cold Room', T.LAB_COLD), riga('   di cui Warm Room', T.LAB_WARM), riga('Totale', T.totale)], widths: [40, 18, 24, 18] } },
        ...((Q.riserve || []).length ? [{ h2: 'Riserve sul valore' }, { elenco: Q.riserve.map((x) => (typeof x === 'string' ? x : x.testo || x.titolo || x.label || JSON.stringify(x))) }] : []),
        ...((Q.chiusure || []).length ? [{ p: `Ultima chiusura registrata: ${itData(Q.chiusure[0].closing_date)}${Q.chiusure[0].total_value != null ? `, valore ${eur(Q.chiusure[0].total_value)}` : ''}.` }] : [{ p: 'Nessuna chiusura del valore di magazzino ancora registrata.' }])] };
  }],
  ['nc', 'Non conformità per tipologia', ['nc'], async (P, db) => {
    const r = await db.nc.many(`SELECT coalesce(t.macro, 'Altro') AS macro, coalesce(t.label, n.tipo_altro, 'Non classificata') AS tipo, count(*)::int AS n, count(*) FILTER (WHERE n.gravita = 'CRITICA')::int AS critiche, count(*) FILTER (WHERE n.gravita = 'MAGGIORE')::int AS maggiori
      FROM nc n LEFT JOIN nc_tipi t ON t.id = n.tipo_id WHERE n.stato <> 'ANNULLATA' AND (n.opened_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date GROUP BY 1, 2 ORDER BY 1, n DESC`, [P.da, P.a]);
    const ap = await db.nc.one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE gravita = 'CRITICA')::int AS critiche FROM nc WHERE stato NOT IN ('CHIUSA','VERIFICATA','ANNULLATA')`);
    const ch = await db.nc.one(`SELECT count(*)::int AS n FROM nc WHERE stato IN ('CHIUSA','VERIFICATA') AND (closed_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date`, [P.da, P.a]);
    const tot = r.reduce((t, x) => t + x.n, 0);
    return { kpi: [['Non conformità aperte nel mese', num(tot)], ['Chiuse nel mese', num(ch.n)], ['Ancora aperte alla data', `${num(ap.n)} (${num(ap.critiche)} critiche)`]],
      blocchi: [r.length ? { tabella: { head: ['Area', 'Tipologia', 'Numero', 'Critiche', 'Maggiori'], rows: [...r.map((x) => [x.macro, x.tipo, num(x.n), num(x.critiche), num(x.maggiori)]), ['Totale', '', num(tot), num(r.reduce((t, x) => t + x.critiche, 0)), num(r.reduce((t, x) => t + x.maggiori, 0))]], widths: [22, 42, 12, 12, 12] } } : { p: 'Nessuna non conformità aperta nel mese.' }] };
  }],
  ['personale', 'Personale: ingressi e uscite', [], async (P) => {
    const K = { DIPENDENTE: 'Dipendente', LP: 'Libero professionista', MEDICO: 'Medico', SANITARIO: 'Sanitario', TIROCINANTE: 'Tirocinante', ESTERNO: 'Esterno' };
    const ing = await coreMany(`SELECT last_name, first_name, kind, hired_at::text AS d FROM public.people WHERE hired_at BETWEEN $1::date AND $2::date ORDER BY hired_at, last_name`, [P.da, P.a]);
    const usc = await coreMany(`SELECT last_name, first_name, kind, terminated_at::text AS d FROM public.people WHERE terminated_at BETWEEN $1::date AND $2::date ORDER BY terminated_at, last_name`, [P.da, P.a]);
    const att = (await coreMany(`SELECT count(*)::int AS n FROM public.people WHERE status = 'ATTIVO'`))[0].n;
    const t = (rr) => ({ tabella: { head: ['Persona', 'Rapporto', 'Data'], rows: rr.map((x) => [`${x.last_name} ${x.first_name}`.trim(), K[x.kind] || x.kind, itData(x.d)]), widths: [50, 30, 20] } });
    return { kpi: [['Ingressi', num(ing.length)], ['Uscite', num(usc.length)], ['Persone attive alla data', num(att)]],
      blocchi: [{ h2: 'Nuovi ingressi' }, ing.length ? t(ing) : { p: 'Nessun ingresso nel mese.' }, { h2: 'Uscite' }, usc.length ? t(usc) : { p: 'Nessuna uscita nel mese.' }] };
  }],
];
export const SEZIONI_REPORT = LETTORI.map(([chiave, titolo]) => ({ chiave, titolo }));

/** Dati del report del mese: una voce per sezione, con { disponibile, motivo, kpi, blocchi }. */
export async function datiReport(mk) {
  const P = periodoMese(mk); const stato = {}; const db = {};
  for (const k of ['retail', 'crediti', 'finance', 'cash', 'audit', 'circolari', 'sgi', 'integration', 'business', 'room', 'orders', 'nc']) {
    try { stato[k] = (await getModuleState(k)).mode; } catch { stato[k] = 'OFF'; }
    if (stato[k] === 'LIVE' || stato[k] === 'MIRROR') db[k] = moduleDb(k);
  }
  const sezioni = [];
  for (const [chiave, titolo, moduli, leggi] of LETTORI) {
    const mancanti = moduli.filter((m) => !db[m]);
    // una sezione che legge da più moduli parte se almeno uno è attivo; con un solo modulo, deve essere attivo
    if (moduli.length && mancanti.length === moduli.length) { sezioni.push({ chiave, titolo, disponibile: false, motivo: `Modulo non attivo nella Suite (${mancanti.join(', ')})`, kpi: [], blocchi: [] }); continue; }
    try { const r = await leggi(P, db); sezioni.push({ chiave, titolo, disponibile: true, motivo: null, kpi: r.kpi || [], blocchi: r.blocchi || [] }); }
    catch (e) { console.warn(`[odv:report:${chiave}] ${e.message}`); sezioni.push({ chiave, titolo, disponibile: false, motivo: `Lettura non riuscita: ${String(e.message).slice(0, 200)}`, kpi: [], blocchi: [] }); }
  }
  return { periodo: mk, da: P.da, a: P.a, generato_at: new Date().toISOString(), sezioni };
}

/** Documento del report: frontespizio con i dati di sintesi, poi una sezione per argomento. */
export async function documentoReport(dati) {
  const sintesi = dati.sezioni.flatMap((s) => (s.kpi || []).slice(0, 2).map(([k, v]) => [s.titolo.split(':')[0], k, v]));
  const nd = dati.sezioni.filter((s) => !s.disponibile);
  const blocchi = [
    { kv: [['Periodo', `${meseEsteso(dati.periodo)} (dal ${itData(dati.da)} al ${itData(dati.a)})`], ['Destinatari', 'Componenti dell\'Organismo di Vigilanza'], ['Generato il', itDataOra(dati.generato_at)], ['Fonte', 'Suite TD: dati letti dai moduli alla data di generazione']] },
    { h1: 'Sintesi' }, sintesi.length ? { tabella: { head: ['Ambito', 'Indicatore', 'Valore'], rows: sintesi, widths: [30, 44, 26] } } : { p: 'Nessun indicatore disponibile.' },
    ...(nd.length ? [{ p: `Sezioni senza dati in questo report: ${nd.map((s) => s.titolo).join('; ')}. Il motivo è indicato in ciascuna sezione.`, italic: true }] : []),
  ];
  dati.sezioni.forEach((s, i) => {
    blocchi.push({ h1: `${i + 1}. ${s.titolo}` });
    if (!s.disponibile) { blocchi.push({ p: `Dato non disponibile. ${s.motivo}`, italic: true }); return; }
    if (s.kpi.length) blocchi.push({ kv: s.kpi });
    blocchi.push(...s.blocchi);
  });
  blocchi.push({ spazio: 200 }, { p: 'Il presente report è un flusso informativo periodico verso l\'Organismo di Vigilanza ai sensi del Modello di Organizzazione, Gestione e Controllo. I dati sono estratti in automatico dalla Suite TD e non sostituiscono le verifiche dell\'Organismo.', italic: true, size: 18 });
  const docx = await componiDocx({ titolo: 'Report mensile all\'Organismo di Vigilanza', sottotitolo: `${config.societa} · ${meseEsteso(dati.periodo)}`, blocchi });
  return { docx, pdf: await inPdf(docx) };
}
export const nomeReport = (mk, est) => `Report_ODV_${mk}_${MESI[Number(mk.slice(5, 7)) - 1]}.${est}`;

// ---------------------------------------------------------------------------------------------------------------------------------
// Cockpit dei flussi informativi (v0.99.51, CEO 03/12/2026: "metti a video anche quello che è stato trasmesso l'ultimo mese con
// grafici e sintesi testuali e nell'ultimo semestre; possono anche essere fatti a confronto"). Sei mesi chiusi fino all'ultimo
// mese trasmesso: per ogni indicatore una serie mensile numerica (una sola lettura per indicatore), più le sintesi in parole
// dell'ultimo mese (contro il precedente), del semestre e del confronto tra l'ultimo mese e la media del semestre.
// Solo grandezze di flusso, sommabili per mese: i valori "alla data" (crediti aperti, valore di magazzino) restano nel report.
const MK = (campo) => `to_char(${campo}, 'YYYY-MM')`;
const INDICATORI = [
  ['ricavi_b2c', 'Ricavi B2C', '€', 'RISULTATO', 'retail', (P) => [`SELECT ${MK('s.sale_date')} AS mk, sum(s.net_amount) AS v FROM sales s WHERE s.source <> 'DEMO' AND s.b2b_customer_id IS NULL AND s.sale_date BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['fatturato_b2b', 'Fatturato B2B', '€', 'RISULTATO', 'crediti', (P) => [`SELECT ${MK('data')} AS mk, sum(importo) AS v FROM fatture WHERE stato <> 'ANNULLATA' AND data BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['incassi', 'Incassi delle strutture', '€', 'RISULTATO', 'cash', (P) => [`SELECT ${MK('report_date')} AS mk, sum(cash_to_deposit + pos_total + transfer_total) AS v FROM cash_reports WHERE status IN ('CLOSED','PROCESSED','PICKED_UP','VERIFIED','DEPOSITED') AND report_date BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['pagamenti', 'Pagamenti eseguiti', '€', 'RISULTATO', 'finance', (P) => [`SELECT ${MK('executed_at')} AS mk, sum(amount) AS v FROM payment_requests WHERE status = 'ESEGUITA' AND executed_at BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['incassi_crediti', 'Incassi da recupero crediti', '€', 'RISULTATO', 'crediti', (P) => [`SELECT ${MK('data')} AS mk, sum(importo) AS v FROM incassi WHERE stato = 'CONFERMATO' AND data BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['nc_aperte', 'Non conformità aperte', 'n', 'QUALITA', 'nc', (P) => [`SELECT ${MK(`(opened_at AT TIME ZONE 'Europe/Rome')::date`)} AS mk, count(*) AS v FROM nc WHERE stato <> 'ANNULLATA' AND (opened_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['nc_chiuse', 'Non conformità chiuse', 'n', 'QUALITA', 'nc', (P) => [`SELECT ${MK(`(closed_at AT TIME ZONE 'Europe/Rome')::date`)} AS mk, count(*) AS v FROM nc WHERE stato IN ('CHIUSA','VERIFICATA') AND (closed_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['audit', 'Audit', 'n', 'QUALITA', 'audit', (P) => [`SELECT ${MK(`coalesce(period, (conducted_at AT TIME ZONE 'Europe/Rome')::date)`)} AS mk, count(*) AS v FROM audits WHERE deleted_at IS NULL AND status <> 'BOZZA' AND coalesce(period, (conducted_at AT TIME ZONE 'Europe/Rome')::date) BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['ordini', 'Ordini inviati', 'n', 'OPERATIVITA', 'orders', (P) => [`SELECT ${MK(`(submitted_at AT TIME ZONE 'Europe/Rome')::date`)} AS mk, count(*) AS v FROM orders WHERE status NOT IN ('BOZZA','ANNULLATO') AND (submitted_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['ordini_evasi', 'Ordini evasi', 'n', 'OPERATIVITA', 'orders', (P) => [`SELECT ${MK(`(submitted_at AT TIME ZONE 'Europe/Rome')::date`)} AS mk, count(*) AS v FROM orders WHERE status IN ('CONSEGNATO','CHIUSO') AND (submitted_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['copertura_turni', 'Copertura dei turni', '%', 'OPERATIVITA', 'room', (P, mesi) => [`SELECT mese AS mk, round(100.0 * count(*) FILTER (WHERE prof_id IS NOT NULL) / nullif(count(*), 0), 1) AS v FROM turni WHERE mese = ANY($1::text[]) GROUP BY 1`, [mesi]]],
  ['contratti_b2b', 'Contratti B2B firmati', 'n', 'SVILUPPO', 'business', (P) => [`SELECT ${MK('signed_at')} AS mk, count(*) AS v FROM contracts WHERE kind IN ('PP','SRV','MDL') AND status IN ('FIRMATO','AUTORIZZATO','ATTIVO','CESSATO') AND signed_at BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['circolari', 'Circolari pubblicate', 'n', 'SVILUPPO', 'circolari', (P) => [`SELECT ${MK(`(published_at AT TIME ZONE 'Europe/Rome')::date`)} AS mk, count(*) AS v FROM circolari WHERE stato = 'PUBBLICATA' AND (published_at AT TIME ZONE 'Europe/Rome')::date BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['ingressi', 'Ingressi di personale', 'n', 'SVILUPPO', null, (P) => [`SELECT ${MK('hired_at')} AS mk, count(*) AS v FROM public.people WHERE hired_at BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
  ['uscite', 'Uscite di personale', 'n', 'SVILUPPO', null, (P) => [`SELECT ${MK('terminated_at')} AS mk, count(*) AS v FROM public.people WHERE terminated_at BETWEEN $1::date AND $2::date GROUP BY 1`, P]],
];
export const GRUPPI_COCKPIT = [['RISULTATO', 'Risultato e flussi di cassa'], ['QUALITA', 'Qualità'], ['OPERATIVITA', 'Operatività'], ['SVILUPPO', 'Sviluppo e persone']];
/** I sei mesi chiusi che finiscono con quello indicato (AAAA-MM), dal più vecchio. */
export function seiMesi(ultimo) { const out = []; let [y, m] = ultimo.split('-').map(Number); for (let i = 0; i < 6; i++) { out.unshift(`${y}-${String(m).padStart(2, '0')}`); m -= 1; if (m === 0) { m = 12; y -= 1; } } return out; }
const valore = (v, u) => (v == null ? 'n.d.' : u === '€' ? `${Math.round(v).toLocaleString('it-IT', { useGrouping: 'always' })} €` : u === '%' ? `${String(v).replace('.', ',')}%` : Number(v).toLocaleString('it-IT', { useGrouping: 'always' }));
const variazione = (a, b) => (b ? `${a >= b ? '+' : ''}${(Math.round(((a - b) / Math.abs(b)) * 1000) / 10).toLocaleString('it-IT')}%` : null);
const nomeMese = (mk) => MESI[Number(mk.slice(5, 7)) - 1];

/** Sintesi in parole di una serie: ultimo mese contro il precedente, semestre, confronto tra ultimo mese e media del semestre. Pura. */
export function sintesiSerie(s, mesi) {
  const v = s.valori; const ult = v[5], prec = v[4], u = s.unita; const pieni = v.filter((x) => x != null);
  if (!s.disponibile || !pieni.length) return { mese: `${s.titolo}: dato non disponibile${s.motivo ? ` (${s.motivo})` : ''}.`, semestre: `${s.titolo}: dato non disponibile.`, confronto: `${s.titolo}: dato non disponibile.` };
  const somma = pieni.reduce((a, b) => a + b, 0); const media = Math.round((somma / pieni.length) * 10) / 10; const perc = u === '%';
  const iMax = v.indexOf(Math.max(...pieni)), iMin = v.indexOf(Math.min(...pieni)); const dv = variazione(ult ?? 0, prec ?? 0);
  const diffPunti = (a, b) => `${a - b >= 0 ? '+' : ''}${String(Math.round((a - b) * 10) / 10).replace('.', ',')} punti`;
  const mese = `${s.titolo}: ${valore(ult ?? 0, u)} a ${nomeMese(mesi[5])}${prec == null ? '' : perc ? `, ${diffPunti(ult ?? 0, prec)} su ${nomeMese(mesi[4])} (${valore(prec, u)})` : dv ? `, ${dv} su ${nomeMese(mesi[4])} (${valore(prec, u)})` : `, contro ${valore(prec, u)} a ${nomeMese(mesi[4])}`}.`;
  const semestre = perc ? `${s.titolo}: media del semestre ${valore(media, u)}; minimo a ${nomeMese(mesi[iMin])} (${valore(v[iMin], u)}), massimo a ${nomeMese(mesi[iMax])} (${valore(v[iMax], u)}).`
    : `${s.titolo}: ${valore(somma, u)} nel semestre, media mensile ${valore(media, u)}; mese più alto ${nomeMese(mesi[iMax])} (${valore(v[iMax], u)}), più basso ${nomeMese(mesi[iMin])} (${valore(v[iMin], u)}).`;
  const dm = perc ? diffPunti(ult ?? 0, media) : variazione(ult ?? 0, media);
  const confronto = `${s.titolo}: ${nomeMese(mesi[5])} ${valore(ult ?? 0, u)} contro una media del semestre di ${valore(media, u)}${dm ? ` (${dm})` : ''}.`;
  return { mese, semestre, confronto, media, totale: perc ? null : Math.round(somma * 100) / 100, variazione_mese: perc ? null : (prec ? Math.round(((ult ?? 0) - prec) / Math.abs(prec) * 1000) / 10 : null) };
}

export async function cockpitFlussi(oggiIso) {
  const ultimo = mesePrecedente(oggiIso); const mesi = seiMesi(ultimo); const P = [`${mesi[0]}-01`, periodoMese(ultimo).a];
  const stato = {}; const serie = [];
  for (const [chiave, titolo, unita, gruppo, modulo, sql] of INDICATORI) {
    const s = { chiave, titolo, unita, gruppo, valori: mesi.map(() => null), disponibile: true, motivo: null };
    try {
      if (modulo) { stato[modulo] ??= (await getModuleState(modulo)).mode; if (!['LIVE', 'MIRROR'].includes(stato[modulo])) throw Object.assign(new Error('modulo non attivo'), { atteso: true }); }
      const [testo, parametri] = sql(P, mesi); const righe = modulo ? await moduleDb(modulo).many(testo, parametri) : await coreMany(testo, parametri);
      s.valori = mesi.map((mk) => { const r = righe.find((x) => x.mk === mk); return r ? Number(r.v) : (unita === '%' ? null : 0); });
    } catch (e) { s.disponibile = false; s.motivo = e.atteso ? e.message : `lettura non riuscita: ${String(e.message).slice(0, 120)}`; if (!e.atteso) console.warn(`[odv:cockpit:${chiave}] ${e.message}`); }
    serie.push({ ...s, sintesi: sintesiSerie(s, mesi) });
  }
  const trasmesso = await one(`SELECT id, periodo, generato_at, inviato_at, destinatari, origine FROM flussi WHERE tipo='REPORT_MENSILE' AND periodo=$1 ORDER BY (inviato_at IS NOT NULL) DESC, generato_at DESC LIMIT 1`, [ultimo]);
  const inviati = await one(`SELECT count(DISTINCT periodo)::int AS n FROM flussi WHERE tipo='REPORT_MENSILE' AND inviato_at IS NOT NULL AND periodo = ANY($1::text[])`, [mesi]);
  return { ultimo, mesi, etichette: mesi.map((mk) => `${nomeMese(mk).slice(0, 3)} ${mk.slice(2, 4)}`), gruppi: GRUPPI_COCKPIT.map(([chiave, titolo]) => ({ chiave, titolo })), serie, trasmesso: trasmesso || null, report_inviati_nel_semestre: inviati.n, generato_at: new Date().toISOString() };
}

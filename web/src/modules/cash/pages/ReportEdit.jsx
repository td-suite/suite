import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { api, BASE, API_BASE } from '../api.js';
import { useAuth, can, canReview, canCount } from '../auth.jsx';
import { useApi, Card, Field, ErrorBox, Loading, StatusBadge, Modal, PromptModal, MoneyInput, Badge, Icon, useToast } from '../components/ui.jsx';
import { ScanButton } from '../components/scan.jsx';
import { eur, itDate, itDateTime, weekday, today, CIRCUITS, NC_STATUS, SEVERITY, BANKNOTES, COINS, dkey, STATUS } from '../format.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
// v0.99.64: una riga vale se ha un importo diverso da zero; negativo = storno o rimborso (denaro restituito), con il motivo scritto
const conImporto = (x) => x.amount !== '' && x.amount != null && Number(x.amount) !== 0;
const storno = (x) => conImporto(x) && Number(x.amount) < 0;
function Motivo({ x, editable, onChange, colSpan }) {
  if (!storno(x)) return null;
  return (
    <tr className="storno"><td colSpan={colSpan} style={{ paddingTop: 0 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Badge tone="mauve">Storno</Badge>
        <input disabled={!editable} value={x.note || ''} maxLength={200} onChange={(e) => onChange(e.target.value)} placeholder="Motivo dello storno o del rimborso (obbligatorio)" style={{ flex: 1, borderColor: (x.note || '').trim() ? undefined : 'var(--red, #c0392b)' }} />
      </div>
    </td></tr>
  );
}
const STATUS_LABELS = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label]));
const STEPS = [
  ['DRAFT', 'Conteggio'], ['CLOSED', 'Busta Mondialpol'], ['PROCESSED', 'Distinta'], ['PICKED_UP', 'Operazione logistica'], ['VERIFIED', 'Riconteggio e verifica'],
];
const EVENT_LABEL = {
  CREATO: 'Rendiconto creato', BUSTA_REGISTRATA: 'Busta registrata', SBLOCCATO: 'Busta annullata', DISTINTA_ELABORATA: 'Distinta elaborata',
  RITIRATA: 'Ritirata dalla logistica', LOGISTICA: 'Operazione logistica', VERIFICATO: 'Riconteggio e verifica', VERSATO: 'Versato al portavalori', VERSAMENTO_ANNULLATO: 'Versamento annullato',
  VERSATA: 'Accredito confermato', RIAPERTO: 'Riaperto', ANNULLATO: 'Passaggio annullato', GESTIONALE: 'File gestionale caricato', NC_APERTA: 'Non conformità aperta', NC_AUTOMATICA: 'Non conformità automatica', STORNO: 'Storno o rimborso', CONFERMA_DATI: 'Dati confermati',
};

function toForm(r) {
  return {
    denominations: { ...r.denominations },
    expected_total: r.expected_total ?? '',
    expected_cash: r.expected_cash ?? '',
    expected_pos: r.expected_pos ?? '',
    expected_transfer: r.expected_transfer ?? '',
    stamps_total: r.stamps_total ?? '',
    notes: r.notes || '',
    receipts: r.receipts.map(({ terminal_id, receipt_number, circuit, amount, auth_code, note, matched_tx_id, inbox_id }) => ({ inbox_id: inbox_id || null, terminal_id: terminal_id || '', receipt_number: receipt_number || '', circuit, amount, auth_code: auth_code || '', note: note || '', matched_tx_id })),
    transfers: r.transfers.map(({ cro, amount, payer, value_date, note }) => ({ cro: cro || '', amount, payer: payer || '', value_date: value_date || '', note: note || '' })),
  };
}

export default function ReportEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const admin = can(user, 'SUPERADMIN', 'ADMIN');
  const reviewer = canReview(user);
  const counter = canCount(user);
  const { data: rep, error, reload } = useApi(`/reports/${id}`);
  const sites = useApi('/sites');
  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [modal, setModal] = useState(null);
  const [extracted, setExtracted] = useState(null);

  useEffect(() => { if (rep) { setForm(toForm(rep)); setDirty(false); } }, [rep]);
  const formRef = useRef(null);
  formRef.current = form;
  useEffect(() => {
    const h = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  // ---- Scontrini POS dalla casella pos@ (v0.99.47, CEO 02/12/2026): mentre il rendiconto è in bozza la casella si ascolta ogni minuto
  // e con il pulsante "Recupera chiusura del …". Arrivano solo le chiusure con il TML della sede e la data del rendiconto. Le righe
  // si AGGIUNGONO alla pagina senza ricaricarla: tutto ciò che l'operatore ha già scritto e non ancora salvato resta dov'è.
  const [posBox, setPosBox] = useState(null);
  const [posBusy, setPosBusy] = useState(false);
  const scartate = useRef(new Set());       // chiusure tolte a mano in questa sessione: l'ascolto non le rimette, il pulsante sì
  const posInCorso = useRef(false);
  const recuperaPos = async (manuale = false) => {
    if (posInCorso.current) return; posInCorso.current = true; if (manuale) setPosBusy(true);
    try {
      const r = await api.post(`/reports/${id}/pos-casella`, { forza: manuale });
      setPosBox(r);
      if (manuale) scartate.current = new Set();
      const nuove = (r.chiusure || []).filter((c) => !c.in_altro_rendiconto && !scartate.current.has(c.inbox_id) && (c.righe_rendiconto || []).length);
      // v0.99.73: il conteggio si fa PRIMA di aggiornare la pagina. Contato dentro setForm arrivava sempre a zero (React esegue
      // l'aggiornamento più tardi): le righe comparivano ma la pagina non risultava modificata, quindi non venivano salvate e la
      // chiusura rispondeva "Giornata a 0 euro" con gli scontrini a video.
      const giaPresenti = new Set((formRef.current?.receipts || []).map((x) => x.inbox_id).filter(Boolean));
      const aggiunte = nuove.filter((c) => !giaPresenti.has(c.inbox_id)).reduce((a, c) => a + c.righe_rendiconto.length, 0);
      setForm((f) => {
        if (!f) return f;
        const presenti = new Set(f.receipts.map((x) => x.inbox_id).filter(Boolean));
        const righe = nuove.filter((c) => !presenti.has(c.inbox_id)).flatMap((c) => c.righe_rendiconto.map((x) => ({ ...x, inbox_id: c.inbox_id })));
        return righe.length ? { ...f, receipts: [...f.receipts, ...righe] } : f;
      });
      if (aggiunte) { setDirty(true); toast(`Chiusura POS del ${itDate(r.data)} recuperata da ${r.casella}: ${aggiunte} ${aggiunte === 1 ? 'riga aggiunta' : 'righe aggiunte'}. Salva il rendiconto per registrarla.`); }
      else if (manuale) toast(r.lettura?.in_corso ? 'Lettura della casella in corso: riprova tra un minuto' : (r.chiusure || []).length ? 'Nessuna chiusura nuova: quelle arrivate sono già nel rendiconto' : `Nessuna chiusura del ${itDate(r.data)} arrivata a ${r.casella} per i terminali di questa sede`);
    } catch (e) { if (manuale) setErr(e); } finally { posInCorso.current = false; if (manuale) setPosBusy(false); }
  };
  const ascoltaPos = rep?.status === 'DRAFT' && counter && Boolean(form);
  useEffect(() => {
    if (!ascoltaPos) return undefined;
    recuperaPos(false);
    const h = setInterval(() => { if (document.visibilityState !== 'hidden') recuperaPos(false); }, 60_000);
    return () => clearInterval(h);
  }, [ascoltaPos, id]);   // eslint-disable-line react-hooks/exhaustive-deps

  const site = sites.data?.find((s) => s.id === rep?.site_id);
  const terminals = (site?.pos_terminals || '').split(',').map((t) => t.trim()).filter(Boolean);
  const editable = rep?.status === 'DRAFT' && counter;

  const t = useMemo(() => {
    if (!form || !rep) return null;
    const notes = r2(BANKNOTES.reduce((a, d) => a + d * (Number(form.denominations[dkey(d)]) || 0), 0));
    const coins = r2(COINS.reduce((a, d) => a + d * (Number(form.denominations[dkey(d)]) || 0), 0));
    const counted = r2(notes + coins);
    const deposit = r2(counted - Number(rep.cash_float));
    const pos = r2(form.receipts.reduce((a, x) => a + Number(x.amount || 0), 0));
    const transfer = r2(form.transfers.reduce((a, x) => a + Number(x.amount || 0), 0));
    const day = r2(deposit + pos + transfer);
    const diff = form.expected_total === '' || form.expected_total == null ? null : r2(day - Number(form.expected_total));
    return { notes, coins, counted, deposit, pos, transfer, day, diff };
  }, [form, rep]);

  if (error) return <div className="page"><ErrorBox error={error} /></div>;
  if (!rep || !form) return <div className="page"><Loading /></div>;

  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };
  const setDen = (d, v) => set({ denominations: { ...form.denominations, [dkey(d)]: v === '' ? 0 : Math.max(0, parseInt(v, 10) || 0) } });
  const setRow = (key, i, patch) => set({ [key]: form[key].map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const addRow = (key, row) => set({ [key]: [...form[key], row] });
  const delRow = (key, i) => set({ [key]: form[key].filter((_, j) => j !== i) });

  const payload = () => ({
    denominations: Object.fromEntries(Object.entries(form.denominations).map(([k, v]) => [k, Number(v) || 0])),
    expected_total: form.expected_total === '' ? null : Number(form.expected_total),
    expected_cash: form.expected_cash === '' ? null : Number(form.expected_cash),
    expected_pos: form.expected_pos === '' ? null : Number(form.expected_pos),
    expected_transfer: form.expected_transfer === '' ? null : Number(form.expected_transfer),
    stamps_total: form.stamps_total === '' ? null : Number(form.stamps_total),
    notes: form.notes || null,
    receipts: form.receipts.filter(conImporto).map((x) => ({ ...x, amount: Number(x.amount), terminal_id: x.terminal_id || null, receipt_number: x.receipt_number || null, inbox_id: x.inbox_id || null, auth_code: x.auth_code || null, note: x.note || null, matched_tx_id: undefined })),
    transfers: form.transfers.filter((x) => conImporto(x) || x.cro).map((x) => ({ ...x, cro: x.cro || null, amount: Number(x.amount), payer: x.payer || null, value_date: x.value_date || null, note: x.note || null })),
  });

  const run = async (fn, okMsg) => {
    setBusy(true); setErr(null);
    try { await fn(); if (okMsg) toast(okMsg); await reload(); return true; } catch (e) { setErr(e); window.scrollTo({ top: 0, behavior: 'smooth' }); return false; } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    const senzaMotivo = [...form.receipts, ...form.transfers].filter((x) => storno(x) && !(x.note || '').trim()).length;
    if (senzaMotivo) throw new Error(senzaMotivo === 1 ? 'C\'è un importo negativo senza motivo: scrivi il motivo dello storno o del rimborso sotto la riga.' : `Ci sono ${senzaMotivo} importi negativi senza motivo: scrivi il motivo dello storno o del rimborso sotto ogni riga.`);
    await api.put(`/reports/${id}`, payload());
  }, 'Rendiconto salvato');
  // v0.99.73: prima di chiudere si salva sempre ciò che è a video, anche se la pagina non risulta modificata: il riepilogo della
  // chiusura e il controllo del server devono leggere le stesse righe.
  const saveThen = async (next, sempre = false) => {
    if (dirty || (sempre && editable)) { const ok = await save(); if (!ok) return; }
    next();
  };
  const openPdf = () => window.open(`${API_BASE}/reports/${id}/pdf`, '_blank', 'noopener');
  const uploadSystemPdf = async (file) => {
    if (!file) return;
    if (dirty) { const ok = await save(); if (!ok) return; }
    const fd = new FormData(); fd.append('file', file);
    await run(async () => { const r = await api.upload(`/reports/${id}/system-pdf`, fd); setExtracted(r.extracted); if (r.extracted.applied) set({ expected_total: r.extracted.total ?? '', expected_cash: r.extracted.cash ?? '', expected_pos: r.extracted.pos ?? '', expected_transfer: r.extracted.transfer ?? '' }); if (!r.extracted.date_mismatch) setForm((f) => ({ ...f, stamps_total: r.extracted.stamps ?? '' })); }, 'PDF caricato');
  };
  const openCustody = () => window.open(`${API_BASE}/reports/${id}/custody.pdf`, '_blank', 'noopener');

  const stepIdx = STEPS.findIndex(([s]) => s === rep.status);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="small muted"><Link to={`${BASE}/rendiconti`}>Rendiconti</Link> / {rep.company_name}</div>
          <h1>{rep.site_name} · {weekday(rep.report_date)} {itDate(rep.report_date)}</h1>
          <div className="small muted">Cassa di <b>{rep.operator_name}</b></div>
          <div className="sub row" style={{ gap: 8 }}><StatusBadge status={rep.status} />{rep.slip_number && <span className="mono">{rep.slip_number} rev. {rep.slip_revision}</span>}</div>
        </div>
        <div className="row">
          {rep.has_pdf && <button className="btn ghost" onClick={openPdf}><Icon name="print" size={17} />Stampa distinta</button>}
          {reviewer && <button className="btn ghost" onClick={() => setModal('nc')}><Icon name="alert" size={17} />Segnala errore / NC</button>}
          {['PROCESSED', 'PICKED_UP', 'DEPOSITED'].includes(rep.status) && <button className="btn ghost" onClick={openCustody}><Icon name="shield" size={17} />Catena di custodia</button>}
          {(admin || (editable && rep.slip_revision === 0 && rep.created_by === user.id)) && (
            <button className="btn danger" onClick={() => setModal('delete')}><Icon name="trash" size={16} />{editable ? 'Elimina bozza' : 'Elimina rendiconto'}</button>
          )}
        </div>
      </div>

      <div className="steps">
        {STEPS.map(([s, label], i) => (
          <div key={s} className={`s ${i < stepIdx || ['VERIFIED', 'DEPOSITED'].includes(rep.status) && i <= 4 ? 'done' : i === stepIdx ? 'now' : ''}`}><i>{i < stepIdx || ['VERIFIED', 'DEPOSITED'].includes(rep.status) ? '✓' : i + 1}</i>{label}</div>
        ))}
      </div>

      <ErrorBox error={err} />
      {rep.status !== 'DRAFT' && <div className={`alert ${rep.status === 'DEPOSITED' ? 'ok' : 'info'}`} style={{ marginBottom: 14 }}>
        {rep.status === 'CLOSED' && 'Busta registrata. Elabora la distinta e stampala (una copia): la firmi e va in busta prima di sigillarla. La Catena di custodia esce in due copie: una resta in sede, una segue la busta.'}
        {rep.status === 'PROCESSED' && (reviewer ? 'Distinta pronta. Quando la logistica ti consegna la busta, registra qui l\'operazione logistica con il nome dell\'operatore.' : 'Distinta pronta. Stampa il modulo Catena di custodia (due copie: una resta in sede, una segue la busta) e consegna busta e modulo alla logistica. Il seguito è a carico del cassiere o dell\'amministratore di sede.')}
        {rep.status === 'PICKED_UP' && (reviewer ? 'Busta in cassaforte. Esegui il riconteggio e registra l\'importo verificato: chiude il ciclo del rendiconto.' : 'Busta in cassaforte, in attesa di riconteggio da parte del cassiere.')}
        {rep.status === 'VERIFIED' && `Verificato e in cassaforte${rep.verified_amount != null ? ` per ${eur(rep.verified_amount)}` : ''}. Disponibile per il prossimo versamento al portavalori.`}
        {rep.status === 'DEPOSITED' && <>Versato al portavalori con il versamento <b>{rep.deposit_number}</b>{rep.deposit_status ? ` (${rep.deposit_status.toLowerCase()})` : ''}.</>}
      </div>}

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 340px', alignItems: 'start' }}>
        <div className="grid">
          <Card title="Contante in cassa" actions={<span className="small muted">Conta tutto il contante presente, fondo cassa incluso</span>}>
            <div className="subhead" style={{ marginTop: 0 }}>Banconote · {eur(t.notes)}</div>
            <div className="denoms">
              {BANKNOTES.map((d) => (
                <div className="denom" key={d}>
                  <div className="face">{d} €<small>{eur(d * (form.denominations[dkey(d)] || 0))}</small></div>
                  <input inputMode="numeric" aria-label={`Banconote da ${d} euro`} disabled={!editable} value={form.denominations[dkey(d)] || ''} placeholder="0"
                    onChange={(e) => setDen(d, e.target.value.replace(/\D/g, ''))} onFocus={(e) => e.target.select()} />
                </div>
              ))}
            </div>
            <div className="subhead">Monete · {eur(t.coins)}</div>
            <div className="denoms coins">
              {COINS.map((d) => (
                <div className="denom" key={d}>
                  <div className="face">{d >= 1 ? `${d} €` : `${Math.round(d * 100)} cent`}<small>{eur(d * (form.denominations[dkey(d)] || 0))}</small></div>
                  <input inputMode="numeric" aria-label={`Monete da ${d} euro`} disabled={!editable} value={form.denominations[dkey(d)] || ''} placeholder="0"
                    onChange={(e) => setDen(d, e.target.value.replace(/\D/g, ''))} onFocus={(e) => e.target.select()} />
                </div>
              ))}
            </div>
          </Card>

          <Card title={`Scontrini POS (${form.receipts.length})`} flush actions={editable && <><button className="btn sm ghost" disabled={posBusy} onClick={() => recuperaPos(true)} title={`Legge ${posBox?.casella || 'la casella POS'} e aggiunge la chiusura di questa sede per questo giorno, senza toccare gli altri dati della pagina`}><Icon name="download" size={15} />{posBusy ? 'Lettura della casella…' : `Recupera chiusura del ${itDate(rep.report_date)}`}</button> <button className="btn sm" onClick={() => addRow('receipts', { circuit: 'BANCOMAT', terminal_id: terminals[0] || '', receipt_number: '', amount: '', auth_code: '' })}>+ Scontrino</button></>}>
            {editable && <PosCasella box={posBox} data={rep.report_date} presenti={new Set(form.receipts.map((x) => x.inbox_id).filter(Boolean))} id={id} />}
            {form.receipts.length ? (
              <div className="table-wrap"><table className="t">
                <thead><tr><th>Circuito</th><th>Terminale</th><th>N. scontrino</th><th className="num">Importo</th><th /></tr></thead>
                <tbody>
                  {form.receipts.map((x, i) => (
                    <React.Fragment key={i}><tr>
                      <td style={{ minWidth: 150 }}><select disabled={!editable} value={x.circuit} onChange={(e) => setRow('receipts', i, { circuit: e.target.value })}>{Object.entries(CIRCUITS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                      <td><input disabled={!editable} list="tids" value={x.terminal_id} onChange={(e) => setRow('receipts', i, { terminal_id: e.target.value })} placeholder="TML" /></td>
                      <td><input disabled={!editable} value={x.receipt_number} onChange={(e) => setRow('receipts', i, { receipt_number: e.target.value })} /></td>
                      <td style={{ width: 130 }}><MoneyInput disabled={!editable} value={x.amount} onChange={(v) => setRow('receipts', i, { amount: v })} autoFocus={i === form.receipts.length - 1 && x.amount === ''} /></td>
                      <td style={{ width: 100, whiteSpace: 'nowrap' }} className="num">
                        {x.matched_tx_id && <span title="Riconciliato con il gateway"><Badge tone="green">ok</Badge></span>}
                        {x.inbox_id && <a className="iconbtn" href={`${API_BASE}/reports/${id}/pos-casella/${x.inbox_id}/file`} target="_blank" rel="noopener noreferrer" title="Apri lo scontrino arrivato alla casella" aria-label="Apri lo scontrino"><Icon name="external" size={16} /></a>}
                        {editable && <button className="iconbtn" onClick={() => { if (x.inbox_id) scartate.current.add(x.inbox_id); delRow('receipts', i); }} aria-label="Rimuovi"><Icon name="trash" size={16} /></button>}
                      </td>
                    </tr>
                    <Motivo x={x} editable={editable} colSpan={5} onChange={(v) => setRow('receipts', i, { note: v })} /></React.Fragment>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={4}>Totale POS</td><td className="num">{eur(t.pos)}</td><td /></tr></tfoot>
              </table></div>
            ) : <div className="empty">Nessuno scontrino POS registrato</div>}
            <datalist id="tids">{terminals.map((x) => <option key={x} value={x} />)}</datalist>
          </Card>

          <Card title={`Bonifici (${form.transfers.length})`} flush actions={editable && <button className="btn sm" onClick={() => addRow('transfers', { cro: '', payer: '', value_date: rep.report_date, amount: '' })}>+ Bonifico</button>}>
            {form.transfers.length ? (
              <div className="table-wrap"><table className="t">
                <thead><tr><th>CRO / TRN (facoltativo)</th><th>Ordinante</th><th>Data valuta</th><th className="num">Importo</th><th /></tr></thead>
                <tbody>
                  {form.transfers.map((x, i) => (
                    <React.Fragment key={i}><tr>
                      <td style={{ minWidth: 220 }}><input className="mono" disabled={!editable} value={x.cro} onChange={(e) => setRow('transfers', i, { cro: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="se lo hai, es. 0306909606400001234567" /></td>
                      <td><input disabled={!editable} value={x.payer} onChange={(e) => setRow('transfers', i, { payer: e.target.value })} /></td>
                      <td style={{ width: 160 }}><input type="date" disabled={!editable} value={x.value_date} onChange={(e) => setRow('transfers', i, { value_date: e.target.value })} /></td>
                      <td style={{ width: 130 }}><MoneyInput disabled={!editable} value={x.amount} onChange={(v) => setRow('transfers', i, { amount: v })} /></td>
                      <td style={{ width: 44 }}>{editable && <button className="iconbtn" onClick={() => delRow('transfers', i)} aria-label="Rimuovi"><Icon name="trash" size={16} /></button>}</td>
                    </tr>
                    <Motivo x={x} editable={editable} colSpan={5} onChange={(v) => setRow('transfers', i, { note: v })} /></React.Fragment>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={3}>Totale bonifici</td><td className="num">{eur(t.transfer)}</td><td /></tr></tfoot>
              </table></div>
            ) : <div className="empty">Nessun bonifico registrato</div>}
          </Card>

          <Card title="Quadratura con il gestionale" actions={rep.has_system_pdf && <a className="btn sm ghost" href={`${API_BASE}/reports/${id}/system-pdf`} target="_blank" rel="noopener">Apri PDF caricato</a>}>
            {editable && (
              <div className="row" style={{ marginBottom: 12 }}>
                <label className="btn ghost">{rep.has_system_pdf ? 'Sostituisci PDF chiusura cassa' : 'Carica PDF chiusura cassa del gestionale'}<input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => uploadSystemPdf(e.target.files[0])} /></label>
                {rep.has_system_pdf && <span className="small muted">{rep.system_pdf_name} · {itDateTime(rep.system_pdf_at)}</span>}
                {rep.has_system_pdf && <button className="btn link small" onClick={() => run(() => api.del(`/reports/${id}/system-pdf`), 'File rimosso')}>rimuovi</button>}
              </div>
            )}
            {extracted && (
              <div className={`alert ${extracted.date_mismatch ? 'warn' : extracted.applied ? 'ok' : 'info'}`} style={{ marginBottom: 12, display: 'block' }}>
                <b>{extracted.applied ? 'Sezioni del gestionale compilate dal PDF' : 'Importi letti dal PDF'}</b>{extracted.date && <> ({extracted.format === 'analitico_fatturazione' ? `Riepilogo di analitico fatturazione, ${extracted.documents} documenti, del` : 'Stampa cassa del'} {itDate(extracted.date)}{extracted.date_to && extracted.date_to !== extracted.date && <> al {itDate(extracted.date_to)}</>})</>}: contanti {eur(extracted.cash)}, POS {eur(extracted.pos)}, bonifici {eur(extracted.transfer)}, totale incassato {eur(extracted.total)}.
                {extracted.other > 0 && <span> Altre modalità non classificate: {eur(extracted.other)} ({extracted.modes.filter((m) => m.kind === 'other').map((m) => m.label).join(', ')}).</span>}
                {extracted.stamps > 0 && <span> Di cui bolli: {eur(extracted.stamps)}.</span>}
                {extracted.format === 'analitico_fatturazione' && <span className="muted"> Lettura dalla colonna Pag.: 1 contante, 2 POS/carte, 4 bonifico.</span>}
                {extracted.tolti && <div style={{ marginTop: 6 }}><b>Seconda chiusura del giorno.</b> Il tabulato è dell'intera giornata ({extracted.giornata.documenti} documenti, {eur(extracted.giornata.totale)}): ho tolto {extracted.tolti.documenti} documenti per {eur(extracted.tolti.totale)} già nella chiusura {extracted.tolti.da.map((d) => `n. ${d.report_id}${d.operatore ? ` di ${d.operatore}` : ''}`).join(', ')} (documenti {extracted.tolti.numeri.join(', ')}). Gli importi qui sopra sono dei {extracted.documents} documenti di questa chiusura.</div>}
                {(extracted.warnings || []).map((w) => <span key={w} className="red"> {w}.</span>)}
                {extracted.date_mismatch && <span className="red"> {extracted.date_to && extracted.date_to !== extracted.date && extracted.format === 'analitico_fatturazione' ? 'Il tabulato copre più giorni: stampalo per il solo giorno del rendiconto. Valori non applicati.' : 'La data della stampa non coincide con il giorno del rendiconto: valori non applicati.'}</span>}
                {extracted.confidence < 1 && extracted.format !== 'analitico_fatturazione' && <span className="red"> Tracciato non riconosciuto per intero: controlla i campi.</span>}
                {!extracted.applied && <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn sm" onClick={() => { set({ expected_total: extracted.total ?? '', expected_cash: extracted.cash ?? '', expected_pos: extracted.pos ?? '', expected_transfer: extracted.transfer ?? '' }); setExtracted(null); }}>Usa comunque questi valori</button>
                  <button className="btn sm ghost" onClick={() => setExtracted(null)}>Inserisco a mano</button>
                </div>}
              </div>
            )}
            <div className="form-grid">
              <Field label="Contanti da gestionale"><MoneyInput disabled={!editable} value={form.expected_cash} onChange={(v) => set({ expected_cash: v })} /></Field>
              <Field label="POS da gestionale"><MoneyInput disabled={!editable} value={form.expected_pos} onChange={(v) => set({ expected_pos: v })} /></Field>
              <Field label="Bonifici da gestionale"><MoneyInput disabled={!editable} value={form.expected_transfer} onChange={(v) => set({ expected_transfer: v })} /></Field>
              <Field label="Totale giornata da gestionale" help="Il sistema calcola la differenza di cassa"><MoneyInput disabled={!editable} value={form.expected_total} onChange={(v) => set({ expected_total: v })} /></Field>
              <Field label="di cui bolli" help={rep.stamps_source === 'PDF' ? 'Letti dal PDF del gestionale (riga "Totale bolli"). Esclusi dalla base delle royalty di sede' : 'I 2 euro per accettazione: esclusi dalla base delle royalty di sede'}><MoneyInput disabled={!editable} value={form.stamps_total} onChange={(v) => set({ stamps_total: v === '' ? '' : Math.abs(v) })} /></Field>
            </div>
            {(form.expected_cash !== '' || form.expected_pos !== '' || form.expected_transfer !== '') && (
              <table className="t" style={{ marginTop: 12 }}><thead><tr><th /><th className="num">Rendiconto</th><th className="num">Gestionale</th><th className="num">Differenza</th></tr></thead><tbody>
                {[['Contanti', t.deposit, form.expected_cash], ['POS', t.pos, form.expected_pos], ['Bonifici', t.transfer, form.expected_transfer]].map(([l, a, b]) => (
                  <tr key={l}><td>{l}</td><td className="num">{eur(a)}</td><td className="num">{b === '' ? '–' : eur(b)}</td><td className={`num ${b !== '' && r2(a - Number(b)) ? 'red strong' : 'muted'}`}>{b === '' ? '–' : eur(r2(a - Number(b)))}</td></tr>
                ))}
              </tbody></table>
            )}
            <div style={{ marginTop: 12 }}>
              <Field label="Note"><textarea disabled={!editable} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Anomalie, resi, eventi della giornata" /></Field>
            </div>
          </Card>

          {rep.nonconformities.length > 0 && (
            <Card title="Errori e non conformità collegati" flush>
              <table className="t"><tbody>{rep.nonconformities.map((n) => (
                <tr key={n.id} className="click" onClick={() => nav(`${BASE}/nc/${n.id}`)}>
                  <td>#{n.id} <b>{n.title}</b></td><td><Badge tone={SEVERITY[n.severity]}>{n.severity}</Badge></td>
                  <td className="num"><Badge tone={NC_STATUS[n.status].tone}>{NC_STATUS[n.status].label}</Badge></td>
                </tr>))}</tbody></table>
            </Card>
          )}
        </div>

        <div className="grid side-col">
          <div className="totals">
            <div className="line"><span>Banconote</span><b>{eur(t.notes)}</b></div>
            <div className="line"><span>Monete</span><b>{eur(t.coins)}</b></div>
            <div className="line"><span>Contante contato</span><b>{eur(t.counted)}</b></div>
            <div className="line"><span>Fondo cassa</span><b>– {eur(rep.cash_float)}</b></div>
            <div className="big"><span>Da versare in busta</span><span className={`v ${t.deposit < 0 ? 'red' : ''}`}>{eur(t.deposit)}</span></div>
            <div className="line"><span>POS</span><b>{eur(t.pos)}</b></div>
            <div className="line"><span>Bonifici</span><b>{eur(t.transfer)}</b></div>
            <div className="line" style={{ color: '#fff' }}><span className="strong">Totale giornata</span><b>{eur(t.day)}</b></div>
            {t.diff != null && <div className="line"><span>Differenza vs gestionale</span><b className={t.diff ? 'neg' : ''}>{eur(t.diff)}</b></div>}
            {t.deposit < 0 && <div className="alert err" style={{ marginTop: 10 }}>Il contante è inferiore al fondo cassa. Ricontrolla il conteggio.</div>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
              {editable && <>
                <button className="btn ghost" disabled={busy || !dirty} onClick={save}>{dirty ? 'Salva bozza' : 'Bozza salvata'}</button>
                <button className="btn lg" style={{ background: 'var(--blue)', color: 'var(--jet)' }} disabled={busy || t.deposit < 0} onClick={() => saveThen(() => setModal('envelope'), true)}>
                  {t.deposit > 0 ? 'Registra busta Mondialpol →' : 'Chiudi senza versamento →'}
                </button>
              </>}
              {rep.status === 'CLOSED' && counter && <>
                <button className="btn lg" style={{ background: 'var(--blue)', color: 'var(--jet)' }} disabled={busy} onClick={() => run(async () => { await api.post(`/reports/${id}/process`); openPdf(); }, 'Distinta elaborata')}>Elabora e stampa distinta →</button>
                <button className="btn ghost" style={{ color: '#fff', background: 'transparent', borderColor: 'rgba(255,255,255,.3)' }} disabled={busy} onClick={() => run(() => api.post(`/reports/${id}/unlock`), 'Rendiconto sbloccato')}>Annulla busta e modifica</button>
              </>}
              {rep.status === 'PROCESSED' && <>
                {reviewer && Number(rep.cash_to_deposit) > 0 && <button className="btn lg" style={{ background: 'var(--blue)', color: 'var(--jet)' }} onClick={() => setModal('pickup')}>Registra operazione logistica →</button>}
                {reviewer && Number(rep.cash_to_deposit) === 0 && <button className="btn lg" style={{ background: 'var(--silk)', color: 'var(--jet)' }} onClick={() => setModal('verify')}>Chiudi con verifica (nessun contante)</button>}
                <button className="btn lg" style={{ background: 'var(--silk)', color: 'var(--jet)' }} onClick={openCustody}>Stampa catena di custodia</button>
                <button className="btn ghost" style={{ color: '#fff', background: 'transparent', borderColor: 'rgba(255,255,255,.3)' }} onClick={openPdf}>Ristampa distinta</button>
              </>}
              {reviewer && rep.status === 'PICKED_UP' && (
                <button className="btn lg" style={{ background: 'var(--silk)', color: 'var(--jet)' }} onClick={() => setModal('verify')}>Riconteggio e verifica →</button>
              )}
              {can(user, 'SUPERADMIN', 'ADMIN') && rep.status === 'VERIFIED' && (
                <Link className="btn lg" style={{ background: 'var(--silk)', color: 'var(--jet)' }} to={`${BASE}/cassaforte`}>Vai alla cassaforte</Link>
              )}
              {reviewer && ['CLOSED', 'PROCESSED', 'PICKED_UP', 'VERIFIED'].includes(rep.status) && (
                <button className="btn ghost" style={{ color: '#ffd9d4', background: 'transparent', borderColor: 'rgba(255,180,171,.4)' }} onClick={() => setModal('undo')}>Annulla ultimo passaggio</button>
              )}
            </div>
          </div>

          {rep.envelope_code && (
            <div className="envelope">
              <h3>Busta Mondialpol</h3>
              <div className="code" style={{ marginTop: 6 }}>{rep.envelope_code}</div>
              <div className="small muted">Registrata il {itDateTime(rep.envelope_at)}</div>
              {rep.pickup_operator && <div className="small" style={{ marginTop: 8 }}>Consegnata dalla logistica (<b>{rep.pickup_operator}</b>) il {itDateTime(rep.pickup_at)}</div>}
              {rep.verified_amount != null && <div className="small" style={{ marginTop: 4 }}>Riconteggiati <b>{eur(rep.verified_amount)}</b> il {itDateTime(rep.verified_at)} da {rep.verified_by_name}{rep.verified_difference ? <span className="red"> (differenza {eur(rep.verified_difference)})</span> : ''}</div>}
              {rep.deposit_number && <div className="small" style={{ marginTop: 4 }}>Versamento <b>{rep.deposit_number}</b></div>}
            </div>
          )}

          <Card title="Tracciamento">
            <ul className="timeline">
              {rep.events.map((e) => (
                <li key={e.id}>
                  <div className="ev">{EVENT_LABEL[e.event] || e.event}</div>
                  {e.detail && <div className="small">{e.detail}</div>}
                  <div className="small muted">{itDateTime(e.at)} · {e.full_name}</div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {modal === 'envelope' && <EnvelopeModal rep={{ ...rep, cash_to_deposit: t.deposit, receipts: form.receipts.filter(conImporto), transfers: form.transfers.filter((x) => conImporto(x) || x.cro) }} onClose={() => setModal(null)} onDone={async () => { setModal(null); toast('Busta registrata'); await reload(); }} />}
      {modal === 'pickup' && <PickupModal id={id} onClose={() => setModal(null)} onDone={async () => { setModal(null); toast('Operazione logistica registrata'); await reload(); }} />}
      {modal === 'verify' && <VerifyModal rep={rep} onClose={() => setModal(null)} onDone={async (diff) => { setModal(null); toast(diff ? 'Verificato: aperta non conformità per la differenza' : 'Verificato, in cassaforte'); await reload(); }} />}
      {modal === 'undo' && <PromptModal title={`Annulla: ${STATUS_LABELS[rep.status]}`} label={`Il rendiconto torna al passaggio precedente. Motivazione (resta nel tracciamento)`} confirmText="Annulla passaggio" danger minLength={5}
        onClose={() => setModal(null)} onConfirm={async (reason) => { await api.post(`/reports/${id}/undo`, { reason }); toast('Passaggio annullato'); await reload(); }} />}
      {modal === 'delete' && (editable && !admin
        ? <PromptModal title="Elimina bozza" label="Conferma scrivendo ELIMINA" confirmText="Elimina" danger minLength={7} onClose={() => setModal(null)}
          onConfirm={async (v) => { if (v.toUpperCase() !== 'ELIMINA') throw new Error('Scrivi ELIMINA per confermare'); await api.del(`/reports/${id}`); toast('Bozza eliminata'); nav(`${BASE}/rendiconti`); }} />
        : <PromptModal title="Elimina rendiconto" label={`Stato: ${STATUS_LABELS[rep.status] || rep.status}${rep.envelope_code ? `, busta ${rep.envelope_code}` : ''}. Motivazione (resta nel registro attività)`}
          placeholder="es. rendiconto duplicato, inserito sulla sede sbagliata" confirmText="Elimina definitivamente" danger minLength={editable ? 1 : 5} onClose={() => setModal(null)}
          onConfirm={async (reason) => { await api.del(`/reports/${id}`, { reason }); toast('Rendiconto eliminato'); nav(`${BASE}/rendiconti`); }} />)}
      {modal === 'nc' && <NcCreateModal report={rep} onClose={() => setModal(null)} onDone={async (ncId) => { setModal(null); toast(`Aperta non conformità #${ncId}`); await reload(); }} />}
    </div>
  );
}

function EnvelopeModal({ rep, onClose, onDone }) {
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const needs = rep.cash_to_deposit > 0;
  // Conferme prima di registrare (richiesta del CEO, 05/11/2026): dati corretti; nessun POS / nessun bonifico se non inseriti;
  // giornata a 0 euro se non c'è alcun incasso. Il PDF della chiusura cassa del gestionale è obbligatorio.
  const nPos = (rep.receipts || []).length, nTr = (rep.transfers || []).length;
  const totPos = r2((rep.receipts || []).reduce((a, x) => a + Number(x.amount || 0), 0)), totTr = r2((rep.transfers || []).reduce((a, x) => a + Number(x.amount || 0), 0));
  const nStorni = [...(rep.receipts || []), ...(rep.transfers || [])].filter(storno).length;
  const zero = Number(rep.cash_to_deposit) === 0 && nPos === 0 && nTr === 0;
  // v0.99.65: giornata di soli storni, senza incassi: il PDF del gestionale non serve
  const soloStorni = Number(rep.cash_to_deposit) === 0 && nStorni > 0 && nStorni === nPos + nTr;
  const [ck, setCk] = useState({ dati: false, pos: false, bon: false, zero: false });
  const okConferme = ck.dati && (nPos > 0 || ck.pos) && (nTr > 0 || ck.bon) && (!zero || ck.zero);
  const go = async () => {
    setBusy(true); setErr(null);
    try { await api.post(`/reports/${rep.id}/envelope`, { ...(needs ? { code, confirm } : {}), conferma_dati: ck.dati, conferma_no_pos: ck.pos, conferma_no_bonifici: ck.bon, conferma_zero: ck.zero }); onDone(); } catch (e) { setErr(e); }
    setBusy(false);
  };
  return (
    <Modal title={needs ? 'Registra la busta Mondialpol' : zero ? 'Chiusura della giornata a 0 euro' : 'Chiusura senza versamento'} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Annulla</button>
      <button className="btn" disabled={busy || !okConferme || (!rep.has_system_pdf && !(zero && ck.zero) && !soloStorni) || (needs && (!code || !confirm))} onClick={go}>Registra</button>
    </>}>
      <ErrorBox error={err} />
      {!rep.has_system_pdf && !(zero && ck.zero) && !soloStorni && <div className="alert warn" style={{ marginBottom: 12 }}><b>Manca il PDF della chiusura cassa del gestionale (GIPO).</b> Caricalo nella sezione "Chiusura cassa del gestionale" prima di registrare: è obbligatorio{zero ? ', salvo cassa a zero confermata qui sotto' : ''}.</div>}
      <div className="card riepilogo-conferma" style={{ padding: 12, marginBottom: 12 }}>
        <div className="small muted" style={{ marginBottom: 6 }}>Riepilogo da confermare</div>
        <div className="line"><span>Contante da versare</span><b>{eur(rep.cash_to_deposit)}</b></div>
        <div className="line"><span>Scontrini POS</span><b>{nPos} {nPos === 1 ? 'scontrino' : 'scontrini'}{nPos ? `, ${eur(totPos)}` : ''}</b></div>
        <div className="line"><span>Bonifici</span><b>{nTr} {nTr === 1 ? 'bonifico' : 'bonifici'}{nTr ? `, ${eur(totTr)}` : ''}</b></div>
        {nStorni > 0 && <div className="alert warn" style={{ margin: '8px 0 0' }}>{nStorni === 1 ? 'Il rendiconto contiene uno storno' : `Il rendiconto contiene ${nStorni} storni`} (importi negativi): totale della giornata {eur(r2(Number(rep.cash_to_deposit) + totPos + totTr))}.</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
          <label className="check-riga"><input type="checkbox" checked={ck.dati} onChange={(e) => setCk({ ...ck, dati: e.target.checked })} /><span>Confermo che i dati inseriti (contanti, scontrini, bonifici) sono corretti e corrispondono alla chiusura del gestionale.</span></label>
          {nPos === 0 && <label className="check-riga"><input type="checkbox" checked={ck.pos} onChange={(e) => setCk({ ...ck, pos: e.target.checked })} /><span>Non ho inserito scontrini POS: confermo che nella giornata non ci sono stati incassi POS.</span></label>}
          {nTr === 0 && <label className="check-riga"><input type="checkbox" checked={ck.bon} onChange={(e) => setCk({ ...ck, bon: e.target.checked })} /><span>Non ho inserito bonifici: confermo che nella giornata non ci sono stati bonifici.</span></label>}
          {zero && <label className="check-riga"><input type="checkbox" checked={ck.zero} onChange={(e) => setCk({ ...ck, zero: e.target.checked })} /><span>Confermo la chiusura della giornata a 0 euro: nessun incasso.</span></label>}
        </div>
      </div>
      {needs ? <>
        <div className="alert warn" style={{ marginBottom: 14 }}>Inserisci in busta <b>{eur(rep.cash_to_deposit)}</b>, sigillala e leggi il codice a barre. Il codice va inserito due volte: con il lettore basta una seconda scansione.</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="Codice busta">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="mono" autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase().trim())} placeholder="Scansiona o digita" style={{ fontSize: 18 }} />
              <ScanButton onCode={(c) => setCode(c.toUpperCase())} />
            </div>
          </Field>
          <Field label="Conferma codice busta">
            <input className="mono" value={confirm} onChange={(e) => setConfirm(e.target.value.toUpperCase().trim())} onPaste={(e) => e.preventDefault()} placeholder="Seconda lettura" style={{ fontSize: 18 }} />
          </Field>
          {code && confirm && code !== confirm && <div className="small red">I due codici non coincidono</div>}
        </div>
      </> : <div className="alert info">{zero ? 'Giornata senza incassi: il rendiconto si chiude a 0 euro, senza busta.' : 'Nessun contante da versare oltre il fondo cassa: il rendiconto si chiude senza busta.'}</div>}
    </Modal>
  );
}

function PickupModal({ id, onClose, onDone }) {
  const [name, setName] = useState('');
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [at, setAt] = useState(now);
  const [err, setErr] = useState(null);
  const go = async () => {
    setErr(null);
    try { await api.post(`/reports/${id}/pickup`, { operator_name: name, picked_at: new Date(at).toISOString() }); onDone(); } catch (e) { setErr(e); }
  };
  return (
    <Modal title="Operazione logistica: busta ricevuta in cassaforte" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Annulla</button>
      <button className="btn" disabled={name.trim().length < 3} onClick={go}>Registra</button>
    </>}>
      <ErrorBox error={err} />
      <p className="small">Registra chi ti ha consegnato la busta sigillata. Verifica codice a barre e sigillo, poi firmate entrambi il modulo Catena di custodia.</p>
      <div className="form-grid">
        <Field label="Operatore logistica (nome e cognome)"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Mario Rossi (Mondialpol)" /></Field>
        <Field label="Data e ora consegna"><input type="datetime-local" value={at} max={now} onChange={(e) => setAt(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function VerifyModal({ rep, onClose, onDone }) {
  const [amount, setAmount] = useState(rep.cash_to_deposit);
  const [note, setNote] = useState('');
  const [err, setErr] = useState(null);
  const diff = r2(Number(amount || 0) - Number(rep.cash_to_deposit));
  const go = async () => {
    setErr(null);
    try { await api.post(`/reports/${rep.id}/verify`, { amount: Number(amount), note: note || null }); onDone(diff); } catch (e) { setErr(e); }
  };
  return (
    <Modal title="Riconteggio e verifica" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Annulla</button>
      <button className="btn" disabled={amount === ''} onClick={go}>Conferma verifica</button>
    </>}>
      <ErrorBox error={err} />
      <p>Busta <span className="mono strong">{rep.envelope_code || '–'}</span>, importo in distinta <b>{eur(rep.cash_to_deposit)}</b>. Apri la busta, riconta e registra l'importo effettivo: chiude il ciclo del rendiconto e mette il contante in cassaforte per il prossimo versamento.</p>
      <div className="form-grid">
        <Field label="Importo riconteggiato"><MoneyInput value={amount} onChange={setAmount} autoFocus /></Field>
        <Field label="Note (facoltative)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="es. banconota da 20 falsa ritirata" /></Field>
      </div>
      {diff !== 0 && <div className="alert warn" style={{ marginTop: 12 }}>Differenza di {eur(diff)}: alla conferma si apre in automatico un errore da gestire con la sede.</div>}
    </Modal>
  );
}

export function NcCreateModal({ report, siteId, onClose, onDone }) {
  const [f, setF] = useState({ kind: 'ERRORE', severity: 'MEDIA', title: '', description: '', due_date: '' });
  const [err, setErr] = useState(null);
  const go = async () => {
    setErr(null);
    try {
      const r = await api.post('/nc', { ...f, due_date: f.due_date || null, report_id: report?.id || null, site_id: report ? undefined : siteId ? Number(siteId) : null });
      onDone(r.id);
    } catch (e) { setErr(e); }
  };
  return (
    <Modal title={report ? `Segnalazione su ${report.site_name} del ${itDate(report.report_date)}` : 'Nuova segnalazione'} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Annulla</button>
      <button className="btn" disabled={f.title.length < 4 || f.description.length < 5} onClick={go}>Apri segnalazione</button>
    </>}>
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Tipo"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="ERRORE">Errore</option><option value="NON_CONFORMITA">Non conformità</option></select></Field>
        <Field label="Gravità"><select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}><option>BASSA</option><option>MEDIA</option><option>ALTA</option></select></Field>
        <Field label="Risposta entro"><input type="date" value={f.due_date} min={today()} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
        <Field label="Oggetto"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="es. Scontrino POS non registrato" autoFocus /></Field>
        <Field label="Descrizione"><textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Cosa è successo, cosa si chiede alla sede" /></Field>
      </div>
    </Modal>
  );
}

// Stato dell'ascolto della casella POS dentro la scheda "Scontrini POS" (v0.99.47)
function PosCasella({ box, data, presenti, id }) {
  if (!box) return <div className="small muted" style={{ padding: '8px 14px' }}>Lettura della casella POS…</div>;
  const riga = { padding: '8px 14px', borderBottom: '1px solid var(--line, #e5eaec)' };
  const arrivate = box.chiusure || [];
  return (
    <div className="small" style={riga}>
      {!box.configurata ? <span className="muted">Casella {box.casella} non collegata: la lettura della posta non è configurata sulla Suite. Inserisci gli scontrini a mano.</span>
        : !(box.tml_sede || []).length ? <span style={{ color: 'var(--amber, #b26a00)' }}>Per abbinare gli scontrini di {box.casella} a questa sede manca il numero TML del POS: si imposta in Sedi e fondo cassa &gt; Terminali POS.</span>
          : <span className="muted">In ascolto su <b>{box.casella}</b> ogni minuto, per il {itDate(data)} e {box.tml_sede.length === 1 ? 'il terminale TML' : 'i terminali TML'} <b>{box.tml_sede.join(', ')}</b>{box.ultima_lettura ? ` · ultima lettura ${itDateTime(box.ultima_lettura)}` : ''}.</span>}
      {box.errore && <div style={{ color: 'var(--red)', marginTop: 4 }}>Casella non letta: {box.errore}</div>}
      {arrivate.map((c) => (
        <div key={c.inbox_id} style={{ marginTop: 4 }}>
          <Badge tone={c.in_altro_rendiconto ? 'mauve' : presenti.has(c.inbox_id) ? 'green' : Number(c.totale) > 0 ? 'blue' : 'grey'}>{c.in_altro_rendiconto ? `già nel rendiconto n. ${c.report_id}` : presenti.has(c.inbox_id) ? 'nel rendiconto' : Number(c.totale) > 0 ? 'arrivata' : 'chiusura a zero'}</Badge>{' '}
          Chiusura TML {c.tml_letto}{c.numero ? ` n. ${c.numero}` : ''} del {itDate(c.data)}{c.ora ? ` ore ${c.ora}` : ''}: <b>{eur(c.totale)}</b> · ricevuta {itDateTime(c.ricevuta_il)}{c.mittente ? ` da ${c.mittente}` : ''}{' '}
          <a href={`${API_BASE}/reports/${id}/pos-casella/${c.inbox_id}/file`} target="_blank" rel="noopener noreferrer">apri lo scontrino</a>
          {c.dettaglio && <span style={{ color: 'var(--amber, #b26a00)' }}> · {c.dettaglio}</span>}
        </div>))}
      {(box.messaggi || []).length > 0 && <details style={{ marginTop: 4 }}><summary className="muted" style={{ cursor: 'pointer' }}>Ultimi messaggi arrivati alla casella ({box.messaggi.length})</summary>
        {box.messaggi.map((m, i) => <div key={i} style={{ marginTop: 3 }}>{itDateTime(m.received_at)}{m.from_email ? ` da ${m.from_email}` : ''}{m.subject ? ` · "${m.subject}"` : ''}: {m.esito}</div>)}</details>}
      {box.non_letti_24h > 0 && <div style={{ marginTop: 4, color: 'var(--amber, #b26a00)' }}>{box.non_letti_24h === 1 ? 'È arrivato 1 scontrino' : `Sono arrivati ${box.non_letti_24h} scontrini`} nelle ultime 24 ore che non si {box.non_letti_24h === 1 ? 'è potuto' : 'sono potuti'} leggere (TML, data o totale non leggibili): se è di questa sede, rimandalo più nitido oppure inserisci gli importi a mano.</div>}
      {(box.senza_sede || []).map((c) => <div key={c.inbox_id} style={{ marginTop: 4, color: 'var(--amber, #b26a00)' }}>Arrivata una chiusura del {itDate(data)} con TML {c.tml_letto} ({eur(c.totale)}) che non è associato a nessuna sede: se è di questa sede, aggiungi il TML in Sedi e fondo cassa.</div>)}
    </div>
  );
}

// Conto economico di sede (P&L) nel Controllo di gestione di Finance Management (programma "anagrafica unica", decisioni 11 e 12 del CEO,
// 08/11/2026). Ricavi = produzione (Retail per sede, Service al Laboratorio), Incassi Cash come controllo, costi diretti di sede, quota dei
// costi centrali ripartita sui ricavi, margine e confronto con lo stesso periodo dell'anno precedente. Ogni cella apre le righe che la
// compongono con il modulo di provenienza; una fonte non disponibile si vede come tale (mai uno zero). Calcoli sul server
// (GET /api/finance/controllo/conto-economico). v0.68.1: le stime commerciali del Service non entrano nei ricavi (riga "Stime commerciali
// (non sommate)" sotto il totale), il KPI dei ricavi mostra la composizione dell'effettivo e ogni KPI dice da dove viene. v0.68.4: le stime
// sono dei soli clienti ATTIVI e in pro quota sul periodo; la "Proiezione FY" (fatturato atteso pieno) è una riga a parte, mai sommata.
import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs, fileUrl } from '../api.js';
import { base } from '../paths.js';
import { useApi, useToast, Card, Kpi, Modal, Badge, Icon, Loading, ErrorBox } from '../components/ui.jsx';
import { eur } from '../format.js';

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const pct = (v) => (v == null ? '' : `${Number(v).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`);
const delta = (v) => (v == null ? null : <span className={v >= 0 ? 'green' : 'red'}>{v > 0 ? '+' : ''}{pct(v)}</span>);
// Confronto con l'anno prima: senza nessun dato nella Suite si dice, invece di mostrare 0,00 € (v0.68.1)
const Prec = ({ v, vuoto, et, d, inline }) => { const t = vuoto ? <span className="muted">anno prima: nessun dato nella Suite</span> : <>{et}: {eur(v)} {delta(d)}</>; return inline ? t : <div className="small">{t}</div>; };
// "Da dove viene": fonti e periodo del KPI (riga breve con il dettaglio nel tooltip)
const DaDove = ({ righe }) => (righe?.length ? <div className="small muted dadove" title={righe.join('\n')} data-testid="pl-dadove">Da dove viene: {righe[0]}{righe.length > 1 ? ` (+${righe.length - 1})` : ''}</div> : null);
const NonDisp = ({ nota }) => <span title={nota}><Badge tone="red">non disponibile</Badge></span>;

// Dettaglio di una cella: le righe che la compongono, con modulo di provenienza e collegamento
function Dettaglio({ titolo, righe, nota, onClose }) {
  const tot = righe.reduce((a, r) => a + (r.importo || 0), 0);
  const daInd = righe.filter((r) => r.importo == null).length;
  return (
    <Modal title={titolo} wide onClose={onClose} footer={<button className="btn" onClick={onClose}>Chiudi</button>}>
      {nota && <p className="small muted" style={{ marginTop: 0 }}>{nota}</p>}
      {righe.length ? (
        <div className="table-wrap"><table className="t" data-testid="pl-dettaglio">
          <thead><tr><th>Modulo</th><th>Data / periodo</th><th>Descrizione</th><th className="num">Importo</th></tr></thead>
          <tbody>
            {righe.map((r, i) => <tr key={i}><td className="small">{r.modulo}{r.sede ? <div className="muted">{r.sede}</div> : null}{r.centrale ? <div className="muted">{r.centrale}</div> : null}</td><td className="small mono">{r.data}</td>
              <td className="small">{r.link ? (r.link.startsWith('/finance') ? <Link to={r.link}>{r.descrizione}</Link> : <a href={r.link}>{r.descrizione}</a>) : r.descrizione}{r.stima ? <> <Badge tone="mauve">stima</Badge></> : null}</td>
              <td className="num">{r.importo == null ? <Badge tone="mauve">da indicare</Badge> : eur(r.importo)}</td></tr>)}
            <tr><td colSpan={3} className="strong">Totale{daInd ? ` (${daInd} da indicare)` : ''}</td><td className="num strong">{eur(tot)}</td></tr>
          </tbody>
        </table></div>
      ) : <div className="empty">Nessuna riga nel periodo.</div>}
    </Modal>
  );
}

// v0.99.90 · Dipendenti senza sede di lavoro: si assegna la sede (nomi e mansioni, mai importi). Riservato a CEO e CFO.
function SenzaSede({ onClose }) {
  const d = useApi('/controllo/personale-senza-sede');
  const sedi = (useApi('/controllo/sedi').data || []).filter((s) => s.active !== false);
  const toast = useToast();
  const [scelte, setScelte] = useState({}); const [busy, setBusy] = useState(false); const [fatto, setFatto] = useState(false);
  const righe = d.data?.righe || [];
  const salva = async () => {
    setBusy(true);
    try { let n = 0; for (const [id, site] of Object.entries(scelte)) { if (!site) continue; await api.put(`/controllo/personale/${id}/sede`, { site_id: Number(site) }); n += 1; }
      toast(`${n} ${n === 1 ? 'sede assegnata' : 'sedi assegnate'}`); setFatto(true); setScelte({}); d.reload(); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const n = Object.values(scelte).filter(Boolean).length;
  return (
    <Modal title="Dipendenti senza sede di lavoro" wide onClose={() => onClose(fatto)} footer={<><button className="btn ghost" onClick={() => onClose(fatto)}>Chiudi</button><button className="btn" disabled={!n || busy} onClick={salva}>Assegna {n || ''} {n === 1 ? 'sede' : 'sedi'}</button></>}>
      <p className="small muted" style={{ marginTop: 0 }}>La sede scelta diventa la sede di lavoro del contratto in Gestione del Personale: da quel momento il costo della persona entra nel conto economico di quella sede. Chi lavora per tutta la rete resta sulla sede direzionale.</p>
      <ErrorBox error={d.error} />
      {d.data && !d.data.disponibile && <div className="alert warn small">{d.data.nota}</div>}
      {!d.data ? <Loading /> : righe.length ? (
        <div style={{ maxHeight: '52vh', overflow: 'auto' }}><table className="t" data-testid="senza-sede">
          <thead><tr><th>Dipendente</th><th>Mansione</th><th>Sede di lavoro</th></tr></thead>
          <tbody>{righe.map((r) => <tr key={r.id}><td className="strong">{r.last_name} {r.first_name}</td><td className="small">{r.job_title || <span className="muted">non indicata</span>}</td>
            <td><select value={scelte[r.id] || ''} onChange={(e) => setScelte({ ...scelte, [r.id]: e.target.value })} aria-label={`Sede di ${r.last_name}`}><option value="">Scegli la sede</option>{sedi.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></td></tr>)}</tbody>
        </table></div>
      ) : <div className="empty">Tutti i dipendenti hanno una sede di lavoro.</div>}
    </Modal>
  );
}

export default function ContoEconomico() {
  const [sp, setSp] = useSearchParams();
  const oggi = new Date();
  const anno = Number(sp.get('anno') || oggi.getFullYear());
  const mese = sp.has('mese') ? sp.get('mese') : String(oggi.getMonth() + 1);
  const sede = sp.get('sede') || '';
  const set = (k, v) => { const n = new URLSearchParams(sp); if (v === '' || v == null) { if (k === 'mese') n.set('mese', ''); else n.delete(k); } else n.set(k, v); setSp(n, { replace: true }); };
  const q = qs({ anno, mese, site_id: sede });
  const d = useApi(`/controllo/conto-economico${q}`);
  const [det, setDet] = useState(null);
  const x = d.data;
  const anni = [oggi.getFullYear() + 1, oggi.getFullYear(), oggi.getFullYear() - 1, oggi.getFullYear() - 2, oggi.getFullYear() - 3];
  const disp = (k) => x?.fonti?.[k]?.disponibile !== false;
  const label = (k) => x.righe.find((r) => r.key === k)?.label || k;
  const apri = (k, c) => setDet({ titolo: `${label(k)} · ${c ? c.sede.name : 'tutte le sedi'} · ${x.periodo.etichetta}`, nota: x.fonti[k]?.nota, righe: c ? c.voci[k].righe : x.colonne.flatMap((cc) => cc.voci[k].righe.map((r) => ({ ...r, sede: cc.sede.name }))) });
  const apriCentrali = (k) => setDet({ titolo: `Costi centrali · ${label(k)} · ${x.periodo.etichetta}`, nota: x.fonti[k]?.nota, righe: x.centrali.voci[k].righe });
  const Cell = ({ k, c }) => {
    if (!disp(k)) return <td className="num"><NonDisp nota={x.fonti[k]?.nota} /></td>;
    const v = c ? c.voci[k] : null;
    const imp = c ? v.importo : x.totale.voci[k];
    const daInd = c ? v.da_indicare : x.colonne.reduce((a, cc) => a + cc.voci[k].da_indicare, 0);
    const n = c ? v.righe.length : x.colonne.reduce((a, cc) => a + cc.voci[k].righe.length, 0);
    return <td className="num"><button className="linklike" onClick={() => apri(k, c)} title={n ? `${n} righe: apri il dettaglio` : 'Nessuna riga'}>{eur(imp)}</button>{daInd ? <div><Badge tone="mauve">{daInd} da indicare</Badge></div> : null}</td>;
  };
  const cols = x?.colonne || [];
  // v0.99.90: senza una sede scelta il prospetto voce per voce mostra il totale della rete; le sedi stanno nella tabella sopra, una per riga
  const colsV = sede ? cols : [];
  const [senzaSede, setSenzaSede] = useState(false);
  const tot = x?.totale;
  const comp = tot?.composizione;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Conto economico di sede</h1><div className="sub">Ricavi di produzione, costi diretti, quota dei costi centrali ripartita sui ricavi e margine per sede, con il confronto dell'anno precedente.</div></div>
        <div className="row">
          <select style={{ width: "auto" }} value={anno} onChange={(e) => set('anno', e.target.value)} aria-label="Anno">{anni.map((a) => <option key={a} value={a}>{a}</option>)}</select>
          <select style={{ width: "auto" }} value={mese} onChange={(e) => set('mese', e.target.value)} aria-label="Mese"><option value="">Anno intero</option>{MESI.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          <select style={{ width: "auto" }} value={sede} onChange={(e) => set('sede', e.target.value)} aria-label="Sede"><option value="">Tutte le sedi</option>{(x?.sedi || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <a className="btn ghost" href={fileUrl(`/controllo/conto-economico/export.xlsx${q}`)}><Icon name="download" />XLSX</a>
          <a className="btn ghost" href={fileUrl(`/controllo/conto-economico/export.pdf${q}`)} target="_blank" rel="noreferrer"><Icon name="print" />PDF</a>
        </div>
      </div>
      {d.error && <ErrorBox error={d.error} />}
      {!x ? (!d.error && <Loading />) : (
        <>
          {x.righe.filter((r) => !disp(r.key)).length > 0 && (
            <div className="alert warn" style={{ marginBottom: 12, flexDirection: 'column', gap: 2 }}>
              <b>Fonti non disponibili (righe segnate "non disponibile", non contate come zero):</b>
              {x.righe.filter((r) => !disp(r.key)).map((r) => <div key={r.key} className="small">· {r.label}: {x.fonti[r.key].nota}</div>)}
            </div>
          )}
          {(x.avvisi || []).map((a, i) => <div key={i} className="alert warn small" style={{ marginBottom: 8 }}>{a}</div>)}
          <div className="grid g4" style={{ marginBottom: 16 }} data-testid="pl-kpi">
            <Kpi label={`Ricavi · ${x.periodo.etichetta}`} value={eur(tot.ricavi)} foot={<>
              <div className="small" data-testid="pl-composizione">effettivo: Retail{comp?.retail_gipo ? ' GIPO' : ''} {eur(comp?.retail)} · Service{comp?.service_fonti?.length === 1 && comp.service_fonti[0] === 'SYNCLAB' ? ' Synclab (produzione accettata)' : comp?.service_fonti?.length ? ` (${comp.service_fonti.join(', ').toLowerCase()})` : ''} {eur(comp?.service)} · stime escluse {eur(comp?.stime?.importo)} · proiezione FY {comp?.proiezione?.anno || ''} a parte</div>
              <Prec v={tot.precedente?.ricavi} vuoto={tot.precedente?.vuoto} et={x.precedente.etichetta} d={tot.variazione_ricavi} />
              <DaDove righe={x.da_dove?.ricavi} /></>} />
            <Kpi label="Costi diretti di sede" value={eur(tot.costi_diretti)} foot={<>{tot.budget?.costi != null ? <div className="small">budget {eur(tot.budget.costi)} · {pct(tot.budget.pct_costi)}</div> : null}{x.personale === 'NASCOSTO' ? <div className="small">prima del personale</div> : null}<DaDove righe={x.da_dove?.costi_diretti} /></>} />
            <Kpi accent label="Margine delle sedi (prima dei costi centrali)" value={eur(tot.margine_prima_dei_centrali)} foot={<>{tot.ricavi ? `${pct(tot.margine_prima_dei_centrali / tot.ricavi * 100)} dei ricavi` : ''}{tot.budget?.margine != null ? <div className="small">budget {eur(tot.budget.margine)} · scostamento <span className={tot.budget.scost_margine >= 0 ? 'green' : 'red'}>{eur(tot.budget.scost_margine)}</span></div> : <div className="small muted">nessun budget di sede per il {x.periodo.anno}</div>}</>} />
            <Kpi label="Costi centrali e margine finale" value={tot.margine == null ? 'n.d.' : eur(tot.margine)} foot={<>costi centrali {eur(tot.costi_centrali)} · <Prec v={tot.precedente?.margine} vuoto={tot.precedente?.vuoto} et={x.precedente.etichetta} d={tot.variazione_margine} inline /><DaDove righe={x.da_dove?.margine} /></>} />
          </div>
          {x.personale === 'NASCOSTO' && <div className="alert info small" style={{ marginBottom: 12 }}>Il costo del personale è riservato a CEO e CFO: in questo prospetto costi e margini sono prima del personale.</div>}
          {(x.fonti.personale?.senza_sede > 0 || x.centrali.voci.pagamenti.righe.length > 0) && (
            <div className="alert warn" style={{ marginBottom: 12, flexDirection: 'column', gap: 4 }} data-testid="pl-da-sistemare">
              <b>Da sistemare perché il margine di sede sia vero</b>
              {x.fonti.personale?.senza_sede > 0 && <div className="small">· {x.fonti.personale.senza_sede} dipendenti senza sede di lavoro: il loro costo è tra i costi centrali. <button className="linklike" onClick={() => setSenzaSede(true)}>Assegna la sede</button></div>}
              {x.centrali.voci.pagamenti.righe.length > 0 && <div className="small">· {x.centrali.voci.pagamenti.righe.length} pagamenti autorizzati senza sede ({eur(x.centrali.voci.pagamenti.importo)}): <button className="linklike" onClick={() => apriCentrali('pagamenti')}>apri l'elenco</button> e, da ogni istanza, indica la sede o segnala "fuori dal conto economico".</div>}
            </div>
          )}
          {!sede && (
            <div style={{ marginBottom: 16 }}><Card title={`Sedi · ${x.periodo.etichetta}`} flush>
              <table className="t" data-testid="pl-sedi">
                <thead><tr><th>Sede</th><th className="num">Ricavi</th><th className="num">Costi diretti</th><th className="num">Margine di sede</th><th className="num">%</th><th className="num">Budget margine</th><th className="num">Scostamento</th><th className="num">Dopo i costi centrali</th></tr></thead>
                <tbody>
                  {[...cols].sort((a, b) => (b.margine_diretto ?? 0) - (a.margine_diretto ?? 0)).map((c) => (
                    <tr key={c.sede.id}>
                      <td><button className="linklike strong" onClick={() => set('sede', String(c.sede.id))}>{c.sede.name}</button>{x.laboratorio?.id === c.sede.id ? <span className="small muted"> · Laboratorio</span> : null}{c.parziale ? <> <Badge tone="mauve">parziale</Badge></> : null}</td>
                      <td className="num">{eur(c.ricavi)}</td><td className="num">{eur(c.costi_diretti)}</td>
                      <td className={`num strong ${c.margine_diretto < 0 ? 'red' : ''}`}>{eur(c.margine_diretto)}</td>
                      <td className="num small">{c.ricavi ? pct(c.margine_diretto / c.ricavi * 100) : ''}</td>
                      <td className="num small">{c.budget?.margine != null ? eur(c.budget.margine) : <span className="muted">–</span>}</td>
                      <td className="num small">{c.budget?.scost_margine != null ? <span className={c.budget.scost_margine >= 0 ? 'green' : 'red'}>{eur(c.budget.scost_margine)}</span> : <span className="muted">–</span>}</td>
                      <td className="num small">{c.margine == null ? <span className="muted">n.d.</span> : eur(c.margine)}</td>
                    </tr>
                  ))}
                  <tr className="pl-sum"><td>Totale delle sedi</td><td className="num">{eur(tot.ricavi)}</td><td className="num">{eur(tot.costi_diretti)}</td><td className="num">{eur(tot.margine_prima_dei_centrali)}</td><td className="num small">{tot.ricavi ? pct(tot.margine_prima_dei_centrali / tot.ricavi * 100) : ''}</td>
                    <td className="num small">{tot.budget?.margine != null ? eur(tot.budget.margine) : ''}</td><td className="num small">{tot.budget?.scost_margine != null ? eur(tot.budget.scost_margine) : ''}</td><td className="num small">{tot.margine == null ? 'n.d.' : eur(tot.margine)}</td></tr>
                </tbody>
              </table>
              <div className="small muted" style={{ padding: '8px 14px' }}>Il margine di sede è ricavi meno costi diretti: è il numero su cui si giudica la sede. La colonna "dopo i costi centrali" toglie la quota dei costi di struttura, ripartita sui ricavi. Scegli una sede per il prospetto voce per voce.</div>
            </Card></div>
          )}
          {sede && <div style={{ marginBottom: 8 }}><button className="btn ghost sm" onClick={() => set('sede', '')}>Tutte le sedi</button></div>}
          <Card title={`${sede ? 'Conto economico' : 'Conto economico della rete, voce per voce'} · ${x.periodo.etichetta}${x.filtro_sede ? ` · ${cols[0]?.sede.name || ''}` : ''}`} flush>
            <div className="table-wrap"><table className="t pl" data-testid="conto-economico">
              <thead><tr><th>Voce</th>{colsV.map((c) => <th key={c.sede.id} className="num">{c.sede.name}{x.laboratorio?.id === c.sede.id ? <div className="small muted">Laboratorio</div> : null}</th>)}{!x.filtro_sede && <th className="num">Totale</th>}</tr></thead>
              <tbody>
                <tr className="pl-group"><td colSpan={colsV.length + 2}>Ricavi (produzione)</td></tr>
                {x.righe.filter((r) => r.gruppo === 'RICAVI').map((r) => r.key).map((k) => <tr key={k}><td>{label(k)}</td>{colsV.map((c) => <Cell key={c.sede.id} k={k} c={c} />)}{!x.filtro_sede && <Cell k={k} c={null} />}</tr>)}
                <tr className="pl-sum"><td>Totale ricavi <span className="small muted">(produzione effettiva; incassi di Cash dove manca)</span></td>{colsV.map((c) => <td key={c.sede.id} className="num">{eur(c.ricavi)}</td>)}{!x.filtro_sede && <td className="num">{eur(tot.ricavi)}</td>}</tr>
                <tr className="pl-control" data-testid="pl-stime"><td title={x.fonti.stime_service?.nota}>{label('stime_service')}{tot.stime?.clienti ? <div className="small muted">pro quota {x.da_dove?.periodo || x.periodo.etichetta} · {tot.stime.clienti} {tot.stime.clienti === 1 ? 'cliente attivo' : 'clienti attivi'} senza produzione · {eur(tot.stime.importo)}</div> : <div className="small muted">nessuna stima: solo clienti attivi, in pro quota</div>}</td>{colsV.map((c) => <Cell key={c.sede.id} k="stime_service" c={c} />)}{!x.filtro_sede && <Cell k="stime_service" c={null} />}</tr>
                <tr className="pl-control" data-testid="pl-proiezione"><td title={x.fonti.proiezione_fy?.nota}>Proiezione FY {tot.proiezione?.anno || x.periodo.anno + 1} <span className="small muted">(non sommata)</span><div className="small muted">fatturato FY atteso pieno di {tot.proiezione?.clienti || 0} {tot.proiezione?.clienti === 1 ? 'cliente attivo' : 'clienti attivi'}</div></td>{colsV.map((c) => <Cell key={c.sede.id} k="proiezione_fy" c={c} />)}{!x.filtro_sede && <Cell k="proiezione_fy" c={null} />}</tr>
                <tr className="pl-control"><td>Incassi Cash <span className="small muted">(controllo, non sommati)</span></td>{colsV.map((c) => <Cell key={c.sede.id} k="incassi_cash" c={c} />)}{!x.filtro_sede && <Cell k="incassi_cash" c={null} />}</tr>
                {disp('incassi_cash') && <tr className="pl-control"><td>Differenza Cash − Retail</td>{colsV.map((c) => <td key={c.sede.id} className="num small">{c.controllo_cash ? eur(c.controllo_cash.differenza) : <span className="muted">nessun rendiconto</span>}</td>)}{!x.filtro_sede && <td className="num small">{tot.controllo_cash ? <span title={`Solo le ${tot.controllo_cash.sedi} sedi con rendiconti Cash`}>{eur(tot.controllo_cash.differenza)}</span> : ''}</td>}</tr>}
                <tr className="pl-group"><td colSpan={colsV.length + 2}>Costi diretti di sede</td></tr>
                {x.righe.filter((r) => r.gruppo === 'COSTI').map((r) => <tr key={r.key}><td>{r.label}</td>{colsV.map((c) => <Cell key={c.sede.id} k={r.key} c={c} />)}{!x.filtro_sede && <Cell k={r.key} c={null} />}</tr>)}
                <tr className="pl-sum"><td>Totale costi diretti</td>{colsV.map((c) => <td key={c.sede.id} className="num">{eur(c.costi_diretti)}</td>)}{!x.filtro_sede && <td className="num">{eur(tot.costi_diretti)}</td>}</tr>
                <tr><td>Margine prima dei costi centrali</td>{colsV.map((c) => <td key={c.sede.id} className="num">{eur(c.margine_prima_dei_centrali)}</td>)}{!x.filtro_sede && <td className="num">{eur(tot.margine_prima_dei_centrali)}</td>}</tr>
                <tr><td>Quota costi centrali</td>{colsV.map((c) => <td key={c.sede.id} className="num">{c.quota_centrali == null ? <span className="small muted">non ripartibile</span> : <>{eur(c.quota_centrali)}<div className="small muted">{pct(c.quota_pct)} dei ricavi</div></>}</td>)}{!x.filtro_sede && <td className="num">{eur(tot.quota_centrali)}</td>}</tr>
                <tr className="pl-total"><td>Margine di sede</td>{colsV.map((c) => <td key={c.sede.id} className="num">{c.margine == null ? 'n.d.' : eur(c.margine)}{c.parziale ? <div><span title={[c.mancanti.length ? `Fonti mancanti: ${c.mancanti.join(', ')}` : '', c.da_indicare ? `${c.da_indicare} importi da indicare` : ''].filter(Boolean).join(' · ') || 'Costi centrali parziali'}><Badge tone="mauve">parziale</Badge></span></div> : null}</td>)}{!x.filtro_sede && <td className="num">{tot.margine == null ? 'n.d.' : eur(tot.margine)}</td>}</tr>
                <tr><td>Margine %</td>{colsV.map((c) => <td key={c.sede.id} className="num">{pct(c.margine_pct)}</td>)}{!x.filtro_sede && <td className="num">{pct(tot.margine_pct)}</td>}</tr>
                <tr className="pl-prev"><td>Margine {x.precedente.etichetta}</td>{colsV.map((c) => <td key={c.sede.id} className="num">{c.precedente?.vuoto ? <span className="small muted">nessun dato nella Suite</span> : <>{eur(c.precedente?.margine)}<div className="small">{delta(c.variazione_margine)}</div></>}</td>)}{!x.filtro_sede && <td className="num">{tot.precedente?.vuoto ? <span className="small muted">nessun dato nella Suite</span> : <>{eur(tot.precedente?.margine)}<div className="small">{delta(tot.variazione_margine)}</div></>}</td>}</tr>
              </tbody>
            </table></div>
          </Card>
          <div className="grid g2 mt">
            <Card title="Costi centrali (decisione 11)" flush>
              <table className="t"><tbody>
                {x.righe.filter((r) => r.gruppo === 'COSTI').map((r) => <tr key={r.key}><td>{r.label}</td><td className="num">{!disp(r.key) ? <NonDisp nota={x.fonti[r.key]?.nota} /> : <button className="linklike" onClick={() => apriCentrali(r.key)}>{eur(x.centrali.voci[r.key].importo)}</button>}{x.centrali.voci[r.key].da_indicare ? <div><Badge tone="mauve">{x.centrali.voci[r.key].da_indicare} da indicare</Badge></div> : null}</td></tr>)}
                <tr className="pl-sum"><td>Totale costi centrali</td><td className="num">{eur(x.centrali.totale)}</td></tr>
                <tr><td colSpan={2} className="small muted">Sedi centrali: {x.centrali.sedi.map((s) => s.name).join(', ') || 'nessuna'}{x.impostazioni.sedi_centrali_predefinite ? ' (predefinite: sedi di tipo Sede direzionale)' : ''}. {x.ripartizione.ripartibile ? `Ripartiti in proporzione ai ricavi delle sedi (totale ${eur(x.ripartizione.totale_ricavi)}).` : x.ripartizione.motivo}</td></tr>
              </tbody></table>
            </Card>
            <Card title="Come è calcolato">
              <ul className="small" style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }} data-testid="come-calcolato">
                {(x.come_calcolato || []).map((t, i) => <li key={i}>{t}</li>)}
              </ul>
              <div className="small muted" style={{ marginTop: 8 }}>Ipotesi in Impostazioni &gt; Controllo di gestione: coefficiente oneri {String(x.impostazioni.coefficiente).replace('.', ',')}, IVA sui costi {x.impostazioni.iva_costi === 'COSTO' ? 'come costo (indetraibile)' : 'esclusa'}, chiave di ripartizione {x.impostazioni.chiave}.</div>
            </Card>
          </div>
        </>
      )}
      {det && <Dettaglio {...det} onClose={() => setDet(null)} />}
      {senzaSede && <SenzaSede onClose={(fatto) => { setSenzaSede(false); if (fatto) d.reload(); }} />}
    </div>
  );
}

// Retail v0.99.86 · Produzione e margine › Costo per test. Per ogni prestazione il costo registrato in Retail (inserito a mano o
// importato) e il costo dei materiali calcolato dalla distinta base di Ordini: correlazioni esame → articolo e prezzi d'acquisto.
// La distinta resta in Ordini, una volta sola; qui si legge, si confronta con il prezzo e si vede dove il margine non c'è.
import React, { useMemo, useState } from 'react';
import { api } from '../api.js';
import { useAuth, canWrite } from '../auth.jsx';
import { useApi, Loading, ErrorBox, Card, Badge, Empty, Kpi, Modal, useToast } from '../components/ui.jsx';
import { eur, num, pct } from '../format.js';

const VISTE = [['tutte', 'Tutte', () => true], ['sotto', 'Sotto costo', (x) => x.margine != null && x.margine < 0], ['diversi', 'Costo diverso da Ordini', (x) => x.scostamento != null && Math.abs(x.scostamento) >= 0.01],
  ['solo', 'Costo solo da Ordini', (x) => x.cost == null && x.costo_ordini != null], ['senza', 'Senza alcun costo', (x) => x.cost == null && x.costo_ordini == null]];
const FILTRI_E = [['prodotti', 'Prodotti nei 12 mesi', (x) => x.quantita > 0], ['sotto', 'Sotto costo', (x) => x.margine != null && x.margine < 0], ['senza', 'Prodotti senza distinta', (x) => x.quantita > 0 && x.costo == null],
  ['incompleta', 'Distinta senza prezzi', (x) => x.materiali > 0 && x.materiali_senza_prezzo > 0], ['ferma', 'Distinta senza produzione', (x) => !x.quantita && x.materiali > 0]];
const c4 = (v) => (v == null ? '–' : new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v));
const FONTE = { DISTINTA: 'distinta importata', TABELLA: 'tabella esami', MANUALE: 'a mano', ORDINI: 'da Ordini' };

export default function Costi() {
  const toast = useToast();
  const { user } = useAuth();
  const q = useApi('/costi');
  const [vista, setVista] = useState('tutte');
  const [cerca, setCerca] = useState('');
  const [det, setDet] = useState(null);
  const [area, setArea] = useState('esami');
  const [filtroE, setFiltroE] = useState('prodotti');
  const d = q.data;
  const righe = useMemo(() => { if (!d) return []; const f = VISTE.find(([k]) => k === vista)[2]; const t = cerca.trim().toLowerCase(); return d.righe.filter(f).filter((x) => !t || `${x.code} ${x.description}`.toLowerCase().includes(t)); }, [d, vista, cerca]);
  if (q.error) return <div className="page"><ErrorBox error={q.error} /></div>;
  if (!d) return <div className="page"><Loading /></div>;
  const s = d.sintesi;
  const L = d.laboratorio || {};
  const esami = (() => { const f = FILTRI_E.find(([k]) => k === filtroE)[2]; const t = cerca.trim().toLowerCase(); return (d.esami || []).filter(f).filter((x) => !t || `${x.codice} ${x.descrizione || ''}`.toLowerCase().includes(t)); })();
  const applica = async () => {
    if (!window.confirm(`Portare in Retail il costo dei materiali di Ordini per le ${s.solo_ordini} prestazioni che oggi non hanno un costo? I costi inseriti a mano o importati non vengono toccati.`)) return;
    try { const r = await api.post('/costi/applica', {}); toast(`${r.aggiornate} prestazioni aggiornate con il costo di Ordini`); q.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Costo per test</h1><div className="sub">Cosa produce il laboratorio, a che prezzo e con quale costo di materiali: il margine per esame e complessivo. I materiali vengono dalla distinta base di Ordini: correlazioni tra esame e articolo, al prezzo d'acquisto.</div></div>
        <div className="row">{canWrite(user) && s.solo_ordini > 0 && <button className="btn" onClick={applica}>Usa il costo di Ordini dove manca ({s.solo_ordini})</button>}</div>
      </div>
      {!d.ordini_attivo && <div className="alert warn" style={{ marginBottom: 14 }}>Il widget Ordini e Magazzino non è attivo in questo ambiente: il costo dei materiali dalla distinta base non è disponibile.</div>}
      {d.ordini_attivo && s.esami_correlati === 0 && <div className="alert warn" style={{ marginBottom: 14 }}>In Ordini non ci sono correlazioni tra esami e articoli: finché non si compilano (Ordini e Magazzino › Anagrafiche › Correlazioni) il costo dei materiali non si calcola.</div>}
      <div className="tabs" style={{ marginBottom: 12 }} data-testid="costi-aree"><button className={area === 'esami' ? 'on' : ''} onClick={() => setArea('esami')}>Esami del laboratorio ({num(L.esami_prodotti)})</button><button className={area === 'catalogo' ? 'on' : ''} onClick={() => setArea('catalogo')}>Prestazioni del catalogo ({num(s.prestazioni)})</button></div>
      {area === 'esami' && <>
        {L.nota && <div className="alert warn" style={{ marginBottom: 14 }}>{L.nota}</div>}
        {L.articoli_senza_prezzo?.length > 0 && <Card title={`Prezzi d'acquisto mancanti: ${num(L.articoli_senza_prezzo.length)} articoli`} flush className="mb" actions={<span className="small muted">senza questi prezzi il costo degli esami non si calcola: si inseriscono in Ordini e Magazzino</span>}>
          <div className="table-wrap" style={{ maxHeight: 260 }}><table className="t" data-testid="articoli-senza-prezzo"><thead><tr><th>Articolo</th><th className="num">Esami in distinta</th><th className="num">Esami prodotti</th><th className="num">Pezzi usati in 12 mesi</th><th className="num">Produzione senza costo</th></tr></thead>
            <tbody>{L.articoli_senza_prezzo.map((a) => <tr key={a.articolo}><td><span className="mono">{a.articolo}</span> {a.nome}</td><td className="num">{num(a.esami)}</td><td className="num">{num(a.esami_prodotti)}</td><td className="num">{num(Math.round(a.quantita))}</td><td className="num strong">{eur(a.valore)}</td></tr>)}</tbody></table></div>
        </Card>}
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <Kpi accent label="Produzione con distinta base" value={L.copertura_pct == null ? '–' : pct(L.copertura_pct, 1)} foot={`${num(L.con_distinta)} esami su ${num(L.esami_prodotti)} prodotti · ${eur(L.valore_coperto)} su ${eur(L.valore)}`} />
          <Kpi label="Costo dei materiali" value={eur(L.costo_materiali)} foot="pezzi per esame × costo del pezzo × quantità prodotta" />
          <Kpi label="Margine sui materiali" value={eur(L.margine)} foot={L.margine_pct == null ? 'sulla produzione coperta' : `${pct(L.margine_pct, 1)} della produzione coperta`} />
          <Kpi label="Sotto costo" value={num(L.sotto_costo)} foot={`senza distinta: ${num(L.senza_distinta)} esami prodotti (${eur(L.valore_senza_distinta)})`} />
        </div>
        <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <div className="tabs" style={{ margin: 0 }}>{FILTRI_E.map(([k, l, f]) => <button key={k} className={filtroE === k ? 'on' : ''} onClick={() => setFiltroE(k)}>{l} ({(d.esami || []).filter(f).length})</button>)}</div>
          <input style={{ maxWidth: 280 }} placeholder="Cerca per codice o descrizione" value={cerca} onChange={(e) => setCerca(e.target.value)} />
        </div>
        <Card flush>
          {!esami.length ? <Empty>Nessun esame in questa vista</Empty> : <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 420px)' }}><table className="t" data-testid="costi-esami">
            <thead><tr><th>Esame</th><th className="num">Quantità</th><th className="num">Produzione</th><th className="num">Prezzo medio</th><th className="num">Costo materiali</th><th className="num">Margine per esame</th><th className="num">Margine totale</th></tr></thead>
            <tbody>{esami.slice(0, 600).map((x) => (
              <tr key={x.codice} className={x.materiali ? 'click' : ''} onClick={() => x.materiali && setDet({ code: x.codice, description: x.descrizione || '', dettaglio: x.dettaglio })}>
                <td><span className="mono">{x.codice}</span> {x.descrizione || <span className="muted">non prodotto nei 12 mesi</span>}{x.valore_b2b > 0 && x.valore > 0 && <div className="small muted">B2B {num(Math.round((x.valore_b2b / x.valore) * 100))}% · {num(x.clienti)} clienti</div>}</td>
                <td className="num">{x.quantita ? num(x.quantita) : '–'}</td><td className="num">{x.quantita ? eur(x.valore) : '–'}</td><td className="num">{c4(x.prezzo_medio)}</td>
                <td className="num">{c4(x.costo)}{x.materiali > 0 ? <div className="small muted">{x.materiali} material{x.materiali === 1 ? 'e' : 'i'}{x.materiali_senza_prezzo ? ` · ${x.materiali_senza_prezzo} senza prezzo` : ''}</div> : <div className="small muted">nessuna distinta</div>}</td>
                <td className="num">{x.margine == null ? '–' : <>{c4(x.margine)} {x.margine < 0 ? <Badge tone="red">sotto costo</Badge> : <span className="small muted">{pct(x.margine_pct, 1)}</span>}</>}</td>
                <td className="num strong">{x.margine_totale == null ? '–' : eur(x.margine_totale)}</td>
              </tr>))}</tbody>
          </table></div>}
          <div className="small muted" style={{ padding: '8px 12px' }}>Produzione accettata del laboratorio dal {L.periodo?.da?.split('-').reverse().join('/')} al {L.periodo?.a?.split('-').reverse().join('/')} (copia Synclab, stessa regola dei cruscotti). Prezzo medio = produzione diviso quantità: è il prezzo davvero applicato, B2B e sede insieme. Il costo è dei soli materiali della distinta base di Ordini: personale, strumenti e trasporto non ci sono. Un esame con materiali senza prezzo ha un costo parziale.{esami.length > 600 ? ` Mostrati i primi 600 di ${num(esami.length)}.` : ''}</div>
        </Card>
      </>}
      {area === 'catalogo' && <>
        <div className="alert info" style={{ marginBottom: 14 }}>Il catalogo di Retail contiene le prestazioni prenotabili (TuoTempo, GIPO): i loro codici non sono i codici esame del laboratorio, quindi la distinta base di Ordini qui si aggancia solo dove i due codici coincidono. Il margine sugli esami è nella scheda accanto.</div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi accent label="Prestazioni con un costo" value={`${num(s.con_costo)} di ${num(s.prestazioni)}`} foot={`${num(s.senza_alcun_costo)} senza alcun costo`} />
        <Kpi label="Coperte dalla distinta di Ordini" value={num(s.con_costo_ordini)} foot={`${num(s.esami_correlati)} esami correlati · ${num(s.correlazioni)} correlazioni`} />
        <Kpi label="Sotto costo" value={num(s.sotto_costo)} foot="prezzo di listino inferiore al costo" />
        <Kpi label="Costo solo da Ordini" value={num(s.solo_ordini)} foot="Retail non ha un costo, Ordini sì" />
      </div>
      <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <div className="tabs" style={{ margin: 0 }}>{VISTE.map(([k, l, f]) => <button key={k} className={vista === k ? 'on' : ''} onClick={() => setVista(k)}>{l} ({d.righe.filter(f).length})</button>)}</div>
        <input style={{ maxWidth: 280 }} placeholder="Cerca per codice o descrizione" value={cerca} onChange={(e) => setCerca(e.target.value)} />
      </div>
      <Card flush>
        {!righe.length ? <Empty>Nessuna prestazione in questa vista</Empty> : <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 380px)' }}><table className="t">
          <thead><tr><th>Prestazione</th><th className="num">Prezzo</th><th className="num">Costo in Retail</th><th className="num">Materiali da Ordini</th><th className="num">Differenza</th><th className="num">Margine</th><th className="num">Venduti in 12 mesi</th></tr></thead>
          <tbody>{righe.slice(0, 600).map((x) => (
            <tr key={x.id} className={x.materiali ? 'click' : ''} onClick={() => x.materiali && setDet(x)}>
              <td><span className="mono">{x.code}</span> {x.description}<div className="small muted">{x.linea || ''}</div></td>
              <td className="num">{eur(x.price)}</td>
              <td className="num">{c4(x.cost)}{x.cost != null && <div className="small muted">{FONTE[x.cost_source] || x.cost_source || ''}</div>}</td>
              <td className="num">{c4(x.costo_ordini)}{x.materiali > 0 && <div className="small muted">{x.materiali} material{x.materiali === 1 ? 'e' : 'i'}{x.materiali_senza_prezzo ? ` · ${x.materiali_senza_prezzo} senza prezzo` : ''}</div>}</td>
              <td className="num">{x.scostamento == null ? '–' : <span className={Math.abs(x.scostamento) >= 0.01 ? 'strong' : 'muted'}>{x.scostamento > 0 ? '+' : ''}{c4(x.scostamento)}</span>}</td>
              <td className="num">{x.margine == null ? '–' : <>{eur(x.margine)} {x.margine < 0 ? <Badge tone="red">sotto costo</Badge> : <span className="small muted">{pct(x.margine_pct, 1)}</span>}</>}</td>
              <td className="num">{x.quantita_anno ? num(x.quantita_anno) : <span className="muted">–</span>}</td>
            </tr>))}</tbody>
        </table></div>}
        <div className="small muted" style={{ padding: '8px 12px' }}>Costo di un pezzo = prezzo della confezione diviso i pezzi che contiene; costo dei materiali = somma dei pezzi per esame per il loro costo. Il margine usa il costo di Retail e, dove manca, quello di Ordini. Non comprende personale, strumenti e service esterno.{righe.length > 600 ? ` Mostrate le prime 600 di ${righe.length}: restringi con la ricerca.` : ''}</div>
      </Card>
      </>}
      {det && <Modal title={`${det.code} · ${det.description}`} onClose={() => setDet(null)} footer={<button className="btn ghost" onClick={() => setDet(null)}>Chiudi</button>}>
        <table className="t"><thead><tr><th>Articolo di Ordini</th><th className="num">Pezzi per esame</th><th className="num">Costo</th></tr></thead>
          <tbody>{det.dettaglio.map((m) => <tr key={m.articolo}><td><span className="mono">{m.articolo}</span> {m.nome}</td><td className="num">{num(m.quantita)}</td><td className="num">{m.costo == null ? <Badge tone="amber">senza prezzo</Badge> : c4(m.costo)}</td></tr>)}</tbody></table>
        <div className="small muted" style={{ marginTop: 8 }}>Le correlazioni e i prezzi si correggono in Ordini e Magazzino.</div>
      </Modal>}
    </div>
  );
}

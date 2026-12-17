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
const c4 = (v) => (v == null ? '–' : new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v));
const FONTE = { DISTINTA: 'distinta importata', TABELLA: 'tabella esami', MANUALE: 'a mano', ORDINI: 'da Ordini' };

export default function Costi() {
  const toast = useToast();
  const { user } = useAuth();
  const q = useApi('/costi');
  const [vista, setVista] = useState('tutte');
  const [cerca, setCerca] = useState('');
  const [det, setDet] = useState(null);
  const d = q.data;
  const righe = useMemo(() => { if (!d) return []; const f = VISTE.find(([k]) => k === vista)[2]; const t = cerca.trim().toLowerCase(); return d.righe.filter(f).filter((x) => !t || `${x.code} ${x.description}`.toLowerCase().includes(t)); }, [d, vista, cerca]);
  if (q.error) return <div className="page"><ErrorBox error={q.error} /></div>;
  if (!d) return <div className="page"><Loading /></div>;
  const s = d.sintesi;
  const applica = async () => {
    if (!window.confirm(`Portare in Retail il costo dei materiali di Ordini per le ${s.solo_ordini} prestazioni che oggi non hanno un costo? I costi inseriti a mano o importati non vengono toccati.`)) return;
    try { const r = await api.post('/costi/applica', {}); toast(`${r.aggiornate} prestazioni aggiornate con il costo di Ordini`); q.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Costo per test</h1><div className="sub">Il costo di ogni prestazione e il margine sul prezzo. I materiali vengono dalla distinta base di Ordini: correlazioni tra esame e articolo, al prezzo d'acquisto.</div></div>
        <div className="row">{canWrite(user) && s.solo_ordini > 0 && <button className="btn" onClick={applica}>Usa il costo di Ordini dove manca ({s.solo_ordini})</button>}</div>
      </div>
      {!d.ordini_attivo && <div className="alert warn" style={{ marginBottom: 14 }}>Il widget Ordini e Magazzino non è attivo in questo ambiente: il costo dei materiali dalla distinta base non è disponibile.</div>}
      {d.ordini_attivo && s.esami_correlati === 0 && <div className="alert warn" style={{ marginBottom: 14 }}>In Ordini non ci sono correlazioni tra esami e articoli: finché non si compilano (Ordini e Magazzino › Anagrafiche › Correlazioni) il costo dei materiali non si calcola.</div>}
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
      {det && <Modal title={`${det.code} · ${det.description}`} onClose={() => setDet(null)} footer={<button className="btn ghost" onClick={() => setDet(null)}>Chiudi</button>}>
        <table className="t"><thead><tr><th>Articolo di Ordini</th><th className="num">Pezzi per esame</th><th className="num">Costo</th></tr></thead>
          <tbody>{det.dettaglio.map((m) => <tr key={m.articolo}><td><span className="mono">{m.articolo}</span> {m.nome}</td><td className="num">{num(m.quantita)}</td><td className="num">{m.costo == null ? <Badge tone="amber">senza prezzo</Badge> : c4(m.costo)}</td></tr>)}</tbody></table>
        <div className="small muted" style={{ marginTop: 8 }}>Le correlazioni e i prezzi si correggono in Ordini e Magazzino.</div>
      </Modal>}
    </div>
  );
}

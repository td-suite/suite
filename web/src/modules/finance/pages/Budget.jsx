// Finance Management · Conto economico · Budget di sede (v0.99.90): ricavi e costi diretti attesi nell'anno, per sede. Nel conto
// economico il mese vale un dodicesimo. Scrivono Finance Support e gli amministratori.
import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth, canManage } from '../auth.jsx';
import { useApi, useToast, Card, Kpi, MoneyInput, Loading, ErrorBox } from '../components/ui.jsx';
import { eur } from '../format.js';

export default function Budget() {
  const { user } = useAuth(); const toast = useToast();
  const oggi = new Date(); const [anno, setAnno] = useState(oggi.getFullYear());
  const d = useApi(`/controllo/budget?anno=${anno}`, [anno]);
  const [righe, setRighe] = useState(null); const [busy, setBusy] = useState(false); const [sporco, setSporco] = useState(false);
  useEffect(() => { if (d.data) { setRighe(d.data.sedi.map((s) => ({ ...s }))); setSporco(false); } }, [d.data]);
  const scrive = canManage(user);
  const set = (id, k, v) => { setRighe(righe.map((r) => (r.id === id ? { ...r, [k]: v === '' || v == null ? null : Number(v) } : r))); setSporco(true); };
  const salva = async () => {
    setBusy(true);
    try { await api.put('/controllo/budget', { anno, righe: righe.map((r) => ({ site_id: r.id, ricavi: r.ricavi, costi: r.costi })) }); toast('Budget salvato'); d.reload(); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  if (d.error) return <div className="page"><ErrorBox error={d.error} /></div>;
  if (!righe) return <div className="page"><Loading /></div>;
  const tot = (k) => righe.reduce((s, r) => s + (r[k] || 0), 0);
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Budget di sede</h1><div className="sub">Ricavi e costi diretti attesi nell'anno per ogni sede. Il conto economico li confronta con il consuntivo: per il mese vale un dodicesimo dell'anno.</div></div>
        <div className="row" style={{ flexWrap: 'nowrap', gap: 8 }}><select style={{ width: 'auto' }} value={anno} onChange={(e) => setAnno(Number(e.target.value))} aria-label="Anno">{[1, 0, -1].map((k) => <option key={k} value={oggi.getFullYear() + k}>{oggi.getFullYear() + k}</option>)}</select>
          {scrive && <button className="btn" disabled={!sporco || busy} onClick={salva}>Salva il budget</button>}</div>
      </div>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Kpi label={`Ricavi a budget ${anno}`} value={eur(tot('ricavi'))} foot={`${righe.filter((r) => r.ricavi != null).length} sedi su ${righe.length}`} />
        <Kpi label="Costi diretti a budget" value={eur(tot('costi'))} />
        <Kpi accent label="Margine delle sedi a budget" value={eur(tot('ricavi') - tot('costi'))} foot="prima dei costi centrali" />
      </div>
      <Card flush title={`Budget ${anno}`}>
        <table className="t" data-testid="budget">
          <thead><tr><th>Sede</th><th className="num" style={{ width: 210 }}>Ricavi dell'anno</th><th className="num" style={{ width: 210 }}>Costi diretti dell'anno</th><th className="num" style={{ width: 170 }}>Margine</th><th className="num" style={{ width: 150 }}>Al mese</th></tr></thead>
          <tbody>{righe.map((r) => (
            <tr key={r.id}><td className="strong">{r.name}{r.active ? '' : <span className="small muted"> · chiusa</span>}</td>
              <td className="num">{scrive ? <MoneyInput value={r.ricavi ?? ''} onChange={(v) => set(r.id, 'ricavi', v)} aria-label={`Ricavi ${r.name}`} /> : eur(r.ricavi)}</td>
              <td className="num">{scrive ? <MoneyInput value={r.costi ?? ''} onChange={(v) => set(r.id, 'costi', v)} aria-label={`Costi ${r.name}`} /> : eur(r.costi)}</td>
              <td className="num">{r.ricavi != null && r.costi != null ? eur(r.ricavi - r.costi) : <span className="muted">–</span>}</td>
              <td className="num small muted">{r.ricavi != null && r.costi != null ? eur((r.ricavi - r.costi) / 12) : ''}</td></tr>
          ))}</tbody>
        </table>
      </Card>
      <div className="small muted" style={{ marginTop: 10 }}>Una sede senza importi non ha budget: nel conto economico la colonna resta vuota. Il budget dei costi comprende il personale della sede: chi non vede il costo del personale vede il consuntivo prima del personale e lo scostamento dei costi non è confrontabile.</div>
    </div>
  );
}

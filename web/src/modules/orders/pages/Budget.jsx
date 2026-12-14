import React, { useState } from 'react';
import { api } from '../api.js';
import { useApi, Loading, Card, Badge, useToast, ErrorBox } from '../components/ui.jsx';
import { monthLabel } from '../format.js';
import { euro } from '../components/amazon.jsx';

// v0.99.77 · Budget delle spese minute: tetto mensile per struttura sugli ordini Amazon Business. Sopra il budget l'invio automatico
// ad Amazon si ferma e l'ordine resta all'Area Operations, che decide se inviarlo a mano.
export default function Budget() {
  const toast = useToast();
  const { data, reload } = useApi('/ciclo/budget');
  const [mod, setMod] = useState({});
  const [err, setErr] = useState(null);
  if (!data) return <div className="page"><Loading /></div>;
  const salva = async (x) => { setErr(null); try { const v = mod[x.struttura_id]; await api.put(`/ciclo/budget/${x.struttura_id}`, { monthly_amount: v === '' ? null : Number(String(v).replace(',', '.')) }); toast(`Budget di ${x.name} salvato`); setMod(({ [x.struttura_id]: _, ...resto }) => resto); reload(); } catch (e) { setErr(e); } };
  return (
    <div className="page">
      <div className="page-head"><div><h1>Budget delle spese minute</h1><div className="sub">Tetto mensile per struttura sugli ordini Amazon Business · {monthLabel(data.mese)}</div></div></div>
      <ErrorBox error={err} />
      <Card flush><div className="table-wrap"><table className="t">
        <thead><tr><th>Struttura</th><th className="num">Budget mensile (euro, IVA esclusa)</th><th className="num">Speso nel mese</th><th>Stato</th><th /></tr></thead>
        <tbody>{data.righe.map((x) => { const v = mod[x.struttura_id]; const sopra = x.budget != null && x.speso > x.budget; return (
          <tr key={x.struttura_id}><td className="strong">{x.name}</td>
            <td className="num"><input inputMode="decimal" style={{ width: 120, textAlign: 'right' }} placeholder="nessun tetto" aria-label={`Budget mensile di ${x.name}`} value={v ?? (x.budget ?? '')} onChange={(e) => setMod({ ...mod, [x.struttura_id]: e.target.value })} /></td>
            <td className="num">{x.speso ? euro(x.speso) : '–'}</td><td>{x.budget == null ? <span className="muted small">nessun tetto</span> : <Badge tone={sopra ? 'red' : x.speso > x.budget * 0.8 ? 'amber' : 'green'}>{sopra ? 'superato' : `${Math.round((x.speso / (x.budget || 1)) * 100)}% usato`}</Badge>}</td>
            <td className="num">{v !== undefined && <button className="btn sm" onClick={() => salva(x)}>Salva</button>}</td></tr>); })}</tbody>
      </table></div></Card>
      <p className="small muted" style={{ marginTop: 12 }}>Speso = totale accettato da Amazon per gli ordini del mese; per quelli non ancora inviati, quantità per prezzo atteso. Campo vuoto = nessun tetto.</p>
    </div>
  );
}

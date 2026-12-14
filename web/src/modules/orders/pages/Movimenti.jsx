import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, isOps } from '../auth.jsx';
import { qs, BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Field, Kpi } from '../components/ui.jsx';
import { itDateTime } from '../format.js';

// v0.99.76 · Registro unico dei movimenti: entrate, trasferimenti, consumi e rettifiche di Magazzino TD, Magazzino Laboratorio e sedi.
const TIPO = { INIZIALE: ['Situazione di partenza', 'grey'], ENTRATA: ['Entrata', 'green'], TRASFERIMENTO: ['Trasferimento', 'blue'], CONSUMO: ['Consumo', 'mauve'], RETTIFICA: ['Rettifica', 'amber'], LETTURA: ['Variazione letta da Silva', 'teal'] };
const giorniFa = (n) => { const d = new Date(Date.now() - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default function Movimenti() {
  const { user } = useAuth();
  const ops = isOps(user);
  const nav = useNavigate();
  const [f, setF] = useState({ da: giorniFa(90), a: giorniFa(0), ubicazione: '', tipo: '', q: '' });
  const [cerca, setCerca] = useState('');
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.q === cerca.trim() ? x : { ...x, q: cerca.trim() })), 350); return () => clearTimeout(t); }, [cerca]);
  const { data } = useApi(`/unico/movimenti${qs(f)}`);
  const quad = useApi(ops ? '/ciclo/quadratura' : null);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Registro dei movimenti</h1><div className="sub">Entrate, trasferimenti, consumi e rettifiche di tutte le ubicazioni, in confezioni</div></div></div>
      {ops && quad.data && <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Movimenti nel registro" value={quad.data.movimenti.toLocaleString('it-IT')} foot={quad.data.dal ? `dal ${itDateTime(quad.data.dal).slice(0, 10)}` : 'registro vuoto'} />
        <Kpi label="Giacenze controllate" value={quad.data.righe.toLocaleString('it-IT')} foot="ubicazione e articolo" />
        <Kpi label="Quadratura" value={quad.data.differenze === 0 ? 'in pari' : `${quad.data.differenze} differenze`} foot="registro contro giacenze" accent={quad.data.differenze > 0} />
        <Kpi label="Magazzino Esterno" value={quad.data.variazioni_esterno} foot="variazioni lette ora da Silva" />
      </div>}
      {ops && quad.data?.differenze > 0 && <div className="alert err" style={{ marginBottom: 12 }}><div><strong>Il registro non coincide con le giacenze.</strong> {quad.data.differenze_righe.slice(0, 6).map((x) => `${x.name} (${x.ubicazione}): giacenza ${x.giacenza}, registro ${x.registro}`).join(' · ')}</div></div>}
      <div className="filters">
        <Field label="Dal"><input type="date" value={f.da} max={f.a} onChange={(e) => e.target.value && setF({ ...f, da: e.target.value })} /></Field>
        <Field label="Al"><input type="date" value={f.a} min={f.da} onChange={(e) => e.target.value && setF({ ...f, a: e.target.value })} /></Field>
        {ops && <Field label="Ubicazione"><select value={f.ubicazione} onChange={(e) => setF({ ...f, ubicazione: e.target.value })}><option value="">Tutte</option><option value="ESTERNO">Magazzino Esterno</option><option value="TD">Magazzino TD</option><option value="LAB">Magazzino Laboratorio</option><option value="SEDE">Sedi</option></select></Field>}
        <Field label="Movimento"><select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}><option value="">Tutti</option>{Object.entries(TIPO).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Cerca un articolo" style={{ minWidth: 240 }}><input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Nome o codice" /></Field>
      </div>
      <Card flush>{!data ? <Loading /> : !data.righe.length ? <Empty>Nessun movimento nel periodo</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Quando</th><th>Ubicazione</th><th>Articolo</th><th>Movimento</th><th className="num">Confezioni</th><th>Riferimento</th></tr></thead>
          <tbody>{data.righe.map((m, i) => (
            <tr key={i}><td className="small">{itDateTime(m.at)}</td><td className="small">{m.ubicazione_nome}</td><td><span className="strong">{m.name}</span><div className="small muted mono">{m.code}</div></td>
              <td><Badge tone={TIPO[m.tipo][1]}>{TIPO[m.tipo][0]}</Badge></td><td className="num strong" style={{ color: m.qty < 0 ? 'var(--red, #b42318)' : undefined }}>{m.qty > 0 ? '+' : ''}{m.qty}</td>
              <td className="small">{m.order_number && <a href={`${BASE}/ordini/${m.order_id}`} onClick={(e) => { e.preventDefault(); nav(`${BASE}/ordini/${m.order_id}`); }}>{m.order_number}</a>}{m.lot ? ` lotto ${m.lot}` : ''}{m.note ? ` ${m.note}` : ''}{m.utente ? ` · ${m.utente}` : ''}</td></tr>))}</tbody>
        </table></div>)}
        {data?.troncato && <div className="small muted" style={{ padding: 12 }}>Mostrati i 500 movimenti più recenti: restringi il periodo o i filtri.</div>}
      </Card>
      <p className="small muted" style={{ marginTop: 12 }}>Ogni carico, scarico, uscita e rettifica di Magazzino TD, Magazzino Laboratorio e sedi entra nel registro nel momento in cui avviene. Per il Magazzino Esterno il registro riporta le variazioni tra una lettura delle giacenze di Silva e la successiva.</p>
    </div>
  );
}

// Finance Management · Scadenze e impegni (v0.99.90): tutto ciò che è da pagare, da ogni widget, in un elenco solo: pagamenti
// autorizzati, affitti e utenze, fatture dei fornitori, compensi dei professionisti, stipendi e contributi.
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi, Card, Kpi, Badge, Loading, ErrorBox } from '../components/ui.jsx';
import { eur, itDate } from '../format.js';
import { TIPO } from './Oggi.jsx';

export default function Impegni() {
  const d = useApi('/impegni');
  const [tipo, setTipo] = useState('');
  const x = d.data;
  const righe = useMemo(() => (x ? x.righe.filter((r) => !tipo || r.tipo === tipo) : []), [x, tipo]);
  if (d.error) return <div className="page"><ErrorBox error={d.error} /></div>;
  if (!x) return <div className="page"><Loading /></div>;
  const tipi = Object.keys(TIPO).filter((k) => x.per_tipo[k]);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Scadenze e impegni</h1><div className="sub">Ciò che la Suite sa di dover pagare nei prossimi 100 giorni, da ogni widget. Gli affitti e le utenze si gestiscono nella scheda accanto.</div></div></div>
      <div className="grid g4" style={{ marginBottom: 16 }} data-testid="imp-kpi">
        <Kpi accent label="Entro 7 giorni" value={eur(x.entro_7)} foot="comprese le voci già scadute" />
        <Kpi label="Entro 30 giorni" value={eur(x.entro_30)} />
        <Kpi label="Entro 100 giorni" value={eur(x.totale)} foot={`${x.righe.length} voci`} />
        <Kpi label="Già scadute" value={x.righe.filter((r) => r.scaduto).length} foot={eur(x.righe.filter((r) => r.scaduto).reduce((s, r) => s + r.importo, 0))} />
      </div>
      <Card flush title="Da pagare" actions={<div className="filtri-stato"><button className={!tipo ? 'on' : ''} onClick={() => setTipo('')}>Tutto</button>{tipi.map((k) => <button key={k} className={tipo === k ? 'on' : ''} onClick={() => setTipo(k)}>{TIPO[k]} · {eur(x.per_tipo[k].importo)}</button>)}</div>}>
        {righe.length ? (
          <table className="t" data-testid="imp-righe">
            <thead><tr><th className="data">Quando</th><th style={{ width: 150 }}>Che cosa</th><th>Descrizione</th><th style={{ width: 170 }}>Sede</th><th className="num" style={{ width: 130 }}>Importo</th></tr></thead>
            <tbody>{righe.map((r, i) => (
              <tr key={i}><td className="small mono data">{r.scaduto ? <Badge tone="red">scaduta</Badge> : itDate(r.data)}</td><td className="small strong">{TIPO[r.tipo]}</td>
                <td className="small">{r.link ? (r.link.startsWith('/finance') ? <Link to={r.link}>{r.descrizione}</Link> : <a href={r.link}>{r.descrizione}</a>) : r.descrizione}</td>
                <td className="small">{r.site_name || <span className="muted">–</span>}</td><td className="num strong">{eur(r.importo)}{r.stima ? <div className="small muted">stima</div> : null}</td></tr>
            ))}</tbody>
          </table>
        ) : <div className="empty">Nessun pagamento atteso.</div>}
      </Card>
      <div className="small muted" style={{ marginTop: 10 }}>
        {x.stipendi_riservati && 'Stipendi e contributi non sono in questo elenco: sono riservati a CEO e CFO. '}
        {Object.values(x.fonti).filter((f) => f && !f.disponibile).map((f) => f.nota).join(' · ')}
        {' '}I compensi dei professionisti sono quelli dei rendiconti approvati in Room, attesi a fine mese successivo. Gli stipendi sono il costo aziendale del mese (retribuzione e contributi), attesi il 27. Imposte e rate di finanziamenti non sono nella Suite.
      </div>
    </div>
  );
}

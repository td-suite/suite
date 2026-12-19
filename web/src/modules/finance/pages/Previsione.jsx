// Finance Management · Conti e tesoreria · Previsione di cassa a 13 settimane (v0.99.90): saldo di oggi, più le entrate attese, meno
// gli impegni noti alla Suite. Le ipotesi sono scritte in pagina: è una previsione, non un estratto conto.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi, Card, Kpi, Badge, Loading, ErrorBox } from '../components/ui.jsx';
import { eur, itDate } from '../format.js';
import { base } from '../paths.js';
import { TIPO } from './Oggi.jsx';

export default function Previsione() {
  const d = useApi('/tesoreria/previsione');
  const [aperta, setAperta] = useState(null);
  const x = d.data;
  if (d.error) return <div className="page"><ErrorBox error={d.error} /></div>;
  if (!x) return <div className="page"><Loading /></div>;
  const saldi = x.settimane.map((s) => s.saldo_fine).filter((v) => v != null);
  const max = Math.max(1, ...saldi.map((v) => Math.abs(v)));
  const ultima = x.settimane[x.settimane.length - 1];
  const voci = aperta ? x.impegni.filter((i) => i.data >= aperta.da && i.data <= aperta.a) : [];
  return (
    <div className="page">
      <div className="page-head"><div><h1>Previsione di cassa a 13 settimane</h1><div className="sub">Il saldo dei conti di oggi, più le entrate attese, meno ciò che la Suite sa di dover pagare. Serve a vedere in anticipo la settimana in cui la cassa si stringe.</div></div></div>
      {x.saldo == null && <div className="alert warn" style={{ marginBottom: 16 }}><span>Nessun saldo letto dalla banca: la previsione mostra entrate e uscite, non il saldo. <Link to={`${base}/banca`}>Collega un conto</Link></span></div>}
      {x.sotto_zero && <div className="alert err" style={{ marginBottom: 16 }}><b>Con queste ipotesi la cassa va sotto zero nella settimana {x.sotto_zero} (dal {itDate(x.settimane[x.sotto_zero - 1].da)}).</b></div>}
      <div className="grid g4" style={{ marginBottom: 16 }} data-testid="prev-kpi">
        <Kpi accent label="Saldo dei conti oggi" value={x.saldo == null ? 'n.d.' : eur(x.saldo)} foot={`${x.conti.length} ${x.conti.length === 1 ? 'conto' : 'conti'}`} />
        <Kpi label="Entrate attese a settimana" value={eur(x.entrata_settimanale)} foot={`media delle ultime ${x.entrate_base.settimane} settimane (${x.entrate_base.movimenti} movimenti)`} />
        <Kpi label="Punto più basso" value={x.minimo ? eur(x.minimo.saldo) : 'n.d.'} foot={x.minimo ? `settimana ${x.minimo.settimana}, dal ${itDate(x.minimo.da)}` : ''} />
        <Kpi label="Saldo fra 13 settimane" value={ultima.saldo_fine == null ? 'n.d.' : eur(ultima.saldo_fine)} foot={`al ${itDate(ultima.a)}`} />
      </div>
      {saldi.length > 0 && (
        <div style={{ marginBottom: 16 }}><Card title="Saldo previsto a fine settimana">
          <div className="prev-barre" data-testid="prev-barre">{x.settimane.map((s) => <div className="col" key={s.n} title={`Settimana ${s.n}: ${eur(s.saldo_fine)}`}><i className={s.saldo_fine < 0 ? 'neg' : ''} style={{ height: `${Math.max(2, Math.abs(s.saldo_fine) / max * 100)}%` }} /><span>{itDate(s.da).slice(0, 5)}</span></div>)}</div>
        </Card></div>
      )}
      <Card flush title="Settimana per settimana">
        <table className="t" data-testid="prev-settimane">
          <thead><tr><th style={{ width: 50 }}>N.</th><th>Settimana</th><th className="num">Entrate attese</th><th className="num">Uscite note</th><th className="num">di cui stimate</th><th className="num">Saldo a fine settimana</th><th style={{ width: 90 }} /></tr></thead>
          <tbody>{x.settimane.map((s) => (
            <tr key={s.n}><td className="mono small">{s.n}</td><td>{itDate(s.da)} – {itDate(s.a)}</td><td className="num green">{eur(s.entrate)}</td><td className="num">{s.uscite ? eur(s.uscite) : <span className="muted">–</span>}</td><td className="num small muted">{s.di_cui_stimate ? eur(s.di_cui_stimate) : ''}</td>
              <td className={`num strong ${s.saldo_fine != null && s.saldo_fine < 0 ? 'red' : ''}`}>{s.saldo_fine == null ? 'n.d.' : eur(s.saldo_fine)}</td>
              <td>{s.voci > 0 && <button className="btn sm ghost" onClick={() => setAperta(aperta?.n === s.n ? null : s)}>{aperta?.n === s.n ? 'Chiudi' : `${s.voci} voci`}</button>}</td></tr>
          ))}</tbody>
        </table>
      </Card>
      {aperta && (
        <div style={{ marginTop: 16 }}><Card flush title={`Uscite della settimana ${aperta.n} (${itDate(aperta.da)} – ${itDate(aperta.a)})`}>
          <table className="t" data-testid="prev-voci"><tbody>{voci.map((r, i) => <tr key={i}><td className="small mono data">{itDate(r.data)}</td><td className="small"><span className="strong">{TIPO[r.tipo]}</span> · {r.descrizione}</td><td className="num">{eur(r.importo)}{r.stima ? <> <Badge tone="mauve">stima</Badge></> : null}</td></tr>)}</tbody></table>
        </Card></div>
      )}
      <div style={{ marginTop: 16 }}><Card title="Ipotesi della previsione">
        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>{x.ipotesi.map((t, i) => <li key={i}>{t}</li>)}
          {Object.entries(x.fonti).filter(([, f]) => f && !f.disponibile).map(([k, f]) => <li key={k} className="red">{f.nota}</li>)}</ul>
      </Card></div>
    </div>
  );
}

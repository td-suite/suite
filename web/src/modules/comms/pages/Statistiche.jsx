// Statistiche: risultati per canale nel periodo e una riga per campagna partita.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { base, useApi } from '../api.js';
import { Card, Kpi, Loading, Empty, Badge, PageHead, Seg } from '../../../components/ui.jsx';
import { perc } from '../Esito.jsx';
import { CANALE, FINALITA, itDateTime, n } from '../format.js';

const PERIODI = [{ value: 30, label: '30 giorni' }, { value: 90, label: '90 giorni' }, { value: 365, label: '12 mesi' }];
export default function Statistiche() {
  const [giorni, setGiorni] = useState(90);
  const { data } = useApi(`/statistiche?giorni=${giorni}`);
  const mesi = data ? [...new Set(data.mesi.map((m) => m.mese))] : [];
  const max = data ? Math.max(1, ...mesi.map((m) => data.mesi.filter((x) => x.mese === m).reduce((t, x) => t + x.inviati, 0))) : 1;
  return (
    <div className="page">
      <PageHead title="Statistiche" icon="stats" sub="Consegne, aperture, clic, rimbalzi e disiscrizioni delle campagne partite" actions={<Seg label="Periodo" value={giorni} onChange={setGiorni} items={PERIODI} />} />
      {!data ? <Loading /> : !data.campagne.length ? <Card><Empty icon="stats" title="Nessuna campagna partita nel periodo" compact /></Card> : (<>
        {data.canali.map((t) => (
          <div key={t.canale} className="mb">
            <div className="strong" style={{ margin: '0 0 8px' }}>{CANALE[t.canale].label} · {n(t.campagne)} {t.campagne === 1 ? 'campagna' : 'campagne'}</div>
            <div className="grid g4">
              <Kpi label="Inviati" value={n(t.inviati)} accent />
              <Kpi label="Consegnati" value={perc(t.tasso_consegna)} foot={t.esiti_ricevuti ? `${n(t.consegnati)} messaggi` : 'esiti non ricevuti'} />
              {t.canale === 'EMAIL' ? <Kpi label="Aperture" value={perc(t.tasso_apertura)} foot={`clic ${perc(t.tasso_clic)}`} /> : <Kpi label="Non consegnati" value={n(t.rimbalzi + t.non_consegnati)} />}
              <Kpi label="Disiscritti" value={n(t.disiscritti)} foot={`${n(t.rimbalzi)} indirizzi respinti${t.reclami ? ` · ${n(t.reclami)} reclami` : ''}`} />
            </div>
          </div>))}
        {mesi.length > 1 && <Card title="Messaggi inviati per mese" className="mb">
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 140 }}>{mesi.map((m) => { const tot = data.mesi.filter((x) => x.mese === m).reduce((t, x) => t + x.inviati, 0); return (
            <div key={m} style={{ flex: 1, textAlign: 'center' }} title={`${m}: ${n(tot)}`}><div className="small" style={{ marginBottom: 4 }}>{n(tot)}</div><div style={{ height: Math.max(3, Math.round((tot / max) * 96)), background: 'var(--teal, #1C505E)', borderRadius: 4 }} /><div className="small muted" style={{ marginTop: 4 }}>{m.slice(5)}/{m.slice(2, 4)}</div></div>); })}</div>
        </Card>}
        <Card title="Campagne" flush>
          <div className="table-wrap"><table className="t"><thead><tr><th>Campagna</th><th>Canale</th><th>Partita</th><th className="num">Inviati</th><th className="num">Consegnati</th><th className="num">Aperture</th><th className="num">Clic</th><th className="num">Rimbalzi</th><th className="num">Disiscritti</th></tr></thead>
            <tbody>{data.campagne.map((c) => (<tr key={c.id}><td><Link className="strong" to={`${base}/campagne/${c.id}`}>{c.nome}</Link> <Badge tone={FINALITA[c.finalita].tone}>{FINALITA[c.finalita].label}</Badge></td><td>{CANALE[c.canale].label}</td><td className="small muted">{itDateTime(c.avviata_il)}</td>
              <td className="num">{n(c.inviati)}</td><td className="num">{perc(c.tasso_consegna)}</td><td className="num">{c.canale === 'EMAIL' ? perc(c.tasso_apertura) : <span className="muted">–</span>}</td><td className="num">{c.canale === 'EMAIL' ? perc(c.tasso_clic) : <span className="muted">–</span>}</td>
              <td className="num">{n(c.rimbalzi + c.non_consegnati)}</td><td className="num">{n(c.disiscritti)}</td></tr>))}</tbody></table></div>
        </Card>
        <div className="small muted mt">Aperture e clic si calcolano sui messaggi consegnati. Le aperture sono indicative (immagini bloccate, aperture automatiche dei programmi di posta); i clic sono il dato affidabile.</div>
      </>)}
    </div>
  );
}

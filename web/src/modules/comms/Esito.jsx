// Esito di una campagna partita: numeri e tassi, collegamenti seguiti, risultato per lista, esito per destinatario con filtri ed export.
import React, { useState } from 'react';
import { apiBase, useApi } from './api.js';
import { Card, Kpi, Loading, Badge, Tabs } from '../../components/ui.jsx';
import { Icon } from '../../components/Icons.jsx';
import { itDateTime, n } from './format.js';

export const perc = (v) => (v == null ? '–' : `${v.toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`);
const FILTRI_EMAIL = [['tutti', 'Tutti'], ['cliccati', 'Hanno cliccato'], ['aperti', 'Hanno aperto'], ['non_aperti', 'Non hanno aperto'], ['non_consegnati', 'Non consegnati'], ['in_attesa', 'In attesa di esito'], ['non_partiti', 'Non partiti']];
const FILTRI_SMS = [['tutti', 'Tutti'], ['consegnati', 'Consegnati'], ['non_consegnati', 'Non consegnati'], ['in_attesa', 'In attesa di esito'], ['non_partiti', 'Non partiti']];

function statoRiga(x) {
  if (x.stato === 'ESCLUSO') return <Badge tone="grey">non partito</Badge>;
  if (x.stato === 'FALLITO' || x.rimbalzo === 'DEFINITIVO') return <Badge tone="red">respinto</Badge>;
  if (x.rimbalzo) return <Badge tone="amber">non consegnato</Badge>;
  if (x.reclamo_il) return <Badge tone="red">reclamo</Badge>;
  if (x.clic_il) return <Badge tone="green">ha cliccato</Badge>;
  if (x.aperto_il) return <Badge tone="teal">ha aperto</Badge>;
  if (x.consegnato_il) return <Badge tone="blue">consegnato</Badge>;
  if (x.stato === 'IN_CODA') return <Badge tone="grey">in coda</Badge>;
  return <Badge tone="grey">in attesa di esito</Badge>;
}

export default function Esito({ c }) {
  const e = c.esito; const email = c.canale === 'EMAIL';
  const [filtro, setFiltro] = useState('tutti');
  const dest = useApi(`/campagne/${c.id}/destinatari?filtro=${filtro}`, [c.stato, e.inviati, e.consegnati, e.aperti, e.cliccati]);
  const filtri = email ? FILTRI_EMAIL : FILTRI_SMS;
  return (<>
    <div className="grid g4 mb">
      <Kpi label="Inviati" value={n(e.inviati)} accent foot={c.stato === 'IN_INVIO' ? `${n(e.in_coda)} ancora in coda` : `conclusa il ${itDateTime(c.conclusa_il)}`} />
      <Kpi label="Consegnati" value={e.esiti_ricevuti ? perc(e.tasso_consegna) : '–'} foot={e.esiti_ricevuti ? `${n(e.consegnati)} su ${n(e.inviati)}${e.in_attesa ? ` · ${n(e.in_attesa)} in attesa di esito` : ''}` : 'esiti non ancora ricevuti dal fornitore'} />
      {email ? <Kpi label="Aperture" value={perc(e.tasso_apertura)} foot={`${n(e.aperti)} persone hanno aperto`} /> : <Kpi label="Non consegnati" value={n(e.rimbalzi + e.non_consegnati)} foot={`${n(e.rimbalzi)} numeri non validi`} />}
      {email ? <Kpi label="Clic" value={perc(e.tasso_clic)} foot={`${n(e.cliccati)} persone hanno cliccato`} /> : <Kpi label="Non partiti" value={n(e.esclusi)} foot="esclusi dai controlli" />}
    </div>
    {email && <div className="grid g4 mb">
      <Kpi label="Rimbalzi" value={n(e.rimbalzi + e.non_consegnati)} foot={`${n(e.rimbalzi)} definitivi, esclusi da soli`} />
      <Kpi label="Disiscritti" value={n(e.disiscritti)} foot={e.tasso_disiscrizione != null ? `${perc(e.tasso_disiscrizione)} degli inviati` : ''} />
      <Kpi label="Reclami" value={n(e.reclami)} foot="segnalata come indesiderata" />
      <Kpi label="Non partiti" value={n(e.esclusi + e.falliti)} foot="esclusi dai controlli o respinti" />
    </div>}
    {!e.esiti_ricevuti && e.inviati > 0 && <div className="alert info mb"><div>{email ? 'Consegne, aperture e clic arrivano dal fornitore email pochi minuti dopo l\'invio. Se dopo un\'ora non c\'è nulla, l\'indirizzo degli eventi non è configurato nel fornitore: è in Canali e controlli.' : 'Lo stato di consegna degli SMS si legge dal fornitore ogni 10 minuti.'}</div></div>}
    {email && e.aperti > 0 && <div className="small muted mb">Le aperture sono un dato indicativo: chi blocca le immagini non risulta, e alcuni programmi di posta aprono da soli. I clic sono il dato affidabile.</div>}
    <div className="grid g2 mb">
      {email && <Card title="Collegamenti seguiti" flush>
        {!e.link.length ? <div className="small muted" style={{ padding: 14 }}>Nessun clic registrato.</div> : <div className="table-wrap"><table className="t"><thead><tr><th>Collegamento</th><th className="num">Persone</th><th className="num">Clic</th></tr></thead>
          <tbody>{e.link.map((l) => <tr key={l.link}><td className="small" style={{ wordBreak: 'break-all' }}>{l.link}</td><td className="num">{n(l.persone)}</td><td className="num">{n(l.clic)}</td></tr>)}</tbody></table></div>}
      </Card>}
      <Card title="Per lista" flush>
        {!e.liste.length ? <div className="small muted" style={{ padding: 14 }}>Nessun invio partito.</div> : <div className="table-wrap"><table className="t"><thead><tr><th>Lista</th><th className="num">Inviati</th><th className="num">Consegnati</th>{email && <><th className="num">Aperture</th><th className="num">Clic</th></>}</tr></thead>
          <tbody>{e.liste.map((l) => <tr key={l.lista}><td>{l.lista}</td><td className="num">{n(l.inviati)}</td><td className="num">{perc(l.tasso_consegna)}</td>{email && <><td className="num">{perc(l.tasso_apertura)}</td><td className="num">{perc(l.tasso_clic)}</td></>}</tr>)}</tbody></table></div>}
      </Card>
    </div>
    <Card title="Esito per destinatario" flush className="mb" actions={<a className="btn sm ghost" href={`${apiBase}/campagne/${c.id}/destinatari.csv?filtro=${filtro}`}><Icon name="download" />Esporta</a>}>
      <div style={{ padding: '10px 14px 0' }}><Tabs value={filtro} onChange={setFiltro} items={filtri.map(([value, label]) => ({ value, label }))} /></div>
      {!dest.data ? <Loading /> : !dest.data.length ? <div className="small muted" style={{ padding: 14 }}>Nessun destinatario in questo gruppo.</div> : (
        <div className="table-wrap" style={{ maxHeight: 420, overflow: 'auto' }}><table className="t"><thead><tr><th>Destinatario</th><th>Indirizzo</th><th>Esito</th>{email && <><th>Aperto</th><th>Clic</th></>}<th>Dettaglio</th></tr></thead>
          <tbody>{dest.data.map((x, i) => <tr key={i}><td>{x.nome || <span className="muted">–</span>}{x.lista && <div className="small muted">{x.lista}</div>}</td><td className="mono small">{x.indirizzo}</td><td>{statoRiga(x)}{x.disiscritto && <> <Badge tone="amber">disiscritto</Badge></>}</td>
            {email && <><td className="small">{x.aperto_il ? `${itDateTime(x.aperto_il)}${x.aperture > 1 ? ` · ${x.aperture} volte` : ''}` : <span className="muted">–</span>}</td><td className="small">{x.clic_il ? `${itDateTime(x.clic_il)}${x.clic > 1 ? ` · ${x.clic}` : ''}` : <span className="muted">–</span>}</td></>}
            <td className="small muted">{x.stato === 'ESCLUSO' || x.stato === 'FALLITO' ? x.motivo : x.rimbalzo ? x.esito : x.consegnato_il ? `consegnato ${itDateTime(x.consegnato_il)}` : x.esito || ''}</td></tr>)}</tbody></table></div>)}
      {dest.data && dest.data.length >= 2000 && <div className="small muted" style={{ padding: '6px 14px' }}>Mostrati i primi 2.000: l'esportazione li contiene tutti.</div>}
    </Card>
  </>);
}

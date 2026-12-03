// Cruscotto dell'Organismo di Vigilanza: composizione, documenti in vigore, prossime riunioni, verbali, rilievi e ultimo report.
import React from 'react';
import { Link } from 'react-router-dom';
import { useApi, base, apiBase } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itData, meseEsteso, STATO_R, KIND_DOC, MODALITA } from '../util.js';

const K = ({ l, v, f, to }) => <Link to={to} className="card kpi" style={{ textDecoration: 'none', color: 'inherit' }}><div className="lbl">{l}</div><div className="val">{v}</div>{f && <div className="foot">{f}</div>}</Link>;
export default function Home({ u }) {
  const { data: d, error } = useApi('/home');
  if (error) return <ErrorBox error={error} />; if (!d) return <Loading />;
  return (
    <div>
      <PageHead title="Organismo di Vigilanza" icon="shield" sub={`D.Lgs. 231/2001 · ${u.isMembro ? 'accesso come componente dell\'Organismo' : u.redige ? 'accesso come titolare della Suite: presenze e verbali anche in redazione; chiusura con firma e approvazione ai componenti; piano di vigilanza riservato ai componenti' : 'accesso come Direzione: verbali in bozza, presenze e piano di vigilanza restano riservati ai membri'}`}
        actions={<a className="btn ghost" href={d.segnalazioni_url} target="_blank" rel="noopener noreferrer"><Icon name="external" />Canale segnalazioni</a>} />
      {d.da_approvare.length > 0 && <div className="odv-avviso">Hai {d.da_approvare.length === 1 ? 'un verbale' : `${d.da_approvare.length} verbali`} da approvare: {d.da_approvare.map((v) => <Link key={v.id} to={`${base}/verbali/${v.id}`} style={{ marginRight: 10 }}>n. {v.numero}/{v.anno}</Link>)}</div>}
      {d.mancanti.length > 0 && <div className="odv-avviso">Documenti ancora da caricare: {d.mancanti.map((k) => KIND_DOC[k]).join(', ')}. <Link to={`${base}/documenti`}>Caricali ora</Link></div>}
      <div className="odv-kpi">
        <K to={`${base}/calendario`} l={`Riunioni ${d.anno}`} v={`${d.k.svolte} / ${d.k.previste}`} f="svolte su programmate" />
        <K to={u.leggeVerbali ? `${base}/verbali` : `${base}/calendario`} l="Verbali approvati" v={d.k.verbali_approvati} f={u.isMembro ? `${d.k.verbali_bozza} in bozza · ${d.k.verbali_approvazione} in approvazione` : `anno ${d.anno}`} />
        <K to={`${base}/rilievi`} l="Rilievi aperti" v={d.k.rilievi_aperti} f={d.k.rilievi_scaduti ? `${d.k.rilievi_scaduti} oltre la scadenza` : 'nessuno scaduto'} />
        <K to={`${base}/flussi`} l="Ultimo report mensile" v={d.k.ultimo_report ? meseEsteso(d.k.ultimo_report) : 'nessuno'} f={`inviato da ${d.casella}`} />
      </div>
      <div className="odv-doc">
        <Card title="Composizione" icon="users" actions={<Link className="btn sm ghost" to={`${base}/membri`}>Apri</Link>}>
          {d.membri.map((m) => <div key={m.id} className="row" style={{ marginBottom: 8 }}><div><b>{m.nome}</b><div className="small muted">{m.carica === 'PRESIDENTE' ? 'Presidente' : m.tipo === 'INTERNO' ? 'Membro interno' : 'Membro'}{m.scadenza ? ` · in carica fino al ${itData(m.scadenza)}` : ''}</div></div></div>)}
        </Card>
        <Card title="Documenti in vigore" icon="folder" actions={<Link className="btn sm ghost" to={`${base}/documenti`}>Apri</Link>}>
          {['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV'].map((k) => { const x = d.documenti.find((y) => y.kind === k); return <div key={k} style={{ marginBottom: 8 }}><b>{KIND_DOC[k]}</b><div className="small muted">{x ? `${x.revisione ? `rev. ${x.revisione}` : 'caricato'}${x.data_doc ? ` del ${itData(x.data_doc)}` : ''}` : 'non ancora caricato'}</div></div>; })}
        </Card>
        <Card title="Prossime riunioni" icon="calendar" actions={<Link className="btn sm ghost" to={`${base}/calendario`}>Calendario</Link>}>
          {!d.prossime.length ? <div className="small muted">Nessuna riunione in programma.</div> : d.prossime.map((r) => <div key={r.id} style={{ marginBottom: 8 }}><b>{itData(r.data)} ore {r.ora_inizio}</b> <Badge tone={STATO_R[r.stato][1]}>{STATO_R[r.stato][0]}</Badge><div className="small muted">n. {r.numero}/{r.anno} · {MODALITA[r.modalita]}{r.luogo ? ` · ${r.luogo}` : ''}</div></div>)}
        </Card>
      </div>
      {u.isMembro && <p className="small muted" style={{ marginTop: 12 }}>Piano di vigilanza {d.anno}: {d.k.attivita_concluse} attività concluse, {d.k.attivita_aperte} da completare. <Link to={`${base}/piano`}>Apri il piano</Link></p>}
      <span style={{ display: 'none' }}>{apiBase}</span>
    </div>
  );
}

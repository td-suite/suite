// Piccolo cockpit dei flussi informativi (v0.99.51): ciò che è stato trasmesso all'ODV nell'ultimo mese e nell'ultimo semestre, con
// grafici e sintesi in parole, anche a confronto. Dati da GET /flussi/cockpit: sei mesi chiusi, una serie numerica per indicatore.
import React, { useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, Cell } from 'recharts';
import { useApi } from '../api.js';
import { Card, Loading, ErrorBox, Seg, Badge } from '../../../components/ui.jsx';
import { itDataOra, meseEsteso } from '../util.js';

const COLORI = ['#1C505E', '#C98A00', '#71B1BD', '#8E5BB5', '#B3261E'];
const fmt = (v, u) => (v == null ? 'n.d.' : u === '€' ? `${Math.round(v).toLocaleString('it-IT')} €` : u === '%' ? `${String(v).replace('.', ',')}%` : Number(v).toLocaleString('it-IT'));
const corto = (v, u) => (u === '€' ? (Math.abs(v) >= 1000 ? `${Math.round(v / 1000).toLocaleString('it-IT')}k` : String(Math.round(v))) : u === '%' ? `${v}%` : String(v));

function Grafico({ serie, etichette, vista }) {
  const [nascoste, setNascoste] = useState([]);
  const visibili = serie.filter((s) => s.disponibile && !nascoste.includes(s.chiave));
  const unita = serie[0].unita; const perc = serie.filter((s) => s.unita === '%'); const base = serie.filter((s) => s.unita !== '%');
  // ultimo mese: ultimo e precedente affiancati per indicatore; semestre e confronto: i sei mesi, una riga o una barra per indicatore
  if (vista === 'mese') {
    const dati = serie.filter((s) => s.disponibile).map((s) => ({ nome: s.titolo, precedente: s.valori[4], ultimo: s.valori[5], unita: s.unita }));
    if (!dati.length) return <div className="small muted">Nessun dato disponibile.</div>;
    return (<ResponsiveContainer width="100%" height={Math.max(150, 46 * dati.length + 50)}><ComposedChart data={dati} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }}>
      <CartesianGrid horizontal={false} stroke="#e6ecee" /><XAxis type="number" tickFormatter={(v) => corto(v, base.length ? base[0].unita : unita)} fontSize={11} /><YAxis type="category" dataKey="nome" width={170} fontSize={11} />
      <Tooltip formatter={(v, n, p) => [fmt(v, p.payload.unita), n]} /><Legend wrapperStyle={{ fontSize: 12 }} />
      <Bar dataKey="precedente" name={etichette[4]} fill="#B9CDD2" barSize={12} /><Bar dataKey="ultimo" name={etichette[5]} fill="#1C505E" barSize={12} /></ComposedChart></ResponsiveContainer>);
  }
  const dati = etichette.map((e, i) => ({ mese: e, ...Object.fromEntries(serie.map((s) => [s.chiave, s.valori[i]])) }));
  const linee = unita === '€';   // importi: linee a confronto; conteggi: barre affiancate; percentuali: linea sull'asse di destra
  return (<>
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>{serie.map((s, i) => <button key={s.chiave} type="button" disabled={!s.disponibile} onClick={() => setNascoste((n) => (n.includes(s.chiave) ? n.filter((x) => x !== s.chiave) : [...n, s.chiave]))} className="chip" title={s.disponibile ? 'Mostra o nascondi nel grafico' : s.motivo || ''}
      style={{ cursor: s.disponibile ? 'pointer' : 'default', opacity: !s.disponibile ? 0.45 : nascoste.includes(s.chiave) ? 0.5 : 1, borderLeft: `4px solid ${COLORI[i % COLORI.length]}`, textDecoration: nascoste.includes(s.chiave) ? 'line-through' : 'none' }}>{s.titolo}{!s.disponibile ? ' · n.d.' : ''}</button>)}</div>
    {!visibili.length ? <div className="small muted">Scegli almeno un indicatore.</div> : <ResponsiveContainer width="100%" height={250}><ComposedChart data={dati} margin={{ left: 4, right: perc.length ? 4 : 16, top: 8, bottom: 0 }}>
      <CartesianGrid vertical={false} stroke="#e6ecee" /><XAxis dataKey="mese" fontSize={11} /><YAxis yAxisId="s" fontSize={11} allowDecimals={unita === '€'} tickFormatter={(v) => corto(v, base.length ? base[0].unita : '%')} width={46} />
      {perc.length > 0 && base.length > 0 && <YAxis yAxisId="d" orientation="right" fontSize={11} tickFormatter={(v) => `${v}%`} width={40} domain={[0, 100]} />}
      <Tooltip formatter={(v, n, p) => [fmt(v, serie.find((s) => s.chiave === p.dataKey)?.unita), n]} />
      {vista === 'confronto' && <ReferenceLine yAxisId="s" x={etichette[5]} stroke="#F7F052" strokeWidth={26} strokeOpacity={0.45} />}
      {serie.map((s, i) => (!s.disponibile || nascoste.includes(s.chiave) ? null : (linee || s.unita === '%')
        ? <Line key={s.chiave} yAxisId={s.unita === '%' && base.length ? 'd' : 's'} type="monotone" dataKey={s.chiave} name={s.titolo} stroke={COLORI[i % COLORI.length]} strokeWidth={2.2} strokeDasharray={i % 2 ? '6 3' : undefined} dot={{ r: 3 }} connectNulls />
        : <Bar key={s.chiave} yAxisId="s" dataKey={s.chiave} name={s.titolo} fill={COLORI[i % COLORI.length]} maxBarSize={22}>{vista === 'confronto' ? dati.map((_, k) => <Cell key={k} fillOpacity={k === 5 ? 1 : 0.55} />) : null}</Bar>))}
    </ComposedChart></ResponsiveContainer>}
  </>);
}

export default function CockpitFlussi() {
  const { data: d, error } = useApi('/flussi/cockpit'); const [vista, setVista] = useState('mese');
  if (error) return <ErrorBox error={error} />; if (!d) return <Card title="Cockpit dei flussi" icon="stats"><Loading /></Card>;
  const testo = (s) => (vista === 'mese' ? s.sintesi.mese : vista === 'semestre' ? s.sintesi.semestre : s.sintesi.confronto);
  const periodo = vista === 'mese' ? meseEsteso(d.ultimo) : `${meseEsteso(d.mesi[0])} – ${meseEsteso(d.ultimo)}`;
  return (
    <Card title={`Cockpit dei flussi · ${vista === 'mese' ? 'ultimo mese' : vista === 'semestre' ? 'ultimo semestre' : 'ultimo mese e semestre a confronto'}`} icon="stats"
      actions={<Seg value={vista} onChange={setVista} label="Periodo" items={[{ value: 'mese', label: 'Ultimo mese' }, { value: 'semestre', label: 'Ultimo semestre' }, { value: 'confronto', label: 'A confronto' }]} />}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}><b style={{ textTransform: 'capitalize' }}>{periodo}</b>
        {d.trasmesso ? <Badge tone={d.trasmesso.inviato_at ? 'green' : 'grey'}>{d.trasmesso.inviato_at ? `Report di ${meseEsteso(d.ultimo)} trasmesso il ${itDataOra(d.trasmesso.inviato_at)}` : `Report di ${meseEsteso(d.ultimo)} generato, non ancora inviato`}</Badge> : <Badge tone="red">Report di {meseEsteso(d.ultimo)} non ancora generato</Badge>}
        {vista !== 'mese' && <Badge tone="grey">{d.report_inviati_nel_semestre} report trasmessi su 6 mesi</Badge>}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }} className="odv-cockpit">
        {d.gruppi.map((g) => { const serie = d.serie.filter((s) => s.gruppo === g.chiave); return (
          <div key={g.chiave} className="odv-punto" style={{ marginBottom: 0 }}>
            <h3>{g.titolo}</h3>
            <Grafico serie={serie} etichette={d.etichette} vista={vista} />
            <ul className="small" style={{ margin: '10px 0 0', paddingLeft: 18 }}>{serie.map((s) => <li key={s.chiave} style={{ marginBottom: 3, color: s.disponibile ? 'inherit' : 'var(--muted, #6b7a80)' }}>{testo(s)}</li>)}</ul>
          </div>); })}
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>Dati letti dai moduli della Suite alla data di oggi per i sei mesi chiusi fino a {meseEsteso(d.ultimo)} ({itDataOra(d.generato_at)}). {vista === 'confronto' ? 'Nel grafico l\'ultimo mese è evidenziato; nel testo è messo a confronto con la media del semestre. ' : ''}Crediti aperti e valore di magazzino, che sono valori a una data e non di periodo, restano nel report.</p>
    </Card>
  );
}

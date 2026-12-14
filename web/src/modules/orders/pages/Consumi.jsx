import React, { useState, useEffect } from 'react';
import { useAuth, isOps } from '../auth.jsx';
import { qs, API_BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Field, Icon, Kpi, StrutturaOptions } from '../components/ui.jsx';
import { KIND } from '../format.js';
import { euro } from '../components/amazon.jsx';

// v0.99.75 · Consumi (CEO, 14/12/2026): verifica e controllo dei consumi per articolo e per sede. Consumate = scarichi + rettifiche
// della giacenza mensile; a fianco l'ordinato del periodo e i segnali (picco, accumulo, consumo non misurato).
const SCHEDE = [['controllo', 'Da controllare'], ['teorico', 'Teorico dagli esami'], ['articolo', 'Per articolo'], ['sede', 'Per sede'], ['dettaglio', 'Sede e articolo']];
const SEGNALE = { PICCO: ['Picco', 'red'], ACCUMULO: ['Accumulo', 'amber'], NON_MISURATO: ['Non misurato', 'grey'] };
const meseIt = (m) => `${m.slice(5)}/${m.slice(2, 4)}`;
const meseMeno = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

function Serie({ valori, mesi }) {
  const max = Math.max(1, ...valori);
  return <div className="row" style={{ gap: 2, alignItems: 'flex-end', height: 26 }} role="img" aria-label={`Consumo per mese: ${valori.map((v, i) => `${meseIt(mesi[i])} ${v}`).join(', ')}`}>
    {valori.map((v, i) => <div key={i} title={`${meseIt(mesi[i])}: ${v}`} style={{ width: 9, height: Math.max(2, Math.round((Math.max(0, v) / max) * 26)), background: v > 0 ? 'var(--teal)' : 'var(--line)', borderRadius: 2 }} />)}
  </div>;
}

export default function Consumi() {
  const { user } = useAuth();
  const ops = isOps(user);
  const [f, setF] = useState({ da: meseMeno(5), a: meseMeno(0), struttura_id: '', categoria: '', q: '' });
  const [cerca, setCerca] = useState('');
  const [scheda, setScheda] = useState('controllo');
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.q === cerca.trim() ? x : { ...x, q: cerca.trim() })), 350); return () => clearTimeout(t); }, [cerca]);
  const { data } = useApi(`/stats/consumi${qs(f)}`);
  const [meseT, setMeseT] = useState(meseMeno(1));
  const teo = useApi(scheda === 'teorico' ? `/stats/consumo-teorico${qs({ mese: meseT, struttura_id: f.struttura_id })}` : null, [scheda, meseT, f.struttura_id]);
  const TEO = { MANCA: ['Manca in giacenza', 'red'], AVANZA: ['Avanza in giacenza', 'amber'], CONSUMO_ALTO: ['Consumo sopra il teorico', 'red'], CONSUMO_BASSO: ['Consumo sotto il teorico', 'amber'] };
  const d = data;
  const segnalate = d ? d.righe.filter((r) => r.segnali.length) : [];
  const Mesi = () => d.mesi.map((m) => <th key={m} className="num">{meseIt(m)}</th>);
  const Valori = ({ v }) => v.map((n, i) => <td key={i} className="num">{n || <span className="faint">·</span>}</td>);
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Consumi</h1><div className="sub">Verifica e controllo dei consumi per articolo e per sede, in confezioni</div></div>
        <div className="row"><a className="btn ghost" href={`${API_BASE}/stats/consumi.xlsx${qs(f)}`}><Icon name="download" size={16} />Excel</a></div>
      </div>
      <div className="filters">
        <Field label="Dal mese"><input type="month" value={f.da} max={f.a} onChange={(e) => e.target.value && setF({ ...f, da: e.target.value })} /></Field>
        <Field label="Al mese"><input type="month" value={f.a} min={f.da} onChange={(e) => e.target.value && setF({ ...f, a: e.target.value })} /></Field>
        {ops && <Field label="Sede"><select value={f.struttura_id} onChange={(e) => setF({ ...f, struttura_id: e.target.value })}><option value="">Tutte</option><StrutturaOptions strutture={d?.strutture} /></select></Field>}
        <Field label="Categoria"><select value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })}><option value="">Tutte</option>{(d?.categorie || []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
        <Field label="Cerca un articolo" style={{ minWidth: 240 }}><input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Nome o codice" /></Field>
      </div>
      {!d ? <Loading /> : (<>
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <Kpi label="Confezioni consumate" value={d.totali.consumate} foot="scarichi e rettifiche di giacenza" />
          <Kpi label="Confezioni ordinate" value={d.totali.ordinate} foot={`ricevute ${d.totali.ricevute}`} />
          <Kpi label="Valore consumato" value={euro(d.totali.valore)} foot="solo articoli con prezzo a confezione" />
          <Kpi label="Da controllare" value={d.totali.segnali} foot="picchi, accumuli, consumi non misurati" accent={d.totali.segnali > 0} />
        </div>
        <div className="tabs" role="tablist">{SCHEDE.filter(([k]) => ops || k !== 'sede').map(([k, l]) => <button key={k} role="tab" aria-selected={scheda === k} className={scheda === k ? 'on' : ''} onClick={() => setScheda(k)}>{l}{k === 'controllo' && segnalate.length ? ` (${segnalate.length})` : ''}</button>)}</div>
        {scheda === 'controllo' && (
          <Card flush>{!segnalate.length ? <Empty>Nessun consumo da controllare nel periodo</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr>{ops && <th>Sede</th>}<th>Articolo</th><th>Andamento</th><th className="num">Consumate</th><th className="num">Media mensile</th><th className="num">Ordinate</th><th>Segnale</th></tr></thead>
              <tbody>{segnalate.map((r) => (
                <tr key={`${r.struttura_id}:${r.article_id}`}>
                  {ops && <td>{r.struttura}</td>}<td><span className="strong">{r.name}</span><div className="small muted mono">{r.code}</div></td>
                  <td><Serie valori={r.consumate} mesi={d.mesi} /></td><td className="num">{r.tot.consumate}</td><td className="num">{r.media.toLocaleString('it-IT')}</td><td className="num">{r.tot.ordinate}</td>
                  <td className="small">{r.segnali.map((s) => <div key={s.tipo}><Badge tone={SEGNALE[s.tipo][1]}>{SEGNALE[s.tipo][0]}</Badge> {s.testo}</div>)}</td>
                </tr>))}</tbody>
            </table></div>)}
          </Card>
        )}
        {scheda === 'teorico' && (
          <Card flush actions={<Field label=""><input type="month" aria-label="Mese del consumo teorico" value={meseT} max={meseMeno(0)} onChange={(e) => e.target.value && setMeseT(e.target.value)} /></Field>}>
            {!teo.data ? <Loading /> : !teo.data.righe.length ? <Empty>Nessun esame e nessun consumo nel mese scelto</Empty> : (
              <div className="table-wrap"><table className="t">
                <thead><tr>{ops && <th>Sede</th>}<th>Articolo</th><th className="num">Esami</th><th className="num">Consumo teorico</th><th className="num">Consumo effettivo</th><th className="num">Giacenza attesa</th><th className="num">Giacenza inserita</th><th>Segnale</th></tr></thead>
                <tbody>{teo.data.righe.map((r) => (
                  <tr key={`${r.struttura_id}:${r.article_id}`}>{ops && <td className="small">{r.struttura}</td>}<td><span className="strong">{r.name}</span><div className="small muted mono">{r.code} · {r.pezzi_confezione} pezzi a confezione</div></td>
                    <td className="num">{r.esami || '–'}</td><td className="num strong">{r.senza_correlazione ? '–' : r.teorico.toLocaleString('it-IT')}</td><td className="num">{r.effettivo.toLocaleString('it-IT')}</td><td className="num">{r.giacenza_attesa ?? '–'}</td><td className="num">{r.giacenza_inserita ?? '–'}</td>
                    <td className="small">{r.senza_correlazione ? <Badge tone="grey">nessun esame correlato</Badge> : r.segnali.length ? r.segnali.map((s) => <div key={s.tipo}><Badge tone={TEO[s.tipo][1]}>{TEO[s.tipo][0]}</Badge> {s.testo}</div>) : <Badge tone="green">in linea</Badge>}</td></tr>))}</tbody>
              </table></div>)}
            <div className="small muted" style={{ padding: 12 }}>Consumo teorico = esami del mese per i pezzi previsti dalla correlazione tra esami e materiali, diviso per i pezzi a confezione. Giacenza attesa = giacenza dell'inventario precedente più le entrate del mese meno il consumo teorico: si confronta con la giacenza inserita nell'inventario del mese. Soglia del segnale: almeno una confezione e almeno il 25% del teorico.{teo.data?.totali.sedi_senza_produzione.length ? ` Sedi senza esami registrati nel mese: ${teo.data.totali.sedi_senza_produzione.join(', ')}.` : ''}</div>
          </Card>
        )}
        {scheda === 'articolo' && (
          <Card flush>{!d.per_articolo.length ? <Empty>Nessun movimento nel periodo</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Articolo</th><th>Categoria</th>{ops && <th className="num">Sedi</th>}<Mesi /><th className="num">Consumate</th><th className="num">Media</th><th className="num">Ordinate</th><th className="num">Valore</th></tr></thead>
              <tbody>{d.per_articolo.map((r) => (
                <tr key={r.article_id}><td><span className="strong">{r.name}</span><div className="small muted mono">{r.code}</div></td><td className="small">{r.categoria}</td>{ops && <td className="num">{r.voci}</td>}
                  <Valori v={r.consumate} /><td className="num strong">{r.tot.consumate}</td><td className="num">{r.media.toLocaleString('it-IT')}</td><td className="num">{r.tot.ordinate}</td><td className="num">{r.valore ? euro(r.valore) : '–'}</td></tr>))}</tbody>
            </table></div>)}
          </Card>
        )}
        {scheda === 'sede' && ops && (
          <Card flush>{!d.per_sede.length ? <Empty>Nessun movimento nel periodo</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Sede</th><th className="num">Articoli</th><Mesi /><th className="num">Consumate</th><th className="num">Media</th><th className="num">Ordinate</th><th className="num">Valore</th><th className="num">Segnali</th></tr></thead>
              <tbody>{d.per_sede.map((r) => (
                <tr key={r.struttura_id} className="click" onClick={() => { setF({ ...f, struttura_id: String(r.struttura_id) }); setScheda('dettaglio'); }}><td><span className="strong">{r.struttura}</span><div className="small muted">{KIND[r.kind]}</div></td><td className="num">{r.voci}</td>
                  <Valori v={r.consumate} /><td className="num strong">{r.tot.consumate}</td><td className="num">{r.media.toLocaleString('it-IT')}</td><td className="num">{r.tot.ordinate}</td><td className="num">{r.valore ? euro(r.valore) : '–'}</td><td className="num">{r.segnali ? <Badge tone="amber">{r.segnali}</Badge> : '–'}</td></tr>))}</tbody>
            </table></div>)}
          </Card>
        )}
        {scheda === 'dettaglio' && (
          <Card flush>{!d.righe.length ? <Empty>Nessun movimento nel periodo</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr>{ops && <th>Sede</th>}<th>Articolo</th><Mesi /><th className="num">Consumate</th><th className="num">di cui scaricate</th><th className="num">di cui da giacenza</th><th className="num">Ordinate</th><th className="num">Ricevute</th></tr></thead>
              <tbody>{d.righe.slice(0, 600).map((r) => (
                <tr key={`${r.struttura_id}:${r.article_id}`}>{ops && <td className="small">{r.struttura}</td>}<td><span className="strong">{r.name}</span><div className="small muted mono">{r.code}</div></td>
                  <Valori v={r.consumate} /><td className="num strong">{r.tot.consumate}</td><td className="num">{r.tot.scaricate}</td><td className="num">{r.tot.rettifiche}</td><td className="num">{r.tot.ordinate}</td><td className="num">{r.tot.ricevute}</td></tr>))}</tbody>
            </table></div>)}
            {d.righe.length > 600 && <div className="small muted" style={{ padding: 12 }}>Mostrate le prime 600 righe di {d.righe.length}: restringi con i filtri o scarica l'Excel.</div>}
          </Card>
        )}
        <p className="small muted" style={{ marginTop: 12 }}>Consumate = confezioni scaricate più le rettifiche della giacenza mensile (le confezioni trovate in meno alla conta sono consumo non scaricato). Media mensile sui mesi conclusi{d.ultimo_chiuso ? `, fino a ${meseIt(d.ultimo_chiuso)}` : ''}. Una struttura che non scarica e non dichiara la giacenza non ha consumo misurabile: compare come "non misurato".</p>
      </>)}
    </div>
  );
}

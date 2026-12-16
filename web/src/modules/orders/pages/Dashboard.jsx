import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { useAuth, isOps } from '../auth.jsx';
import { useApi, Loading, Card, Kpi, StatusBadge, Badge, Icon, ErrorBox, useToast } from '../components/ui.jsx';
import { itDateTime, monthLabel, STATUS, KIND, today } from '../format.js';
import { api, BASE } from '../api.js';

export default function Dashboard() {
  const { user } = useAuth();
  const ops = isOps(user);
  const nav = useNavigate();
  const { data: d, reload } = useApi('/stats/dashboard');
  const toast = useToast();
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  // v0.99.75 · pulizia dell'elenco: un ordine annullato si può eliminare da qui (Area Operations), uno alla volta o tutti insieme
  const elimina = async (e, ordini) => {
    e.stopPropagation(); setErr(null);
    if (!window.confirm(ordini.length === 1 ? `Eliminare definitivamente l'ordine annullato ${ordini[0].number}? Sparisce dall'elenco, dall'archivio e dalle statistiche; l'operazione non si annulla.` : `Eliminare definitivamente i ${ordini.length} ordini annullati dell'elenco (${ordini.map((o) => o.number).join(', ')})? Spariscono dall'archivio e dalle statistiche; l'operazione non si annulla.`)) return;
    setBusy(true); let fatti = 0; const falliti = [];
    for (const o of ordini) { try { await api.del(`/orders/${o.id}`); fatti++; } catch (x) { falliti.push(x.message || String(x)); } }
    setBusy(false);
    if (fatti) toast(fatti === 1 ? 'Ordine annullato eliminato' : `${fatti} ordini annullati eliminati`);
    if (falliti.length) setErr(new Error(falliti.join(' · ')));
    reload();
  };
  if (!d) return <div className="page"><Loading /></div>;
  const n = (s) => d.byStatus.find((x) => x.status === s)?.n || 0;
  const urgent = d.byStatus.reduce((s, x) => s + x.urgent, 0);
  const day = Number(today().slice(8, 10));
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{ops ? 'Andamento' : 'Cruscotto'}</h1><div className="sub">{ops ? 'Filiera degli ordini: verifiche, consegne, giacenze della rete' : `${user.struttura_name}: ordini, materiale e scadenze`}</div></div>
        <div className="row">
          {(ops || user.struttura_kind === 'CLIENTE') && <button className="btn" onClick={() => nav(`${BASE}/catalogo`)}><Icon name="cart" size={16} />Nuovo ordine</button>}
          {!ops && user.struttura_kind !== 'CLIENTE' && <button className="btn" onClick={() => nav(`${BASE}/giacenze`)}><Icon name="check" size={16} />Giacenza mensile</button>}
        </div>
      </div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        {ops ? <>
          <Kpi label="Da approvare" value={n('INVIATO')} foot={urgent ? `${urgent} urgenti` : 'richieste inviate dalle strutture'} accent />
          <Kpi label="Da evadere" value={n('APPROVATO') + n('PRESO_IN_CARICO')} foot={d.supplier?.last_poll_at ? `ultima lettura del fornitore ${itDateTime(d.supplier.last_poll_at)}` : 'il fornitore non ha ancora letto le API'} />
          <Kpi label="In consegna e da caricare" value={n('SPEDITO') + n('CONSEGNATO') + n('IMMAGAZZINATO')} foot={`${n('CONSEGNATO')} in attesa di carico interno`} />
          <Kpi label="Difformità aperte" value={d.openIssues} foot={`${d.pendingCounts?.length || 0} giacenze mensili mancanti`} />
        </> : <>
          {/* v0.99.83: il cliente Service non tiene giacenza: ordina ciò che gli serve e il processo si chiude alla consegna */}
          {user.struttura_kind === 'CLIENTE' ? <>
            <Kpi label="Ordini in corso" value={n('INVIATO') + n('APPROVATO') + n('PRESO_IN_CARICO') + n('SPEDITO')} foot={`${n('INVIATO')} in attesa di approvazione`} accent />
            <Kpi label="In arrivo" value={(d.inTransit || []).length} foot="ordini spediti, in consegna" />
            <Kpi label="Ricevute questo mese" value={d.stock.used_month} foot="confezioni consegnate" />
          </> : <>
          <Kpi label="Confezioni in giacenza" value={d.stock.packs} foot={d.stock.expiring ? `${d.stock.expiring} in scadenza entro 60 giorni` : 'nessuna in scadenza a 60 giorni'} accent />
          <Kpi label="In arrivo" value={(d.inTransit || []).length} foot={`${d.toReceive.length} consegnati da caricare`} />
          <Kpi label="In uso questo mese" value={d.stock.used_month} foot="confezioni messe in uso" />
          </>}
          {d.stockCount ? <Kpi label={`Giacenza di ${monthLabel(d.stockCount.month)}`} value={d.stockCount.status === 'CONFERMATO' ? 'Confermata' : d.stockCount.status === 'BOZZA' ? 'Bozza' : 'Da inserire'} foot={d.stockCount.status === 'CONFERMATO' ? 'ordine del mese generato' : day > d.stockCount.deadline ? `scadenza del ${d.stockCount.deadline} superata` : `entro il giorno ${d.stockCount.deadline}`} /> : <Kpi label="Ordini aperti" value={d.byStatus.reduce((s, x) => s + x.n, 0)} foot={`${d.openIssues} difformità aperte`} />}
        </>}
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)' }}>
        <div>
          {!ops && d.toReceive.length > 0 && (
            <div className="alert warn" style={{ marginBottom: 16 }}><Icon name="truck" size={18} /><div>{user.struttura_kind === 'CLIENTE' ? <>Ordini consegnati: {d.toReceive.map((o) => <Link key={o.id} to={`${BASE}/ordini/${o.id}`} style={{ marginRight: 8 }}>{o.number}</Link>)}</> : <>Materiale consegnato da caricare nel magazzino interno (fase 5): {d.toReceive.map((o) => <Link key={o.id} to={`${BASE}/carico/${o.id}`} style={{ marginRight: 8 }}>{o.number}</Link>)}</>}</div></div>
          )}
          {!ops && d.stockCount && d.stockCount.status !== 'CONFERMATO' && day > d.stockCount.deadline - 4 && (
            <div className="alert err" style={{ marginBottom: 16 }}><Icon name="alert" size={18} /><div>Giacenza di {monthLabel(d.stockCount.month)} da {d.stockCount.status === 'BOZZA' ? 'completare e confermare' : 'inserire'} entro il giorno {d.stockCount.deadline}. <Link to={`${BASE}/giacenze`}>Apri la giacenza</Link></div></div>
          )}
          <ErrorBox error={err} />
          <Card title="Ultimi movimenti" flush actions={ops && d.recent.filter((o) => o.status === 'ANNULLATO').length > 1 && <button className="btn sm ghost" disabled={busy} onClick={(e) => elimina(e, d.recent.filter((o) => o.status === 'ANNULLATO'))}><Icon name="trash" size={14} />Elimina gli annullati ({d.recent.filter((o) => o.status === 'ANNULLATO').length})</button>}>
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Ordine</th>{ops && <th>Struttura</th>}<th>Stato</th><th className="num">Confezioni</th><th>Aggiornato</th>{ops && <th />}</tr></thead>
              <tbody>{d.recent.map((o) => <tr key={o.id} className="click" onClick={() => nav(`${BASE}/ordini/${o.id}`)}><td><span className="mono strong">{o.number}</span>{o.urgent && <> <Badge tone="red">Urgente</Badge></>}{o.anomalies > 0 && <> <Badge tone="mauve">{o.anomalies} scostamenti</Badge></>}</td>{ops && <td>{o.struttura_name}<div className="small muted">{KIND[o.kind]}</div></td>}<td><StatusBadge status={o.status} /></td><td className="num">{o.packs_total}</td><td className="small muted">{itDateTime(o.updated_at)}</td>{ops && <td className="num">{o.status === 'ANNULLATO' && <button className="iconbtn" disabled={busy} title="Elimina l'ordine annullato" aria-label={`Elimina l'ordine annullato ${o.number}`} onClick={(e) => elimina(e, [o])}><Icon name="trash" size={16} /></button>}</td>}</tr>)}</tbody>
            </table></div>
            {!d.recent.length && <div className="empty">Nessun ordine ancora</div>}
          </Card>
          {ops && d.pendingCounts?.length > 0 && (
            <Card title={`Giacenze di ${monthLabel(d.month)} non confermate`} className="mt">
              <div className="row">{d.pendingCounts.map((p) => <span key={p.id} className="chip" title={`entro il ${p.stock_deadline_day}`}>{p.name}{day > p.stock_deadline_day ? ' · in ritardo' : ''}{p.count_status === 'BOZZA' ? ' · bozza' : ''}</span>)}</div>
            </Card>
          )}
          {ops && d.lowStock?.length > 0 && (
            <Card title="Scorte sotto soglia nella rete" className="mt" flush>
              <div className="table-wrap"><table className="t"><thead><tr><th>Struttura</th><th>Articolo</th><th className="num">In giacenza</th><th className="num">Soglia</th></tr></thead>
                <tbody>{d.lowStock.map((x, i) => <tr key={i} className="click" onClick={() => nav(`${BASE}/giacenza?struttura_id=${x.struttura_id}`)}><td>{x.struttura_name}</td><td>{x.article_name}</td><td className="num red strong">{x.packs}</td><td className="num muted">{x.min_stock_packs}</td></tr>)}</tbody></table></div>
            </Card>
          )}
        </div>
        <div>
          <Card title="Ordini per stato">
            <div className="row" style={{ gap: 8 }}>{Object.entries(STATUS).filter(([k]) => !['CHIUSO', 'ANNULLATO'].includes(k)).map(([k, v]) => <div key={k} className="statbox"><div className="small muted">{v.label}</div><div className="strong" style={{ fontSize: 20 }}>{n(k)}</div></div>)}</div>
          </Card>
          <Card title="Confezioni ordinate per mese" className="mt">
            {d.monthly.length ? (
              <div style={{ height: 200 }}>
                <ResponsiveContainer><BarChart data={d.monthly.map((m) => ({ ...m, label: m.m.slice(5) + '/' + m.m.slice(2, 4) }))}>
                  <CartesianGrid vertical={false} stroke="#e3ebec" /><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={34} />
                  <Tooltip contentStyle={{ fontSize: 12 }} formatter={(v, k) => [v, k === 'packs' ? 'Confezioni' : 'Ordini']} /><Bar dataKey="packs" fill="#1C505E" radius={[4, 4, 0, 0]} />
                </BarChart></ResponsiveContainer>
              </div>
            ) : <div className="empty">Nessun dato</div>}
          </Card>
          {ops && d.topArticles?.length > 0 && (
            <Card title="Articoli più ordinati (3 mesi)" className="mt" flush>
              <table className="t"><tbody>{d.topArticles.map((a) => <tr key={a.code}><td>{a.name}</td><td className="num strong">{a.packs}</td></tr>)}</tbody></table>
            </Card>
          )}
          {ops && d.supplier && <Card title="Integrazioni" className="mt"><div className="small">Feed Magazzino Esterno (Silva): <b>{d.supplier.last_feed_at ? itDateTime(d.supplier.last_feed_at) : 'mai ricevuto'}</b></div><div className="small">Lettura ordini da Silva: <b>{d.supplier.last_poll_at ? itDateTime(d.supplier.last_poll_at) : 'mai'}</b></div><div className="small">Ultimo messaggio HL7 StudioLab: <b>{d.supplier.last_hl7_at ? itDateTime(d.supplier.last_hl7_at) : 'mai'}</b></div></Card>}
          {ops && d.strutture && <Card title="Rete" className="mt"><div className="row"><div className="statbox"><div className="small muted">Legal entity</div><div className="strong" style={{ fontSize: 20 }}>{d.strutture.legal_entity}</div></div><div className="statbox"><div className="small muted">Clienti Service</div><div className="strong" style={{ fontSize: 20 }}>{d.strutture.clienti}</div></div><div className="statbox"><div className="small muted">Sedi</div><div className="strong" style={{ fontSize: 20 }}>{d.strutture.sedi}</div></div><div className="statbox"><div className="small muted">Laboratorio</div><div className="strong" style={{ fontSize: 20 }}>{d.strutture.lab}</div></div></div></Card>}
        </div>
      </div>
    </div>
  );
}

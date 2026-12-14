import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, isOps } from '../auth.jsx';
import { useApi, Field, Loading, Empty, StatusBadge, Badge, Icon, ErrorBox, useToast, StrutturaOptions } from '../components/ui.jsx';
import { api, qs, BASE, API_BASE } from '../api.js';
import { itDateTime, KIND, ORIGIN, STATUS, FASI, statiDellaFase } from '../format.js';
import { PhaseBanner } from '../components/phase.jsx';
import { SilvaBadge } from '../components/silva.jsx';

export default function Orders({ verify = false }) {
  const { user } = useAuth();
  const ops = isOps(user);
  const nav = useNavigate();
  const [f, setF] = useState({ status: verify ? 'INVIATO' : '', kind: '', struttura_id: '', delivery_site_id: '', channel: '', articolo: '' });
  // v0.99.75 · ricerca del singolo articolo negli ordini: si scrive nome o codice, la ricerca parte dopo una breve pausa
  const [cerca, setCerca] = useState('');
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.articolo === cerca.trim() ? x : { ...x, articolo: cerca.trim() })), 350); return () => clearTimeout(t); }, [cerca]);
  const strutture = useApi(ops ? '/strutture' : null);
  // filtro per punto di consegna (v0.68.3): i punti service delle Legal entity (Ops: di tutte o di quella scelta; cliente: i suoi)
  const mieiPunti = useApi(!ops && !verify ? '/orders/punti-consegna' : null);
  const gruppiPunti = ops
    ? (strutture.data || []).filter((s) => s.origin === 'ORG' && (s.points || []).some((p) => p.active) && (!f.struttura_id || String(s.id) === String(f.struttura_id))).map((s) => ({ le: s.name, punti: s.points.filter((p) => p.active) }))
    : (mieiPunti.data?.punti?.length ? [{ le: user.struttura_name, punti: mieiPunti.data.punti }] : []);
  const toast = useToast();
  const [err, setErr] = useState(null);
  const { data, reload } = useApi(`/orders${qs(verify ? { status: 'INVIATO,BOZZA' } : f)}`, [verify]);
  const remove = async (e, o) => {
    e.stopPropagation(); setErr(null);
    if (!window.confirm(`Eliminare definitivamente l'ordine ${o.number} (${o.struttura_name})? L'operazione non si annulla e sparisce dall'archivio e dalle statistiche. Se ha confezioni già caricate o in uso verrà rifiutata: in quel caso annullalo.`)) return;
    try { await api.del(`/orders/${o.id}`); toast(`Ordine ${o.number} eliminato`); reload(); } catch (x) { setErr(x); }
  };
  const rows = (data || []).filter((o) => !verify || o.status === 'INVIATO' || (o.status === 'BOZZA' && o.origin === 'OPERATIONS'));
  return (
    <div className="page">
      {verify && <PhaseBanner n="2" title="Verifica delle richieste" desc="Toscana Diagnostica riceve la richiesta e la lavora: le quantità sono confrontate con la produzione StudioLab della struttura (esami accettati, correlati ai materiali). L'Area Operations corregge ciò che è difforme e approva." next="Fase 3: trasmissione al magazzino" />}
      <div className="page-head">
        <div><h1>{verify ? 'Richieste da verificare' : ops ? 'Archivio ordini' : 'I miei ordini'}</h1><div className="sub">{verify ? 'Richieste inviate dalle strutture, ordini generati dalle giacenze e bozze del laboratorio da compilare' : 'Tutti gli ordini con stato e fase'}</div></div>
        <div className="row">
          <a className="btn ghost" href={`${API_BASE}/stats/export/orders.xlsx`}><Icon name="download" size={16} />Excel</a>
          {(ops || user.struttura_kind === 'CLIENTE') && <button className="btn" onClick={() => nav(`${BASE}/catalogo`)}><Icon name="cart" size={16} />Nuovo ordine</button>}
        </div>
      </div>
      {!verify && (
        <div className="filters">
          <Field label="Cerca un articolo" style={{ minWidth: 260 }}><input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Nome, codice, codice Silva, ASIN" aria-label="Cerca un articolo negli ordini" /></Field>
          <Field label="Fase"><select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Tutte</option><optgroup label="Fase">{FASI.map(([k, l]) => <option key={k} value={statiDellaFase(k)}>{l}</option>)}</optgroup><optgroup label="Stato preciso">{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</optgroup></select></Field>
          {ops && <Field label="Tipo"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="">Tutti</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
          {ops && <Field label="Canale"><select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}><option value="">Tutti</option><option value="SILVA">Magazzino Esterno (Silva)</option><option value="TD">Magazzino TD</option><option value="AMAZON">Amazon Business</option></select></Field>}
          {ops && <Field label="Struttura"><select value={f.struttura_id} onChange={(e) => setF({ ...f, struttura_id: e.target.value, delivery_site_id: '' })}><option value="">Tutte</option><StrutturaOptions strutture={strutture.data} /></select></Field>}
          {gruppiPunti.length > 0 && <Field label="Punto di consegna"><select value={f.delivery_site_id} onChange={(e) => setF({ ...f, delivery_site_id: e.target.value })}><option value="">Tutti</option><option value="nessuno">Senza punto indicato</option>{gruppiPunti.map((g) => <optgroup key={g.le} label={g.le}>{g.punti.map((p) => <option key={p.id} value={p.id}>{p.name}{p.city ? ` (${p.city})` : ''}</option>)}</optgroup>)}</select></Field>}
        </div>
      )}
      <ErrorBox error={err} />
      <div className="card">
        {!verify && f.articolo && data && rows.length > 0 && <div className="small muted" style={{ padding: '10px 14px 0' }}>{rows.length === 500 ? 'Oltre 500 ordini' : `${rows.length} ${rows.length === 1 ? 'ordine contiene' : 'ordini contengono'}`} "{f.articolo}": {rows.reduce((n, o) => n + (o.articoli_trovati || []).reduce((m, a) => m + (a.approvate ?? a.richieste ?? 0), 0), 0)} confezioni in tutto.</div>}
        {!data ? <Loading /> : !rows.length ? <Empty>{verify ? 'Nessun ordine in attesa di verifica' : f.articolo ? `Nessun ordine contiene "${f.articolo}"` : 'Nessun ordine'}</Empty> : (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Ordine</th>{ops && <th>Struttura</th>}<th>Origine</th><th>Stato</th><th className="num">Articoli</th><th className="num">Confezioni</th><th className="num">Consegnate</th>{ops && !verify && <th>Fornitore</th>}<th>Segnali</th><th>Aggiornato</th>{ops && !verify && <th />}</tr></thead>
            <tbody>{rows.map((o) => (
              <tr key={o.id} className="click" onClick={() => nav(`${BASE}/ordini/${o.id}`)}>
                <td><span className="mono strong">{o.number}</span>{o.urgent && <> <Badge tone="red">Urgente</Badge></>}{!ops && o.delivery_site_name && <div className="small muted">consegna a {o.delivery_site_name}</div>}
                  {(o.articoli_trovati || []).map((a) => <div key={a.article_id} className="small" style={{ marginTop: 2 }}><Icon name="box" size={12} /> {a.name} <span className="muted mono">{a.code}</span> · {a.approvate ?? a.richieste ?? 0} conf.{a.ricevute ? `, ${a.ricevute} ricevute` : ''}</div>)}</td>
                {ops && <td>{o.struttura_label || o.struttura_name}<div className="small muted">{KIND[o.kind]}{o.delivery_site_city ? ` · ${o.delivery_site_city}` : ''}</div></td>}
                <td className="small">{ORIGIN[o.origin]}</td>
                <td><StatusBadge status={o.status} /></td>
                <td className="num">{o.lines_count}</td><td className="num">{o.packs_total}</td>
                <td className="num">{['CONSEGNATO', 'IMMAGAZZINATO', 'CHIUSO'].includes(o.status) ? `${o.packs_delivered}` : '–'}</td>
                {ops && !verify && <td className="small">{o.channel === 'AMAZON' ? <Badge tone={o.amazon_status === 'ERRORE' || o.amazon_status === 'RIFIUTATO' ? 'red' : o.amazon_sent_at ? 'green' : 'amber'}>Amazon{o.amazon_sent_at ? '' : o.amazon_status === 'PROVA' ? ' · provato' : ' · da inviare'}</Badge> : <SilvaBadge o={o} />}</td>}
                <td className="small">{o.anomalies > 0 && <Badge tone="mauve">{o.anomalies} scostamenti &gt;50%</Badge>} {o.open_issues > 0 && <Badge tone="red">{o.open_issues} difformità</Badge>}</td>
                <td className="small muted">{itDateTime(o.updated_at)}</td>
                {ops && !verify && <td className="num"><button className="iconbtn" title="Elimina ordine" aria-label="Elimina" onClick={(e) => remove(e, o)}><Icon name="trash" size={16} /></button></td>}
              </tr>))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}

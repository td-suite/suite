import React, { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth, isOps } from '../auth.jsx';
import { useApi, Loading, Empty, Card, Badge, Field, Kpi } from '../components/ui.jsx';
import { itDate, itDateTime } from '../format.js';
import { euro } from '../components/amazon.jsx';

// v0.99.76 · Tutte le giacenze (CEO, 14/12/2026): Magazzino Esterno, Magazzino TD, Cold Room, Warm Room e sedi in un solo quadro.
// Due viste: per articolo (una riga per articolo con le ubicazioni dove si trova) e per ubicazione.
const SOLO = [['', 'Tutte'], ['sotto_scorta', 'Sotto scorta'], ['in_scadenza', 'In scadenza entro 60 giorni']];
const num = (n) => Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 });

export default function GiacenzeUniche() {
  const { user } = useAuth();
  const ops = isOps(user);
  const [sp, setSp] = useSearchParams();
  const solo = SOLO.some(([k]) => k === sp.get('solo')) ? sp.get('solo') : '';
  const [f, setF] = useState({ ubicazione: '', q: '', vista: 'articolo' });
  const { data } = useApi('/unico/giacenze');
  const righe = useMemo(() => {
    if (!data) return [];
    const parole = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    return data.righe.filter((r) => (!f.ubicazione || r.ubicazione === f.ubicazione || (f.ubicazione === 'SEDE' && r.kind === 'SEDE') || (f.ubicazione === 'LAB' && r.kind === 'LAB'))
      && (!solo || r[solo]) && parole.every((w) => `${r.name} ${r.code} ${r.codice} ${r.fornitore || ''}`.toLowerCase().includes(w)));
  }, [data, f, solo]);
  const perArticolo = useMemo(() => {
    const m = new Map();
    for (const r of righe) { const a = m.get(r.article_id) || { article_id: r.article_id, name: r.name, codice: r.codice, categoria: r.categoria, fornitore: r.fornitore, dove: [], valore: 0, haValore: false, sotto: false, scad: null }; a.dove.push(r); if (r.valore != null) { a.valore += r.valore; a.haValore = true; } a.sotto = a.sotto || r.sotto_scorta; if (r.next_expiry && (!a.scad || r.next_expiry < a.scad)) a.scad = r.next_expiry; m.set(r.article_id, a); }
    return [...m.values()];
  }, [righe]);
  if (!data) return <div className="page"><Loading /></div>;
  const tot = righe.reduce((s, r) => s + (r.valore || 0), 0); const ivaTot = righe.reduce((s, r) => s + (r.iva || 0), 0); const senza = righe.filter((r) => r.valore == null).length;
  const lista = f.vista === 'articolo' ? perArticolo : righe;
  return (
    <div className="page">
      <div className="page-head"><div><h1>Tutte le giacenze</h1><div className="sub">{ops ? 'Magazzino Esterno, Magazzino TD, Magazzino Laboratorio e sedi in un solo quadro' : `Giacenza di ${user.struttura_name}`}</div></div></div>
      {ops && <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Ubicazioni con giacenza" value={data.ubicazioni.length} foot={`${data.ubicazioni.filter((u) => u.kind === 'SEDE').length} sedi`} />
        <Kpi label="Articoli in giacenza" value={new Set(righe.map((r) => r.article_id)).size} foot={`${righe.length} righe ubicazione e articolo`} />
        <Kpi label="Costo delle righe mostrate" value={euro(tot + ivaTot)} foot={`imponibile ${euro(tot)} più IVA indetraibile ${euro(ivaTot)}${senza ? ` · ${senza} righe senza prezzo` : ''}`} />
        <Kpi label="Magazzino Esterno" value={data.lettura_esterno ? itDateTime(data.lettura_esterno) : 'mai letto'} foot="ultima lettura da Silva" />
      </div>}
      <div className="filters">
        {ops && <Field label="Ubicazione"><select value={f.ubicazione} onChange={(e) => setF({ ...f, ubicazione: e.target.value })}><option value="">Tutte</option><option value="SEDE">Tutte le sedi</option><option value="LAB">Magazzino Laboratorio</option>{data.ubicazioni.map((u) => <option key={u.key} value={u.key}>{u.nome}</option>)}</select></Field>}
        <Field label="Mostra"><select value={solo} onChange={(e) => setSp(e.target.value ? { solo: e.target.value } : {})}>{SOLO.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {ops && <Field label="Vista"><select value={f.vista} onChange={(e) => setF({ ...f, vista: e.target.value })}><option value="articolo">Per articolo</option><option value="ubicazione">Per ubicazione</option></select></Field>}
        <Field label="Cerca un articolo" style={{ minWidth: 260 }}><input type="search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Nome, codice, fornitore" /></Field>
      </div>
      <Card flush>{!lista.length ? <Empty>Nessuna giacenza con questi filtri</Empty> : f.vista === 'articolo' ? (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Articolo</th><th>Categoria</th><th>Dove si trova</th><th>Prossima scadenza</th><th className="num">Valore</th></tr></thead>
          <tbody>{lista.slice(0, 400).map((a) => (
            <tr key={a.article_id}><td><span className="strong">{a.name}</span><div className="small muted mono">{a.codice}{a.fornitore ? ` · ${a.fornitore}` : ''}</div></td><td className="small">{a.categoria}</td>
              <td className="small">{a.dove.map((r) => <div key={r.ubicazione}>{r.ubicazione_nome}: <span className="strong">{num(r.qty)}</span> {r.unit}{r.in_arrivo > 0 ? `, ${r.in_arrivo} in arrivo` : ''}{r.sotto_scorta && <> <Badge tone={r.qty === 0 ? 'red' : 'amber'}>sotto scorta ({r.minimo})</Badge></>}</div>)}</td>
              <td className="small">{a.scad ? <Badge tone={a.dove.some((r) => r.scaduto) ? 'red' : a.dove.some((r) => r.in_scadenza) ? 'amber' : 'grey'}>{itDate(a.scad)}</Badge> : '–'}</td><td className="num">{a.haValore ? euro(a.valore) : '–'}</td></tr>))}</tbody>
        </table></div>
      ) : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Ubicazione</th><th>Articolo</th><th className="num">Giacenza</th><th>Unità</th><th className="num">In arrivo</th><th className="num">Scorta minima</th><th>Prossima scadenza</th><th className="num">Valore</th></tr></thead>
          <tbody>{lista.slice(0, 400).map((r) => (
            <tr key={`${r.ubicazione}:${r.article_id}`}><td className="small">{r.ubicazione_nome}</td><td><span className="strong">{r.name}</span><div className="small muted mono">{r.codice}</div></td>
              <td className="num strong">{num(r.qty)}{r.sotto_scorta && <> <Badge tone="amber">sotto scorta</Badge></>}</td><td className="small">{r.unit}</td><td className="num">{r.in_arrivo || '–'}</td><td className="num">{r.minimo || '–'}</td>
              <td className="small">{r.next_expiry ? <Badge tone={r.scaduto ? 'red' : r.in_scadenza ? 'amber' : 'grey'}>{itDate(r.next_expiry)}</Badge> : '–'}</td><td className="num">{r.valore != null ? euro(r.valore) : '–'}</td></tr>))}</tbody>
        </table></div>
      )}
      {lista.length > 400 && <div className="small muted" style={{ padding: 12 }}>Mostrate le prime 400 righe di {lista.length}: restringi con i filtri.</div>}
      </Card>
      <p className="small muted" style={{ marginTop: 12 }}>Il Magazzino Esterno è la lettura delle giacenze di Silva, nell'unità di Silva. Magazzino TD, Magazzino Laboratorio e sedi sono in confezioni. Il valore in tabella è l'imponibile al prezzo dell'articolo; il costo in alto aggiunge l'IVA, che per Toscana Diagnostica è indetraibile (prestazioni esenti). Nelle sedi è calcolato solo per gli articoli con prezzo a confezione. Il valore che va a bilancio resta quello delle chiusure in Inventari › Valore e chiusure.</p>
    </div>
  );
}

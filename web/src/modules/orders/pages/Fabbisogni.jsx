import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Field, Kpi, useToast, ErrorBox } from '../components/ui.jsx';
import { euro } from '../components/amazon.jsx';

// v0.99.77 · Proposte di riordino (CEO, 14/12/2026): la Suite propone cosa riordinare dove la giacenza, contando ciò che è già in
// arrivo, è sotto la scorta minima; la quantità riporta alla scorta massima. Dalle righe scelte nascono i documenti: per una sede un
// ordine della struttura (da approvare come sempre), per Magazzino TD e Magazzino Laboratorio un ordine d'acquisto per fornitore.
const SCHEDE = [['proposte', 'Proposte di riordino'], ['livelli', 'Scorte minime e massime'], ['consumi', 'Livelli proposti dai consumi']];

export default function Fabbisogni() {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const scheda = SCHEDE.some(([k]) => k === sp.get('scheda')) ? sp.get('scheda') : 'proposte';
  const fab = useApi('/ciclo/fabbisogni');
  const liv = useApi(scheda === 'livelli' ? '/ciclo/livelli' : null, [scheda]);
  const [mesi, setMesi] = useState(3);
  const prop = useApi(scheda === 'consumi' ? `/ciclo/livelli/proposta?mesi=${mesi}` : null, [scheda, mesi]);
  const [scelte, setScelte] = useState({});
  const [qta, setQta] = useState({});
  const [mod, setMod] = useState({});
  const [err, setErr] = useState(null);
  const [esito, setEsito] = useState(null);
  const [busy, setBusy] = useState(false);
  const k = (x) => `${x.ubicazione}:${x.article_id}`;
  const fai = async (fn) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  const righe = fab.data?.righe || [];
  const selezionate = righe.filter((x) => scelte[k(x)] && x.generabile);
  const genera = () => fai(async () => {
    const out = await api.post('/ciclo/fabbisogni/genera', { righe: selezionate.map((x) => ({ ubicazione: x.ubicazione, article_id: x.article_id, qty: Number(qta[k(x)] ?? x.da_ordinare) || x.da_ordinare })) });
    setEsito(out); setScelte({}); toast(`${out.ordini.length + out.acquisti.length} documenti creati`); fab.reload(); window.dispatchEvent(new Event('suite:badges'));
  });
  const salvaLivelli = (lista) => fai(async () => { const out = await api.put('/ciclo/livelli', { righe: lista }); toast(`${out.aggiornate} livelli salvati`); setMod({}); liv.reload?.(); prop.reload?.(); fab.reload(); });
  return (
    <div className="page">
      <div className="page-head"><div><h1>Proposte di riordino</h1><div className="sub">Sotto la scorta minima la Suite propone di tornare alla massima, contando ciò che è già richiesto o in arrivo</div></div></div>
      {fab.data && <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Righe da riordinare" value={fab.data.totali.righe} foot="ubicazione e articolo" accent={fab.data.totali.righe > 0} />
        <Kpi label="Confezioni proposte" value={fab.data.totali.confezioni} foot="per tornare alla scorta massima" />
        <Kpi label="Valore stimato" value={euro(fab.data.totali.valore)} foot="dove c'è un prezzo di listino" />
        <Kpi label="Senza fornitore" value={fab.data.totali.non_generabili} foot="da completare in Fornitori" />
      </div>}
      <div className="tabs" role="tablist">{SCHEDE.map(([key, l]) => <button key={key} role="tab" aria-selected={scheda === key} className={scheda === key ? 'on' : ''} onClick={() => setSp({ scheda: key })}>{l}</button>)}</div>
      <ErrorBox error={err} />
      {esito && <div className="alert info" style={{ marginBottom: 12 }}><div>
        {esito.ordini.map((o) => <div key={o.id}>Ordine <a href="#" onClick={(e) => { e.preventDefault(); nav(`${BASE}/ordini/${o.id}`); }}>{o.number}</a> per {o.struttura}: in bozza, da approvare.</div>)}
        {esito.acquisti.map((o) => <div key={o.id}>Ordine d'acquisto <a href="#" onClick={(e) => { e.preventDefault(); nav(`${BASE}/acquisti?ordine=${o.id}`); }}>{o.number}</a> a {o.fornitore}: in bozza, da inviare.</div>)}
        {esito.saltate.map((t, i) => <div key={i}>Non generata: {t}</div>)}
      </div></div>}
      {scheda === 'proposte' && (
        <Card flush actions={selezionate.length > 0 && <button className="btn sm" disabled={busy} onClick={genera}>Genera i documenti ({selezionate.length})</button>}>
          {!fab.data ? <Loading /> : !righe.length ? <Empty>Nessuna giacenza sotto la scorta minima. Le scorte si impostano nella scheda "Scorte minime e massime".</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th><input type="checkbox" aria-label="Seleziona tutte" checked={righe.filter((x) => x.generabile).length > 0 && righe.filter((x) => x.generabile).every((x) => scelte[k(x)])} onChange={(e) => setScelte(e.target.checked ? Object.fromEntries(righe.filter((x) => x.generabile).map((x) => [k(x), true])) : {})} /></th>
                <th>Ubicazione</th><th>Articolo</th><th className="num">Giacenza</th><th className="num">In arrivo</th><th className="num">Minima</th><th className="num">Massima</th><th className="num">Da ordinare</th><th>Come</th><th className="num">Valore</th></tr></thead>
              <tbody>{righe.map((x) => (
                <tr key={k(x)}>
                  <td>{x.generabile ? <input type="checkbox" aria-label={`Seleziona ${x.name}`} checked={Boolean(scelte[k(x)])} onChange={(e) => setScelte({ ...scelte, [k(x)]: e.target.checked })} /> : null}</td>
                  <td className="small">{x.ubicazione_nome}</td><td><span className="strong">{x.name}</span><div className="small muted mono">{x.code} · {x.pack_label}</div></td>
                  <td className="num"><Badge tone={x.giacenza === 0 ? 'red' : 'amber'}>{x.giacenza}</Badge></td><td className="num">{x.in_arrivo || '–'}</td><td className="num">{x.min}</td><td className="num">{x.max}</td>
                  <td className="num"><input type="number" min="1" style={{ width: 76, textAlign: 'right' }} aria-label={`Confezioni da ordinare di ${x.name}`} value={qta[k(x)] ?? x.da_ordinare} onChange={(e) => setQta({ ...qta, [k(x)]: e.target.value })} /></td>
                  <td className="small">{x.fonte}{!x.generabile && <div><Badge tone="amber">{x.canale && x.canale !== 'EMAIL' ? 'via API' : 'fornitore mancante'}</Badge></div>}</td><td className="num">{x.valore != null ? euro(x.valore) : '–'}</td>
                </tr>))}</tbody>
            </table></div>)}
        </Card>
      )}
      {scheda === 'livelli' && (
        <Card flush actions={Object.keys(mod).length > 0 && <button className="btn sm" disabled={busy} onClick={() => salvaLivelli(Object.values(mod))}>Salva ({Object.keys(mod).length})</button>}>
          {!liv.data ? <Loading /> : !liv.data.length ? <Empty>Nessun livello impostato. Parti dalla scheda "Livelli proposti dai consumi": la Suite li calcola dal registro dei movimenti.</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Ubicazione</th><th>Articolo</th><th className="num">Giacenza</th><th className="num">Scorta minima</th><th className="num">Scorta massima</th></tr></thead>
              <tbody>{liv.data.map((x) => { const m = mod[k(x)] || x; const cambia = (campo, v) => setMod({ ...mod, [k(x)]: { ubicazione: x.ubicazione, article_id: x.article_id, min_qty: m.min_qty, max_qty: m.max_qty, [campo]: v } }); return (
                <tr key={k(x)}><td className="small">{x.ubicazione_nome}</td><td><span className="strong">{x.name}</span><div className="small muted mono">{x.code}</div></td><td className="num">{x.giacenza}</td>
                  <td className="num"><input type="number" min="0" style={{ width: 80, textAlign: 'right' }} aria-label={`Scorta minima di ${x.name}`} value={m.min_qty ?? ''} onChange={(e) => cambia('min_qty', e.target.value)} /></td>
                  <td className="num"><input type="number" min="0" style={{ width: 80, textAlign: 'right' }} aria-label={`Scorta massima di ${x.name}`} value={m.max_qty ?? ''} onChange={(e) => cambia('max_qty', e.target.value)} /></td></tr>); })}</tbody>
            </table></div>)}
          <div className="small muted" style={{ padding: 12 }}>Minima vuota = livello tolto. Dove non c'è un livello proprio, per Magazzino TD e sedi vale la scorta minima dell'articolo.</div>
        </Card>
      )}
      {scheda === 'consumi' && (
        <Card flush actions={<div className="row tight"><Field label=""><select value={mesi} aria-label="Mesi di consumo" onChange={(e) => setMesi(Number(e.target.value))}>{[1, 3, 6, 12].map((n) => <option key={n} value={n}>Consumi di {n} {n === 1 ? 'mese' : 'mesi'}</option>)}</select></Field>
          {prop.data?.some((x) => x.diverso) && <button className="btn sm" disabled={busy} onClick={() => salvaLivelli(prop.data.filter((x) => x.diverso && x.min_proposta != null).map((x) => ({ ubicazione: x.ubicazione, article_id: x.article_id, min_qty: x.min_proposta, max_qty: x.max_proposta })))}>Applica tutte le proposte ({prop.data.filter((x) => x.diverso).length})</button>}</div>}>
          {!prop.data ? <Loading /> : !prop.data.length ? <Empty>Nessun consumo registrato nei mesi conclusi scelti</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Ubicazione</th><th>Articolo</th><th className="num">Consumo nel periodo</th><th className="num">Media mensile</th><th className="num">Oggi (min · max)</th><th className="num">Proposta (min · max)</th></tr></thead>
              <tbody>{prop.data.map((x) => (
                <tr key={k(x)}><td className="small">{x.ubicazione_nome}</td><td><span className="strong">{x.name}</span><div className="small muted mono">{x.code}</div></td><td className="num">{x.consumo}</td><td className="num">{x.media.toLocaleString('it-IT')}</td>
                  <td className="num">{x.min_qty != null ? `${x.min_qty} · ${x.max_qty}` : '–'}</td><td className="num">{x.min_proposta != null ? <Badge tone={x.diverso ? 'amber' : 'green'}>{x.min_proposta} · {x.max_proposta}</Badge> : '–'}</td></tr>))}</tbody>
            </table></div>)}
          <div className="small muted" style={{ padding: 12 }}>Minima = consumo medio di un mese. Massima = consumo × 1,5, la stessa regola dell'ordine mensile del laboratorio. Contano scarichi, uscite del Magazzino TD e confezioni trovate in meno agli inventari.</div>
        </Card>
      )}
    </div>
  );
}

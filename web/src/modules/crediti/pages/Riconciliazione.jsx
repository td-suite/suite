// Incassi da abbinare: bonifici in entrata letti dalla banca. La Suite conferma da sola solo il caso certo (numero di fattura in causale e
// importo uguale al residuo); qui si confermano o si correggono le proposte e si abbinano a mano gli altri.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loading, Empty, PageHead, Badge, Tabs, Seg, Modal, ErrorBox, SearchInput } from '../../../components/ui.jsx';
import { useApi, base } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Modalita, LinkCliente, useAzione, api, Modulo } from '../components.jsx';
import { eur, itData, itDataOra } from '../format.js';

function Abbina({ mov, onClose, onFatto }) {
  const [q, setQ] = useState(mov.cliente || ''); const f = useApi(`/riconciliazione/fatture?cerca=${encodeURIComponent(q)}`, [q]);
  const [righe, setRighe] = useState(mov.righe.map((r) => ({ fattura_id: r.fattura_id, numero: r.numero, importo: r.importo, residuo: r.residuo_fattura })));
  const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  // v0.99.69: un bonifico può pagare fatture di Legal entity diverse (stesso gruppo), ma solo con una conferma esplicita
  const [piu, setPiu] = useState(false); const [chiesto, setChiesto] = useState(false);
  const clienti = [...new Map(righe.filter((r) => r.organization_id).map((r) => [r.organization_id, r.cliente])).values()]; const diversi = clienti.length > 1 || chiesto;
  const somma = righe.reduce((s, r) => s + Number(r.importo || 0), 0); const resto = Math.round((mov.importo - somma) * 100) / 100;
  const aggiungi = (x) => { if (righe.some((r) => r.fattura_id === x.id)) return; setRighe([...righe, { fattura_id: x.id, numero: x.numero, residuo: x.residuo, organization_id: x.organization_id, cliente: x.cliente, importo: Math.max(0, Math.min(x.residuo, resto)) }]); };
  const go = async () => { setBusy(true); setErr(null); try { await api.post(`/movimenti/${mov.id}/conferma`, { righe: righe.map((r) => ({ fattura_id: r.fattura_id, importo: Number(r.importo) })), piu_clienti: diversi && piu }); window.dispatchEvent(new Event('suite:badges')); await onFatto(); onClose(); } catch (e) { if (/clienti diversi/.test(e?.message || '')) setChiesto(true); setErr(e); } finally { setBusy(false); } };
  return (
    <Modal wide title={`Abbina il bonifico di ${eur(mov.importo)} del ${itData(mov.data)}`} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" disabled={busy || !righe.length || resto < -0.005 || (diversi && !piu)} onClick={go}>Conferma l'abbinamento</button></>}>
      <ErrorBox error={err} />
      <p className="small"><strong>{mov.controparte || 'Ordinante non indicato'}</strong> · {mov.causale || 'senza causale'}</p>
      {righe.map((r, i) => <div key={r.fattura_id} className="cr-riga-f"><span className="strong">n. {r.numero}</span><span className="muted small">{r.cliente ? `${r.cliente} · ` : ''}residuo {eur(r.residuo)}</span><input type="number" step="0.01" value={r.importo} onChange={(e) => setRighe(righe.map((y, j) => (j === i ? { ...y, importo: e.target.value } : y)))} aria-label="Importo attribuito" /><button className="btn sm ghost" onClick={() => setRighe(righe.filter((_, j) => j !== i))}>Togli</button></div>)}
      <p className={resto < -0.005 ? 'cr-rosso' : 'small muted'}>Attribuiti {eur(somma)} su {eur(mov.importo)}{resto > 0.005 ? `: restano ${eur(resto)} non attribuiti (acconto o pagamento in eccesso)` : resto < -0.005 ? ': più del bonifico' : ''}</p>
      <SearchInput value={q} onChange={setQ} placeholder="Cerca per cliente o numero di fattura" />
      <div className="table-wrap" style={{ maxHeight: 240, overflow: 'auto', marginTop: 8 }}><table className="t"><tbody>{(f.data?.righe || []).map((x) => <tr key={x.id}><td>{x.cliente}</td><td className="strong">n. {x.numero}</td><td className="small">scad. {itData(x.scadenza)}</td><td className="num">{eur(x.residuo)}</td><td><button className="btn sm ghost" onClick={() => aggiungi(x)}>Aggiungi</button></td></tr>)}</tbody></table></div>
      {diversi && <label className="alert warn" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 8 }}><input type="checkbox" checked={piu} onChange={(e) => setPiu(e.target.checked)} style={{ marginTop: 3 }} /><span>Le fatture scelte sono intestate a clienti diversi{clienti.length > 1 ? ` (${clienti.join('; ')})` : ''}. Confermo che questo bonifico le paga tutte: l'incasso viene registrato sulla scheda di ciascun cliente.</span></label>}
      <p className="small muted">Di norma un bonifico paga le fatture di un solo cliente. Se paga fatture intestate a più società dello stesso gruppo, aggiungile e conferma.</p>
    </Modal>
  );
}

// Qualifica di uno o più movimenti che non sono fatture cliente (v0.99.22): scelte pronte e, se serve, un testo libero
const QUALIFICHE = ['Incasso POS', 'Giroconto', 'Versamento contanti', 'Rimborso', 'Accredito da ente o assicurazione', 'Interessi e competenze'];
function Qualifica({ movimenti, onClose, onFatto }) {
  // se i movimenti sono tutti della stessa tipologia la qualifica è già proposta
  const PER_TIPO = { POS: 'Incasso POS', GIROCONTO: 'Giroconto', CONTANTI: 'Versamento contanti' }; const t0 = movimenti[0]?.tipo;
  const [scelta, setScelta] = useState(movimenti.every((r) => r.tipo === t0) ? (PER_TIPO[t0] || '') : ''); const [altro, setAltro] = useState(''); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const nota = scelta === '__altro' ? altro.trim() : scelta; const uno = movimenti.length === 1; const totale = movimenti.reduce((t, r) => t + Number(r.importo || 0), 0);
  const go = async (e) => { e?.preventDefault(); if (!nota) return; setBusy(true); setErr(null);
    try { const r = uno ? await api.post(`/movimenti/${movimenti[0].id}/ignora`, { nota }).then(() => ({ qualificati: 1, saltati: [] })) : await api.post('/movimenti/ignora-massa', { ids: movimenti.map((x) => x.id), nota }); window.dispatchEvent(new Event('suite:badges')); await onFatto(r); onClose(); } catch (x) { setErr(x); } finally { setBusy(false); } };
  return (
    <Modal title={uno ? 'Che cos\'è questo movimento?' : `Che cosa sono questi ${movimenti.length} movimenti?`} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" disabled={busy || !nota} onClick={go}>{uno ? 'Conferma' : `Qualifica ${movimenti.length} movimenti`}</button></>}>
      <ErrorBox error={err} />
      <div className="cr-qual-riep"><span className="imp">{eur(totale)}</span><span>{uno ? `${itData(movimenti[0].data)} · ${movimenti[0].controparte || 'ordinante non indicato'}` : `${movimenti.length} movimenti selezionati`}</span></div>
      {uno && <div className="small muted cr-qual-caus">{movimenti[0].causale || 'Senza causale'}</div>}
      <p className="small muted" style={{ margin: '12px 0 8px' }}>{uno ? 'Non riguarda una fattura cliente: esce dall\'elenco e resta' : 'Non riguardano fatture cliente: escono dall\'elenco e restano'} in "Non sono fatture", da dove si può annullare.</p>
      <form onSubmit={go}>
        <div className="cr-qual-scelte" role="radiogroup" aria-label="Qualifica del movimento">
          {QUALIFICHE.map((x) => <button type="button" key={x} role="radio" aria-checked={scelta === x} className={`cr-chip ${scelta === x ? 'on' : ''}`} onClick={() => setScelta(x)}>{x}</button>)}
          <button type="button" role="radio" aria-checked={scelta === '__altro'} className={`cr-chip ${scelta === '__altro' ? 'on' : ''}`} onClick={() => setScelta('__altro')}>Altro</button>
        </div>
        {scelta === '__altro' && <input autoFocus className="cr-qual-altro" value={altro} maxLength={200} placeholder="Scrivi che cos'è" aria-label="Qualifica scritta a mano" onChange={(e) => setAltro(e.target.value)} />}
      </form>
    </Modal>
  );
}

export default function Riconciliazione() {
  const [stato, setStato] = useState('PROPOSTO'); const [tipo, setTipo] = useState('');   // v0.99.7: filtro per tipologia del movimento
  const d = useApi(`/riconciliazione?stato=${stato}${tipo ? `&tipo=${tipo}` : ''}`, [stato, tipo]); const { user } = useAuth(); const az = useAzione(d.reload); const [m, setM] = useState(null);
  // v0.99.22: selezione dei movimenti senza abbinamento per qualificarli in blocco
  const [sel, setSel] = useState([]); const [avviso, setAvviso] = useState(null); React.useEffect(() => { setSel([]); setAvviso(null); }, [stato, tipo]);
  const x = d.data; const b = x?.banca;
  const selezionabile = stato === 'DA_ABBINARE' && user.opera; const visibili = (x?.righe || []).map((r) => r.id); const scelti = sel.filter((i) => visibili.includes(i));
  const tutti = visibili.length > 0 && scelti.length === visibili.length; const sommaSel = (x?.righe || []).filter((r) => scelti.includes(r.id)).reduce((t, r) => t + Number(r.importo || 0), 0);
  return (
    <div className="page">
      <PageHead title="Incassi da abbinare" icon="check" sub="Bonifici in entrata letti dal conto collegato con Enable Banking, in sola lettura. Un bonifico riconosciuto e non ancora confermato ferma i solleciti automatici a quel cliente."
        actions={user.opera && <button className="btn ghost" disabled={az.busy} onClick={() => az.fai(() => api.post('/riconciliazione/esegui', {}), (r) => `${r.esaminati} movimenti esaminati: ${r.automatici} confermati da soli, ${r.proposti} proposte`)}>Riesamina i movimenti</button>} />
      <Modalita />
      {b && !b.aggiornata.ok && <div className="alert warn cr-gap"><span>{b.configurata ? `Movimenti non aggiornati: ${b.aggiornata.motivo}.` : 'Collegamento bancario non configurato sul server.'} <Link to={`${base}/banca`}>Conti bancari</Link></span></div>}
      {b?.aggiornata.ok && <p className="small muted">Movimenti letti il {itDataOra(b.aggiornata.ultimo)}.</p>}
      <div className="small muted" style={{ margin: '0 0 10px' }} data-testid="ric-tesoreria">Gli stessi movimenti sono in <a href="/finance/tesoreria">Finance Management, Conti e tesoreria</a>: un bonifico abbinato qui risulta chiuso anche lì, e un'entrata classificata lì (POS, versamento, giroconto) esce da questo elenco con la nota "Tesoreria".</div>
      <Tabs value={stato} onChange={setStato} items={[{ value: 'PROPOSTO', label: 'Proposte', count: x?.conteggi.proposti }, { value: 'DA_ABBINARE', label: 'Senza abbinamento', count: x?.conteggi.da_abbinare }, { value: 'ABBINATO', label: 'Abbinati' }, { value: 'IGNORATO', label: 'Non sono fatture' }]} />
      {x && (x.tipi?.length > 1 || tipo) && <div className="cr-filtro-tipo"><span className="small muted">Tipologia</span><Seg label="Tipologia del movimento" value={tipo} onChange={setTipo} items={[{ value: '', label: `Tutti (${x.totale})` }, ...x.tipi.map((t) => ({ value: t.tipo, label: `${t.label} (${t.n})` })), ...(tipo && !x.tipi.some((t) => t.tipo === tipo) ? [{ value: tipo, label: 'Tipologia scelta (0)' }] : [])]} /></div>}
      {avviso && <div className="alert info cr-gap small" role="status">{avviso}</div>}
      {selezionabile && visibili.length > 0 && <div className="cr-sel-barra">
        <label className="cr-sel-tutti"><input type="checkbox" checked={tutti} ref={(el) => { if (el) el.indeterminate = scelti.length > 0 && !tutti; }} onChange={(e) => setSel(e.target.checked ? visibili : [])} />Seleziona tutti ({visibili.length})</label>
        {scelti.length > 0 ? <><span className="small"><strong>{scelti.length}</strong> selezionati · {eur(sommaSel)}</span><button className="btn sm" onClick={() => setM({ t: 'ignora', righe: x.righe.filter((r) => scelti.includes(r.id)) })}>Qualifica i selezionati</button><button className="btn sm ghost" onClick={() => setSel([])}>Deseleziona</button></>
          : <span className="small muted">Seleziona i movimenti per qualificarli insieme (per esempio tutti gli incassi POS).</span>}
      </div>}
      {d.error ? <Empty icon="alert" title="Errore">{d.error.message}</Empty> : !x ? <Loading /> : x.righe.length ? x.righe.map((r) => (
        <div key={r.id} className={`cr-mov ${selezionabile ? 'con-sel' : ''} ${scelti.includes(r.id) ? 'scelto' : ''}`}>
          {selezionabile && <input type="checkbox" className="cr-sel" checked={scelti.includes(r.id)} aria-label={`Seleziona il movimento di ${eur(r.importo)} del ${itData(r.data)}`} onChange={(e) => setSel(e.target.checked ? [...scelti, r.id] : scelti.filter((i) => i !== r.id))} />}
          <div className="h"><span className="imp">{eur(r.importo)}</span><span>{itData(r.data)}</span><span className="strong">{r.controparte || 'Ordinante non indicato'}</span>{r.tipo && <Badge tone="grey" dot={false}>{(x.tipi.find((t) => t.tipo === r.tipo) || {}).label || r.tipo}</Badge>}{r.cliente && <span className="small">cliente: <LinkCliente id={r.organization_id}>{r.cliente}</LinkCliente>{r.riconosciuto_per ? ` (${r.riconosciuto_per})` : ''}</span>}</div>
          <div className="caus">{r.causale || 'Senza causale'}</div>
          {r.righe.map((f) => <div key={f.fattura_id} className="cr-riga-f"><Badge tone={f.stato === 'CONFERMATO' ? 'green' : 'amber'}>{f.stato === 'CONFERMATO' ? (f.automatico ? 'Confermato da solo' : 'Confermato') : 'Proposta'}</Badge><span>fattura n. {f.numero} del {itData(f.data)}</span><span className="strong">{eur(f.importo)}</span>{f.stato !== 'CONFERMATO' && <span className="small muted">residuo {eur(f.residuo_fattura)}</span>}</div>)}
          {r.nota && <div className="small muted" style={{ marginTop: 4 }}>{r.nota}{r.residuo > 0 ? ` · non attribuiti ${eur(r.residuo)}` : ''}{r.utente ? ` · ${r.utente}` : ''}</div>}
          {user.opera && <div className="cr-azioni" style={{ marginTop: 8 }}>
            {stato === 'PROPOSTO' && <><button className="btn sm" disabled={az.busy} onClick={() => az.fai(() => api.post(`/movimenti/${r.id}/conferma`, {}), 'Incasso confermato')}>Conferma la proposta</button><button className="btn sm ghost" onClick={() => setM({ t: 'abbina', r })}>Correggi</button><button className="btn sm ghost" disabled={az.busy} onClick={() => az.fai(() => api.post(`/movimenti/${r.id}/rifiuta`, {}), 'Proposta rifiutata')}>Rifiuta</button></>}
            {stato === 'DA_ABBINARE' && <><button className="btn sm" onClick={() => setM({ t: 'abbina', r })}>Abbina a fatture</button><button className="btn sm ghost" onClick={() => setM({ t: 'ignora', righe: [r] })}>Non è una fattura cliente</button></>}
            {['ABBINATO', 'IGNORATO'].includes(stato) && <button className="btn sm ghost" disabled={az.busy} onClick={() => az.fai(() => api.post(`/movimenti/${r.id}/annulla`, {}), 'Abbinamento annullato: il movimento torna da abbinare')}>Annulla</button>}
          </div>}
        </div>)) : <Empty icon="check">{stato === 'PROPOSTO' ? 'Nessuna proposta da confermare' : stato === 'DA_ABBINARE' ? 'Nessun bonifico senza abbinamento' : 'Nessun movimento'}{tipo ? ' di questa tipologia' : ''}</Empty>}
      {m?.t === 'abbina' && <Abbina mov={m.r} onClose={() => setM(null)} onFatto={d.reload} />}
      {m?.t === 'ignora' && <Qualifica movimenti={m.righe} onClose={() => setM(null)} onFatto={async (r) => { setSel([]); await d.reload(); setAvviso(r.saltati?.length ? `${r.qualificati} movimenti qualificati, ${r.saltati.length} saltati: ${r.saltati[0].motivo}` : r.qualificati > 1 ? `${r.qualificati} movimenti qualificati` : null); }} />}
    </div>
  );
}

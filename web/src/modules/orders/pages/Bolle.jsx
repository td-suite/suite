import React, { useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, API_BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Modal, Field, Icon, Kpi, useToast, ErrorBox } from '../components/ui.jsx';
import { itDate, itDateTime } from '../format.js';

// v0.99.78 · Bolle di consegna (CEO, 14/12/2026): la casella bolle@ riceve le scansioni; la Suite le legge, le archivia e le riscontra
// con l'ordine d'acquisto e con la giacenza. Una bolla senza ordine d'acquisto resta in evidenza.
const STATO = { DA_VERIFICARE: ['Da verificare', 'amber'], RISCONTRATA: ['Riscontrata', 'green'], NON_BOLLA: ['Non è una bolla', 'grey'], NON_LEGGIBILE: ['Non letta', 'red'], ARCHIVIATA: ['Archiviata', 'grey'] };
const ESITO = { OK: ['a posto', 'green'], ECCEDENZA: ['oltre l\'ordine', 'amber'], NON_ORDINATO: ['non ordinato', 'red'], NON_RICONOSCIUTO: ['non riconosciuto', 'red'], SENZA_ORDINE: ['senza ordine', 'red'] };

function Dettaglio({ id, onClose, onChanged }) {
  const toast = useToast();
  const { data: d, reload } = useApi(`/documenti/bolle/${id}`, [id]);
  const forn = useApi('/unico/fornitori');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const fai = async (fn, msg, chiudi) => { setBusy(true); setErr(null); try { const r = await fn(); if (msg) toast(typeof msg === 'function' ? msg(r) : msg); reload(); onChanged(); if (chiudi) onClose(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  if (!d) return <Modal wide title="Bolla di consegna" onClose={onClose}><Loading /></Modal>;
  const aperta = d.status === 'DA_VERIFICARE'; const r = d.riscontro; const [l, t] = STATO[d.status];
  return (
    <Modal wide title={`Bolla ${d.ddt_number || 'senza numero'}${d.fornitore || d.supplier_name ? ` · ${d.fornitore || d.supplier_name}` : ''}`} onClose={onClose} footer={<>
      <a className="btn ghost" href={`${API_BASE}/documenti/bolle/${d.id}/file`} target="_blank" rel="noreferrer"><Icon name="download" size={16} />Apri il documento</a>
      {d.status !== 'RISCONTRATA' && d.status !== 'ARCHIVIATA' && <button className="btn ghost" disabled={busy} onClick={() => { const nota = window.prompt('Motivo dell\'archiviazione senza riscontro:'); if (nota) fai(() => api.post(`/documenti/bolle/${d.id}/archivia`, { nota }), 'Bolla archiviata', true); }}>Archivia senza riscontro</button>}
      {aperta && d.po_id && <button className="btn" disabled={busy} onClick={() => fai(() => api.post(`/documenti/bolle/${d.id}/conferma`), (x) => `${x.caricate} confezioni registrate sull'ordine${x.da_guardare ? `, ${x.da_guardare} righe da guardare` : ''}`, true)}>Conferma l'entrata sull'ordine</button>}
    </>}>
      <ErrorBox error={err} />
      <div className="row" style={{ gap: 12, marginBottom: 10 }}><Badge tone={t}>{l}</Badge><span className="small muted">{d.source === 'CASELLA' ? `Arrivata il ${itDateTime(d.received_at)} da ${d.from_email || 'mittente non noto'}` : `Caricata il ${itDateTime(d.created_at)}`}{d.ddt_date ? ` · bolla del ${itDate(d.ddt_date)}` : ''}{d.order_ref ? ` · riferimento sulla bolla: ${d.order_ref}` : ''}{d.metodo ? ` · letta con ${d.metodo === 'CLAUDE' ? 'Claude' : d.metodo}` : ''}</span></div>
      {d.motivo && <div className="alert err small" style={{ marginBottom: 10 }}>{d.motivo}</div>}
      {aperta && <div className="form-grid" style={{ marginBottom: 12 }}>
        <Field label="Fornitore"><select value={d.supplier_id || ''} onChange={(e) => fai(() => api.put(`/documenti/bolle/${d.id}`, { supplier_id: e.target.value || null, po_id: null }))}><option value="">{d.supplier_name ? `Letto: ${d.supplier_name} (non in anagrafica)` : 'Da indicare'}</option>{(forn.data || []).filter((f) => f.channel === 'EMAIL').map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
        <Field label="Ordine d'acquisto"><select value={d.po_id || ''} onChange={(e) => fai(() => api.put(`/documenti/bolle/${d.id}`, { po_id: e.target.value || null }))}><option value="">Nessuno</option>{d.po_id && !d.ordini_aperti.some((o) => o.id === d.po_id) && <option value={d.po_id}>{d.po_number}</option>}{d.ordini_aperti.map((o) => <option key={o.id} value={o.id}>{o.number}</option>)}</select></Field>
      </div>}
      {r?.senza_ordine && aperta && <div className="alert err small" style={{ marginBottom: 10 }}><strong>Bolla senza ordine d'acquisto.</strong> La merce è arrivata ma nella Suite non c'è l'ordine di partenza al fornitore: abbinala a un ordine aperto, oppure archiviala indicando perché.</div>}
      {!r ? <Empty>Nessuna riga letta</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Sulla bolla</th><th>Articolo della Suite</th><th className="num">Arrivate</th><th className="num">Da ricevere</th><th>Lotto e scadenza</th><th className="num">Giacenza Silva dopo la bolla</th><th>Esito</th></tr></thead>
          <tbody>{r.righe.map((x) => { const ln = (d.lines || [])[x.idx] || {}; return (
            <tr key={x.idx}><td><span className="mono small">{x.codice || '–'}</span><div className="small">{x.descrizione}</div></td><td className="small">{ln.article_name ? <>{ln.article_name}<div className="muted">abbinato per {ln.come}</div></> : <span className="muted">nessuno</span>}</td>
              <td className="num strong">{x.qty}</td><td className="num">{x.residuo ?? '–'}</td><td className="small">{[x.lotto, x.scadenza ? itDate(x.scadenza) : null].filter(Boolean).join(' · ') || '–'}</td>
              <td className="num">{x.silva == null ? '–' : `${x.silva > 0 ? '+' : ''}${x.silva}`}</td><td className="small"><Badge tone={ESITO[x.esito][1]}>{ESITO[x.esito][0]}</Badge><div className="muted">{x.testo}</div></td></tr>); })}</tbody>
        </table></div>)}
      {r?.non_consegnate?.length > 0 && <div className="small muted" style={{ marginTop: 8 }}>Dell'ordine non sono in questa bolla: {r.non_consegnate.map((x) => `${x.name} (${x.residuo})`).join(', ')}.</div>}
      {d.note && <div className="small" style={{ marginTop: 8 }}>Nota: {d.note}{d.reviewed_by_name ? ` · ${d.reviewed_by_name}, ${itDateTime(d.reviewed_at)}` : ''}</div>}
      <p className="small muted" style={{ marginBottom: 0 }}>Per la merce custodita da Silva la conferma registra l'entrata sull'ordine; la giacenza del Magazzino Esterno si aggiorna con la lettura di Silva, mostrata nella colonna a fianco nell'unità di Silva.</p>
    </Modal>
  );
}

export default function Bolle() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const { data, reload } = useApi('/documenti/bolle');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const file = useRef(null);
  const aperta = Number(sp.get('bolla')) || null;
  const ricarica = () => { reload(); window.dispatchEvent(new Event('suite:badges')); };
  if (!data) return <div className="page"><Loading /></div>;
  const st = data.stato;
  const carica = async (f) => { if (!f) return; setBusy(true); setErr(null); try { const fd = new FormData(); fd.append('file', f); const out = await api.upload('/documenti/bolle', fd); toast(out.doppio ? 'Questo file era già registrato' : 'Bolla registrata'); ricarica(); setSp({ bolla: String(out.id) }); } catch (e) { setErr(e); } finally { setBusy(false); if (file.current) file.current.value = ''; } };
  const leggi = async () => { setBusy(true); setErr(null); try { const out = await api.post('/documenti/bolle/leggi-casella'); toast(out.letta ? `Casella letta: ${out.messaggi} messaggi nuovi, ${out.file} file` : `Casella non letta: ${out.motivo}`); ricarica(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Bolle di consegna</h1><div className="sub">Le scansioni arrivano a {st.casella}: la Suite le legge, le archivia e le riscontra con l'ordine d'acquisto e con la giacenza</div></div>
        <div className="row"><button className="btn ghost" disabled={busy} onClick={leggi}>Leggi ora la casella</button><input ref={file} type="file" accept="application/pdf,image/jpeg,image/png" style={{ display: 'none' }} onChange={(e) => carica(e.target.files?.[0])} /><button className="btn" disabled={busy} onClick={() => file.current?.click()}><Icon name="upload" size={16} />Carica una bolla</button></div>
      </div>
      <ErrorBox error={err} />
      {(!st.configurata || st.errore) && <div className="alert err" style={{ marginBottom: 12 }}><span><strong>La casella {st.casella} non viene letta.</strong> {st.errore || 'La lettura della posta non è configurata sulla Suite (credenziali Microsoft).'} Fino ad allora le bolle si caricano a mano da qui.</span></div>}
      {!st.lettura_automatica && <div className="alert info" style={{ marginBottom: 12 }}><span>Lettura automatica non attiva (chiave di Claude non impostata): le bolle si archiviano ma righe e riscontro vanno fatti a mano.</span></div>}
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Da verificare" value={st.da_verificare} foot="lette e in attesa di conferma" accent={st.da_verificare > 0} />
        <Kpi label="Senza ordine d'acquisto" value={st.senza_ordine} foot="merce arrivata senza ordine di partenza" />
        <Kpi label="Ultima lettura della casella" value={st.ultima_lettura ? itDateTime(st.ultima_lettura) : 'mai'} foot="ogni 5 minuti" />
        <Kpi label="Bolle in archivio" value={data.bolle.length} foot="le ultime 300" />
      </div>
      <Card flush>{!data.bolle.length ? <Empty>Nessuna bolla. Arrivano dalla casella {st.casella} o si caricano con "Carica una bolla".</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Bolla</th><th>Fornitore</th><th>Ordine d'acquisto</th><th>Stato</th><th className="num">Righe</th><th>Riscontro</th><th>Arrivata</th></tr></thead>
          <tbody>{data.bolle.map((b) => { const [l, t] = STATO[b.status]; const r = b.riscontro; const ko = r ? r.righe.filter((x) => x.esito !== 'OK').length : 0; return (
            <tr key={b.id} className="click" onClick={() => setSp({ bolla: String(b.id) })}><td><span className="mono strong">{b.ddt_number || '–'}</span><div className="small muted">{b.ddt_date ? itDate(b.ddt_date) : b.filename}</div></td>
              <td>{b.fornitore || b.supplier_name || <span className="muted">non letto</span>}{!b.supplier_id && b.supplier_name && <div><Badge tone="amber">non in anagrafica</Badge></div>}</td>
              <td>{b.po_number ? <span className="mono">{b.po_number}</span> : b.status === 'DA_VERIFICARE' ? <Badge tone="red">nessuno</Badge> : '–'}</td><td><Badge tone={t}>{l}</Badge></td><td className="num">{(b.lines || []).length || '–'}</td>
              <td className="small">{!r ? (b.motivo || '–') : r.conforme ? <Badge tone="green">come da ordine</Badge> : `${ko} ${ko === 1 ? 'riga' : 'righe'} da guardare`}</td><td className="small muted">{itDateTime(b.received_at || b.created_at)}</td></tr>); })}</tbody>
        </table></div>)}
      </Card>
      {aperta && <Dettaglio id={aperta} onClose={() => setSp({})} onChanged={ricarica} />}
    </div>
  );
}

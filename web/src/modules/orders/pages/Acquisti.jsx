import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, API_BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Modal, Field, Icon, useToast, ErrorBox } from '../components/ui.jsx';
import { itDate, itDateTime, today } from '../format.js';
import { euro } from '../components/amazon.jsx';

// v0.99.77 · Ordini d'acquisto (CEO, 14/12/2026): l'ordine ai fornitori non collegati via API. Bozza, invio per email con il PDF su
// carta intestata, entrata merci con lotto e scadenza che carica Magazzino Laboratorio o Magazzino TD.
const STATO = { BOZZA: ['Bozza', 'grey'], INVIATO: ['Inviato al fornitore', 'blue'], PARZIALE: ['Ricevuto in parte', 'amber'], RICEVUTO: ['Ricevuto', 'green'], ANNULLATO: ['Annullato', 'red'] };

function Dettaglio({ id, onClose, onChanged }) {
  const toast = useToast();
  const { data: o, reload } = useApi(`/ciclo/acquisti/${id}`, [id]);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [righe, setRighe] = useState(null);
  const [arrivo, setArrivo] = useState(null);
  useEffect(() => { if (o) setRighe(Object.fromEntries(o.lines.map((l) => [l.id, { qty: l.qty, unit_price: l.unit_price ?? '' }]))); }, [o]);
  const fai = async (fn, msg) => { setBusy(true); setErr(null); try { const r = await fn(); toast(typeof msg === 'function' ? msg(r) : msg); setArrivo(null); reload(); onChanged(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  if (!o || !righe) return <Modal wide title="Ordine d'acquisto" onClose={onClose}><Loading /></Modal>;
  const bozza = o.status === 'BOZZA'; const aperto = ['INVIATO', 'PARZIALE'].includes(o.status);
  const [label, tone] = STATO[o.status];
  return (
    <Modal wide title={`${o.number} · ${o.fornitore}`} onClose={onClose} footer={<>
      <a className="btn ghost" href={`${API_BASE}/ciclo/acquisti/${o.id}/pdf`} target="_blank" rel="noreferrer"><Icon name="print" size={16} />PDF</a>
      {(bozza || o.status === 'INVIATO') && <button className="btn ghost" disabled={busy} onClick={() => { const motivo = bozza ? '' : window.prompt('Motivo dell\'annullamento (avvisa anche il fornitore):'); if (bozza || motivo) fai(() => api.post(`/ciclo/acquisti/${o.id}/annulla`, { motivo }), 'Ordine annullato'); }}>Annulla l'ordine</button>}
      {bozza && <button className="btn ghost" disabled={busy} onClick={() => fai(() => api.put(`/ciclo/acquisti/${o.id}`, { righe: Object.entries(righe).map(([line_id, v]) => ({ line_id: Number(line_id), qty: Number(v.qty) || 0, unit_price: v.unit_price === '' ? null : Number(String(v.unit_price).replace(',', '.')) })) }), 'Ordine aggiornato')}>Salva</button>}
      {bozza && <button className="btn" disabled={busy} onClick={() => { if (window.confirm(`Inviare l'ordine ${o.number} a ${o.fornitore} (${o.fornitore_email || 'email mancante'})? Dopo l'invio non si modifica.`)) fai(() => api.post(`/ciclo/acquisti/${o.id}/invia`), (r) => (r.invio === 'INVIATA' ? `Ordine inviato a ${r.to}` : `Ordine segnato come inviato. Email non partita (${r.errore || r.invio}): scarica il PDF e invialo a mano`)); }}>Invia al fornitore</button>}
      {aperto && !arrivo && <button className="btn" disabled={busy} onClick={() => setArrivo({ data: today(), ddt: '', q: Object.fromEntries(o.lines.map((l) => [l.id, { qty: Math.max(0, l.qty - l.qty_received), lot: '', expiry: '' }])) })}>Registra l'entrata merci</button>}
    </>}>
      <ErrorBox error={err} />
      <div className="row" style={{ marginBottom: 10, gap: 14 }}><Badge tone={tone}>{label}</Badge><span className="small muted">Creato il {itDate(o.created_at)}{o.created_by_name ? ` da ${o.created_by_name}` : ''}{o.sent_at ? ` · inviato il ${itDateTime(o.sent_at)} a ${o.sent_to} (${o.sent_status === 'INVIATA' ? 'email partita' : 'email non partita'})` : ''}{o.expected_at ? ` · consegna attesa entro il ${itDate(o.expected_at)}` : ''}</span></div>
      {o.notes && <div className="small" style={{ marginBottom: 8 }}>{o.notes}</div>}
      {!arrivo ? (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Articolo</th><th>Codice del fornitore</th><th className="num">Ordinate</th><th className="num">Prezzo</th><th className="num">Importo</th><th className="num">Ricevute</th></tr></thead>
          <tbody>{o.lines.map((l) => (
            <tr key={l.id}><td><span className="strong">{l.name}</span><div className="small muted">{l.pack_label}</div></td><td className="mono small">{l.supplier_code || l.code}</td>
              <td className="num">{bozza ? <input type="number" min="0" style={{ width: 76, textAlign: 'right' }} aria-label={`Confezioni di ${l.name}`} value={righe[l.id].qty} onChange={(e) => setRighe({ ...righe, [l.id]: { ...righe[l.id], qty: e.target.value } })} /> : l.qty}</td>
              <td className="num">{bozza ? <input inputMode="decimal" style={{ width: 90, textAlign: 'right' }} aria-label={`Prezzo di ${l.name}`} value={righe[l.id].unit_price} onChange={(e) => setRighe({ ...righe, [l.id]: { ...righe[l.id], unit_price: e.target.value } })} /> : (l.unit_price != null ? euro(l.unit_price) : <Badge tone="amber">manca</Badge>)}</td>
              <td className="num">{l.importo != null ? euro(l.importo) : '–'}</td><td className="num">{l.qty_received ? <Badge tone={l.qty_received >= l.qty ? 'green' : 'amber'}>{l.qty_received}</Badge> : '–'}</td></tr>))}
            <tr><td className="strong" colSpan={2}>Totale</td><td className="num strong">{o.confezioni}</td><td /><td className="num strong">{euro(o.totale)}</td><td className="num strong">{o.ricevute || '–'}</td></tr>
            <tr><td colSpan={4} className="small muted">IVA (indetraibile, è costo) {euro(o.iva)}</td><td className="num strong">{euro(o.totale + o.iva)}</td><td /></tr></tbody>
        </table></div>
      ) : (<>
        <div className="form-grid" style={{ marginBottom: 10 }}>
          <Field label="Data di arrivo"><input type="date" max={today()} value={arrivo.data} onChange={(e) => setArrivo({ ...arrivo, data: e.target.value })} /></Field>
          <Field label="Documento di trasporto"><input value={arrivo.ddt} onChange={(e) => setArrivo({ ...arrivo, ddt: e.target.value })} /></Field>
        </div>
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Articolo</th><th className="num">Da ricevere</th><th className="num">Arrivate</th><th>Lotto</th><th>Scadenza</th></tr></thead>
          <tbody>{o.lines.filter((l) => l.qty > l.qty_received).map((l) => { const v = arrivo.q[l.id]; const set = (c, x) => setArrivo({ ...arrivo, q: { ...arrivo.q, [l.id]: { ...v, [c]: x } } }); return (
            <tr key={l.id}><td><span className="strong">{l.name}</span><div className="small muted">{l.source === 'LAB' ? 'Magazzino Laboratorio' : 'Magazzino TD'}</div></td><td className="num">{l.qty - l.qty_received}</td>
              <td className="num"><input type="number" min="0" max={l.qty - l.qty_received} style={{ width: 76, textAlign: 'right' }} aria-label={`Confezioni arrivate di ${l.name}`} value={v.qty} onChange={(e) => set('qty', e.target.value)} /></td>
              <td><input style={{ width: 130 }} aria-label={`Lotto di ${l.name}`} value={v.lot} onChange={(e) => set('lot', e.target.value)} /></td><td><input type="date" aria-label={`Scadenza di ${l.name}`} value={v.expiry} onChange={(e) => set('expiry', e.target.value)} /></td></tr>); })}</tbody>
        </table></div>
        <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}><button className="btn ghost" onClick={() => setArrivo(null)}>Indietro</button>
          <button className="btn" disabled={busy} onClick={() => fai(() => api.post(`/ciclo/acquisti/${o.id}/entrata`, { data: arrivo.data, ddt: arrivo.ddt || null, righe: Object.entries(arrivo.q).map(([line_id, v]) => ({ line_id: Number(line_id), qty: Number(v.qty) || 0, lot: v.lot || null, expiry: v.expiry || null })) }), (r) => `${r.caricate} confezioni caricate in magazzino${r.residuo ? `, ${r.residuo} ancora da ricevere` : ': ordine ricevuto'}`)}>Carica in magazzino</button></div>
      </>)}
      {o.receipts.length > 0 && !arrivo && <div className="small muted" style={{ marginTop: 10 }}>{o.receipts.map((r) => <div key={r.id}>Entrata del {itDate(r.received_on)}: {r.qty} × {r.name}{r.lot ? `, lotto ${r.lot}` : ''}{r.expiry ? `, scadenza ${itDate(r.expiry)}` : ''}{r.ddt ? `, DDT ${r.ddt}` : ''}{r.user_name ? ` · ${r.user_name}` : ''}</div>)}</div>}
    </Modal>
  );
}

function Nuovo({ fornitori, onClose, onCreated }) {
  const [f, setF] = useState({ supplier_id: '', notes: '' });
  const [q, setQ] = useState('');
  const [righe, setRighe] = useState([]);
  const [err, setErr] = useState(null);
  const art = useApi(f.supplier_id ? `/ciclo/articoli-acquistabili?supplier_id=${f.supplier_id}&q=${encodeURIComponent(q)}` : null, [f.supplier_id, q]);
  const crea = async () => { setErr(null); try { const o = await api.post('/ciclo/acquisti', { supplier_id: Number(f.supplier_id), notes: f.notes || null, righe: righe.map((r) => ({ article_id: r.id, qty: Number(r.qty) || 1, unit_price: r.unit_price ?? null })) }); onCreated(o); } catch (e) { setErr(e); } };
  return (
    <Modal wide title="Nuovo ordine d'acquisto" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" disabled={!f.supplier_id || !righe.length} onClick={crea}>Crea in bozza</button></>}>
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Fornitore"><select value={f.supplier_id} onChange={(e) => { setF({ ...f, supplier_id: e.target.value }); setRighe([]); }}><option value="">Scegli</option>{fornitori.map((x) => <option key={x.id} value={x.id}>{x.name}{x.email ? '' : ' (email mancante)'}</option>)}</select></Field>
        <Field label="Note per il fornitore"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        {f.supplier_id && <Field label="Aggiungi un articolo"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome o codice" /></Field>}
      </div>
      {f.supplier_id && q && <div className="small" style={{ margin: '6px 0 10px' }}>{(art.data || []).filter((a) => !righe.some((r) => r.id === a.id)).slice(0, 8).map((a) => <div key={a.id}><a href="#" onClick={(e) => { e.preventDefault(); setRighe([...righe, { ...a, qty: 1 }]); }}>+ {a.name}</a> <span className="muted mono">{a.supplier_code || a.code}</span>{a.fornitore ? '' : ' · senza fornitore'}</div>)}{art.data && !art.data.length && <span className="muted">Nessun articolo del Magazzino Laboratorio o del Magazzino TD con questo nome</span>}</div>}
      {righe.length > 0 && <div className="table-wrap"><table className="t"><thead><tr><th>Articolo</th><th className="num">Confezioni</th><th className="num">Prezzo di listino</th><th /></tr></thead>
        <tbody>{righe.map((r, i) => <tr key={r.id}><td><span className="strong">{r.name}</span><div className="small muted">{r.pack_label}</div></td><td className="num"><input type="number" min="1" style={{ width: 76, textAlign: 'right' }} aria-label={`Confezioni di ${r.name}`} value={r.qty} onChange={(e) => setRighe(righe.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /></td><td className="num">{r.unit_price != null ? euro(r.unit_price) : '–'}</td><td className="num"><button className="iconbtn" aria-label={`Togli ${r.name}`} onClick={() => setRighe(righe.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></button></td></tr>)}</tbody></table></div>}
    </Modal>
  );
}

export default function Acquisti() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const { data, reload } = useApi('/ciclo/acquisti');
  const [nuovo, setNuovo] = useState(false);
  const [err, setErr] = useState(null);
  const aperto = Number(sp.get('ordine')) || null;
  const ricarica = () => { reload(); window.dispatchEvent(new Event('suite:badges')); };
  if (!data) return <div className="page"><Loading /></div>;
  const daLab = async (lo) => { setErr(null); try { const out = await api.post(`/ciclo/acquisti/da-ordine-laboratorio/${lo.id}`); toast(`${out.creati.length} ordini d'acquisto creati${out.senza_fornitore.length ? `, ${out.senza_fornitore.length} articoli senza fornitore` : ''}`); if (out.senza_fornitore.length) setErr(new Error(`Senza fornitore con email, non ordinati: ${out.senza_fornitore.slice(0, 12).join(', ')}${out.senza_fornitore.length > 12 ? '…' : ''}`)); ricarica(); } catch (e) { setErr(e); } };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Ordini d'acquisto</h1><div className="sub">Ordini ai fornitori per email, seguiti fino all'entrata merci in Magazzino Laboratorio e Magazzino TD</div></div>
        <div className="row"><button className="btn" onClick={() => setNuovo(true)}><Icon name="plus" size={16} />Nuovo ordine d'acquisto</button></div>
      </div>
      <ErrorBox error={err} />
      {data.lab_approvati.map((lo) => <div key={lo.id} className="alert info" style={{ marginBottom: 12 }}><span>L'ordine mensile del laboratorio {lo.month.slice(5)}/{lo.month.slice(0, 4)} è approvato e non ha ancora ordini d'acquisto. <button className="btn sm" style={{ marginLeft: 8 }} onClick={() => daLab(lo)}>Genera un ordine per fornitore</button></span></div>)}
      <Card flush>{!data.ordini.length ? <Empty>Nessun ordine d'acquisto. Nascono dalle proposte di riordino, dall'ordine mensile del laboratorio o da "Nuovo ordine d'acquisto".</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Ordine</th><th>Fornitore</th><th>Stato</th><th className="num">Articoli</th><th className="num">Confezioni</th><th className="num">Ricevute</th><th className="num">Totale</th><th>Consegna attesa</th></tr></thead>
          <tbody>{data.ordini.map((o) => { const [l, t] = STATO[o.status]; const tardi = ['INVIATO', 'PARZIALE'].includes(o.status) && o.expected_at && String(o.expected_at).slice(0, 10) < today(); return (
            <tr key={o.id} className="click" onClick={() => setSp({ ordine: String(o.id) })}><td><span className="mono strong">{o.number}</span><div className="small muted">{itDate(o.created_at)}{o.notes ? ` · ${o.notes}` : ''}</div></td><td>{o.fornitore}{!o.fornitore_email && <div><Badge tone="amber">email mancante</Badge></div>}</td>
              <td><Badge tone={t}>{l}</Badge></td><td className="num">{o.righe}</td><td className="num">{o.confezioni}</td><td className="num">{o.ricevute || '–'}</td><td className="num">{euro(o.totale)}{o.senza_prezzo > 0 && <div className="small muted">{o.senza_prezzo} senza prezzo</div>}</td>
              <td className="small">{o.expected_at ? <Badge tone={tardi ? 'red' : 'grey'}>{itDate(o.expected_at)}{tardi ? ' · in ritardo' : ''}</Badge> : '–'}</td></tr>); })}</tbody>
        </table></div>)}
      </Card>
      {nuovo && <Nuovo fornitori={data.fornitori} onClose={() => setNuovo(false)} onCreated={(o) => { setNuovo(false); toast(`Ordine ${o.number} creato in bozza`); ricarica(); setSp({ ordine: String(o.id) }); }} />}
      {aperto && <Dettaglio id={aperto} onClose={() => setSp({})} onChanged={ricarica} />}
    </div>
  );
}

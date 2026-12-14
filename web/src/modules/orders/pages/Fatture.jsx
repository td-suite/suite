import React, { useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, API_BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Modal, Field, Icon, Kpi, useToast, ErrorBox } from '../components/ui.jsx';
import { itDate, today } from '../format.js';
import { euro } from '../components/amazon.jsx';

// v0.99.78 · Fatture dei fornitori (CEO, 14/12/2026): riscontro a tre vie con ordine d'acquisto ed entrata merci, ok al pagamento,
// scadenza nello Scadenziario. L'IVA è indetraibile: il costo è il totale.
const STATO = { DA_RISCONTRARE: ['Da riscontrare', 'grey'], CONFORME: ['Conforme · da approvare', 'green'], DIFFORME: ['Non coincide', 'red'], APPROVATA: ['Ok al pagamento', 'blue'], PAGATA: ['Pagata', 'grey'], ANNULLATA: ['Annullata', 'grey'] };
const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));

function Nuova({ fornitori, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ supplier_id: '', number: '', invoice_date: today(), due_date: '', net: '', vat: '', note: '' });
  const righe = useApi(f.supplier_id ? `/documenti/fatture/fatturabili/${f.supplier_id}` : null, [f.supplier_id]);
  const [q, setQ] = useState({});
  const [altre, setAltre] = useState([]);
  const [err, setErr] = useState(null);
  const [pdf, setPdf] = useState(null);
  const file = useRef(null);
  const scelte = (righe.data || []).filter((r) => num(q[r.po_line_id]?.qty) > 0);
  const somma = scelte.reduce((s, r) => s + num(q[r.po_line_id].qty) * (num(q[r.po_line_id].unit_price) ?? r.unit_price ?? 0), 0) + altre.reduce((s, r) => s + (num(r.qty) || 0) * (num(r.unit_price) || 0), 0);
  const iva = scelte.reduce((s, r) => s + num(q[r.po_line_id].qty) * (num(q[r.po_line_id].unit_price) ?? r.unit_price ?? 0) * r.vat_rate / 100, 0) + altre.reduce((s, r) => s + (num(r.qty) || 0) * (num(r.unit_price) || 0) * 0.22, 0);
  const leggi = async (x) => { if (!x) return; setPdf(x); setErr(null); try { const fd = new FormData(); fd.append('file', x); const j = await api.upload('/documenti/fatture/leggi', fd);
    setF((v) => ({ ...v, number: j.numero || v.number, invoice_date: /^\d{4}-\d{2}-\d{2}$/.test(j.data || '') ? j.data : v.invoice_date, due_date: /^\d{4}-\d{2}-\d{2}$/.test(j.scadenza || '') ? j.scadenza : v.due_date, net: j.imponibile ?? v.net, vat: j.iva ?? v.vat })); toast('Fattura letta: controlla i dati e scegli le righe d\'ordine'); } catch (e) { setErr(e); } };
  const salva = async () => { setErr(null); try {
    const dati = { supplier_id: Number(f.supplier_id), number: f.number, invoice_date: f.invoice_date, due_date: f.due_date || null, net: num(f.net) ?? Math.round(somma * 100) / 100, vat: num(f.vat) ?? Math.round(iva * 100) / 100, note: f.note || null,
      righe: [...scelte.map((r) => ({ po_line_id: r.po_line_id, qty: num(q[r.po_line_id].qty), unit_price: num(q[r.po_line_id].unit_price) ?? r.unit_price ?? 0 })), ...altre.filter((r) => num(r.qty) > 0).map((r) => ({ description: r.description, qty: num(r.qty), unit_price: num(r.unit_price) || 0 }))] };
    const fd = new FormData(); fd.append('dati', JSON.stringify(dati)); if (pdf) fd.append('file', pdf);
    const out = await api.upload('/documenti/fatture', fd); onSaved(out);
  } catch (e) { setErr(e); } };
  return (
    <Modal wide title="Registra una fattura" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" disabled={!f.supplier_id || !f.number || (!scelte.length && !altre.length)} onClick={salva}>Registra e riscontra</button></>}>
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Fornitore"><select value={f.supplier_id} onChange={(e) => { setF({ ...f, supplier_id: e.target.value }); setQ({}); }}><option value="">Scegli</option>{fornitori.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Numero della fattura"><input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></Field>
        <Field label="Data"><input type="date" value={f.invoice_date} onChange={(e) => setF({ ...f, invoice_date: e.target.value })} /></Field>
        <Field label="Scadenza del pagamento"><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
        <Field label="Imponibile" help={`somma delle righe: ${euro(somma)}`}><input inputMode="decimal" value={f.net} placeholder={somma ? somma.toFixed(2) : ''} onChange={(e) => setF({ ...f, net: e.target.value })} /></Field>
        <Field label="IVA (indetraibile)" help={`dalle aliquote: ${euro(iva)}`}><input inputMode="decimal" value={f.vat} placeholder={iva ? iva.toFixed(2) : ''} onChange={(e) => setF({ ...f, vat: e.target.value })} /></Field>
        <Field label="Documento (PDF)"><input ref={file} type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => leggi(e.target.files?.[0])} /></Field>
      </div>
      {f.supplier_id && (!righe.data ? <Loading /> : !righe.data.length ? <Empty>Questo fornitore non ha ordini d'acquisto inviati: la fattura si può registrare solo con righe senza ordine, che restano in evidenza.</Empty> : (
        <div className="table-wrap" style={{ marginTop: 12, maxHeight: '40vh', overflowY: 'auto' }}><table className="t">
          <thead><tr><th>Ordine</th><th>Articolo</th><th className="num">Ordinate</th><th className="num">Ricevute</th><th className="num">Già fatturate</th><th className="num">Prezzo dell'ordine</th><th className="num">Fatturate ora</th><th className="num">Prezzo in fattura</th></tr></thead>
          <tbody>{righe.data.map((r) => { const v = q[r.po_line_id] || {}; const set = (k, x) => setQ({ ...q, [r.po_line_id]: { ...v, [k]: x } }); return (
            <tr key={r.po_line_id}><td className="mono small">{r.number}</td><td><span className="strong">{r.name}</span><div className="small muted mono">{r.supplier_code}</div></td><td className="num">{r.qty}</td><td className="num">{r.qty_received}</td><td className="num">{r.gia_fatturato || '–'}</td><td className="num">{r.unit_price != null ? euro(r.unit_price) : '–'}</td>
              <td className="num"><input type="number" min="0" style={{ width: 76, textAlign: 'right' }} aria-label={`Confezioni fatturate di ${r.name}`} value={v.qty ?? ''} onChange={(e) => set('qty', e.target.value)} /></td>
              <td className="num"><input inputMode="decimal" style={{ width: 90, textAlign: 'right' }} aria-label={`Prezzo in fattura di ${r.name}`} placeholder={r.unit_price != null ? String(r.unit_price) : ''} value={v.unit_price ?? ''} onChange={(e) => set('unit_price', e.target.value)} /></td></tr>); })}</tbody>
        </table></div>))}
      {f.supplier_id && <div style={{ marginTop: 10 }}>{altre.map((r, i) => <div key={i} className="row" style={{ gap: 8, marginBottom: 6 }}><input style={{ flex: 1 }} placeholder="Riga senza ordine (trasporto, altro)" aria-label="Descrizione della riga senza ordine" value={r.description} onChange={(e) => setAltre(altre.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} /><input type="number" min="0" style={{ width: 80 }} aria-label="Quantità" value={r.qty} onChange={(e) => setAltre(altre.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /><input inputMode="decimal" style={{ width: 100 }} placeholder="prezzo" aria-label="Prezzo" value={r.unit_price} onChange={(e) => setAltre(altre.map((x, j) => (j === i ? { ...x, unit_price: e.target.value } : x)))} /></div>)}
        <button className="btn sm ghost" onClick={() => setAltre([...altre, { description: '', qty: 1, unit_price: '' }])}>Aggiungi una riga senza ordine</button></div>}
    </Modal>
  );
}

function Dettaglio({ id, onClose, onChanged }) {
  const toast = useToast();
  const { data: d, reload } = useApi(`/documenti/fatture/${id}`, [id]);
  const [err, setErr] = useState(null);
  const fai = async (fn, msg) => { setErr(null); try { await fn(); toast(msg); reload(); onChanged(); } catch (e) { setErr(e); } };
  if (!d) return <Modal wide title="Fattura" onClose={onClose}><Loading /></Modal>;
  const [l, t] = STATO[d.status]; const r = d.riscontro;
  return (
    <Modal wide title={`Fattura ${d.number} · ${d.fornitore}`} onClose={onClose} footer={<>
      {d.filename && <a className="btn ghost" href={`${API_BASE}/documenti/fatture/${d.id}/file`} target="_blank" rel="noreferrer"><Icon name="download" size={16} />Apri il documento</a>}
      {!['PAGATA', 'ANNULLATA'].includes(d.status) && <button className="btn ghost" onClick={() => { const m = window.prompt('Motivo dell\'annullamento:'); if (m) fai(() => api.post(`/documenti/fatture/${d.id}/annulla`, { motivo: m }), 'Fattura annullata'); }}>Annulla</button>}
      {d.status === 'CONFORME' && <button className="btn" onClick={() => fai(() => api.post(`/documenti/fatture/${d.id}/approva`), 'Fattura approvata al pagamento')}>Ok al pagamento</button>}
      {d.status === 'DIFFORME' && <button className="btn" onClick={() => { const nota = window.prompt('La fattura non coincide con ordine ed entrata. Per approvarla comunque scrivi la motivazione (almeno 10 caratteri):'); if (nota) fai(() => api.post(`/documenti/fatture/${d.id}/approva`, { nota }), 'Fattura approvata con motivazione'); }}>Approva con motivazione</button>}
      {d.status === 'APPROVATA' && <button className="btn" onClick={() => fai(() => api.post(`/documenti/fatture/${d.id}/pagata`, { data: today() }), 'Fattura segnata come pagata')}>Segna come pagata</button>}
    </>}>
      <ErrorBox error={err} />
      <div className="row" style={{ gap: 12, marginBottom: 10 }}><Badge tone={t}>{l}</Badge><span className="small muted">del {itDate(d.invoice_date)}{d.due_date ? ` · scadenza ${itDate(d.due_date)}` : ''}{d.ordini ? ` · ordini ${d.ordini}` : ''} · imponibile {euro(d.net)} · IVA {euro(d.vat)} · totale {euro(d.total)}</span></div>
      {r?.differenze?.length > 0 && <div className="alert err small" style={{ marginBottom: 10 }}><div><strong>Non coincide con ordine ed entrata merci:</strong>{r.differenze.map((x, i) => <div key={i}>{x}</div>)}</div></div>}
      {d.approval_note && <div className="small" style={{ marginBottom: 8 }}>Approvata da {d.approved_by_name} con motivazione: {d.approval_note}</div>}
      <div className="table-wrap"><table className="t">
        <thead><tr><th>Riga</th><th>Ordine</th><th className="num">Ordinate</th><th className="num">Ricevute</th><th className="num">Fatturate</th><th className="num">Prezzo dell'ordine</th><th className="num">Prezzo in fattura</th><th className="num">Importo</th><th>Esito</th></tr></thead>
        <tbody>{(r?.righe || []).map((x, i) => <tr key={i}><td className="strong">{x.name || x.description}</td><td className="mono small">{d.lines[i]?.po_number || '–'}</td><td className="num">{x.ordinate ?? '–'}</td><td className="num">{x.ricevute ?? '–'}</td><td className="num">{x.qty}</td><td className="num">{x.prezzo_ordine != null ? euro(x.prezzo_ordine) : '–'}</td><td className="num">{euro(x.unit_price)}</td><td className="num">{euro(x.importo)}</td>
          <td className="small">{x.esiti.length ? x.esiti.map((e) => <div key={e.tipo}><Badge tone="red">{e.testo}</Badge></div>) : <Badge tone="green">a posto</Badge>}</td></tr>)}</tbody>
      </table></div>
    </Modal>
  );
}

export default function Fatture() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const { data, reload } = useApi('/documenti/fatture');
  const [nuova, setNuova] = useState(false);
  const aperta = Number(sp.get('fattura')) || null;
  const ricarica = () => { reload(); window.dispatchEvent(new Event('suite:badges')); };
  if (!data) return <div className="page"><Loading /></div>;
  const f = data.fatture; const attive = f.filter((x) => !['PAGATA', 'ANNULLATA'].includes(x.status));
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Fatture dei fornitori</h1><div className="sub">Riscontro a tre vie con ordine d'acquisto ed entrata merci; le scadenze compaiono nello Scadenziario</div></div>
        <div className="row"><button className="btn" onClick={() => setNuova(true)}><Icon name="plus" size={16} />Registra una fattura</button></div>
      </div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Non coincidono" value={f.filter((x) => x.status === 'DIFFORME').length} foot="prezzo, quantità o riga senza ordine" accent={f.some((x) => x.status === 'DIFFORME')} />
        <Kpi label="Da approvare al pagamento" value={f.filter((x) => x.status === 'CONFORME').length} foot="conformi" />
        <Kpi label="Da pagare" value={euro(f.filter((x) => x.status === 'APPROVATA').reduce((s, x) => s + x.total, 0))} foot="approvate, IVA inclusa" />
        <Kpi label="In scadenza entro 15 giorni" value={attive.filter((x) => x.due_date && x.due_date <= new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10)).length} foot="non ancora pagate" />
      </div>
      <Card flush>{!f.length ? <Empty>Nessuna fattura registrata</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Fattura</th><th>Fornitore</th><th>Ordini</th><th>Stato</th><th className="num">Imponibile</th><th className="num">IVA</th><th className="num">Totale</th><th>Scadenza</th></tr></thead>
          <tbody>{f.map((x) => { const [l, t] = STATO[x.status]; const tardi = x.due_date && x.due_date < today() && !['PAGATA', 'ANNULLATA'].includes(x.status); return (
            <tr key={x.id} className="click" onClick={() => setSp({ fattura: String(x.id) })}><td><span className="mono strong">{x.number}</span><div className="small muted">{itDate(x.invoice_date)}</div></td><td>{x.fornitore}</td><td className="mono small">{x.ordini || <Badge tone="amber">senza ordine</Badge>}</td><td><Badge tone={t}>{l}</Badge></td>
              <td className="num">{euro(x.net)}</td><td className="num">{euro(x.vat)}</td><td className="num strong">{euro(x.total)}</td><td className="small">{x.due_date ? <Badge tone={tardi ? 'red' : 'grey'}>{itDate(x.due_date)}{tardi ? ' · scaduta' : ''}</Badge> : '–'}</td></tr>); })}</tbody>
        </table></div>)}
      </Card>
      {nuova && <Nuova fornitori={data.fornitori} onClose={() => setNuova(false)} onSaved={(o) => { setNuova(false); toast(o.conforme ? 'Fattura registrata: coincide con ordine ed entrata' : `Fattura registrata: ${o.differenze.length} differenze da guardare`); ricarica(); setSp({ fattura: String(o.id) }); }} />}
      {aperta && <Dettaglio id={aperta} onClose={() => setSp({})} onChanged={ricarica} />}
    </div>
  );
}

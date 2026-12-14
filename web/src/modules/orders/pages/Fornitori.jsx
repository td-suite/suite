import React, { useState } from 'react';
import { api } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Modal, Field, Icon, useToast, ErrorBox } from '../components/ui.jsx';
import { euro } from '../components/amazon.jsx';

// v0.99.76 · Fornitori (CEO, 14/12/2026): anagrafica unica dei fornitori e degli operatori logistici. Silva e Amazon Business sono
// collegati via API (il collegamento si governa in Amministrazione › Connettori); gli altri ricevono gli ordini per email.
const CANALE = { SILVA_API: ['API Silva', 'teal'], AMAZON_API: ['API Amazon Business', 'teal'], EMAIL: ['Email', 'grey'] };
const NUOVO = { name: '', vat_number: '', email: '', phone: '', contact: '', lead_time_days: '', min_order: '', payment_terms: '', notes: '', active: true };

// Listino del fornitore: codice del fornitore, prezzo a confezione, tempi e minimo d'ordine per articolo. Il prezzo del fornitore
// preferito diventa il prezzo dell'articolo (resta nello storico dei prezzi).
function Listino({ id, onClose }) {
  const toast = useToast();
  const { data, reload } = useApi(`/ciclo/listino/${id}`, [id]);
  const [mod, setMod] = useState({});
  const [q, setQ] = useState('');
  const [err, setErr] = useState(null);
  const art = useApi(q.trim().length > 1 ? `/ciclo/articoli-acquistabili?q=${encodeURIComponent(q)}` : null, [q]);
  const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));
  const salva = async (r, extra = {}) => { setErr(null); try { const m = { ...r, ...(mod[r.article_id] || {}), ...extra }; await api.put(`/ciclo/listino/${id}`, { article_id: r.article_id, supplier_code: m.supplier_code || null, price: num(m.price), lead_time_days: num(m.lead_time_days), min_qty: num(m.min_qty), preferred: m.preferred !== false }); toast('Listino aggiornato'); setMod(({ [r.article_id]: _, ...resto }) => resto); reload(); } catch (e) { setErr(e); } };
  const togli = async (r) => { if (!window.confirm(`Togliere ${r.name} dal listino?`)) return; try { await api.del(`/ciclo/listino/${id}/${r.article_id}`); reload(); } catch (e) { setErr(e); } };
  if (!data) return <Modal wide title="Listino" onClose={onClose}><Loading /></Modal>;
  const api_ = data.channel !== 'EMAIL';
  return (
    <Modal wide title={`${data.name} · listino`} onClose={onClose} footer={<button className="btn ghost" onClick={onClose}>Chiudi</button>}>
      <ErrorBox error={err} />
      {data.role === 'OPERATORE_LOGISTICO' ? <Empty>Operatore logistico: custodisce e consegna gli articoli del Magazzino Esterno, non ne è il fornitore. Non ha un listino.</Empty> : (<>
        {!api_ && <Field label="Aggiungi un articolo al listino"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome o codice (Magazzino Laboratorio e Magazzino TD)" /></Field>}
        {q.trim().length > 1 && <div className="small" style={{ margin: '4px 0 10px' }}>{(art.data || []).filter((a) => !data.righe.some((r) => r.article_id === a.id)).slice(0, 8).map((a) => <div key={a.id}><a href="#" onClick={(e) => { e.preventDefault(); salva({ article_id: a.id, supplier_code: a.supplier_code, price: a.unit_price, preferred: true }); setQ(''); }}>+ {a.name}</a> <span className="muted mono">{a.supplier_code || a.code}</span>{a.fornitore ? ` · oggi ${a.fornitore}` : ''}</div>)}</div>}
        {!data.righe.length ? <Empty>Nessun articolo a listino</Empty> : (
          <div className="table-wrap" style={{ maxHeight: '58vh', overflowY: 'auto' }}><table className="t">
            <thead><tr><th>Articolo</th><th>Codice del fornitore</th><th className="num">Prezzo a confezione</th><th className="num">Consegna (giorni)</th><th className="num">Minimo d'ordine</th><th>Preferito</th><th /></tr></thead>
            <tbody>{data.righe.map((r) => { const m = { ...r, ...(mod[r.article_id] || {}) }; const set = (c, v) => setMod({ ...mod, [r.article_id]: { ...(mod[r.article_id] || {}), [c]: v } }); return (
              <tr key={r.article_id} style={r.active ? null : { opacity: 0.55 }}><td><span className="strong">{r.name}</span><div className="small muted mono">{r.code} · {r.pack_label}</div></td>
                <td><input style={{ width: 120 }} className="mono" aria-label={`Codice del fornitore di ${r.name}`} value={m.supplier_code ?? ''} onChange={(e) => set('supplier_code', e.target.value)} /></td>
                <td className="num"><input inputMode="decimal" style={{ width: 96, textAlign: 'right' }} aria-label={`Prezzo di ${r.name}`} value={m.price ?? ''} onChange={(e) => set('price', e.target.value)} /></td>
                <td className="num"><input type="number" min="0" style={{ width: 70, textAlign: 'right' }} aria-label={`Giorni di consegna di ${r.name}`} value={m.lead_time_days ?? ''} onChange={(e) => set('lead_time_days', e.target.value)} /></td>
                <td className="num"><input type="number" min="1" style={{ width: 70, textAlign: 'right' }} aria-label={`Minimo d'ordine di ${r.name}`} value={m.min_qty ?? ''} onChange={(e) => set('min_qty', e.target.value)} /></td>
                <td>{r.preferred ? <Badge tone="green">preferito</Badge> : <button className="btn sm ghost" onClick={() => salva(r, { preferred: true })}>Rendi preferito</button>}</td>
                <td className="num">{mod[r.article_id] && <button className="btn sm" onClick={() => salva(r)}>Salva</button>} {!api_ && <button className="iconbtn" title="Togli dal listino" aria-label={`Togli ${r.name} dal listino`} onClick={() => togli(r)}><Icon name="trash" size={16} /></button>}</td></tr>); })}</tbody>
          </table></div>)}
        <p className="small muted" style={{ marginBottom: 0 }}>Prezzi IVA esclusa. Il prezzo del fornitore preferito diventa il prezzo dell'articolo e resta nello storico dei prezzi.</p>
      </>)}
    </Modal>
  );
}

export default function Fornitori() {
  const toast = useToast();
  const { data, reload } = useApi('/unico/fornitori');
  const [f, setF] = useState(null);
  const [aperto, setAperto] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  if (!data) return <div className="page"><Loading /></div>;
  const salva = async () => {
    setBusy(true); setErr(null);
    try {
      const { id, code, role, channel, articoli, senza_prezzo, ordini_12_mesi, created_at, updated_at, ...c } = f;
      for (const k of ['lead_time_days', 'min_order']) c[k] = c[k] === '' || c[k] == null ? null : Number(String(c[k]).replace(',', '.'));
      if (id) await api.put(`/unico/fornitori/${id}`, c); else await api.post('/unico/fornitori', c);
      toast(id ? 'Fornitore aggiornato' : 'Fornitore creato'); setF(null); reload();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const righe = data.filter((x) => `${x.name} ${x.code} ${x.vat_number || ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Fornitori</h1><div className="sub">Anagrafica unica: chi fornisce gli articoli e come parte l'ordine</div></div>
        <div className="row"><button className="btn" onClick={() => { setErr(null); setF({ ...NUOVO }); }}><Icon name="plus" size={16} />Nuovo fornitore</button></div>
      </div>
      <div className="filters"><Field label="Cerca" style={{ minWidth: 280 }}><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, codice, partita IVA" /></Field></div>
      <Card flush>{!righe.length ? <Empty>Nessun fornitore</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Fornitore</th><th>Ordini via</th><th>Contatto</th><th className="num">Articoli</th><th className="num">Senza prezzo</th><th className="num">Consegna (giorni)</th><th className="num">Ordini in 12 mesi</th><th /></tr></thead>
          <tbody>{righe.map((x) => (
            <tr key={x.id} className="click" style={x.active ? null : { opacity: 0.55 }} onClick={() => setAperto(x.id)}>
              <td><span className="strong">{x.name}</span><div className="small muted mono">{x.code}{x.role === 'OPERATORE_LOGISTICO' ? ' · operatore logistico' : ''}{x.vat_number ? ` · P. IVA ${x.vat_number}` : ''}</div></td>
              <td><Badge tone={CANALE[x.channel][1]}>{CANALE[x.channel][0]}</Badge></td><td className="small">{[x.contact, x.email, x.phone].filter(Boolean).join(' · ') || <span className="faint">da completare</span>}</td>
              <td className="num">{x.articoli || '–'}</td><td className="num">{x.senza_prezzo ? <Badge tone="amber">{x.senza_prezzo}</Badge> : '–'}</td><td className="num">{x.lead_time_days ?? '–'}</td><td className="num">{x.ordini_12_mesi ?? '–'}</td>
              <td className="num"><button className="iconbtn" title="Modifica" aria-label={`Modifica ${x.name}`} onClick={(e) => { e.stopPropagation(); setErr(null); setF({ ...NUOVO, ...Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v ?? ''])), active: x.active }); }}><Icon name="edit" size={16} /></button></td>
            </tr>))}</tbody>
        </table></div>)}
      </Card>
      {f && (
        <Modal wide title={f.id ? `Modifica ${f.name}` : 'Nuovo fornitore'} onClose={() => setF(null)} footer={<><button className="btn ghost" onClick={() => setF(null)}>Annulla</button><button className="btn" disabled={busy} onClick={salva}>Salva</button></>}>
          <ErrorBox error={err} />
          {f.channel && f.channel !== 'EMAIL' && <p className="small muted" style={{ marginTop: 0 }}>Collegato via {CANALE[f.channel][0]}: il collegamento si governa in Amministrazione › Connettori. Qui si tengono i dati di anagrafica.</p>}
          <div className="form-grid">
            <Field label="Ragione sociale"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Partita IVA"><input value={f.vat_number} onChange={(e) => setF({ ...f, vat_number: e.target.value })} /></Field>
            <Field label="Referente"><input value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field>
            <Field label="Email per gli ordini"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Telefono"><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="Tempo di consegna (giorni)"><input type="number" min="0" value={f.lead_time_days} onChange={(e) => setF({ ...f, lead_time_days: e.target.value })} /></Field>
            <Field label="Ordine minimo (euro)"><input inputMode="decimal" value={f.min_order} onChange={(e) => setF({ ...f, min_order: e.target.value })} /></Field>
            <Field label="Condizioni di pagamento"><input value={f.payment_terms} onChange={(e) => setF({ ...f, payment_terms: e.target.value })} /></Field>
          </div>
          <Field label="Note"><textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          {f.id && (!f.channel || f.channel === 'EMAIL') && <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={Boolean(f.active)} onChange={(e) => setF({ ...f, active: e.target.checked })} />Attivo</label>}
        </Modal>
      )}
      {aperto && <Listino id={aperto} onClose={() => { setAperto(null); reload(); }} />}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { api, API_BASE } from '../api.js';
import { useApi, Loading, Card, Badge, Field, Icon, useToast, ErrorBox } from '../components/ui.jsx';
import { itDate, itDateTime } from '../format.js';

// v0.99.62 · Ordine mensile del laboratorio (CEO, 05/12/2026).
// Il laboratorio conta il Magazzino Laboratorio; la Suite calcola consumo, scorta obiettivo (consumo medio × 1,5) e quantità da
// ordinare; il COO corregge se serve e approva; all'approvazione XLSX e PDF partono a Procurement e Finance.
// Attenzione: tutti gli hook stanno prima di ogni return (errore React 310 della v0.99.60).
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const meseTxt = (m) => (m ? `${MESI[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : '');
const eur = (v) => (v == null ? '–' : Number(v).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' }));
const num = (v, d = 0) => Number(v || 0).toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const STATO = { DA_APPROVARE: ['Da approvare', 'amber'], APPROVATO: ['Approvato', 'green'], ANNULLATO: ['Annullato', 'grey'] };
const SEZ = { COLD: 'Cold Room', WARM: 'Warm Room' };

export default function OrdineLab() {
  const toast = useToast();
  const { data, error, reload } = useApi('/lab-ordine');
  const [scheda, setScheda] = useState('ORDINI');
  const [aperto, setAperto] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const schede = [['ORDINI', 'Ordini del laboratorio'], ...(data.conta ? [['CONTA', 'Giacenza del mese']] : []), ...(data.impostazioni ? [['IMP', 'Impostazioni']] : [])];
  return (
    <div className="page">
      <div className="page-head"><div><h1>Ordine del laboratorio</h1>
        <p className="muted">Il laboratorio conta il Magazzino Laboratorio. La Suite calcola il consumo, la scorta obiettivo (consumo medio mensile × {String(data.impostazioni?.fattore || '1,5').replace('.', ',')}) e la quantità da ordinare. Il COO approva: solo allora XLSX e PDF partono a Procurement e Finance.</p></div></div>
      <div className="tabs" role="tablist">{schede.map(([k, l]) => <button key={k} role="tab" className={scheda === k ? 'on' : ''} onClick={() => { setScheda(k); setAperto(null); }}>{l}</button>)}</div>
      {scheda === 'ORDINI' && (aperto ? <Dettaglio id={aperto} puoApprovare={data.approva} puoCorreggere={data.approva || Boolean(data.impostazioni)} indietro={() => { setAperto(null); reload(); }} />
        : <Elenco ordini={data.ordini} apri={setAperto} conta={data.conta} vaiConta={() => setScheda('CONTA')} />)}
      {scheda === 'CONTA' && <Conta fatto={(id) => { toast('Giacenza confermata: ordine pronto per l\'approvazione'); reload(); setScheda('ORDINI'); setAperto(id); }} />}
      {scheda === 'IMP' && data.impostazioni && <Impostazioni v={data.impostazioni} salvato={reload} />}
    </div>
  );
}

function Elenco({ ordini, apri, conta, vaiConta }) {
  return (
    <Card title="Ordini" flush>
      {!ordini.length ? <div className="empty"><p className="muted">Nessun ordine. {conta ? 'Si parte dalla giacenza del mese.' : 'Il primo nasce quando il laboratorio conferma la giacenza del mese.'}</p>{conta && <button className="btn" onClick={vaiConta}>Fai la giacenza del mese</button>}</div> : (
        <div className="table-wrap"><table className="t"><thead><tr><th>Mese</th><th>Giacenza del</th><th>Stato</th><th className="num">Articoli</th><th className="num">Confezioni</th><th className="num">Importo</th><th>Approvato da</th><th>Inviato</th><th /></tr></thead><tbody>
          {ordini.map((o) => <tr key={o.id}><td className="strong">{meseTxt(o.month)}</td><td>{itDate(o.count_date)}</td><td><Badge tone={STATO[o.status][1]}>{STATO[o.status][0]}</Badge></td><td className="num">{num(o.articoli)}</td><td className="num">{num(o.confezioni)}</td><td className="num">{eur(o.importo)}</td>
            <td className="small">{o.approved_by_name || ''}{o.approved_at ? <div className="muted">{itDateTime(o.approved_at)}</div> : null}</td><td className="small">{o.sent_at ? itDateTime(o.sent_at) : o.status === 'APPROVATO' ? <span style={{ color: '#B3261E' }}>non inviato</span> : ''}</td>
            <td className="num"><button className="btn sm ghost" onClick={() => apri(o.id)}>Apri</button></td></tr>)}
        </tbody></table></div>)}
    </Card>
  );
}

function Dettaglio({ id, puoApprovare, puoCorreggere, indietro }) {
  const toast = useToast();
  const { data: o, error, reload } = useApi(`/lab-ordine/${id}`, [id]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null); const [soloOrdine, setSoloOrdine] = useState(true); const [cerca, setCerca] = useState('');
  const righe = useMemo(() => { if (!o) return []; const t = cerca.trim().toLowerCase(); return o.righe.filter((x) => (!soloOrdine || x.qty > 0 || x.qty_proposed > 0) && (!t || `${x.supplier_code} ${x.name} ${x.supplier || ''}`.toLowerCase().includes(t))); }, [o, soloOrdine, cerca]);
  if (error) return <ErrorBox error={error} />;
  if (!o) return <Loading />;
  const aperto = o.status === 'DA_APPROVARE';
  const fai = async (f, ok) => { setErr(null); setBusy(true); try { const r = await f(); if (ok) toast(ok(r)); await reload(); return r; } catch (e) { setErr(e); return null; } finally { setBusy(false); } };
  const setQty = (l, v) => { const q = Math.max(0, Math.round(Number(v) || 0)); if (q !== l.qty) fai(() => api.put(`/lab-ordine/${id}/righe/${l.id}`, { qty: q })); };
  const approva = () => { if (!window.confirm(`Approvare l'ordine di ${meseTxt(o.month)}? ${o.totali.articoli} articoli, ${num(o.totali.confezioni)} confezioni, ${eur(o.totali.importo)} + IVA. Dopo l'approvazione non si modifica più e parte per email a Procurement e Finance.`)) return;
    fai(() => api.post(`/lab-ordine/${id}/approva`, {}), (r) => (r.mail === 'INVIATA' ? `Ordine approvato e inviato a ${r.destinatari}` : `Ordine approvato. Email non inviata (${r.error || r.mail}): riprova con "Invia di nuovo"`)); };
  const annulla = () => { if (!window.confirm('Annullare l\'ordine? Le rettifiche della giacenza del mese vengono tolte e la giacenza torna quella di prima della conta.')) return; fai(() => api.post(`/lab-ordine/${id}/annulla`, {}), () => 'Ordine annullato'); };
  return (
    <div>
      <div className="row" style={{ marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
        <button className="btn ghost" onClick={indietro}><Icon name="back" />Tutti gli ordini</button>
        <a className="btn ghost" href={`${API_BASE}/lab-ordine/${id}/ordine.xlsx`}>XLSX</a>
        <a className="btn ghost" href={`${API_BASE}/lab-ordine/${id}/ordine.pdf`} target="_blank" rel="noopener noreferrer">PDF</a>
        {aperto && puoCorreggere && <button className="btn ghost" disabled={busy} onClick={annulla}>Annulla ordine</button>}
        {aperto && puoApprovare && <button className="btn" disabled={busy} onClick={approva}><Icon name="check" />Approva e invia</button>}
        {o.status === 'APPROVATO' && puoCorreggere && <button className="btn ghost" disabled={busy} onClick={() => fai(() => api.post(`/lab-ordine/${id}/invia`, {}), (r) => (r.mail === 'INVIATA' ? `Inviato a ${r.destinatari}` : `Non inviato: ${r.error || r.mail}`))}>Invia di nuovo</button>}
      </div>
      {err && <ErrorBox error={err} />}
      <Card title={`Ordine di ${meseTxt(o.month)}`} actions={<Badge tone={STATO[o.status][1]}>{STATO[o.status][0]}</Badge>}>
        <p className="small muted">Giacenza del {itDate(o.count_date)}, contata da {o.counted_by_name || 'n.d.'}. Consumo dal {itDate(o.period_from)} ({o.days} giorni), riportato a 30 giorni. Scorta obiettivo = consumo medio mensile × {String(o.factor).replace('.', ',')}.
          {o.status === 'APPROVATO' && <> Approvato da <b>{o.approved_by_name}</b> il {itDateTime(o.approved_at)}. {o.sent_at ? `Inviato a ${o.sent_to} il ${itDateTime(o.sent_at)}.` : <b style={{ color: '#B3261E' }}>Email non inviata.</b>}</>}
          {aperto && !puoApprovare && <> In attesa dell'approvazione del COO.</>}</p>
        <div className="row" style={{ gap: 24, flexWrap: 'wrap' }}><div><div className="small muted">Articoli da ordinare</div><b style={{ fontSize: 20 }}>{num(o.totali.articoli)}</b></div><div><div className="small muted">Confezioni</div><b style={{ fontSize: 20 }}>{num(o.totali.confezioni)}</b></div>
          <div><div className="small muted">Importo (IVA esclusa)</div><b style={{ fontSize: 20 }}>{eur(o.totali.importo)}</b></div><div><div className="small muted">Fornitori</div><b style={{ fontSize: 20 }}>{num(o.totali.fornitori)}</b></div>
          {o.totali.senza_prezzo > 0 && <div><div className="small muted">Senza prezzo</div><b style={{ fontSize: 20, color: '#8A5A00' }}>{num(o.totali.senza_prezzo)}</b></div>}</div>
      </Card>
      <Card title="Righe" className="mt" flush actions={<div className="row" style={{ gap: 10 }}><input placeholder="Cerca codice, articolo, fornitore" value={cerca} onChange={(e) => setCerca(e.target.value)} style={{ width: 240 }} /><label className="small"><input type="checkbox" checked={soloOrdine} onChange={(e) => setSoloOrdine(e.target.checked)} /> solo da ordinare</label></div>}>
        <div className="table-wrap"><table className="t"><thead><tr><th>Fornitore</th><th>Codice</th><th>Articolo</th><th>Sezione</th><th className="num">Giacenza</th><th className="num">Consumo medio/mese</th><th className="num">Scorta obiettivo</th><th className="num">Proposta</th><th className="num">Da ordinare</th><th className="num">Importo</th></tr></thead><tbody>
          {righe.map((x) => <tr key={x.id}><td className="small">{x.supplier || <span className="muted">non indicato</span>}</td><td className="mono small">{x.supplier_code}</td><td className="strong">{x.name}</td><td className="small">{SEZ[x.lab_section]}</td>
            <td className="num">{num(x.stock)}{x.stock !== x.stock_before && <div className="small muted">era {num(x.stock_before)}</div>}</td><td className="num">{num(x.avg_consumption, 1)}{x.months_used > 1 && <div className="small muted">{x.months_used} mesi</div>}</td><td className="num">{num(x.target)}</td><td className="num muted">{num(x.qty_proposed)}</td>
            <td className="num">{aperto && puoCorreggere ? <input type="number" min="0" defaultValue={x.qty} key={`${x.id}-${x.qty}`} disabled={busy} onBlur={(e) => setQty(x, e.target.value)} style={{ width: 70, textAlign: 'right' }} /> : <b>{num(x.qty)}</b>}</td><td className="num">{x.qty > 0 ? (x.unit_price == null ? <span className="muted">prezzo n.d.</span> : eur(x.importo)) : ''}</td></tr>)}
          {!righe.length && <tr><td colSpan={10} className="empty">{o.righe.length ? 'Nessuna riga con questi filtri. Le giacenze coprono la scorta obiettivo: togli "solo da ordinare" per vedere il prospetto.' : 'Nessuna riga.'}</td></tr>}
        </tbody></table></div>
      </Card>
    </div>
  );
}

function Conta({ fatto }) {
  const [mese, setMese] = useState(oggi().slice(0, 7)); const [data, setData] = useState(oggi()); const [qty, setQty] = useState({}); const [cerca, setCerca] = useState(''); const [sez, setSez] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null); const [nota, setNota] = useState('');
  const d = useApi(`/lab-ordine/conta?mese=${mese}`, [mese]);
  const righe = useMemo(() => { if (!d.data) return []; const t = cerca.trim().toLowerCase(); return d.data.articoli.filter((a) => (!sez || a.lab_section === sez) && (!t || `${a.supplier_code} ${a.name} ${a.supplier || ''}`.toLowerCase().includes(t))); }, [d.data, cerca, sez]);
  const cambiate = useMemo(() => (d.data ? d.data.articoli.filter((a) => qty[a.id] !== undefined && qty[a.id] !== '' && Number(qty[a.id]) !== a.giacenza) : []), [d.data, qty]);
  if (d.error) return <ErrorBox error={d.error} />;
  if (!d.data) return <Loading />;
  const conferma = async () => {
    if (!window.confirm(`Confermare la giacenza di ${meseTxt(mese)} al ${itDate(data)}? ${cambiate.length} articoli con giacenza diversa da quella a sistema verranno rettificati; gli altri restano come sono. La Suite prepara l'ordine da far approvare.`)) return;
    setErr(null); setBusy(true);
    try { const r = await api.post('/lab-ordine/conta', { month: mese, count_date: data, note: nota || null, righe: cambiate.map((a) => ({ article_id: a.id, qty: Number(qty[a.id]) })) }); fatto(r.id); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <div>
      {err && <ErrorBox error={err} />}
      <Card title="Giacenza del mese">
        <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="Mese"><input type="month" value={mese} onChange={(e) => { setMese(e.target.value); setQty({}); }} /></Field>
          <Field label="Data della conta"><input type="date" value={data} onChange={(e) => setData(e.target.value)} /></Field>
          <Field label="Nota"><input value={nota} onChange={(e) => setNota(e.target.value)} style={{ width: 280 }} /></Field>
          <button className="btn" disabled={busy || Boolean(d.data.esistente)} onClick={conferma}>{busy ? 'Registro…' : 'Conferma la giacenza e prepara l\'ordine'}</button>
        </div>
        {d.data.esistente ? <p style={{ color: '#8A5A00' }}>La giacenza di {meseTxt(mese)} è già stata confermata il {itDate(d.data.esistente.count_date)}. Per rifarla, annulla l'ordine del mese (se non è ancora approvato).</p>
          : <p className="small muted">Scrivi la quantità contata solo dove è diversa da quella a sistema: le righe lasciate vuote valgono come confermate. Periodo di consumo: dal {d.data.periodo_da ? itDate(d.data.periodo_da) : 'n.d.'} alla data della conta. Righe modificate: <b>{cambiate.length}</b>.</p>}
      </Card>
      <Card title={`Articoli (${righe.length})`} className="mt" flush actions={<div className="row" style={{ gap: 8 }}><select value={sez} onChange={(e) => setSez(e.target.value)}><option value="">Tutte le sezioni</option><option value="COLD">Cold Room</option><option value="WARM">Warm Room</option></select><input placeholder="Cerca codice, articolo, fornitore" value={cerca} onChange={(e) => setCerca(e.target.value)} style={{ width: 240 }} /></div>}>
        <div className="table-wrap" style={{ maxHeight: '62vh', overflow: 'auto' }}><table className="t"><thead><tr><th>Sezione</th><th>Fornitore</th><th>Codice</th><th>Articolo</th><th className="num">A sistema</th><th className="num">Contata</th></tr></thead><tbody>
          {righe.map((a) => { const v = qty[a.id]; const diverso = v !== undefined && v !== '' && Number(v) !== a.giacenza;
            return <tr key={a.id} style={diverso ? { background: '#FFFAE3' } : undefined}><td className="small">{SEZ[a.lab_section]}</td><td className="small">{a.supplier || ''}</td><td className="mono small">{a.supplier_code}</td><td className="strong">{a.name}</td><td className="num">{num(a.giacenza)}</td>
              <td className="num"><input type="number" min="0" value={v ?? ''} placeholder={String(a.giacenza)} disabled={Boolean(d.data.esistente)} onChange={(e) => setQty((x) => ({ ...x, [a.id]: e.target.value }))} style={{ width: 80, textAlign: 'right' }} /></td></tr>; })}
        </tbody></table></div>
      </Card>
    </div>
  );
}

function Impostazioni({ v, salvato }) {
  const toast = useToast();
  const [f, setF] = useState({ destinatari: v.destinatari || '', approvatori: v.approvatori || '', fattore: v.fattore || '1.5' }); const [err, setErr] = useState(null);
  const salva = async () => { setErr(null); try { await api.put('/lab-ordine/impostazioni', { ...f, fattore: Number(String(f.fattore).replace(',', '.')) }); toast('Impostazioni salvate'); salvato(); } catch (e) { setErr(e); } };
  return (
    <Card title="Impostazioni dell'ordine mensile">
      {err && <ErrorBox error={err} />}
      <Field label="Destinatari dell'ordine approvato (Procurement e Finance, indirizzi separati da virgola)"><input value={f.destinatari} onChange={(e) => setF({ ...f, destinatari: e.target.value })} style={{ width: 560 }} /></Field>
      <Field label="Chi approva (email del COO; più indirizzi separati da virgola). I super amministratori possono sempre approvare"><input value={f.approvatori} onChange={(e) => setF({ ...f, approvatori: e.target.value })} style={{ width: 560 }} /></Field>
      <Field label="Moltiplicatore del consumo per la scorta obiettivo"><input value={f.fattore} onChange={(e) => setF({ ...f, fattore: e.target.value })} style={{ width: 90 }} /></Field>
      <button className="btn" onClick={salva}>Salva</button>
      <p className="small muted" style={{ marginTop: 10 }}>Chi approva deve avere accesso a Ordini e Magazzino. Le impostazioni le cambia solo il super amministratore.</p>
    </Card>
  );
}

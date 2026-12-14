import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Modal, Field, Icon, Kpi, useToast, ErrorBox } from '../components/ui.jsx';
import { itDate, itDateTime, today } from '../format.js';
import { euro } from '../components/amazon.jsx';

// v0.99.78 · Indagini di mercato (CEO, 14/12/2026): per un articolo o un insieme di articoli. Prezzo attuale, cosa c'è su Amazon
// Business e su Google, offerte dei fornitori attuali e di mercato invitati per email con un collegamento personale; l'offerta scelta
// diventa il listino del fornitore preferito e il prezzo dell'articolo.
const STATO = { BOZZA: ['Bozza', 'grey'], APERTA: ['Aperta · in attesa delle offerte', 'blue'], CHIUSA: ['Chiusa', 'green'], ANNULLATA: ['Annullata', 'grey'] };

function Nuova({ onClose, onCreated }) {
  const [f, setF] = useState({ title: '', deadline: '', notes: '' });
  const [q, setQ] = useState('');
  const [righe, setRighe] = useState([]);
  const [err, setErr] = useState(null);
  const art = useApi(q.trim().length > 1 ? `/documenti/indagini/articoli?q=${encodeURIComponent(q)}` : null, [q]);
  const crea = async () => { setErr(null); try { const s = await api.post('/documenti/indagini', { title: f.title || (righe.length === 1 ? righe[0].name : 'Indagine di mercato'), deadline: f.deadline || null, notes: f.notes || null, articoli: righe.map((r) => ({ article_id: r.id, qty_year: r.qty_year ? Number(r.qty_year) : null })) }); onCreated(s); } catch (e) { setErr(e); } };
  return (
    <Modal wide title="Nuova indagine di mercato" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" disabled={!righe.length} onClick={crea}>Crea l'indagine</button></>}>
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Titolo" help="Lo leggono i fornitori"><input value={f.title} placeholder={righe.length === 1 ? righe[0].name : ''} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Offerte entro il"><input type="date" min={today()} value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></Field>
        <Field label="Note per i fornitori"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <Field label="Aggiungi un articolo" help="Uno solo o più di uno"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, codice, ASIN" /></Field>
      </div>
      {q.trim().length > 1 && <div className="small" style={{ margin: '6px 0 10px' }}>{(art.data || []).filter((a) => !righe.some((r) => r.id === a.id)).slice(0, 8).map((a) => <div key={a.id}><a href="#" onClick={(e) => { e.preventDefault(); setRighe([...righe, { ...a, qty_year: '' }]); setQ(''); }}>+ {a.name}</a> <span className="muted mono">{a.code}</span>{a.fornitore ? ` · oggi ${a.fornitore}` : ''}{a.unit_price != null ? ` a ${euro(a.unit_price)}` : ''}</div>)}</div>}
      {righe.length > 0 && <div className="table-wrap"><table className="t"><thead><tr><th>Articolo</th><th>Fornitore attuale</th><th className="num">Prezzo attuale</th><th className="num">Fabbisogno annuo (confezioni)</th><th /></tr></thead>
        <tbody>{righe.map((r, i) => <tr key={r.id}><td><span className="strong">{r.name}</span><div className="small muted">{r.pack_label}</div></td><td className="small">{r.fornitore || '–'}</td><td className="num">{r.unit_price != null ? euro(r.unit_price) : '–'}</td>
          <td className="num"><input type="number" min="1" style={{ width: 110, textAlign: 'right' }} aria-label={`Fabbisogno annuo di ${r.name}`} value={r.qty_year} onChange={(e) => setRighe(righe.map((x, j) => (j === i ? { ...x, qty_year: e.target.value } : x)))} /></td><td className="num"><button className="iconbtn" aria-label={`Togli ${r.name}`} onClick={() => setRighe(righe.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></button></td></tr>)}</tbody></table></div>}
    </Modal>
  );
}

function Dettaglio({ id, onClose, onChanged }) {
  const toast = useToast();
  const { data: d, reload } = useApi(`/documenti/indagini/${id}`, [id]);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [nuovo, setNuovo] = useState({ name: '', email: '' });
  const fai = async (fn, msg) => { setBusy(true); setErr(null); try { const r = await fn(); if (msg) toast(typeof msg === 'function' ? msg(r) : msg); reload(); onChanged(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  if (!d) return <Modal wide title="Indagine di mercato" onClose={onClose}><Loading /></Modal>;
  const viva = ['BOZZA', 'APERTA'].includes(d.status); const [l, t] = STATO[d.status];
  const daInviare = d.invites.filter((v) => !v.sent_at || v.sent_status !== 'INVIATA').length; const senzaRisposta = d.invites.filter((v) => v.sent_at && !v.answered_at && !v.declined_at).length;
  return (
    <Modal wide title={`${d.number} · ${d.title}`} onClose={onClose} footer={<>
      {viva && <button className="btn ghost" disabled={busy} onClick={() => fai(() => api.post(`/documenti/indagini/${d.id}/ricerca`), (r) => `Ricerca fatta su ${r.articoli} articoli. Amazon: ${r.amazon}. Google: ${r.google}`)}>Cerca su Amazon e Google</button>}
      {viva && senzaRisposta > 0 && <button className="btn ghost" disabled={busy} onClick={() => { if (window.confirm(`Inviare un promemoria ai ${senzaRisposta} fornitori che non hanno risposto? Riceveranno un collegamento nuovo.`)) fai(() => api.post(`/documenti/indagini/${d.id}/invia`, { sollecito: true }), (r) => `${r.inviati} promemoria inviati${r.non_partiti ? `, ${r.non_partiti} non partiti` : ''}`); }}>Promemoria ({senzaRisposta})</button>}
      {viva && <button className="btn ghost" disabled={busy} onClick={() => { if (window.confirm('Chiudere l\'indagine? I fornitori non potranno più inviare offerte.')) fai(() => api.post(`/documenti/indagini/${d.id}/chiudi`), 'Indagine chiusa'); }}>Chiudi</button>}
      {viva && daInviare > 0 && <button className="btn" disabled={busy} onClick={() => { if (window.confirm(`Inviare l'invito a ${daInviare} fornitori dalla casella degli ordini? Riceveranno un collegamento personale alla pagina di offerta.`)) fai(() => api.post(`/documenti/indagini/${d.id}/invia`), (r) => (r.non_partiti ? `${r.inviati} inviti partiti, ${r.non_partiti} non partiti: controlla la casella mittente` : `${r.inviati} inviti partiti`)); }}>Invia gli inviti ({daInviare})</button>}
    </>}>
      <ErrorBox error={err} />
      <div className="row" style={{ gap: 12, marginBottom: 12 }}><Badge tone={t}>{l}</Badge><span className="small muted">{d.deadline ? `offerte entro il ${itDate(d.deadline)} · ` : ''}{d.invitati} invitati, {d.risposte} risposte{d.risparmio_annuo_possibile > 0 ? ` · risparmio possibile sul fabbisogno annuo ${euro(d.risparmio_annuo_possibile)}` : ''}</span></div>
      {d.items.map((i) => { const c = i.confronto; const w = i.web || {}; return (
        <Card key={i.id} title={i.name} className="mt" actions={<span className="small muted">oggi {i.current_price != null ? euro(i.current_price) : 'senza prezzo'}{i.current_supplier ? ` da ${i.current_supplier}` : ''}{i.qty_year ? ` · ${i.qty_year} conf. l'anno` : ''}</span>}>
          {!c.classifica.length ? <div className="small muted">Nessuna offerta ricevuta</div> : (
            <div className="table-wrap"><table className="t"><thead><tr><th>Fornitore</th><th className="num">Prezzo a confezione</th><th className="num">Rispetto a oggi</th><th>Codice e confezione</th><th className="num">Consegna (giorni)</th><th className="num">Minimo</th><th /></tr></thead>
              <tbody>{c.classifica.map((o, k) => { const delta = i.current_price != null ? o.price - i.current_price : null; return (
                <tr key={o.id}><td><span className="strong">{o.fornitore}</span> {k === 0 && <Badge tone="green">migliore</Badge>} {o.origin === 'MERCATO' && <Badge tone="blue">nuovo</Badge>}{o.note && <div className="small muted">{o.note}</div>}</td><td className="num strong">{euro(o.price)}</td>
                  <td className="num">{delta == null ? '–' : <Badge tone={delta < 0 ? 'green' : delta > 0 ? 'red' : 'grey'}>{delta > 0 ? '+' : ''}{euro(delta)}{i.current_price > 0 ? ` (${Math.round((delta / i.current_price) * 100)}%)` : ''}</Badge>}</td>
                  <td className="small">{[o.supplier_code, o.pack_label].filter(Boolean).join(' · ') || '–'}</td><td className="num">{o.lead_time_days ?? '–'}</td><td className="num">{o.min_qty ?? '–'}</td>
                  <td className="num">{o.adopted_at ? <Badge tone="green">adottata</Badge> : <button className="btn sm" disabled={busy} onClick={() => { if (window.confirm(`Adottare l'offerta di ${o.fornitore} per ${i.name}? Diventa il fornitore preferito e il prezzo dell'articolo passa a ${euro(o.price)}.`)) fai(() => api.post(`/documenti/indagini/offerte/${o.id}/adotta`), (r) => `${r.fornitore} è il fornitore preferito di ${r.articolo}: prezzo ${euro(r.prezzo)}`); }}>Adotta</button>}</td></tr>); })}</tbody></table></div>)}
          {c.risparmio_annuo > 0 && <div className="small" style={{ marginTop: 6 }}>Con l'offerta migliore: {euro(c.risparmio_unitario)} in meno a confezione ({c.risparmio_pct}%), {euro(c.risparmio_annuo)} l'anno.</div>}
          <div className="small" style={{ marginTop: 8 }}>
            <div><span className="strong">Amazon Business:</span> {!i.web ? 'ricerca non ancora fatta' : w.amazon?.disponibile ? (w.amazon.prodotti.length ? w.amazon.prodotti.slice(0, 3).map((p, k) => <span key={k}>{k > 0 ? ' · ' : ''}<a href={p.url} target="_blank" rel="noreferrer">{String(p.titolo || p.asin).slice(0, 60)}</a> {p.price != null ? euro(p.price) : ''}{p.in_offerta ? <> <Badge tone="green">in offerta{p.risparmio_pct ? ` −${p.risparmio_pct}%` : ''}</Badge></> : null}</span>) : 'nessun prodotto trovato') : <>lettura non disponibile ({w.amazon?.motivo}) · <a href={w.amazon?.cerca_a_mano} target="_blank" rel="noreferrer">cerca sul sito</a></>}{c.amazon_piu_basso && <> <Badge tone="amber">più basso delle offerte</Badge></>}</div>
            <div><span className="strong">Google:</span> {!i.web ? 'ricerca non ancora fatta' : w.google?.disponibile ? (w.google.risultati.length ? w.google.risultati.slice(0, 4).map((g, k) => <span key={k}>{k > 0 ? ' · ' : ''}<a href={g.link} target="_blank" rel="noreferrer">{g.dominio}</a>{g.prezzi?.length ? ` (nel testo: ${g.prezzi.map((p) => euro(p)).join(', ')})` : ''}</span>) : 'nessun risultato') : <>ricerca automatica non disponibile ({w.google?.motivo}) · <a href={w.google?.cerca_a_mano} target="_blank" rel="noreferrer">cerca su Google</a></>}{i.web_at ? <span className="muted"> · {itDateTime(i.web_at)}</span> : null}</div>
          </div>
        </Card>); })}
      <Card title={`Fornitori invitati (${d.invites.length})`} className="mt">
        {d.invites.length > 0 && <div className="table-wrap"><table className="t"><thead><tr><th>Fornitore</th><th>Email</th><th>Invito</th><th>Risposta</th><th /></tr></thead>
          <tbody>{d.invites.map((v) => <tr key={v.id}><td><span className="strong">{v.name}</span> {v.origin === 'MERCATO' && <Badge tone="blue">di mercato</Badge>}</td><td className="small">{v.email}</td>
            <td className="small">{!v.sent_at ? 'da inviare' : v.sent_status === 'INVIATA' ? `inviato il ${itDateTime(v.sent_at)}${v.reminders ? `, ${v.reminders} promemoria` : ''}` : <Badge tone="red">non partito</Badge>}{v.opened_at && !v.answered_at ? ' · aperto' : ''}</td>
            <td className="small">{v.answered_at ? <><Badge tone="green">offerta del {itDate(v.answered_at)}</Badge>{[v.contact, v.payment_terms, v.validity_days ? `valida ${v.validity_days} giorni` : null].filter(Boolean).length ? <div className="muted">{[v.contact, v.payment_terms, v.validity_days ? `valida ${v.validity_days} giorni` : null].filter(Boolean).join(' · ')}</div> : null}</> : v.declined_at ? <Badge tone="grey">non interessato</Badge> : '–'}{v.answer_note && <div className="muted">{v.answer_note}</div>}</td>
            <td className="num">{viva && !v.answered_at && <button className="iconbtn" aria-label={`Togli ${v.name}`} onClick={() => fai(() => api.del(`/documenti/indagini/${d.id}/invitati/${v.id}`), 'Invitato tolto')}><Icon name="trash" size={16} /></button>}</td></tr>)}</tbody></table></div>}
        {viva && (<>
          <div className="small strong" style={{ marginTop: 10 }}>Fornitori attuali</div>
          <div className="row" style={{ gap: 6, marginTop: 4 }}>{d.candidati.attuali.filter((f) => !f.invitato).slice(0, 30).map((f) => <button key={f.id} className="chip" disabled={busy || !f.email} title={f.email ? f.email : 'email mancante in anagrafica'} onClick={() => fai(() => api.post(`/documenti/indagini/${d.id}/invitati`, { lista: [{ supplier_id: f.id }] }))}>+ {f.name}{f.articoli_in_indagine ? ' · fornitore attuale' : ''}{!f.email ? ' · senza email' : ''}</button>)}{!d.candidati.attuali.some((f) => !f.invitato) && <span className="muted small">tutti invitati</span>}</div>
          {d.candidati.attuali.filter((f) => !f.invitato && f.email).length > 1 && <button className="btn sm ghost" style={{ marginTop: 6 }} disabled={busy} onClick={() => fai(() => api.post(`/documenti/indagini/${d.id}/invitati`, { lista: d.candidati.attuali.filter((f) => !f.invitato && f.email).map((f) => ({ supplier_id: f.id })) }), (r) => `${r.aggiunti} fornitori aggiunti`)}>Invita tutti i fornitori attuali con email</button>}
          <div className="small strong" style={{ marginTop: 12 }}>Fornitori di mercato</div>
          {d.candidati.mercato.length > 0 && <div className="small muted" style={{ marginTop: 2 }}>Trovati da Google: {d.candidati.mercato.map((m, k) => <span key={m.dominio}>{k > 0 ? ', ' : ''}<a href={m.link} target="_blank" rel="noreferrer">{m.dominio}</a></span>)}. L'email la indichi tu, dalla pagina dei contatti del sito.</div>}
          <div className="row" style={{ gap: 8, marginTop: 6 }}><input style={{ flex: 1, minWidth: 200 }} placeholder="Ragione sociale" aria-label="Ragione sociale del fornitore di mercato" value={nuovo.name} onChange={(e) => setNuovo({ ...nuovo, name: e.target.value })} /><input style={{ flex: 1, minWidth: 220 }} type="email" placeholder="Email commerciale" aria-label="Email del fornitore di mercato" value={nuovo.email} onChange={(e) => setNuovo({ ...nuovo, email: e.target.value })} />
            <button className="btn sm" disabled={busy || !nuovo.name || !nuovo.email} onClick={() => fai(async () => { await api.post(`/documenti/indagini/${d.id}/invitati`, { lista: [nuovo] }); setNuovo({ name: '', email: '' }); }, 'Fornitore aggiunto')}>Aggiungi</button></div>
        </>)}
      </Card>
    </Modal>
  );
}

export default function Indagini() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const { data, reload } = useApi('/documenti/indagini');
  const [nuova, setNuova] = useState(false);
  const aperta = Number(sp.get('indagine')) || null;
  if (!data) return <div className="page"><Loading /></div>;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Indagini di mercato</h1><div className="sub">Per un articolo o un insieme di articoli: Amazon, Google e le offerte dei fornitori attuali e di mercato a confronto</div></div>
        <div className="row"><button className="btn" onClick={() => setNuova(true)}><Icon name="plus" size={16} />Nuova indagine</button></div>
      </div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Aperte" value={data.filter((x) => x.status === 'APERTA').length} foot="in attesa delle offerte" />
        <Kpi label="In bozza" value={data.filter((x) => x.status === 'BOZZA').length} foot="inviti da inviare" />
        <Kpi label="Risposte ricevute" value={data.filter((x) => x.status === 'APERTA').reduce((s, x) => s + x.risposte, 0)} foot="sulle indagini aperte" />
        <Kpi label="Scadono entro 7 giorni" value={data.filter((x) => x.status === 'APERTA' && x.deadline && String(x.deadline).slice(0, 10) <= new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)).length} foot="indagini aperte" />
      </div>
      <Card flush>{!data.length ? <Empty>Nessuna indagine. Con "Nuova indagine" scegli un articolo, o più di uno, e i fornitori da invitare.</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Indagine</th><th>Stato</th><th className="num">Articoli</th><th className="num">Invitati</th><th className="num">Risposte</th><th>Offerte entro</th><th>Creata</th></tr></thead>
          <tbody>{data.map((s) => { const [l, t] = STATO[s.status]; return (
            <tr key={s.id} className="click" onClick={() => setSp({ indagine: String(s.id) })}><td><span className="mono strong">{s.number}</span><div className="small">{s.title}</div></td><td><Badge tone={t}>{l}</Badge></td><td className="num">{s.articoli}</td><td className="num">{s.invitati}</td><td className="num">{s.risposte || '–'}</td>
              <td className="small">{s.deadline ? itDate(s.deadline) : '–'}</td><td className="small muted">{itDate(s.created_at)}{s.created_by_name ? ` · ${s.created_by_name}` : ''}</td></tr>); })}</tbody>
        </table></div>)}
      </Card>
      {nuova && <Nuova onClose={() => setNuova(false)} onCreated={(s) => { setNuova(false); toast(`Indagine ${s.number} creata`); reload(); setSp({ indagine: String(s.id) }); }} />}
      {aperta && <Dettaglio id={aperta} onClose={() => setSp({})} onChanged={() => { reload(); window.dispatchEvent(new Event('suite:badges')); }} />}
    </div>
  );
}

import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, BASE, API_BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, StatusBadge, Modal, Field, Icon, useToast, ErrorBox } from '../components/ui.jsx';
import { itDate, itDateTime } from '../format.js';

// v0.99.14 · Magazzino TD (CEO, 28/11/2026): il magazzino interno gestito dall'Area Operations. Articoli interni che non saranno mai nel
// magazzino di Silva; gli ordini arrivano per email alla casella del magazzino e la giacenza scala quando la merce ESCE verso il
// destinatario (pulsante "Registra uscita"). Tre schede: ordini da evadere, giacenze e articoli, movimenti.
const SCHEDE = [['ordini', 'Ordini da evadere'], ['giacenze', 'Giacenze e articoli'], ['movimenti', 'Movimenti'], ['ddt', 'DDT emessi']];
const VIS = [['visible_all', 'Tutti'], ['visible_sedi', 'Punti Prelievo'], ['visible_poli', 'Centri Polidiagnostici'], ['visible_lab', 'Laboratorio'], ['visible_service', 'Service']];
const NUOVO = { name: '', unit: 'pezzi', pack_size: 1, pack_label: '', category_code: 'MAGAZZINO', min_stock_packs: 0, giacenza_iniziale: 0, lot: '', expiry: '', visible_all: true, visible_sedi: false, visible_poli: false, visible_lab: false, visible_service: false, active: true };
const INVIO = { INVIATA: ['green', 'trasmesso'], FALLITA: ['red', 'non trasmesso'], NON_CONFIGURATA: ['amber', 'posta non configurata'] };
const giorniA = (iso) => Math.round((new Date(`${iso}T00:00:00`) - new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00')) / 86400000);
const pdfDdt = (id) => window.open(`${API_BASE}/td/ddt/${id}/pdf`, '_blank', 'noopener');
const KIND = { CARICO: { label: 'Carico', tone: 'green' }, USCITA: { label: 'Uscita', tone: 'blue' }, RETTIFICA: { label: 'Rettifica', tone: 'amber' } };

export default function MagazzinoTd() {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const scheda = SCHEDE.some(([k]) => k === sp.get('scheda')) ? sp.get('scheda') : 'ordini';
  const { data, reload } = useApi('/td');
  const mov = useApi('/td/movimenti', [scheda]);
  const ddt = useApi(scheda === 'ddt' ? '/td/ddt' : null, [scheda]);
  const [err, setErr] = useState(null);
  const [art, setArt] = useState(null);       // articolo in modifica (o NUOVO)
  const [mv, setMv] = useState(null);         // carico o rettifica
  const [uscita, setUscita] = useState(null); // ordine in uscita con le quantità
  const [busy, setBusy] = useState(false);
  const fai = async (fn, msg, chiudi) => { setBusy(true); setErr(null); try { await fn(); toast(msg); chiudi?.(); reload(); mov.reload?.(); ddt.reload?.(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  if (!data) return <div className="page"><Loading /></div>;
  const daEvadere = data.ordini.filter((o) => o.status !== 'SPEDITO'); const usciti = data.ordini.filter((o) => o.status === 'SPEDITO');
  const disponibile = (a) => a.giacenza - a.impegnate;

  const salvaArticolo = () => {
    const { id, code, giacenza, impegnate, category_name, ultimo_movimento, giacenza_iniziale, lotti, lot, expiry, ...c } = art;
    return fai(() => (id ? api.put(`/td/articoli/${id}`, c) : api.post('/td/articoli', { ...c, giacenza_iniziale, lot: Number(giacenza_iniziale) > 0 ? lot || null : null, expiry: Number(giacenza_iniziale) > 0 ? expiry || null : null })), id ? 'Articolo aggiornato' : 'Articolo creato', () => setArt(null));
  };
  const apriUscita = async (o) => {
    setErr(null);
    setUscita({ o, t: null, colli: 1, causale: '', aspetto: 'Scatola', note: '', q: Object.fromEntries(o.lines.map((l) => [l.id, Math.min(l.qty_approved || 0, Math.max(0, l.giacenza))])) });
    try { const t = await api.get(`/td/ordini/${o.id}/trasporto`); setUscita((u) => (u && u.o.id === o.id ? { ...u, t, causale: t.causale } : u)); } catch (e) { setErr(e); }
  };
  const confermaUscita = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.post(`/td/ordini/${uscita.o.id}/uscita`, { lines: uscita.o.lines.map((l) => ({ line_id: l.id, qty: Number(uscita.q[l.id]) || 0 })), trasporto: { colli: Number(uscita.colli) || 1, causale: uscita.causale || null, aspetto: uscita.aspetto || null, note: uscita.note || null } });
      toast(r.ddt.vettore === 'INVIATA' ? `Uscita registrata. DDT ${r.ddt.number} trasmesso a ${r.ddt.vettore_email}` : `Uscita registrata, DDT ${r.ddt.number} emesso ma non trasmesso al vettore: ${r.ddt.vettore_errore || r.ddt.vettore}`, r.ddt.vettore === 'INVIATA' ? undefined : 'err');
      setUscita(null); reload(); mov.reload?.(); pdfDdt(r.ddt.id);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const ritrasmetti = (id, numero) => fai(async () => { const r = await api.post(`/td/ddt/${id}/vettore`, {}); if (!r.ok) throw new Error(`DDT non trasmesso: ${r.error || r.status}`); }, `DDT ${numero} trasmesso al vettore`);
  const luogo = (p) => (p ? <><b>{p.name}</b><div className="small muted">{[p.address, p.zip, p.city, p.province && `(${p.province})`].filter(Boolean).join(' ') || 'indirizzo mancante'}</div></> : <span className="muted">…</span>);
  const StatoInvio = ({ d }) => (d.carrier_email_status ? <Badge tone={(INVIO[d.carrier_email_status] || ['grey'])[0]}>{(INVIO[d.carrier_email_status] || [null, d.carrier_email_status])[1]}</Badge> : <Badge tone="grey">da trasmettere</Badge>);

  const Ordini = ({ righe, usciti: fatti }) => (!righe.length ? <Empty>{fatti ? 'Nessun ordine in viaggio' : 'Nessun ordine da evadere'}</Empty> : (
    <div className="table-wrap"><table className="t">
      <thead><tr><th>Ordine</th><th>Destinatario</th><th>Articoli</th><th>{fatti ? 'Uscito' : 'Approvato'}</th><th /></tr></thead>
      <tbody>{righe.map((o) => {
        const manca = o.lines.some((l) => !fatti && (l.qty_approved || 0) > l.giacenza);
        return (<tr key={o.id}>
          <td><span className="mono strong" style={{ cursor: 'pointer' }} onClick={() => nav(`${BASE}/ordini/${o.id}`)}>{o.number}</span>{o.urgent && <> <Badge tone="red">Urgente</Badge></>}
            {o.parent_number && <div className="small muted">diviso da {o.parent_number}</div>}<div><StatusBadge status={o.status} /></div></td>
          <td>{o.struttura_label}<div className="small muted">{o.city}</div></td>
          <td className="small">{o.lines.filter((l) => (l.qty_approved || 0) > 0).map((l) => <div key={l.id}>{fatti ? l.uscite : l.qty_approved} × {l.article_name}{!fatti && (l.qty_approved || 0) > l.giacenza && <> <Badge tone="red">in giacenza {l.giacenza}</Badge></>}{fatti && l.uscite < (l.qty_approved || 0) && <span className="muted"> (approvate {l.qty_approved})</span>}</div>)}</td>
          <td className="small muted">{itDateTime(fatti ? o.shipped_at : o.approved_at)}{fatti && o.ddt && <div>DDT {o.ddt.number} <StatoInvio d={o.ddt} /></div>}{!fatti && <div>{o.td_email_at ? `email inviata ${itDateTime(o.td_email_at)}` : 'email non inviata'}</div>}</td>
          <td className="num" style={{ whiteSpace: 'nowrap' }}>
            {!fatti && <><button className="btn sm ghost" title={`Invia di nuovo l'ordine a ${data.email}`} disabled={busy} onClick={() => fai(async () => { const r = await api.post(`/td/ordini/${o.id}/email`, {}); if (!r.ok) throw new Error(`Email non inviata: ${r.error || r.status}`); }, `Ordine inviato a ${data.email}`)}><Icon name="mail" size={14} /></button>{' '}
              <button className="btn sm" onClick={() => apriUscita(o)}>{manca ? 'Registra uscita parziale…' : 'Registra uscita…'}</button></>}
            {fatti && o.ddt && <><button className="btn sm ghost" title={`Apri il DDT ${o.ddt.number}`} onClick={() => pdfDdt(o.ddt.id)}><Icon name="download" size={14} />DDT</button>{' '}</>}
            {fatti && <button className="btn sm ghost" disabled={busy} title="La merce è arrivata al destinatario" onClick={() => fai(() => api.post(`/orders/${o.id}/delivered`, {}), 'Consegna registrata')}>Consegnato</button>}
          </td></tr>);
      })}</tbody>
    </table></div>
  ));

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Magazzino TD</h1><div className="sub">Magazzino interno dell'Area Operations: articoli che non passano da Silva. Gli ordini arrivano a {data.email}; la giacenza scala quando la merce esce verso il destinatario.</div></div>
        <div className="row"><button className="btn" onClick={() => setArt({ ...NUOVO })}><Icon name="plus" size={16} />Nuovo articolo interno</button></div>
      </div>
      <SedeTd sede={data.sede} onChange={reload} />
      <div className="tabs" role="tablist">{SCHEDE.map(([k, l]) => <button key={k} role="tab" aria-selected={scheda === k} className={scheda === k ? 'on' : ''} onClick={() => setSp(k === 'ordini' ? {} : { scheda: k })}>{l}{k === 'ordini' && daEvadere.length > 0 ? ` (${daEvadere.length})` : ''}{k === 'giacenze' && data.sotto_scorta > 0 ? ` · ${data.sotto_scorta} sotto scorta` : ''}</button>)}</div>
      <ErrorBox error={!art && !mv && !uscita ? err : null} />

      {scheda === 'ordini' && <>
        <Card title={`Da evadere (${daEvadere.length})`} flush className="mb"><Ordini righe={daEvadere} /></Card>
        <Card title={`Usciti, in attesa di consegna (${usciti.length})`} flush><Ordini righe={usciti} usciti /></Card>
        <div className="small muted mt">Un ordine con articoli Silva e articoli interni si divide da solo all'approvazione: la parte interna arriva qui con il numero dell'ordine e il suffisso -TD. L'uscita si registra una volta sola; ciò che non esce non viene più evaso da quell'ordine.</div>
      </>}

      {scheda === 'giacenze' && (
        <Card title={`Articoli interni (${data.articoli.length})`} flush>
          {!data.articoli.length ? <Empty>Nessun articolo interno. Crea il primo con "Nuovo articolo interno": da quel momento è ordinabile dalle strutture a cui è visibile.</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Codice</th><th>Articolo</th><th className="num">Giacenza</th><th className="num">Impegnate</th><th className="num">Disponibili</th><th className="num">Scorta minima</th><th>Visibile a</th><th /></tr></thead>
              <tbody>{data.articoli.map((a) => (
                <tr key={a.id} className={!a.active ? 'muted' : ''}>
                  <td className="mono">{a.code}</td>
                  <td><div className="strong">{a.name}{!a.active && <> <Badge tone="grey">disattivo</Badge></>}</div><div className="small muted">{a.pack_label} · {a.category_name}</div>
                    {(a.lotti || []).map((l, i) => { const g = l.expiry ? giorniA(l.expiry) : null; return <div key={i} className="small">{l.lot ? `Lotto ${l.lot}` : 'Senza lotto'}{l.expiry && ` · scad. ${itDate(l.expiry)}`} · {l.qty} conf.{g !== null && g < 0 && <> <Badge tone="red">scaduto</Badge></>}{g !== null && g >= 0 && g <= 60 && <> <Badge tone="amber">scade tra {g} g</Badge></>}</div>; })}</td>
                  <td className="num strong">{a.giacenza}</td><td className="num">{a.impegnate || <span className="muted">–</span>}</td>
                  <td className="num">{disponibile(a)}{a.active && a.min_stock_packs > 0 && disponibile(a) < a.min_stock_packs && <> <Badge tone="red">sotto scorta</Badge></>}</td>
                  <td className="num">{a.min_stock_packs || <span className="muted">–</span>}</td>
                  <td className="small">{VIS.filter(([k]) => a[k]).map(([, l]) => l).join(', ') || <span className="muted">nessuno: non ordinabile</span>}</td>
                  <td className="num" style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn sm" onClick={() => setMv({ a, kind: 'CARICO', qty: '', lot: '', expiry: '', note: '' })}>Carico</button>{' '}
                    <button className="btn sm ghost" onClick={() => setMv({ a, kind: 'RETTIFICA', qty: '', note: '' })}>Rettifica</button>{' '}
                    <button className="btn sm ghost" onClick={() => setArt({ ...a })}><Icon name="edit" size={14} /></button>
                  </td></tr>))}</tbody>
            </table></div>
          )}
          <div className="small muted" style={{ padding: '8px 12px' }}>Quantità in confezioni. Impegnate = approvate negli ordini non ancora usciti. Disponibili = giacenza meno impegnate. Sotto l'articolo i lotti in giacenza con la scadenza: l'uscita scala per primo il lotto che scade prima.</div>
        </Card>
      )}

      {scheda === 'movimenti' && (
        <Card title="Ultimi movimenti" flush>
          {!mov.data ? <Loading /> : !mov.data.length ? <Empty>Nessun movimento</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Quando</th><th>Tipo</th><th>Articolo</th><th className="num">Confezioni</th><th>Ordine, lotto, nota</th><th>Chi</th></tr></thead>
              <tbody>{mov.data.map((m) => (<tr key={m.id}>
                <td className="small muted">{itDateTime(m.created_at)}</td><td><Badge tone={KIND[m.kind].tone}>{KIND[m.kind].label}</Badge></td>
                <td>{m.name}<div className="small muted mono">{m.code}</div></td><td className="num strong">{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
                <td className="small">{[m.order_number, m.lot && `lotto ${m.lot}`, m.expiry && `scad. ${itDate(m.expiry)}`, m.note !== `Ordine ${m.order_number}` && m.note].filter(Boolean).join(' · ') || <span className="muted">–</span>}</td>
                <td className="small muted">{m.user_name || '–'}</td></tr>))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {scheda === 'ddt' && (
        <Card title="Documenti di trasporto emessi" flush>
          {!ddt.data ? <Loading /> : !ddt.data.length ? <Empty>Nessun DDT emesso. Il DDT nasce da solo quando registri l'uscita di un ordine.</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>DDT</th><th>Ordine</th><th>Ritiro</th><th>Consegna</th><th className="num">Colli</th><th className="num">Confezioni</th><th>Vettore</th><th /></tr></thead>
              <tbody>{ddt.data.map((d) => (<tr key={d.id}>
                <td><span className="mono strong">{d.number}</span><div className="small muted">{itDateTime(d.issued_at)}</div></td>
                <td><span className="mono" style={{ cursor: 'pointer' }} onClick={() => nav(`${BASE}/ordini/${d.order_id}`)}>{d.order_number}</span><div><StatusBadge status={d.order_status} /></div></td>
                <td className="small">{d.ritiro}</td><td className="small">{d.destinazione}<div className="muted">{d.citta}</div></td>
                <td className="num">{d.colli}</td><td className="num">{d.confezioni}</td>
                <td className="small">{d.carrier} <StatoInvio d={d} /><div className="muted">{d.carrier_email_at ? `${d.carrier_email} · ${itDateTime(d.carrier_email_at)}` : d.carrier_email || ''}</div></td>
                <td className="num" style={{ whiteSpace: 'nowrap' }}><button className="btn sm" onClick={() => pdfDdt(d.id)}><Icon name="download" size={14} />PDF</button>{' '}
                  <button className="btn sm ghost" disabled={busy} title="Trasmetti di nuovo il DDT al vettore" onClick={() => ritrasmetti(d.id, d.number)}><Icon name="mail" size={14} /></button></td></tr>))}</tbody>
            </table></div>
          )}
          <div className="small muted" style={{ padding: '8px 12px' }}>Il DDT è numerato per anno ed è trasmesso al vettore con il luogo di ritiro e il luogo di consegna. Una copia firmata accompagna il collo.</div>
        </Card>
      )}

      {art && (
        <Modal title={art.id ? `Articolo ${art.code}` : 'Nuovo articolo interno'} onClose={() => setArt(null)} footer={<><button className="btn ghost" onClick={() => setArt(null)}>Annulla</button><button className="btn" disabled={busy || art.name.trim().length < 2 || !art.pack_label.trim() || !art.unit.trim()} onClick={salvaArticolo}>{art.id ? 'Salva' : 'Crea articolo'}</button></>}>
          <ErrorBox error={err} />
          <Field label="Nome"><input autoFocus value={art.name} onChange={(e) => setArt({ ...art, name: e.target.value })} /></Field>
          <div className="row" style={{ gap: 12 }}>
            <Field label="Confezione" help='Come si ordina, per esempio "Risma da 500 fogli"' style={{ flex: 2 }}><input value={art.pack_label} onChange={(e) => setArt({ ...art, pack_label: e.target.value })} /></Field>
            <Field label="Pezzi per confezione" style={{ flex: 1 }}><input type="number" min="1" value={art.pack_size} onChange={(e) => setArt({ ...art, pack_size: e.target.value })} /></Field>
            <Field label="Unità" style={{ flex: 1 }}><input value={art.unit} onChange={(e) => setArt({ ...art, unit: e.target.value })} /></Field>
          </div>
          <div className="row" style={{ gap: 12 }}>
            <Field label="Categoria" style={{ flex: 2 }}><select value={art.category_code} onChange={(e) => setArt({ ...art, category_code: e.target.value })}>{data.categorie.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
            <Field label="Scorta minima" style={{ flex: 1 }}><input type="number" min="0" value={art.min_stock_packs} onChange={(e) => setArt({ ...art, min_stock_packs: e.target.value })} /></Field>
            {!art.id && <Field label="Giacenza iniziale" style={{ flex: 1 }}><input type="number" min="0" value={art.giacenza_iniziale} onChange={(e) => setArt({ ...art, giacenza_iniziale: e.target.value })} /></Field>}
          </div>
          {!art.id && <div className="row" style={{ gap: 12 }}>
            <Field label="Lotto della giacenza iniziale (facoltativo)" style={{ flex: 1 }}><input disabled={!(Number(art.giacenza_iniziale) > 0)} value={art.lot} onChange={(e) => setArt({ ...art, lot: e.target.value })} /></Field>
            <Field label="Scadenza (facoltativa)" help={Number(art.giacenza_iniziale) > 0 ? null : 'Indica prima le confezioni della giacenza iniziale'} style={{ flex: 1 }}><input type="date" disabled={!(Number(art.giacenza_iniziale) > 0)} value={art.expiry} onChange={(e) => setArt({ ...art, expiry: e.target.value })} /></Field>
          </div>}
          <Field label="Chi può ordinarlo"><div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>{VIS.map(([k, l]) => <label key={k} className="row" style={{ gap: 6 }}><input type="checkbox" checked={Boolean(art[k])} onChange={(e) => setArt({ ...art, [k]: e.target.checked })} />{l}</label>)}</div></Field>
          {art.id && <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={Boolean(art.active)} onChange={(e) => setArt({ ...art, active: e.target.checked })} />Attivo (un articolo disattivo non si ordina più)</label>}
          {!art.id && <div className="small muted">Il codice si assegna da solo (TD-0001, TD-0002, …). L'articolo non ha codice Silva e non verrà mai trasmesso a Silva.</div>}
        </Modal>
      )}

      {mv && (
        <Modal title={`${mv.kind === 'CARICO' ? 'Carico' : 'Rettifica'} · ${mv.a.name}`} onClose={() => setMv(null)} footer={<><button className="btn ghost" onClick={() => setMv(null)}>Annulla</button><button className="btn" disabled={busy || !Number(mv.qty) || (mv.kind === 'RETTIFICA' && mv.note.trim().length < 3)} onClick={() => fai(() => api.post('/td/movimenti', { article_id: mv.a.id, kind: mv.kind, qty: Number(mv.qty), lot: mv.lot || null, expiry: mv.expiry || null, note: mv.note || null }), mv.kind === 'CARICO' ? 'Carico registrato' : 'Rettifica registrata', () => setMv(null))}>Registra</button></>}>
          <ErrorBox error={err} />
          <p className="small muted">In giacenza: {mv.a.giacenza} confezioni ({mv.a.pack_label}).</p>
          <Field label={mv.kind === 'CARICO' ? 'Confezioni entrate' : 'Correzione in confezioni'} help={mv.kind === 'RETTIFICA' ? 'Con il segno: -2 toglie due confezioni, 3 ne aggiunge tre' : null}><input autoFocus type="number" min={mv.kind === 'CARICO' ? 1 : undefined} value={mv.qty} onChange={(e) => setMv({ ...mv, qty: e.target.value })} /></Field>
          {mv.kind === 'CARICO' && <div className="row" style={{ gap: 12 }}><Field label="Lotto (facoltativo)" style={{ flex: 1 }}><input value={mv.lot} onChange={(e) => setMv({ ...mv, lot: e.target.value })} /></Field><Field label="Scadenza (facoltativa)" style={{ flex: 1 }}><input type="date" value={mv.expiry} onChange={(e) => setMv({ ...mv, expiry: e.target.value })} /></Field></div>}
          <Field label={mv.kind === 'RETTIFICA' ? 'Motivo' : 'Nota (facoltativa)'}><input value={mv.note} onChange={(e) => setMv({ ...mv, note: e.target.value })} /></Field>
        </Modal>
      )}

      {uscita && (
        <Modal wide title={`Uscita dell'ordine ${uscita.o.number}`} onClose={() => setUscita(null)} footer={<><button className="btn ghost" onClick={() => setUscita(null)}>Annulla</button><button className="btn" disabled={busy || !uscita.t || !uscita.o.lines.some((l) => Number(uscita.q[l.id]) > 0)} onClick={confermaUscita}>Registra uscita ed emetti il DDT</button></>}>
          <ErrorBox error={err} />
          <p>Indica le confezioni che escono adesso: la giacenza scala di queste quantità, la Suite emette il DDT e lo trasmette al vettore con ritiro e consegna.</p>
          <div className="row mb" style={{ gap: 12, alignItems: 'stretch' }}>
            <div className="alert info" style={{ flex: 1, margin: 0 }}><div><div className="small muted">Ritiro presso</div>{luogo(uscita.t?.pickup)}</div></div>
            <div className="alert info" style={{ flex: 1, margin: 0 }}><div><div className="small muted">Consegna a</div>{luogo(uscita.t?.destination)}</div></div>
          </div>
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Articolo</th><th className="num">Approvate</th><th className="num">In giacenza</th><th className="num">Escono</th></tr></thead>
            <tbody>{uscita.o.lines.filter((l) => (l.qty_approved || 0) > 0).map((l) => (<tr key={l.id}>
              <td>{l.article_name}<div className="small muted">{l.pack_label}</div></td><td className="num">{l.qty_approved}</td>
              <td className="num">{l.giacenza}{l.giacenza < l.qty_approved && <> <Badge tone="red">insufficiente</Badge></>}</td>
              <td className="num"><input type="number" min="0" max={Math.min(l.qty_approved, l.giacenza)} style={{ width: 90, textAlign: 'right' }} value={uscita.q[l.id]} onChange={(e) => setUscita({ ...uscita, q: { ...uscita.q, [l.id]: e.target.value } })} /></td></tr>))}</tbody>
          </table></div>
          <div className="row mt" style={{ gap: 12 }}>
            <Field label="Colli" style={{ flex: '0 0 90px' }}><input type="number" min="1" value={uscita.colli} onChange={(e) => setUscita({ ...uscita, colli: e.target.value })} /></Field>
            <Field label="Aspetto dei beni" style={{ flex: 1 }}><input value={uscita.aspetto} onChange={(e) => setUscita({ ...uscita, aspetto: e.target.value })} /></Field>
            <Field label="Causale del trasporto" style={{ flex: 3 }}><input value={uscita.causale} onChange={(e) => setUscita({ ...uscita, causale: e.target.value })} /></Field>
          </div>
          <Field label={`Annotazioni per ${uscita.t?.carrier || 'il vettore'} (facoltative)`}><input value={uscita.note} placeholder="Per esempio: ritiro entro le 12, consegnare in accettazione" onChange={(e) => setUscita({ ...uscita, note: e.target.value })} /></Field>
          <div className="small muted">Il numero del DDT si assegna da solo. L'uscita si registra una volta sola. Se una riga esce in parte, il resto non viene più evaso da questo ordine: serve un nuovo ordine.</div>
        </Modal>
      )}
    </div>
  );
}

// v0.99.38 · Sede che ospita il Magazzino TD (Direzione Generale): la sua giacenza mensile conta anche gli articoli interni e, alla
// conferma, aggiorna questa giacenza con una rettifica.
function SedeTd({ sede, onChange }) {
  const toast = useToast();
  const [apri, setApri] = useState(false);
  const strutture = useApi(apri ? '/strutture' : null, [apri]);
  const [sid, setSid] = useState(sede?.id || '');
  const elenco = (strutture.data || []).filter((x) => x.kind !== 'CLIENTE');
  const salva = async () => { try { await api.put('/td/sede', { struttura_id: sid ? Number(sid) : null }); toast('Sede del Magazzino TD aggiornata'); setApri(false); onChange(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <div className={`alert ${sede ? 'info' : 'warn'}`} style={{ marginBottom: 14 }}><div style={{ flex: 1 }}>
      {sede ? <>Il Magazzino TD è presso <strong>{sede.name}</strong>: la giacenza mensile di questa sede conta anche gli articoli interni e, alla conferma, aggiorna la giacenza qui sotto.</> : <>Nessuna sede associata al Magazzino TD: la giacenza si aggiorna solo con carichi, uscite e rettifiche.</>}
      {' '}<button className="btn sm ghost" onClick={() => { setSid(sede?.id || ''); setApri(true); }}>{sede ? 'Cambia sede' : 'Associa una sede'}</button>
      {apri && <Modal title="Sede che ospita il Magazzino TD" onClose={() => setApri(false)} footer={<><button className="btn ghost" onClick={() => setApri(false)}>Annulla</button><button className="btn" onClick={salva}>Salva</button></>}>
        <Field label="Sede" help="La giacenza mensile della sede scelta aggiorna la giacenza del Magazzino TD"><select value={sid} onChange={(e) => setSid(e.target.value)}><option value="">Nessuna</option>{elenco.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      </Modal>}
    </div></div>
  );
}

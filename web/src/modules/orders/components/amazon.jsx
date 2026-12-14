import React, { useState } from 'react';
import { api } from '../api.js';
import { Card, Badge, Modal, Field, ErrorBox, useToast, useApi } from './ui.jsx';
import { itDate, itDateTime, dec } from '../format.js';

// v0.99.75 · Amazon Business nel dettaglio dell'ordine: stato presso Amazon, invio (o prova), spedizioni e conferma dell'arrivo.
// L'arrivo carica la giacenza della sede: la API di Amazon dà spedizione e consegna prevista, non la consegna avvenuta.
export const AMAZON_STATO = { PROVA: ['Provato, non inviato', 'amber'], ACCETTATO: ['Accettato da Amazon', 'green'], PARZIALE: ['Accettato in parte', 'amber'], RIFIUTATO: ['Rifiutato da Amazon', 'red'], SPEDITO: ['Spedito', 'blue'], ERRORE: ['Invio non riuscito', 'red'] };
export const euro = (n) => (n == null ? '–' : `${Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`);

export default function AmazonCard({ o, ops, puoArrivo, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [arrivo, setArrivo] = useState(null);
  const [manuale, setManuale] = useState(null);   // v0.99.78: ordine fatto a mano sul sito di Amazon Business
  const daOrdinare = useApi(manuale ? `/amazon/ordini/${o.id}/da-ordinare` : null, [Boolean(manuale)]);
  const fai = async (fn, msg) => { setBusy(true); setErr(null); try { const r = await fn(); toast(typeof msg === 'function' ? msg(r) : msg); setArrivo(null); setManuale(null); onChanged(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  const [label, tone] = AMAZON_STATO[o.amazon_status] || [o.status === 'APPROVATO' ? 'Da inviare ad Amazon' : '–', 'grey'];
  const r = o.amazon_result || {};
  const inviato = Boolean(o.amazon_sent_at);
  const inArrivo = ['PRESO_IN_CARICO', 'SPEDITO'].includes(o.status);
  const residuo = (l) => Math.max(0, (l.qty_approved || 0) - (l.qty_received || 0));
  const consegna = (r.righe || []).map((x) => x.consegna_a).filter(Boolean).sort().pop();
  return (
    <Card title="Amazon Business" actions={<Badge tone={tone}>{label}</Badge>}>
      <ErrorBox error={err} />
      {!inviato && o.status === 'APPROVATO' && <div className="small">Ordine di spese minute e cancelleria: non va a Silva. {o.amazon_status === 'PROVA' ? `Prova riuscita il ${itDateTime(o.amazon_checked_at)}: Amazon non ha creato alcun ordine.` : 'Non ancora inviato ad Amazon Business.'}</div>}
      {inviato && <div className="small">{o.amazon_manual ? 'Ordinato a mano sul sito il' : 'Inviato il'} {itDateTime(o.amazon_sent_at)}{(o.amazon_order_ids || []).length ? <> · ordine Amazon n. <span className="mono">{o.amazon_order_ids.join(', ')}</span></> : null}{o.amazon_total != null ? ` · totale ${euro(o.amazon_total)}` : ''}</div>}
      {o.amazon_last_error && <div className="alert err small" style={{ marginTop: 8 }}>{o.amazon_last_error}</div>}
      {(r.righe || []).some((x) => x.rifiutate > 0) && <div className="small" style={{ marginTop: 6 }}>{r.righe.filter((x) => x.rifiutate > 0).map((x) => { const l = (o.lines || []).find((y) => y.id === x.line_id); return <div key={x.line_id}>Non disponibile: {l?.article_name || `riga ${x.line_id}`}, {x.rifiutate} conf. {x.motivo ? `(${x.motivo})` : ''}</div>; })}</div>}
      {(r.spedizioni || []).length > 0 && <div className="small" style={{ marginTop: 6 }}>{r.spedizioni.map((s, i) => <div key={i}>Spedizione {[s.corriere, s.tracking].filter(Boolean).join(' ') || i + 1}{s.consegna_a ? ` · consegna prevista entro il ${itDate(s.consegna_a)}` : ''}</div>)}</div>}
      {inArrivo && !(r.spedizioni || []).length && consegna && <div className="small muted" style={{ marginTop: 6 }}>Consegna prevista entro il {itDate(consegna)}.</div>}
      <div className="row tight wrap" style={{ marginTop: 10 }}>
        {ops && !inviato && o.status === 'APPROVATO' && <button className="btn sm" disabled={busy} onClick={() => fai(() => api.post(`/amazon/ordini/${o.id}/invia`), (x) => (x.prova ? `Prova eseguita: ${x.esito.stato === 'RIFIUTATO' ? 'Amazon rifiuterebbe l\'ordine' : `Amazon accetterebbe ${x.esito.accettate} confezioni per ${dec(x.esito.totale, 2)} €`}. Nessun ordine creato.` : 'Ordine inviato ad Amazon Business'))}>Invia ad Amazon Business</button>}
        {ops && !inviato && o.status === 'APPROVATO' && <button className="btn sm ghost" disabled={busy} onClick={() => setManuale({ numero: '', totale: '' })}>Ordinato a mano sul sito</button>}
        {ops && inviato && inArrivo && !o.amazon_manual && <button className="btn sm ghost" disabled={busy} onClick={() => fai(() => api.post(`/amazon/ordini/${o.id}/sincronizza`), 'Stato riletto da Amazon Business')}>Rileggi lo stato</button>}
        {puoArrivo && inArrivo && <button className="btn sm" disabled={busy} onClick={() => setArrivo(Object.fromEntries((o.lines || []).map((l) => [l.id, residuo(l)])))}>Registra l'arrivo</button>}
      </div>
      {manuale && (
        <Modal title={`Ordine ${o.number}: fatto a mano su Amazon Business`} onClose={() => setManuale(null)} footer={<><button className="btn ghost" onClick={() => setManuale(null)}>Annulla</button><button className="btn" disabled={busy || !manuale.numero} onClick={() => fai(() => api.post(`/amazon/ordini/${o.id}/manuale`, { numero: manuale.numero, totale: manuale.totale === '' ? null : Number(String(manuale.totale).replace(',', '.')) }), 'Ordine registrato: in attesa dell\'arrivo')}>Registra</button></>}>
          <p className="small muted" style={{ marginTop: 0 }}>Apri ogni prodotto, mettilo nel carrello di Amazon Business con la quantità indicata e concludi l'ordine sul sito. Poi scrivi qui il numero d'ordine di Amazon: la sede confermerà l'arrivo e la giacenza si caricherà.</p>
          <ErrorBox error={err} />
          {(daOrdinare.data || []).map((r) => <div key={r.id} className="small" style={{ padding: '4px 0' }}><span className="strong">{r.qty} ×</span> {r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.name}</a> : r.name} <span className="mono muted">{r.asin || 'senza ASIN'}</span>{r.prezzo != null ? ` · atteso ${euro(r.prezzo)}` : ''}</div>)}
          <Field label="Numero d'ordine di Amazon"><input className="mono" placeholder="405-1234567-1234567" value={manuale.numero} onChange={(e) => setManuale({ ...manuale, numero: e.target.value })} /></Field>
          <Field label="Totale pagato (euro)"><input inputMode="decimal" value={manuale.totale} onChange={(e) => setManuale({ ...manuale, totale: e.target.value })} /></Field>
        </Modal>
      )}
      {arrivo && (
        <Modal title={`Arrivo dell'ordine ${o.number}`} onClose={() => setArrivo(null)} footer={<><button className="btn ghost" onClick={() => setArrivo(null)}>Annulla</button><button className="btn" disabled={busy} onClick={() => fai(() => api.post(`/amazon/ordini/${o.id}/arrivo`, { righe: Object.entries(arrivo).map(([line_id, confezioni]) => ({ line_id: Number(line_id), confezioni: Number(confezioni) || 0 })) }), (x) => `${x.caricate} confezioni caricate in giacenza${x.residuo ? `, ${x.residuo} ancora da ricevere` : ': ordine concluso'}`)}>Carica in giacenza</button></>}>
          <p className="small muted" style={{ marginTop: 0 }}>Indica le confezioni arrivate. Entrano subito nella giacenza di {o.struttura_label || o.struttura_name}; quelle non arrivate restano da ricevere.</p>
          <ErrorBox error={err} />
          {(o.lines || []).filter((l) => residuo(l) > 0).map((l) => (
            <Field key={l.id} label={`${l.article_name} · ordinate ${l.qty_approved}${l.qty_received ? `, già arrivate ${l.qty_received}` : ''}`}>
              <input type="number" min="0" max={residuo(l)} value={arrivo[l.id] ?? 0} onChange={(e) => setArrivo({ ...arrivo, [l.id]: e.target.value })} />
            </Field>
          ))}
        </Modal>
      )}
    </Card>
  );
}

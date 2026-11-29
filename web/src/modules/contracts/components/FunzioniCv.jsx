// CV Box (v0.99.19): funzioni che valutano le candidature, loro responsabili, aree e parole che decidono la funzione di un CV;
// destinatari dell'esito; punto zero. Aree e parole le corregge chi gestisce il modulo (ADMIN, HR); responsabili e destinatari
// dell'esito SOLO il titolare della Suite, perché la nomina apre l'accesso a un modulo riservato.
import React, { useState } from 'react';
import { api } from '../api.js';
import { useApi, Modal, Field, ErrorBox, Loading, Badge, useToast } from './ui.jsx';

function Persone({ ids, utenti, onChange, disabled }) {
  const [agg, setAgg] = useState('');
  const scelti = ids.map((id) => utenti.find((u) => u.id === id)).filter(Boolean);
  return (
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      {scelti.map((u) => <span key={u.id} className="badge b-grey" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{u.full_name}{!disabled && <button type="button" className="iconbtn" style={{ width: 18, height: 18, fontSize: 11 }} aria-label={`Togli ${u.full_name}`} onClick={() => onChange(ids.filter((x) => x !== u.id))}>✕</button>}</span>)}
      {!scelti.length && <span className="small muted">Nessuno</span>}
      {!disabled && <select value={agg} aria-label="Aggiungi una persona" onChange={(e) => { const id = Number(e.target.value); if (id) onChange([...ids, id]); setAgg(''); }} style={{ maxWidth: 220 }}>
        <option value="">Aggiungi…</option>{utenti.filter((u) => !ids.includes(u.id)).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>}
    </div>
  );
}

function Funzione({ f, dati, onSaved }) {
  const toast = useToast();
  const iniz = { valutatori: f.valutatori.map((v) => v.id), aree: f.aree.map((a) => a.id), parole: f.parole || '', active: f.active };
  const [v, setV] = useState(iniz);
  const [busy, setBusy] = useState(false);
  const cambiato = JSON.stringify(v) !== JSON.stringify(iniz);
  // chi è già responsabile compare anche a chi non può nominare (elenco utenti vuoto): si mostra dai dati della funzione
  const utenti = dati.utenti.length ? dati.utenti : f.valutatori;
  const salva = async () => {
    setBusy(true);
    try {
      const body = { aree: v.aree, parole: v.parole, active: v.active, ...(dati.puo_nominare ? { valutatori: v.valutatori } : {}) };
      const r = await api.put(`/scouting/cv-funzioni/${f.id}`, body);
      const a = r.accessi || {};
      toast(`${f.name}: salvata${a.attivati?.length ? `. Accesso al CV Box aperto a ${a.attivati.join(', ')}` : ''}${a.disattivati?.length ? `. Accesso chiuso a ${a.disattivati.length} person${a.disattivati.length === 1 ? 'a' : 'e'}` : ''}`);
      onSaved();
    } catch (e) { toast(e.message, 'err'); }
    setBusy(false);
  };
  return (
    <div className="card" style={{ padding: 12, marginBottom: 10, opacity: v.active ? 1 : 0.6 }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <div className="strong">{f.name} {f.per_professione && <Badge tone="blue">per professione</Badge>}</div>
        <label className="row tight small" style={{ gap: 6 }}><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} />Attiva</label>
      </div>
      <Field label="Responsabili che valutano" help={dati.puo_nominare ? 'Chi non ha un profilo di Gestione del Personale riceve il solo profilo "Valutazione candidature"' : 'Li nomina solo il titolare della Suite'}>
        <Persone ids={v.valutatori} utenti={utenti} disabled={!dati.puo_nominare} onChange={(ids) => setV({ ...v, valutatori: ids })} />
      </Field>
      <Field label="Aree che portano a questa funzione">
        <div className="row" style={{ gap: '4px 12px', flexWrap: 'wrap' }}>
          {dati.aree.map((a) => { const altrove = dati.funzioni.find((x) => x.id !== f.id && x.aree.some((y) => y.id === a.id)); const on = v.aree.includes(a.id);
            return <label key={a.id} className="row tight small" style={{ gap: 4, opacity: altrove && !on ? 0.55 : 1 }} title={altrove && !on ? `Oggi porta a: ${altrove.name}` : undefined}><input type="checkbox" checked={on} onChange={(e) => setV({ ...v, aree: e.target.checked ? [...v.aree, a.id] : v.aree.filter((x) => x !== a.id) })} />{a.name}</label>; })}
        </div>
      </Field>
      <Field label="Parole cercate nel ruolo del candidato" help={f.per_professione ? 'Separate da virgola. Se il ruolo le contiene, questa funzione prevale sull\'area' : 'Separate da virgola. Usate quando l\'area non basta'}>
        <input value={v.parole} onChange={(e) => setV({ ...v, parole: e.target.value })} />
      </Field>
      {cambiato && <div style={{ marginTop: 8 }}><button className="btn sm" disabled={busy} onClick={salva}>Salva</button> <button className="btn sm ghost" disabled={busy} onClick={() => setV(iniz)}>Annulla</button></div>}
    </div>
  );
}

export default function FunzioniCv({ onClose }) {
  const toast = useToast();
  const d = useApi('/scouting/cv-funzioni');
  const [dest, setDest] = useState(null);
  const dati = d.data;
  const destIds = dest ?? (dati?.destinatari_esito || []).map((u) => u.id);
  const salvaDest = async () => { try { await api.put('/scouting/cv-funzioni-destinatari', { ids: destIds }); toast('Destinatari dell\'esito salvati'); setDest(null); d.reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <Modal wide title="CV Box: funzioni e responsabili" onClose={onClose} footer={<button className="btn" onClick={onClose}>Chiudi</button>}>
      <ErrorBox error={d.error} />
      {!dati ? <Loading /> : <>
        <p className="small muted" style={{ marginTop: 0 }}>Ogni candidatura va alla funzione che la valuta: i responsabili ricevono la notifica nella Suite e per email e vedono solo le candidature della propria funzione. La funzione si ricava dal ruolo del candidato e dall'area proposta; si corregge dalla scheda del CV.</p>
        <div className="card" style={{ padding: 12, marginBottom: 12 }}>
          <Field label="Avvisati quando una valutazione è completata" help={dati.puo_nominare ? 'Ricevono anche le candidature senza funzione, da smistare' : 'Li sceglie solo il titolare della Suite'}>
            <Persone ids={destIds} utenti={dati.utenti.length ? dati.utenti : dati.destinatari_esito} disabled={!dati.puo_nominare} onChange={setDest} />
          </Field>
          {dest && <div style={{ marginTop: 8 }}><button className="btn sm" onClick={salvaDest}>Salva</button> <button className="btn sm ghost" onClick={() => setDest(null)}>Annulla</button></div>}
        </div>
        {dati.funzioni.map((f) => <Funzione key={`${f.id}:${JSON.stringify([f.valutatori.map((x) => x.id), f.aree.map((x) => x.id), f.parole, f.active])}`} f={f} dati={dati} onSaved={d.reload} />)}
      </>}
    </Modal>
  );
}

// Punto zero: anteprima di chi riceve che cosa, poi invio con conferma esplicita
export function PuntoZero({ onClose }) {
  const toast = useToast();
  const a = useApi('/scouting/cv-punto-zero');
  const [busy, setBusy] = useState(false);
  const [fatto, setFatto] = useState(null);
  const d = a.data;
  const invia = async () => { setBusy(true); try { setFatto(await api.post('/scouting/cv-punto-zero')); toast('Punto zero inviato'); } catch (e) { toast(e.message, 'err'); } setBusy(false); };
  const n = d?.responsabili?.length || 0;
  return (
    <Modal title="Punto zero delle candidature" onClose={onClose} footer={fatto ? <button className="btn" onClick={onClose}>Chiudi</button>
      : <><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" disabled={busy || !d || (!n && !d.senza_funzione.length)} onClick={invia}>{busy ? 'Invio in corso…' : `Invia a ${n} responsabil${n === 1 ? 'e' : 'i'}`}</button></>}>
      <ErrorBox error={a.error} />
      {!d ? <Loading /> : fatto ? (
        <>{fatto.mittente_errore && <div className="alert warn small" style={{ marginBottom: 10 }}>Le email sono partite dalla casella della Suite e non da {fatto.mittente}: Microsoft ha rifiutato l'invio da quella casella (manca il permesso di invio). Dettaglio: {fatto.mittente_errore}</div>}<div className="alert info small">Inviato: {fatto.esito.responsabili.map((x) => `${x.nome} (${x.candidature})`).join(', ') || 'nessun responsabile'}.{fatto.esito.da_smistare ? ` ${fatto.esito.da_smistare === 1 ? 'Una candidatura senza funzione segnalata' : `${fatto.esito.da_smistare} candidature senza funzione segnalate`} a chi smista.` : ''}</div></>
      ) : (<>
        <p className="small" style={{ marginTop: 0 }}>Ogni responsabile riceve <b>un solo messaggio</b>, nella Suite e per email, con le candidature aperte della sua funzione che non ha ancora valutato. Le candidature scartate o convertite restano fuori.</p>
        <p className="small muted">Le email partono da <b>{d.mittente}</b>.</p>
        {d.mittente_errore && <div className="alert warn small" style={{ marginBottom: 10 }}>L'ultimo invio da {d.mittente} è stato rifiutato da Microsoft e il messaggio è partito dalla casella della Suite: manca il permesso di invio su quella casella. Dettaglio: {d.mittente_errore}</div>}
        {d.ultimo_invio && <div className="alert warn small" style={{ marginBottom: 10 }}>Un punto zero è già stato inviato il {new Date(d.ultimo_invio).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}: inviarlo di nuovo rimanda a tutti le candidature non ancora valutate.</div>}
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Responsabile</th><th>Funzioni</th><th style={{ textAlign: 'right' }}>Candidature</th></tr></thead>
          <tbody>{d.responsabili.map((r) => <tr key={r.id}><td className="strong">{r.nome}</td><td className="small">{r.funzioni.join(' · ')}</td><td style={{ textAlign: 'right' }}>{r.candidature}</td></tr>)}
            {!n && <tr><td colSpan={3} className="muted">Nessuna candidatura aperta da valutare</td></tr>}</tbody>
        </table></div>
        <p className="small muted">{d.candidature} candidature aperte con una funzione.{d.classificati.assegnati ? ` ${d.classificati.assegnati} hanno ricevuto ora la funzione, ricavata da ruolo e area.` : ''}</p>
        {d.senza_funzione.length > 0 && <div className="alert warn small"><b>{d.senza_funzione.length} senza funzione o senza responsabili</b>: {d.senza_funzione.map((c) => c.nome).join(', ')}. Con l'invio vengono segnalate a chi riceve l'esito, perché le smisti; meglio scegliere prima la funzione dalla scheda del CV.</div>}
      </>)}
    </Modal>
  );
}

// Invio al candidato di una lettera di impegno o di una proposta di contratto (v0.99.29): parte dalla casella di selezione, con il CEO
// in copia. Si apre con destinatario, copia, oggetto e testo già pronti e modificabili; l'invio lo conferma chi scrive.
import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApi, Modal, Field, ErrorBox, Loading } from './ui.jsx';

export default function InvioCandidato({ docId, onClose, onSent }) {
  // prima bozza in Word per un primo riscontro, oppure versione definitiva in PDF da firmare: cambiano allegato, oggetto e testo
  const [tipo, setTipo] = useState('BOZZA');
  const d = useApi(`/documents/${docId}/invio?tipo=${tipo}`);
  const [v, setV] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (d.data && d.data.tipo === tipo) setV((p) => ({ a: p?.a ?? d.data.a ?? '', cc: p?.cc ?? d.data.cc ?? '', oggetto: d.data.oggetto, testo: d.data.testo })); }, [d.data]);   // eslint-disable-line react-hooks/exhaustive-deps
  const invia = async () => {
    setBusy(true); setErr(null);
    try { const r = await api.post(`/documents/${docId}/invio`, { a: v.a.trim(), cc: v.cc.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean), oggetto: v.oggetto, testo: v.testo, tipo }); onSent(r); } catch (e) { setErr(e); }
    setBusy(false);
  };
  const x = d.data;
  return (
    <Modal wide title="Invia al candidato" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" disabled={busy || !v || !v.a.trim() || !v.testo.trim()} onClick={invia}>{busy ? 'Invio in corso…' : 'Invia'}</button></>}>
      <ErrorBox error={d.error || err} />
      {!x || !v ? (d.error ? null : <Loading />) : <>
        {x.gia_inviato && <div className="alert warn small" style={{ marginBottom: 10 }}>Questo documento è già stato inviato il {new Date(x.gia_inviato.il).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })} a {x.gia_inviato.a}. Inviandolo di nuovo il candidato lo riceve una seconda volta.</div>}
        <div className="row" role="radiogroup" aria-label="Che cosa invii" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          {[['BOZZA', 'Prima bozza in Word, per un riscontro'], ['DEFINITIVA', 'Versione definitiva in PDF, da firmare']].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={tipo === k} className={`btn sm ${tipo === k ? '' : 'ghost'}`} onClick={() => setTipo(k)}>{l}</button>)}
        </div>
        <p className="small muted" style={{ marginTop: 0 }}>Parte da <b>{x.da}</b> con allegato <b>{x.documento.titolo} v{x.documento.versione}</b> in {x.documento.formato}. Le risposte del candidato arrivano a {x.da}.</p>
        <div className="form-grid">
          <Field label="A (candidato) *" help={x.a ? undefined : 'In anagrafica manca l\'email: scrivila qui e poi salvala nella scheda'}><input type="email" value={v.a} onChange={(e) => setV({ ...v, a: e.target.value })} /></Field>
          <Field label="In copia" help="Più indirizzi separati da virgola"><input value={v.cc} onChange={(e) => setV({ ...v, cc: e.target.value })} /></Field>
          <Field label="Oggetto" className="span2"><input value={v.oggetto} onChange={(e) => setV({ ...v, oggetto: e.target.value })} /></Field>
        </div>
        <Field label="Testo"><textarea value={v.testo} onChange={(e) => setV({ ...v, testo: e.target.value })} style={{ minHeight: 230 }} /></Field>
      </>}
    </Modal>
  );
}

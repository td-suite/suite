// Flussi informativi verso l'ODV: report mensile automatico (DOCX/PDF) con i dati della Suite, comunicazioni della Direzione, archivio.
import React, { useEffect, useState } from 'react';
import { api, useApi, apiBase } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge, Field, Modal, useToast } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itDataOra, meseEsteso, apri } from '../util.js';
import CockpitFlussi from './CockpitFlussi.jsx';

export default function Flussi({ u }) {
  const { data, error, reload } = useApi('/flussi'); const toast = useToast();
  const [mese, setMese] = useState(''); const [note, setNote] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(null); const [com, setCom] = useState(null);
  useEffect(() => { if (data && !mese) setMese(data.mese_proposto); }, [data, mese]);
  useEffect(() => { if (mese) api.get(`/flussi/note/${mese}`, { silent: true }).then(setNote).catch(() => setNote(null)); }, [mese]);
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  const fai = async (fn, ok) => { setErr(null); setBusy(true); try { const x = await fn(); if (ok) toast(typeof ok === 'function' ? ok(x) : ok); reload(); return x; } catch (e) { setErr(e); return null; } finally { setBusy(false); } };
  const genera = (invia) => fai(async () => { if (u.direzione && note) await api.put(`/flussi/note/${mese}`, { operazioni_straordinarie: note.operazioni_straordinarie || '', note: note.note || '' }); return api.post('/flussi/report', { periodo: mese, invia }); },
    (x) => (invia ? (x.invio?.inviato ? `Report di ${meseEsteso(mese)} generato e inviato a ${x.invio.destinatari.length} membri` : `Report generato; non inviato: ${x.invio?.motivo || ''}`) : `Report di ${meseEsteso(mese)} generato`));
  const inviaCom = () => fai(async () => { const fd = new FormData(); fd.append('titolo', com.titolo); fd.append('testo', com.testo); fd.append('invia', 'true'); if (com.file) fd.append('file', com.file); const x = await api.upload('/flussi/comunicazione', fd); setCom(null); return x; }, 'Comunicazione inviata e archiviata');
  return (
    <div>
      <PageHead title="Flussi informativi e report" icon="send" sub={`Informazioni periodiche verso l'Organismo di Vigilanza: inviate ai membri da ${data.casella} e archiviate qui`} actions={<button className="btn ghost" onClick={() => setCom({ titolo: '', testo: '', file: null })}><Icon name="mail" />Nuova comunicazione all'ODV</button>} />
      {err && <ErrorBox error={err} />}
      <CockpitFlussi />
      <Card title="Report mensile" icon="stats">
        <p className="small muted">Il report del mese precedente parte in automatico dal giorno {data.giorno_invio} di ogni mese. Qui si genera a richiesta, anche per un altro mese. Contiene: {data.sezioni.map((s) => s.titolo.split(':')[0].toLowerCase()).join(', ')}.</p>
        <div className="form-grid">
          <Field label="Mese del report"><input type="month" value={mese} onChange={(e) => setMese(e.target.value)} /></Field>
        </div>
        {note && <><Field label="Operazioni straordinarie del mese (testo della Direzione, entra nel report)"><textarea rows={3} disabled={!u.direzione} value={note.operazioni_straordinarie || ''} placeholder="Acquisizioni, cessioni, operazioni sul capitale, contenziosi rilevanti, ispezioni. Lascia vuoto se non ce ne sono." onChange={(e) => setNote({ ...note, operazioni_straordinarie: e.target.value })} /></Field>
          <Field label="Altre informazioni della Direzione per l'ODV"><textarea rows={2} disabled={!u.direzione} value={note.note || ''} onChange={(e) => setNote({ ...note, note: e.target.value })} /></Field></>}
        <div className="row" style={{ gap: 8, marginTop: 10 }}><button className="btn ghost" disabled={busy || !mese} onClick={() => genera(false)}><Icon name="doc" />{busy ? 'Elaborazione…' : 'Genera il report'}</button>
          <button className="btn" disabled={busy || !mese} onClick={() => window.confirm(`Generare il report di ${meseEsteso(mese)} e inviarlo ai membri dell'ODV da ${data.casella}?`) && genera(true)}><Icon name="send" />Genera e invia ai membri</button></div>
      </Card>
      <Card title="Archivio dei flussi" icon="folder" flush>
        <div className="table-wrap"><table className="t"><thead><tr><th>Flusso</th><th>Origine</th><th>Generato</th><th>Invio ai membri</th><th /></tr></thead><tbody>
          {data.flussi.map((f) => <tr key={f.id}><td className="strong">{f.titolo}{f.tipo === 'COMUNICAZIONE' && f.testo ? <div className="small muted" style={{ fontWeight: 400, whiteSpace: 'pre-wrap' }}>{f.testo.slice(0, 220)}{f.testo.length > 220 ? '…' : ''}</div> : null}{f.sezioni_senza_dati > 0 && <div className="small" style={{ color: 'var(--amber, #b26a00)', fontWeight: 400 }}>{f.sezioni_senza_dati} sezioni senza dati</div>}</td>
            <td><Badge tone={f.origine === 'AUTOMATICO' ? 'teal' : 'grey'}>{f.origine === 'AUTOMATICO' ? 'Automatico' : 'A richiesta'}</Badge></td><td className="small">{itDataOra(f.generato_at)}<div className="muted">{f.generato_da}</div></td>
            <td className="small">{f.inviato_at ? <>{itDataOra(f.inviato_at)}<div className="muted">{f.destinatari}</div></> : <span className="muted">{f.invio_esito || 'non inviato'}</span>}</td>
            <td className="num" style={{ whiteSpace: 'nowrap' }}>{f.ha_pdf && <button className="btn sm ghost" onClick={() => apri(`${apiBase}/flussi/${f.id}/file.pdf`)}>PDF</button>} {f.ha_docx && <button className="btn sm ghost" onClick={() => apri(`${apiBase}/flussi/${f.id}/file.docx`)}>Word</button>} {f.allegato_nome && <button className="btn sm ghost" onClick={() => apri(`${apiBase}/flussi/${f.id}/file.allegato`)}>Allegato</button>}
              {!f.inviato_at && <button className="btn sm" disabled={busy} onClick={() => window.confirm('Inviare ai membri dell\'ODV?') && fai(() => api.post(`/flussi/${f.id}/invia`, {}), (x) => (x.inviato ? 'Inviato ai membri' : `Non inviato: ${x.motivo}`))}>Invia</button>}</td></tr>)}
          {!data.flussi.length && <tr><td colSpan={5} className="empty">Nessun flusso in archivio.</td></tr>}
        </tbody></table></div>
      </Card>
      {com && <Modal wide title="Comunicazione all'Organismo di Vigilanza" onClose={() => setCom(null)} footer={<><button className="btn ghost" onClick={() => setCom(null)}>Annulla</button><button className="btn" disabled={busy || com.titolo.trim().length < 3 || com.testo.trim().length < 3} onClick={inviaCom}>Invia ai membri e archivia</button></>}>
        <p className="small muted">Per informare l'ODV di un fatto rilevante fuori dal report periodico. Parte da {data.casella} ai membri e resta in archivio.</p>
        <Field label="Oggetto" required><input value={com.titolo} onChange={(e) => setCom({ ...com, titolo: e.target.value })} /></Field>
        <Field label="Testo" required><textarea rows={6} value={com.testo} onChange={(e) => setCom({ ...com, testo: e.target.value })} /></Field>
        <Field label="Allegato (facoltativo)"><input type="file" onChange={(e) => setCom({ ...com, file: e.target.files[0] })} /></Field>
      </Modal>}
    </div>
  );
}

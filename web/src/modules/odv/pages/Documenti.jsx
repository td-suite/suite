// Modello 231, Codice etico, Regolamento dell'ODV, atti di nomina: revisione in vigore e archivio delle precedenti.
import React, { useState } from 'react';
import { api, useApi, apiBase } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge, Field, Modal, useToast } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itData, itDataOra, KIND_DOC, apri } from '../util.js';

export default function Documenti({ u }) {
  const { data, error, reload } = useApi('/documenti'); const toast = useToast();
  const [nuovo, setNuovo] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const [mod, setMod] = useState(null);   // prima di ogni return: gli hook non possono stare dopo un'uscita anticipata (errore React 310, v0.99.60)
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  const carica = async () => { setErr(null); if (!nuovo.file) return setErr(new Error('Scegli il file')); setBusy(true);
    try { const fd = new FormData(); for (const k of ['kind', 'titolo', 'revisione', 'data_doc', 'approvato_da', 'note']) fd.append(k, nuovo[k] || ''); fd.append('file', nuovo.file); await api.upload('/documenti', fd); setNuovo(null); toast('Documento caricato'); reload(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  // correzione dei dati di un documento già caricato, senza ricaricare il file (v0.99.60)
  const apriMod = (d) => { setErr(null); setMod({ id: d.id, titolo: d.titolo || '', revisione: d.revisione || '', data_doc: d.data_doc ? String(d.data_doc).slice(0, 10) : '', approvato_da: d.approvato_da || '', note: d.note || '' }); };
  const salvaMod = async () => { setErr(null); setBusy(true); try { const { id, ...b } = mod; await api.put(`/documenti/${id}`, b); setMod(null); toast('Dati del documento aggiornati'); reload(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  const elimina = async (d) => { if (!window.confirm(`Eliminare "${d.titolo}" dall'archivio?`)) return; try { await api.del(`/documenti/${d.id}`); reload(); } catch (e) { toast(e.message); } };
  const apriNuovo = (kind) => setNuovo({ kind, titolo: kind === 'MODELLO_231' ? 'Modello di Organizzazione, Gestione e Controllo' : kind === 'CODICE_ETICO' ? 'Codice etico' : kind === 'REGOLAMENTO_ODV' ? 'Regolamento dell\'Organismo di Vigilanza' : '', revisione: '', data_doc: '', approvato_da: '', note: '', file: null });
  return (
    <div>
      <PageHead title="Modello 231 e documenti" icon="folder" sub="La revisione in vigore di ciascun documento e l'archivio delle precedenti. Caricando una nuova revisione, la precedente passa in archivio." actions={<button className="btn" onClick={() => apriNuovo('ALTRO')}><Icon name="upload" />Carica un documento</button>} />
      <div className="odv-doc" style={{ marginBottom: 14 }}>
        {['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV'].map((k) => { const c = data.find((d) => d.kind === k && d.corrente); const arch = data.filter((d) => d.kind === k && !d.corrente);
          return <Card key={k} title={KIND_DOC[k]} icon="doc" actions={<button className="btn sm ghost" onClick={() => apriNuovo(k)}>{c ? 'Nuova revisione' : 'Carica'}</button>}>
            {c ? <><div className="strong">{c.titolo}</div><div className="small muted">{c.revisione ? `Revisione ${c.revisione}` : 'Revisione non indicata'}{c.data_doc ? ` del ${itData(c.data_doc)}` : ''}{c.approvato_da ? ` · ${c.approvato_da}` : ''}</div>
              <div className="small muted">Caricato da {c.caricato_da} il {itDataOra(c.created_at)}</div>
              <button className="btn sm" style={{ marginTop: 10 }} onClick={() => apri(`${apiBase}/documenti/${c.id}/file`)}><Icon name="file" />Apri</button>{u.direzione && <button className="btn sm ghost" style={{ marginTop: 10, marginLeft: 6 }} onClick={() => apriMod(c)}>Correggi i dati</button>}</> : <div className="small muted">Non ancora caricato.</div>}
            {arch.length > 0 && <details style={{ marginTop: 10 }}><summary className="small muted" style={{ cursor: 'pointer' }}>Revisioni precedenti ({arch.length})</summary>{arch.map((d) => <div key={d.id} className="row small" style={{ marginTop: 4 }}><a href={`${apiBase}/documenti/${d.id}/file`} target="_blank" rel="noopener noreferrer">{d.revisione ? `rev. ${d.revisione}` : d.nome}</a><span className="muted">{itData(d.data_doc) || itDataOra(d.created_at)}</span><span className="spacer" />{u.direzione && <button className="iconbtn" onClick={() => elimina(d)} aria-label="Elimina"><Icon name="trash" /></button>}</div>)}</details>}
          </Card>; })}
      </div>
      <Card title="Atti di nomina e altri documenti" icon="folder" flush>
        <div className="table-wrap"><table className="t"><thead><tr><th>Tipo</th><th>Titolo</th><th>Revisione</th><th>Data</th><th>Caricato</th><th /></tr></thead><tbody>
          {data.filter((d) => ['NOMINA', 'ALTRO'].includes(d.kind)).map((d) => <tr key={d.id}><td><Badge>{KIND_DOC[d.kind]}</Badge></td><td className="strong">{d.titolo}{d.note && <div className="small muted">{d.note}</div>}</td><td>{d.revisione || ''}</td><td>{itData(d.data_doc)}</td><td className="small">{d.caricato_da}<div className="muted">{itDataOra(d.created_at)}</div></td>
            <td className="num" style={{ whiteSpace: 'nowrap' }}><button className="btn sm ghost" onClick={() => apri(`${apiBase}/documenti/${d.id}/file`)}>Apri</button>{u.direzione && <button className="btn sm ghost" onClick={() => apriMod(d)}>Correggi</button>}{u.direzione && <button className="iconbtn" onClick={() => elimina(d)} aria-label="Elimina"><Icon name="trash" /></button>}</td></tr>)}
          {!data.some((d) => ['NOMINA', 'ALTRO'].includes(d.kind)) && <tr><td colSpan={6} className="empty">Nessun documento. Qui vanno le delibere di nomina, le accettazioni dell'incarico, le relazioni periodiche.</td></tr>}
        </tbody></table></div>
      </Card>
      {mod && <Modal wide title="Correggi i dati del documento" onClose={() => setMod(null)} footer={<><button className="btn ghost" onClick={() => setMod(null)}>Annulla</button><button className="btn" disabled={busy} onClick={salvaMod}>{busy ? 'Salvo…' : 'Salva'}</button></>}>
        {err && <ErrorBox error={err} />}
        <p className="small muted">Il file resta quello caricato. La correzione viene annotata nel registro dell'Organismo con i valori di prima e di dopo.</p>
        <div className="form-grid">
          <Field label="Titolo" required><input value={mod.titolo} onChange={(e) => setMod({ ...mod, titolo: e.target.value })} /></Field>
          <Field label="Revisione"><input value={mod.revisione} placeholder="es. 01" onChange={(e) => setMod({ ...mod, revisione: e.target.value })} /></Field>
          <Field label="Data del documento"><input type="date" value={mod.data_doc} onChange={(e) => setMod({ ...mod, data_doc: e.target.value })} /></Field>
          <Field label="Approvato da"><input value={mod.approvato_da} placeholder="es. CdA del 31/07/2026" onChange={(e) => setMod({ ...mod, approvato_da: e.target.value })} /></Field>
        </div>
        <Field label="Note"><input value={mod.note} onChange={(e) => setMod({ ...mod, note: e.target.value })} /></Field>
      </Modal>}
      {nuovo && <Modal wide title="Carica un documento" onClose={() => setNuovo(null)} footer={<><button className="btn ghost" onClick={() => setNuovo(null)}>Annulla</button><button className="btn" disabled={busy} onClick={carica}>{busy ? 'Caricamento…' : 'Carica'}</button></>}>
        {err && <ErrorBox error={err} />}
        <div className="form-grid">
          <Field label="Tipo"><select value={nuovo.kind} onChange={(e) => setNuovo({ ...nuovo, kind: e.target.value })}>{Object.entries(KIND_DOC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Titolo" required><input value={nuovo.titolo} onChange={(e) => setNuovo({ ...nuovo, titolo: e.target.value })} /></Field>
          <Field label="Revisione"><input value={nuovo.revisione} placeholder="es. 01" onChange={(e) => setNuovo({ ...nuovo, revisione: e.target.value })} /></Field>
          <Field label="Data del documento"><input type="date" value={nuovo.data_doc} onChange={(e) => setNuovo({ ...nuovo, data_doc: e.target.value })} /></Field>
          <Field label="Approvato da"><input value={nuovo.approvato_da} placeholder="es. CdA del 12/05/2026" onChange={(e) => setNuovo({ ...nuovo, approvato_da: e.target.value })} /></Field>
          <Field label="File" required><input type="file" onChange={(e) => setNuovo({ ...nuovo, file: e.target.files[0] })} /></Field>
        </div>
        <Field label="Note"><input value={nuovo.note} onChange={(e) => setNuovo({ ...nuovo, note: e.target.value })} /></Field>
      </Modal>}
    </div>
  );
}

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs, BASE, API_BASE } from '../api.js';
import { useAuth, canWrite } from '../auth.jsx';
import { useApi, Card, Field, ErrorBox, Loading, Empty, Badge, Modal, ConfirmModal, useToast, Icon } from '../components/ui.jsx';
import { itDate, CV_STATUS } from '../format.js';
import FunzioniCv, { PuntoZero } from '../components/FunzioniCv.jsx';

const ESITO = { COLLOQUIO: ['Da incontrare', 'green'], IN_EVIDENZA: ['Da tenere in evidenza', 'blue'], NON_IN_LINEA: ['Non in linea', 'red'] };

export default function CvBox() {
  const { user } = useAuth();
  const toast = useToast();
  const writer = canWrite(user);
  const [f, setF] = useState({ q: '', status: '', area_id: '', funzione_id: '' });
  const gestisce = ['ADMIN', 'HR'].includes(user?.role);
  const funz = useApi(gestisce ? '/scouting/cv-funzioni' : null);
  const funzioni = (funz.data?.funzioni || []).filter((x) => x.active);
  const list = useApi(`/scouting/cv${qs(f)}`);
  const areas = useApi('/areas');
  const settings = useApi('/settings');
  const inbox = useApi('/scouting/cv-inbox');
  const [polling, setPolling] = useState(false);
  const [test, setTest] = useState(null);
  const testNow = async () => { setPolling(true); try { setTest(await api.post('/scouting/cv-inbox/test')); } catch (e) { toast(e.message, 'err'); } setPolling(false); };
  const pollNow = async () => { setPolling(true); try { const r = await api.post('/scouting/cv-inbox/poll'); toast(r.skipped ? `Lettura non eseguita: ${r.skipped.replace(/_/g, ' ')}` : `${r.created} CV nuovi su ${r.fetched} email lette`); inbox.reload(); list.reload(); } catch (e) { toast(e.message, 'err'); } setPolling(false); };
  const [modal, setModal] = useState(null);
  const [sel, setSel] = useState(null);
  const cur = sel && (list.data || []).find((c) => c.id === sel);
  const analyze = async (id) => { try { await api.post(`/scouting/cv/${id}/analyze`); toast('Sintesi aggiornata'); list.reload(); } catch (e) { toast(e.message, 'err'); } };
  const upd = async (id, body) => { const r = await api.put(`/scouting/cv/${id}`, body); const n = r.notifica?.responsabili || []; toast(n.length ? `Salvato. Candidatura notificata a ${n.map((x) => x.nome).join(', ')}` : 'Salvato'); list.reload(); };
  const notifica = async (id) => { try { const r = await api.post(`/scouting/cv/${id}/notifica`); toast(r.responsabili.length ? `Notificata a ${r.responsabili.map((x) => x.nome).join(', ')}` : r.da_smistare ? 'Nessuna funzione: segnalata a chi smista' : 'Nessun responsabile per questa funzione', r.responsabili.length ? undefined : 'err'); list.reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>CV Box</h1><div className="sub">Repository dei curriculum ricevuti, con sintesi del profilo e area di potenziale destinazione.{settings.data?.aiEnabled ? ' La sintesi viene proposta automaticamente al caricamento.' : ' Sintesi automatica non attiva (chiave Anthropic in Amministrazione > Impostazioni > Integrazioni): la sintesi si scrive a mano.'}</div></div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {gestisce && <button className="btn ghost" onClick={() => setModal('funzioni')}>Funzioni e responsabili</button>}
          {gestisce && <button className="btn ghost" onClick={() => setModal('zero')}>Punto zero</button>}
          {writer && <button className="btn" onClick={() => setModal('upload')}><Icon name="upload" />Carica CV</button>}
        </div>
      </div>
      {inbox.data && (
        <div className={`alert ${inbox.data.configured && inbox.data.enabled && !inbox.data.last_error ? 'info' : 'warn'} small`} style={{ marginBottom: 12 }}>
          <Icon name="mail" size={18} />
          <span>
            {inbox.data.configured
              ? <>Casella <b>{inbox.data.mailbox}</b>{inbox.data.real_mailbox ? <> (letta da <b>{inbox.data.real_mailbox}</b>)</> : null}: {inbox.data.enabled ? 'letta ogni 10 minuti' : 'lettura disattivata (Impostazioni)'}; i CV allegati alle email entrano qui da soli ({inbox.data.imported} finora).{inbox.data.last_poll ? ` Ultima lettura ${new Date(inbox.data.last_poll).toLocaleString('it-IT')}.` : ' Nessuna lettura ancora eseguita.'}{inbox.data.last_error ? ` Ultimo errore: ${inbox.data.last_error}` : ''}</>
              : <>Casella <b>{inbox.data.mailbox}</b> non collegata: mancano le credenziali Microsoft della Suite (Entra) con il permesso Mail.Read sulla casella. Fino ad allora i CV si caricano a mano.</>}
          </span>
          {writer && inbox.data.configured && <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}><button className="btn sm ghost" disabled={polling} onClick={testNow}>Prova la casella</button><button className="btn sm ghost" disabled={polling} onClick={pollNow}>{polling ? 'In corso' : 'Leggi ora'}</button></span>}
        </div>
      )}
      {test && (
        <div className="card" style={{ padding: 12, marginBottom: 12 }}>
          <div className="strong" style={{ marginBottom: 6 }}>Prova della casella: {test.ok ? 'tutto a posto' : 'bloccata al passaggio segnato'}</div>
          {test.steps.map((st, i) => <div key={i} className="small" style={{ display: 'flex', gap: 8, padding: '3px 0' }}><Badge tone={st.ok ? 'green' : 'red'} dot={false}>{st.ok ? 'ok' : 'no'}</Badge><span><b>{st.step}</b> · {st.detail}</span></div>)}
        </div>
      )}
      <div className="filters">
        <Field label="Cerca"><input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Nome, ruolo, parole della sintesi" /></Field>
        <Field label="Stato"><select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Tutti</option>{Object.entries(CV_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
        {gestisce && <Field label="Funzione"><select value={f.funzione_id} onChange={(e) => setF({ ...f, funzione_id: e.target.value })}><option value="">Tutte</option><option value="0">Senza funzione</option>{funzioni.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
        <Field label="Area"><select value={f.area_id} onChange={(e) => setF({ ...f, area_id: e.target.value })}><option value="">Tutte</option>{(areas.data || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
      </div>
      <ErrorBox error={list.error} />
      <div className="grid g3" style={{ gridTemplateColumns: cur ? '1.4fr 1fr' : '1fr' }}>
        <Card flush>
          {!list.data ? <Loading /> : !list.data.length ? <Empty>Nessun CV in archivio</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Candidato</th><th>Area / ruolo</th><th>Funzione</th><th>Ricevuto</th><th>Valutazioni</th><th>Stato</th></tr></thead>
              <tbody>{list.data.map((c) => (
                <tr key={c.id} className="click" onClick={() => setSel(c.id === sel ? null : c.id)} style={c.id === sel ? { background: 'var(--teal-050)' } : undefined}>
                  <td><div className="strong">{c.last_name || '–'} {c.first_name || ''}</div><div className="small muted">{c.email}{c.phone ? ` · ${c.phone}` : ''}</div></td>
                  <td>{c.area_name || <span className="muted">–</span>}<div className="small muted">{c.role_target}</div></td>
                  <td className="small">{c.funzione_name || <Badge tone="amber">Da smistare</Badge>}</td>
                  <td>{itDate(c.received_at)}</td>
                  <td>{c.val_attese ? <Badge tone={c.val_completate >= c.val_attese ? 'green' : c.val_completate ? 'mauve' : 'grey'}>{c.val_completate} su {c.val_attese}</Badge> : <span className="muted">–</span>}</td>
                  <td><Badge tone={CV_STATUS[c.status]?.tone}>{CV_STATUS[c.status]?.label}</Badge></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </Card>
        {cur && (
          <Card title={`${cur.last_name || ''} ${cur.first_name || ''}`.trim() || cur.filename} actions={<button className="iconbtn" onClick={() => setSel(null)}>✕</button>}>
            <div className="row" style={{ marginBottom: 10 }}>
              {cur.filename && <a className="btn sm ghost" href={`${API_BASE}/scouting/cv/${cur.id}/download?inline=1`} target="_blank" rel="noreferrer">Apri CV</a>}
              {writer && settings.data?.aiEnabled && <button className="btn sm ghost" onClick={() => analyze(cur.id)}>Rigenera sintesi</button>}
              {writer && cur.status !== 'CONVERTITO' && <Link className="btn sm" to={`${BASE}/scouting/lettere/nuova?cv_id=${cur.id}`}>Lettera di impegno</Link>}
              {cur.resource_id && <Link className="btn sm ghost" to={`${BASE}/risorse/${cur.resource_id}`}>Apri risorsa</Link>}
            </div>
            <ValutazioniCv key={`${cur.id}:${cur.val_completate}:${cur.funzione_id}`} c={cur} writer={writer} onNotifica={() => notifica(cur.id)} />
            <CvEditor c={cur} areas={areas.data || []} funzioni={funzioni} writer={writer} onSave={(body) => upd(cur.id, body)} />
            {writer && <div style={{ marginTop: 12 }}><button className="btn sm danger" onClick={() => setModal({ del: cur })}>Elimina CV</button></div>}
          </Card>
        )}
      </div>
      {modal === 'funzioni' && <FunzioniCv onClose={() => { setModal(null); funz.reload(); list.reload(); }} />}
      {modal === 'zero' && <PuntoZero onClose={() => { setModal(null); list.reload(); }} />}
      {modal === 'upload' && <UploadCv areas={areas.data || []} onClose={() => setModal(null)} onSaved={(r) => { setModal(null); list.reload(); toast(r.ai_used ? 'CV caricato e sintesi generata' : r.ai_error ? `CV caricato, sintesi non riuscita: ${r.ai_error}` : 'CV caricato', r.ai_error ? 'err' : undefined); }} />}
      {modal?.del && <ConfirmModal danger title="Elimina CV" text="Eliminare il CV dall'archivio?" confirmText="Elimina" onClose={() => setModal(null)} onConfirm={async () => { await api.del(`/scouting/cv/${modal.del.id}`); setSel(null); list.reload(); }} />}
    </div>
  );
}

// Valutazioni dei responsabili di funzione sul CV: chi ha valutato, con quale esito, chi manca
function ValutazioniCv({ c, writer, onNotifica }) {
  const v = useApi(`/scouting/cv/${c.id}/valutazioni`);
  if (!v.data) return null;
  const { valutazioni, in_attesa: attesa } = v.data;
  return (
    <div className="card" style={{ padding: 12, marginBottom: 12, background: 'var(--grey-050, #f6f7f8)' }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <div className="strong">Valutazione dei responsabili{c.funzione_name ? ` · ${c.funzione_name}` : ''}</div>
        {writer && <button className="btn sm ghost" onClick={onNotifica} title="Invia di nuovo la candidatura ai responsabili della funzione">Notifica ai responsabili</button>}
      </div>
      {!c.funzione_id && <div className="small amber">Nessuna funzione: scegli la funzione qui sotto e salva, i responsabili vengono avvisati.</div>}
      {valutazioni.map((x, i) => (
        <div key={i} className="small" style={{ padding: '5px 0', borderTop: i ? '1px solid var(--line, #e6e8eb)' : 'none' }}>
          <b>{x.nome}</b> · <Badge tone={ESITO[x.esito]?.[1]}>{ESITO[x.esito]?.[0] || x.esito}</Badge> {x.rating ? '★'.repeat(x.rating) + '☆'.repeat(5 - x.rating) : ''} <span className="muted">{itDate(String(x.completata_il).slice(0, 10))}</span>
          {x.note && <div style={{ whiteSpace: 'pre-wrap', marginTop: 2 }}>{x.note}</div>}
        </div>))}
      {attesa.length > 0 && <div className="small muted" style={{ marginTop: 6 }}>In attesa di: {attesa.map((x) => `${x.nome}${x.notificata_il ? '' : ' (non ancora avvisato)'}`).join(', ')}</div>}
      {c.funzione_id && !valutazioni.length && !attesa.length && <div className="small muted">Nessun responsabile per questa funzione.</div>}
    </div>
  );
}

function CvEditor({ c, areas, funzioni = [], writer, onSave }) {
  const [v, setV] = useState(c);
  const [err, setErr] = useState(null);
  React.useEffect(() => setV(c), [c]);
  const save = async () => { try { setErr(null); await onSave({ last_name: v.last_name, first_name: v.first_name, email: v.email, phone: v.phone, area_id: v.area_id || null, ...(v.funzione_id !== c.funzione_id && v.funzione_id ? { funzione_id: v.funzione_id } : {}), role_target: v.role_target, summary: v.summary, interview_notes: v.interview_notes || null, rating: v.rating || null, status: v.status, source: v.source }); } catch (e) { setErr(e); } };
  const s = (k, x) => setV({ ...v, [k]: x });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {c.ai_status === 'ERRORE' && <div className="alert warn"><div><strong>Sintesi del profilo non ancora fatta.</strong> {c.ai_error || 'Errore non precisato'}. La Suite la ritenta da sola ogni 30 minuti; la rilanci subito con "Rigenera sintesi".</div></div>}
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Cognome"><input value={v.last_name || ''} onChange={(e) => s('last_name', e.target.value)} disabled={!writer} /></Field>
        <Field label="Nome"><input value={v.first_name || ''} onChange={(e) => s('first_name', e.target.value)} disabled={!writer} /></Field>
        <Field label="Email"><input value={v.email || ''} onChange={(e) => s('email', e.target.value)} disabled={!writer} /></Field>
        <Field label="Telefono"><input value={v.phone || ''} onChange={(e) => s('phone', e.target.value)} disabled={!writer} /></Field>
        <Field label="Area di potenziale destinazione"><select value={v.area_id || ''} onChange={(e) => s('area_id', e.target.value ? Number(e.target.value) : null)} disabled={!writer}><option value="">–</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Field label="Ruolo potenziale"><RuoloSelect value={v.role_target || ''} onChange={(x) => s('role_target', x)} disabled={!writer} /></Field>
        {funzioni.length > 0 && <Field label="Funzione che valuta" help="Cambiandola, i responsabili della nuova funzione ricevono la candidatura"><select value={v.funzione_id || ''} onChange={(e) => s('funzione_id', e.target.value ? Number(e.target.value) : null)} disabled={!writer}><option value="">Da smistare</option>{funzioni.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
        <Field label="Voto di sintesi (1-5)" help="Vuoto all'ingresso: lo si compila dopo le valutazioni dei responsabili"><select value={v.rating || ''} onChange={(e) => s('rating', e.target.value ? Number(e.target.value) : null)} disabled={!writer}><option value="">–</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></Field>
        <Field label="Stato"><select value={v.status} onChange={(e) => s('status', e.target.value)} disabled={!writer}>{Object.entries(CV_STATUS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></Field>
        <Field label="Fonte"><input value={v.source || ''} onChange={(e) => s('source', e.target.value)} disabled={!writer} placeholder="es. LinkedIn, candidatura spontanea, segnalazione" /></Field>
      </div>
      <Field label="Sintesi del profilo"><textarea value={v.summary || ''} onChange={(e) => s('summary', e.target.value)} disabled={!writer} style={{ minHeight: 160 }} /></Field>
      <Field label="Note dal colloquio" help="Campo libero: impressioni, disponibilità, aspettative economiche, esito"><textarea value={v.interview_notes || ''} onChange={(e) => s('interview_notes', e.target.value)} disabled={!writer} style={{ minHeight: 120 }} placeholder="es. Colloquio del 11/10 con Zezza: ..." /></Field>
      {writer && <div><button className="btn" onClick={save}>Salva</button></div>}
    </div>
  );
}

function UploadCv({ areas, onClose, onSaved }) {
  const [file, setFile] = useState(null);
  const [f, setF] = useState({ last_name: '', first_name: '', area_id: '', role_target: '', source: '', received_at: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { const fd = new FormData(); if (file) fd.append('file', file); for (const [k, v] of Object.entries(f)) if (v) fd.append(k, v); const r = await api.upload('/scouting/cv', fd); onSaved(r); } catch (e) { setErr(e); }
    setBusy(false);
  };
  return <Modal title="Carica CV" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" disabled={busy} onClick={save}>{busy ? 'Analisi in corso…' : 'Carica'}</button></>}>
    <ErrorBox error={err} />
    <div className="form-grid">
      <Field label="File CV (PDF)" className="span2"><input type="file" accept="application/pdf,.doc,.docx,.txt" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
      <Field label="Cognome" help="Se vuoto, provato dal CV"><input value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} /></Field>
      <Field label="Nome"><input value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} /></Field>
      <Field label="Area di potenziale destinazione"><select value={f.area_id} onChange={(e) => setF({ ...f, area_id: e.target.value })}><option value="">–</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
      <Field label="Ruolo potenziale"><RuoloSelect value={f.role_target || ''} onChange={(x) => setF({ ...f, role_target: x })} /></Field>
      <Field label="Fonte"><input value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} /></Field>
      <Field label="Data ricezione"><input type="date" value={f.received_at} onChange={(e) => setF({ ...f, received_at: e.target.value })} /></Field>
    </div>
  </Modal>;
}

// v0.99.31 (CEO): il ruolo potenziale si sceglie dal catalogo dei ruoli (Amministrazione), lo stesso dell'anagrafica dipendenti.
// Un valore già presente e fuori catalogo (scritto a mano o proposto dalla lettura automatica del CV) resta visibile finché non lo si sostituisce.
function RuoloSelect({ value, onChange, disabled }) {
  const roles = useApi('/job-roles');
  const nomi = (roles.data || []).map((r) => r.name);
  const fuori = value && roles.data && !nomi.some((n) => n.toLowerCase() === value.toLowerCase());
  const scelto = nomi.find((n) => n.toLowerCase() === value.toLowerCase()) || value;
  return (
    <select value={scelto} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      <option value="">–</option>
      {fuori && <option value={value}>{value} (fuori catalogo)</option>}
      {nomi.map((n) => <option key={n} value={n}>{n}</option>)}
    </select>
  );
}

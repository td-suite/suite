// Piano di vigilanza (riservato ai membri), rilievi e azioni correttive, registro delle attività, rimando al canale di segnalazione.
import React, { useState } from 'react';
import { api, useApi } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge, Field, Modal, useToast } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itData, itDataOra, oggi } from '../util.js';

const ST_A = { PIANIFICATA: ['Pianificata', 'grey'], IN_CORSO: ['In corso', 'blue'], CONCLUSA: ['Conclusa', 'green'], ANNULLATA: ['Annullata', 'red'] };
const ST_R = { APERTO: ['Aperto', 'red'], IN_CORSO: ['In corso', 'blue'], CHIUSO: ['Chiuso', 'green'] };
const GRAV = { BASSA: 'grey', MEDIA: 'blue', ALTA: 'red' };
const AREE = ['Rapporti con la Pubblica Amministrazione', 'Reati societari e bilancio', 'Salute e sicurezza sul lavoro', 'Ambiente e rifiuti sanitari', 'Privacy e reati informatici', 'Acquisti e consulenze', 'Gestione del personale', 'Flussi finanziari e antiriciclaggio', 'Autorizzazioni sanitarie e accreditamento', 'Formazione sul Modello'];

export function Piano() {
  const [anno, setAnno] = useState(Number(oggi().slice(0, 4))); const { data, error, reload } = useApi(`/attivita?anno=${anno}`, [anno]); const membri = useApi('/membri'); const toast = useToast();
  const [e, setE] = useState(null); const [err, setErr] = useState(null);
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  const salva = async () => { setErr(null); try { const b = { anno: Number(e.anno), area: e.area || null, titolo: e.titolo, descrizione: e.descrizione || null, membro_id: e.membro_id ? Number(e.membro_id) : null, scadenza: e.scadenza ? String(e.scadenza).slice(0, 10) : '', stato: e.stato, esito: e.esito || null };
    if (e.id) await api.put(`/attivita/${e.id}`, b); else await api.post('/attivita', b); setE(null); toast('Attività salvata'); reload(); } catch (x) { setErr(x); } };
  const s = (k, v) => setE((x) => ({ ...x, [k]: v }));
  return (
    <div>
      <PageHead title="Piano di vigilanza" icon="list" sub="Verifiche programmate dall'Organismo sulle aree a rischio del Modello. Riservato ai membri." actions={<><select value={anno} onChange={(ev) => setAnno(Number(ev.target.value))}>{[anno - 1, anno, anno + 1].map((a) => <option key={a}>{a}</option>)}</select><button className="btn" onClick={() => setE({ anno, area: '', titolo: '', descrizione: '', membro_id: '', scadenza: '', stato: 'PIANIFICATA', esito: '' })}><Icon name="plus" />Nuova attività</button></>} />
      <Card title={`Attività ${anno}`} icon="list" flush><div className="table-wrap"><table className="t"><thead><tr><th>Area</th><th>Attività</th><th>Incaricato</th><th>Scadenza</th><th>Stato</th><th>Esito</th></tr></thead><tbody>
        {data.map((a) => <tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => setE({ ...a, membro_id: a.membro_id || '', area: a.area || '', descrizione: a.descrizione || '', esito: a.esito || '', scadenza: a.scadenza || '' })}><td className="small">{a.area || ''}</td><td className="strong">{a.titolo}{a.descrizione && <div className="small muted" style={{ fontWeight: 400 }}>{a.descrizione}</div>}</td><td>{a.cognome ? `${a.nome} ${a.cognome}` : ''}</td>
          <td style={a.scadenza && a.scadenza < oggi() && !['CONCLUSA', 'ANNULLATA'].includes(a.stato) ? { color: 'var(--red)' } : null}>{itData(a.scadenza)}</td><td><Badge tone={ST_A[a.stato][1]}>{ST_A[a.stato][0]}</Badge></td><td className="small">{a.esito || ''}</td></tr>)}
        {!data.length && <tr><td colSpan={6} className="empty">Nessuna attività pianificata per il {anno}.</td></tr>}
      </tbody></table></div></Card>
      {e && <Modal wide title={e.id ? 'Attività di vigilanza' : 'Nuova attività di vigilanza'} onClose={() => setE(null)} footer={<>{e.id && <button className="btn ghost" style={{ color: 'var(--red)' }} onClick={async () => { if (window.confirm('Eliminare l\'attività?')) { await api.del(`/attivita/${e.id}`); setE(null); reload(); } }}>Elimina</button>}<span className="spacer" /><button className="btn ghost" onClick={() => setE(null)}>Annulla</button><button className="btn" disabled={!e.titolo.trim()} onClick={salva}>Salva</button></>}>
        {err && <ErrorBox error={err} />}
        <div className="form-grid">
          <Field label="Area a rischio"><input list="odv-aree" value={e.area} onChange={(ev) => s('area', ev.target.value)} /><datalist id="odv-aree">{AREE.map((a) => <option key={a} value={a} />)}</datalist></Field>
          <Field label="Attività" required><input value={e.titolo} onChange={(ev) => s('titolo', ev.target.value)} /></Field>
          <Field label="Incaricato"><select value={e.membro_id} onChange={(ev) => s('membro_id', ev.target.value)}><option value="">Tutto l'Organismo</option>{(membri.data || []).filter((m) => m.attivo).map((m) => <option key={m.id} value={m.id}>{m.nome} {m.cognome}</option>)}</select></Field>
          <Field label="Scadenza"><input type="date" value={String(e.scadenza || '').slice(0, 10)} onChange={(ev) => s('scadenza', ev.target.value)} /></Field>
          <Field label="Stato"><select value={e.stato} onChange={(ev) => s('stato', ev.target.value)}>{Object.entries(ST_A).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></Field>
          <Field label="Anno"><input type="number" value={e.anno} onChange={(ev) => s('anno', ev.target.value)} /></Field>
        </div>
        <Field label="Descrizione"><textarea rows={2} value={e.descrizione} onChange={(ev) => s('descrizione', ev.target.value)} /></Field>
        <Field label="Esito della verifica"><textarea rows={3} value={e.esito} onChange={(ev) => s('esito', ev.target.value)} /></Field>
      </Modal>}
    </div>
  );
}

export function Rilievi({ u }) {
  const { data, error, reload } = useApi('/rilievi'); const toast = useToast(); const [e, setE] = useState(null); const [err, setErr] = useState(null);
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  const salva = async () => { setErr(null); try {
    if (!u.isMembro) await api.put(`/rilievi/${e.id}/riscontro`, { riscontro: e.riscontro });
    else { const b = { titolo: e.titolo, descrizione: e.descrizione || null, gravita: e.gravita, destinatario: e.destinatario || null, azione: e.azione || null, scadenza: e.scadenza ? String(e.scadenza).slice(0, 10) : '', stato: e.stato, riscontro: e.riscontro || null }; if (e.id) await api.put(`/rilievi/${e.id}`, b); else await api.post('/rilievi', b); }
    setE(null); toast('Rilievo salvato'); reload(); } catch (x) { setErr(x); } };
  const s = (k, v) => setE((x) => ({ ...x, [k]: v })); const ro = !u.isMembro;
  return (
    <div>
      <PageHead title="Rilievi e azioni" icon="alert" sub={u.isMembro ? 'Rilievi dell\'Organismo alle funzioni aziendali, azione richiesta, scadenza e riscontro' : 'Rilievi dell\'Organismo di Vigilanza: la Direzione li legge e scrive il riscontro; li chiude l\'Organismo'} actions={u.isMembro && <button className="btn" onClick={() => setE({ titolo: '', descrizione: '', gravita: 'MEDIA', destinatario: '', azione: '', scadenza: '', stato: 'APERTO', riscontro: '' })}><Icon name="plus" />Nuovo rilievo</button>} />
      <Card title="Rilievi" icon="alert" flush><div className="table-wrap"><table className="t"><thead><tr><th>Rilievo</th><th>Rilevanza</th><th>Destinatario</th><th>Azione richiesta</th><th>Scadenza</th><th>Stato</th><th>Riscontro</th></tr></thead><tbody>
        {data.map((x) => <tr key={x.id} style={{ cursor: 'pointer' }} onClick={() => setE({ ...Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v ?? ''])) })}><td className="strong">{x.titolo}{x.descrizione && <div className="small muted" style={{ fontWeight: 400 }}>{x.descrizione}</div>}</td><td><Badge tone={GRAV[x.gravita]}>{x.gravita.toLowerCase()}</Badge></td><td>{x.destinatario || ''}</td><td className="small">{x.azione || ''}</td>
          <td style={x.scadenza && x.scadenza < oggi() && x.stato !== 'CHIUSO' ? { color: 'var(--red)' } : null}>{itData(x.scadenza)}</td><td><Badge tone={ST_R[x.stato][1]}>{ST_R[x.stato][0]}</Badge></td><td className="small">{x.riscontro || ''}</td></tr>)}
        {!data.length && <tr><td colSpan={7} className="empty">Nessun rilievo.</td></tr>}
      </tbody></table></div></Card>
      {e && <Modal wide title={e.id ? 'Rilievo' : 'Nuovo rilievo'} onClose={() => setE(null)} footer={<><button className="btn ghost" onClick={() => setE(null)}>Chiudi</button>{(u.isMembro || (u.direzione && e.stato !== 'CHIUSO')) && <button className="btn" disabled={u.isMembro ? !String(e.titolo).trim() : !String(e.riscontro).trim()} onClick={salva}>{u.isMembro ? 'Salva' : 'Salva il riscontro'}</button>}</>}>
        {err && <ErrorBox error={err} />}
        <div className="form-grid">
          <Field label="Rilievo" required><input disabled={ro} value={e.titolo} onChange={(ev) => s('titolo', ev.target.value)} /></Field>
          <Field label="Rilevanza"><select disabled={ro} value={e.gravita} onChange={(ev) => s('gravita', ev.target.value)}><option value="BASSA">Bassa</option><option value="MEDIA">Media</option><option value="ALTA">Alta</option></select></Field>
          <Field label="Destinatario"><input disabled={ro} value={e.destinatario} placeholder="Funzione aziendale" onChange={(ev) => s('destinatario', ev.target.value)} /></Field>
          <Field label="Scadenza"><input type="date" disabled={ro} value={String(e.scadenza || '').slice(0, 10)} onChange={(ev) => s('scadenza', ev.target.value)} /></Field>
          <Field label="Stato"><select disabled={ro} value={e.stato} onChange={(ev) => s('stato', ev.target.value)}>{Object.entries(ST_R).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></Field>
        </div>
        <Field label="Descrizione"><textarea rows={3} disabled={ro} value={e.descrizione} onChange={(ev) => s('descrizione', ev.target.value)} /></Field>
        <Field label="Azione richiesta"><textarea rows={2} disabled={ro} value={e.azione} onChange={(ev) => s('azione', ev.target.value)} /></Field>
        <Field label="Riscontro della funzione"><textarea rows={3} disabled={e.stato === 'CHIUSO' && ro} value={e.riscontro} onChange={(ev) => s('riscontro', ev.target.value)} /></Field>
      </Modal>}
    </div>
  );
}

export function Registro() {
  const { data, error } = useApi('/registro');
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  return (<div><PageHead title="Registro attività" icon="clock" sub="Ogni operazione fatta nel widget, con utente, giorno e ora. Riservato ai membri." />
    <Card flush><div className="table-wrap"><table className="t"><thead><tr><th>Quando</th><th>Utente</th><th>Operazione</th><th>Dettaglio</th></tr></thead><tbody>
      {data.map((x) => <tr key={x.id}><td className="small" style={{ whiteSpace: 'nowrap' }}>{itDataOra(x.at)}</td><td>{x.utente}</td><td className="small">{x.azione.replace(/_/g, ' ').toLowerCase()}</td><td className="small muted">{x.dettaglio ? Object.entries(x.dettaglio).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' · ') : ''}</td></tr>)}
    </tbody></table></div></Card></div>);
}

export function Segnalazioni({ u }) {
  return (<div><PageHead title="Segnalazioni" icon="external" sub="Canale di segnalazione degli illeciti (whistleblowing, D.Lgs. 24/2023)" />
    <Card title="Canale di segnalazione" icon="shield">
      <p>Le segnalazioni non passano dalla Suite: Toscana Diagnostica usa un canale dedicato, esterno, che tutela la riservatezza di chi segnala.</p>
      <a className="btn" href={u.segnalazioniUrl} target="_blank" rel="noopener noreferrer"><Icon name="external" />Apri il canale di segnalazione</a>
      <p className="small muted" style={{ marginTop: 12 }}>{u.segnalazioniUrl}</p>
    </Card></div>);
}

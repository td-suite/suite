// Membri dell'ODV: profilo, CV, carica e durata; accesso alla Suite con il profilo Membro (per gli esterni si crea l'utente).
import React, { useState } from 'react';
import { api, useApi, apiBase } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge, Field, Modal, useToast } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itData, itDataOra, nomeM, CARICA, apri } from '../util.js';

const VUOTO = { cognome: '', nome: '', tipo: 'ESTERNO', carica: 'MEMBRO', email: '', telefono: '', qualifica: '', profilo: '', nominato_il: '', scadenza: '', attivo: true, cessato_il: '' };
export default function Membri({ u }) {
  const { data, error, reload } = useApi('/membri'); const toast = useToast();
  const [edit, setEdit] = useState(null); const [err, setErr] = useState(null); const [esito, setEsito] = useState(null);
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  const salva = async () => { setErr(null); try { const b = { ...edit, person_id: edit.person_id ?? null }; for (const k of ['id', 'ha_cv', 'cv_nome', 'cv_at', 'accesso', 'anagrafica']) delete b[k]; b.person_id = b.person_id === '' ? null : b.person_id;
    for (const k of ['nominato_il', 'scadenza', 'cessato_il']) b[k] = b[k] ? String(b[k]).slice(0, 10) : '';
    if (edit.id) await api.put(`/membri/${edit.id}`, b); else await api.post('/membri', b); setEdit(null); toast('Membro salvato'); reload(); } catch (e) { setErr(e); } };
  const cv = async (m, file) => { if (!file) return; const fd = new FormData(); fd.append('file', file); try { await api.upload(`/membri/${m.id}/cv`, fd); toast('CV caricato'); reload(); } catch (e) { toast(e.message); } };
  const accesso = async (m) => { try { setEsito(await api.post(`/membri/${m.id}/accesso`, {})); reload(); } catch (e) { setEsito({ messaggio: e.message, errore: true }); } };
  const s = (k, v) => setEdit((x) => ({ ...x, [k]: v }));
  return (
    <div>
      <PageHead title="Membri dell'Organismo di Vigilanza" icon="users" sub="Composizione, profilo professionale, CV e accesso alla Suite" actions={u.direzione && <button className="btn" onClick={() => setEdit({ ...VUOTO })}><Icon name="plus" />Nuovo membro</button>} />
      <div className="odv-membri">
        {data.map((m) => (
          <Card key={m.id} title={nomeM(m)} icon="user" actions={u.direzione && <button className="btn sm ghost" onClick={() => setEdit({ ...VUOTO, ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v ?? ''])), attivo: m.attivo })}>Modifica</button>}>
            <div className="row" style={{ gap: 6, marginBottom: 8, flexWrap: 'wrap' }}><Badge tone={m.carica === 'PRESIDENTE' ? 'teal' : 'grey'}>{CARICA(m)}</Badge>{!m.attivo && <Badge tone="red">Cessato</Badge>}
              <Badge tone={m.accesso?.profilo === 'MEMBRO' ? 'green' : 'grey'}>{m.accesso?.profilo === 'MEMBRO' ? 'Accesso attivo' : m.accesso?.utente ? 'Utente senza profilo ODV' : 'Senza accesso'}</Badge></div>
            {m.qualifica && <div className="strong">{m.qualifica}</div>}
            {m.anagrafica && <div className="small muted">Scheda collegata all'anagrafica{m.anagrafica.sede ? ` · ${m.anagrafica.sede}` : ''}{u.adminSuite && ['DIPENDENTE', 'LP', 'MEDICO', 'SANITARIO', 'TIROCINANTE'].includes(m.anagrafica.rapporto) ? <> · <a href={`/contracts/risorse/${m.anagrafica.person_id}`}>apri in Gestione del Personale</a></> : null}</div>}
            <div className="small muted">{m.email || 'email non indicata'}{m.telefono ? ` · ${m.telefono}` : ''}</div>
            <div className="small muted">{m.nominato_il ? `Nominato il ${itData(m.nominato_il)}` : 'Data di nomina non indicata'}{m.scadenza ? ` · in carica fino al ${itData(m.scadenza)}` : ''}</div>
            {m.profilo && <p className="small" style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{m.profilo}</p>}
            <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {m.ha_cv ? <button className="btn sm ghost" onClick={() => apri(`${apiBase}/membri/${m.id}/cv`)} title={`${m.cv_nome || ''} · caricato il ${itDataOra(m.cv_at)}`}><Icon name="file" />Apri il CV</button> : <span className="small muted">CV non caricato</span>}
              {(u.direzione || u.membroId === m.id) && <label className="btn sm ghost" style={{ cursor: 'pointer' }}><Icon name="upload" />{m.ha_cv ? 'Sostituisci CV' : 'Carica CV'}<input type="file" hidden accept=".pdf,.doc,.docx" onChange={(e) => cv(m, e.target.files[0])} /></label>}
              {u.adminSuite && m.attivo && m.accesso?.profilo !== 'MEMBRO' && <button className="btn sm" disabled={!m.email} title={m.email ? '' : 'Inserisci prima l\'email'} onClick={() => accesso(m)}><Icon name="key" />{m.accesso?.utente ? 'Assegna il profilo Membro' : 'Crea l\'accesso'}</button>}
            </div>
          </Card>))}
      </div>
      {edit && <Modal wide title={edit.id ? `Modifica ${edit.nome} ${edit.cognome}` : 'Nuovo membro'} onClose={() => setEdit(null)} footer={<><button className="btn ghost" onClick={() => setEdit(null)}>Annulla</button><button className="btn" onClick={salva}>Salva</button></>}>
        {err && <ErrorBox error={err} />}
        <div className="form-grid">
          <Field label="Cognome" required><input value={edit.cognome} onChange={(e) => s('cognome', e.target.value)} /></Field>
          <Field label="Nome" required><input value={edit.nome} onChange={(e) => s('nome', e.target.value)} /></Field>
          <Field label="Tipo"><select value={edit.tipo} onChange={(e) => s('tipo', e.target.value)}><option value="ESTERNO">Membro esterno</option><option value="INTERNO">Membro interno</option></select></Field>
          <Field label="Carica"><select value={edit.carica} onChange={(e) => s('carica', e.target.value)}><option value="MEMBRO">Membro</option><option value="PRESIDENTE">Presidente</option></select></Field>
          <Field label="Email" help="Serve per convocazioni, approvazione dei verbali, report e accesso alla Suite"><input type="email" value={edit.email} onChange={(e) => s('email', e.target.value)} /></Field>
          <Field label="Telefono"><input value={edit.telefono} onChange={(e) => s('telefono', e.target.value)} /></Field>
          <Field label="Qualifica"><input value={edit.qualifica} placeholder="es. avvocato penalista" onChange={(e) => s('qualifica', e.target.value)} /></Field>
          <Field label="Nominato il"><input type="date" value={String(edit.nominato_il || '').slice(0, 10)} onChange={(e) => s('nominato_il', e.target.value)} /></Field>
          <Field label="In carica fino al"><input type="date" value={String(edit.scadenza || '').slice(0, 10)} onChange={(e) => s('scadenza', e.target.value)} /></Field>
          <Field label="In carica" className="inline"><input type="checkbox" checked={edit.attivo} onChange={(e) => s('attivo', e.target.checked)} /> componente attuale dell'Organismo</Field>
        </div>
        <Field label="Profilo professionale"><textarea rows={5} value={edit.profilo} onChange={(e) => s('profilo', e.target.value)} /></Field>
      </Modal>}
      {esito && <Modal title="Accesso alla Suite" onClose={() => setEsito(null)} footer={<button className="btn" onClick={() => setEsito(null)}>Chiudi</button>}>
        <p>{esito.messaggio}</p>
        {esito.creato && <p className="small muted">{esito.invitato ? 'L\'invito con le credenziali è partito per email.' : 'L\'email di invito non è partita: comunica tu le credenziali.'}</p>}
        {esito.password_provvisoria && <p>Password provvisoria: <code>{esito.password_provvisoria}</code></p>}
      </Modal>}
    </div>
  );
}

// Contatti esterni (medici invianti, pazienti, imprese…) con il consenso promozionale per canale e la fonte che lo ha raccolto.
// Il personale e i clienti della Suite non si copiano qui: entrano nelle liste dinamiche dall'anagrafica.
import React, { useState } from 'react';
import { api, useApi, qs } from '../api.js';
import { Card, Field, Loading, Empty, Badge, Modal, ConfirmModal, ErrorBox, useToast, PageHead, SearchInput } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { useAuth } from '../auth.jsx';
import { TIPO_CONTATTO, CANALE, CONSENSO, itDate, n } from '../format.js';

const NUOVO = { tipo: 'MEDICO', nome: '', cognome: '', organizzazione: '', email: '', telefono: '', note: '' };
const oggi = () => new Date().toISOString().slice(0, 10);

export default function Contatti() {
  const toast = useToast();
  const { user } = useAuth();
  const scrive = user.role !== 'VIEWER';
  const [cerca, setCerca] = useState(''); const [tipo, setTipo] = useState('');
  const { data, reload } = useApi(`/contatti${qs({ q: cerca, tipo })}`);
  const liste = useApi('/liste');
  const [f, setF] = useState(null); const [cons, setCons] = useState(null); const [imp, setImp] = useState(null); const [del, setDel] = useState(null);
  const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const fai = async (fn, msg) => { setBusy(true); setErr(null); try { const r = await fn(); if (msg) toast(msg); return r; } catch (e) { setErr(e); return null; } finally { setBusy(false); } };
  const statiche = (liste.data || []).filter((l) => l.tipo === 'STATICA');
  const salva = () => fai(async () => { const { id, ...c } = f; if (id) await api.put(`/contatti/${id}`, c); else await api.post('/contatti', c); setF(null); reload(); }, 'Contatto salvato');
  const apriConsensi = async (c) => { setErr(null); setCons({ c, storia: await api.get(`/contatti/${c.id}/consensi`), nuovo: { canale: c.email ? 'EMAIL' : 'SMS', stato: 'CONCESSO', fonte: '', raccolto_il: oggi(), nota: '' } }); };
  const registra = () => fai(async () => { await api.post(`/contatti/${cons.c.id}/consenso`, cons.nuovo); await apriConsensi(cons.c); reload(); }, 'Consenso registrato');
  const corpoImporta = (conferma) => ({ testo: imp.testo, tipo: imp.tipo, organizzazione: imp.organizzazione || null, lista_id: imp.lista_id || null, conferma,
    consenso: imp.consenso ? { canali: imp.canali, fonte: imp.fonte, raccolto_il: imp.raccolto_il } : null });
  const provaImporta = () => fai(async () => setImp({ ...imp, esito: await api.post('/contatti/importa', corpoImporta(false)) }));
  const importa = () => fai(async () => { const r = await api.post('/contatti/importa', corpoImporta(true)); setImp(null); reload(); liste.reload(); toast(`${n(r.nuovi)} nuovi, ${n(r.esistenti)} già presenti${r.in_lista ? `, ${n(r.in_lista)} aggiunti alla lista` : ''}`); });

  return (
    <div className="page">
      <PageHead title="Contatti e consensi" icon="users" sub="Contatti esterni alla Suite. Una campagna promozionale raggiunge un contatto solo con il consenso registrato per quel canale"
        actions={scrive && <><button className="btn ghost" onClick={() => { setErr(null); setImp({ testo: '', tipo: 'MEDICO', organizzazione: '', lista_id: '', consenso: false, canali: ['EMAIL'], fonte: '', raccolto_il: oggi(), esito: null }); }}><Icon name="list" />Incolla un elenco</button>
          <button className="btn" onClick={() => { setErr(null); setF({ ...NUOVO }); }}><Icon name="plus" />Nuovo contatto</button></>} />
      <div className="row mb" style={{ gap: 10 }}><SearchInput value={cerca} onChange={setCerca} placeholder="Cerca per nome, organizzazione, email, telefono" />
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo"><option value="">Tutti i tipi</option>{Object.entries(TIPO_CONTATTO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <Card flush>
        {!data ? <Loading /> : !data.rows.length ? <Empty icon="users" title={data.totale ? 'Nessun contatto trovato' : 'Nessun contatto'} compact>{!data.totale && 'Aggiungine uno oppure incolla un elenco di email e telefoni.'}</Empty> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Contatto</th><th>Tipo</th><th>Email</th><th>Telefono</th><th>Consenso promozionale</th><th>Fonte</th><th /></tr></thead>
            <tbody>{data.rows.map((c) => (<tr key={c.id}>
              <td><div className="strong">{[c.cognome, c.nome].filter(Boolean).join(' ') || <span className="muted">senza nome</span>}</div>{c.organizzazione && <div className="small muted">{c.organizzazione}</div>}</td>
              <td className="small">{TIPO_CONTATTO[c.tipo]}</td><td className="small">{c.email || <span className="muted">–</span>}</td><td className="small">{c.telefono || <span className="muted">–</span>}</td>
              <td>{c.consensi ? Object.entries(c.consensi).map(([k, x]) => <span key={k} title={`${x.fonte}, ${itDate(x.raccolto_il)}`}><Badge tone={CONSENSO[x.stato].tone}>{CANALE[k].label} {CONSENSO[x.stato].label}</Badge> </span>) : <span className="small muted">non registrato</span>}</td>
              <td className="small muted">{c.fonte}</td>
              <td className="actions" style={{ whiteSpace: 'nowrap' }}><button className="btn sm ghost" onClick={() => apriConsensi(c)}>Consensi</button>
                {scrive && <><button className="iconbtn" aria-label="Modifica" onClick={() => { setErr(null); setF({ id: c.id, tipo: c.tipo, nome: c.nome || '', cognome: c.cognome || '', organizzazione: c.organizzazione || '', email: c.email || '', telefono: c.telefono || '', note: c.note || '' }); }}><Icon name="edit" /></button>
                  <button className="iconbtn" aria-label="Togli" onClick={() => setDel(c)}><Icon name="trash" /></button></>}</td></tr>))}</tbody></table></div>
        )}
      </Card>
      {data && data.totale > data.rows.length && <div className="small muted mt">Mostrati {n(data.rows.length)} di {n(data.totale)}: restringi la ricerca.</div>}

      {f && (
        <Modal title={f.id ? 'Modifica contatto' : 'Nuovo contatto'} onClose={() => setF(null)} footer={<><button className="btn ghost" onClick={() => setF(null)}>Annulla</button><button className="btn" disabled={busy || (!f.email.trim() && !f.telefono.trim())} onClick={salva}>Salva</button></>}>
          <ErrorBox error={err} />
          <Field label="Tipo"><select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>{Object.entries(TIPO_CONTATTO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <div className="row" style={{ gap: 12 }}><Field label="Nome" className="grow"><input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Field><Field label="Cognome" className="grow"><input value={f.cognome} onChange={(e) => setF({ ...f, cognome: e.target.value })} /></Field></div>
          <Field label="Organizzazione"><input value={f.organizzazione} onChange={(e) => setF({ ...f, organizzazione: e.target.value })} /></Field>
          <div className="row" style={{ gap: 12 }}><Field label="Email" className="grow"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field><Field label="Cellulare" className="grow" help="Con il prefisso: +39 347 1234567"><input value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} /></Field></div>
          <Field label="Note"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          {!f.id && <div className="small muted">Il consenso alle comunicazioni promozionali si registra dopo, con la fonte che lo ha raccolto.</div>}
        </Modal>
      )}
      {cons && (
        <Modal wide title={`Consensi · ${[cons.c.nome, cons.c.cognome].filter(Boolean).join(' ') || cons.c.email || cons.c.telefono}`} onClose={() => setCons(null)} footer={<button className="btn" onClick={() => setCons(null)}>Chiudi</button>}>
          <ErrorBox error={err} />
          {!cons.storia.length ? <div className="small muted">Nessun consenso registrato: questo contatto riceve solo comunicazioni istituzionali.</div> : (
            <div className="table-wrap"><table className="t"><thead><tr><th>Canale</th><th>Stato</th><th>Raccolto il</th><th>Fonte</th><th>Registrato da</th></tr></thead><tbody>{cons.storia.map((k) => <tr key={k.id}><td>{CANALE[k.canale].label}</td><td><Badge tone={CONSENSO[k.stato].tone}>{CONSENSO[k.stato].label}</Badge></td><td className="small">{itDate(k.raccolto_il)}</td><td className="small">{k.fonte}{k.nota ? ` · ${k.nota}` : ''}</td><td className="small muted">{k.registrato_da || '–'}</td></tr>)}</tbody></table></div>)}
          {scrive && <><div className="strong" style={{ margin: '14px 0 6px' }}>Registra</div>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <Field label="Canale"><select value={cons.nuovo.canale} onChange={(e) => setCons({ ...cons, nuovo: { ...cons.nuovo, canale: e.target.value } })}>{Object.entries(CANALE).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></Field>
              <Field label="Stato"><select value={cons.nuovo.stato} onChange={(e) => setCons({ ...cons, nuovo: { ...cons.nuovo, stato: e.target.value } })}>{Object.entries(CONSENSO).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></Field>
              <Field label="Raccolto il"><input type="date" value={cons.nuovo.raccolto_il} onChange={(e) => setCons({ ...cons, nuovo: { ...cons.nuovo, raccolto_il: e.target.value } })} /></Field>
              <Field label="Fonte" className="grow" help="Dove è stato raccolto: StudioLab, TuoTempo, sito, modulo firmato in accettazione…"><input value={cons.nuovo.fonte} onChange={(e) => setCons({ ...cons, nuovo: { ...cons.nuovo, fonte: e.target.value } })} /></Field>
              <button className="btn" disabled={busy || cons.nuovo.fonte.trim().length < 2} onClick={registra}>Registra</button>
            </div>
            <div className="small muted">Vale l'ultima registrazione per canale. Un rifiuto o una revoca più recenti prevalgono su qualunque consenso.</div></>}
        </Modal>
      )}
      {imp && (
        <Modal wide title="Incolla un elenco" onClose={() => setImp(null)} footer={<><button className="btn ghost" onClick={() => setImp(null)}>Annulla</button>{!imp.esito ? <button className="btn" disabled={busy || !imp.testo.trim()} onClick={provaImporta}>Leggi l'elenco</button> : <button className="btn" disabled={busy || !imp.esito.validi || (imp.consenso && (imp.fonte.trim().length < 2 || !imp.canali.length))} onClick={importa}>Importa {n(imp.esito.validi)} contatti</button>}</>}>
          <ErrorBox error={err} />
          <Field label="Una riga per contatto" help='Solo email, solo cellulare, oppure "Nome Cognome <email>" o "email; cellulare; Nome Cognome"'><textarea rows={8} value={imp.testo} onChange={(e) => setImp({ ...imp, testo: e.target.value, esito: null })} /></Field>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <Field label="Tipo"><select value={imp.tipo} onChange={(e) => setImp({ ...imp, tipo: e.target.value })}>{Object.entries(TIPO_CONTATTO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Organizzazione (facoltativa)" className="grow"><input value={imp.organizzazione} onChange={(e) => setImp({ ...imp, organizzazione: e.target.value })} /></Field>
            <Field label="Aggiungi alla lista statica"><select value={imp.lista_id} onChange={(e) => setImp({ ...imp, lista_id: e.target.value ? Number(e.target.value) : '' })}><option value="">Nessuna</option>{statiche.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}</select></Field>
          </div>
          <label className="row" style={{ gap: 8, margin: '10px 0 4px' }}><input type="checkbox" checked={imp.consenso} onChange={(e) => setImp({ ...imp, consenso: e.target.checked })} />Queste persone hanno dato il consenso alle comunicazioni promozionali</label>
          {imp.consenso ? <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <Field label="Canali del consenso"><div className="row" style={{ gap: 12 }}>{Object.entries(CANALE).map(([k, x]) => <label key={k} className="row" style={{ gap: 5 }}><input type="checkbox" checked={imp.canali.includes(k)} onChange={(e) => setImp({ ...imp, canali: e.target.checked ? [...imp.canali, k] : imp.canali.filter((y) => y !== k) })} />{x.label}</label>)}</div></Field>
            <Field label="Raccolto il"><input type="date" value={imp.raccolto_il} onChange={(e) => setImp({ ...imp, raccolto_il: e.target.value })} /></Field>
            <Field label="Fonte del consenso" className="grow" required><input value={imp.fonte} placeholder="StudioLab, TuoTempo, sito, modulo firmato…" onChange={(e) => setImp({ ...imp, fonte: e.target.value })} /></Field>
          </div> : <div className="small muted">Senza consenso dichiarato questi contatti ricevono solo comunicazioni istituzionali.</div>}
          {imp.esito && <div className={`alert ${imp.esito.scarti.length ? 'warn' : 'info'}`} style={{ marginTop: 10 }}><div><b>{n(imp.esito.validi)} contatti letti.</b>{imp.esito.scarti.length > 0 && <> {imp.esito.scarti.length} righe scartate perché senza email o cellulare validi: <span className="mono small">{imp.esito.scarti.slice(0, 8).join(' | ')}{imp.esito.scarti.length > 8 ? ' …' : ''}</span></>} Chi esiste già non viene duplicato.</div></div>}
        </Modal>
      )}
      {del && <ConfirmModal danger title="Togliere il contatto?" text="Il contatto esce da tutte le liste e non riceve più nulla. Consensi e invii già fatti restano in archivio come prova." confirmText="Togli" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/contatti/${del.id}`); reload(); }} />}
    </div>
  );
}

// Modelli di messaggio per canale: quelli di partenza (modificabili, non eliminabili) e quelli creati dalla redazione.
import React, { useState } from 'react';
import { api, useApi } from '../api.js';
import { Card, Field, Loading, Badge, Modal, ConfirmModal, ErrorBox, useToast, PageHead, Tabs, Seg } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { useAuth } from '../auth.jsx';
import { CANALE, FINALITA } from '../format.js';

export default function Modelli() {
  const toast = useToast();
  const { user } = useAuth();
  const scrive = user.role !== 'VIEWER';
  const { data, reload } = useApi('/modelli');
  const [canale, setCanale] = useState('EMAIL');
  const wa = useApi(canale === 'WHATSAPP' ? '/whatsapp/modelli' : null);
  const [f, setF] = useState(null); const [ant, setAnt] = useState(null); const [del, setDel] = useState(null);
  const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const fai = async (fn, msg) => { setBusy(true); setErr(null); try { const r = await fn(); if (msg) toast(msg); return r; } catch (e) { setErr(e); return null; } finally { setBusy(false); } };
  const salva = () => fai(async () => { const { id, sistema, ...m } = f; if (id) await api.put(`/modelli/${id}`, m); else await api.post('/modelli', m); setF(null); reload(); }, 'Modello salvato');
  const anteprima = (m) => fai(async () => setAnt({ m, ...(await api.post('/anteprima', { canale: m.canale, oggetto: m.oggetto, corpo: m.corpo, finalita: m.categoria })) }));
  const righe = (data || []).filter((m) => m.canale === canale);
  return (
    <div className="page">
      <PageHead title="Modelli" icon="doc" sub="Testi di partenza per email, SMS e WhatsApp. Le parti tra parentesi quadre si riscrivono; i campi tra graffe si compilano da soli"
        actions={scrive && canale !== 'WHATSAPP' && <button className="btn" onClick={() => { setErr(null); setF({ canale, nome: '', categoria: 'ISTITUZIONALE', oggetto: '', corpo: '' }); }}><Icon name="plus" />Nuovo modello</button>} />
      <Tabs value={canale} onChange={setCanale} items={Object.entries(CANALE).map(([value, x]) => ({ value, label: x.label, count: data && value !== 'WHATSAPP' ? data.filter((m) => m.canale === value).length : null }))} />
      {canale === 'WHATSAPP' ? (!wa.data ? <Loading /> : <>
        <div className="alert info mb"><div>I modelli WhatsApp vivono nel conto Twilio e vanno approvati da Meta prima dell'uso: si creano in Twilio, Content Template Builder. Qui si vede il loro stato.{!wa.data.collegato && ` WhatsApp non collegato: ${wa.data.errore}`}</div></div>
        <div className="grid g3">{wa.data.modelli.map((m) => (
          <Card key={m.sid} title={m.nome} actions={<Badge tone={m.approvato ? 'green' : m.stato === 'rejected' ? 'red' : 'amber'}>{m.approvato ? 'approvato' : m.stato === 'rejected' ? 'respinto' : m.stato}</Badge>}>
            <div className="small muted" style={{ whiteSpace: 'pre-wrap' }}>{m.corpo}</div>
            <div className="small" style={{ marginTop: 8 }}>{[m.categoria && m.categoria.toLowerCase(), m.lingua, m.variabili.length ? `${m.variabili.length} variabili` : null].filter(Boolean).join(' · ')}{m.motivo ? ` · ${m.motivo}` : ''}</div>
          </Card>))}</div></>)
        : !data ? <Loading /> : <div className="grid g3">{righe.map((m) => (
        <Card key={m.id} title={m.nome} actions={<Badge tone={FINALITA[m.categoria]?.tone || 'grey'}>{FINALITA[m.categoria]?.label || m.categoria}</Badge>}>
          {m.oggetto && <div className="small strong" style={{ marginBottom: 4 }}>{m.oggetto}</div>}
          <div className="small muted" style={{ whiteSpace: 'pre-wrap', maxHeight: 130, overflow: 'hidden' }}>{m.corpo}</div>
          <div className="row" style={{ gap: 8, marginTop: 10 }}><button className="btn sm ghost" onClick={() => anteprima(m)}><Icon name="eye" />Anteprima</button>
            {scrive && <button className="btn sm ghost" onClick={() => { setErr(null); setF({ id: m.id, sistema: m.sistema, canale: m.canale, nome: m.nome, categoria: m.categoria, oggetto: m.oggetto || '', corpo: m.corpo }); }}>Modifica</button>}
            {scrive && !m.sistema && <button className="iconbtn" aria-label="Elimina" onClick={() => setDel(m)}><Icon name="trash" /></button>}</div>
        </Card>))}</div>}
      {f && (
        <Modal wide title={f.id ? 'Modifica modello' : `Nuovo modello ${CANALE[f.canale].label}`} onClose={() => setF(null)} footer={<><button className="btn ghost" onClick={() => setF(null)}>Annulla</button><button className="btn" disabled={busy || f.nome.trim().length < 2 || !f.corpo.trim()} onClick={salva}>Salva</button></>}>
          <ErrorBox error={err} />
          <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}><Field label="Nome" className="grow" required><input autoFocus value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Field>
            <Field label="Finalità"><Seg label="Finalità" value={f.categoria} onChange={(v) => setF({ ...f, categoria: v })} items={Object.entries(FINALITA).map(([value, x]) => ({ value, label: x.label }))} /></Field></div>
          {f.canale === 'EMAIL' && <Field label="Oggetto"><input value={f.oggetto} onChange={(e) => setF({ ...f, oggetto: e.target.value })} /></Field>}
          <Field label="Testo" required help={f.canale === 'EMAIL' ? 'Riga vuota = nuovo paragrafo · "## " = titolo · **grassetto** · [Testo](https://…) da solo su una riga = pulsante · campi: {nome} {cognome} {organizzazione}' : 'Campi: {nome} {cognome} {organizzazione}'}><textarea rows={f.canale === 'EMAIL' ? 16 : 5} value={f.corpo} onChange={(e) => setF({ ...f, corpo: e.target.value })} style={{ fontFamily: 'inherit' }} /></Field>
        </Modal>
      )}
      {ant && (
        <Modal wide title={ant.m.canale === 'EMAIL' ? `Anteprima · ${ant.oggetto || ''}` : `Anteprima · ${ant.m.nome}`} onClose={() => setAnt(null)} footer={<button className="btn" onClick={() => setAnt(null)}>Chiudi</button>}>
          {ant.m.canale === 'EMAIL' ? <iframe title="Anteprima dell'email" sandbox="" srcDoc={ant.html} style={{ width: '100%', height: 520, border: '1px solid var(--line)', borderRadius: 8 }} />
            : <><div style={{ whiteSpace: 'pre-wrap', background: 'var(--card-2)', borderRadius: 12, padding: 14, maxWidth: 360 }}>{ant.testo}</div><div className="small muted" style={{ marginTop: 8 }}>{ant.sms.caratteri} caratteri{ant.m.canale === 'SMS' ? `, ${ant.sms.parti} SMS` : ''}</div></>}
        </Modal>
      )}
      {del && <ConfirmModal danger title={`Eliminare il modello "${del.nome}"?`} text="Le campagne che lo hanno usato non cambiano." confirmText="Elimina" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/modelli/${del.id}`); reload(); }} />}
    </div>
  );
}

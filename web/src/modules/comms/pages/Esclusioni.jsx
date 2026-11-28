// Lista di esclusione: indirizzi che non ricevono più nulla, da nessuna lista e per nessuna finalità.
import React, { useState } from 'react';
import { api, useApi } from '../api.js';
import { Card, Field, Loading, Empty, Badge, Modal, ConfirmModal, ErrorBox, useToast, PageHead } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { useAuth } from '../auth.jsx';
import { CANALE, MOTIVO, itDateTime } from '../format.js';

export default function Esclusioni() {
  const toast = useToast();
  const { user } = useAuth();
  const { data, reload } = useApi('/esclusioni');
  const [f, setF] = useState(null); const [del, setDel] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const aggiungi = async () => { setBusy(true); setErr(null); try { await api.post('/esclusioni', f); toast('Indirizzo escluso'); setF(null); reload(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  return (
    <div className="page">
      <PageHead title="Esclusioni" icon="shield" sub="Chi è in questa lista non riceve più nulla. Le disiscrizioni entrano da sole dal collegamento in calce a ogni email"
        actions={user.role !== 'VIEWER' && <button className="btn" onClick={() => { setErr(null); setF({ canale: 'EMAIL', indirizzo: '', nota: '' }); }}><Icon name="plus" />Escludi un indirizzo</button>} />
      <Card flush>
        {!data ? <Loading /> : !data.length ? <Empty icon="shield" title="Nessun indirizzo escluso" compact /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Indirizzo</th><th>Canale</th><th>Motivo</th><th>Quando</th><th /></tr></thead>
            <tbody>{data.map((e) => (<tr key={e.id}><td className="mono small">{e.indirizzo}</td><td>{CANALE[e.canale].label}</td><td><Badge tone={e.motivo === 'MANUALE' ? 'grey' : 'amber'}>{MOTIVO[e.motivo]}</Badge>{e.nota && <span className="small muted"> {e.nota}</span>}</td><td className="small muted">{itDateTime(e.created_at)}</td>
              <td className="actions">{user.role === 'ADMIN' && ['MANUALE', 'RIMBALZO'].includes(e.motivo) && <button className="iconbtn" aria-label="Togli" onClick={() => setDel(e)}><Icon name="trash" /></button>}</td></tr>))}</tbody></table></div>
        )}
      </Card>
      <div className="small muted mt">Una disiscrizione chiesta dalla persona non si annulla da qui: serve una sua nuova richiesta.</div>
      {f && (
        <Modal title="Escludi un indirizzo" onClose={() => setF(null)} footer={<><button className="btn ghost" onClick={() => setF(null)}>Annulla</button><button className="btn" disabled={busy || f.indirizzo.trim().length < 3} onClick={aggiungi}>Escludi</button></>}>
          <ErrorBox error={err} />
          <Field label="Canale"><select value={f.canale} onChange={(e) => setF({ ...f, canale: e.target.value })}>{Object.entries(CANALE).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></Field>
          <Field label={f.canale === 'EMAIL' ? 'Email' : 'Cellulare'}><input autoFocus value={f.indirizzo} onChange={(e) => setF({ ...f, indirizzo: e.target.value })} /></Field>
          <Field label="Nota" help="Per esempio: richiesta arrivata per telefono il …"><input value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} /></Field>
        </Modal>
      )}
      {del && <ConfirmModal danger title="Togliere l'esclusione?" text={`${del.indirizzo} tornerà a ricevere le comunicazioni.`} confirmText="Togli" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/esclusioni/${del.id}`); reload(); }} />}
    </div>
  );
}

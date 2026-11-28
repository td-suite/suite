// Liste di distribuzione: l'unico luogo della Suite in cui nascono. Dinamiche (personale per tipo e struttura in cui lavora, clienti,
// contatti per tipo: si aggiornano da sole) e statiche (contatti scelti o incollati). Le liste "per Circolari" compaiono in Circolari.
import React, { useState } from 'react';
import { api, useApi } from '../api.js';
import { Card, Field, Loading, Empty, Badge, Modal, ConfirmModal, ErrorBox, useToast, PageHead, Seg, MultiSelect, Switch } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { useAuth } from '../auth.jsx';
import { TIPO_PERSONALE, TIPO_CONTATTO, n } from '../format.js';

const FONTI = [{ value: 'PERSONALE', label: 'Personale della Suite' }, { value: 'CLIENTI', label: 'Clienti' }, { value: 'CONTATTI', label: 'Contatti per tipo' }];
const NUOVA = { nome: '', descrizione: '', tipo: 'DINAMICA', per_circolari: false, regola: { fonte: 'PERSONALE', tipi: ['DIPENDENTE', 'LP'], sedi: [], sedi_service: false } };
const Numeri = ({ x }) => <span className="small muted">{n(x.totale)} persone · {n(x.con_email)} con email · {n(x.con_cellulare)} con cellulare</span>;

export default function Liste() {
  const toast = useToast();
  const { user } = useAuth();
  const scrive = user.role !== 'VIEWER';
  const { data, reload } = useApi('/liste');
  const rif = useApi('/riferimenti');
  const [f, setF] = useState(null);
  const [ant, setAnt] = useState(null);
  const [vedi, setVedi] = useState(null);
  const [del, setDel] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const fai = async (fn, msg) => { setBusy(true); setErr(null); try { const r = await fn(); if (msg) toast(msg); return r; } catch (e) { setErr(e); return null; } finally { setBusy(false); } };
  const updR = (k, v) => { setF((x) => ({ ...x, regola: { ...x.regola, [k]: v } })); setAnt(null); };
  const regolaPulita = (r) => (r.fonte === 'PERSONALE' ? { fonte: r.fonte, tipi: r.tipi || [], sedi: r.sedi || [] } : r.fonte === 'CLIENTI' ? { fonte: r.fonte, sedi_service: Boolean(r.sedi_service) } : { fonte: r.fonte, tipi: r.tipi || [] });
  const anteprima = () => fai(async () => setAnt(await api.post('/liste/anteprima', regolaPulita(f.regola))));
  const salva = () => fai(async () => {
    const corpo = { nome: f.nome, descrizione: f.descrizione, tipo: f.tipo, per_circolari: f.per_circolari, regola: f.tipo === 'DINAMICA' ? regolaPulita(f.regola) : null };
    if (f.id) await api.put(`/liste/${f.id}`, corpo); else await api.post('/liste', corpo);
    setF(null); setAnt(null); reload();
  }, 'Lista salvata');
  const apri = (l) => { setErr(null); setAnt(null); setF({ id: l.id, nome: l.nome, descrizione: l.descrizione || '', tipo: l.tipo, per_circolari: l.per_circolari, regola: { ...NUOVA.regola, ...(l.regola || {}) } }); };
  const tipi = f?.regola.fonte === 'CONTATTI' ? TIPO_CONTATTO : TIPO_PERSONALE;
  const spunta = (k) => updR('tipi', (f.regola.tipi || []).includes(k) ? f.regola.tipi.filter((x) => x !== k) : [...(f.regola.tipi || []), k]);

  return (
    <div className="page">
      <PageHead title="Liste di distribuzione" icon="list" sub="Le liste nascono qui e valgono per tutta la Suite: campagne di Comunicazione e invio delle Circolari"
        actions={scrive && <button className="btn" onClick={() => { setErr(null); setAnt(null); setF({ ...NUOVA, regola: { ...NUOVA.regola } }); }}><Icon name="plus" />Nuova lista</button>} />
      <Card flush>
        {!data ? <Loading /> : !data.length ? <Empty icon="list" title="Nessuna lista" compact>Crea la prima: per esempio "Liberi professionisti del Centro Medico".</Empty> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Lista</th><th>Chi c'è dentro</th><th className="num">Persone</th><th className="num">Email</th><th className="num">Cellulare</th><th /></tr></thead>
            <tbody>{data.map((l) => (<tr key={l.id}>
              <td><div className="strong">{l.nome} <Badge tone={l.tipo === 'DINAMICA' ? 'teal' : 'grey'}>{l.tipo === 'DINAMICA' ? 'si aggiorna da sola' : 'statica'}</Badge>{l.per_circolari && <> <Badge tone="blue">per Circolari</Badge></>}</div>{l.descrizione && <div className="small muted">{l.descrizione}</div>}</td>
              <td className="small">{l.regola_testo || 'Contatti scelti o incollati (in Contatti e consensi)'}</td>
              <td className="num">{n(l.numeri.totale)}</td><td className="num">{n(l.numeri.con_email)}</td><td className="num">{n(l.numeri.con_cellulare)}</td>
              <td className="actions" style={{ whiteSpace: 'nowrap' }}><button className="iconbtn" aria-label="Vedi" onClick={async () => setVedi(await api.get(`/liste/${l.id}`))}><Icon name="eye" /></button>
                {scrive && <><button className="iconbtn" aria-label="Modifica" onClick={() => apri(l)}><Icon name="edit" /></button><button className="iconbtn" aria-label="Togli" onClick={() => setDel(l)}><Icon name="trash" /></button></>}</td></tr>))}</tbody></table></div>
        )}
      </Card>

      {f && rif.data && (
        <Modal wide title={f.id ? 'Modifica lista' : 'Nuova lista'} onClose={() => setF(null)} footer={<><button className="btn ghost" onClick={() => setF(null)}>Annulla</button><button className="btn" disabled={busy || f.nome.trim().length < 2} onClick={salva}>Salva</button></>}>
          <ErrorBox error={err} />
          <Field label="Nome" required><input autoFocus value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Field>
          <Field label="Descrizione"><input value={f.descrizione} onChange={(e) => setF({ ...f, descrizione: e.target.value })} /></Field>
          {!f.id && <Field label="Tipo"><Seg label="Tipo" value={f.tipo} onChange={(v) => setF({ ...f, tipo: v })} items={[{ value: 'DINAMICA', label: 'Dinamica: una regola, si aggiorna da sola' }, { value: 'STATICA', label: 'Statica: contatti scelti o incollati' }]} /></Field>}
          {f.tipo === 'DINAMICA' && <>
            <Field label="Da dove"><Seg label="Fonte" value={f.regola.fonte} onChange={(v) => { setF({ ...f, regola: { ...f.regola, fonte: v, tipi: v === 'PERSONALE' ? ['DIPENDENTE', 'LP'] : [] } }); setAnt(null); }} items={FONTI} /></Field>
            {f.regola.fonte !== 'CLIENTI' && <Field label={f.regola.fonte === 'PERSONALE' ? 'Chi' : 'Tipo di contatto'} help="Nessuna spunta: tutti">
              <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>{Object.entries(tipi).map(([k, l]) => <label key={k} className="row" style={{ gap: 6 }}><input type="checkbox" checked={(f.regola.tipi || []).includes(k)} onChange={() => spunta(k)} />{l}</label>)}</div></Field>}
            {f.regola.fonte === 'PERSONALE' && <Field label="Strutture in cui lavorano" help="Nessuna struttura: tutte. Una persona è di una struttura se è la sua sede in anagrafica, la sede di lavoro del contratto o della lettera d'impegno, oppure se vi ha turni in Room Planning negli ultimi sei mesi.">
              <MultiSelect value={f.regola.sedi || []} onChange={(v) => updR('sedi', v)} options={rif.data.sedi} placeholder="Aggiungi una struttura" labelOf={(s) => `${s.name}${s.city ? ` · ${s.city}` : ''}`} /></Field>}
            {f.regola.fonte === 'CLIENTI' && <label className="row" style={{ gap: 10 }}><Switch checked={Boolean(f.regola.sedi_service)} onChange={(v) => updR('sedi_service', v)} label="Comprendi le sedi service attive" /><span>Comprendi le sedi service attive</span></label>}
            <div className="row" style={{ gap: 10, marginTop: 10 }}><button className="btn ghost" disabled={busy} onClick={anteprima}><Icon name="eye" />Vedi chi entra</button>{ant && <Numeri x={ant.numeri} />}</div>
            {ant && <div className="table-wrap" style={{ maxHeight: 220, overflow: 'auto', marginTop: 8 }}><table className="t"><tbody>{ant.destinatari.map((d, i) => <tr key={i}><td>{[d.cognome, d.nome].filter(Boolean).join(' ')}</td><td className="small">{d.email || <span className="muted">senza email</span>}</td><td className="small">{d.telefono || <span className="muted">senza telefono</span>}</td><td className="small muted">{d.dettaglio}</td></tr>)}</tbody></table></div>}
          </>}
          {f.tipo === 'STATICA' && <div className="small muted" style={{ margin: '8px 0' }}>I contatti si aggiungono dalla pagina Contatti e consensi: uno per volta oppure incollando un elenco direttamente in questa lista.</div>}
          <label className="row" style={{ gap: 10, marginTop: 12 }}><Switch checked={f.per_circolari} onChange={(v) => setF({ ...f, per_circolari: v })} label="Disponibile nel widget Circolari" /><span>Disponibile nel widget Circolari (solo chi ha un'email)</span></label>
        </Modal>
      )}
      {vedi && (
        <Modal wide title={vedi.nome} onClose={() => setVedi(null)} footer={<button className="btn" onClick={() => setVedi(null)}>Chiudi</button>}>
          <div style={{ marginBottom: 8 }}><Numeri x={vedi.numeri} />{vedi.regola_testo && <div className="small">{vedi.regola_testo}</div>}</div>
          <div className="table-wrap" style={{ maxHeight: 460, overflow: 'auto' }}><table className="t"><tbody>{vedi.destinatari.map((d, i) => <tr key={i}><td>{[d.cognome, d.nome].filter(Boolean).join(' ')}</td><td className="small">{d.email || <span className="muted">senza email</span>}</td><td className="small">{d.telefono || <span className="muted">senza telefono</span>}</td><td className="small muted">{d.dettaglio}</td></tr>)}</tbody></table></div>
        </Modal>
      )}
      {del && <ConfirmModal danger title={`Togliere la lista "${del.nome}"?`} text="La lista non sarà più utilizzabile, nemmeno in Circolari. Le campagne già inviate restano." confirmText="Togli" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/liste/${del.id}`); reload(); }} />}
    </div>
  );
}

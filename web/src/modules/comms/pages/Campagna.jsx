// Una campagna: testo, liste, mittente, controlli, invio di prova, richiesta di invio, approvazione, esito.
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, base, useApi } from '../api.js';
import { Card, Field, Loading, Badge, Modal, ConfirmModal, ErrorBox, useToast, PageHead, Seg } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { useAuth } from '../auth.jsx';
import Esito from '../Esito.jsx';
import { CANALE, FINALITA, STATO, itDateTime, n } from '../format.js';

const VUOTA = { nome: '', finalita: 'ISTITUZIONALE', canale: 'EMAIL', liste: [], oggetto: '', corpo: '', mittente_id: null, programmata_il: '', wa_modello_sid: '', wa_variabili: {} };
const locale = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

export default function Campagna() {
  const { id } = useParams();
  const nuova = id === 'nuova';
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const scrive = user.role !== 'VIEWER';
  const rif = useApi('/riferimenti');
  const liste = useApi('/liste');
  const modelli = useApi('/modelli');
  const camp = useApi(nuova ? null : `/campagne/${id}`);
  const [f, setF] = useState(VUOTA);
  const wa = useApi(f.canale === 'WHATSAPP' ? '/whatsapp/modelli' : null);
  const [sporco, setSporco] = useState(false);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ant, setAnt] = useState(null);
  const [chiedi, setChiedi] = useState(false);
  const [prova, setProva] = useState(null);
  const [ferma, setFerma] = useState(false);
  const [vedi, setVedi] = useState(null);
  const c = camp.data;
  useEffect(() => { if (c) { setF({ nome: c.nome, finalita: c.finalita, canale: c.canale, liste: c.liste || [], oggetto: c.oggetto || '', corpo: c.corpo || '', mittente_id: c.mittente_id, programmata_il: locale(c.programmata_il), wa_modello_sid: c.wa_modello_sid || '', wa_variabili: c.wa_variabili || {} }); setSporco(false); } }, [c]);
  if (!rif.data || !liste.data || !modelli.data || (!nuova && !c)) return <div className="page"><Loading /></div>;

  const modificabile = scrive && (nuova || ['BOZZA', 'IN_APPROVAZIONE', 'APPROVATA'].includes(c.stato));
  const upd = (k, v) => { setF((x) => ({ ...x, [k]: v })); setSporco(true); };
  const canale = rif.data.canali[f.canale];
  const mittenti = rif.data.mittenti.filter((m) => m.canale === f.canale);
  const v = c?.verifica;
  const fai = async (fn, msg) => { setBusy(true); setErr(null); try { const r = await fn(); if (msg) toast(msg); return r; } catch (e) { setErr(e); return null; } finally { setBusy(false); } };
  const corpoDati = () => ({ ...f, wa_modello_sid: f.canale === 'WHATSAPP' ? f.wa_modello_sid || null : null, wa_variabili: f.canale === 'WHATSAPP' ? f.wa_variabili : null, oggetto: f.canale === 'EMAIL' ? f.oggetto : null, mittente_id: f.canale === 'EMAIL' ? null : f.mittente_id, programmata_il: f.programmata_il ? new Date(f.programmata_il).toISOString() : null });
  const salva = () => fai(async () => {
    if (nuova) { const r = await api.post('/campagne', corpoDati()); nav(`${base}/campagne/${r.id}`, { replace: true }); return r; }
    const r = await api.put(`/campagne/${id}`, corpoDati()); await camp.reload(); if (r.tornata_in_bozza) toast('Il contenuto è cambiato: la campagna torna in bozza, prova e approvazione vanno rifatte'); return r;
  }, 'Campagna salvata');
  const modelliWa = (wa.data?.modelli || []).filter((m) => m.approvato);
  const modelloWa = (wa.data?.modelli || []).find((m) => m.sid === f.wa_modello_sid) || null;
  const scegliWa = (sid) => { const m = modelliWa.find((x) => x.sid === sid); setF((x) => ({ ...x, wa_modello_sid: sid, wa_variabili: m ? Object.fromEntries(m.variabili.map((k, i) => [k, m.predefiniti[k] || (i === 0 ? '{nome}' : '')])) : {}, finalita: m?.categoria === 'MARKETING' ? 'PROMOZIONALE' : x.finalita })); setSporco(true); };
  const usaModello = (mid) => { const m = modelli.data.find((x) => x.id === Number(mid)); if (!m) return; setF((x) => ({ ...x, oggetto: m.oggetto || x.oggetto, corpo: m.corpo, finalita: m.categoria })); setSporco(true); };
  const anteprima = () => fai(async () => setAnt(await api.post('/anteprima', { canale: f.canale, oggetto: f.oggetto, corpo: f.corpo, finalita: f.finalita })));
  const inviaProva = (telefono) => fai(async () => { const r = await api.post(`/campagne/${id}/prova`, { telefono: telefono || null }); setProva(null); await camp.reload(); return r; }, 'Prova inviata: controllala prima di chiedere l\'invio');
  const chiediInvio = () => fai(async () => { const r = await api.post(`/campagne/${id}/invia`, { conferma_destinatari: v.destinatari }); setChiedi(false); await camp.reload(); toast(r.stato === 'IN_APPROVAZIONE' ? 'Richiesta inviata: serve l\'approvazione di un amministratore' : r.stato === 'APPROVATA' ? `Programmata per il ${itDateTime(r.programmata_il)}` : `Invio avviato a ${n(r.destinatari)} destinatari`); return r; });
  const approva = (ok) => fai(async () => { await api.post(`/campagne/${id}/approva`, { approva: ok }); await camp.reload(); }, ok ? 'Campagna approvata' : 'Campagna respinta: torna in bozza');

  return (
    <div className="page">
      <PageHead title={nuova ? 'Nuova campagna' : c.nome} icon="send" crumb={<Link to={`${base}/campagne`}>Campagne</Link>}
        sub={!nuova && <><Badge tone={STATO[c.stato].tone}>{STATO[c.stato].label}</Badge> <Badge tone={FINALITA[c.finalita].tone}>{FINALITA[c.finalita].label}</Badge> {CANALE[c.canale].label} · creata da {c.creata_da_nome || '–'}</>}
        actions={<>
          {modificabile && <button className="btn ghost" disabled={busy || !f.corpo || f.canale === 'WHATSAPP'} onClick={anteprima}><Icon name="eye" />Anteprima</button>}
          {modificabile && <button className="btn" disabled={busy || f.nome.trim().length < 2 || (!nuova && !sporco)} onClick={salva}>{nuova ? 'Crea campagna' : 'Salva'}</button>}
          {!nuova && scrive && !['INVIATA', 'ANNULLATA'].includes(c.stato) && <button className="btn ghost danger" disabled={busy} onClick={() => setFerma(true)}>{c.stato === 'IN_INVIO' ? 'Ferma l\'invio' : 'Annulla campagna'}</button>}
        </>} />
      <ErrorBox error={err} />

      {!nuova && c.stato === 'IN_APPROVAZIONE' && (
        <div className="alert warn mb"><div><b>In attesa di approvazione.</b> Richiesta da {c.richiesta_da_nome} il {itDateTime(c.richiesta_il)}: {n(c.destinatari_n)} destinatari{Number(c.costo_stimato) > 0 ? `, costo stimato ${Number(c.costo_stimato).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}` : ''}.
          {c.puo_approvare ? <div className="row" style={{ marginTop: 8 }}><button className="btn" disabled={busy || sporco} onClick={() => approva(true)}>Approva</button><button className="btn ghost" disabled={busy} onClick={() => approva(false)}>Respingi</button></div>
            : <div className="small">{user.role === 'ADMIN' ? 'Chi chiede l\'invio non può approvarlo: serve un secondo amministratore.' : 'Approva un amministratore del widget.'}</div>}</div></div>
      )}
      {!nuova && ['IN_INVIO', 'INVIATA'].includes(c.stato) && c.esito && <Esito c={c} />}

      <div className="comms-due" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16, alignItems: 'start' }}>
        <div style={{ gridColumn: 'span 2', minWidth: 0 }}>
          <Card title="Messaggio" className="mb">
            <Field label="Nome della campagna" help="Solo per uso interno" required><input value={f.nome} disabled={!modificabile} onChange={(e) => upd('nome', e.target.value)} /></Field>
            <div className="row" style={{ gap: 16, flexWrap: 'wrap', margin: '10px 0' }}>
              <Field label="Canale"><Seg label="Canale" value={f.canale} onChange={(x) => { if (!modificabile) return; setF((y) => ({ ...y, canale: x, mittente_id: null })); setSporco(true); }} items={Object.entries(CANALE).map(([value, x]) => ({ value, label: x.label }))} /></Field>
              <Field label="Finalità"><Seg label="Finalità" value={f.finalita} onChange={(x) => modificabile && upd('finalita', x)} items={Object.entries(FINALITA).map(([value, x]) => ({ value, label: x.label }))} /></Field>
              {modificabile && f.canale !== 'WHATSAPP' && <Field label="Parti da un modello"><select value="" onChange={(e) => usaModello(e.target.value)}><option value="">Scegli…</option>{modelli.data.filter((m) => m.canale === f.canale).map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></Field>}
            </div>
            {!canale.collegato && <div className="alert warn" style={{ marginBottom: 10 }}><div>Canale non collegato: {canale.manca}. La campagna si può preparare, non inviare.</div></div>}
            {f.finalita === 'PROMOZIONALE' && <div className="alert info" style={{ marginBottom: 10 }}><div>Campagna promozionale: un contatto la riceve solo con il consenso registrato per questo canale; chiede sempre l'approvazione di un amministratore.</div></div>}
            {f.canale === 'EMAIL' && <Field label="Oggetto" required><input value={f.oggetto} disabled={!modificabile} maxLength={200} onChange={(e) => upd('oggetto', e.target.value)} /></Field>}
            {f.canale !== 'EMAIL' && <Field label="Mittente" required help={f.canale === 'SMS' ? 'Alias registrati sul conto del fornitore SMS' : 'Numeri WhatsApp collegati'}>
              <select value={f.mittente_id || ''} disabled={!modificabile} onChange={(e) => upd('mittente_id', e.target.value ? Number(e.target.value) : null)}><option value="">{mittenti.length ? 'Scegli il mittente…' : 'Nessun mittente collegato'}</option>{mittenti.map((m) => <option key={m.id} value={m.id}>{m.etichetta}</option>)}</select></Field>}
{f.canale === 'WHATSAPP' ? (<>
              <Field label="Modello approvato da Meta" required help="WhatsApp consegna una campagna solo se il testo è un modello approvato. I modelli si creano in Twilio (Content Template Builder); qui compaiono quelli approvati.">
                <select value={f.wa_modello_sid || ''} disabled={!modificabile} onChange={(e) => scegliWa(e.target.value)}><option value="">{!wa.data ? 'Lettura dei modelli…' : !wa.data.collegato ? 'WhatsApp non collegato' : modelliWa.length ? 'Scegli il modello…' : 'Nessun modello approvato'}</option>{modelliWa.map((m) => <option key={m.sid} value={m.sid}>{m.nome}{m.categoria ? ` · ${m.categoria.toLowerCase()}` : ''}{m.lingua ? ` · ${m.lingua}` : ''}</option>)}</select></Field>
              {wa.data && !wa.data.collegato && <div className="small muted">{wa.data.errore}</div>}
              {modelloWa && <><div style={{ whiteSpace: 'pre-wrap', background: 'var(--card-2)', borderRadius: 12, padding: 14, margin: '8px 0' }}>{modelloWa.corpo}</div>
                {modelloWa.variabili.map((k) => <Field key={k} label={`Variabile {{${k}}}`} help="Testo fisso oppure un campo: {nome} {cognome} {organizzazione}"><input value={f.wa_variabili?.[k] || ''} disabled={!modificabile} onChange={(e) => upd('wa_variabili', { ...f.wa_variabili, [k]: e.target.value })} /></Field>)}</>}
              {!modelloWa && f.wa_modello_sid && c?.wa_modello_nome && <div className="small muted">Modello salvato: {c.wa_modello_nome}</div>}
            </>) :             <Field label="Testo" required help={f.canale === 'EMAIL' ? 'Riga vuota = nuovo paragrafo · "## " = titolo · **grassetto** · [Testo](https://…) da solo su una riga = pulsante · campi: {nome} {cognome} {organizzazione}' : 'Campi: {nome} {cognome} {organizzazione}. Niente dati sanitari.'}>
              <textarea rows={f.canale === 'EMAIL' ? 16 : 5} value={f.corpo} disabled={!modificabile} onChange={(e) => upd('corpo', e.target.value)} style={{ fontFamily: 'inherit' }} /></Field>}
          </Card>
        </div>
        <div>
          <Card title="Destinatari" className="mb">
            {!liste.data.length ? <div className="small muted">Nessuna lista. <Link to={`${base}/liste`}>Crea la prima lista</Link>.</div> : liste.data.map((l) => (
              <label key={l.id} className="row" style={{ gap: 8, alignItems: 'flex-start', marginBottom: 6 }}>
                <input type="checkbox" disabled={!modificabile} checked={f.liste.includes(l.id)} onChange={(e) => upd('liste', e.target.checked ? [...f.liste, l.id] : f.liste.filter((x) => x !== l.id))} />
                <span><span className="strong">{l.nome}</span><span className="small muted"> · {f.canale === 'EMAIL' ? `${n(l.numeri.con_email)} con email` : `${n(l.numeri.con_cellulare)} con cellulare`} su {n(l.numeri.totale)}</span></span>
              </label>))}
            <Field label="Programma l'invio (facoltativo)" help="Vuoto: parte appena confermato"><input type="datetime-local" value={f.programmata_il} disabled={!modificabile} onChange={(e) => upd('programmata_il', e.target.value)} /></Field>
          </Card>
          {!nuova && v && (
            <Card title="Controlli prima dell'invio">
              {sporco && <div className="alert warn" style={{ marginBottom: 8 }}><div>Modifiche non salvate: i controlli sono sull'ultima versione salvata.</div></div>}
              <div className="row between"><span>Riceveranno</span><b style={{ fontSize: 20 }}>{n(v.destinatari)}</b></div>
              <div className="row between small"><span className="muted">nelle liste scelte</span><span>{n(v.totale)}</span></div>
              {v.esclusi > 0 && <div style={{ margin: '6px 0' }}>{Object.entries(v.motivi).map(([m, k]) => <div key={m} className="row between small"><span className="muted">{m}</span><span>{n(k)}</span></div>)}</div>}
              <div className="row" style={{ gap: 8, margin: '8px 0' }}><button className="btn sm ghost" onClick={() => setVedi('ok')}>Vedi chi riceve</button>{v.esclusi > 0 && <button className="btn sm ghost" onClick={() => setVedi('no')}>Vedi gli esclusi</button>}</div>
              {v.costo_stimato > 0 && <div className="row between small"><span className="muted">costo stimato</span><span>{v.costo_stimato.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}</span></div>}
              {v.fascia && <div className="small muted">Parte solo in fascia {v.fascia}{!v.in_fascia ? ': adesso è fuori fascia, partirà al primo momento utile' : ''}.</div>}
              {v.avvisi.map((a, i) => <div key={i} className="alert warn" style={{ marginTop: 8 }}><div>{a}</div></div>)}
              {v.blocchi.map((a, i) => <div key={i} className="alert err" style={{ marginTop: 8 }}><div>{a}</div></div>)}
              <div className="small" style={{ marginTop: 10 }}>{c.prova_il ? <><Icon name="check" /> Prova inviata il {itDateTime(c.prova_il)}</> : 'Prova non ancora inviata'}</div>
              {scrive && ['BOZZA', 'APPROVATA'].includes(c.stato) && <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button className="btn ghost" disabled={busy || sporco || !canale.collegato} onClick={() => (f.canale === 'EMAIL' ? inviaProva() : setProva({ telefono: '' }))}>Invia prova{f.canale === 'EMAIL' ? ` a ${user.email}` : ''}</button>
                <button className="btn" disabled={busy || sporco || v.blocchi.length > 0} onClick={() => setChiedi(true)}>{v.serve_approvazione && c.stato !== 'APPROVATA' ? 'Chiedi l\'approvazione…' : f.programmata_il ? 'Programma l\'invio…' : 'Invia…'}</button>
              </div>}
            </Card>
          )}
          {nuova && <div className="small muted">Crea la campagna per vedere i controlli: chi riceve, chi resta fuori e perché.</div>}
        </div>
      </div>

      {ant && (
        <Modal wide title={f.canale === 'EMAIL' ? `Anteprima · ${ant.oggetto || ''}` : 'Anteprima del messaggio'} onClose={() => setAnt(null)} footer={<button className="btn" onClick={() => setAnt(null)}>Chiudi</button>}>
          {f.canale === 'EMAIL' ? <iframe title="Anteprima dell'email" sandbox="" srcDoc={ant.html} style={{ width: '100%', height: 520, border: '1px solid var(--line)', borderRadius: 8 }} />
            : <><div style={{ whiteSpace: 'pre-wrap', background: 'var(--card-2)', borderRadius: 12, padding: 14, maxWidth: 360 }}>{ant.testo}</div><div className="small muted" style={{ marginTop: 8 }}>{ant.sms.caratteri} caratteri{f.canale === 'SMS' ? `, ${ant.sms.parti} SMS per destinatario${ant.sms.unicode ? ' (caratteri speciali: 70 per SMS)' : ''}` : ''}</div></>}
          <div className="small muted" style={{ marginTop: 8 }}>Esempio con Maria Rossi, Studio Rossi.</div>
        </Modal>
      )}
      {prova && (
        <Modal title="Invio di prova" onClose={() => setProva(null)} footer={<><button className="btn ghost" onClick={() => setProva(null)}>Annulla</button><button className="btn" disabled={busy || prova.telefono.trim().length < 8} onClick={() => inviaProva(prova.telefono)}>Invia prova</button></>}>
          <ErrorBox error={err} />
          <Field label="Cellulare su cui ricevere la prova" help="Con il prefisso, per esempio +39 347 1234567"><input autoFocus value={prova.telefono} onChange={(e) => setProva({ telefono: e.target.value })} /></Field>
        </Modal>
      )}
      {chiedi && v && (
        <Modal title={v.serve_approvazione && c.stato !== 'APPROVATA' ? 'Chiedere l\'approvazione?' : 'Confermi l\'invio?'} onClose={() => setChiedi(false)} footer={<><button className="btn ghost" onClick={() => setChiedi(false)}>Indietro</button><button className="btn" disabled={busy} onClick={chiediInvio}>{v.serve_approvazione && c.stato !== 'APPROVATA' ? 'Chiedi l\'approvazione' : `Invia a ${n(v.destinatari)} destinatari`}</button></>}>
          <ErrorBox error={err} />
          <p><b>{c.nome}</b>: {CANALE[c.canale].label.toLowerCase()} {FINALITA[c.finalita].label.toLowerCase()} a <b>{n(v.destinatari)} destinatari</b>{v.esclusi ? `; ${n(v.esclusi)} restano fuori dai controlli` : ''}.{v.costo_stimato > 0 ? ` Costo stimato ${v.costo_stimato.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}.` : ''}</p>
          {v.serve_approvazione && c.stato !== 'APPROVATA' ? <p className="small muted">{c.finalita === 'PROMOZIONALE' ? 'Le campagne promozionali' : `Gli invii oltre ${n(v.soglia_approvazione)} destinatari`} passano da un amministratore diverso da chi chiede. Dopo l'approvazione torni qui e confermi l'invio.</p>
            : <p className="small muted">{f.programmata_il ? `Partirà il ${itDateTime(new Date(f.programmata_il))}.` : 'Parte subito, a scaglioni.'} Un messaggio partito non si richiama: si può solo fermare ciò che è ancora in coda.</p>}
        </Modal>
      )}
      {vedi && v && (
        <Modal wide title={vedi === 'ok' ? `Chi riceve (${n(v.destinatari)})` : `Esclusi (${n(v.esclusi)})`} onClose={() => setVedi(null)} footer={<button className="btn" onClick={() => setVedi(null)}>Chiudi</button>}>
          <div className="table-wrap" style={{ maxHeight: 460, overflow: 'auto' }}><table className="t"><tbody>{(vedi === 'ok' ? v.anteprima : v.anteprima_esclusi).map((d, i) => <tr key={i}><td>{d.nome || <span className="muted">–</span>}</td><td className="mono small">{d.indirizzo || <span className="muted">–</span>}</td><td className="small muted">{vedi === 'ok' ? [d.dettaglio, d.lista].filter(Boolean).join(' · ') : d.motivo}</td></tr>)}</tbody></table></div>
          {(vedi === 'ok' ? v.destinatari : v.esclusi) > 200 && <div className="small muted" style={{ marginTop: 6 }}>Mostrati i primi 200.</div>}
        </Modal>
      )}
      {ferma && <ConfirmModal danger title={c.stato === 'IN_INVIO' ? 'Fermare l\'invio?' : 'Annullare la campagna?'} text={c.stato === 'IN_INVIO' ? 'I messaggi già partiti non si richiamano. Si ferma ciò che è ancora in coda.' : 'La campagna non potrà più essere inviata.'} confirmText={c.stato === 'IN_INVIO' ? 'Ferma' : 'Annulla campagna'} onClose={() => setFerma(false)} onConfirm={async () => { await api.post(`/campagne/${id}/annulla`, {}); await camp.reload(); }} />}
    </div>
  );
}

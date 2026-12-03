// Calendario delle riunioni: clic sul giorno per una nuova riunione, clic sulla riunione per ordine del giorno, invitati, convocazione
// (documento ed email da odv@), presenze (i membri si cliccano; audizioni di personale interno dall'elenco, esterni con documento) e verbale.
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, useApi, apiBase, base } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge, Field, Modal, Tabs, useToast } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itData, itDataOra, MESI, oggi, STATO_R, STATO_V, MODALITA, apri } from '../util.js';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export default function Calendario({ u }) {
  const [mese, setMese] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const { data, error, reload } = useApi(`/riunioni?anno=${mese.getFullYear()}`, [mese.getFullYear()]);
  const [aperta, setAperta] = useState(null);   // { id } oppure { nuova: 'AAAA-MM-GG' }
  const gestisce = u.isMembro || u.titolare;
  const giorni = useMemo(() => { const primo = new Date(mese); const off = (primo.getDay() + 6) % 7; const start = new Date(primo); start.setDate(1 - off);
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; }); }, [mese]);
  if (error) return <ErrorBox error={error} />;
  const del = (d) => (data || []).filter((r) => r.data === iso(d));
  const sposta = (n) => setMese(new Date(mese.getFullYear(), mese.getMonth() + n, 1));
  return (
    <div>
      <PageHead title="Calendario delle riunioni" icon="calendar" sub="Clicca un giorno per programmare una riunione; clicca una riunione per ordine del giorno, invitati, convocazione, presenze e verbale"
        actions={gestisce && <button className="btn" onClick={() => setAperta({ nuova: oggi() })}><Icon name="plus" />Nuova riunione</button>} />
      <Card title={<span style={{ textTransform: 'capitalize' }}>{MESI[mese.getMonth()]} {mese.getFullYear()}</span>} icon="calendar" actions={<><button className="btn sm ghost" onClick={() => sposta(-1)}>‹</button><button className="btn sm ghost" onClick={() => { const d = new Date(); setMese(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Oggi</button><button className="btn sm ghost" onClick={() => sposta(1)}>›</button></>}>
        {!data ? <Loading /> : <div className="odv-cal">
          {['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map((g) => <div key={g} className="dow">{g}</div>)}
          {giorni.map((d) => <div key={iso(d)} role="button" tabIndex={0} className={`odv-day ${d.getMonth() !== mese.getMonth() ? 'fuori' : ''} ${iso(d) === oggi() ? 'oggi' : ''}`} onClick={() => gestisce && setAperta({ nuova: iso(d) })} onKeyDown={(e) => e.key === 'Enter' && gestisce && setAperta({ nuova: iso(d) })}>
            <span className="n">{d.getDate()}</span>
            {del(d).map((r) => <button key={r.id} className={`odv-ev ${r.stato}`} onClick={(e) => { e.stopPropagation(); setAperta({ id: r.id }); }} title={`Riunione n. ${r.numero}/${r.anno} · ${STATO_R[r.stato][0]}`}>{r.ora_inizio} · n. {r.numero}</button>)}
          </div>)}
        </div>}
      </Card>
      <Card title={`Riunioni ${mese.getFullYear()}`} icon="list" flush>
        <div className="table-wrap"><table className="t"><thead><tr><th>N.</th><th>Data</th><th>Luogo e modalità</th><th className="num">Punti</th><th>Stato</th><th>Convocata</th><th>Verbale</th></tr></thead><tbody>
          {(data || []).filter((r) => r.anno === mese.getFullYear()).map((r) => <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => setAperta({ id: r.id })}><td className="strong">{r.numero}/{r.anno}</td><td>{itData(r.data)} ore {r.ora_inizio}</td><td>{r.luogo || 'da definire'}<div className="small muted">{MODALITA[r.modalita]}{r.tipo === 'STRAORDINARIA' ? ' · straordinaria' : ''}</div></td>
            <td className="num">{r.punti}</td><td><Badge tone={STATO_R[r.stato][1]}>{STATO_R[r.stato][0]}</Badge></td><td className="small">{r.convocata_at ? itDataOra(r.convocata_at) : ''}</td><td>{r.verbale_stato ? <Badge tone={STATO_V[r.verbale_stato][1]}>{STATO_V[r.verbale_stato][0]}</Badge> : <span className="small muted">da redigere</span>}</td></tr>)}
          {data && !data.some((r) => r.anno === mese.getFullYear()) && <tr><td colSpan={7} className="empty">Nessuna riunione nel {mese.getFullYear()}.</td></tr>}
        </tbody></table></div>
      </Card>
      {aperta && <Riunione u={u} id={aperta.id} nuova={aperta.nuova} onClose={() => { setAperta(null); reload(); }} onCreata={(id) => { setAperta({ id }); reload(); }} />}
    </div>
  );
}

const VUOTA = (data) => ({ data, ora_inizio: '10:00', ora_fine: '12:00', luogo: '', modalita: 'PRESENZA', collegamento: '', tipo: 'ORDINARIA', note: '', odg: [{ titolo: '', relatore: '' }] });
function Riunione({ u, id, nuova, onClose, onCreata }) {
  const toast = useToast(); const nav = useNavigate();
  const [r, setR] = useState(null); const [f, setF] = useState(nuova ? VUOTA(nuova) : null); const [tab, setTab] = useState('dati'); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const gestisce = u.isMembro || u.titolare;
  const carica = async (rid = id) => { const x = await api.get(`/riunioni/${rid}`); setR(x); setF({ data: x.data, ora_inizio: x.ora_inizio, ora_fine: x.ora_fine || '', luogo: x.luogo || '', modalita: x.modalita, collegamento: x.collegamento || '', tipo: x.tipo, note: x.note || '', odg: x.odg.length ? x.odg.map((o) => ({ titolo: o.titolo, relatore: o.relatore || '' })) : [{ titolo: '', relatore: '' }] }); return x; };
  useEffect(() => { if (id) carica(id).catch(setErr); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  const fai = async (fn, ok) => { setErr(null); setBusy(true); try { const x = await fn(); if (ok) toast(typeof ok === 'function' ? ok(x) : ok); return x; } catch (e) { setErr(e); return null; } finally { setBusy(false); } };
  const corpo = () => ({ ...f, odg: f.odg.filter((o) => o.titolo.trim()).map((o) => ({ titolo: o.titolo.trim(), relatore: o.relatore || null })) });
  const salva = () => fai(async () => { if (r) { await api.put(`/riunioni/${r.id}`, corpo()); await carica(r.id); } else { const x = await api.post('/riunioni', corpo()); onCreata(x.id); } }, 'Riunione salvata');
  const bloccata = r && r.verbale && r.verbale.stato && r.verbale.stato !== 'BOZZA';
  const s = (k, v) => setF((x) => ({ ...x, [k]: v })); const sOdg = (i, k, v) => setF((x) => ({ ...x, odg: x.odg.map((o, j) => (j === i ? { ...o, [k]: v } : o)) }));
  if (!f) return <Modal title="Riunione" onClose={onClose}>{err ? <ErrorBox error={err} /> : <Loading />}</Modal>;
  const tabs = [{ value: 'dati', label: 'Dati e ordine del giorno' }, ...(r ? [{ value: 'invitati', label: `Convocati e invitati (${r.partecipanti.filter((p) => p.tipo === 'MEMBRO' || p.invitato).length})` }, ...(u.isMembro ? [{ value: 'presenze', label: 'Presenze e audizioni' }] : []), { value: 'convocazione', label: 'Convocazione' }] : [])];
  return (
    <Modal wide title={r ? `Riunione n. ${r.numero}/${r.anno} · ${itData(r.data)}` : `Nuova riunione · ${itData(f.data)}`} onClose={onClose}
      footer={<>{r && <Badge tone={STATO_R[r.stato][1]}>{STATO_R[r.stato][0]}</Badge>}<span className="spacer" />
        {r && u.isMembro && r.stato !== 'ANNULLATA' && <button className="btn ghost" disabled={busy} onClick={async () => { const v = r.verbale?.id ? r.verbale : await fai(() => api.post(`/riunioni/${r.id}/verbale`, {})); if (v?.id) nav(`${base}/verbali/${v.id}`); }}><Icon name="doc" />{r.verbale?.id ? 'Apri il verbale' : 'Redigi il verbale'}</button>}
        {r && !u.isMembro && r.verbale?.id && <button className="btn ghost" onClick={() => nav(`${base}/verbali/${r.verbale.id}`)}><Icon name="doc" />Apri il verbale approvato</button>}
        {r && gestisce && !r.verbale && r.stato !== 'ANNULLATA' && <button className="btn ghost" style={{ color: 'var(--red)' }} disabled={busy} onClick={() => window.confirm('Annullare la riunione?') && fai(async () => { await api.post(`/riunioni/${r.id}/stato`, { stato: 'ANNULLATA' }); await carica(r.id); }, 'Riunione annullata')}>Annulla la riunione</button>}
        {gestisce && tab === 'dati' && !bloccata && <button className="btn" disabled={busy} onClick={salva}>{r ? 'Salva' : 'Crea la riunione'}</button>}</>}>
      {err && <ErrorBox error={err} />}
      {r?.riservato && <div className="odv-riservato">Presenze, audizioni e verbale in bozza sono riservati ai membri dell'Organismo.</div>}
      {r && <Tabs value={tab} onChange={setTab} items={tabs} />}
      {tab === 'dati' && <>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <Field label="Data" required><input type="date" disabled={!gestisce || bloccata} value={f.data} onChange={(e) => s('data', e.target.value)} /></Field>
          <Field label="Ora di inizio" required><input type="time" disabled={!gestisce || bloccata} value={f.ora_inizio} onChange={(e) => s('ora_inizio', e.target.value)} /></Field>
          <Field label="Termine previsto"><input type="time" disabled={!gestisce || bloccata} value={f.ora_fine} onChange={(e) => s('ora_fine', e.target.value)} /></Field>
          <Field label="Tipo"><select disabled={!gestisce || bloccata} value={f.tipo} onChange={(e) => s('tipo', e.target.value)}><option value="ORDINARIA">Ordinaria</option><option value="STRAORDINARIA">Straordinaria</option></select></Field>
          <Field label="Luogo"><input disabled={!gestisce || bloccata} value={f.luogo} placeholder="es. Direzione Generale, Firenze" onChange={(e) => s('luogo', e.target.value)} /></Field>
          <Field label="Modalità"><select disabled={!gestisce || bloccata} value={f.modalita} onChange={(e) => s('modalita', e.target.value)}>{Object.entries(MODALITA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          {f.modalita !== 'PRESENZA' && <Field label="Collegamento"><input disabled={!gestisce || bloccata} value={f.collegamento} placeholder="Link Teams" onChange={(e) => s('collegamento', e.target.value)} /></Field>}
        </div>
        <div className="row" style={{ marginTop: 12 }}><b>Ordine del giorno</b><span className="spacer" />{gestisce && !bloccata && <button className="btn sm ghost" onClick={() => setF((x) => ({ ...x, odg: [...x.odg, { titolo: '', relatore: '' }] }))}>+ punto</button>}</div>
        {f.odg.map((o, i) => <div key={i} className="row" style={{ marginTop: 6, gap: 8 }}><span className="strong" style={{ width: 22 }}>{i + 1}.</span><input style={{ flex: 3 }} disabled={!gestisce || bloccata} value={o.titolo} placeholder="Argomento" onChange={(e) => sOdg(i, 'titolo', e.target.value)} /><input style={{ flex: 1 }} disabled={!gestisce || bloccata} value={o.relatore} placeholder="Relatore (facoltativo)" onChange={(e) => sOdg(i, 'relatore', e.target.value)} />
          {gestisce && !bloccata && <button className="iconbtn" onClick={() => setF((x) => ({ ...x, odg: x.odg.filter((_, j) => j !== i) }))} aria-label="Togli"><Icon name="trash" /></button>}</div>)}
        <Field label="Note per la convocazione" className="mt"><textarea rows={2} disabled={!gestisce || bloccata} value={f.note} onChange={(e) => s('note', e.target.value)} /></Field>
        {!r && <p className="small muted">Alla creazione i membri in carica sono convocati di diritto. Invitati e convocazione si gestiscono subito dopo.</p>}
      </>}
      {r && tab === 'invitati' && <Invitati u={u} r={r} ricarica={() => carica(r.id)} fai={fai} soloInvitati />}
      {r && tab === 'presenze' && <Presenze u={u} r={r} ricarica={() => carica(r.id)} fai={fai} bloccata={bloccata} />}
      {r && tab === 'convocazione' && <div style={{ marginTop: 10 }}>
        <p>{r.convocata_at ? <>Convocazione inviata il <b>{itDataOra(r.convocata_at)}</b> da {r.convocata_da} a: {r.convocazione_destinatari}.</> : 'Convocazione non ancora inviata.'}</p>
        <p className="small muted">L'email parte da <b>{u.casella}</b> ai membri in carica e agli invitati con indirizzo, con la convocazione in allegato (ordine del giorno, luogo, convocati e invitati).</p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {gestisce && <button className="btn ghost" disabled={busy} onClick={() => fai(async () => { await api.post(`/riunioni/${r.id}/convoca`, { solo_documento: true, senza_odg: true }); await carica(r.id); apri(`${apiBase}/riunioni/${r.id}/convocazione.pdf`); }, 'Convocazione generata')}><Icon name="doc" />Genera e apri la convocazione</button>}
          {r.ha_convocazione && <button className="btn ghost" onClick={() => apri(`${apiBase}/riunioni/${r.id}/convocazione.docx`)}><Icon name="download" />Scarica in Word</button>}
          {gestisce && r.stato !== 'ANNULLATA' && <button className="btn" disabled={busy} onClick={() => window.confirm(`Inviare la convocazione da ${u.casella} a membri e invitati?`) && fai(async () => { const x = await api.post(`/riunioni/${r.id}/convoca`, {}); await carica(r.id); return x; }, (x) => `Convocazione inviata a ${x.destinatari.length} destinatari${x.senza_email?.length ? `; senza email: ${x.senza_email.join(', ')}` : ''}`)}><Icon name="send" />{r.convocata_at ? 'Invia di nuovo' : 'Invia la convocazione'}</button>}
        </div>
      </div>}
    </Modal>
  );
}

// Aggiunta di una persona: personale interno dall'elenco dell'anagrafica; esterni con cognome, nome e documento di identità
function Aggiungi({ r, ricarica, fai, audizione, u }) {
  const [tipo, setTipo] = useState('INTERNO'); const [q, setQ] = useState(''); const [trovati, setTrovati] = useState([]); const [p, setP] = useState(null);
  const [e, setE] = useState({ cognome: '', nome: '', ruolo: '', email: '', documento_tipo: 'Carta di identità', documento_numero: '' });
  useEffect(() => { if (tipo !== 'INTERNO' || q.trim().length < 2) { setTrovati([]); return undefined; } const t = setTimeout(() => api.get(`/persone?q=${encodeURIComponent(q)}`, { silent: true }).then(setTrovati).catch(() => {}), 250); return () => clearTimeout(t); }, [q, tipo]);
  const aggiungi = () => fai(async () => { await api.post(`/riunioni/${r.id}/partecipanti`, tipo === 'INTERNO' ? { tipo, person_id: p?.id, ruolo: e.ruolo || null, invitato: !audizione } : { tipo, ...e, email: e.email || null, invitato: !audizione }); setP(null); setQ(''); setE({ cognome: '', nome: '', ruolo: '', email: '', documento_tipo: 'Carta di identità', documento_numero: '' }); await ricarica(); }, 'Persona aggiunta');
  return (
    <div className="odv-punto" style={{ marginTop: 12 }}>
      <div className="row" style={{ gap: 8, marginBottom: 8 }}><b>{audizione ? 'Aggiungi una persona in audizione' : 'Aggiungi un invitato'}</b><span className="spacer" />
        <div className="seg"><button type="button" className={tipo === 'INTERNO' ? 'on' : ''} onClick={() => setTipo('INTERNO')}>Personale interno</button><button type="button" className={tipo === 'ESTERNO' ? 'on' : ''} onClick={() => setTipo('ESTERNO')}>Persona esterna</button></div></div>
      {tipo === 'INTERNO' ? <div className="form-grid">
        <Field label="Persona (dall'elenco del personale)">{p ? <div className="row"><b>{p.cognome} {p.nome}</b><span className="small muted">{p.sede || ''}</span><button className="btn sm ghost" onClick={() => setP(null)}>Cambia</button></div> : <><input value={q} placeholder="Cerca per cognome" onChange={(ev) => setQ(ev.target.value)} />
          {trovati.length > 0 && <div style={{ border: '1px solid var(--line, #dde3e5)', borderRadius: 8, marginTop: 4, maxHeight: 180, overflow: 'auto' }}>{trovati.map((x) => <button key={x.id} type="button" className="odv-ev" style={{ borderRadius: 0, background: 'transparent', color: 'inherit', padding: '6px 10px' }} onClick={() => setP(x)}>{x.cognome} {x.nome}{x.sede ? ` · ${x.sede}` : ''}</button>)}</div>}</>}</Field>
        <Field label="Funzione o motivo"><input value={e.ruolo} onChange={(ev) => setE({ ...e, ruolo: ev.target.value })} /></Field>
      </div> : <div className="form-grid">
        <Field label="Cognome" required><input value={e.cognome} onChange={(ev) => setE({ ...e, cognome: ev.target.value })} /></Field>
        <Field label="Nome" required><input value={e.nome} onChange={(ev) => setE({ ...e, nome: ev.target.value })} /></Field>
        <Field label="Funzione o motivo"><input value={e.ruolo} onChange={(ev) => setE({ ...e, ruolo: ev.target.value })} /></Field>
        {!audizione && <Field label="Email (per la convocazione)"><input type="email" value={e.email} onChange={(ev) => setE({ ...e, email: ev.target.value })} /></Field>}
        {u.isMembro && <><Field label="Documento di identità"><select value={e.documento_tipo} onChange={(ev) => setE({ ...e, documento_tipo: ev.target.value })}>{['Carta di identità', 'Passaporto', 'Patente di guida', 'Altro documento'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Numero del documento"><input value={e.documento_numero} onChange={(ev) => setE({ ...e, documento_numero: ev.target.value })} /></Field></>}
      </div>}
      <button className="btn sm" style={{ marginTop: 8 }} disabled={tipo === 'INTERNO' ? !p : !(e.cognome.trim() && e.nome.trim())} onClick={aggiungi}>Aggiungi</button>
    </div>
  );
}
function Invitati({ u, r, ricarica, fai }) {
  const gestisce = u.isMembro || u.titolare; const lista = r.partecipanti.filter((p) => p.tipo === 'MEMBRO' || p.invitato);
  return (
    <div style={{ marginTop: 10 }}>
      <div className="table-wrap"><table className="t"><thead><tr><th>Persona</th><th>Ruolo</th><th>Email</th><th /></tr></thead><tbody>
        {lista.map((p) => <tr key={p.id}><td className="strong">{p.nome} {p.cognome}</td><td>{p.tipo === 'MEMBRO' ? p.ruolo : <>{p.ruolo || ''} <Badge tone="grey">{p.tipo === 'INTERNO' ? 'Invitato interno' : 'Invitato esterno'}</Badge></>}</td><td className="small">{p.email || <span style={{ color: 'var(--red)' }}>manca: non riceve la convocazione</span>}</td>
          <td className="num">{gestisce && p.tipo !== 'MEMBRO' && <button className="iconbtn" onClick={() => fai(async () => { await api.del(`/riunioni/${r.id}/partecipanti/${p.id}`); await ricarica(); })} aria-label="Togli"><Icon name="trash" /></button>}</td></tr>)}
      </tbody></table></div>
      {gestisce && r.stato !== 'ANNULLATA' && <Aggiungi r={r} ricarica={ricarica} fai={fai} u={u} />}
    </div>
  );
}
function Presenze({ u, r, ricarica, fai, bloccata }) {
  const [p, setP] = useState(() => r.partecipanti.map((x) => ({ ...x }))); const [ore, setOre] = useState({ i: r.ora_inizio_effettiva || r.ora_inizio, f: r.ora_fine_effettiva || r.ora_fine || '' });
  useEffect(() => { setP(r.partecipanti.map((x) => ({ ...x }))); }, [r]);
  const cambia = (id, patch) => setP((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const giro = (x) => (bloccata ? null : cambia(x.id, x.presente === true && !x.collegato ? { presente: true, collegato: true } : x.presente === true ? { presente: false, collegato: false } : x.presente === false ? { presente: null, collegato: false } : { presente: true, collegato: false }));
  const salva = () => fai(async () => { await api.put(`/riunioni/${r.id}/presenze`, { presenze: p.map((x) => ({ id: x.id, presente: x.presente, collegato: x.collegato, nota: x.nota || null, documento_tipo: x.documento_tipo || null, documento_numero: x.documento_numero || null })), ora_inizio_effettiva: ore.i || null, ora_fine_effettiva: ore.f || null }); await ricarica(); }, 'Presenze registrate');
  const chip = (x) => <button key={x.id} type="button" className={`odv-chip ${x.presente === true ? 'si' : x.presente === false ? 'no' : ''}`} onClick={() => giro(x)}><b>{x.nome} {x.cognome}</b><span>{x.ruolo || (x.tipo === 'INTERNO' ? 'Personale interno' : 'Esterno')} · {x.presente === true ? (x.collegato ? 'presente da remoto' : 'presente') : x.presente === false ? 'assente' : 'da rilevare'}</span></button>;
  const altri = p.filter((x) => x.tipo !== 'MEMBRO');
  return (
    <div style={{ marginTop: 10 }}>
      <div className="row" style={{ marginBottom: 6 }}><b>Membri dell'Organismo</b><span className="small muted">clicca per segnare: presente, da remoto, assente</span></div>
      <div className="odv-pres">{p.filter((x) => x.tipo === 'MEMBRO').map(chip)}</div>
      {p.filter((x) => x.tipo === 'MEMBRO' && x.presente === false).map((x) => <Field key={x.id} label={`Motivo dell'assenza di ${x.nome} ${x.cognome}`} className="mt"><input disabled={bloccata} value={x.nota || ''} placeholder="es. assente giustificato" onChange={(e) => cambia(x.id, { nota: e.target.value })} /></Field>)}
      <div className="row" style={{ margin: '14px 0 6px' }}><b>Invitati e persone in audizione</b></div>
      {!altri.length && <div className="small muted">Nessuna persona oltre ai membri.</div>}
      {altri.map((x) => <div key={x.id} className="row" style={{ gap: 8, marginBottom: 6, alignItems: 'flex-end', flexWrap: 'wrap' }}>{chip(x)}
        {x.tipo === 'ESTERNO' && <><Field label="Documento"><select disabled={bloccata} value={x.documento_tipo || 'Carta di identità'} onChange={(e) => cambia(x.id, { documento_tipo: e.target.value })}>{['Carta di identità', 'Passaporto', 'Patente di guida', 'Altro documento'].map((d) => <option key={d}>{d}</option>)}</select></Field>
          <Field label="Numero"><input disabled={bloccata} value={x.documento_numero || ''} onChange={(e) => cambia(x.id, { documento_numero: e.target.value, documento_tipo: x.documento_tipo || 'Carta di identità' })} /></Field></>}
        {!bloccata && <button className="iconbtn" onClick={() => fai(async () => { await api.del(`/riunioni/${r.id}/partecipanti/${x.id}`); await ricarica(); })} aria-label="Togli"><Icon name="trash" /></button>}</div>)}
      {!bloccata && <Aggiungi r={r} ricarica={ricarica} fai={fai} audizione u={u} />}
      <div className="form-grid" style={{ marginTop: 12 }}>
        <Field label="Ora effettiva di inizio"><input type="time" disabled={bloccata} value={ore.i} onChange={(e) => setOre({ ...ore, i: e.target.value })} /></Field>
        <Field label="Ora effettiva di chiusura"><input type="time" disabled={bloccata} value={ore.f} onChange={(e) => setOre({ ...ore, f: e.target.value })} /></Field>
      </div>
      {bloccata ? <p className="small muted">Il verbale è stato chiuso: le presenze non si modificano più.</p> : <button className="btn" style={{ marginTop: 10 }} onClick={salva}>Registra le presenze</button>}
    </div>
  );
}

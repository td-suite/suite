// Verbali: archivio ed elaborazione. Il verbale nasce precompilato dalla riunione; il redattore scrive discussione e determinazioni di
// ogni punto, lo chiude e lo firma; gli altri membri lo approvano (giorno e ora registrati) o chiedono una modifica.
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useApi, apiBase, base } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge, Field, Empty, useToast } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itData, itDataOra, STATO_V, apri } from '../util.js';

export default function Verbali({ u }) {
  const { data, error } = useApi('/verbali');
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  return (
    <div>
      <PageHead title="Verbali delle riunioni" icon="doc" sub={data.solo_approvati ? 'Archivio dei verbali approvati (sola lettura). Bozze e verbali in approvazione sono riservati ai membri.' : 'Bozze, verbali in approvazione e archivio dei verbali approvati. Un verbale si apre dalla riunione, nel calendario.'} />
      <Card title="Archivio" icon="folder" flush>
        {!data.verbali.length ? <Empty icon="doc" title="Nessun verbale" compact>{u.isMembro ? 'Apri una riunione dal calendario e scegli "Redigi il verbale".' : 'Non ci sono ancora verbali approvati.'}</Empty> : <div className="table-wrap"><table className="t"><thead><tr><th>N.</th><th>Riunione</th><th>Stato</th><th>Chiuso dal redattore</th><th>Approvazioni</th><th>Approvato</th><th /></tr></thead><tbody>
          {data.verbali.map((v) => <tr key={v.id}><td className="strong"><Link to={`${base}/verbali/${v.id}`}>{v.numero}/{v.anno}</Link></td><td>{itData(v.data)} ore {v.ora_inizio}<div className="small muted">{v.luogo || ''}</div></td><td><Badge tone={STATO_V[v.stato][1]}>{STATO_V[v.stato][0]}</Badge></td>
            <td className="small">{itDataOra(v.chiuso_at)}</td><td>{v.firme_attese ? `${v.firme} di ${v.firme_attese}` : ''}</td><td className="small">{itDataOra(v.approvato_at)}</td>
            <td className="num" style={{ whiteSpace: 'nowrap' }}><Link className="btn sm ghost" to={`${base}/verbali/${v.id}`}>Apri</Link> <button className="btn sm ghost" onClick={() => apri(`${apiBase}/verbali/${v.id}/file.pdf`)}>PDF</button></td></tr>)}
        </tbody></table></div>}
      </Card>
    </div>
  );
}

export function Verbale({ u }) {
  const { id } = useParams(); const toast = useToast();
  const [v, setV] = useState(null); const [c, setC] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false); const [sporco, setSporco] = useState(false); const [nota, setNota] = useState('');
  const carica = async () => { const x = await api.get(`/verbali/${id}`); setV(x); setC({ premessa: '', varie: '', chiusura: '', punti: [], ...x.contenuto }); setSporco(false); return x; };
  useEffect(() => { carica().catch(setErr); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  if (err && !v) return <ErrorBox error={err} />; if (!v || !c) return <Loading />;
  const bozza = v.stato === 'BOZZA' && u.isMembro;
  const fai = async (fn, ok) => { setErr(null); setBusy(true); try { const x = await fn(); if (ok) toast(typeof ok === 'function' ? ok(x) : ok); return x; } catch (e) { setErr(e); window.scrollTo({ top: 0, behavior: 'smooth' }); return null; } finally { setBusy(false); } };
  const salva = () => fai(async () => { await api.put(`/verbali/${id}`, { contenuto: c }); await carica(); }, 'Bozza salvata');
  const set = (k, val) => { setC((x) => ({ ...x, [k]: val })); setSporco(true); }; const setP = (i, k, val) => { setC((x) => ({ ...x, punti: x.punti.map((p, j) => (j === i ? { ...p, [k]: val } : p)) })); setSporco(true); };
  const mia = v.firme.find((f) => f.membro_id === u.membroId && f.ruolo === 'APPROVATORE');
  const anteprima = async (est) => { if (sporco) { const ok = await salva(); if (ok === null) return; } apri(`${apiBase}/verbali/${id}/file.${est}`); };
  return (
    <div>
      <PageHead title={`Verbale n. ${v.numero}/${v.anno}`} icon="doc" crumb={<Link to={`${base}/verbali`}>Verbali</Link>} sub={`Riunione del ${itData(v.data)} ore ${v.ora_inizio}${v.luogo ? ` · ${v.luogo}` : ''}`}
        actions={<><Badge tone={STATO_V[v.stato][1]}>{STATO_V[v.stato][0]}</Badge><button className="btn ghost" disabled={busy} onClick={() => anteprima('pdf')}><Icon name="file" />{v.stato === 'BOZZA' ? 'Anteprima PDF' : 'Apri il PDF'}</button><button className="btn ghost" disabled={busy} onClick={() => anteprima('docx')}><Icon name="download" />Word</button>
          {bozza && <button className="btn ghost" disabled={busy || !sporco} onClick={salva}>Salva la bozza</button>}
          {bozza && <button className="btn" disabled={busy} onClick={async () => { if (!window.confirm('Chiudere e firmare il verbale? Dopo la chiusura non si modifica più e va in approvazione agli altri membri.')) return; if (sporco) { const ok = await salva(); if (ok === null) return; } await fai(async () => { const x = await api.post(`/verbali/${id}/chiudi`, {}); await carica(); return x; }, (x) => (x.email.inviata ? `Verbale firmato e inviato in approvazione a ${x.email.destinatari.length} membri` : `Verbale firmato. Email non inviata${x.email.errore ? `: ${x.email.errore}` : ''}`)); }}><Icon name="check" />Chiudi e firma</button>}</>} />
      {err && <ErrorBox error={err} />}
      {v.sola_lettura && <div className="odv-riservato">Verbale approvato, in sola lettura.</div>}
      {v.firme.length > 0 && <Card title="Firme e approvazioni" icon="check" flush><div className="table-wrap"><table className="t"><thead><tr><th>Membro</th><th>Ruolo</th><th>Esito</th><th>Giorno e ora</th><th>Nota</th></tr></thead><tbody>
        {v.firme.map((f) => <tr key={f.membro_id}><td className="strong">{f.nome} {f.cognome}</td><td>{f.ruolo === 'REDATTORE' ? 'Redattore' : 'Approvatore'}</td><td>{f.firmato_at ? <Badge tone="green">{f.ruolo === 'REDATTORE' ? 'Firmato' : 'Approvato'}</Badge> : <Badge tone="grey">In attesa</Badge>}</td><td>{itDataOra(f.firmato_at)}</td><td className="small">{f.nota || ''}</td></tr>)}
      </tbody></table></div></Card>}
      {v.stato === 'IN_APPROVAZIONE' && mia && !mia.firmato_at && <Card title="La tua approvazione" icon="check">
        <p>Leggi il verbale (PDF qui sopra) e approvalo: vengono registrati il giorno e l'ora. Se serve una correzione, scrivila e chiedi la modifica: il verbale torna in bozza al redattore.</p>
        <Field label="Nota (obbligatoria per chiedere una modifica)"><textarea rows={2} value={nota} onChange={(e) => setNota(e.target.value)} /></Field>
        <div className="row" style={{ gap: 8, marginTop: 8 }}><button className="btn" disabled={busy} onClick={() => fai(async () => { await api.post(`/verbali/${id}/approva`, { esito: 'APPROVATO', nota: nota || null }); await carica(); }, 'Verbale approvato')}><Icon name="check" />Approva il verbale</button>
          <button className="btn ghost" disabled={busy || !nota.trim()} onClick={() => fai(async () => { await api.post(`/verbali/${id}/approva`, { esito: 'RESPINTO', nota }); await carica(); }, 'Modifica richiesta: il verbale è tornato in bozza')}>Chiedi una modifica</button></div>
      </Card>}
      <Card title="Contenuto del verbale" icon="edit">
        <p className="small muted">Intestazione, presenti e assenti, persone in audizione, ordine del giorno e formula di chiusura sono già compilati dai dati della riunione. Restano da scrivere discussione e determinazioni di ciascun punto.</p>
        <Field label="Premessa (facoltativa)"><textarea rows={2} disabled={!bozza} value={c.premessa} onChange={(e) => set('premessa', e.target.value)} /></Field>
        {c.punti.map((p, i) => <div key={i} className="odv-punto" style={{ marginTop: 10 }}>
          <h3>Punto {i + 1}. {p.titolo}{p.relatore ? <span className="small muted"> · relatore {p.relatore}</span> : null}</h3>
          <Field label="Discussione" required><textarea rows={5} disabled={!bozza} value={p.discussione} onChange={(e) => setP(i, 'discussione', e.target.value)} /></Field>
          <Field label="Determinazioni dell'Organismo"><textarea rows={3} disabled={!bozza} value={p.decisioni} onChange={(e) => setP(i, 'decisioni', e.target.value)} /></Field>
        </div>)}
        {!c.punti.length && <div className="odv-avviso">La riunione non ha punti all'ordine del giorno: aggiungili dalla riunione, poi riapri il verbale.</div>}
        <Field label="Varie ed eventuali" className="mt"><textarea rows={2} disabled={!bozza} value={c.varie} onChange={(e) => set('varie', e.target.value)} /></Field>
        <Field label="Chiusura (se vuota si usa la formula standard con l'ora di chiusura)"><textarea rows={2} disabled={!bozza} value={c.chiusura} onChange={(e) => set('chiusura', e.target.value)} /></Field>
      </Card>
    </div>
  );
}

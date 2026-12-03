// Verbali: archivio ed elaborazione. Il verbale nasce precompilato dalla riunione; il redattore scrive discussione e determinazioni di
// ogni punto, lo chiude e lo firma; gli altri membri lo approvano (giorno e ora registrati) o chiedono una modifica.
import React, { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { api, useApi, apiBase, base } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge, Field, Empty, Modal, useToast } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itData, itDataOra, STATO_V, apri } from '../util.js';

export default function Verbali({ u }) {
  const { data, error } = useApi('/verbali'); const nav = useNavigate(); const toast = useToast();
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  const redigi = async (r) => { try { const v = await api.post(`/riunioni/${r.id}/verbale`, {}); nav(`${base}/verbali/${v.id}`); } catch (e) { toast(e.message); } };
  return (
    <div>
      <PageHead title="Verbali delle riunioni" icon="doc" sub={data.solo_approvati ? 'Archivio dei verbali approvati (sola lettura). Bozze e verbali in approvazione sono riservati ai membri.' : 'Bozze, verbali in approvazione e archivio dei verbali approvati. Un verbale si apre dalla riunione, nel calendario.'} />
      {(data.senza_verbale || []).length > 0 && <Card title="Riunioni senza verbale" icon="alert">
        {data.senza_verbale.map((r) => <div key={r.id} className="row" style={{ gap: 10, marginBottom: 6 }}><b>Riunione n. {r.numero}/{r.anno}</b><span className="muted">{itData(r.data)} ore {r.ora_inizio}</span><span className="spacer" /><button className="btn sm" onClick={() => redigi(r)}><Icon name="doc" />Redigi il verbale</button></div>)}
      </Card>}
      <Card title="Archivio" icon="folder" flush>
        {!data.verbali.length ? <Empty icon="doc" title="Nessun verbale" compact>{u.redige ? 'Apri una riunione dal calendario e scegli "Redigi il verbale".' : 'Non ci sono ancora verbali approvati.'}</Empty> : <div className="table-wrap"><table className="t"><thead><tr><th>N.</th><th>Riunione</th><th>Stato</th><th>Chiuso dal redattore</th><th>Approvazioni</th><th>Approvato</th><th /></tr></thead><tbody>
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
  const [v, setV] = useState(null); const [c, setC] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false); const [sporco, setSporco] = useState(false); const [nota, setNota] = useState(''); const [ai, setAi] = useState(null);
  const carica = async () => { const x = await api.get(`/verbali/${id}`); setV(x); setC({ premessa: '', varie: '', chiusura: '', punti: [], ...x.contenuto }); setSporco(false); return x; };
  useEffect(() => { carica().catch(setErr); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  if (err && !v) return <ErrorBox error={err} />; if (!v || !c) return <Loading />;
  const bozza = v.stato === 'BOZZA' && u.redige;
  const fai = async (fn, ok) => { setErr(null); setBusy(true); try { const x = await fn(); if (ok) toast(typeof ok === 'function' ? ok(x) : ok); return x; } catch (e) { setErr(e); window.scrollTo({ top: 0, behavior: 'smooth' }); return null; } finally { setBusy(false); } };
  const salva = () => fai(async () => { await api.put(`/verbali/${id}`, { contenuto: c }); await carica(); }, 'Bozza salvata');
  const set = (k, val) => { setC((x) => ({ ...x, [k]: val })); setSporco(true); }; const setP = (i, k, val) => { setC((x) => ({ ...x, punti: x.punti.map((p, j) => (j === i ? { ...p, [k]: val } : p)) })); setSporco(true); };
  const mia = v.firme.find((f) => f.membro_id === u.membroId && f.ruolo === 'APPROVATORE');
  const anteprima = async (est) => { if (sporco) { const ok = await salva(); if (ok === null) return; } apri(`${apiBase}/verbali/${id}/file.${est}`); };
  return (
    <div>
      <PageHead title={`Verbale n. ${v.numero}/${v.anno}`} icon="doc" crumb={<Link to={`${base}/verbali`}>Verbali</Link>} sub={`Riunione del ${itData(v.data)} ore ${v.ora_inizio}${v.luogo ? ` · ${v.luogo}` : ''}`}
        actions={<><Badge tone={STATO_V[v.stato][1]}>{STATO_V[v.stato][0]}</Badge><button className="btn ghost" disabled={busy} onClick={() => anteprima('pdf')}><Icon name="file" />{v.stato === 'BOZZA' ? 'Anteprima PDF' : 'Apri il PDF'}</button><button className="btn ghost" disabled={busy} onClick={() => anteprima('docx')}><Icon name="download" />Word</button>
          {bozza && <button className="btn ghost" disabled={busy} onClick={() => setAi({ appunti: '', sovrascrivi: false })} title="Dagli appunti della riunione, un testo per ogni punto all'ordine del giorno"><Icon name="sparkle" />Bozza con Claude</button>}
          {bozza && <button className="btn ghost" disabled={busy || !sporco} onClick={salva}>Salva la bozza</button>}
          {bozza && !u.isMembro && <span className="small muted">Chiusura e firma: da un componente dell'Organismo</span>}
          {bozza && u.isMembro && <button className="btn" disabled={busy} onClick={async () => { if (!window.confirm('Chiudere e firmare il verbale? Dopo la chiusura non si modifica più e va in approvazione agli altri membri.')) return; if (sporco) { const ok = await salva(); if (ok === null) return; } await fai(async () => { const x = await api.post(`/verbali/${id}/chiudi`, {}); await carica(); return x; }, (x) => (x.email.inviata ? `Verbale firmato e inviato in approvazione a ${x.email.destinatari.length} membri` : `Verbale firmato. Email non inviata${x.email.errore ? `: ${x.email.errore}` : ''}`)); }}><Icon name="check" />Chiudi e firma</button>}</>} />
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
      {ai && <Modal wide title="Bozza del verbale con Claude" onClose={() => setAi(null)} footer={<><button className="btn ghost" onClick={() => setAi(null)}>Annulla</button><button className="btn" disabled={busy} onClick={async () => { const x = await fai(async () => { const y = await api.post(`/verbali/${id}/bozza-ai`, { appunti: ai.appunti, sovrascrivi: ai.sovrascrivi, contenuto: c }); setAi(null); await carica(); return y; }, (y) => `Bozza pronta: ${y.bozza.riempiti} campi compilati${y.bozza.saltati ? `, ${y.bozza.saltati} lasciati com'erano` : ''}${y.bozza.segnaposti ? `, ${y.bozza.segnaposti} da completare` : ''}`); if (x === null) setAi(null); }}><Icon name="sparkle" />{busy ? 'Elaborazione…' : 'Prepara la bozza'}</button></>}>
        <p>Scrivi qui gli appunti della riunione, anche in forma libera e punto per punto. Claude ne ricava un testo da verbale per ogni punto all'ordine del giorno.</p>
        <Field label="Appunti della riunione"><textarea rows={10} value={ai.appunti} placeholder={'Punto 1: il Presidente illustra il report di novembre; nessuna anomalia; si chiede un dettaglio sulle deleghe di spesa.\nPunto 2: ...'} onChange={(e) => setAi({ ...ai, appunti: e.target.value })} /></Field>
        <Field label="Testi già scritti" className="inline"><input type="checkbox" checked={ai.sovrascrivi} onChange={(e) => setAi({ ...ai, sovrascrivi: e.target.checked })} /> sostituisci anche i campi già compilati</Field>
        <p className="small muted">La bozza riporta solo ciò che è negli appunti: dove manca qualcosa lascia la scritta "[da completare", e finché resta il verbale non si può chiudere. Va riletta e corretta dal redattore. Gli appunti e i dati della riunione vengono inviati al servizio Claude di Anthropic per l'elaborazione.</p>
      </Modal>}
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

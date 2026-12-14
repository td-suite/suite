import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, API_BASE } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi, Loading, Empty, Card, Badge, Modal, Field, Icon, useToast, ErrorBox } from '../components/ui.jsx';
import { itDate, itDateTime } from '../format.js';

// v0.99.40 · Valore di magazzino (CEO, 30/11/2026): i tre magazzini (Esterno, TD, Laboratorio) in un solo quadro con il loro valore.
// È il dato che va a bilancio. Il valore in alto è vivo e provvisorio; a bilancio va la CHIUSURA: fotografia riga per riga con le
// riserve dichiarate e un'impronta, che non si modifica e non si cancella. Schede: Dettaglio, Prezzi, Chiusure.
const BASE = '/orders';
const eur = (v) => (v == null ? '–' : Number(v).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' }));
const num = (v) => Number(v || 0).toLocaleString('it-IT', { maximumFractionDigits: 2 });
const prezzo = (v) => (v == null ? '–' : Number(v).toLocaleString('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4 }));
const PAGINE = { ESTERNO: 'magazzino', TD: 'magazzino-td', LAB: 'magazzino-laboratorio' };

export default function ValoreMagazzino() {
  const toast = useToast();
  const { user } = useAuth();
  const sup = user?.role === 'SUPERADMIN';
  const { data, error, reload } = useApi('/valore');
  const [scheda, setScheda] = useState('DET');
  const [mag, setMag] = useState('');
  const [solo, setSolo] = useState('');
  const [cerca, setCerca] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);
  const [chiudi, setChiudi] = useState(null);
  const [vedi, setVedi] = useState(null);
  const righe = data?.righe || [];
  const t = cerca.trim().toLowerCase();
  const elenco = useMemo(() => righe.filter((r) => (!mag || (mag.startsWith('LAB_') ? r.warehouse === 'LAB' && r.section === mag.slice(4) : r.warehouse === mag))
    && (!solo || (solo === 'senza' ? r.unit_price == null : solo === 'nonver' ? r.unit_price != null && !r.price_verified : r.unit_price === 0))
    && (!t || `${r.code} ${r.name} ${r.supplier || ''}`.toLowerCase().includes(t))), [righe, mag, solo, t]);
  if (error) return <div className="page"><ErrorBox error={error} /></div>;
  if (!data) return <div className="page"><Loading /></div>;
  const T = data.totali; const F = data.fonti; const M = data.magazzini;
  const gravi = data.riserve.filter((r) => r.grave); const note = data.riserve.filter((r) => !r.grave);
  const valida = data.chiusure.find((c) => c.valida);

  const aggiornaEsterno = async () => {
    setBusy(true);
    try { const out = await api.post('/valore/aggiorna-esterno'); const err = out.esiti.filter((x) => x.error); toast(err.length ? `Magazzino Esterno aggiornato in parte: ${err.map((x) => `${x.anno}: ${x.error}`).join(' · ')}` : 'Magazzino Esterno aggiornato: giacenze lette adesso da Silva', err.length ? 'err' : undefined); reload(); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const salvaPrezzo = async () => {
    setBusy(true);
    try { await api.put(`/valore/prezzi/${edit.r.article_id}`, { unit_price: edit.prezzo === '' ? null : Number(String(edit.prezzo).replace(',', '.')), price_verified: edit.verificato, price_source: edit.fonte || null }); toast('Prezzo registrato'); setEdit(null); reload(); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const registra = async () => {
    setBusy(true);
    try { const out = await api.post('/valore/chiusure', { label: chiudi.label, note: chiudi.note || null, conferma_riserve: chiudi.conferma }); toast(`Chiusura registrata: ${eur(out.totali.totale.valore)}`); setChiudi(null); setScheda('CHI'); reload(); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const apri = async (id) => { try { setVedi(await api.get(`/valore/chiusure/${id}`)); } catch (e) { toast(e.message, 'err'); } };

  const Tessera = ({ k, sotto }) => {
    const x = T[k];
    return (
      <div className="lab-tessera">
        <div className="lbl">{M[k]}</div>
        <div className="val">{eur(x.valore)}</div>
        <div className="foot">{num(x.articoli)} articoli con giacenza · {num(x.quantita)} unità</div>
        <div className="foot">{sotto}</div>
        {x.senza_prezzo > 0 && <div className="foot val-grave">{x.senza_prezzo} senza prezzo: {num(x.quantita_senza_prezzo)} unità non valorizzate</div>}
        {x.prezzo_non_verificato > 0 && <div className="foot avviso">{x.prezzo_non_verificato} con prezzo non verificato ({eur(x.valore_non_verificato)})</div>}
        <div className="foot"><Link to={`${BASE}/${PAGINE[k]}`}>Apri il magazzino</Link></div>
      </div>);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Valore di magazzino</h1><div className="sub">Magazzino Esterno, Magazzino TD e Magazzino Laboratorio in un solo quadro. Valore = quantità × prezzo unitario, IVA esclusa. Il valore qui sotto è provvisorio: a bilancio va una chiusura registrata.</div></div>
        <div className="row">
          <button className="btn ghost" disabled={busy} onClick={aggiornaEsterno}><Icon name="truck" size={16} />Aggiorna Magazzino Esterno</button>
          <a className="btn ghost" href={`${API_BASE}/valore/prospetto.xlsx`}><Icon name="download" size={16} />Prospetto provvisorio</a>
          {sup && <button className="btn" disabled={busy || !righe.length} onClick={() => setChiudi({ label: `Chiusura ${new Date(`${data.oggi}T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}`, note: '', conferma: false })}><Icon name="shield" size={16} />Registra chiusura</button>}
        </div>
      </div>

      <div className="lab-tessere">
        <Tessera k="ESTERNO" sotto={F.esterno_letto_il ? `letto da Silva il ${itDateTime(F.esterno_letto_il)}${F.esterno_letto_oggi ? '' : ' · non di oggi'}` : 'mai letto'} />
        <Tessera k="TD" sotto={F.td_ultimo ? `ultimo movimento ${itDateTime(F.td_ultimo)}` : 'nessun movimento'} />
        <Tessera k="LAB" sotto={F.lab_iniziale ? `Cold Room ${eur(T.LAB_COLD.valore)} · Warm Room ${eur(T.LAB_WARM.valore)}` : 'situazione di partenza non registrata'} />
        <div className="lab-tessera totale">
          <div className="lbl">Totale dei tre magazzini · provvisorio</div>
          <div className="val">{eur(T.totale.valore)}</div>
          <div className="foot">{num(T.totale.articoli)} articoli con giacenza{T.totale.senza_prezzo > 0 ? ` · ${T.totale.senza_prezzo} non valorizzati` : ''}</div>
          {data.iva_indetraibile > 0 && <div className="foot">IVA indetraibile su queste giacenze: {eur(data.iva_indetraibile)} (prestazioni esenti: è costo). Il valore qui sopra e le chiusure sono al netto dell'IVA.</div>}
          <div className="foot">{valida ? `Ultima chiusura: ${eur(valida.totals.totale.valore)} al ${itDate(valida.closing_date)}` : 'Nessuna chiusura registrata'}</div>
        </div>
      </div>

      {data.riserve.length > 0 && (
        <div className={`alert ${gravi.length ? 'err' : 'warn'} small`} style={{ marginBottom: 16 }}>
          <div><div className="strong">{gravi.length ? `${gravi.length} ${gravi.length === 1 ? 'riserva grave' : 'riserve gravi'}: questo valore non è pronto per il bilancio` : 'Note sul valore'}</div>
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>{gravi.map((r, i) => <li key={`g${i}`}>{r.testo}</li>)}{note.map((r, i) => <li key={`n${i}`} className="muted">{r.testo}</li>)}</ul></div>
        </div>)}

      <div className="tabs" role="tablist">{[['DET', `Dettaglio (${righe.length})`], ['PRE', 'Prezzi'], ['CHI', `Chiusure (${data.chiusure.length})`]].map(([k, l]) => <button key={k} role="tab" aria-selected={scheda === k} className={scheda === k ? 'on' : ''} onClick={() => setScheda(k)}>{l}</button>)}</div>

      {scheda === 'DET' && (
        <Card flush title="Giacenze valorizzate" actions={<div className="row" style={{ gap: 8 }}>
          <select value={mag} onChange={(e) => setMag(e.target.value)} style={{ width: 230 }}><option value="">Tutti i magazzini</option><option value="ESTERNO">{M.ESTERNO}</option><option value="TD">{M.TD}</option><option value="LAB">{M.LAB}</option><option value="LAB_COLD">{M.LAB} · Cold Room</option><option value="LAB_WARM">{M.LAB} · Warm Room</option></select>
          <select value={solo} onChange={(e) => setSolo(e.target.value)} style={{ width: 200 }}><option value="">Tutte le righe</option><option value="senza">Senza prezzo</option><option value="nonver">Prezzo non verificato</option><option value="zero">Prezzo zero</option></select>
          <input placeholder="Cerca codice o descrizione" value={cerca} onChange={(e) => setCerca(e.target.value)} style={{ width: 230 }} /></div>}>
          {!righe.length ? <Empty>Nessuna giacenza nei tre magazzini</Empty> : !elenco.length ? <Empty>Nessuna riga con questi filtri</Empty> : (
            <div className="table-wrap lab-scorri"><table className="t">
              <thead><tr><th>Magazzino</th><th>Articolo</th><th>Unità della giacenza</th><th className="num">Quantità</th><th className="num">Prezzo unitario</th><th className="num">Valore</th>{sup && <th />}</tr></thead>
              <tbody>{elenco.map((r) => (
                <tr key={`${r.warehouse}-${r.article_id}`}>
                  <td className="small">{M[r.warehouse]}{r.section && <div className="muted">{data.sezioni[r.section]}</div>}</td>
                  <td><div><span className="st-codice">{r.code}</span><span className="strong">{r.name}</span></div>{(r.supplier || r.price_source) && <div className="small muted">{[r.supplier, r.price_source && `prezzo da: ${r.price_source}`].filter(Boolean).join(' · ')}</div>}</td>
                  <td className="small">{r.unit || '–'}</td>
                  <td className="num strong">{num(r.qty)}</td>
                  <td className="num">{r.unit_price == null ? <Badge tone="red">senza prezzo</Badge> : <>{prezzo(r.unit_price)}{!r.price_verified && <div className="small"><Badge tone="amber">non verificato</Badge></div>}</>}</td>
                  <td className="num strong">{r.value == null ? <span className="muted">non valorizzato</span> : eur(r.value)}</td>
                  {sup && <td className="actions"><button className="btn sm ghost" onClick={() => setEdit({ r, prezzo: r.unit_price ?? '', verificato: r.price_verified === true, fonte: r.price_source || '' })}>Prezzo</button></td>}
                </tr>))}</tbody>
              <tfoot><tr><td className="strong" colSpan={3}>{elenco.length} righe in elenco</td><td className="num strong">{num(elenco.reduce((s, r) => s + r.qty, 0))}</td><td /><td className="num strong">{eur(elenco.reduce((s, r) => s + Math.round((r.value || 0) * 100), 0) / 100)}</td>{sup && <td />}</tr></tfoot>
            </table></div>)}
        </Card>)}

      {scheda === 'PRE' && <Prezzi sup={sup} totali={T.totale} onDone={reload} />}

      {scheda === 'CHI' && (
        <Card flush title="Chiusure registrate" actions={<span className="small muted">Una chiusura non si modifica e non si cancella. Un errore si corregge con una nuova chiusura nella stessa data: vale l'ultima versione.</span>}>
          {!data.chiusure.length ? <Empty>Nessuna chiusura: il valore a bilancio nasce da "Registra chiusura"</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Data</th><th>Chiusura</th><th className="num">{M.ESTERNO}</th><th className="num">{M.TD}</th><th className="num">{M.LAB}</th><th className="num">Totale</th><th>Riserve</th><th>Registrata da</th><th /></tr></thead>
              <tbody>{data.chiusure.map((c) => { const g = (c.reserves || []).filter((x) => x.grave).length; return (
                <tr key={c.id} className={c.valida ? '' : 'val-sostituita'}>
                  <td className="strong">{itDate(c.closing_date)}{c.version > 1 && <div className="small muted">versione {c.version}</div>}</td>
                  <td>{c.label}{!c.valida && <div className="small"><Badge tone="grey">sostituita</Badge></div>}{c.note && <div className="small muted">{c.note}</div>}</td>
                  <td className="num">{eur(c.totals.ESTERNO.valore)}</td><td className="num">{eur(c.totals.TD.valore)}</td><td className="num">{eur(c.totals.LAB.valore)}</td><td className="num strong">{eur(c.totals.totale.valore)}</td>
                  <td>{g > 0 ? <Badge tone="red">{g} {g === 1 ? 'grave' : 'gravi'}</Badge> : (c.reserves || []).length ? <Badge tone="amber">{c.reserves.length} {c.reserves.length === 1 ? 'nota' : 'note'}</Badge> : <Badge tone="green">nessuna</Badge>}</td>
                  <td className="small muted">{c.user_name || '–'}<div>{itDateTime(c.created_at)}</div></td>
                  <td className="actions"><button className="btn sm ghost" onClick={() => apri(c.id)}>Verifica</button><a className="btn sm ghost" href={`${API_BASE}/valore/chiusure/${c.id}/prospetto.xlsx`}>Prospetto</a></td>
                </tr>); })}</tbody>
            </table></div>)}
        </Card>)}

      {edit && (
        <Modal title={`Prezzo · ${edit.r.code} ${edit.r.name}`} onClose={() => setEdit(null)} footer={<><button className="btn ghost" onClick={() => setEdit(null)}>Annulla</button><button className="btn" disabled={busy || (edit.verificato && !edit.fonte.trim())} onClick={salvaPrezzo}>Registra il prezzo</button></>}>
          <p className="small muted">{M[edit.r.warehouse]} · in giacenza {num(edit.r.qty)} {edit.r.unit || 'unità'}. Il prezzo è per una unità della giacenza, IVA esclusa. Ogni cambio resta nello storico; le chiusure già registrate non cambiano.</p>
          <div className="form-grid">
            <Field label="Prezzo unitario (EUR, IVA esclusa)" help="Vuoto = prezzo non noto, la riga non è valorizzata"><input value={edit.prezzo} onChange={(e) => setEdit({ ...edit, prezzo: e.target.value })} autoFocus inputMode="decimal" /></Field>
            <Field label="Verificato su documento"><select value={edit.verificato ? '1' : '0'} onChange={(e) => setEdit({ ...edit, verificato: e.target.value === '1' })}><option value="0">No</option><option value="1">Sì: contratto, offerta o fattura</option></select></Field>
            <Field label={edit.verificato ? 'Documento (obbligatorio)' : 'Documento o fonte'}><input value={edit.fonte} onChange={(e) => setEdit({ ...edit, fonte: e.target.value })} placeholder="Per esempio: fattura n. 123 del 12/11/2026" /></Field>
          </div>
        </Modal>)}

      {chiudi && (
        <Modal title="Registra la chiusura di magazzino" onClose={() => setChiudi(null)} footer={<><button className="btn ghost" onClick={() => setChiudi(null)}>Annulla</button><button className="btn" disabled={busy || chiudi.label.trim().length < 3 || (gravi.length > 0 && !chiudi.conferma)} onClick={registra}>Registra la chiusura</button></>}>
          <p className="small">Si fotografano adesso i tre magazzini, riga per riga, alla data di oggi ({itDate(data.oggi)}): <b>{eur(T.totale.valore)}</b> su {num(T.totale.articoli)} articoli. La chiusura non si potrà modificare né cancellare.</p>
          <div className="form-grid">
            <Field label="Nome della chiusura"><input value={chiudi.label} onChange={(e) => setChiudi({ ...chiudi, label: e.target.value })} autoFocus /></Field>
            <Field label="Note"><textarea rows={2} value={chiudi.note} onChange={(e) => setChiudi({ ...chiudi, note: e.target.value })} /></Field>
          </div>
          {gravi.length > 0 && (
            <div className="alert err small" style={{ marginTop: 12 }}><div><div className="strong">Riserve gravi</div><ul style={{ margin: '6px 0 8px 18px', padding: 0 }}>{gravi.map((r, i) => <li key={i}>{r.testo}</li>)}</ul>
              <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}><input type="checkbox" checked={chiudi.conferma} onChange={(e) => setChiudi({ ...chiudi, conferma: e.target.checked })} style={{ width: 'auto', marginTop: 3 }} /><span>Registro comunque la chiusura con queste riserve: resteranno scritte nella chiusura e nel prospetto.</span></label></div></div>)}
        </Modal>)}

      {vedi && (
        <Modal title={`${vedi.label} · ${itDate(vedi.closing_date)}${vedi.version > 1 ? ` · versione ${vedi.version}` : ''}`} onClose={() => setVedi(null)} footer={<><a className="btn ghost" href={`${API_BASE}/valore/chiusure/${vedi.id}/prospetto.xlsx`}>Prospetto Excel</a><button className="btn" onClick={() => setVedi(null)}>Chiudi</button></>}>
          <div className={`alert ${vedi.integra ? 'ok' : 'err'} small`}><div><div className="strong">{vedi.integra ? 'Chiusura integra: le righe salvate corrispondono all\'impronta registrata' : 'ATTENZIONE: le righe salvate non corrispondono più all\'impronta registrata'}</div>
            <div className="val-impronta">SHA-256 {vedi.hash}</div></div></div>
          <table className="t" style={{ marginTop: 12 }}><tbody>
            <tr><td>{M.ESTERNO}</td><td className="num">{eur(vedi.totals.ESTERNO.valore)}</td></tr>
            <tr><td>{M.TD}</td><td className="num">{eur(vedi.totals.TD.valore)}</td></tr>
            <tr><td>{M.LAB} · Cold Room</td><td className="num">{eur(vedi.totals.LAB_COLD.valore)}</td></tr>
            <tr><td>{M.LAB} · Warm Room</td><td className="num">{eur(vedi.totals.LAB_WARM.valore)}</td></tr>
            <tr><td className="strong">Totale</td><td className="num strong">{eur(vedi.totals.totale.valore)}</td></tr>
          </tbody></table>
          <p className="small muted" style={{ marginTop: 10 }}>{vedi.lines_count} righe · registrata da {vedi.user_name || '–'} il {itDateTime(vedi.created_at)}{vedi.external_feed_at ? ` · Magazzino Esterno letto il ${itDateTime(vedi.external_feed_at)}` : ''}{vedi.valida ? '' : ' · sostituita da una versione successiva'}</p>
          {(vedi.reserves || []).length > 0 && <ul className="small" style={{ margin: '6px 0 0 18px', padding: 0 }}>{vedi.reserves.map((r, i) => <li key={i} className={r.grave ? 'val-grave' : 'muted'}>{r.testo}</li>)}</ul>}
        </Modal>)}
    </div>
  );
}

// Prezzi: il listino dei tre magazzini si scarica, si compila in Excel e si ricarica. Sempre anteprima, poi conferma.
function Prezzi({ sup, totali, onDone }) {
  const toast = useToast();
  const [file, setFile] = useState(null); const [pre, setPre] = useState(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const invia = async (conferma) => { const fd = new FormData(); fd.append('file', file); if (conferma) fd.append('conferma', '1'); return api.upload('/valore/prezzi/import', fd); };
  const fai = async (fn) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  return (
    <div className="lab-importa">
      <Card title="1 · Scarica il listino da completare">
        <p className="small">Un foglio Excel con tutti gli articoli che hanno giacenza nei tre magazzini: codice, descrizione, unità della giacenza, quantità e prezzo attuale. {totali.senza_prezzo > 0 ? <b>{totali.senza_prezzo} articoli sono senza prezzo.</b> : 'Tutti gli articoli con giacenza hanno un prezzo.'}</p>
        <p className="small muted">Compila le colonne Prezzo unitario, Verificato su documento e Documento. Il prezzo è per una unità della giacenza, IVA esclusa. Non toccare la colonna ID.</p>
        <a className="btn ghost" href={`${API_BASE}/valore/prezzi/listino.xlsx`}><Icon name="download" size={16} />Listino dei tre magazzini</a>
      </Card>
      <Card title="2 · Carica il listino compilato">
        {!sup ? <p className="small muted">I prezzi li registra il super amministratore.</p> : <>
          <input type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files[0] || null); setPre(null); setErr(null); }} />
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn ghost" disabled={busy || !file} onClick={() => fai(async () => setPre(await invia(false)))}>Anteprima</button>
            <button className="btn" disabled={busy || !pre || !pre.riepilogo.da_aggiornare} onClick={() => fai(async () => { const out = await invia(true); toast(`${out.riepilogo.da_aggiornare} prezzi aggiornati`); setPre(null); setFile(null); onDone(); })}>Registra i prezzi</button>
          </div>
          {err && <div className="alert err small" style={{ marginTop: 10 }}>{err.message}</div>}
          {pre && (
            <div className="lab-anteprima">
              <div><b>{pre.riepilogo.da_aggiornare}</b> prezzi da registrare: {pre.riepilogo.nuovi_prezzi} nuovi, {pre.riepilogo.prezzi_cambiati} cambiati. {pre.riepilogo.invariate} righe invariate, {pre.riepilogo.senza_prezzo} lasciate senza prezzo.</div>
              {pre.righe.length > 0 && <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto', marginTop: 8 }}><table className="t"><thead><tr><th>Articolo</th><th className="num">Da</th><th className="num">A</th><th>Verificato</th></tr></thead>
                <tbody>{pre.righe.map((x) => <tr key={x.article_id}><td className="small"><span className="st-codice">{x.codice}</span>{x.nome}</td><td className="num">{prezzo(x.da)}</td><td className="num strong">{prezzo(x.a)}</td><td className="small">{x.verificato ? x.documento : 'no'}</td></tr>)}</tbody></table></div>}
              {pre.scarti.length > 0 && <div className="lab-scarti"><div className="strong">{pre.scarti.length} righe scartate</div>{pre.scarti.map((s) => <div key={s.riga}>riga {s.riga}{s.codice ? ` · ${s.codice}` : ''}: {s.motivo}</div>)}</div>}
            </div>)}
        </>}
      </Card>
    </div>
  );
}

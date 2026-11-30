import React, { useMemo, useState } from 'react';
import { api, API_BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, Modal, Field, Icon, useToast, ErrorBox } from '../components/ui.jsx';
import { itDate, itDateTime } from '../format.js';

// v0.99.38 · Magazzino Laboratorio (CEO, 30/11/2026): reagenti e consumabili del laboratorio in due sezioni, Cold Room e Warm Room.
// Ha effetti sul bilancio: giacenza a movimenti datati e con il prezzo, situazione di partenza registrata una volta sola, importazioni
// sempre con anteprima prima della conferma. Schede: Cold Room, Warm Room, Movimenti, Importazione.
const eur = (v) => (v == null ? '–' : Number(v).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' }));
const num = (v) => Number(v || 0).toLocaleString('it-IT');
const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const TIPI = { INIZIALE: ['Situazione di partenza', 'teal'], CARICO: ['Carico', 'green'], SCARICO: ['Scarico', 'grey'], RETTIFICA: ['Rettifica', 'amber'] };

export default function MagazzinoLab() {
  const toast = useToast();
  const { data, error, reload } = useApi('/lab');
  const [scheda, setScheda] = useState('COLD');
  const [cerca, setCerca] = useState('');
  const [fornitore, setFornitore] = useState('');
  const [solo, setSolo] = useState('');
  const [mov, setMov] = useState(null);
  const [busy, setBusy] = useState(false);
  const movimenti = useApi(scheda === 'MOV' ? '/lab/movimenti' : null, [scheda, data]);
  const articoli = data?.articoli || [];
  const fornitori = useMemo(() => [...new Set(articoli.map((a) => a.supplier).filter(Boolean))].sort(), [articoli]);
  if (error) return <div className="page"><ErrorBox error={error} /></div>;
  if (!data) return <div className="page"><Loading /></div>;
  const T = data.totali;
  const t = cerca.trim().toLowerCase();
  const righe = articoli.filter((a) => a.lab_section === scheda && (!fornitore || a.supplier === fornitore) && (!t || `${a.supplier_code} ${a.name} ${a.supplier || ''} ${a.article_type || ''}`.toLowerCase().includes(t))
    && (!solo || (solo === 'giacenza' ? a.giacenza > 0 : solo === 'senza-prezzo' ? a.giacenza > 0 && a.unit_price == null : a.giacenza > 0 && a.unit_price != null && !a.price_verified)));
  const salvaMov = async () => {
    setBusy(true);
    try { await api.post('/lab/movimenti', { article_id: mov.a.id, kind: mov.kind, qty: Number(mov.qty), movement_date: mov.data, unit_price: mov.kind === 'CARICO' && mov.prezzo !== '' ? Number(String(mov.prezzo).replace(',', '.')) : null, lot: mov.lotto || null, expiry: mov.scadenza || null, note: mov.note || null }); toast('Movimento registrato'); setMov(null); reload(); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const Tessera = ({ k, titolo }) => (
    <div className={`lab-tessera ${k === 'totale' ? 'totale' : ''}`}>
      <div className="lbl">{titolo}</div>
      <div className="val">{eur(T[k].valore)}</div>
      <div className="foot">{num(T[k].confezioni)} confezioni · {num(T[k].con_giacenza)} articoli con giacenza su {num(T[k].articoli)}</div>
      {(T[k].senza_prezzo_con_giacenza > 0 || T[k].prezzo_non_verificato_con_giacenza > 0) && <div className="foot avviso">{T[k].senza_prezzo_con_giacenza > 0 && `${T[k].senza_prezzo_con_giacenza} con giacenza senza prezzo (non valorizzati)`}{T[k].senza_prezzo_con_giacenza > 0 && T[k].prezzo_non_verificato_con_giacenza > 0 && ' · '}{T[k].prezzo_non_verificato_con_giacenza > 0 && `${T[k].prezzo_non_verificato_con_giacenza} con prezzo non verificato`}</div>}
    </div>);
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Magazzino Laboratorio</h1><div className="sub">Reagenti, calibratori, controlli e consumabili del laboratorio, in Cold Room e Warm Room. Valori in euro, IVA esclusa.</div></div>
        <div className="row"><a className="btn ghost" href={`${API_BASE}/lab/prospetto.xlsx`}><Icon name="download" size={16} />Prospetto Excel</a></div>
      </div>
      <div className="lab-tessere">
        <Tessera k="COLD" titolo="Cold Room" /><Tessera k="WARM" titolo="Warm Room" /><Tessera k="totale" titolo="Totale magazzino" />
        <div className="lab-tessera"><div className="lbl">Situazione di partenza</div><div className="val">{data.data_iniziale ? eur(T.totale.valore_iniziale) : 'non registrata'}</div><div className="foot">{data.data_iniziale ? `al ${itDate(data.data_iniziale)} · ${num(T.totale.confezioni_iniziali)} confezioni` : 'si registra dalla scheda Importazione'}</div></div>
      </div>
      <div className="tabs" role="tablist">{[['COLD', `Cold Room (${T.COLD.articoli})`], ['WARM', `Warm Room (${T.WARM.articoli})`], ['MOV', 'Movimenti'], ['IMP', 'Importazione']].map(([k, l]) => <button key={k} role="tab" aria-selected={scheda === k} className={scheda === k ? 'on' : ''} onClick={() => setScheda(k)}>{l}</button>)}</div>

      {(scheda === 'COLD' || scheda === 'WARM') && (
        <Card flush title={data.sezioni[scheda]} actions={<div className="row" style={{ gap: 8 }}>
          <select value={solo} onChange={(e) => setSolo(e.target.value)} style={{ width: 210 }}><option value="">Tutti gli articoli</option><option value="giacenza">Solo con giacenza</option><option value="senza-prezzo">Con giacenza, senza prezzo</option><option value="non-verificato">Con giacenza, prezzo non verificato</option></select>
          <select value={fornitore} onChange={(e) => setFornitore(e.target.value)} style={{ width: 210 }}><option value="">Tutti i fornitori</option>{fornitori.map((f) => <option key={f}>{f}</option>)}</select>
          <input placeholder="Cerca codice o descrizione" value={cerca} onChange={(e) => setCerca(e.target.value)} style={{ width: 230 }} /></div>}>
          {!articoli.length ? <Empty>Nessun articolo: carica l'anagrafica dalla scheda Importazione</Empty> : !righe.length ? <Empty>Nessun articolo con questi filtri</Empty> : (
            <div className="table-wrap lab-scorri"><table className="t">
              <thead><tr><th>Articolo</th><th>Fornitore</th><th>Confezione</th><th className="num">Prezzo a conf.</th><th className="num">Giacenza</th><th className="num">Valore</th><th /></tr></thead>
              <tbody>{righe.map((a) => (
                <tr key={a.id}>
                  <td><div><span className="st-codice">{a.supplier_code}</span><span className="strong">{a.name}</span></div><div className="small muted">{[a.article_type, a.platform].filter(Boolean).join(' · ')}{a.prima_scadenza ? ` · prima scadenza ${itDate(a.prima_scadenza)}` : ''}</div></td>
                  <td className="small">{a.supplier || <span className="muted">–</span>}</td>
                  <td className="small">{a.pack_label}</td>
                  <td className="num">{a.unit_price == null ? <Badge tone="red">senza prezzo</Badge> : <>{eur(a.unit_price)}{!a.price_verified && <div className="small"><Badge tone="amber">non verificato</Badge></div>}</>}</td>
                  <td className="num strong">{num(a.giacenza)}</td>
                  <td className="num">{a.giacenza > 0 ? eur(a.valore) : <span className="muted">–</span>}</td>
                  <td className="actions"><button className="btn sm ghost" onClick={() => setMov({ a, kind: 'CARICO', qty: '', data: oggi(), prezzo: a.unit_price ?? '', lotto: '', scadenza: '', note: '' })}>Movimento</button></td>
                </tr>))}</tbody>
              <tfoot><tr><td className="strong" colSpan={4}>{righe.length} articoli in elenco</td><td className="num strong">{num(righe.reduce((s, a) => s + a.giacenza, 0))}</td><td className="num strong">{eur(righe.reduce((s, a) => s + (a.valore || 0), 0))}</td><td /></tr></tfoot>
            </table></div>
          )}
        </Card>
      )}

      {scheda === 'MOV' && (
        <Card flush title="Ultimi movimenti">
          {!movimenti.data ? <Loading /> : !movimenti.data.length ? <Empty>Nessun movimento registrato</Empty> : (
            <div className="table-wrap lab-scorri"><table className="t">
              <thead><tr><th>Data</th><th>Movimento</th><th>Articolo</th><th>Sezione</th><th className="num">Confezioni</th><th className="num">Prezzo a conf.</th><th className="num">Valore</th><th>Note</th><th>Registrato da</th></tr></thead>
              <tbody>{movimenti.data.map((m) => (
                <tr key={m.id}><td>{itDate(m.movement_date)}</td><td><Badge tone={TIPI[m.kind][1]}>{TIPI[m.kind][0]}</Badge></td><td><span className="st-codice">{m.supplier_code}</span>{m.name}</td><td className="small">{data.sezioni[m.lab_section]}</td>
                  <td className="num strong">{m.qty > 0 ? '+' : ''}{num(m.qty)}</td><td className="num">{eur(m.unit_price)}</td><td className="num">{m.unit_price == null ? '–' : eur(m.qty * m.unit_price)}</td>
                  <td className="small">{[m.lot && `lotto ${m.lot}`, m.expiry && `scad. ${itDate(m.expiry)}`, m.note].filter(Boolean).join(' · ')}</td><td className="small muted">{m.utente || '–'}<div>{itDateTime(m.created_at)}</div></td></tr>))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {scheda === 'IMP' && <Importazione data={data} onDone={reload} />}

      {mov && (
        <Modal title={`Movimento · ${mov.a.supplier_code} ${mov.a.name}`} onClose={() => setMov(null)} footer={<><button className="btn ghost" onClick={() => setMov(null)}>Annulla</button><button className="btn" disabled={busy || !Number(mov.qty) || !mov.data || (mov.kind === 'RETTIFICA' && !mov.note.trim())} onClick={salvaMov}>Registra</button></>}>
          <p className="small muted">In giacenza: {num(mov.a.giacenza)} confezioni ({data.sezioni[mov.a.lab_section]}). La giacenza non può scendere sotto zero.</p>
          <div className="form-grid">
            <Field label="Movimento"><select value={mov.kind} onChange={(e) => setMov({ ...mov, kind: e.target.value })}><option value="CARICO">Carico (arrivo di merce)</option><option value="SCARICO">Scarico (consumo, scaduto, reso)</option><option value="RETTIFICA">Rettifica di inventario</option></select></Field>
            <Field label={mov.kind === 'RETTIFICA' ? 'Confezioni (con il segno)' : 'Confezioni'} help={mov.kind === 'RETTIFICA' ? 'Positivo per aggiungere, negativo per togliere' : undefined}><input type="number" value={mov.qty} onChange={(e) => setMov({ ...mov, qty: e.target.value })} autoFocus /></Field>
            <Field label="Data del movimento"><input type="date" value={mov.data} onChange={(e) => setMov({ ...mov, data: e.target.value })} /></Field>
            {mov.kind === 'CARICO' && <Field label="Prezzo a confezione (IVA esclusa)" help="Vuoto = prezzo dell'articolo"><input value={mov.prezzo} onChange={(e) => setMov({ ...mov, prezzo: e.target.value })} /></Field>}
            {mov.kind === 'CARICO' && <Field label="Lotto"><input value={mov.lotto} onChange={(e) => setMov({ ...mov, lotto: e.target.value })} /></Field>}
            {mov.kind === 'CARICO' && <Field label="Scadenza"><input type="date" value={mov.scadenza} onChange={(e) => setMov({ ...mov, scadenza: e.target.value })} /></Field>}
            <Field label={mov.kind === 'RETTIFICA' ? 'Motivo (obbligatorio)' : 'Note'}><textarea rows={2} value={mov.note} onChange={(e) => setMov({ ...mov, note: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// Importazione: anagrafica dal file "Elenco reagenti" e situazione di partenza dal file delle giacenze. Sempre anteprima, poi conferma.
function Importazione({ data, onDone }) {
  const toast = useToast();
  const [ana, setAna] = useState(null); const [fileAna, setFileAna] = useState(null);
  const [gia, setGia] = useState(null); const [fileGia, setFileGia] = useState(null);
  const [dataIni, setDataIni] = useState('2026-11-30');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const invia = async (url, file, extra, conferma) => { const fd = new FormData(); fd.append('file', file); Object.entries(extra || {}).forEach(([k, v]) => fd.append(k, v)); if (conferma) fd.append('conferma', '1'); return api.upload(url, fd); };
  const fai = async (fn) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  const haIniziale = Boolean(data.data_iniziale);
  return (
    <div className="lab-importa">
      <ErrorBox error={err} />
      <Card title="1 · Anagrafica degli articoli">
        <p className="small muted" style={{ marginTop: 0 }}>Dal file "Elenco reagenti" (colonne Codice Prodotto, Descrizione Prodotto, Cold/Warm, prezzi). Crea gli articoli nuovi e aggiorna quelli esistenti per codice; non tocca le giacenze. Prezzo usato: quello verificato su documento; se manca, quello del file di origine, segnato "non verificato".</p>
        <div className="row"><label className="btn ghost"><Icon name="upload" size={16} />Scegli il file<input type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files[0]; if (f) { setFileAna(f); setAna(null); fai(async () => setAna(await invia('/lab/import/anagrafica', f))); } }} /></label>{fileAna && <span className="small muted">{fileAna.name}</span>}</div>
        {ana && <div className="lab-anteprima">
          <div><strong>{ana.dry ? 'Anteprima' : 'Importazione eseguita'}</strong> · foglio "{ana.foglio}"</div>
          <div>{num(ana.riepilogo.articoli)} articoli: {num(ana.riepilogo.cold)} Cold Room, {num(ana.riepilogo.warm)} Warm Room</div>
          <div>Prezzo verificato {num(ana.riepilogo.prezzo_verificato)} · non verificato {num(ana.riepilogo.prezzo_non_verificato)} · senza prezzo {num(ana.riepilogo.senza_prezzo)}</div>
          {!ana.dry && <div>Creati {num(ana.creati)}, aggiornati {num(ana.aggiornati)}</div>}
          {ana.scarti.length > 0 && <div className="lab-scarti"><strong>{ana.scarti.length} righe non importate:</strong>{ana.scarti.map((s) => <div key={s.riga}>riga {s.riga}{s.codice ? ` · ${s.codice}` : ''}: {s.motivo}</div>)}</div>}
          {ana.dry && <div className="row" style={{ marginTop: 10 }}><button className="btn" disabled={busy} onClick={() => fai(async () => { setAna(await invia('/lab/import/anagrafica', fileAna, null, true)); toast('Anagrafica importata'); onDone(); })}>Conferma e importa {num(ana.riepilogo.articoli)} articoli</button></div>}
        </div>}
      </Card>
      <Card title="2 · Situazione di partenza">
        <p className="small muted" style={{ marginTop: 0 }}>Dal file delle giacenze (colonne Codice Prodotto e Giacenze, più le scadenze se ci sono). Ogni quantità va sull'articolo con lo stesso codice, mai per posizione di riga. Si registra una volta sola per articolo, al prezzo dell'articolo in quel momento. Un file in cui le giacenze sono formule collegate a un altro file viene rifiutato.</p>
        {haIniziale && <div className="alert info"><div>Situazione di partenza già registrata al {itDate(data.data_iniziale)}: {num(data.totali.totale.confezioni_iniziali)} confezioni, {eur(data.totali.totale.valore_iniziale)}. Un nuovo file aggiunge solo gli articoli che non l'hanno ancora.</div></div>}
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <Field label="Data della situazione di partenza"><input type="date" value={dataIni} onChange={(e) => { setDataIni(e.target.value); setGia(null); }} style={{ width: 190 }} /></Field>
          <label className="btn ghost"><Icon name="upload" size={16} />Scegli il file<input type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files[0]; if (f) { setFileGia(f); setGia(null); fai(async () => setGia(await invia('/lab/import/giacenza-iniziale', f, { data: dataIni }))); } }} /></label>{fileGia && <span className="small muted">{fileGia.name}</span>}
        </div>
        {gia && <div className="lab-anteprima">
          <div><strong>{gia.dry ? 'Anteprima' : 'Situazione di partenza registrata'}</strong> · al {itDate(gia.riepilogo.data)}</div>
          {[['cold', 'Cold Room'], ['warm', 'Warm Room'], ['totale', 'Totale']].map(([k, l]) => <div key={k}>{l}: {num(gia.riepilogo[k].articoli)} articoli, {num(gia.riepilogo[k].confezioni)} confezioni, {eur(gia.riepilogo[k].valore)}{gia.riepilogo[k].senza_prezzo > 0 ? ` · ${gia.riepilogo[k].senza_prezzo} articoli senza prezzo (${num(gia.riepilogo[k].confezioni_senza_prezzo)} confezioni non valorizzate)` : ''}{gia.riepilogo[k].prezzo_non_verificato > 0 ? ` · ${gia.riepilogo[k].prezzo_non_verificato} con prezzo non verificato` : ''}</div>)}
          {gia.riepilogo.lotti_non_tornano > 0 && <div className="lab-avviso">{gia.riepilogo.lotti_non_tornano} articoli hanno scadenze la cui somma non coincide con la giacenza: vale la giacenza, le scadenze restano in nota.</div>}
          {(gia.avvisi || []).map((a, i) => <div key={i} className="lab-avviso">{a}</div>)}
          {gia.scarti.length > 0 && <div className="lab-scarti"><strong>{gia.scarti.length} righe da sistemare:</strong>{gia.scarti.map((s, i) => <div key={i}>riga {s.riga}{s.codice ? ` · ${s.codice}` : ''}{s.descrizione ? ` · ${s.descrizione}` : ''}: {s.motivo}</div>)}</div>}
          {gia.dry && <div className="row" style={{ marginTop: 10, gap: 8 }}>
            {gia.scarti.length === 0 ? <button className="btn" disabled={busy || !gia.riepilogo.totale.articoli} onClick={() => fai(async () => { setGia(await invia('/lab/import/giacenza-iniziale', fileGia, { data: dataIni }, true)); toast('Situazione di partenza registrata'); onDone(); })}>Conferma e registra {num(gia.riepilogo.totale.confezioni)} confezioni</button>
              : <><span className="small muted">La situazione di partenza si registra per intero: correggi il file e ricaricalo, oppure</span><button className="btn danger" disabled={busy || !gia.riepilogo.totale.articoli} onClick={() => fai(async () => { setGia(await invia('/lab/import/giacenza-iniziale', fileGia, { data: dataIni, forza_parziale: '1' }, true)); toast('Registrate le sole righe valide'); onDone(); })}>registra solo le {num(gia.riepilogo.totale.articoli)} righe valide</button></>}
          </div>}
        </div>}
      </Card>
    </div>
  );
}

// Business Hub v0.99.85 · Lead intorno a una sede: una categoria libera, un raggio, una sede di Toscana Diagnostica. Google risponde dal
// vivo con le attività ordinate per distanza (nome, indirizzo, telefono, sito, valutazione, collegamento alla mappa). I risultati si
// leggono e non si salvano: di ciò che si aggiunge ai lead resta l'identificativo del luogo e il profilo viene dal sito dell'azienda.
import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, BASE } from '../api.js';
import { useAuth, canEditKind } from '../auth.jsx';
import { useLinea } from '../components/Hubbar.jsx';
import { useApi, Loading, ErrorBox, Card, Badge, Empty, Field, useToast } from '../components/ui.jsx';
import { LINEE, num } from '../format.js';

const IDEE = {
  SRV: ['poliambulatorio', 'studio medico', 'casa di cura', 'RSA residenza anziani', 'centro medico specialistico', 'clinica veterinaria', 'farmacia con servizi'],
  PP: ['farmacia', 'parafarmacia', 'studio medico associato', 'poliambulatorio', 'centro fisioterapia', 'palestra', 'centro commerciale'],
  MDL: ['azienda metalmeccanica', 'impresa edile', 'logistica e trasporti', 'industria alimentare', 'hotel', 'grande distribuzione', 'officina meccanica'],
};
const RAGGI = [[1000, '1 km'], [3000, '3 km'], [5000, '5 km'], [10000, '10 km'], [20000, '20 km']];
const km = (m) => (m == null ? '–' : m < 1000 ? `${m} m` : `${num(Math.round(m / 100) / 10)} km`);

export default function LeadIntorno() {
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const linea = useLinea() || 'SRV';
  const sedi = useApi('/scouting/intorno/sedi');
  const [sp] = useSearchParams();
  // ?sede=<id>: arrivo da Retail › Lead intorno a me con la sede già scelta
  const [f, setF] = useState({ site_id: /^\d+$/.test(sp.get('sede') || '') ? sp.get('sede') : '', testo: '', raggio_m: 3000 });
  const [ris, setRis] = useState(null);
  const [scelti, setScelti] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const puo = canEditKind(user, linea);
  if (sedi.error) return <div className="page"><ErrorBox error={sedi.error} /></div>;
  if (!sedi.data) return <div className="page"><Loading /></div>;
  const cerca = async (testo = f.testo) => {
    if (!f.site_id || String(testo).trim().length < 3) return;
    setBusy(true); setErr(null); setRis(null); setScelti([]);
    try { setRis(await api.post('/scouting/google/intorno', { linea, testo: String(testo).trim(), site_id: Number(f.site_id), raggio_m: Number(f.raggio_m) })); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const aggiungi = async () => {
    const luoghi = ris.luoghi.filter((l) => scelti.includes(l.id) && l.sito).map((l) => ({ id: l.id, sito: l.sito }));
    if (!luoghi.length) return;
    setBusy(true);
    try { const r = await api.post('/scouting/google/aggiungi', { linea, luoghi }); toast(`${r.nuovi} aggiunti ai lead${r.gia ? `, ${r.gia} c'erano già` : ''}: il profilo si legge dal loro sito`); setRis({ ...ris, luoghi: ris.luoghi.map((l) => (scelti.includes(l.id) ? { ...l, gia: true } : l)) }); setScelti([]); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const selezionabili = (ris?.luoghi || []).filter((l) => l.sito && !l.gia && !l.account_id);
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Lead intorno a una sede · {LINEE[linea].label}</h1><div className="sub">Chi c'è vicino a una nostra sede, per categoria e per distanza. La ricerca è dal vivo su Google: l'elenco non si conserva, ciò che scegli entra nei lead.</div></div>
      </div>
      {!puo && <div className="alert warn small" style={{ marginBottom: 12 }}>Non gestisci la linea {LINEE[linea].label}: la ricerca è riservata a chi la gestisce.</div>}
      <Card className="mb">
        <div className="row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <Field label="Sede di partenza"><select style={{ minWidth: 260 }} value={f.site_id} onChange={(e) => setF({ ...f, site_id: e.target.value })}><option value="">Scegli una sede</option>{sedi.data.map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? ` · ${s.city}` : ''}</option>)}</select></Field>
          <Field label="Raggio"><select value={f.raggio_m} onChange={(e) => setF({ ...f, raggio_m: e.target.value })}>{RAGGI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Cosa cerchi" className="grow"><input style={{ minWidth: 280 }} value={f.testo} placeholder="Per esempio: studio medico, impresa edile, farmacia" onChange={(e) => setF({ ...f, testo: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && cerca()} /></Field>
          <button className="btn" disabled={busy || !puo || !f.site_id || f.testo.trim().length < 3} onClick={() => cerca()}>{busy ? 'Ricerca…' : 'Cerca'}</button>
        </div>
        <div className="sottoschede" style={{ marginBottom: 0 }}>{IDEE[linea].map((t) => <button type="button" key={t} disabled={busy || !puo || !f.site_id} onClick={() => { setF({ ...f, testo: t }); cerca(t); }}>{t}</button>)}</div>
        {!sedi.data.length && <div className="small muted" style={{ marginTop: 8 }}>Nessuna sede con le coordinate: completale in Amministrazione › Sedi.</div>}
      </Card>
      <ErrorBox error={err} />
      {ris && (
        <Card flush title={`${ris.luoghi.length} risultati entro ${km(ris.raggio_m)} da ${ris.centro.nome} · "${ris.query}"`}
          actions={<button className="btn sm" disabled={busy || !scelti.length} onClick={aggiungi}>Aggiungi ai lead ({scelti.length})</button>}>
          {!ris.luoghi.length ? <Empty>Nessuna attività di questo tipo entro il raggio: allarga il raggio o cambia la ricerca</Empty> : <div className="table-wrap"><table className="t">
            <thead><tr><th style={{ width: 34 }}><input type="checkbox" aria-label="Seleziona tutti" checked={selezionabili.length > 0 && scelti.length === selezionabili.length} onChange={(e) => setScelti(e.target.checked ? selezionabili.map((l) => l.id) : [])} /></th>
              <th>Attività</th><th className="num">Distanza</th><th>Valutazione</th><th>Contatti</th><th>Stato</th></tr></thead>
            <tbody>{ris.luoghi.map((l) => (
              <tr key={l.id}>
                <td>{l.sito && !l.gia && !l.account_id && <input type="checkbox" aria-label={`Seleziona ${l.nome}`} checked={scelti.includes(l.id)} onChange={(e) => setScelti(e.target.checked ? [...scelti, l.id] : scelti.filter((x) => x !== l.id))} />}</td>
                <td><div className="strong">{l.nome}</div><div className="small muted">{[l.tipo, l.indirizzo].filter(Boolean).join(' · ')}</div></td>
                <td className="num strong">{km(l.distanza_m)}</td>
                <td className="small">{l.rating != null ? <>{num(l.rating)} su 5<div className="muted">{num(l.recensioni || 0)} recensioni</div></> : <span className="muted">–</span>}</td>
                <td className="small">{l.telefono && <div>{l.telefono}</div>}{l.sito ? <div><a href={l.sito} target="_blank" rel="noreferrer">{String(l.sito).replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')}</a></div> : <div className="muted">senza sito</div>}{l.mappa && <div><a href={l.mappa} target="_blank" rel="noreferrer">Apri in Google Maps</a></div>}</td>
                <td className="small">{l.account_id ? <button className="btn sm ghost" onClick={() => nav(`${BASE}/account/${l.account_id}`)}>già account</button> : l.gia ? <Badge tone="green">nei lead</Badge> : l.sito ? <span className="muted">nuovo</span> : <Badge tone="grey">senza sito: aggiungilo a mano dai lead</Badge>}</td>
              </tr>))}</tbody>
          </table></div>}
          <div className="small muted" style={{ padding: '8px 12px' }}>Ordinati per distanza dalla sede. Google restituisce al massimo 60 attività per ricerca{ris.altre ? ': ce ne sono altre, restringi la categoria o il raggio' : ''}. Un'attività entra nei lead solo se ha un sito, perché il profilo (ragione sociale, partita IVA, recapiti, persone) si legge da lì.</div>
        </Card>
      )}
    </div>
  );
}

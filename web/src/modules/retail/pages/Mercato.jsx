// Retail v0.99.86 · Sviluppo › Mercato intorno alle sedi: per ogni sede del network l'ultima rilevazione del territorio (concorrenti,
// prescrittori, attrattori, contesto entro 1 km), il punteggio di attrattività con la sua formula e lo stato della rilevazione.
// Una rilevazione parziale lo dice: i numeri di una sede con categorie non lette non si confrontano con le altre.
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { api, base } from '../api.js';
import { useAuth, isAdmin } from '../auth.jsx';
import { useApi, Loading, ErrorBox, Card, Badge, Empty, Kpi, useToast } from '../components/ui.jsx';
import { itDate, num } from '../format.js';

export default function Mercato() {
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const q = useApi('/intorno/confronto');
  const cfg = useApi('/intorno/config');
  if (q.error) return <div className="page"><ErrorBox error={q.error} /></div>;
  if (!q.data) return <div className="page"><Loading /></div>;
  const sedi = q.data.sedi;
  const rilevate = sedi.filter((s) => s.rilevazione_id);
  const parziali = rilevate.filter((s) => s.stato === 'PARZIALE');
  const n = (s, c) => s.sintesi?.categorie?.[c]?.entro_1000 ?? null;
  const tot = (c) => rilevate.reduce((t, s) => t + (n(s, c) || 0), 0);
  const eseguiTutte = async () => {
    if (!window.confirm(`Rilevare adesso tutte le sedi? Sono circa ${sedi.length * 20} chiamate a Google, entro il tetto giornaliero: le sedi che non rientrano oggi si rilevano domani.`)) return;
    try { const r = await api.post('/intorno/job', {}); if (r.error || r.skipped) throw new Error(r.error || r.reason || 'Rilevazione non eseguita'); toast(`${(r.eseguite || []).length} sedi rilevate${r.fermata_dal_tetto ? `, poi fermata al tetto giornaliero: ne restano ${r.restanti}` : ''}${(r.errori || []).length ? ` · ${r.errori.length} con errori` : ''}`); q.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Mercato intorno alle sedi</h1><div className="sub">Che cosa c'è entro 1 km da ogni sede: chi ci fa concorrenza, chi prescrive, che cosa porta persone. Fonte: Google, rilevazione mensile.</div></div>
        <div className="row">{isAdmin(user) && <button className="btn" onClick={eseguiTutte}>Rileva tutte le sedi</button>}</div>
      </div>
      {parziali.length > 0 && <div className="alert warn" style={{ marginBottom: 14 }}>{parziali.length} sedi su {rilevate.length} hanno una rilevazione parziale: alcune categorie non sono state lette e il punteggio non è confrontabile. Con la versione 0.99.84 la lettura è corretta: rileva di nuovo le sedi.</div>}
      {cfg.data && !cfg.data.chiave_server && <div className="alert err" style={{ marginBottom: 14 }}>La chiave Google lato server non è impostata: la rilevazione non può partire (Amministrazione › Connettori › Google Places).</div>}
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi accent label="Sedi rilevate" value={`${rilevate.length} di ${sedi.length}`} foot={parziali.length ? `${parziali.length} parziali` : 'tutte complete'} />
        <Kpi label="Concorrenti entro 1 km" value={num(tot('CONCORRENTE'))} foot="laboratori, centri diagnostici, radiologie, poliambulatori" />
        <Kpi label="Prescrittori entro 1 km" value={num(tot('PRESCRITTORE'))} foot="medici e studi medici" />
        <Kpi label="Attrattori entro 1 km" value={num(tot('ATTRATTORE'))} foot="farmacie, RSA, case di cura, ospedali, ASL" />
      </div>
      <Card flush>
        {!sedi.length ? <Empty>Nessuna sede nel network</Empty> : <div className="table-wrap"><table className="t">
          <thead><tr><th>Sede</th><th className="num">Attrattività</th><th className="num">Concorrenti</th><th className="num">Prescrittori</th><th className="num">Attrattori</th><th className="num">Contesto</th><th>Novità</th><th>Rilevazione</th></tr></thead>
          <tbody>{sedi.map((s) => (
            <tr key={s.site_id} className="click" onClick={() => nav(s.rilevazione_id ? `${base}/intorno/${s.rilevazione_id}` : `${base}/b2c/sedi/${s.site_id}`)}>
              <td><div className="strong">{s.name}</div><div className="small muted">{s.city}{s.extraurbana ? ' · extraurbana, raggio 10 km' : ''}</div></td>
              <td className="num strong">{s.punteggio?.totale ?? '–'}</td>
              <td className="num">{n(s, 'CONCORRENTE') ?? '–'}</td><td className="num">{n(s, 'PRESCRITTORE') ?? '–'}</td><td className="num">{n(s, 'ATTRATTORE') ?? '–'}</td><td className="num">{n(s, 'CONTESTO') ?? '–'}</td>
              <td className="small">{s.confronto ? [s.confronto.nuovi?.length && `${s.confronto.nuovi.length} nuovi`, s.confronto.scomparsi?.length && `${s.confronto.scomparsi.length} scomparsi`].filter(Boolean).join(' · ') || <span className="muted">nessuna</span> : <span className="muted">–</span>}</td>
              <td className="small">{!s.ha_coordinate ? <Badge tone="red">senza coordinate</Badge> : !s.rilevazione_id ? <Badge tone="grey">mai rilevata</Badge> : <>{itDate(String(s.data).slice(0, 10))} {s.stato === 'PARZIALE' ? <Badge tone="amber">parziale</Badge> : <Badge tone="green">completa</Badge>}</>}</td>
            </tr>))}</tbody>
        </table></div>}
        {cfg.data?.formula && <div className="small muted" style={{ padding: '8px 12px' }}>{cfg.data.formula}. Un clic sulla sede apre il dettaglio della rilevazione con la mappa.</div>}
      </Card>
    </div>
  );
}

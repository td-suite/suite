// Business Hub v0.99.85 · Oggi: tutto ciò che chiede un'azione, in un posto solo. Prossime azioni scadute e dei prossimi tre giorni,
// offerte e proposte in attesa di risposta, trattative ferme, account senza owner o senza una prossima azione, conferme del CEO,
// allegati da verificare, criticità, contratti in scadenza, clienti in ritardo sul gestionale e clienti che lavorano senza account.
// Ogni riga apre la scheda dove l'azione si compie: qui non si registra nulla una seconda volta.
import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BASE } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useLinea } from '../components/Hubbar.jsx';
import { useApi, Loading, ErrorBox, Card, Badge, Empty, StatusBadge } from '../components/ui.jsx';
import { LINEE, FASI, GRAVITA, itDate, eurK } from '../format.js';

const Riga = ({ chi, cosa, quando, tono, linea, tutte, onClick }) => (
  <div className="todo" onClick={onClick}>
    <div style={{ minWidth: 0 }}><div className="chi">{chi}{tutte && linea && <> <Badge tone={LINEE[linea].tone}>{LINEE[linea].short}</Badge></>}</div>{cosa && <div className="cosa clamp2">{cosa}</div>}</div>
    {quando && <div className={`quando ${tono || ''}`}>{quando}</div>}
  </div>
);

export default function Oggi() {
  const nav = useNavigate();
  const { user } = useAuth();
  const linea = useLinea();
  const [sp, setSp] = useSearchParams();
  const mie = sp.get('mie') === '1';
  const q = useApi(`/hub/oggi?${linea ? `linea=${linea}&` : ''}${mie ? 'mie=1' : ''}`, [linea, mie]);
  const d = q.data;
  if (q.error) return <div className="page"><ErrorBox error={q.error} /></div>;
  if (!d) return <div className="page"><Loading /></div>;
  const tutte = !linea;
  const apri = (id, scheda) => nav(`${BASE}/account/${id}${scheda ? `?scheda=${scheda}` : ''}`);
  const qLinea = `linea=${linea || 'ALL'}`;
  const setMie = (v) => { const n = new URLSearchParams(sp); if (v) n.set('mie', '1'); else n.delete('mie'); setSp(n); };
  const c = d.conta;
  const niente = !c.azioni_scadute && !c.azioni_oggi && !d.azioni.length && !c.offerte && !c.email && !c.da_confermare && !c.da_verificare && !c.stalli && !c.contratti && !c.in_ritardo;
  const Conta = ({ n, label, rosso, onClick }) => <div className={`conta ${rosso && n ? 'rosso' : ''}`} onClick={onClick}><b>{n}</b><span>{label}</span></div>;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Oggi{linea ? ` · ${LINEE[linea].label}` : ''}</h1><div className="sub">Buongiorno, {user.first_name || user.full_name}. Quello che aspetta un'azione, dal più urgente. Ogni riga apre la scheda dove si agisce.</div></div>
        <div className="row"><div className="lineasel"><button type="button" className={!mie ? 'on' : ''} onClick={() => setMie(false)}>Tutti gli account</button><button type="button" className={mie ? 'on' : ''} onClick={() => setMie(true)}>Solo i miei</button></div></div>
      </div>

      <div className="conta-row">
        <Conta n={c.azioni_scadute} rosso label="azioni scadute" onClick={() => document.getElementById('oggi-azioni')?.scrollIntoView({ behavior: 'smooth' })} />
        <Conta n={c.offerte} label="offerte in attesa da più di 7 giorni" onClick={() => nav(`${BASE}/pipeline?linea=${linea || 'SRV'}`)} />
        <Conta n={c.email} label="email da assegnare" onClick={() => nav(`${BASE}?${qLinea}&scheda=posta`)} />
        <Conta n={c.stalli} rosso label={`trattative ferme da più di ${d.soglia_stallo} giorni`} onClick={() => nav(`${BASE}/account?${qLinea}&stallo=1`)} />
        <Conta n={c.contratti} label="contratti in scadenza entro 60 giorni" onClick={() => nav(`${BASE}/contratti?${qLinea}`)} />
        <Conta n={c.in_ritardo} rosso label="clienti in ritardo sul gestionale" onClick={() => nav(`${BASE}/account?${qLinea}&vista=attivi&ritardo=1`)} />
      </div>

      {niente && <Card><Empty>Niente in sospeso{mie ? ' sui tuoi account' : ''}. Le prossime azioni si fissano dalla scheda dell'account.</Empty></Card>}

      <div className="oggi-grid">
        <div>
          <div id="oggi-azioni" />
          <Card title={`Prossime azioni (${d.azioni.length})`} flush className="mb">
            {d.azioni.length ? d.azioni.map((a) => <Riga key={a.id} tutte={tutte} linea={a.linea} chi={a.org_name} cosa={`${a.prossima_azione || 'Azione senza descrizione'}${a.owner_name ? ` · ${a.owner_name}` : ''}`}
              quando={a.scaduta ? `scaduta il ${itDate(a.data_prossima_azione)}` : a.oggi ? 'oggi' : itDate(a.data_prossima_azione)} tono={a.scaduta ? 'red strong' : a.oggi ? 'strong' : 'muted'} onClick={() => apri(a.id)} />)
              : <Empty>Nessuna azione scaduta o in scadenza nei prossimi tre giorni</Empty>}
          </Card>
          {d.offerte.length > 0 && <Card title={`Offerte in attesa di risposta (${d.offerte.length})`} flush className="mb">
            {d.offerte.map((a) => <Riga key={a.id} tutte={tutte} linea={a.linea} chi={a.org_name} cosa={`${FASI[a.fase_corrente].label}${a.fatturato_fy_atteso ? ` · ${eurK(a.fatturato_fy_atteso)} attesi` : ''}${a.owner_name ? ` · ${a.owner_name}` : ''}`}
              quando={a.giorni != null ? `da ${a.giorni} giorni` : 'data non indicata'} tono={a.giorni > 21 ? 'red strong' : 'muted'} onClick={() => apri(a.id, 'trattativa')} />)}
          </Card>}
          {d.da_confermare.length > 0 && <Card title={`Clienti da confermare attivi (${d.da_confermare.length})`} flush className="mb">
            {d.da_confermare.map((x) => <Riga key={x.id} tutte={tutte} linea={x.linea} chi={x.org_name} cosa={x.oggetto} quando="conferma del CEO" tono="muted" onClick={() => apri(x.id)} />)}
          </Card>}
          {d.da_verificare.length > 0 && <Card title={`Allegati dei clienti da verificare (${d.da_verificare.length})`} flush className="mb">
            {d.da_verificare.map((x) => <Riga key={x.id} tutte={tutte} linea={x.linea} chi={x.org_name} cosa="Documenti ricevuti dal modulo online" quando={`${x.n} da verificare`} tono="muted" onClick={() => apri(x.id, 'trattativa')} />)}
          </Card>}
          {d.proposte.length > 0 && <Card title={`Contratti in preparazione o inviati (${d.proposte.length})`} flush className="mb">
            {d.proposte.map((x) => <Riga key={x.id} tutte={tutte} linea={x.kind} chi={x.org_name} cosa={<><StatusBadge status={x.status} /> {x.protocol || 'senza protocollo'}</>} quando={`fermo da ${x.giorni} giorni`} tono={x.giorni > 14 ? 'red' : 'muted'}
              onClick={() => (x.account_id ? nav(`${BASE}/account/${x.account_id}?scheda=trattativa&contratto=${x.id}`) : nav(`${BASE}/contratti/${x.id}`))} />)}
          </Card>}
        </div>
        <div>
          {d.stalli.length > 0 && <Card title={`Trattative ferme (${c.stalli})`} flush className="mb">
            {d.stalli.slice(0, 12).map((a) => <Riga key={a.id} tutte={tutte} linea={a.linea} chi={a.org_name} cosa={`${a.fase_label}${a.owner_name ? ` · ${a.owner_name}` : ' · senza owner'}`} quando={`${a.giorni_da_avanzamento} giorni`} tono="red" onClick={() => apri(a.id)} />)}
          </Card>}
          {(c.senza_owner > 0 || c.senza_azione > 0) && <Card title="Account da mettere in ordine" flush className="mb">
            {c.senza_owner > 0 && <Riga chi={`${c.senza_owner} in trattativa senza owner`} cosa="Nessuno riceve le notifiche di questi account" quando="assegna" tono="muted" onClick={() => nav(`${BASE}/account?${qLinea}&vista=trattativa&owner=nessuno`)} />}
            {c.senza_azione > 0 && <Riga chi={`${c.senza_azione} in trattativa senza una prossima azione`} cosa="Una trattativa senza prossimo passo si ferma" quando="fissa" tono="muted" onClick={() => nav(`${BASE}/account?${qLinea}&vista=trattativa&azione=senza`)} />}
          </Card>}
          {d.criticita.length > 0 && <Card title={`Criticità aperte (${d.criticita.length})`} flush className="mb">
            {d.criticita.slice(0, 10).map((k) => <Riga key={k.id} tutte={tutte} linea={k.linea} chi={k.org_name} cosa={k.titolo} quando={GRAVITA[k.gravita]?.label} tono={['CRITICA', 'ALTA'].includes(k.gravita) ? 'red strong' : 'muted'} onClick={() => apri(k.account_id, 'servizio')} />)}
          </Card>}
          {d.contratti.length > 0 && <Card title={`Contratti in scadenza (${d.contratti.length})`} flush className="mb">
            {d.contratti.map((x) => <Riga key={x.id} tutte={tutte} linea={x.kind} chi={x.org_name} cosa={`${x.protocol || ''} · scade il ${itDate(x.end_date)}`} quando={x.giorni < 0 ? `scaduto da ${-x.giorni} giorni` : `tra ${x.giorni} giorni`} tono={x.giorni < 15 ? 'red strong' : 'muted'}
              onClick={() => (x.account_id ? nav(`${BASE}/account/${x.account_id}?scheda=trattativa&contratto=${x.id}`) : nav(`${BASE}/contratti/${x.id}`))} />)}
          </Card>}
          {linea !== 'PP' && (d.gestionale.in_ritardo.length > 0 || d.gestionale.senza_account > 0 || d.gestionale.nota) && <Card title="Dal gestionale di laboratorio" flush className="mb">
            {d.gestionale.in_ritardo.slice(0, 8).map((x) => <Riga key={x.id} tutte={tutte} linea={x.linea} chi={x.org_name} cosa={`Maturato ${eurK(x.maturato)} contro ${eurK(x.pro_quota)} attesi a oggi`} quando={x.scostamento_pct != null ? `${Math.round(x.scostamento_pct)}%` : ''} tono={x.semaforo === 'ROSSO' ? 'red strong' : 'muted'} onClick={() => apri(x.id, 'gestionale')} />)}
            {d.gestionale.senza_account > 0 && <Riga chi={`${d.gestionale.senza_account} clienti del gestionale da attivare`} cosa="Lavorano nel gestionale e non sono ancora clienti attivi nel Business Hub" quando="apri" tono="muted" onClick={() => nav(`${BASE}/account?${qLinea}&vista=gestionale`)} />}
            {d.gestionale.nota && !d.gestionale.in_ritardo.length && <div className="small muted" style={{ padding: '10px 14px' }}>{d.gestionale.nota}</div>}
          </Card>}
          {d.pp && (d.pp.da_completare.length > 0 || d.pp.da_avviare.length > 0) && <Card title="Aperture da completare" flush className="mb">
            {d.pp.da_avviare.map((p) => <Riga key={`a${p.id}`} chi={p.nome} cosa="Autorizzazione rilasciata: il punto si può avviare" quando="avvia" tono="strong" onClick={() => apri(p.id, 'trattativa')} />)}
            {d.pp.da_completare.map((p) => <Riga key={`c${p.id}`} chi={p.nome} cosa={`Avvio con passi da completare${p.falliti ? ` · ${p.falliti} non riusciti` : ''}`} quando="completa" tono={p.falliti ? 'red' : 'muted'} onClick={() => apri(p.id, 'trattativa')} />)}
          </Card>}
          {d.richiamo && (d.richiamo.oggi || []).length > 0 && <Card title={`Prospect da richiamare oggi (${d.richiamo.oggi.length})`} flush>
            {d.richiamo.oggi.slice(0, 8).map((x) => <Riga key={x.id} chi={x.org_name} cosa={x.contatto || x.email || ''} quando={x.ultimo_richiamo_at ? `ultimo ${itDate(x.ultimo_richiamo_at)}` : 'mai richiamato'} tono="muted" onClick={() => apri(x.id)} />)}
          </Card>}
        </div>
      </div>
    </div>
  );
}

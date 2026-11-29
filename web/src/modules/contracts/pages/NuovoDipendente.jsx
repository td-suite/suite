// Nuovo dipendente per il profilo ANAG (v0.99.23): solo anagrafica, sede, categoria e ruolo. Il contratto di lavoro, con retribuzione
// e condizioni, lo registra chi ha il profilo Risorse umane o Amministratore: da qui non si vede e non si inserisce.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, BASE } from '../api.js';
import { useApi, Card, Field, ErrorBox } from '../components/ui.jsx';
import { PersonForm } from '../components/forms.jsx';

export default function NuovoDipendente() {
  const nav = useNavigate();
  const roles = useApi('/job-roles');
  const [p, setP] = useState({ kind: 'DIPENDENTE', last_name: '', first_name: '' });
  const [ruolo, setRuolo] = useState(''); const [ingresso, setIngresso] = useState('');
  const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const pronto = p.last_name?.trim() && p.first_name?.trim() && p.site_id;
  const salva = async () => {
    setBusy(true); setErr(null);
    try {
      const person = Object.fromEntries(Object.entries({ ...p, kind: 'DIPENDENTE', status: 'ATTIVO', hired_at: ingresso || null }).map(([k, v]) => [k, v === '' ? null : v]));
      const r = await api.post('/resources', { person });
      if (ruolo) await api.put(`/resources/${r.id}`, { job_title: ruolo });
      nav(`${BASE}/risorse/${r.id}`);
    } catch (e) { setErr(e); }
    setBusy(false);
  };
  return (
    <div className="page">
      <div className="page-head"><div><h1>Nuovo dipendente</h1><div className="sub">Anagrafica, sede, categoria e ruolo. Il contratto di lavoro e la retribuzione li inserisce chi gestisce le Risorse umane.</div></div></div>
      <ErrorBox error={err} />
      <Card title="Anagrafica"><PersonForm value={p} onChange={setP} kind="DIPENDENTE" ristretto /></Card>
      <Card title="Ruolo">
        <div className="form-grid">
          <Field label="Ruolo" help="Dal catalogo Ruoli di Amministrazione"><select value={ruolo} onChange={(e) => setRuolo(e.target.value)}><option value="">–</option>{(roles.data || []).map((x) => <option key={x.id || x.name} value={x.name}>{x.name}</option>)}</select></Field>
          <Field label="Data di ingresso"><input type="date" value={ingresso} onChange={(e) => setIngresso(e.target.value)} /></Field>
        </div>
      </Card>
      <div className="row" style={{ marginTop: 12, gap: 8 }}><button className="btn" disabled={busy || !pronto} title={pronto ? undefined : 'Servono cognome, nome e sede'} onClick={salva}>{busy ? 'Salvataggio…' : 'Inserisci il dipendente'}</button><button className="btn ghost" onClick={() => nav(-1)}>Annulla</button></div>
    </div>
  );
}

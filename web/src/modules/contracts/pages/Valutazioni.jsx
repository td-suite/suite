// Candidature da valutare (v0.99.19): la pagina del responsabile di funzione. Vede le sole candidature delle proprie funzioni, apre il
// CV, scrive la propria valutazione (esito, voto, note) e la completa: a quel punto vengono avvisati CEO e HR Manager. Il giudizio dei
// colleghi compare solo dopo aver dato il proprio.
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, API_BASE } from '../api.js';
import { useApi, Card, Field, ErrorBox, Loading, Empty, Badge, useToast } from '../components/ui.jsx';
import { itDate } from '../format.js';

const TONO = { COLLOQUIO: 'green', IN_EVIDENZA: 'blue', NON_IN_LINEA: 'red' };
const stelle = (n) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');

export default function Valutazioni() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const [tutte, setTutte] = useState(false);
  const list = useApi(`/scouting/valutazioni${tutte ? '?tutte=1' : ''}`);
  const sel = Number(sp.get('cv')) || null;
  const apri = (id) => setSp(id ? { cv: String(id) } : {}, { replace: true });
  const d = list.data;
  const righe = d?.candidature || [];
  const cur = sel && righe.find((c) => c.id === sel);
  const daFare = righe.filter((c) => !c.mia?.completata_il).length;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Candidature da valutare</h1>
          <div className="sub">{d?.funzioni?.length ? <>Le candidature delle tue funzioni: {d.funzioni.map((f) => f.name).join(' · ')}. Apri il CV, dai l'esito e completa: la Direzione e le Risorse Umane vengono avvisate.</> : 'Le candidature che ti vengono affidate come responsabile di funzione.'}</div></div>
        {d?.valutatore && <label className="row tight small" style={{ gap: 6 }}><input type="checkbox" checked={tutte} onChange={(e) => setTutte(e.target.checked)} />Mostra anche le candidature chiuse</label>}
      </div>
      <ErrorBox error={list.error} />
      {!d ? (list.error ? null : <Loading />) : !d.valutatore ? <Card><Empty>Non sei responsabile di alcuna funzione: non ci sono candidature da valutare.</Empty></Card> : (
        <div className="grid g3" style={{ gridTemplateColumns: cur ? 'minmax(0,1.2fr) minmax(0,1fr)' : '1fr', alignItems: 'start' }}>
          <Card flush title={daFare ? `${daFare} da valutare` : 'Nessuna candidatura in attesa'}>
            {!righe.length ? <Empty>Nessuna candidatura per le tue funzioni</Empty> : (
              <div className="table-wrap"><table className="t">
                <thead><tr><th>Candidato</th><th>Ruolo</th><th>Funzione</th><th>Ricevuto</th><th>La tua valutazione</th></tr></thead>
                <tbody>{righe.map((c) => (
                  <tr key={c.id} className="click" onClick={() => apri(c.id === sel ? null : c.id)} style={c.id === sel ? { background: 'var(--teal-050)' } : undefined}>
                    <td><div className="strong">{c.last_name || '–'} {c.first_name || ''}</div><div className="small muted">{c.email}{c.phone ? ` · ${c.phone}` : ''}</div></td>
                    <td>{c.role_target || <span className="muted">–</span>}</td>
                    <td className="small">{c.funzione_name}</td>
                    <td>{itDate(c.received_at)}</td>
                    <td>{c.mia?.completata_il ? <Badge tone={TONO[c.mia.esito]}>{d.esiti[c.mia.esito]}</Badge> : c.mia ? <Badge tone="mauve">Bozza</Badge> : <Badge tone="amber">Da valutare</Badge>}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </Card>
          {cur && <Scheda key={cur.id} c={cur} esiti={d.esiti} onClose={() => apri(null)} onSaved={(r) => { toast(r.notificata ? 'Valutazione completata: Direzione e Risorse Umane avvisate' : r.completata ? 'Valutazione aggiornata' : 'Bozza salvata'); list.reload(); window.dispatchEvent(new Event('suite:badges')); }} />}
        </div>
      )}
    </div>
  );
}

function Scheda({ c, esiti, onClose, onSaved }) {
  const [v, setV] = useState({ esito: c.mia?.esito || '', rating: c.mia?.rating || '', note: c.mia?.note || '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV({ esito: c.mia?.esito || '', rating: c.mia?.rating || '', note: c.mia?.note || '' }), [c.id, c.mia?.completata_il]);   // eslint-disable-line react-hooks/exhaustive-deps
  const fatta = Boolean(c.mia?.completata_il);
  const salva = async (completa) => {
    setBusy(true); setErr(null);
    try { onSaved(await api.put(`/scouting/valutazioni/${c.id}`, { esito: v.esito || null, rating: v.rating ? Number(v.rating) : null, note: v.note || null, completa })); } catch (e) { setErr(e); }
    setBusy(false);
  };
  return (
    <Card title={`${c.last_name || ''} ${c.first_name || ''}`.trim() || c.filename} actions={<button className="iconbtn" aria-label="Chiudi" onClick={onClose}>✕</button>}>
      <div className="row" style={{ marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
        {c.filename && <a className="btn sm" href={`${API_BASE}/scouting/valutazioni/${c.id}/cv?inline=1`} target="_blank" rel="noreferrer">Apri il CV</a>}
        <Badge tone="grey">{c.funzione_name}</Badge>
        {c.area_name && <span className="small muted">Area proposta: {c.area_name}</span>}
      </div>
      <div className="small" style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 12px', marginBottom: 10 }}>
        <span className="muted">Ruolo</span><span>{c.role_target || '–'}</span>
        <span className="muted">Contatti</span><span>{[c.email, c.phone].filter(Boolean).join(' · ') || '–'}</span>
        <span className="muted">Ricevuto</span><span>{itDate(c.received_at)}{c.source ? ` · ${c.source}` : ''}</span>
      </div>
      {c.summary && <div className="small" style={{ whiteSpace: 'pre-wrap', background: 'var(--grey-050, #f6f7f8)', padding: 10, borderRadius: 8, marginBottom: 12 }}><div className="strong" style={{ marginBottom: 4 }}>Sintesi del profilo</div>{c.summary}</div>}
      <ErrorBox error={err} />
      <div className="strong" style={{ marginBottom: 6 }}>La tua valutazione{fatta ? ` · completata il ${itDate(String(c.mia.completata_il).slice(0, 10))}` : ''}</div>
      <div className="form-grid">
        <Field label="Esito"><select value={v.esito} onChange={(e) => setV({ ...v, esito: e.target.value })}><option value="">Scegli…</option>{Object.entries(esiti).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Voto (1-5)"><select value={v.rating} onChange={(e) => setV({ ...v, rating: e.target.value })}><option value="">–</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></Field>
      </div>
      <Field label="Note" help="Punti di forza, dubbi, per quale posizione lo vedi"><textarea value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} style={{ minHeight: 110 }} /></Field>
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        {fatta ? <button className="btn" disabled={busy || !v.esito} onClick={() => salva(false)}>Aggiorna la valutazione</button>
          : <><button className="btn" disabled={busy || !v.esito} title={v.esito ? undefined : 'Scegli prima l\'esito'} onClick={() => salva(true)}>Completa la valutazione</button><button className="btn ghost" disabled={busy} onClick={() => salva(false)}>Salva bozza</button></>}
      </div>
      {!fatta && <p className="small muted" style={{ marginTop: 8 }}>Al completamento vengono avvisate la Direzione e le Risorse Umane. Le valutazioni dei colleghi compaiono dopo la tua.</p>}
      {c.colleghi && (
        <div style={{ marginTop: 14 }}>
          <div className="strong" style={{ marginBottom: 6 }}>Valutazioni dei colleghi</div>
          {!c.colleghi.length ? <div className="small muted">Nessun'altra valutazione completata</div> : c.colleghi.map((k, i) => (
            <div key={i} className="small" style={{ padding: '6px 0', borderTop: '1px solid var(--line, #e6e8eb)' }}><b>{k.nome}</b> · <Badge tone={TONO[k.esito]}>{esiti[k.esito]}</Badge> {stelle(k.rating)}{k.note ? <div style={{ whiteSpace: 'pre-wrap', marginTop: 2 }}>{k.note}</div> : null}</div>))}
        </div>
      )}
    </Card>
  );
}

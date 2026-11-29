import React, { useMemo, useState, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth, seesCosts, canWrite, soloLp, anagrafica } from '../auth.jsx';
import { PROFESSIONI, ALTRO, professione } from '../professioni.js';
import { useApi, Card, Loading, ErrorBox, Empty, Field, KindBadge, StatusBadge, Badge, Modal, useToast } from '../components/ui.jsx';
import { qs, api, BASE, API_BASE } from '../api.js';
import { eur, itDate, CONTRACT, LEVEL_LABEL, SEX, PERSON_KIND } from '../format.js';

export default function Resources({ kind }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [f, setF] = useState({ q: '', area_id: sp.get('area_id') || '', site_id: sp.get('site_id') || '', status: 'ATTIVO', sex: '', profession: '', specialty: '' });
  const sedi = useApi('/work-sites');
  const prof = professione(f.profession);
  const [sort, setSort] = useState({ key: 'last_name', dir: 1 });
  const areas = useApi('/areas');
  const list = useApi(`/resources${qs({ ...f, kind })}`, [kind]);
  // profilo ANAG: i costi si vedono solo nell'elenco dei liberi professionisti (dei dipendenti il server non li manda)
  const costs = seesCosts(user) && !(anagrafica(user) && kind !== 'LP');
  const rows = useMemo(() => {
    const r = [...(list.data || [])];
    const k = sort.key;
    r.sort((a, b) => { const x = a[k] ?? ''; const y = b[k] ?? ''; return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir; });
    return r;
  }, [list.data, sort]);
  const th = (key, label, cls = '') => <th className={`sortable ${cls}`} onClick={() => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }))}>{label}{sort.key === key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>;
  // v0.99.25: RAL, compensi e costo annuo nascosti finché non si chiede di vederli (chi passa dietro lo schermo non li legge)
  const [mostra, setMostra] = useState(false); const MASCHERA = '∗∗∗∗∗∗'; const soldi = (v) => (mostra ? eur(v) : MASCHERA);
  const title = kind === 'DIPENDENTE' ? 'Elenco dipendenti' : kind === 'LP' ? 'Elenco liberi professionisti' : kind === 'TIROCINANTE' ? 'Elenco tirocinanti' : 'Elenco delle risorse';
  const totCost = rows.reduce((a, x) => a + Number(x.cost_annual || 0), 0);
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{title}</h1><div className="sub">{rows.length} persone dell'anagrafica unica{costs ? ` · costo annuo stimato ${soldi(totCost)}` : ''}. Clicca una riga per aprire la scheda{anagrafica(user) && kind !== 'LP' ? '' : ' e il dossier HR'}.</div></div>
        <div className="row">
          {costs && <button type="button" className="btn ghost" aria-pressed={mostra} onClick={() => setMostra(!mostra)}>{mostra ? 'Nascondi RAL e costo' : 'Visualizza RAL e costo'}</button>}
          {costs && kind !== 'TIROCINANTE' && <a className="btn ghost" href={`${API_BASE}/stats/costs.xlsx${kind ? `?kind=${kind}` : ''}`} title={kind === 'LP' ? 'Solo liberi professionisti, con tutti i compensi (fissi, orari, a prestazione, variabili)' : kind === 'DIPENDENTE' ? 'Solo dipendenti' : 'Tutto l\'organico'}>Esporta Excel</a>}
          {canWrite(user) && kind === 'DIPENDENTE' && <>
            <a className="btn ghost" data-testid="cedolini-xlsx" href={`${API_BASE}/stats/cedolini.xlsx`} title="Simulazione dei cedolini del mese in corso: per ogni dipendente netto in busta da pagare e F24 (contributi, IRPEF, addizionali). Stima per la cassa, non sostituisce il consulente del lavoro.">Cedolini del mese · XLSX</a>
            <a className="btn ghost" data-testid="cedolini-pdf" href={`${API_BASE}/stats/cedolini.pdf`} title="La stessa simulazione in PDF">Cedolini del mese · PDF</a>
          </>}
          {canWrite(user) && !soloLp(user) && !anagrafica(user) && kind && kind !== 'TIROCINANTE' && <BulkImport kind={kind} onDone={() => list.reload()} />}
          {canWrite(user) && !(anagrafica(user) && kind === 'TIROCINANTE') && <Link className="btn" to={anagrafica(user) ? (kind === 'LP' ? `${BASE}/lp/nuovo` : `${BASE}/dipendenti/nuovo`) : kind === 'TIROCINANTE' ? `${BASE}/tirocinanti/nuovo` : `${BASE}/risorse/nuova${kind ? `?kind=${kind}` : ''}`}>{kind === 'TIROCINANTE' ? '+ Nuovo tirocinante' : kind === 'LP' ? '+ Nuovo professionista' : anagrafica(user) ? '+ Nuovo dipendente' : '+ Nuova risorsa'}</Link>}
        </div>
      </div>
      <div className="filters">
        <Field label="Cerca"><input placeholder="Cognome, nome, CF, mansione…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></Field>
        <Field label="Area"><select value={f.area_id} onChange={(e) => setF({ ...f, area_id: e.target.value })}><option value="">Tutte</option>{(areas.data || []).map((a) => <option key={a.id} value={a.id}>{'\u00a0\u00a0'.repeat(a.level - 1)}{a.name}</option>)}</select></Field>
        <Field label="Stato"><select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="ATTIVO">Attivi</option><option value="CESSATO">Cessati</option><option value="CANDIDATO">Candidati</option><option value="CANDIDATO,ATTIVO,CESSATO">Tutti</option></select></Field>
        <Field label="Sede"><select value={f.site_id} onChange={(e) => setF({ ...f, site_id: e.target.value })} title="Sede di appartenenza, altre sedi in cui opera o sede di lavoro del contratto"><option value="">Tutte</option>{(sedi.data || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Sesso"><select value={f.sex} onChange={(e) => setF({ ...f, sex: e.target.value })}><option value="">Tutti</option><option value="F">Donne</option><option value="M">Uomini</option></select></Field>
        {kind === 'LP' && <Field label="Professione"><select value={f.profession} onChange={(e) => setF({ ...f, profession: e.target.value, specialty: '' })}><option value="">Tutte</option>{[...new Set(PROFESSIONI.map((x) => x.gruppo))].map((g) => <optgroup key={g} label={g}>{PROFESSIONI.filter((x) => x.gruppo === g).map((x) => <option key={x.professione} value={x.professione}>{x.professione}</option>)}</optgroup>)}<option value={ALTRO}>Altro</option></select></Field>}
        {kind === 'LP' && prof && prof.specialita.length > 0 && <Field label="Specializzazione"><select value={f.specialty} onChange={(e) => setF({ ...f, specialty: e.target.value })}><option value="">Tutte</option>{[...new Set(prof.specialita.map((x) => `${x.area} · ${x.classe}`))].map((c) => <optgroup key={c} label={c}>{prof.specialita.filter((x) => `${x.area} · ${x.classe}` === c).map((x) => <option key={x.nome} value={x.nome}>{x.nome}</option>)}</optgroup>)}</select></Field>}
      </div>
      <ErrorBox error={list.error} />
      <Card flush>
        {list.loading && !list.data ? <Loading /> : !rows.length ? <Empty>Nessuna risorsa trovata</Empty> : (
          <div className="table-wrap"><table className={`t elenco-risorse ${costs ? 'con-costi' : ''}`}>
            <thead><tr>{th('last_name', 'Risorsa')}<th>Tipo</th>{th('area_name', 'Area')}<th>Ruolo</th>{th('site_name', 'Sede')}{th('manager_name', 'Riporta a')}{th('hired_at', 'Ingresso')}{costs && (kind === 'LP' ? <th>Compensi</th> : th('ral_current', 'RAL', 'num'))}{costs && th('cost_annual', 'Costo annuo', 'num')}<th className="num">Doc</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="click" onClick={() => nav(`${BASE}/risorse/${r.id}`)}>
                <td><div className="strong">{r.last_name} {r.first_name}</div><div className="small muted">{r.tax_code || ''}{r.sex ? ` · ${SEX[r.sex]}` : ''}</div></td>
                <td><KindBadge kind={r.kind} /> {r.sospeso && <Badge tone="amber">Sospeso{r.suspended_until ? ` fino al ${itDate(String(r.suspended_until).slice(0, 10))}` : ''}</Badge>} {r.person_kind && r.person_kind !== r.kind && <Badge tone="blue">{PERSON_KIND[r.person_kind] || r.person_kind}</Badge>} {r.status !== 'ATTIVO' && <StatusBadge status={r.status} />}</td>
                <td title={[r.area_path, ...(r.extra_areas || []).map((x) => x.path)].filter(Boolean).join(' | ')}>{r.area_path ? <span>{r.area_name}{(r.extra_areas || []).length > 0 && <span className="muted small"> + {r.extra_areas.map((x) => x.name).join(', ')}</span>}</span> : <span className="muted">–</span>}</td>
                <td>{r.kind === 'DIPENDENTE' ? <>{r.job_title || '–'}<div className="small muted">{r.level ? LEVEL_LABEL[r.level] || r.level : ''}{r.contract_type && r.contract_type !== 'TIND' ? ` · ${CONTRACT[r.contract_type]}` : ''}</div></> : r.kind === 'TIROCINANTE' ? <>Tirocinio{r.tir_ente ? ` · ${r.tir_ente}` : ''}<div className="small muted">{[r.tir_end ? `fino al ${itDate(r.tir_end)}` : null, r.tir_tutor_name ? `tutor ${r.tir_tutor_name}` : 'tutor da individuare', r.tir_pf_stato && r.tir_pf_stato !== 'FIRMATO' ? 'progetto formativo da completare' : null].filter(Boolean).join(' · ')}</div></> : <>{r.discipline || '–'}<div className="small muted">{r.lp_end ? `incarico fino al ${itDate(r.lp_end)}` : ''}</div></>}</td>
                <td>{r.site_name || <span className="muted">–</span>}</td>
                <td>{r.manager_name || <span className="muted">–</span>}</td>
                <td>{itDate(r.hired_at) || <span className="muted">–</span>}</td>
                {costs && (r.kind === 'DIPENDENTE' ? <td className="num">{soldi(r.ral_current)}</td> : r.kind === 'TIROCINANTE' ? <td className="num small muted">{Number(r.tir_indennita) > 0 ? 'indennità' : '–'}</td> : <td className={kind === 'LP' ? 'small' : 'num small'}>{mostra ? <Compensi r={r} /> : <span className="muted">{MASCHERA}</span>}</td>)}
                {costs && <td className="num">{soldi(r.cost_annual)}</td>}
                <td className="num"><Badge tone={r.attachments_count ? 'teal' : 'grey'}>{r.attachments_count}</Badge></td>
              </tr>))}</tbody>
            {costs && <tfoot><tr><td colSpan={7}>Totale</td><td className="num">{kind === 'LP' ? '' : soldi(rows.filter((x) => x.kind === 'DIPENDENTE').reduce((a, x) => a + Number(x.ral_current || 0), 0))}</td><td className="num">{soldi(totCost)}</td><td /></tr></tfoot>}
          </table></div>
        )}
      </Card>
    </div>
  );
}

/** Compensi dell'incarico LP di ogni tipo: fisso mensile, tariffe orarie, a prestazione, variabili (non solo il fisso). */
function Compensi({ r }) {
  const c = r.compensi || {};
  const parti = [];
  if (c.fisso_mensile) parti.push(`fisso ${eur(c.fisso_mensile)}/mese`);
  for (const o of c.orari || []) parti.push(`${o.importo != null ? eur(o.importo) : 'n.d.'}/${o.unita}`);
  if (c.prestazione) parti.push(`${c.prestazione} a prestazione`);
  if (c.variabili) parti.push(`${c.variabili} variabil${c.variabili === 1 ? 'e' : 'i'}`);
  if (!parti.length && r.est_monthly_cost) parti.push(`${eur(r.est_monthly_cost)}/mese stimati`);
  return parti.length ? <span title="Il dettaglio di ogni compenso è nella scheda e nell'estratto Excel">{parti.join(' · ')}</span> : <span className="muted">nessun compenso indicato</span>;
}

/** Caricamento massivo da Excel: format scaricabile e upload con validazione dei campi obbligatori. */
function BulkImport({ kind, onDone }) {
  const toast = useToast();
  const input = useRef(null);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const label = kind === 'LP' ? 'liberi professionisti' : 'dipendenti';
  const onFile = async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    const fd = new FormData(); fd.append('file', file); fd.append('kind', kind);
    setBusy(true);
    try { const r = await api.post('/resources/bulk-import', fd); setRes({ ok: true, ...r }); toast(`Caricamento completato: ${r.created} nuov${r.created === 1 ? 'a' : 'e'}, ${r.updated} aggiornat${r.updated === 1 ? 'a' : 'e'}`); onDone(); }
    catch (err) { setRes({ ok: false, message: err.message, errors: err.errors || [] }); }
    finally { setBusy(false); }
  };
  return (<>
    <a className="btn ghost" href={`${API_BASE}/resources/bulk-template.xlsx?kind=${kind}`} title={`Scarica il format Excel per il caricamento massivo dei ${label}`}>Scarica format Excel</a>
    <button className="btn ghost" disabled={busy} onClick={() => input.current?.click()} title="Carica il format compilato">{busy ? 'Caricamento…' : 'Carica Excel'}</button>
    <input ref={input} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={onFile} />
    {res && <Modal title={res.ok ? 'Caricamento completato' : 'File rifiutato'} onClose={() => setRes(null)} footer={<button className="btn" onClick={() => setRes(null)}>Chiudi</button>}>
      {res.ok ? <>
        <p>{res.created} risors{res.created === 1 ? 'a creata' : 'e create'}, {res.updated} aggiornat{res.updated === 1 ? 'a' : 'e'} (stesso codice fiscale).</p>
        <ul className="small">{(res.log || []).map((l, i) => <li key={i}>{l}</li>)}</ul>
      </> : <>
        <p className="strong">{res.message}</p>
        <p className="small muted">Correggi il file e ricaricalo: nessuna riga è stata salvata. Le colonne obbligatorie sono quelle con l'asterisco nel format.</p>
        <ul className="small">{(res.errors || []).map((l, i) => <li key={i}>{l}</li>)}</ul>
      </>}
    </Modal>}
  </>);
}

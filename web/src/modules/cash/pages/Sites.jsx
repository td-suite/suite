import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi, Field, Loading, ErrorBox, Empty, Badge, Modal, MoneyInput, Icon, useToast } from '../components/ui.jsx';
import { eur, itDate, itDateTime } from '../format.js';

// Sedi: anagrafica unica della Suite (public.sites) con le impostazioni Cash della sede (site_ext).
// Solo le sedi di Toscana Diagnostica (le strutture dei clienti service non compaiono mai in Cash); le sedi TD senza
// impostazioni Cash compaiono comunque, con i campi operativi vuoti, e si configurano da qui.
// Qui non si creano, rinominano o disattivano sedi: si fa in Amministrazione > Sedi. Si modificano solo le impostazioni
// operative di Cash (fondo cassa, casse attese, terminali POS, tipo di sede e royalty). Email, orari e giorni di apertura e
// data di apertura della sede sono dell'anagrafica unica (docs/IMPOSTAZIONI.md): qui si leggono soltanto. La struttura
// ospitante è una Legal entity dell'anagrafica (nome, P.IVA ed email vengono da lì).
const DAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
// Giorni operativi in forma compatta: intervalli contigui (lun-sab), altrimenti elenco (lun, mer, ven)
function daysLabel(mask = '') {
  const on = DAYS.map((d, i) => (mask[i] === '1' ? d : null)).filter(Boolean);
  if (!on.length) return 'nessun giorno';
  if (on.length === 7) return 'tutti i giorni';
  const idx = DAYS.map((d, i) => (mask[i] === '1' ? i : -1)).filter((i) => i >= 0);
  const contiguous = idx.every((v, k) => k === 0 || v === idx[k - 1] + 1);
  return contiguous && on.length > 2 ? `${on[0]}-${on[on.length - 1]}` : on.join(', ');
}
const ADMIN_SITES = '/admin/sites';
const ADMIN_ORGS = '/admin/organizations';
// A2 (08/11/2026): ownership e host_org_id sono in sola lettura (dall'anagrafica, Amministrazione > Sedi): non si inviano più
const TENURE_LABEL = { PROPRIETA: 'Proprietà', LOCAZIONE: 'Locazione', COMODATO: 'Comodato', OSPITATA: 'Ospitata' };
const defaults = { company_id: '', cash_float: 0, expected_registers: 1, pos_terminals: '', float_reason: '', royalty_fixed_monthly: 0, royalty_pct: 0, royalty_base: 'TOTALE', royalty_vat_rate: 0, royalty_notes: '' };
const BASES = { TOTALE: 'Totale incassi (contanti, POS, bonifici)', CONTANTI_POS: 'Contanti e POS', CONTANTI: 'Solo contanti' };

// Riassunto orari: raggruppa i giorni con lo stesso orario
function hoursSummary(hours) {
  const groups = [];
  DAYS.forEach((d, i) => { const h = hours[String(i + 1)]; if (!h || (!h.open && !h.close)) return; const key = `${h.open || '?'}-${h.close || '?'}`; const g = groups.find((x) => x.key === key); if (g) g.days.push(d); else groups.push({ key, days: [d] }); });
  return groups.map((g) => `${g.days.length > 2 ? `${g.days[0]}-${g.days[g.days.length - 1]}` : g.days.join(', ')} ${g.key}`).join(' · ');
}

export default function Sites() {
  const { user } = useAuth();
  const sup = user.role === 'SUPERADMIN';
  const toast = useToast();
  const { data, reload } = useApi('/sites?all=1');
  const companies = useApi(sup ? '/companies' : null);
  const hosts = useApi('/host-organizations');
  const [edit, setEdit] = useState(null);
  const [hist, setHist] = useState(null);
  const [err, setErr] = useState(null);
  const save = async () => {
    setErr(null);
    const b = { cash_float: Number(edit.cash_float),   // B6: l'azienda è la Legal entity della sede (la decide il server)
      expected_registers: Number(edit.expected_registers) || 1, pos_terminals: edit.pos_terminals || null,
      royalty_fixed_monthly: Number(edit.royalty_fixed_monthly) || 0, royalty_pct: Number(edit.royalty_pct) || 0, royalty_base: edit.royalty_base, royalty_vat_rate: Number(edit.royalty_vat_rate) || 0, royalty_notes: edit.royalty_notes || null };
    if (edit.configured && edit.float_reason) b.float_reason = edit.float_reason;
    try {
      await api.put(`/sites/${edit.id}`, b);
      toast(edit.configured ? 'Impostazioni Cash salvate' : 'Sede configurata in Cash'); setEdit(null); reload();
    } catch (e) { setErr(e); }
  };
  const [sort, setSort] = useState({ key: 'name', dir: 1 });
  const sorted = [...(data || [])].sort((a, b) => {
    if (a.configured !== b.configured) return a.configured ? -1 : 1;
    const va = sort.key === 'company' ? a.company_name : sort.key === 'code' ? a.code : a.name;
    const vb = sort.key === 'company' ? b.company_name : sort.key === 'code' ? b.code : b.name;
    return String(va || '').localeCompare(String(vb || ''), 'it', { numeric: true, sensitivity: 'base' }) * sort.dir;
  });
  const Th = ({ k, children }) => <th className="sortable" onClick={() => setSort({ key: k, dir: sort.key === k ? -sort.dir : 1 })} title="Ordina">{children}{sort.key === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</th>;
  const orig = edit?.configured ? data.find((s) => s.id === edit.id) : null;
  const floatChanged = orig && Number(orig.cash_float) !== Number(edit.cash_float);
  const unconfigured = (data || []).filter((s) => !s.configured).length;
  const openEdit = (s) => setEdit({ ...defaults, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v != null)), id: s.id, configured: s.configured, company_id: s.company_id || user.company_id || companies.data?.[0]?.id || '', host_org_id: s.host_org_id || '', float_reason: '' });
  const host = edit?.host_org_id ? (hosts.data || []).find((o) => o.id === Number(edit.host_org_id)) : null;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Sedi e fondo cassa</h1><div className="sub">Le sedi di Toscana Diagnostica dell'anagrafica unica della Suite: qui si impostano fondo cassa, casse attese, terminali POS e royalty di ogni sede. Email, orari e data di apertura vengono dall'anagrafica{unconfigured > 0 && <>. <b>{unconfigured}</b> {unconfigured === 1 ? 'sede da configurare' : 'sedi da configurare'}</>}</div></div>
        <div className="row">
          <Link className="btn ghost" to={ADMIN_SITES}><Icon name="external" size={16} />Apri in Amministrazione</Link>
        </div>
      </div>
      {!data ? <Loading /> : !sorted.length ? <div className="card"><Empty>Nessuna sede di Toscana Diagnostica nell'anagrafica: le sedi si creano in <Link to={ADMIN_SITES}>Amministrazione, Sedi</Link></Empty></div> : (
        <div className="card sites-table"><div className="table-wrap"><table className="t">
          <thead><tr><Th k="code">Codice</Th><Th k="name">Sede</Th><th>Giorni</th><th>Ospitante e canone</th><th className="num">Fondo cassa</th><th className="num">Utenti</th><th>Stato</th><th /></tr></thead>
          <tbody>{sorted.map((s) => (
            <tr key={s.id} style={{ opacity: s.configured ? 1 : .7 }}>
              <td className="mono">{s.code}</td><td><b>{s.name}</b><div className="small muted">{[s.address, s.city, s.province && `(${s.province})`].filter(Boolean).join(' ')}</div>{s.configured && (s.site_email ? <div className="small muted">{s.site_email}</div> : <div className="small red" title="Email della sede mancante in Amministrazione, Sedi">email mancante</div>)}{sup && s.configured && s.company_name && <div className="small muted">{s.company_name}</div>}</td>
              {!s.configured ? <td colSpan={4} className="small muted">Impostazioni Cash non ancora definite: fondo cassa, casse attese, terminali POS e royalty si compilano con "Configura in Cash"</td> : <>
              <td className="days-cell" title={`${s.hours_from_core && Object.keys(s.hours || {}).length > 0 ? hoursSummary(s.hours) : 'Orari non indicati in Amministrazione, Sedi: vale lunedì-sabato'}${!s.opened_at ? '. Data di apertura non indicata in Amministrazione, Sedi: vale il giorno della configurazione in Cash' : ''}`}><div className="days">{daysLabel(s.operating_days)}</div><div className="small muted">dal {itDate(s.start_date)}{!s.opened_at && ' *'}</div></td>
              <td>{s.ownership === 'PROPRIA' ? <Badge tone="teal">Sede propria{s.tenure ? ` · ${TENURE_LABEL[s.tenure] || s.tenure}` : ''}</Badge> : s.host_name || <span className="muted">–</span>}{s.host_email && <div className="small muted">{s.host_email}</div>}<div className="small">{s.ownership === 'PROPRIA' ? <span className="muted">nessuna royalty</span> : <>{Number(s.royalty_fixed_monthly) > 0 && <div>{eur(s.royalty_fixed_monthly)}/mese</div>}{Number(s.royalty_pct) > 0 && <div>{s.royalty_pct}% {s.royalty_base === 'TOTALE' ? 'sul totale' : s.royalty_base === 'CONTANTI_POS' ? 'su contanti e POS' : 'sui contanti'}</div>}{Number(s.royalty_fixed_monthly) > 0 || Number(s.royalty_pct) > 0 ? <div className="muted">IVA {s.royalty_vat_rate}%</div> : <span className="muted">nessuno</span>}</>}</div></td>
              <td className="num strong">{eur(s.cash_float)} <button className="btn link small" onClick={() => setHist(s)}>storico</button>{Number(s.expected_registers) > 1 && <div className="small muted">{s.expected_registers} casse</div>}</td>
              <td className="num">{s.users_count}</td>
              </>}
              <td>{s.active ? <Badge tone="green">Attiva</Badge> : <Badge tone="red">Disattiva</Badge>}{!s.configured && <div style={{ marginTop: 4 }}><Badge>Da configurare</Badge></div>}</td>
              <td className="num"><button className="btn sm ghost" title={s.configured ? 'Impostazioni Cash della sede' : 'Configura la sede in Cash'} onClick={() => openEdit(s)}><Icon name="gear" size={15} />{s.configured ? 'Impostazioni' : 'Configura'}</button></td>
            </tr>))}</tbody>
        </table></div></div>
      )}
      {edit && (
        <Modal title={edit.configured ? `Impostazioni Cash · ${edit.name}` : `Configura in Cash · ${edit.name}`} onClose={() => setEdit(null)} footer={<><button className="btn ghost" onClick={() => setEdit(null)}>Annulla</button><button className="btn" disabled={floatChanged && !edit.float_reason} onClick={save}>Salva</button></>}>
          <ErrorBox error={err} />
          <div className="alert info" style={{ marginBottom: 12 }}>
            <span><b>{edit.code}</b> · {[edit.address, edit.city, edit.province && `(${edit.province})`].filter(Boolean).join(' ') || 'indirizzo non indicato'}. Codice, nome, indirizzo e stato della sede si modificano in <Link to={ADMIN_SITES}>Amministrazione, Sedi</Link>.</span>
          </div>
          <div className="form-grid">
            {sup && <Field label="Azienda Cash" help={<>È la Legal entity proprietaria della sede: si cambia in <Link to={ADMIN_SITES}>Amministrazione, Sedi</Link></>}><input value={edit.company_name || (companies.data || []).find((c) => c.id === Number(edit.organization_id))?.name || 'dalla Legal entity della sede'} disabled /></Field>}
            <Field label="Fondo cassa" help="Somma che resta in sede e viene sottratta dal contante versato"><MoneyInput value={edit.cash_float} onChange={(v) => setEdit({ ...edit, cash_float: v === '' ? 0 : v })} /></Field>
            <Field label="Terminali POS: numero TML (più terminali separati da virgola)" help="È il numero stampato dopo la sigla TML sullo scontrino di chiusura del POS. Abbina alla sede gli scontrini che arrivano a pos@toscanadiagnostica.it e gli estratti della banca: un TML appartiene a una sola sede"><input value={edit.pos_terminals} onChange={(e) => setEdit({ ...edit, pos_terminals: e.target.value })} /></Field>
            <Field label="Numero di casse attese al giorno" help="Una per operatore: il controllo giornaliero si aspetta questo numero di chiusure"><input type="number" min={1} max={20} value={edit.expected_registers ?? 1} onChange={(e) => setEdit({ ...edit, expected_registers: e.target.value })} /></Field>
          </div>
          {floatChanged && <div style={{ marginTop: 12 }}><Field label={`Motivo variazione fondo cassa (${eur(orig.cash_float)} → ${eur(edit.cash_float)})`}><input value={edit.float_reason} onChange={(e) => setEdit({ ...edit, float_reason: e.target.value })} autoFocus /></Field></div>}
          <h3 style={{ margin: '16px 0 6px' }}>Dall'anagrafica della sede <Link className="small" to={ADMIN_SITES} style={{ fontWeight: 400 }}>Apri in Amministrazione, Sedi</Link></h3>
          <p className="small muted" style={{ margin: '0 0 8px' }}>Email, giorni e orari di apertura e data di apertura si modificano in Amministrazione, Sedi: Cash li legge da lì (il sollecito per rendiconto mancante parte 60 minuti dopo la chiusura; il rendiconto è atteso nei giorni di apertura dalla data di apertura).</p>
          <div className="form-grid">
            <Field label="Email della sede" help="Riceve solleciti, segnalazioni e comunicazioni"><input value={edit.site_email || ''} disabled placeholder="non indicata in Amministrazione" /></Field>
            <Field label="Data di apertura" help={edit.opened_at ? 'Dall\'anagrafica' : 'Non indicata in Amministrazione: vale il giorno della configurazione in Cash'}><input value={edit.start_date ? itDate(edit.start_date) : ''} disabled /></Field>
            <Field label="Giorni e orari di apertura" className="span2"><input value={edit.hours_from_core ? hoursSummary(edit.hours || {}) : 'Orari non indicati in Amministrazione: si assume lunedì-sabato'} disabled /></Field>
          </div>
          <div className="row" style={{ margin: '18px 0 8px', alignItems: 'center', gap: 14 }}>
            <h3 style={{ margin: 0 }}>Tipo di sede</h3>
            <span>{edit.ownership === 'OSPITATA' ? <Badge tone="teal">Ospitata (con royalty)</Badge> : <Badge>Sede propria · {TENURE_LABEL[edit.tenure] || edit.tenure || 'titolo non indicato'}</Badge>}</span>
            <Link className="small" to={ADMIN_SITES}>Modifica in Sedi</Link>
          </div>
          <p className="small muted" style={{ margin: '0 0 8px' }}>Titolo di godimento e struttura ospitante sono dell'anagrafica unica: si cambiano in Amministrazione, Sedi (Cash li legge da lì).</p>
          {edit.ownership !== 'OSPITATA' ? <p className="small muted" style={{ marginTop: 8 }}>La sede non compare nella pagina Royalty di sede e non genera report per strutture ospitanti.</p> : <>
          <h3 style={{ margin: '14px 0 8px' }}>Royalty alla struttura ospitante</h3>
          <RoyaltyDalContratto siteId={edit.id} onApplied={() => { setEdit(null); reload(); }} />
          <div className="form-grid">
            <Field label="Struttura ospitante" help="Dall'anagrafica della sede (Amministrazione, Sedi)"><input value={host?.name || edit.host_name || ''} disabled placeholder="non indicata in Amministrazione, Sedi" /></Field>
            <Field label="P.IVA struttura" help="Dall'anagrafica della Legal entity"><input value={host?.vat_number || ''} disabled placeholder={host ? 'non indicata' : ''} /></Field>
            <Field label="Email struttura ospitante" help={<>Riceve il report royalty confermato, per fatturare. Si modifica in <Link to={ADMIN_ORGS}>Amministrazione, Legal entity</Link></>}><input value={host?.email || ''} disabled placeholder={host ? 'non indicata' : ''} /></Field>
            <Field label="Quota fissa mensile" help="0 se non prevista"><MoneyInput value={edit.royalty_fixed_monthly} onChange={(v) => setEdit({ ...edit, royalty_fixed_monthly: v === '' ? 0 : v })} /></Field>
            <Field label="Percentuale sui ricavi %" help="0 se non prevista"><input type="number" step="0.01" min="0" max="100" value={edit.royalty_pct} onChange={(e) => setEdit({ ...edit, royalty_pct: e.target.value })} /></Field>
            <Field label="Base della percentuale"><select value={edit.royalty_base} onChange={(e) => setEdit({ ...edit, royalty_base: e.target.value })}>{Object.entries(BASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="IVA %" help="0 se il canone non è soggetto a IVA"><input type="number" step="0.01" min="0" max="100" value={edit.royalty_vat_rate} onChange={(e) => setEdit({ ...edit, royalty_vat_rate: e.target.value })} /></Field>
          </div>
          <div style={{ marginTop: 10 }}><Field label="Note contrattuali"><input value={edit.royalty_notes} onChange={(e) => setEdit({ ...edit, royalty_notes: e.target.value })} placeholder="es. contratto del 01/09/2026, pagamento entro il 10 del mese successivo" /></Field></div>
          </>}
        </Modal>
      )}
      {hist && <FloatHistory site={hist} onClose={() => setHist(null)} />}
    </div>
  );
}

function FloatHistory({ site, onClose }) {
  const { data } = useApi(`/sites/${site.id}/float-history`);
  return (
    <Modal title={`Storico fondo cassa · ${site.name}`} onClose={onClose}>
      {!data ? <Loading /> : <table className="t"><thead><tr><th>Quando</th><th>Chi</th><th className="num">Da</th><th className="num">A</th><th>Motivo</th></tr></thead>
        <tbody>{data.map((h) => <tr key={h.id}><td>{itDateTime(h.changed_at)}</td><td>{h.full_name}</td><td className="num">{h.old_value == null ? '–' : eur(h.old_value)}</td><td className="num strong">{eur(h.new_value)}</td><td>{h.reason}</td></tr>)}</tbody></table>}
    </Modal>
  );
}

// B13 (decisione 10 del CEO): i termini del contratto PP del Business Hub propongono le royalty della sede. Proposta in anteprima e
// conferma; se in Cash ci sono già royalty diverse serve la spunta "Sovrascrivi" (mai sovrascritte senza conferma).
const RL = { royalty_fixed_monthly: 'Quota fissa mensile', royalty_pct: 'Percentuale %', royalty_base: 'Base', royalty_vat_rate: 'IVA %' };
function RoyaltyDalContratto({ siteId, onApplied }) {
  const toast = useToast();
  const { data: p } = useApi(`/sites/${siteId}/royalty-proposta`);
  const [open, setOpen] = useState(false); const [sovr, setSovr] = useState(false); const [err, setErr] = useState(null);
  if (!p?.contratto || !['NUOVA', 'DIVERSA', 'UGUALE'].includes(p.stato)) return null;
  if (p.stato === 'UGUALE') return <p className="small muted" style={{ margin: '0 0 8px' }}>Allineate al contratto PP{p.contratto.protocol ? ` ${p.contratto.protocol}` : ''}.</p>;
  const applica = async () => { setErr(null); try { await api.post(`/sites/${siteId}/royalty-proposta`, { sovrascrivi: sovr }); toast('Royalty dal contratto PP registrate'); onApplied(); } catch (e) { setErr(e); } };
  return (
    <div className={`alert ${p.stato === 'DIVERSA' ? 'warn' : 'info'} small`} style={{ marginBottom: 10, display: 'block' }}>
      <div>
        <div>Contratto PP{p.contratto.protocol ? ` ${p.contratto.protocol}` : ''}: {p.contratto.voci?.join('; ') || 'nessuna voce economica'}. {p.stato === 'DIVERSA' ? 'Le royalty qui sotto sono diverse da quelle del contratto.' : 'Le royalty non sono ancora impostate.'}</div>
        {!open ? <button className="btn sm" style={{ marginTop: 6 }} data-testid="cash-royalty-proposta" onClick={() => setOpen(true)}>Proposta dal contratto PP</button> : <div style={{ marginTop: 8 }}>
          <ErrorBox error={err} />
          <table className="t small"><thead><tr><th>Campo</th><th>Dal contratto</th><th>Oggi in Cash</th></tr></thead><tbody>
            {Object.keys(RL).map((k) => <tr key={k}><td>{RL[k]}</td><td className="strong">{k === 'royalty_fixed_monthly' ? eur(p.proposta[k]) : String(p.proposta[k])}</td><td>{p.attuale ? (k === 'royalty_fixed_monthly' ? eur(p.attuale[k]) : String(p.attuale[k])) : '–'}</td></tr>)}
          </tbody></table>
          {p.stato === 'DIVERSA' && <label className="row small" style={{ gap: 6, margin: '6px 0' }}><input type="checkbox" checked={sovr} onChange={(e) => setSovr(e.target.checked)} />Sovrascrivi le royalty attuali con quelle del contratto</label>}
          <div className="row" style={{ gap: 8 }}><button className="btn sm" data-testid="cash-royalty-conferma" disabled={p.stato === 'DIVERSA' && !sovr} onClick={applica}>Conferma</button><button className="btn sm ghost" onClick={() => setOpen(false)}>Annulla</button></div>
        </div>}
      </div>
    </div>
  );
}

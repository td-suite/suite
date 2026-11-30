import React, { useEffect, useMemo, useState } from 'react';
import { Routes, Route, Link, useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { qs } from '../api.js';
import { useAuth, isAdmin, isExternal, hasModule } from '../auth.jsx';
import { useApi, Card, Badge, Skeleton, Empty, ErrorBox, PageHead, Field, SearchInput, Avatar, Modal, useToast } from '../components/ui.jsx';
import { Icon } from '../components/Icons.jsx';
import { PERSON_KIND, fmtDate } from '../format.js';
import { api } from '../api.js';
import { NotFound, Forbidden } from './Misc.jsx';
import { PersonPositionsModal } from './admin/Registry.jsx';

const fullName = (p) => [p.last_name, p.first_name].filter(Boolean).join(' ');   // Cognome Nome, ovunque nella Suite
const teamsUrl = (email) => `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(email)}`;

// Card cliccabile senza <a> annidati (L16, validateDOMNesting): il contenitore naviga, il nome è il link accessibile
function PersonCard({ p }) {
  const navigate = useNavigate();
  const apri = () => navigate(`/people/${p.id}`);
  return (
    <div className="card person" role="group" onClick={apri} style={{ cursor: 'pointer' }}>
      <Avatar name={`${p.first_name} ${p.last_name}`} fileId={p.avatar_file_id || p.photo_file_id} size="lg" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="n"><Link to={`/people/${p.id}`} onClick={(e) => e.stopPropagation()} style={{ color: 'inherit' }}>{fullName(p)}</Link></div>
        <div className="r">{[p.job_title, p.discipline].filter(Boolean).join(' · ') || PERSON_KIND[p.kind] || ''}</div>
        <div className="s">{p.unit_name && <Badge tone="mauve">{p.unit_name}</Badge>}{p.site_name && <span><Icon name="pin" style={{ width: 12, height: 12, marginRight: 3 }} />{p.site_name}</span>}</div>
        <div className="c">
          {p.email && <a href={`mailto:${p.email}`} onClick={(e) => e.stopPropagation()}><Icon name="mail" />Email</a>}
          {p.phone_ext && <a href={`tel:055776511`} title={`Centralino 055 776511, interno ${p.phone_ext}`} onClick={(e) => e.stopPropagation()}><Icon name="phone" />Int. {p.phone_ext}</a>}
          {(p.phone_office || p.phone) && <a href={`tel:${p.phone_office || p.phone}`} onClick={(e) => e.stopPropagation()}><Icon name="phone" />{p.phone_office || p.phone}</a>}
          {p.email && <a href={teamsUrl(p.email)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}><Icon name="teams" />Teams</a>}
        </div>
      </div>
    </div>
  );
}

// Numeri interni del centralino (configurazione Rev01 del 06/10/2026), in fondo all'elenco
function Switchboard() {
  const { data } = useApi('/people/switchboard', []);
  if (!data?.number) return null;
  return (
    <Card title={`Numeri interni · centralino ${data.number}`} icon="phone" className="mt2">
      <div className="switchboard">
        {(data.departments || []).map((d) => <div key={d.ext} className="it"><span className="ext">{d.ext}</span><span>{d.name}</span></div>)}
      </div>
      {data.second?.number && <div className="small muted" style={{ marginTop: 10 }}>{data.second.label}: {data.second.number}. Dall'esterno: {data.number}, poi il tasto del reparto; dall'interno: il numero breve.</div>}
    </Card>
  );
}

function List() {
  const [sp, setSp] = useSearchParams();
  const qtext = sp.get('qtext') || '';
  const [q, setQ] = useState(qtext);
  const role_id = sp.get('role_id') || '', kind = sp.get('kind') || '', site_id = sp.get('site_id') || '', unit_id = sp.get('unit_id') || '';
  useEffect(() => setQ(qtext), [qtext]);
  useEffect(() => { const t = setTimeout(() => { if (q !== qtext) setSp((s) => { const n = new URLSearchParams(s); if (q) n.set('qtext', q); else n.delete('qtext'); return n; }, { replace: true }); }, 300); return () => clearTimeout(t); }, [q, qtext, setSp]);
  const setF = (k, v) => setSp((s) => { const n = new URLSearchParams(s); if (v) n.set(k, v); else n.delete(k); return n; });
  const { user } = useAuth();
  const external = isExternal(user);   // accesso esterno: il server restituisce solo i contatti pubblici (nome, ruolo, email, telefono ufficio)
  const { data, loading, error } = useApi(`/people${qs({ qtext, role_id, kind, site_id, unit_id })}`, [qtext, role_id, kind, site_id, unit_id]);
  const roles = useApi(external ? null : '/job-roles');
  const sites = useApi(external ? null : '/sites');
  return (
    <div className="page">
      <PageHead title={external ? 'Contatti di riferimento' : 'Rubrica'} icon="rubrica" sub={external ? 'Le persone di Toscana Diagnostica a cui puoi rivolgerti: direzione, qualità, back office, laboratorio, service' : 'Chi fa cosa nella rete Toscana Diagnostica'} />
      <div className="filters">
        <SearchInput value={q} onChange={setQ} placeholder="Cerca per nome, ruolo o email" autoFocus />
        {!external && <><Field label="Ruolo"><select value={role_id} onChange={(e) => setF('role_id', e.target.value)}><option value="">Tutti</option>{(roles.data || []).map((r) => <option key={r.id} value={r.id}>{r.name}{r.people_count ? ` (${r.people_count})` : ''}</option>)}</select></Field>
        <Field label="Sede"><select value={site_id} onChange={(e) => setF('site_id', e.target.value)}><option value="">Tutte</option>{(sites.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Tipo"><select value={kind} onChange={(e) => setF('kind', e.target.value)}><option value="">Tutti</option>{Object.entries(PERSON_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field></>}
      </div>
      {loading && <div className="people">{[1, 2, 3, 4].map((i) => <Card key={i}><Skeleton lines={3} /></Card>)}</div>}
      <ErrorBox error={error} />
      {data && !data.length && <Empty icon="users" title="Nessuna persona trovata">{qtext ? 'Prova con un nome o un ruolo diverso.' : 'La rubrica si popola dalle anagrafiche e dalle importazioni.'}</Empty>}
      {data?.length > 0 && <><div className="small muted mb">{data.length} person{data.length === 1 ? 'a' : 'e'}</div><div className="people">{data.map((p) => <PersonCard key={p.id} p={p} />)}</div></>}
      {!external && !qtext && !role_id && !kind && !site_id && !unit_id && <Switchboard />}
      {unit_id && data?.[0]?.unit_path && <div className="small muted" style={{ marginBottom: 8 }}>Persone di {data[0].unit_path}. <button className="linklike" onClick={() => setF('unit_id', '')}>Tutte</button></div>}
    </div>
  );
}

function EditPersonModal({ p, onClose, onSaved }) {
  const toast = useToast();
  const { user } = useAuth();
  // l'email (collega persona e accesso) la cambia solo un amministratore: il profilo Rubrica "Aggiornamento schede" tocca i soli recapiti
  const admin = isAdmin(user);
  const [f, setF] = useState({ phone: p.phone || '', phone_office: p.phone_office || '', phone_ext: p.phone_ext || '', discipline: p.discipline || '', ...(admin ? { email: p.email || '' } : {}) });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => { e.preventDefault(); try { await api.put(`/people/${p.id}`, Object.fromEntries(Object.entries(f).map(([k, v]) => [k, (k === 'role_id' || k === 'unit_id') ? (v ? Number(v) : null) : (v || null)]))); toast('Scheda aggiornata'); onSaved(); onClose(); } catch (e2) { toast(e2, 'err'); } };
  return (
    <Modal title="Aggiorna la scheda" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn" form="pform">Salva</button></>}>
      <form id="pform" onSubmit={save} className="form-grid">
        <Field label="Sede"><input value={p.site_name || ''} disabled title="La sede si cambia in Amministrazione" /></Field>
        <div className="span-all small muted">Incarichi, reparto e ruolo si gestiscono con il pulsante Incarichi della card Organizzazione.</div>
        <Field label="Disciplina"><input value={f.discipline} onChange={set('discipline')} /></Field>
        <Field label="Email">{admin ? <input type="email" value={f.email} onChange={set('email')} /> : <input type="email" value={p.email || ''} disabled title="L'email si cambia in Amministrazione" />}</Field>
        <Field label="Telefono ufficio"><input value={f.phone_office} onChange={set('phone_office')} /></Field>
        <Field label="Interno centralino"><input value={f.phone_ext} onChange={set('phone_ext')} maxLength={10} placeholder="101" /></Field>
        <Field label="Cellulare"><input value={f.phone} onChange={set('phone')} /></Field>
      </form>
    </Modal>
  );
}

function Detail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: p, loading, error, reload } = useApi(`/people/${id}`, [id]);
  const [edit, setEdit] = useState(false);
  const [pos, setPos] = useState(false);
  if (loading) return <div className="page"><Skeleton lines={5} /></div>;
  if (error?.status === 404) return <NotFound />;
  if (error) return <div className="page"><ErrorBox error={error} /></div>;
  const canEdit = isAdmin(user) || hasModule(user, 'rubrica', 'EDITOR');
  if (p.external_view || isExternal(user)) {
    // scheda ridotta per gli accessi esterni: nome, ruolo, unità, email e telefono ufficio
    return (
      <div className="page narrow">
        <div className="crumb"><Link to="/people">Contatti di riferimento</Link><Icon name="chevron" /><span>{fullName(p)}</span></div>
        <Card>
          <div className="person-head">
            <Avatar name={`${p.first_name} ${p.last_name}`} fileId={p.avatar_file_id || p.photo_file_id} size="xl" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <h1>{[p.title, fullName(p)].filter(Boolean).join(' ')}</h1>
              <div className="role">{p.job_title || 'Toscana Diagnostica'}</div>
              {p.unit_name && <div className="row tight mt"><Badge tone="mauve">{p.unit_name}</Badge></div>}
            </div>
            <div className="row tight">{p.email && <a className="btn ghost" href={`mailto:${p.email}`}><Icon name="mail" />Email</a>}</div>
          </div>
        </Card>
        <Card title="Contatti" icon="phone" className="mt2">
          <div className="contact-list">
            {p.email && <div className="c"><Icon name="mail" /><div><div className="k">Email</div><a href={`mailto:${p.email}`}>{p.email}</a></div></div>}
            {p.phone_office && <div className="c"><Icon name="phone" /><div><div className="k">Telefono ufficio</div><a href={`tel:${p.phone_office}`}>{p.phone_office}</a></div></div>}
            {p.phone_ext && <div className="c"><Icon name="phone" /><div><div className="k">Interno centralino</div><div>{p.phone_ext}</div></div></div>}
            {!p.email && !p.phone_office && !p.phone_ext && <div className="muted small">Nessun contatto d'ufficio registrato: apri un ticket alla sua unità.</div>}
          </div>
        </Card>
      </div>
    );
  }
  return (
    <div className="page narrow">
      <div className="crumb"><Link to="/people">Rubrica</Link><Icon name="chevron" /><span>{fullName(p)}</span></div>
      <Card>
        <div className="person-head">
          <Avatar name={`${p.first_name} ${p.last_name}`} fileId={p.avatar_file_id || p.photo_file_id} size="xl" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1>{fullName(p)}</h1>
            <div className="role">{[p.job_title, p.discipline].filter(Boolean).join(' · ') || PERSON_KIND[p.kind]}</div>
            <div className="row tight mt">{p.kind && <Badge tone="grey">{PERSON_KIND[p.kind]}</Badge>}{p.site_name && <Badge tone="blue">{p.site_name}{p.site_city && !p.site_name.includes(p.site_city) ? ` · ${p.site_city}` : ''}</Badge>}{p.organization_name && <Badge tone="grey">{p.organization_name}</Badge>}</div>
          </div>
          <div className="row tight">
            {p.email && <a className="btn" href={teamsUrl(p.email)} target="_blank" rel="noopener noreferrer"><Icon name="teams" />Scrivi su Teams</a>}
            {p.email && <a className="btn ghost" href={`mailto:${p.email}`}><Icon name="mail" />Email</a>}
            {canEdit && <button className="btn ghost" onClick={() => setEdit(true)}><Icon name="edit" />Aggiorna</button>}
          </div>
        </div>
      </Card>
      {p.bio && <Card title="Presentazione" icon="user" className="mt2"><div className="bio">{p.bio.split(/\n\s*\n/).map((par, i) => <p key={i}>{par}</p>)}</div></Card>}
      <div className="grid g2 mt2">
        <Card title="Contatti" icon="phone">
          <div className="contact-list">
            {p.email && <div className="c"><Icon name="mail" /><div><div className="k">Email</div><a href={`mailto:${p.email}`}>{p.email}</a></div></div>}
            {p.phone_office && <div className="c"><Icon name="phone" /><div><div className="k">Telefono ufficio</div><a href={`tel:${p.phone_office}`}>{p.phone_office}</a></div></div>}
            {p.phone && <div className="c"><Icon name="phone" /><div><div className="k">Cellulare</div><a href={`tel:${p.phone}`}>{p.phone}</a></div></div>}
            {p.site_name && <div className="c"><Icon name="pin" /><div><div className="k">Sede</div><div>{p.site_name}{p.site_city && !p.site_name.includes(p.site_city) ? `, ${p.site_city}` : ''}</div></div></div>}
            {!p.email && !p.phone && !p.phone_office && <div className="muted small">Nessun contatto registrato.</div>}
          </div>
        </Card>
        <Card title="Organizzazione" icon="tree" actions={isAdmin(user) && <button className="btn ghost sm" onClick={() => setPos(true)}><Icon name="edit" />Incarichi</button>}>
          <div className="col">
            {p.unit_path && <div><div className="tiny muted strong" style={{ textTransform: 'uppercase', letterSpacing: '.07em' }}>Afferisce a</div><div className="small mt">{p.unit_path}</div></div>}
            <div><div className="tiny muted strong" style={{ textTransform: 'uppercase', letterSpacing: '.07em' }}>Incarichi nell'organigramma ({p.positions?.length || 0})</div>
              {!p.positions?.length && <div className="small muted mt">Nessun incarico: si assegnano in Amministrazione, Persone o Organizzazione.</div>}
              <div className="col mt" style={{ gap: 6 }}>{(p.positions || []).map((x) => <Link key={x.id} to={`/people/org-chart?focus=${p.id}`} className="small" style={{ color: 'inherit' }}><span className={x.is_head ? 'strong' : ''}>{x.unit_name}</span>{x.parent_name ? <span className="muted"> ({x.parent_name})</span> : ''}{x.role_name ? <span className="muted"> · {x.role_name}</span> : ''}{x.is_head && <> <Badge tone="blue">Responsabile</Badge></>}</Link>)}</div></div>
            <div><div className="tiny muted strong" style={{ textTransform: 'uppercase', letterSpacing: '.07em' }}>Responsabile</div>
              {p.manager_person_id ? <Link to={`/people/${p.manager_person_id}`} className="person-row mt" style={{ color: 'inherit' }}><Avatar name={p.manager_name} size="sm" /><span className="person-txt strong">{p.manager_name}</span></Link> : <div className="small muted mt">Nessun responsabile indicato</div>}</div>
            <div><div className="tiny muted strong" style={{ textTransform: 'uppercase', letterSpacing: '.07em' }}>Collaboratori ({p.reports?.length || 0})</div>
              {!p.reports?.length && <div className="small muted mt">Nessun collaboratore diretto</div>}
              <div className="col mt" style={{ gap: 6 }}>{(p.reports || []).map((r) => <Link key={r.id} to={`/people/${r.id}`} className="person-row" style={{ color: 'inherit' }}><Avatar name={`${r.first_name} ${r.last_name}`} size="sm" /><span className="person-txt"><span className="strong">{r.last_name} {r.first_name}</span>{r.job_title && <span className="muted small"> · {r.job_title}</span>}</span></Link>)}</div></div>
            <div><Link to={`/people/org-chart?focus=${p.id}`} className="small">Vedi nell'organigramma</Link></div>
          </div>
        </Card>
      </div>
      {isAdmin(user) && (p.hired_at || p.birth_date || p.tax_code || p.address || p.needs_review) && <Card title="Dati personali (solo amministratori)" icon="lock" className="mt2"><dl className="facts">
        {p.hired_at && <><dt>In servizio dal</dt><dd>{fmtDate(p.hired_at)}{p.terminated_at ? ` al ${fmtDate(p.terminated_at)}` : ''}</dd></>}
        {p.birth_date && <><dt>Nascita</dt><dd>{fmtDate(p.birth_date)}{p.birth_place ? `, ${p.birth_place}` : ''}{p.sex ? ` (${p.sex})` : ''}</dd></>}
        {p.tax_code && <><dt>Codice fiscale</dt><dd className="mono">{p.tax_code}</dd></>}
        {p.vat_number && <><dt>Partita IVA</dt><dd className="mono">{p.vat_number}</dd></>}
        {p.address && <><dt>Residenza</dt><dd>{p.address}{p.zip || p.city ? `, ${[p.zip, p.city].filter(Boolean).join(' ')}` : ''}{p.province ? ` (${p.province})` : ''}</dd></>}
        {p.needs_review && <><dt>Stato</dt><dd><Badge tone="amber">Da verificare</Badge></dd></>}
      </dl></Card>}
      {isAdmin(user) && <FunzioniPersona p={p} onChange={reload} />}
      {edit && <EditPersonModal p={p} onClose={() => setEdit(false)} onSaved={reload} />}
      {pos && <PersonPositionsModal person={p} onClose={() => setPos(false)} onChange={reload} />}
    </div>
  );
}

// v0.99.35 · Una persona, più funzioni: ogni funzione ha la sua mail e il suo accesso. Da qui si aggiunge una funzione, si crea il suo
// accesso e si unisce un'altra scheda della stessa persona (la mail dell'altra diventa una funzione, il suo utente resta).
function FunzioniPersona({ p, onChange }) {
  const toast = useToast();
  const nav = useNavigate();
  const f = useApi(`/people/${p.id}/functions`, [p.id]);
  const [nuova, setNuova] = useState(null);
  const [unisci, setUnisci] = useState(null);
  const [busy, setBusy] = useState(false);
  const omonimi = useApi(unisci ? `/people${qs({ qtext: p.last_name })}` : null, [unisci ? 1 : 0]);
  const ricarica = () => { f.reload(); onChange?.(); };
  const fai = async (fn, ok) => { setBusy(true); try { const r = await fn(); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); ricarica(); return r; } catch (e) { toast(e, 'err'); return null; } finally { setBusy(false); } };
  const righe = f.data || [];
  const candidati = (Array.isArray(omonimi.data) ? omonimi.data : omonimi.data?.rows || omonimi.data?.items || []).filter((x) => x.id !== p.id);
  return (
    <Card title="Funzioni e accessi" icon="users" className="mt2" actions={<div className="row tight"><button className="btn sm ghost" onClick={() => setUnisci({ from_id: '', label: '', label_keep: righe[0]?.label && righe[0].label !== 'Funzione principale' ? righe[0].label : '', anteprima: null })}>Unisci con un'altra scheda</button><button className="btn sm" onClick={() => setNuova({ label: '', email: '', crea_accesso: true })}>+ Funzione</button></div>}>
      <p className="small muted" style={{ marginTop: 0 }}>Una persona può avere più funzioni, ciascuna con la propria mail e il proprio accesso alla Suite: le autorizzazioni di ogni accesso si danno in Amministrazione &gt; Utenti.</p>
      {f.loading ? <Skeleton lines={2} /> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Funzione</th><th>Mail</th><th>Accesso</th><th /></tr></thead>
          <tbody>{righe.map((x) => (
            <tr key={x.id ?? 'p'}>
              <td><span className="strong">{x.label}</span>{x.principale && <div className="tiny muted">principale</div>}{x.site_name && <div className="tiny muted">{x.site_name}</div>}</td>
              <td>{x.email || <span className="muted">nessuna</span>}</td>
              <td>{x.accesso ? <><Link to={`/admin/users/${x.accesso.user_id}`}>{x.accesso.email}</Link> <Badge tone={x.accesso.status === 'ACTIVE' ? 'green' : 'grey'}>{x.accesso.status === 'ACTIVE' ? 'attivo' : x.accesso.status === 'PENDING' ? 'in attesa' : 'disattivato'}</Badge></> : <span className="muted">nessun accesso</span>}</td>
              <td className="actions">
                {!x.accesso && x.email && <button className="btn sm ghost" disabled={busy} onClick={() => fai(() => api.post(x.principale ? `/people/${p.id}/account` : `/people/${p.id}/functions/${x.id}/account`, {}), (r) => (r?.temporaryPassword ? `Accesso creato. Password provvisoria: ${r.temporaryPassword}` : 'Accesso creato'))}>Crea accesso</button>}
                {!x.principale && <button className="btn sm ghost" disabled={busy} onClick={() => fai(() => api.del(`/people/${p.id}/functions/${x.id}`), 'Funzione tolta')}>Togli</button>}
              </td>
            </tr>))}</tbody>
        </table></div>
      )}
      {nuova && (
        <Modal title="Nuova funzione della persona" onClose={() => setNuova(null)} footer={<><button className="btn ghost" onClick={() => setNuova(null)}>Annulla</button><button className="btn" disabled={busy || nuova.label.trim().length < 2 || !nuova.email.includes('@')} onClick={async () => { const r = await fai(() => api.post(`/people/${p.id}/functions`, { label: nuova.label.trim(), email: nuova.email.trim(), crea_accesso: nuova.crea_accesso }), (x) => (x?.accesso?.temporaryPassword ? `Funzione e accesso creati. Password provvisoria: ${x.accesso.temporaryPassword}` : x?.accesso?.errore ? `Funzione creata; accesso non creato: ${x.accesso.errore}` : 'Funzione aggiunta')); if (r) setNuova(null); }}>Aggiungi</button></>}>
          <div className="form-grid">
            <Field label="Funzione" help="es. Accettazione, Referente della sede ospitante"><input value={nuova.label} onChange={(e) => setNuova({ ...nuova, label: e.target.value })} autoFocus /></Field>
            <Field label="Mail della funzione" help="Diversa dalla mail principale e non usata da altri"><input type="email" value={nuova.email} onChange={(e) => setNuova({ ...nuova, email: e.target.value })} /></Field>
          </div>
          <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={nuova.crea_accesso} onChange={(e) => setNuova({ ...nuova, crea_accesso: e.target.checked })} /> Crea subito l'accesso con questa mail e invia l'invito</label>
        </Modal>
      )}
      {unisci && (
        <Modal title={`Unisci un'altra scheda in ${fullName(p)}`} wide onClose={() => setUnisci(null)} footer={<><button className="btn ghost" onClick={() => setUnisci(null)}>Annulla</button>
          {!unisci.anteprima ? <button className="btn" disabled={busy || !unisci.from_id} onClick={async () => { setBusy(true); try { const a = await api.post(`/people/${p.id}/merge`, { from_id: Number(unisci.from_id), label: unisci.label.trim() || undefined, label_keep: unisci.label_keep.trim() || undefined, dry: true, nomi_diversi_ok: unisci.nomi_diversi_ok }); setUnisci({ ...unisci, anteprima: a }); } catch (e) { toast(e, 'err'); } setBusy(false); }}>Anteprima</button>
            : <button className="btn danger" disabled={busy} onClick={async () => { const r = await fai(() => api.post(`/people/${p.id}/merge`, { from_id: Number(unisci.from_id), label: unisci.label.trim() || undefined, label_keep: unisci.label_keep.trim() || undefined, nomi_diversi_ok: unisci.nomi_diversi_ok }), 'Schede unite'); if (r) { setUnisci(null); nav(`/people/${p.id}`); } }}>Unisci in modo definitivo</button>}</>}>
          <p className="small muted" style={{ marginTop: 0 }}>Serve quando la stessa persona è stata inserita due volte, una per funzione. Resta questa scheda; la mail dell'altra diventa una funzione, il suo accesso resta com'è con le sue autorizzazioni, e tutto ciò che era collegato all'altra scheda passa a questa. L'altra scheda viene eliminata: l'operazione non si annulla.</p>
          <div className="form-grid">
            <Field label="Scheda da assorbire" help="Persone con lo stesso cognome"><select value={unisci.from_id} onChange={(e) => setUnisci({ ...unisci, from_id: e.target.value, anteprima: null })}><option value="">Scegli…</option>{candidati.map((x) => <option key={x.id} value={x.id}>{fullName(x)} · {x.email || 'senza mail'} · scheda n. {x.id}</option>)}</select></Field>
            <Field label="Funzione della scheda assorbita" help="es. Accettazione"><input value={unisci.label} onChange={(e) => setUnisci({ ...unisci, label: e.target.value, anteprima: null })} /></Field>
            <Field label="Funzione di questa scheda" help="es. Referente della sede ospitante (facoltativo)"><input value={unisci.label_keep} onChange={(e) => setUnisci({ ...unisci, label_keep: e.target.value, anteprima: null })} /></Field>
          </div>
          <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={!!unisci.nomi_diversi_ok} onChange={(e) => setUnisci({ ...unisci, nomi_diversi_ok: e.target.checked, anteprima: null })} /> I nomi sono scritti in modo diverso ma è la stessa persona</label>
          {unisci.anteprima && <div className="alert info" style={{ marginTop: 12 }}><div>
            <div><strong>Resta:</strong> {unisci.anteprima.tenuta.nome} · {unisci.anteprima.tenuta.email || 'senza mail'}</div>
            <div><strong>Viene assorbita:</strong> {unisci.anteprima.assorbita.nome} · {unisci.anteprima.assorbita.email || 'senza mail'} (scheda n. {unisci.anteprima.assorbita.id})</div>
            {unisci.anteprima.nuova_funzione && <div><strong>Nuova funzione:</strong> {unisci.anteprima.nuova_funzione.label} · {unisci.anteprima.nuova_funzione.email}</div>}
            <div><strong>Accessi che passano a questa persona:</strong> {unisci.anteprima.utenti_spostati.length ? unisci.anteprima.utenti_spostati.map((u) => u.email).join(', ') : 'nessuno'}</div>
            <div><strong>Dati collegati che passano a questa persona:</strong> {unisci.anteprima.riferimenti.length ? unisci.anteprima.riferimenti.map((r) => `${r.tabella} (${r.righe})`).join(', ') : 'nessuno'}{unisci.anteprima.sedi_room.length ? ` · personale di ${unisci.anteprima.sedi_room.length} ${unisci.anteprima.sedi_room.length === 1 ? 'sede' : 'sedi'} in Room Planning` : ''}</div>
          </div></div>}
        </Modal>
      )}
    </Card>
  );
}

function Node({ p, children }) {
  return (
    <li>
      <Link to={`/people/${p.id}`} className="node"><Avatar name={`${p.first_name} ${p.last_name}`} fileId={p.avatar_file_id} size="sm" /><div style={{ minWidth: 0 }}><div className="n">{p.last_name} {p.first_name}</div><div className="r ellipsis">{p.job_title || ''}</div></div></Link>
      {children?.length > 0 && <ul>{children.map((c) => <Node key={c.p.id} p={c.p}>{c.children}</Node>)}</ul>}
    </li>
  );
}

function OrgChart() {
  const { data, loading, error } = useApi('/org-chart');
  const [zoom, setZoom] = useState(0.9);
  const [sp, setSp] = useSearchParams();
  const focus = Number(sp.get('focus')) || null;          // persona evidenziata
  const startUnit = Number(sp.get('unit')) || null;       // punto di partenza: unità (sede, area, reparto)
  const startPerson = Number(sp.get('person')) || null;   // punto di partenza: persona (la sua unità principale)
  const units = data?.units || []; const people = data?.people || [];
  const byId = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const coll = new Intl.Collator('it');
  // unità di partenza: dall'URL, oppure quella della persona scelta (afferenza, altrimenti il primo incarico)
  const rootUnitId = useMemo(() => {
    if (startUnit) return startUnit;
    if (startPerson) { const p = people.find((x) => x.id === startPerson); if (p?.unit_id) return p.unit_id; const pos = units.find((u) => (u.positions || []).some((x) => x.person_id === startPerson)); return pos?.id || null; }
    return null;
  }, [startUnit, startPerson, people, units]);
  const chain = useMemo(() => { const out = []; let cur = rootUnitId ? byId.get(rootUnitId) : null; while (cur?.parent_id) { cur = byId.get(cur.parent_id); if (cur) out.unshift(cur); } return out; }, [rootUnitId, byId]);
  const tree = useMemo(() => {
    const byParent = {};
    for (const u of units) (byParent[u.parent_id || 'root'] ||= []).push(u);
    for (const k of Object.keys(byParent)) byParent[k].sort((a, b) => (a.sort_order - b.sort_order) || coll.compare(a.name, b.name));
    const build = (u, depth = 0) => ({ u, children: depth > 8 ? [] : (byParent[u.id] || []).map((c) => build(c, depth + 1)) });
    if (rootUnitId && byId.has(rootUnitId)) return [build(byId.get(rootUnitId))];
    return (byParent.root || []).map((u) => build(u));
  }, [units, rootUnitId]);
  const unitsWithPositions = units.filter((u) => u.positions?.length).length;
  const setStart = (k, v) => setSp((prev) => { const n = new URLSearchParams(prev); n.delete('unit'); n.delete('person'); if (v) n.set(k, v); return n; });
  const sedi = units.filter((u) => u.kind === 'SEDE').sort((a, b) => coll.compare(a.name, b.name));
  const aree = units.filter((u) => u.kind === 'AREA').sort((a, b) => coll.compare(a.name, b.name));
  const exportQs = rootUnitId ? `?unit_id=${rootUnitId}` : '';
  return (
    <div className="page">
      <PageHead title="Organigramma" icon="tree" sub={rootUnitId && byId.get(rootUnitId) ? `Dal vertice a ${byId.get(rootUnitId).name} e tutto ciò che ne dipende` : 'Unità organizzative e incarichi: direzione, aree, sedi, reparti'} actions={<div className="row tight"><button className="btn ghost sm" onClick={() => setZoom((z) => Math.max(.4, z - .1))} aria-label="Riduci"><Icon name="zoomOut" /></button><span className="small muted" style={{ minWidth: 40, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span><button className="btn ghost sm" onClick={() => setZoom((z) => Math.min(1.6, z + .1))} aria-label="Ingrandisci"><Icon name="zoomIn" /></button><button className="btn ghost sm" onClick={() => setZoom(0.9)}>Reimposta</button><span className="sep" /><a className="btn ghost sm" href={`/api/org-chart/export.xlsx${exportQs}`} title="Excel (ricaricabile dalle Importazioni)"><Icon name="download" />XLSX</a><a className="btn ghost sm" href={`/api/org-chart/export.pptx${exportQs}`} title="PowerPoint"><Icon name="download" />PPTX</a><a className="btn ghost sm" href={`/api/org-chart/export.pdf${exportQs}`} title="PDF"><Icon name="download" />PDF</a></div>} />
      <div className="filters">
        <Field label="Parti da una sede"><select value={startUnit && byId.get(startUnit)?.kind === 'SEDE' ? startUnit : ''} onChange={(e) => setStart('unit', e.target.value)}><option value="">Tutta la rete</option>{sedi.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Parti da un'area"><select value={startUnit && byId.get(startUnit)?.kind === 'AREA' ? startUnit : ''} onChange={(e) => setStart('unit', e.target.value)}><option value="">Tutta la rete</option>{aree.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Parti da una persona"><select value={startPerson || ''} onChange={(e) => setStart('person', e.target.value)}><option value="">Nessuna</option>{[...people].sort((a, b) => coll.compare(`${a.last_name} ${a.first_name}`, `${b.last_name} ${b.first_name}`)).map((p) => <option key={p.id} value={p.id}>{p.last_name} {p.first_name}</option>)}</select></Field>
        {(startUnit || startPerson) && <button className="btn ghost sm" style={{ alignSelf: 'end' }} onClick={() => setStart('unit', '')}><Icon name="x" />Tutta la rete</button>}
      </div>
      <ErrorBox error={error} />
      {loading && <Card><Skeleton lines={4} /></Card>}
      {data && !unitsWithPositions && <Empty icon="tree" title="Organigramma da comporre">Le unità e gli incarichi si definiscono in Amministrazione, Organizzazione, oppure si caricano con il file Organigramma da Importazioni.</Empty>}
      {tree.length > 0 && unitsWithPositions > 0 && (
        <Card flush><div className="org"><div className="org-wrap" style={{ zoom }}>
          {chain.length > 0 && <div className="org-chain">{chain.map((u) => <button key={u.id} type="button" className="chain-node" onClick={() => setStart('unit', u.id)} title="Riparti da qui"><span className="unit-kind">{KIND_LABEL[u.kind]}</span><b>{u.name}</b>{(u.positions || []).filter((x) => x.is_head).map((x) => <span key={x.id} className="small muted"> · {x.person_name}</span>)}</button>)}<div className="chain-arrow" /></div>}
          <ul className="tree">{tree.map((n) => <UnitNode key={n.u.id} u={n.u} focus={focus || startPerson}>{n.children}</UnitNode>)}</ul>
        </div></div></Card>
      )}
    </div>
  );
}

const KIND_LABEL = { DIREZIONE: 'Direzione', AREA: 'Area', SEDE: 'Sede', REPARTO: 'Reparto', FUNZIONE: 'Funzione' };
function UnitNode({ u, children, focus }) {
  const heads = (u.positions || []).filter((x) => x.is_head);
  const others = (u.positions || []).filter((x) => !x.is_head && x.role_name);
  const members = (u.positions || []).filter((x) => !x.is_head && !x.role_name);
  const hit = (u.positions || []).some((x) => x.person_id === focus);
  const staffKids = (children || []).filter((c) => c.u.branch === 'STAFF' && !c.children?.length);
  const lineKids = (children || []).filter((c) => !staffKids.includes(c));
  return (
    <li>
      <div className={`node unit ${u.kind.toLowerCase()}${hit ? ' focus' : ''}`}>
        <div className="unit-head"><span className="unit-kind">{KIND_LABEL[u.kind]}</span><div className="unit-name">{u.name}</div></div>
        {heads.map((x) => <Link key={x.id} to={`/people/${x.person_id}`} className="pos head"><Avatar name={x.person_name} fileId={x.avatar_file_id} size="sm" /><div style={{ minWidth: 0 }}><div className="n">{x.person_name}</div><div className="r ellipsis">{x.role_name || 'Responsabile'}</div></div></Link>)}
        {!heads.length && <div className="pos head tbd"><div className="n muted">Da assegnare</div></div>}
        {others.map((x) => <Link key={x.id} to={`/people/${x.person_id}`} className="pos"><div style={{ minWidth: 0 }}><div className="r">{x.role_name || 'Incarico'}</div><div className="n">{x.person_name}</div></div></Link>)}
        {members.length > 0 && <Link to={`/people?unit_id=${u.id}`} className="pos"><div className="r">{members.length} person{members.length === 1 ? 'a afferente' : 'e afferenti'}</div></Link>}
      </div>
      {staffKids.length > 0 && <div className="staff-row">{staffKids.map((c) => <div key={c.u.id} className={`node unit staff${(c.u.positions || []).some((x) => x.person_id === focus) ? ' focus' : ''}`}>
        <div className="unit-head"><span className="unit-kind">Tecnostruttura</span><div className="unit-name">{c.u.name}</div></div>
        {(c.u.positions || []).filter((x) => x.is_head || x.role_name).map((x) => <Link key={x.id} to={`/people/${x.person_id}`} className={`pos${x.is_head ? ' head' : ''}`}><div style={{ minWidth: 0 }}><div className="n">{x.person_name}</div><div className="r ellipsis">{x.role_name || 'Responsabile'}</div></div></Link>)}
        {!(c.u.positions || []).length && <div className="pos head tbd"><div className="n muted">Da assegnare</div></div>}
      </div>)}</div>}
      {lineKids.length > 0 && <ul className={lineKids.length > 3 && lineKids.every((c) => !c.children?.length) ? 'stack' : ''}>{lineKids.map((c) => <UnitNode key={c.u.id} u={c.u} focus={focus}>{c.children}</UnitNode>)}</ul>}
    </li>
  );
}

function Roles() {
  const { data, loading, error } = useApi('/job-roles');
  const navigate = useNavigate();
  return (
    <div className="page">
      <PageHead title="Ruoli" icon="grid" sub="I ruoli della rete e quante persone li ricoprono" />
      <ErrorBox error={error} />
      {loading && <Skeleton lines={3} />}
      {data && !data.length && <Empty icon="grid" title="Nessun ruolo definito" />}
      <div className="grid g4">{(data || []).filter((r) => r.people_count).map((r) => (
        <button key={r.id} type="button" className="card kpi" style={{ textAlign: 'left', cursor: 'pointer', border: '1px solid var(--line)' }} onClick={() => navigate(`/people?role_id=${r.id}`)}>
          <div className="lbl">{r.name}</div><div className="val">{r.people_count}<small>person{r.people_count === 1 ? 'a' : 'e'}</small></div>
        </button>
      ))}</div>
    </div>
  );
}

export default function People() {
  const { user } = useAuth();
  const external = isExternal(user);   // niente organigramma né ruoli per gli accessi esterni (anche il server li rifiuta)
  return (
    <Routes>
      <Route index element={<List />} />
      <Route path="org-chart" element={external ? <Forbidden /> : <OrgChart />} />
      <Route path="ruoli" element={external ? <Forbidden /> : <Roles />} />
      <Route path=":id" element={<Detail />} />
    </Routes>
  );
}

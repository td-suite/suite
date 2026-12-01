// Personale di sede di Room Planning derivato da Gestione del Personale (richiesta del CEO del 29/11/2026): "i dipendenti devono
// derivare da gestione del personale; se imposto che un medico è in una sede, deve apparire nella correlata sezione di Room; NON
// dobbiamo replicare". Regole:
// - CHI è nella sede: persone attive con sede di appartenenza = sede, oppure sede fra le "sedi in cui opera" (contracts.person_ext
//   .work_site_ids), oppure sede di lavoro del contratto di lavoro (contracts.employments.work_site_id);
// - IN QUALE SEZIONE: dipendente con categoria Accettazione → Personale di accettazione; dipendente con categoria Personale sanitario
//   e libero professionista → dalla professione: infermieri, ostetriche, TSRM, fisioterapisti e TSLB → Personale sanitario; ogni altra
//   professione → Attività Specialistica (v0.99.44). Un dipendente senza categoria non entra in Room;
// - COSA resta a Room: solo le sue impostazioni (orari e disponibilità, ambulatorio, attrezzature, durata della prestazione,
//   supporto, specialità usate per abbinare gli ambulatori). Nome, sezione, rapporto di lavoro e professione arrivano da HR;
// - chi è in Room ma non risulta più in HR per la sede NON viene tolto da solo (ha turni e pianificazioni): resta segnato fuoriHr
//   e si elimina a mano.
// L'allineamento gira all'apertura della sede e a ogni salvataggio; il primo avvio porta in HR ciò che era stato inserito in Room.
import { many, one, q } from '../db.js';
import { personKey } from './personale.js';
import { mutateStruttura } from './strutture.js';
import { discKey } from './engine.js';
import { professione, gruppoRoom, sceltaDa, professioneDaTesto, ALTRO } from '../../contracts/lib/professioni.js';

const DIPENDENTI = ['DIPENDENTE', 'DIRIGENTE'];
const PROFESSIONISTI = ['LP', 'MEDICO', 'SANITARIO'];
const uid = () => Math.random().toString(36).slice(2, 10);
const emptyDisp = () => ({ 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] });
const hrPronto = async () => Boolean((await one(`SELECT to_regclass('contracts.person_ext') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='contracts' AND table_name='person_ext' AND column_name='work_site_ids') AS ok`))?.ok);

/** Sezione di Room e dati derivati di una persona di HR; null se non deve comparire in Room. Pura. */
export function rigaDaHr(p) {
  const nome = [p.last_name, p.first_name].filter(Boolean).join(' ').trim();
  if (!nome) return null;
  const dip = DIPENDENTI.includes(p.kind);
  if (!dip && !PROFESSIONISTI.includes(p.kind)) return null;
  // sospensione in corso (maternità, malattia, aspettativa): a Room arriva solo il fatto e la data di rientro, mai il motivo
  const base = { person_id: p.id, nome, contratto: dip ? 'dipendente' : 'lp', email: p.email || null, sospeso: Boolean(p.sospeso), sospesoFino: p.sospeso ? (p.sospeso_fino || null) : null };
  // orario del contratto di lavoro (solo se il contratto è registrato in HR): ore e giorni a settimana, massimo di ore al giorno
  if (dip && p.ha_contratto) base.orario = { ore: p.weekly_hours != null ? Number(p.weekly_hours) : null, giorni: p.weekly_days != null ? Number(p.weekly_days) : null, max: p.max_daily_hours != null ? Number(p.max_daily_hours) : null };
  if (dip) {
    if (p.staff_category === 'ACCETTAZIONE') return { ...base, tipo: 'accettazione', profilo: null, specialita: null };
    // v0.99.33: accettazione e attività sanitaria. In Room resta nel personale di accettazione (turni del desk) e in più è personale
    // sanitario per l'affiancamento dei medici: stesso orario, le due attività in contemporanea
    if (p.staff_category === 'ACCETTAZIONE_SANITARIA') { const et = p.profession === ALTRO ? p.specialty : p.profession; return { ...base, tipo: 'accettazione', ancheSanitario: true, profilo: et || null, specialita: p.profession === ALTRO ? p.specialty : (p.specialty || p.profession || null) }; }
    if (p.staff_category !== 'SANITARIO') return null;
    const etichetta = p.profession === ALTRO ? p.specialty : p.profession;
    return { ...base, tipo: gruppoRoom(p.profession), profilo: etichetta || null, specialita: p.profession === ALTRO ? p.specialty : (p.specialty || p.profession || null) };
  }
  // v0.99.33 (caso segnalato dal CEO: un'infermiera libera professionista compariva tra i medici): senza professione scelta si legge
  // quella scritta a mano nella disciplina; se non è riconoscibile la persona NON entra in Room (prima finiva tra i medici, consulenti
  // non sanitari compresi). Chi era già nel personale della sede resta, segnalato "non risulta in Gestione del Personale".
  const letta = p.lp_profession ? null : professioneDaTesto(p.lp_discipline);
  const prof = p.lp_profession || letta?.profession || null;
  if (!prof) return null;
  const etichetta = prof === ALTRO ? p.lp_discipline : prof;
  return { ...base, tipo: gruppoRoom(prof), profilo: etichetta || null, specialita: p.lp_specialty || letta?.specialty || (letta ? prof : p.lp_discipline) || prof || null };
}

/** Persone che HR colloca nella sede, già tradotte in righe di Room */
export async function personaleDaHr(sedeId, idsRighe = null) {
  if (idsRighe == null) idsRighe = ((await one('SELECT data FROM site_ext WHERE site_id=$1', [Number(sedeId)]))?.data?.personale || []).filter((r) => r?.tipo === 'accettazione' && r.person_id != null).map((r) => ({ person_id: r.person_id, utente_id: r.utente_id }));
  if (!(await hrPronto())) return null;   // Gestione del Personale non ancora travasata: Room resta com'è
  const rows = await many(`SELECT p.id, p.kind, p.last_name, p.first_name, p.email, x.staff_category, x.profession, x.specialty,
        l.profession AS lp_profession, l.specialty AS lp_specialty, l.discipline AS lp_discipline,
        (e.resource_id IS NOT NULL) AS ha_contratto, e.weekly_hours, e.weekly_days, e.max_daily_hours,
        (x.suspended_from IS NOT NULL AND x.suspended_from <= CURRENT_DATE AND (x.suspended_until IS NULL OR x.suspended_until >= CURRENT_DATE)) AS sospeso, to_char(x.suspended_until, 'YYYY-MM-DD') AS sospeso_fino
      FROM public.people p LEFT JOIN contracts.person_ext x ON x.person_id = p.id
      LEFT JOIN contracts.lp_contracts l ON l.resource_id = p.id LEFT JOIN contracts.employments e ON e.resource_id = p.id
     WHERE p.status IN ('ATTIVO','IMPEGNO') AND (p.site_id = $1 OR $1 = ANY(coalesce(x.work_site_ids, '{}')) OR e.work_site_id = $1)
     ORDER BY p.last_name, p.first_name`, [Number(sedeId)]);
  const out = rows.map(rigaDaHr).filter(Boolean);
  // v0.99.34 (CEO): fa parte dell'organico della sede anche un UTENTE ESTERNO scelto da Room (il gestore del punto che svolge
  // l'accettazione). Non è in Gestione del Personale: vale finché la persona è un esterno attivo con un utente attivo.
  // ogni riga può indicare l'accesso scelto (utente_id): la mail della riga è quella di quella funzione
  const scelto = new Map((idsRighe || []).filter((x) => x && typeof x === 'object').map((x) => [Number(x.person_id), Number(x.utente_id) || null]));
  const ids = [...new Set((idsRighe || []).map((x) => Number(x && typeof x === 'object' ? x.person_id : x)).filter((n) => Number.isInteger(n) && n > 0))].filter((id) => !out.some((x) => x.person_id === id));
  if (ids.length) for (const e of await esterni({ ids })) out.push({ person_id: e.id, nome: e.nome, tipo: 'accettazione', contratto: 'lp', email: (e.accessi || []).find((a) => a.user_id === scelto.get(e.id))?.email || e.email || (e.accessi || [])[0]?.email || null, sospeso: false, sospesoFino: null, esterno: true, profilo: null, specialita: null });
  return out;
}

/**
 * Utenti esterni attivi (persona ESTERNO attiva con almeno un utente attivo). ids: solo quelle persone; sedeId: prima quelle della sede.
 * v0.99.35: una persona può avere più funzioni, ognuna con la sua mail e il suo accesso: `accessi` le elenca tutte, così in Room si
 * sceglie la funzione (di norma "Accettazione") e le comunicazioni vanno a quella mail.
 */
export async function esterni({ ids = null, sedeId = null } = {}) {
  return many(`SELECT p.id, trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')) AS nome, p.email, p.site_id, o.name AS organizzazione, (p.site_id = $2) AS di_questa_sede,
        (SELECT json_agg(json_build_object('user_id', u.id, 'email', u.email, 'funzione', coalesce(f.label, p.function_label, p.job_title)) ORDER BY u.id)
           FROM public.users u LEFT JOIN public.person_functions f ON f.id = u.function_id WHERE u.person_id = p.id AND u.status = 'ACTIVE') AS accessi
      FROM public.people p LEFT JOIN public.organizations o ON o.id = p.organization_id
     WHERE p.kind = 'ESTERNO' AND p.status = 'ATTIVO' AND ($1::int[] IS NULL OR p.id = ANY($1::int[]))
       AND EXISTS (SELECT 1 FROM public.users u WHERE u.person_id = p.id AND u.status = 'ACTIVE')
     ORDER BY (p.site_id = $2) DESC NULLS LAST, lower(p.last_name), lower(p.first_name)`, [ids, sedeId ? Number(sedeId) : null]);
}

/**
 * Allinea l'elenco del personale di sede alle righe di HR. Pura: ritorna { personale, cambiato }.
 * Riga esistente (stessa persona per person_id, altrimenti per nome): aggiorna i soli campi che arrivano da HR. Riga mancante: nasce
 * con le impostazioni di Room vuote. Riga agganciata a una persona che HR non colloca più qui: segnata fuoriHr. Le righe senza persona
 * (attività, voci scritte a mano prima dell'anagrafica unica) non si toccano.
 */
export function allinea(personale, hr) {
  const out = (personale || []).map((x) => ({ ...x }));
  let cambiato = false;
  const set = (r, k, v) => { if ((r[k] ?? null) !== (v ?? null)) { if (v == null) delete r[k]; else r[k] = v; cambiato = true; } };
  const visti = new Set();
  for (const h of hr) {
    let r = out.find((x) => x.person_id != null && Number(x.person_id) === h.person_id) || out.find((x) => x.person_id == null && x.nome && personKey(x.nome) === personKey(h.nome));
    if (!r) { r = { id: uid(), nome: h.nome, tipo: h.tipo, disciplina: '', attrezzature: [], richiedeSanitario: false, dispositivi: [], supporto: '', disp: emptyDisp() }; out.push(r); cambiato = true; }
    visti.add(r.id);
    set(r, 'person_id', h.person_id); set(r, 'nome', h.nome); set(r, 'tipo', h.tipo); set(r, 'daHr', true); set(r, 'fuoriHr', null);   // v0.99.34: chi torna a risultare non resta segnalato
    // anagrafica tutta da HR (CEO, 29/11/2026: "anche i dati anagrafici, tutti, mail inclusa"): rapporto di lavoro ed email
    set(r, 'contratto', h.contratto); set(r, 'contrattoHr', null); set(r, 'email', h.email || null);
    if (h.tipo === 'sanitario' || h.ancheSanitario) set(r, 'profilo', h.profilo);
    set(r, 'ancheSanitario', h.ancheSanitario ? true : null);
    set(r, 'esterno', h.esterno ? true : null);
    set(r, 'specialitaHr', h.specialita);
    set(r, 'sospeso', h.sospeso ? true : null); set(r, 'sospesoFino', h.sospeso ? h.sospesoFino : null);
    // orario contrattuale: con il contratto registrato in HR vale quello (in Room non si modifica più); senza contratto resta quello di Room
    if (h.orario) { set(r, 'orarioDaHr', true); if (h.orario.ore != null) set(r, 'oreContratto', h.orario.ore); if (h.orario.giorni != null) set(r, 'giorniSett', h.orario.giorni); if (h.orario.max != null) set(r, 'maxOreGiorno', h.orario.max); }
    else set(r, 'orarioDaHr', null);
    // specialità (v0.99.24, CEO: "c'è già in gestione del personale"): quella di HR più le eventuali integrazioni di Room (Altro).
    // Ciò che era stato scelto in Room e non coincide con HR diventa integrazione, una volta sola: nessun abbinamento si perde.
    if (h.tipo === 'medico') {
      if (!Array.isArray(r.disciplineExtra)) { const prima = Array.isArray(r.discipline) && r.discipline.length ? r.discipline : (r.disciplina ? [r.disciplina] : []); r.disciplineExtra = prima.filter((x) => !h.specialita || discKey(x) !== discKey(h.specialita)); cambiato = true; }
      const tutte = [h.specialita, ...r.disciplineExtra].filter(Boolean);
      if (JSON.stringify(r.discipline || []) !== JSON.stringify(tutte)) { r.discipline = tutte; cambiato = true; }
      set(r, 'disciplina', tutte[0] || '');
    }
  }
  for (const r of out) if (!visti.has(r.id) && r.person_id != null && ['medico', 'sanitario', 'accettazione'].includes(r.tipo)) { set(r, 'fuoriHr', true); set(r, 'daHr', null); set(r, 'esterno', null); }
  return { personale: out, cambiato };
}

/** Allinea e salva il personale di una sede già configurata in Room. Ritorna true se è cambiato qualcosa. */
export async function allineaSede(sedeId, user = null) {
  const hr = await personaleDaHr(sedeId);
  if (!hr) return false;
  if (!(await one('SELECT 1 FROM site_ext WHERE site_id=$1', [Number(sedeId)]))) return false;
  return mutateStruttura(Number(sedeId), (d) => { const r = allinea(d.personale, hr); if (r.cambiato) d.personale = r.personale; return r.cambiato; }, user, 'personale allineato a Gestione del Personale');
}

/**
 * Una volta sola (v0.99.21): l'orario contrattuale scritto in Room (ore e giorni a settimana, massimo al giorno) passa nel contratto di
 * lavoro di HR per i dipendenti. Senza contratto in HR nasce una riga con il solo orario; con il contratto si riempie il massimo
 * giornaliero se manca, mentre ore e giorni di HR NON si toccano: le differenze finiscono nel rapporto, da controllare.
 */
export async function portaOrariInHr() {
  if (!(await one(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='contracts' AND table_name='employments' AND column_name='max_daily_hours') AS ok`))?.ok) return { saltato: 'Gestione del Personale non pronta' };
  if (await one(`SELECT 1 FROM public.app_settings WHERE key='room.orari_in_hr'`)) return { saltato: 'già fatto' };
  const rep = { contratti_creati: 0, massimi_riempiti: 0, differenze: [] };
  const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  const fatti = new Set();
  for (const s of await many('SELECT site_id, data FROM site_ext')) {
    for (const r of (s.data?.personale || [])) {
      if (r?.person_id == null || fatti.has(Number(r.person_id))) continue;
      // email scritta in Room: passa in anagrafica se lì manca (poi vale solo quella di HR)
      if (r.email && /^\S+@\S+\.\S+$/.test(String(r.email).trim())) { try { const u = await one(`UPDATE public.people SET email=$2 WHERE id=$1 AND coalesce(email,'')='' RETURNING id`, [Number(r.person_id), String(r.email).trim().toLowerCase()]); if (u) rep.email_portate = (rep.email_portate || 0) + 1; } catch (e) { rep.differenze.push(`email di ${r.nome} non portata: ${e.message}`); } }
      if (r.contratto === 'lp') continue;
      const p = await one(`SELECT p.id, p.kind, p.last_name, p.first_name, e.resource_id AS ha, e.weekly_hours, e.weekly_days, e.max_daily_hours FROM public.people p LEFT JOIN contracts.employments e ON e.resource_id=p.id WHERE p.id=$1`, [Number(r.person_id)]);
      if (!p || !DIPENDENTI.includes(p.kind)) continue;
      fatti.add(p.id);
      const ore = num(r.oreContratto), giorni = num(r.giorniSett), max = num(r.maxOreGiorno);
      const mx = max != null && max >= 1 && max <= 13 ? max : null;
      if (!p.ha) {
        if (ore == null && giorni == null && mx == null) continue;
        await q(`INSERT INTO contracts.employments (resource_id, weekly_hours, weekly_days, max_daily_hours) VALUES ($1, coalesce($2, 40), coalesce($3, 5), $4) ON CONFLICT (resource_id) DO NOTHING`, [p.id, ore, giorni != null && giorni >= 1 && giorni <= 7 ? Math.round(giorni) : null, mx]);
        rep.contratti_creati++;
      } else {
        if (p.max_daily_hours == null && mx != null) { await q('UPDATE contracts.employments SET max_daily_hours=$2 WHERE resource_id=$1 AND max_daily_hours IS NULL', [p.id, mx]); rep.massimi_riempiti++; }
        if ((ore != null && Number(p.weekly_hours) !== ore) || (giorni != null && p.weekly_days != null && Number(p.weekly_days) !== giorni)) rep.differenze.push(`${p.last_name} ${p.first_name}: Room ${ore ?? '?'} ore su ${giorni ?? '?'} giorni, contratto ${Number(p.weekly_hours)} ore su ${p.weekly_days ?? '?'} giorni`);
      }
    }
  }
  await q(`INSERT INTO public.app_settings (key, value) VALUES ('room.orari_in_hr', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify({ at: new Date().toISOString(), ...rep })]);
  await q(`INSERT INTO public.audit_log (action, module_key, entity, label, data) VALUES ('ROOM_ORARI_IN_HR', 'room', 'migration', 'Room Planning: orario contrattuale portato in Gestione del Personale', $1)`, [JSON.stringify(rep)]);
  return rep;
}

/** Allinea tutte le sedi configurate in Room: chiamata subito dopo ogni scrittura in Gestione del Personale (v0.99.21) e ogni ora. */
let inCorso = null;
export function allineaTutte() {
  if (inCorso) return inCorso;
  inCorso = (async () => {
    let n = 0;
    try { for (const s of await many('SELECT site_id FROM site_ext')) if (await allineaSede(s.site_id).catch((e) => { console.error('[room] allineamento sede', s.site_id, e.message); return false; })) n++; } finally { inCorso = null; }
    return n;
  })();
  return inCorso;
}

// ---------------------------------------------------------------- primo avvio: da Room a HR
const ALIAS = { ostetrica: 'Ostetrica/o', ostetrico: 'Ostetrica/o', 'tecnico di radiologia': 'Tecnico sanitario di radiologia medica', tsrm: 'Tecnico sanitario di radiologia medica',
  'tecnico di laboratorio': 'Tecnico sanitario di laboratorio biomedico', tslb: 'Tecnico sanitario di laboratorio biomedico', medico: 'Medico chirurgo' };
/** Professione e specializzazione di HR a partire da ciò che era scritto in Room (profilo del sanitario, specialità del medico). Pura. */
export function professioneDaRoom(riga) {
  const testo = String(riga.tipo === 'medico' ? (riga.disciplina || (riga.discipline || [])[0] || '') : (riga.profilo || '')).trim();
  if (!testo) return riga.tipo === 'medico' ? { profession: 'Medico chirurgo', specialty: null } : null;
  const esatta = professione(ALIAS[testo.toLowerCase()] || testo) || professione(testo.charAt(0).toUpperCase() + testo.slice(1).toLowerCase());
  if (esatta) return { profession: esatta.professione, specialty: null };
  const s = sceltaDa(testo);
  if (s.profession && s.profession !== ALTRO) return { profession: s.profession, specialty: s.specialty || null };
  return riga.tipo === 'medico' ? { profession: 'Medico chirurgo', specialty: null, daVerificare: testo } : { profession: ALTRO, specialty: testo };
}

/**
 * Una volta sola: porta in Gestione del Personale sede, categoria e professione di chi era stato inserito a mano nel personale delle
 * sedi di Room, così all'allineamento nessuno sparisce. Riempie SOLO i campi vuoti di HR; non crea persone. Ritorna il rapporto.
 */
export async function portaInHr() {
  if (!(await hrPronto())) return { saltato: 'Gestione del Personale non pronta' };
  if (await one(`SELECT 1 FROM public.app_settings WHERE key='room.personale_in_hr'`)) return { saltato: 'già fatto' };
  const persone = await many(`SELECT p.id, p.kind, p.site_id, p.last_name, p.first_name, x.staff_category, x.work_site_ids, l.resource_id AS ha_lp, l.profession AS lp_profession
      FROM public.people p LEFT JOIN contracts.person_ext x ON x.person_id=p.id LEFT JOIN contracts.lp_contracts l ON l.resource_id=p.id WHERE p.status IN ('ATTIVO','IMPEGNO')`);
  const byId = new Map(persone.map((p) => [p.id, p])); const byKey = new Map(persone.map((p) => [personKey(`${p.last_name} ${p.first_name}`), p]));
  const rep = { sedi: 0, categorie: 0, professioni_lp: 0, sedi_aggiunte: 0, non_agganciate: [], da_verificare: [] };
  for (const s of await many('SELECT site_id, data FROM site_ext')) {
    rep.sedi++;
    for (const r of (s.data?.personale || [])) {
      if (!r?.nome || !['medico', 'sanitario', 'accettazione'].includes(r.tipo)) continue;
      const p = (r.person_id != null && byId.get(Number(r.person_id))) || byKey.get(personKey(r.nome));
      if (!p) { rep.non_agganciate.push(`${r.nome} (sede ${s.site_id})`); continue; }
      const pr = r.tipo === 'accettazione' ? null : professioneDaRoom(r);
      if (pr?.daVerificare) rep.da_verificare.push(`${r.nome}: "${pr.daVerificare}" non è nell'elenco delle specialità`);
      await q('INSERT INTO contracts.person_ext (person_id) VALUES ($1) ON CONFLICT (person_id) DO NOTHING', [p.id]);
      if (DIPENDENTI.includes(p.kind)) {
        if (!p.staff_category) {
          await q(`UPDATE contracts.person_ext SET staff_category=$2, profession=$3, specialty=$4 WHERE person_id=$1 AND staff_category IS NULL`, [p.id, r.tipo === 'accettazione' ? 'ACCETTAZIONE' : 'SANITARIO', pr?.profession || null, pr?.specialty || null]);
          p.staff_category = 'x'; rep.categorie++;
        }
      } else if (PROFESSIONISTI.includes(p.kind) && pr && !p.lp_profession) {
        const disc = pr.profession === ALTRO ? pr.specialty : (pr.specialty || pr.profession);
        await q(`INSERT INTO contracts.lp_contracts (resource_id, profession, specialty, discipline) VALUES ($1,$2,$3,$4)
           ON CONFLICT (resource_id) DO UPDATE SET profession=EXCLUDED.profession, specialty=EXCLUDED.specialty, discipline=coalesce(contracts.lp_contracts.discipline, EXCLUDED.discipline) WHERE contracts.lp_contracts.profession IS NULL`,
        [p.id, pr.profession, pr.profession === ALTRO ? null : pr.specialty, disc]);
        p.lp_profession = pr.profession; rep.professioni_lp++;
      }
      if (Number(p.site_id) !== Number(s.site_id) && !(p.work_site_ids || []).includes(Number(s.site_id))) {
        await q(`UPDATE contracts.person_ext SET work_site_ids = array_append(work_site_ids, $2) WHERE person_id=$1 AND NOT ($2 = ANY(work_site_ids))`, [p.id, Number(s.site_id)]);
        p.work_site_ids = [...(p.work_site_ids || []), Number(s.site_id)]; rep.sedi_aggiunte++;
      }
    }
  }
  await q(`INSERT INTO public.app_settings (key, value) VALUES ('room.personale_in_hr', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify({ at: new Date().toISOString(), ...rep })]);
  await q(`INSERT INTO public.audit_log (action, module_key, entity, label, data) VALUES ('ROOM_PERSONALE_IN_HR', 'room', 'migration', 'Room Planning: personale di sede portato in Gestione del Personale', $1)`, [JSON.stringify(rep)]);
  // dopo il passaggio, tutte le sedi si allineano a HR
  for (const s of await many('SELECT site_id FROM site_ext')) await allineaSede(s.site_id).catch((e) => console.error('[room] allineamento sede', s.site_id, e.message));
  return rep;
}

/**
 * Dati fiscali della fattura dal contratto libero professionale della persona (v0.99.45): riga con tax_regime, pension_fund,
 * pension_percent, vat_percent, withholding_percent, oppure null (persona senza incarico LP, Gestione del Personale non ancora travasata).
 */
export async function fiscaleContratto(personId) {
  const pronto = await one(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='contracts' AND table_name='lp_contracts' AND column_name='pension_fund') AS ok`);
  if (!pronto?.ok) return null;
  return one('SELECT tax_regime, pension_fund, pension_percent, vat_percent, withholding_percent FROM contracts.lp_contracts WHERE resource_id=$1', [personId]);
}

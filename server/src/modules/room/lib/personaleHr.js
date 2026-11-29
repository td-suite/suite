// Personale di sede di Room Planning derivato da Gestione del Personale (richiesta del CEO del 29/11/2026): "i dipendenti devono
// derivare da gestione del personale; se imposto che un medico è in una sede, deve apparire nella correlata sezione di Room; NON
// dobbiamo replicare". Regole:
// - CHI è nella sede: persone attive con sede di appartenenza = sede, oppure sede fra le "sedi in cui opera" (contracts.person_ext
//   .work_site_ids), oppure sede di lavoro del contratto di lavoro (contracts.employments.work_site_id);
// - IN QUALE SEZIONE: dipendente con categoria Accettazione → Personale di accettazione; dipendente con categoria Personale sanitario
//   e libero professionista → dalla professione: aree L/SNT → Personale sanitario; ogni altra professione → Personale Medico,
//   Attività Specialistica. Un dipendente senza categoria non entra in Room;
// - COSA resta a Room: solo le sue impostazioni (orari e disponibilità, ambulatorio, attrezzature, durata della prestazione,
//   supporto, specialità usate per abbinare gli ambulatori). Nome, sezione, rapporto di lavoro e professione arrivano da HR;
// - chi è in Room ma non risulta più in HR per la sede NON viene tolto da solo (ha turni e pianificazioni): resta segnato fuoriHr
//   e si elimina a mano.
// L'allineamento gira all'apertura della sede e a ogni salvataggio; il primo avvio porta in HR ciò che era stato inserito in Room.
import { many, one, q } from '../db.js';
import { personKey } from './personale.js';
import { mutateStruttura } from './strutture.js';
import { professione, gruppoRoom, sceltaDa, ALTRO } from '../../contracts/lib/professioni.js';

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
  const base = { person_id: p.id, nome, contratto: dip ? 'dipendente' : 'lp', email: p.email || null };
  if (dip) {
    if (p.staff_category === 'ACCETTAZIONE') return { ...base, tipo: 'accettazione', profilo: null, specialita: null };
    if (p.staff_category !== 'SANITARIO') return null;
    const etichetta = p.profession === ALTRO ? p.specialty : p.profession;
    return { ...base, tipo: gruppoRoom(p.profession), profilo: etichetta || null, specialita: p.profession === ALTRO ? p.specialty : (p.specialty || p.profession || null) };
  }
  const prof = p.lp_profession || null;
  const etichetta = prof === ALTRO ? p.lp_discipline : prof;
  return { ...base, tipo: gruppoRoom(prof), profilo: etichetta || null, specialita: p.lp_specialty || p.lp_discipline || prof || null };
}

/** Persone che HR colloca nella sede, già tradotte in righe di Room */
export async function personaleDaHr(sedeId) {
  if (!(await hrPronto())) return null;   // Gestione del Personale non ancora travasata: Room resta com'è
  const rows = await many(`SELECT p.id, p.kind, p.last_name, p.first_name, p.email, x.staff_category, x.profession, x.specialty,
        l.profession AS lp_profession, l.specialty AS lp_specialty, l.discipline AS lp_discipline
      FROM public.people p LEFT JOIN contracts.person_ext x ON x.person_id = p.id
      LEFT JOIN contracts.lp_contracts l ON l.resource_id = p.id LEFT JOIN contracts.employments e ON e.resource_id = p.id
     WHERE p.status IN ('ATTIVO','IMPEGNO') AND (p.site_id = $1 OR $1 = ANY(coalesce(x.work_site_ids, '{}')) OR e.work_site_id = $1)
     ORDER BY p.last_name, p.first_name`, [Number(sedeId)]);
  return rows.map(rigaDaHr).filter(Boolean);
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
    set(r, 'person_id', h.person_id); set(r, 'nome', h.nome); set(r, 'tipo', h.tipo); set(r, 'daHr', true);
    // rapporto di lavoro: quello di HR; se in Room ce n'era già uno diverso resta (regola orari e disponibilità) e la differenza si segnala
    set(r, 'contrattoHr', h.contratto); if (!r.contratto) set(r, 'contratto', h.contratto); set(r, 'fuoriHr', null);
    if (h.email && !r.email) set(r, 'email', h.email);
    if (h.tipo === 'sanitario') set(r, 'profilo', h.profilo);
    set(r, 'specialitaHr', h.specialita);
    // la specialità di Room serve ad abbinare gli ambulatori: si propone da HR solo se in Room non c'è ancora nulla
    if (h.tipo === 'medico' && h.specialita && !r.disciplina && !(Array.isArray(r.discipline) && r.discipline.length)) { r.disciplina = h.specialita; r.discipline = [h.specialita]; cambiato = true; }
  }
  for (const r of out) if (!visti.has(r.id) && r.person_id != null && ['medico', 'sanitario', 'accettazione'].includes(r.tipo)) { set(r, 'fuoriHr', true); set(r, 'daHr', null); }
  return { personale: out, cambiato };
}

/** Allinea e salva il personale di una sede già configurata in Room. Ritorna true se è cambiato qualcosa. */
export async function allineaSede(sedeId, user = null) {
  const hr = await personaleDaHr(sedeId);
  if (!hr) return false;
  if (!(await one('SELECT 1 FROM site_ext WHERE site_id=$1', [Number(sedeId)]))) return false;
  return mutateStruttura(Number(sedeId), (d) => { const r = allinea(d.personale, hr); if (r.cambiato) d.personale = r.personale; return r.cambiato; }, user, 'personale allineato a Gestione del Personale');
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

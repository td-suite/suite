// Chi c'è dentro una lista di distribuzione. Una lista STATICA contiene contatti scelti; una DINAMICA è una regola letta al momento
// dell'uso, così chi entra o esce dall'anagrafica entra o esce dalla lista da solo:
//   { fonte: 'PERSONALE', tipi: ['DIPENDENTE','LP',…], sedi: [id sede, …] }   personale della Suite, anche per struttura in cui lavora
//   { fonte: 'CLIENTI', sedi_service: true }                                   Legal entity clienti (e le loro sedi service)
//   { fonte: 'CONTATTI', tipi: ['MEDICO','PAZIENTE',…] }                       contatti del widget per tipo
// Destinatario: { origine: 'CONTATTO' | 'PERSONALE' | 'CLIENTE', ref, tipo, nome, cognome, organizzazione, email, telefono, dettaglio }.
import { many as suiteMany, one as suiteOne } from '../../../db.js';
import { many } from '../db.js';

export const TIPI_PERSONALE = ['DIPENDENTE', 'LP', 'MEDICO', 'SANITARIO', 'DIRIGENTE'];
export const TIPI_CONTATTO = ['MEDICO', 'PAZIENTE', 'CLIENTE', 'IMPRESA', 'ALTRO'];
const esiste = async (rel) => Boolean((await suiteOne('SELECT to_regclass($1) AS r', [rel]))?.r);

/**
 * Strutture in cui lavora ogni persona: sede dell'anagrafica, sede di lavoro del contratto e della lettera d'impegno (Gestione del
 * Personale), sedi dei turni degli ultimi 180 giorni e dei prossimi (Room Planning). Ritorna il testo SQL di una CTE (person_id, site_id).
 */
async function sqlSediPersona() {
  const parti = ['SELECT p.id AS person_id, p.site_id FROM public.people p WHERE p.site_id IS NOT NULL'];
  if (await esiste('contracts.employments')) parti.push('SELECT e.resource_id, e.work_site_id FROM contracts.employments e WHERE e.work_site_id IS NOT NULL');
  if (await esiste('contracts.commitment_letters')) parti.push('SELECT c.resource_id, c.work_site_id FROM contracts.commitment_letters c WHERE c.work_site_id IS NOT NULL');
  if (await esiste('room.turni')) parti.push('SELECT t.prof_id, t.sede_id FROM room.turni t WHERE t.prof_id IS NOT NULL AND t.sede_id IS NOT NULL AND t.data >= current_date - 180');
  return parti.join(' UNION ');
}

/** Personale attivo della Suite con le strutture in cui lavora; filtri facoltativi per tipo e per struttura. */
export async function personale({ tipi = null, sedi = null } = {}) {
  const t = (tipi || []).filter((x) => TIPI_PERSONALE.includes(x)); const s = (sedi || []).map(Number).filter(Boolean);
  const rows = await suiteMany(`
    WITH ps AS (${await sqlSediPersona()}),
         per AS (SELECT ps.person_id, array_agg(DISTINCT ps.site_id) AS sedi, string_agg(DISTINCT si.name, ', ') AS sedi_nomi FROM ps JOIN public.sites si ON si.id = ps.site_id GROUP BY ps.person_id)
    SELECT p.id, p.kind, p.first_name, p.last_name, p.job_title, p.discipline, p.phone,
           lower(coalesce(nullif(p.email, ''), (SELECT u.email FROM public.users u WHERE u.person_id = p.id AND u.status = 'ACTIVE' ORDER BY u.id LIMIT 1))) AS email,
           coalesce(per.sedi, '{}') AS sedi, coalesce(per.sedi_nomi, '') AS sedi_nomi
      FROM public.people p LEFT JOIN per ON per.person_id = p.id
     WHERE p.status = 'ATTIVO' AND ($1::text[] IS NULL OR p.kind = ANY($1::text[])) AND ($2::int[] IS NULL OR per.sedi && $2::int[])
     ORDER BY p.last_name, p.first_name`, [t.length ? t : null, s.length ? s : null]);
  return rows.map((r) => ({ origine: 'PERSONALE', ref: Number(r.id), tipo: r.kind, nome: r.first_name, cognome: r.last_name, organizzazione: 'Toscana Diagnostica', email: r.email || null, telefono: r.phone || null,
    sedi: (r.sedi || []).map(Number), dettaglio: [r.kind === 'LP' ? 'libero professionista' : r.kind.toLowerCase(), r.job_title || r.discipline, r.sedi_nomi].filter(Boolean).join(' · ') }));
}

/** Legal entity clienti dell'anagrafica (e, a richiesta, le loro sedi service attive). */
export async function clienti({ sedi_service = false } = {}) {
  const orgs = await suiteMany(`SELECT o.id, o.name, lower(o.email) AS email, o.phone FROM public.organizations o WHERE o.kind = 'CLIENTE' AND coalesce(o.email, '') <> '' ORDER BY o.name`).catch(() => []);
  const out = orgs.map((o) => ({ origine: 'CLIENTE', ref: `O${o.id}`, tipo: 'CLIENTE', nome: o.name, cognome: null, organizzazione: o.name, email: o.email, telefono: o.phone || null, dettaglio: 'Legal entity cliente' }));
  if (sedi_service) for (const s of await suiteMany(`SELECT s.id, s.name, lower(s.email) AS email, s.phone, o.name AS org FROM public.sites s LEFT JOIN public.organizations o ON o.id = s.organization_id WHERE s.active AND s.kind = 'SERVICE' AND coalesce(s.email, '') <> '' ORDER BY s.name`).catch(() => []))
    out.push({ origine: 'CLIENTE', ref: `S${s.id}`, tipo: 'CLIENTE', nome: s.name, cognome: null, organizzazione: s.org || s.name, email: s.email, telefono: s.phone || null, dettaglio: 'sede service' });
  return out;
}

const daContatto = (c) => ({ origine: 'CONTATTO', ref: Number(c.id), tipo: c.tipo, nome: c.nome, cognome: c.cognome, organizzazione: c.organizzazione, email: c.email, telefono: c.telefono, dettaglio: [c.tipo.toLowerCase(), c.organizzazione, `fonte ${c.fonte}`].filter(Boolean).join(' · ') });
export async function contattiPerTipo(tipi = null) {
  const t = (tipi || []).filter((x) => TIPI_CONTATTO.includes(x));
  return (await many(`SELECT * FROM contatti WHERE attivo AND ($1::text[] IS NULL OR tipo = ANY($1::text[])) ORDER BY cognome NULLS LAST, nome`, [t.length ? t : null])).map(daContatto);
}

/** Destinatari di una lista (riga della tabella liste). */
export async function destinatariLista(lista) {
  if (lista.tipo === 'STATICA') return (await many(`SELECT c.* FROM lista_contatti lc JOIN contatti c ON c.id = lc.contatto_id AND c.attivo WHERE lc.lista_id = $1 ORDER BY c.cognome NULLS LAST, c.nome`, [lista.id])).map(daContatto);
  const r = lista.regola || {};
  if (r.fonte === 'PERSONALE') return personale(r);
  if (r.fonte === 'CLIENTI') return clienti(r);
  if (r.fonte === 'CONTATTI') return contattiPerTipo(r.tipi);
  return [];
}
/** Destinatari di più liste, senza ripetere la stessa persona (stessa origine e stesso riferimento). */
export async function destinatariListe(ids) {
  const liste = await many('SELECT * FROM liste WHERE id = ANY($1::int[]) AND attiva', [ids.map(Number)]);
  const out = new Map();
  for (const l of liste) for (const d of await destinatariLista(l)) { const k = `${d.origine}:${d.ref}`; if (!out.has(k)) out.set(k, { ...d, lista: l.nome }); }
  return [...out.values()];
}

/** Descrizione leggibile della regola di una lista dinamica. */
export async function descriviRegola(r = {}) {
  if (r.fonte === 'PERSONALE') {
    const sedi = (r.sedi || []).length ? (await suiteMany('SELECT name FROM public.sites WHERE id = ANY($1::int[]) ORDER BY name', [r.sedi.map(Number)])).map((x) => x.name) : [];
    return `Personale attivo${(r.tipi || []).length ? `: ${r.tipi.map((t) => ({ DIPENDENTE: 'dipendenti', LP: 'liberi professionisti', MEDICO: 'medici', SANITARIO: 'sanitari', DIRIGENTE: 'dirigenti' }[t] || t)).join(', ')}` : ' di ogni tipo'}${sedi.length ? ` che lavora in ${sedi.join(', ')}` : ', tutte le strutture'}`;
  }
  if (r.fonte === 'CLIENTI') return `Legal entity clienti${r.sedi_service ? ' e sedi service attive' : ''}`;
  if (r.fonte === 'CONTATTI') return `Contatti${(r.tipi || []).length ? ` di tipo ${r.tipi.map((t) => t.toLowerCase()).join(', ')}` : ' di ogni tipo'}`;
  return 'Regola non impostata';
}

// ---------------------------------------------------------------- per il widget Circolari
/** Liste messe a disposizione di Circolari, con i destinatari che hanno un'email (stessa forma delle liste di Circolari). */
export async function listePerCircolari() {
  const liste = await many('SELECT * FROM liste WHERE attiva AND per_circolari ORDER BY lower(nome)');
  const out = [];
  for (const l of liste) {
    const visti = new Set(); const dest = [];
    for (const d of await destinatariLista(l)) { const e = String(d.email || '').toLowerCase(); if (!e || visti.has(e)) continue; visti.add(e); dest.push({ email: e, nome: [d.nome, d.cognome].filter(Boolean).join(' '), organizzazione: d.organizzazione || '', perche: d.dettaglio || '' }); }
    out.push({ id: l.id, nome: l.nome, descrizione: l.descrizione || (l.tipo === 'DINAMICA' ? await descriviRegola(l.regola) : ''), destinatari: dest });
  }
  return out;
}

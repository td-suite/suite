// Funzioni di una persona (v0.99.35): una persona, più funzioni, ciascuna con la propria mail e il proprio accesso.
// La funzione principale è la persona stessa (people.email, people.function_label); le altre stanno in person_functions.
// unisciPersone porta una seconda scheda della stessa persona dentro la prima: la mail della seconda diventa una funzione, il suo
// utente resta com'è (stessa mail, stesse autorizzazioni) ma punta alla persona tenuta.
import { one, many, q, tx } from '../db.js';
import { bad, notFound } from './util.js';

const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');

/** Funzioni della persona con i loro accessi: la principale per prima. */
export async function funzioniDi(personId) {
  const p = await one('SELECT id, email, function_label, job_title, site_id FROM people WHERE id=$1', [personId]);
  if (!p) return [];
  const utenti = await many(`SELECT id, email, status, function_id, is_external, last_login_at FROM users WHERE person_id=$1 ORDER BY id`, [personId]);
  const acc = (u) => (u ? { user_id: u.id, email: u.email, status: u.status, last_login_at: u.last_login_at } : null);
  const extra = await many(`SELECT f.id, f.label, f.email, f.site_id, s.name AS site_name FROM person_functions f LEFT JOIN sites s ON s.id=f.site_id WHERE f.person_id=$1 ORDER BY f.id`, [personId]);
  const principale = utenti.find((u) => u.function_id == null && p.email && u.email.toLowerCase() === p.email.toLowerCase()) || utenti.find((u) => u.function_id == null);
  return [{ id: null, principale: true, label: p.function_label || p.job_title || 'Funzione principale', email: p.email, site_id: p.site_id, accesso: acc(principale) },
    ...extra.map((f) => ({ ...f, principale: false, accesso: acc(utenti.find((u) => u.function_id === f.id)) }))];
}

async function emailLibera(email, { exceptPerson = null } = {}) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw bad('Email della funzione non valida');
  const p = await one('SELECT id, last_name, first_name FROM people WHERE lower(email)=$1 AND ($2::int IS NULL OR id<>$2)', [e, exceptPerson]);
  if (p) throw bad(`Questa email è già della persona ${p.last_name} ${p.first_name}: se è la stessa persona usa "Unisci con un'altra scheda"`);
  if (await one('SELECT 1 FROM person_functions WHERE lower(email)=$1', [e])) throw bad('Questa email è già di un\'altra funzione');
  const u = await one('SELECT id, person_id FROM users WHERE lower(email)=$1', [e]);
  if (u && u.person_id !== exceptPerson) throw bad('Esiste già un utente con questa email, collegato a un\'altra persona');
  return e;
}

export async function aggiungiFunzione(personId, { label, email, site_id = null }, actor = null) {
  const p = await one('SELECT id, email FROM people WHERE id=$1', [personId]);
  if (!p) throw notFound('Persona non trovata');
  const l = String(label || '').trim();
  if (l.length < 2) throw bad('Indica il nome della funzione');
  if (p.email && p.email.toLowerCase() === String(email || '').trim().toLowerCase()) throw bad('È la mail della funzione principale: per la seconda funzione serve una mail diversa');
  const e = await emailLibera(email, { exceptPerson: personId });
  const f = await one(`INSERT INTO person_functions (person_id, label, email, site_id, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`, [personId, l.slice(0, 120), e, site_id || null, actor?.id || null]);
  await q('UPDATE users SET function_id=$2 WHERE person_id=$1 AND lower(email)=$3 AND function_id IS NULL', [personId, f.id, e]);
  return f;
}

export async function togliFunzione(personId, functionId) {
  const f = await one('SELECT * FROM person_functions WHERE id=$1 AND person_id=$2', [functionId, personId]);
  if (!f) throw notFound('Funzione non trovata');
  const u = await one(`SELECT id, email FROM users WHERE function_id=$1 AND status <> 'DISABLED'`, [f.id]);
  if (u) throw bad(`La funzione ha un accesso attivo (${u.email}): disattivalo in Amministrazione > Utenti, poi togli la funzione`);
  await q('DELETE FROM person_functions WHERE id=$1', [f.id]);
  return f;
}

/** Persona a cui appartiene un'email: la principale o quella di una sua funzione. Ritorna { person, function_id } o null. */
export async function personaDaEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  const p = await one('SELECT id, first_name, last_name, site_id, organization_id FROM people WHERE lower(email)=$1 ORDER BY id LIMIT 1', [e]);
  if (p) return { person: p, function_id: null };
  const f = await one(`SELECT f.id AS function_id, p.id, p.first_name, p.last_name, coalesce(f.site_id, p.site_id) AS site_id, p.organization_id FROM person_functions f JOIN people p ON p.id=f.person_id WHERE lower(f.email)=$1`, [e]);
  return f ? { person: { id: f.id, first_name: f.first_name, last_name: f.last_name, site_id: f.site_id, organization_id: f.organization_id }, function_id: f.function_id } : null;
}

/**
 * Unisce la scheda `fromId` nella scheda `keepId` (stessa persona censita due volte, una per funzione). dry: solo anteprima.
 * - la mail della scheda assorbita diventa una funzione della persona tenuta (label), con il suo utente;
 * - tutti i riferimenti con vincolo di database verso la scheda assorbita passano alla persona tenuta;
 * - il personale di sede di Room agganciato alla scheda assorbita passa alla persona tenuta;
 * - i campi vuoti della scheda tenuta si completano, la scheda assorbita viene eliminata.
 * Se un riferimento non si può spostare (stessa riga già presente per la persona tenuta) tutto viene annullato e l'errore dice dove.
 */
export async function unisciPersone(keepId, fromId, { label, label_keep = null, dry = false, nomi_diversi_ok = false } = {}, actor = null) {
  if (keepId === fromId) throw bad('Scegli due schede diverse');
  const [k, f] = [await one('SELECT * FROM people WHERE id=$1', [keepId]), await one('SELECT * FROM people WHERE id=$1', [fromId])];
  if (!k || !f) throw notFound('Persona non trovata');
  const stessoNome = norm(`${k.last_name} ${k.first_name}`) === norm(`${f.last_name} ${f.first_name}`);
  if (!stessoNome && !nomi_diversi_ok) throw bad(`I nomi sono diversi (${k.last_name} ${k.first_name} e ${f.last_name} ${f.first_name}): conferma che è la stessa persona`);
  if (k.tax_code && f.tax_code && k.tax_code.toUpperCase() !== f.tax_code.toUpperCase()) throw bad('Codici fiscali diversi: non sono la stessa persona');
  const stessaMail = Boolean(k.email && f.email && k.email.toLowerCase() === f.email.toLowerCase());
  const serveFunzione = Boolean(f.email) && !stessaMail && Boolean(k.email);
  if (serveFunzione && String(label || '').trim().length < 2) throw bad('Indica il nome della funzione della scheda che viene assorbita (es. Accettazione)');
  const fks = await many(`SELECT tc.table_schema AS s, tc.table_name AS t, kcu.column_name AS c FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON kcu.constraint_name=tc.constraint_name AND kcu.constraint_schema=tc.constraint_schema
      JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=tc.constraint_name AND ccu.constraint_schema=tc.constraint_schema
     WHERE tc.constraint_type='FOREIGN KEY' AND ccu.table_schema='public' AND ccu.table_name='people' AND ccu.column_name='id'
     ORDER BY 1, 2, 3`);
  const id = (x) => `"${String(x).replace(/"/g, '""')}"`;
  const utenti = await many('SELECT id, email, status FROM users WHERE person_id=$1 ORDER BY id', [fromId]);
  const haRoom = Boolean((await one(`SELECT to_regclass('room.site_ext') AS r`))?.r);
  const rif = [];
  for (const x of fks) { if (x.s === 'public' && x.t === 'users' && x.c === 'person_id') continue;   // gli accessi sono elencati a parte
    const n = (await one(`SELECT count(*)::int AS n FROM ${id(x.s)}.${id(x.t)} WHERE ${id(x.c)}=$1`, [fromId])).n; if (n) rif.push({ tabella: `${x.s}.${x.t}`, colonna: x.c, righe: n }); }
  const sediRoom = haRoom ? (await many(`SELECT site_id FROM room.site_ext WHERE data->'personale' @> $1::jsonb`, [JSON.stringify([{ person_id: fromId }])])).map((r) => r.site_id) : [];
  const anteprima = { tenuta: { id: k.id, nome: `${k.last_name} ${k.first_name}`, email: k.email }, assorbita: { id: f.id, nome: `${f.last_name} ${f.first_name}`, email: f.email }, stesso_nome: stessoNome,
    nuova_funzione: serveFunzione ? { label: String(label || '').trim(), email: f.email } : null, utenti_spostati: utenti, riferimenti: rif, sedi_room: sediRoom };
  if (dry) return { dry: true, ...anteprima };
  await tx(async (c) => {
    let funzione = null;
    if (serveFunzione) funzione = (await c.query(`INSERT INTO person_functions (person_id, label, email, site_id, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [keepId, String(label).trim().slice(0, 120), f.email.toLowerCase(), f.site_id !== k.site_id ? f.site_id : null, actor?.id || null])).rows[0].id;
    if (label_keep && String(label_keep).trim()) await c.query('UPDATE people SET function_label=$2 WHERE id=$1', [keepId, String(label_keep).trim().slice(0, 120)]);
    // la mail principale va liberata prima: la scheda assorbita la cede alla funzione
    if (!k.email && f.email) { await c.query('UPDATE people SET email=NULL WHERE id=$1', [fromId]); await c.query('UPDATE people SET email=$2 WHERE id=$1', [keepId, f.email]); }
    for (const u of utenti) await c.query('UPDATE users SET person_id=$2, function_id=CASE WHEN lower(email)=lower($3) THEN $4::int ELSE function_id END WHERE id=$1', [u.id, keepId, f.email || '', funzione]);
    for (const x of fks) {
      if (x.s === 'public' && x.t === 'users' && x.c === 'person_id') continue;
      if (x.s === 'public' && x.t === 'person_functions') { await c.query('UPDATE person_functions SET person_id=$2 WHERE person_id=$1', [fromId, keepId]); continue; }
      await c.query('SAVEPOINT rif');
      try { await c.query(`UPDATE ${id(x.s)}.${id(x.t)} SET ${id(x.c)}=$2 WHERE ${id(x.c)}=$1`, [fromId, keepId]); await c.query('RELEASE SAVEPOINT rif'); }
      catch (e) { throw bad(`Non posso unire: in ${x.s}.${x.t} (${x.c}) la persona tenuta ha già le stesse righe della scheda da assorbire. Nulla è stato modificato. Dettaglio: ${String(e.message).slice(0, 160)}`); }
    }
    for (const sid of sediRoom) {
      const row = (await c.query('SELECT data, version FROM room.site_ext WHERE site_id=$1 FOR UPDATE', [sid])).rows[0];
      const pers = row.data.personale || [];
      if (pers.some((r) => Number(r.person_id) === keepId)) throw bad(`Non posso unire: nella sede ${sid} di Room Planning sono presenti entrambe le schede. Elimina lì una delle due righe e riprova. Nulla è stato modificato.`);
      for (const r of pers) if (Number(r.person_id) === fromId) r.person_id = keepId;
      await c.query('UPDATE room.site_ext SET data=$2, version=version+1, updated_at=now() WHERE site_id=$1', [sid, JSON.stringify(row.data)]);
    }
    await c.query(`UPDATE people k SET tax_code=coalesce(k.tax_code,d.tax_code), phone=coalesce(k.phone,d.phone), phone_office=coalesce(k.phone_office,d.phone_office), phone_ext=coalesce(k.phone_ext,d.phone_ext),
        area=coalesce(k.area,d.area), job_title=coalesce(k.job_title,d.job_title), discipline=coalesce(k.discipline,d.discipline), site_id=coalesce(k.site_id,d.site_id), organization_id=coalesce(k.organization_id,d.organization_id),
        manager_person_id=coalesce(k.manager_person_id,d.manager_person_id), title=coalesce(k.title,d.title), updated_at=now() FROM people d WHERE k.id=$1 AND d.id=$2`, [keepId, fromId]);
    await c.query('DELETE FROM people WHERE id=$1', [fromId]);
  });
  return { dry: false, ...anteprima };
}

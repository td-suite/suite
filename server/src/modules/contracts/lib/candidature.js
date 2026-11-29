// CV Box: funzioni, responsabili della valutazione, notifiche e punto zero (richiesta del CEO del 29/11/2026, migrazione 029).
// Regole:
// - ogni CV ha una FUNZIONE (cv_box.funzione_id). La propone la sintesi automatica, altrimenti la si ricava dal ruolo del candidato
//   (funzioni "per professione": infermieri, medici) e dall'area di destinazione (cv_funzione_aree); HR la corregge dal CV Box;
// - i responsabili della funzione (cv_funzione_valutatori, utenti della Suite) ricevono la notifica della candidatura, nella Suite e
//   per email, UNA volta sola per candidatura (cv_notifiche), e la valutano (cv_valutazioni: esito, voto, note);
// - a valutazione completata vengono avvisati i destinatari dell'esito (impostazione cv_esito_destinatari: CEO e HR Manager);
// - un CV senza funzione non ha responsabili: viene segnalato ai destinatari dell'esito perché lo smistino;
// - PUNTO ZERO: un solo messaggio per responsabile con tutte le candidature aperte della sua funzione che non ha ancora valutato.
// Perimetro di lettura: un responsabile vede SOLO i CV delle proprie funzioni (anagrafica del candidato, ruolo, sintesi, file del CV,
// la propria valutazione e, dopo averla completata, quelle dei colleghi). Mai le note dal colloquio, mai il resto del modulo.
import { one, many, q } from '../db.js';
import { getSetting } from './util.js';
import { config as suite } from '../../../config.js';
import { sendMail, layout } from '../../../lib/mailer.js';
import { notify } from '../../../lib/community.js';

const KEY = 'contracts';
export const ESITI = { COLLOQUIO: 'Da incontrare', IN_EVIDENZA: 'Da tenere in evidenza', NON_IN_LINEA: 'Non in linea' };
export const APERTI = ['NUOVO', 'IN_VALUTAZIONE', 'COLLOQUIO', 'IN_ATTESA'];   // stati in cui una candidatura si valuta ancora
const LINK = '/contracts/scouting/valutazioni';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nomeCv = (c) => [c.last_name, c.first_name].filter(Boolean).join(' ') || c.filename || `CV n. ${c.id}`;
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------------------------------------------------------------- funzioni e responsabili
export async function funzioni({ soloAttive = false } = {}) {
  const fs = await many(`SELECT id, name, sort_order, active, per_professione, parole FROM cv_funzioni ${soloAttive ? 'WHERE active' : ''} ORDER BY sort_order, name`);
  const vs = await many(`SELECT v.funzione_id, u.id, u.full_name, u.email, u.status, g.profile
      FROM cv_funzione_valutatori v JOIN public.users u ON u.id = v.suite_user_id
      LEFT JOIN public.grants g ON g.user_id = u.id AND g.module_key = '${KEY}' AND NOT g.proposed ORDER BY u.full_name`);
  const as = await many('SELECT m.funzione_id, a.id, a.name FROM cv_funzione_aree m JOIN areas a ON a.id = m.area_id ORDER BY a.sort_order, a.name');
  return fs.map((f) => ({ ...f, valutatori: vs.filter((v) => v.funzione_id === f.id).map(({ funzione_id, ...v }) => v), aree: as.filter((a) => a.funzione_id === f.id).map(({ funzione_id, ...a }) => a) }));
}

/** Id delle funzioni di cui l'utente della Suite è responsabile */
export async function funzioniDi(suiteUserId) {
  if (!suiteUserId) return [];
  return (await many('SELECT v.funzione_id FROM cv_funzione_valutatori v JOIN cv_funzioni f ON f.id = v.funzione_id AND f.active WHERE v.suite_user_id = $1', [suiteUserId])).map((r) => r.funzione_id);
}
export const eValutatore = async (suiteUserId) => (await funzioniDi(suiteUserId)).length > 0;

export async function destinatariEsito() {
  const raw = String((await getSetting('cv_esito_destinatari', '')) || '');
  const ids = raw.split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0);
  if (!ids.length) return [];
  return many(`SELECT id, full_name, email FROM public.users WHERE id = ANY($1::int[]) AND status = 'ACTIVE' ORDER BY full_name`, [ids]);
}

// ---------------------------------------------------------------- funzione di un CV
const trova = (testo, parole) => String(parole || '').split(',').map((p) => norm(p).trim()).filter(Boolean)
  .some((p) => new RegExp(`(^|[^a-z])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(testo));

/** Funzione proposta per un CV: nome indicato dalla sintesi automatica, poi professione nel ruolo, poi area, poi parole nel ruolo. Pura. */
export function proponiFunzione({ role_target, summary, area_id, suggerita }, fs, areaMap = {}) {
  const attive = fs.filter((f) => f.active !== false);
  if (suggerita) { const f = attive.find((x) => norm(x.name) === norm(suggerita)); if (f) return f.id; }
  const ruolo = norm(role_target);
  const testo = ruolo || norm(summary).slice(0, 400);   // senza ruolo si guarda l'inizio della sintesi
  if (testo) { const f = attive.find((x) => x.per_professione && trova(testo, x.parole)); if (f) return f.id; }
  if (area_id && areaMap[area_id] && attive.some((x) => x.id === areaMap[area_id])) return areaMap[area_id];
  if (testo) { const f = attive.find((x) => !x.per_professione && trova(testo, x.parole)); if (f) return f.id; }
  return null;
}

async function mappaAree() { return Object.fromEntries((await many('SELECT area_id, funzione_id FROM cv_funzione_aree')).map((r) => [r.area_id, r.funzione_id])); }

/** Assegna la funzione a un CV che non l'ha (non tocca una funzione già scelta). Ritorna l'id della funzione o null. */
export async function assegnaFunzione(cvId, { suggerita = null } = {}) {
  const c = await one('SELECT id, role_target, summary, area_id, funzione_id FROM cv_box WHERE id=$1', [cvId]);
  if (!c) return null;
  if (c.funzione_id) return c.funzione_id;
  const id = proponiFunzione({ ...c, suggerita }, await many('SELECT id, name, active, per_professione, parole FROM cv_funzioni ORDER BY sort_order'), await mappaAree());
  if (id) await q('UPDATE cv_box SET funzione_id=$2 WHERE id=$1 AND funzione_id IS NULL', [cvId, id]);
  return id;
}

/** Tutti i CV senza funzione (all'avvio e prima del punto zero): quanti ne ha classificati e quanti restano da smistare a mano */
export async function classificaSenzaFunzione() {
  const cvs = await many('SELECT id FROM cv_box WHERE funzione_id IS NULL ORDER BY id');
  let assegnati = 0;
  for (const c of cvs) if (await assegnaFunzione(c.id)) assegnati++;
  return { esaminati: cvs.length, assegnati, senza_funzione: cvs.length - assegnati };
}

// ---------------------------------------------------------------- invio
async function recapita(utenti, { titolo, corpo, righeHtml, ref, link = LINK }) {
  const ids = utenti.map((u) => u.id);
  if (!ids.length) return 0;
  await notify(ids, { kind: 'INFO', module_key: KEY, title: titolo, body: corpo, link });
  const conMail = await many(`SELECT id, email FROM public.users WHERE id = ANY($1::int[]) AND status='ACTIVE' AND notify_email AND email IS NOT NULL`, [ids]);
  const html = layout('CV Box', `<p><b>${esc(titolo)}</b></p>${righeHtml || (corpo ? `<p>${esc(corpo)}</p>` : '')}<p><a href="${suite.baseUrl}${link}">Apri le candidature nella Suite</a></p><p style="color:#667;font-size:12px">Dati personali dei candidati: uso interno, non inoltrare.</p>`);
  // v0.99.26 (CEO): le email partono dalla casella di selezione (recruitment@). Se Microsoft rifiuta l'invio da quella casella
  // (manca il permesso Mail.Send sulla casella) il messaggio parte comunque dalla casella della Suite e l'errore resta in impostazione
  const mittente = await mittenteCv();
  for (const u of conMail) {
    try {
      let out = await sendMail({ from: mittente, to: u.email, subject: `CV Box: ${titolo}`, html, ref });
      if (out && out.ok === false && !out.skipped && mittente) {
        await q(`INSERT INTO app_settings (key, value) VALUES ('cv_mittente_errore', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [`${new Date().toISOString()} · invio da ${mittente} rifiutato: ${String(out.error || '').slice(0, 300)}`]);
        out = await sendMail({ to: u.email, subject: `CV Box: ${titolo}`, html, ref });
      } else if (out?.ok && mittente) await q(`DELETE FROM app_settings WHERE key='cv_mittente_errore'`);
    } catch (e) { console.error('[cv:mail]', e.message); }
  }
  return ids.length;
}

/** Casella da cui partono le notifiche del CV Box: quella di selezione (impostazione cv_inbox, predefinita recruitment@) */
export async function mittenteCv() { return String((await getSetting('cv_inbox', 'recruitment@toscanadiagnostica.it')) || '').trim() || null; }

const elencoHtml = (cvs) => `<ul>${cvs.map((c) => `<li><b>${esc(nomeCv(c))}</b>${c.role_target ? ` · ${esc(c.role_target)}` : ''}${c.funzione_name ? ` <span style="color:#667">(${esc(c.funzione_name)})</span>` : ''}</li>`).join('')}</ul>`;

/**
 * Notifica delle candidature ai responsabili della loro funzione: un messaggio per responsabile con le sole candidature che non gli
 * sono già state notificate (o tutte, con "ripeti"). I CV senza funzione o con una funzione senza responsabili vanno ai destinatari
 * dell'esito perché li smistino. Ritorna il riepilogo dell'invio.
 */
export async function notificaCandidature(cvIds, { motivo = 'ARRIVO', ripeti = false, escludi = [] } = {}) {
  const ids = [...new Set((cvIds || []).map(Number).filter(Number.isInteger))];
  const out = { candidature: ids.length, responsabili: [], da_smistare: 0 };
  if (!ids.length) return out;
  const cvs = await many(`SELECT c.id, c.last_name, c.first_name, c.filename, c.role_target, c.funzione_id, f.name AS funzione_name
      FROM cv_box c LEFT JOIN cv_funzioni f ON f.id = c.funzione_id AND f.active WHERE c.id = ANY($1::int[]) ORDER BY c.received_at, c.id`, [ids]);
  const vals = await many(`SELECT v.funzione_id, u.id, u.full_name FROM cv_funzione_valutatori v JOIN public.users u ON u.id = v.suite_user_id AND u.status = 'ACTIVE'`);
  const gia = new Set(ripeti ? [] : (await many('SELECT cv_id, suite_user_id FROM cv_notifiche WHERE cv_id = ANY($1::int[])', [ids])).map((r) => `${r.cv_id}:${r.suite_user_id}`));
  const perUtente = new Map();   // id utente → { utente, cvs }
  const orfani = [];
  for (const c of cvs) {
    const resp = c.funzione_name ? vals.filter((v) => v.funzione_id === c.funzione_id) : [];
    if (!resp.length) { orfani.push(c); continue; }
    for (const u of resp) {
      if (escludi.includes(u.id) || gia.has(`${c.id}:${u.id}`)) continue;
      if (!perUtente.has(u.id)) perUtente.set(u.id, { utente: u, cvs: [] });
      perUtente.get(u.id).cvs.push(c);
    }
  }
  for (const { utente, cvs: miei } of perUtente.values()) {
    const uno = miei.length === 1;
    const titolo = motivo === 'PUNTO_ZERO' ? `${miei.length} candidatur${uno ? 'a' : 'e'} da valutare (punto zero)`
      : uno ? `Nuova candidatura da valutare: ${nomeCv(miei[0])}` : `${miei.length} nuove candidature da valutare`;
    const corpo = uno ? [miei[0].role_target, miei[0].funzione_name].filter(Boolean).join(' · ') : miei.map(nomeCv).slice(0, 8).join(', ') + (miei.length > 8 ? '…' : '');
    await recapita([utente], { titolo, corpo, righeHtml: elencoHtml(miei), ref: `cv:${motivo.toLowerCase()}:${utente.id}:${miei[0].id}`, link: uno ? `${LINK}?cv=${miei[0].id}` : LINK });
    for (const c of miei) await q(`INSERT INTO cv_notifiche (cv_id, suite_user_id, motivo) VALUES ($1,$2,$3) ON CONFLICT (cv_id, suite_user_id) DO UPDATE SET motivo=EXCLUDED.motivo, sent_at=now()`, [c.id, utente.id, motivo]);
    out.responsabili.push({ id: utente.id, nome: utente.full_name, candidature: miei.length });
  }
  if (orfani.length) {
    const dest = (await destinatariEsito()).filter((u) => !escludi.includes(u.id));
    const nuovi = [];
    for (const c of orfani) if (ripeti || dest.some((u) => !gia.has(`${c.id}:${u.id}`))) nuovi.push(c);
    if (nuovi.length && dest.length) {
      await recapita(dest, { titolo: `${nuovi.length} candidatur${nuovi.length === 1 ? 'a' : 'e'} senza funzione: da smistare`, corpo: nuovi.map(nomeCv).slice(0, 8).join(', '),
        righeHtml: `${elencoHtml(nuovi)}<p>Scegli la funzione nel CV Box: i responsabili vengono avvisati subito.</p>`, ref: `cv:smistare:${nuovi[0].id}`, link: '/contracts/scouting/cv' });
      for (const c of nuovi) for (const u of dest) await q(`INSERT INTO cv_notifiche (cv_id, suite_user_id, motivo) VALUES ($1,$2,'SMISTAMENTO') ON CONFLICT DO NOTHING`, [c.id, u.id]);
    }
    out.da_smistare = nuovi.length;
  }
  return out;
}

/** Punto zero: anteprima (chi riceve cosa) o invio. Riguarda le candidature aperte che il responsabile non ha ancora valutato. */
export async function puntoZero({ invia = false } = {}) {
  const classificati = await classificaSenzaFunzione();
  const righe = await many(`SELECT c.id, c.funzione_id, f.name AS funzione_name, v.suite_user_id, u.full_name
      FROM cv_box c JOIN cv_funzioni f ON f.id = c.funzione_id AND f.active
      JOIN cv_funzione_valutatori v ON v.funzione_id = f.id JOIN public.users u ON u.id = v.suite_user_id AND u.status = 'ACTIVE'
     WHERE c.status = ANY($1::text[])
       AND NOT EXISTS (SELECT 1 FROM cv_valutazioni x WHERE x.cv_id = c.id AND x.suite_user_id = v.suite_user_id AND x.completata_il IS NOT NULL)
     ORDER BY u.full_name, c.id`, [APERTI]);
  const senza = await many(`SELECT c.id, c.last_name, c.first_name, c.filename, c.role_target FROM cv_box c LEFT JOIN cv_funzioni f ON f.id = c.funzione_id AND f.active
     WHERE c.status = ANY($1::text[]) AND (f.id IS NULL OR NOT EXISTS (SELECT 1 FROM cv_funzione_valutatori v JOIN public.users u ON u.id = v.suite_user_id AND u.status='ACTIVE' WHERE v.funzione_id = f.id)) ORDER BY c.id`, [APERTI]);
  const per = new Map();
  for (const r of righe) { if (!per.has(r.suite_user_id)) per.set(r.suite_user_id, { id: r.suite_user_id, nome: r.full_name, candidature: 0, funzioni: new Set() }); const x = per.get(r.suite_user_id); x.candidature++; x.funzioni.add(r.funzione_name); }
  const anteprima = { classificati, responsabili: [...per.values()].map((x) => ({ ...x, funzioni: [...x.funzioni] })), senza_funzione: senza.map((c) => ({ id: c.id, nome: nomeCv(c), ruolo: c.role_target })),
    candidature: new Set(righe.map((r) => r.id)).size, ultimo_invio: await getSetting('cv_punto_zero_il', null), mittente: await mittenteCv(), mittente_errore: await getSetting('cv_mittente_errore', null) };
  if (!invia) return anteprima;
  const esito = await notificaCandidature([...new Set([...righe.map((r) => r.id), ...senza.map((c) => c.id)])], { motivo: 'PUNTO_ZERO', ripeti: true });
  await q(`INSERT INTO app_settings (key, value) VALUES ('cv_punto_zero_il', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [new Date().toISOString()]);
  return { ...anteprima, inviato: true, esito, mittente_errore: await getSetting('cv_mittente_errore', null) };
}

// ---------------------------------------------------------------- valutazioni
const COLS_VAL = `c.id, c.last_name, c.first_name, c.email, c.phone, c.role_target, c.summary, c.rating AS rating_automatico, c.status, c.source, c.filename, c.mime, c.size,
  c.received_at, c.funzione_id, f.name AS funzione_name, a.name AS area_name`;

/** Candidature nel perimetro del responsabile, con la sua valutazione e (se l'ha completata) quelle dei colleghi */
export async function candidatureDi(suiteUserId, { tutte = false } = {}) {
  const mie = await funzioniDi(suiteUserId);
  if (!mie.length) return { funzioni: [], candidature: [] };
  const cvs = await many(`SELECT ${COLS_VAL} FROM cv_box c JOIN cv_funzioni f ON f.id = c.funzione_id LEFT JOIN areas a ON a.id = c.area_id
     WHERE c.funzione_id = ANY($1::int[]) ${tutte ? '' : 'AND c.status = ANY($2::text[])'} ORDER BY c.received_at DESC, c.id DESC`, tutte ? [mie] : [mie, APERTI]);
  const vals = cvs.length ? await valutazioniDi(cvs.map((c) => c.id)) : [];
  const fs = await many('SELECT id, name FROM cv_funzioni WHERE id = ANY($1::int[]) ORDER BY sort_order', [mie]);
  return { funzioni: fs, candidature: cvs.map((c) => vistaPer(c, vals.filter((v) => v.cv_id === c.id), suiteUserId)) };
}

export async function valutazioniDi(cvIds) {
  return many(`SELECT x.cv_id, x.suite_user_id, u.full_name, x.esito, x.rating, x.note, x.completata_il, x.updated_at
      FROM cv_valutazioni x JOIN public.users u ON u.id = x.suite_user_id WHERE x.cv_id = ANY($1::int[]) ORDER BY x.completata_il NULLS LAST, u.full_name`, [cvIds]);
}

function vistaPer(c, vals, suiteUserId) {
  const mia = vals.find((v) => v.suite_user_id === suiteUserId) || null;
  const fatta = Boolean(mia?.completata_il);
  return { ...c, mia: mia ? { esito: mia.esito, rating: mia.rating, note: mia.note, completata_il: mia.completata_il } : null,
    // il giudizio dei colleghi si vede solo dopo aver dato il proprio, per non condizionarlo
    colleghi: fatta ? vals.filter((v) => v.suite_user_id !== suiteUserId && v.completata_il).map((v) => ({ nome: v.full_name, esito: v.esito, rating: v.rating, note: v.note, completata_il: v.completata_il })) : null,
    completate: vals.filter((v) => v.completata_il).length };
}

/** Il CV è nel perimetro del responsabile? */
export async function nelPerimetro(cvId, suiteUserId) {
  const mie = await funzioniDi(suiteUserId);
  if (!mie.length) return false;
  return Boolean(await one('SELECT 1 FROM cv_box WHERE id=$1 AND funzione_id = ANY($2::int[])', [cvId, mie]));
}

/** Salva la valutazione del responsabile; con "completa" la chiude e avvisa i destinatari dell'esito */
export async function salvaValutazione(cvId, suiteUser, { esito = null, rating = null, note = null, completa = false }) {
  const prima = await one('SELECT esito, completata_il FROM cv_valutazioni WHERE cv_id=$1 AND suite_user_id=$2', [cvId, suiteUser.id]);
  const chiude = completa || Boolean(prima?.completata_il);   // una valutazione completata resta tale: si può correggere, non riaprire
  await q(`INSERT INTO cv_valutazioni (cv_id, suite_user_id, esito, rating, note, completata_il) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (cv_id, suite_user_id) DO UPDATE SET esito=EXCLUDED.esito, rating=EXCLUDED.rating, note=EXCLUDED.note, completata_il=coalesce(cv_valutazioni.completata_il, EXCLUDED.completata_il), updated_at=now()`,
  [cvId, suiteUser.id, esito, rating, note, chiude ? new Date() : null]);
  await q(`UPDATE cv_box SET status='IN_VALUTAZIONE', updated_at=now() WHERE id=$1 AND status='NUOVO'`, [cvId]);
  const nuova = completa && !prima?.completata_il;
  const cambiata = Boolean(prima?.completata_il) && prima.esito !== esito;
  if (nuova || cambiata) await notificaEsito(cvId, suiteUser, { modifica: cambiata });
  return { completata: chiude, notificata: nuova || cambiata };
}

async function notificaEsito(cvId, autore, { modifica = false } = {}) {
  const c = await one(`SELECT c.id, c.last_name, c.first_name, c.filename, c.role_target, c.funzione_id, f.name AS funzione_name FROM cv_box c LEFT JOIN cv_funzioni f ON f.id=c.funzione_id WHERE c.id=$1`, [cvId]);
  if (!c) return;
  const vals = (await valutazioniDi([cvId])).filter((v) => v.completata_il);
  const attesi = c.funzione_id ? (await one(`SELECT count(*)::int AS n FROM cv_funzione_valutatori v JOIN public.users u ON u.id=v.suite_user_id AND u.status='ACTIVE' WHERE v.funzione_id=$1`, [c.funzione_id])).n : vals.length;
  const mia = vals.find((v) => v.suite_user_id === autore.id);
  const dest = (await destinatariEsito()).filter((u) => u.id !== autore.id);   // chi valuta non si avvisa da solo
  const titolo = `${modifica ? 'Valutazione modificata' : 'Valutazione completata'}: ${nomeCv(c)}`;
  const corpo = `${autore.full_name}: ${ESITI[mia?.esito] || 'senza esito'}${mia?.rating ? ` (${mia.rating}/5)` : ''} · ${c.funzione_name || 'senza funzione'} · valutazioni ${vals.length} su ${attesi}`;
  const righe = `<p>${esc(c.role_target || '')}${c.funzione_name ? ` · ${esc(c.funzione_name)}` : ''}</p><table cellpadding="4" style="border-collapse:collapse">${vals.map((v) => `<tr><td><b>${esc(v.full_name)}</b></td><td>${esc(ESITI[v.esito] || '')}</td><td>${v.rating ? `${v.rating}/5` : ''}</td></tr>`).join('')}</table><p>Valutazioni completate: ${vals.length} su ${attesi}.</p>`;
  await recapita(dest, { titolo, corpo, righeHtml: righe, ref: `cv:esito:${cvId}:${autore.id}`, link: `/contracts/scouting/cv?cv=${cvId}` });
}

/** Quante candidature aperte aspettano la valutazione dell'utente (contatore del menu) */
export async function daValutare(suiteUserId) {
  const mie = await funzioniDi(suiteUserId);
  if (!mie.length) return 0;
  return (await one(`SELECT count(*)::int AS n FROM cv_box c WHERE c.funzione_id = ANY($1::int[]) AND c.status = ANY($2::text[])
     AND NOT EXISTS (SELECT 1 FROM cv_valutazioni x WHERE x.cv_id=c.id AND x.suite_user_id=$3 AND x.completata_il IS NOT NULL)`, [mie, APERTI, suiteUserId])).n;
}

// ---------------------------------------------------------------- responsabili: nomina e accesso al widget
/**
 * Imposta i responsabili di una funzione. Chi non ha un profilo di Gestione del Personale riceve il profilo CV (solo valutazione);
 * chi resta senza funzioni e aveva solo il profilo CV perde l'accesso. Lo fa SOLO il titolare (modulo riservato): il controllo è nella route.
 */
export async function impostaValutatori(funzioneId, userIds, attore) {
  const ids = [...new Set((userIds || []).map(Number).filter(Number.isInteger))];
  const validi = ids.length ? (await many(`SELECT id, email FROM public.users WHERE id = ANY($1::int[]) AND status='ACTIVE' AND NOT coalesce(is_external, FALSE)`, [ids])) : [];
  const prima = (await many('SELECT suite_user_id FROM cv_funzione_valutatori WHERE funzione_id=$1', [funzioneId])).map((r) => r.suite_user_id);
  await q('DELETE FROM cv_funzione_valutatori WHERE funzione_id=$1', [funzioneId]);
  for (const u of validi) await q('INSERT INTO cv_funzione_valutatori (funzione_id, suite_user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [funzioneId, u.id]);
  const out = { attivati: [], disattivati: [] };
  for (const u of validi) {
    const r = await one(`INSERT INTO public.grants (user_id, module_key, profile, proposed, source, created_by) VALUES ($1,'${KEY}','CV',FALSE,'MANUAL',$2) ON CONFLICT (user_id, module_key) DO NOTHING RETURNING id`, [u.id, attore?.id || null]);
    if (r) { out.attivati.push(u.email); await q(`INSERT INTO public.audit_log (user_id, action, module_key, entity, entity_id, label, data) VALUES ($1,'RESTRICTED_GRANT_SET','${KEY}','user',$2,$3,$4)`, [attore?.id || null, String(u.id), `${u.email} → ${KEY}:CV (responsabile di funzione per il CV Box)`, JSON.stringify({ profile: 'CV', funzione_id: funzioneId })]); }
  }
  for (const id of prima.filter((x) => !validi.some((u) => u.id === x))) {
    if (await one('SELECT 1 FROM cv_funzione_valutatori WHERE suite_user_id=$1', [id])) continue;
    const r = await one(`DELETE FROM public.grants WHERE user_id=$1 AND module_key='${KEY}' AND profile='CV' RETURNING id`, [id]);
    if (r) { out.disattivati.push(id); await q(`INSERT INTO public.audit_log (user_id, action, module_key, entity, entity_id, label) VALUES ($1,'GRANT_REMOVED','${KEY}','user',$2,$3)`, [attore?.id || null, String(id), `${KEY}:CV tolto (non più responsabile di funzione)`]); }
  }
  return out;
}

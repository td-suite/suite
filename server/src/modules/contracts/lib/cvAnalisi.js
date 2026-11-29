// Sintesi del profilo di un CV già nel CV Box: estrae il testo dal file (PDF, DOCX, DOC, RTF, ODT, TXT), chiede la sintesi all'API Claude
// e registra l'esito (ai_status). Usata dal pulsante "Analizza", dall'arrivo per email e dal job che ritenta le sintesi non riuscite.
import { one, many, q } from '../db.js';
import { config } from '../config.js';
import { extractText, summarizeCv } from './cv.js';

export const areeNomi = async () => (await many('SELECT name FROM areas WHERE active ORDER BY sort_order')).map((a) => a.name);
export const funzioniNomi = async () => (await many('SELECT name FROM cv_funzioni WHERE active ORDER BY sort_order')).map((x) => x.name);
export const ruoliNomi = async () => (await many('SELECT name FROM public.job_roles WHERE active ORDER BY sort_order, name')).map((x) => x.name);
/** Il ruolo proposto vale solo se è nel catalogo dei ruoli (confronto senza maiuscole): altrimenti null */
export async function ruoloDaCatalogo(nome) {
  if (!nome) return null;
  return (await one('SELECT name FROM public.job_roles WHERE active AND lower(name) = lower($1)', [String(nome).trim()]))?.name || null;
}
export const sintesi = async (text) => summarizeCv(text, await areeNomi(), await funzioniNomi(), await ruoliNomi());

/** Analizza il CV id. sovrascrivi: sostituisce ruolo e sintesi presenti (quando non venivano dal CV). Lancia l'errore dopo averlo registrato. */
export async function analizzaCv(id, { sovrascrivi = false } = {}) {
  const c = await one('SELECT data, mime, filename, text_excerpt FROM cv_box WHERE id=$1', [id]);
  if (!c) return null;
  try {
    const text = c.data ? await extractText(c.data, c.mime, c.filename || '') : c.text_excerpt;
    const ai = await sintesi(text);
    if (!ai) throw new Error('Il modello non ha restituito una sintesi: riprova');
    const areaId = ai.area ? (await one('SELECT id FROM areas WHERE lower(name)=lower($1)', [ai.area]))?.id || null : null;
    const ruolo = await ruoloDaCatalogo(ai.role_target);
    await q(`UPDATE cv_box SET summary = coalesce($2, summary), role_target = CASE WHEN $10 THEN $3 ELSE coalesce($3, role_target) END,
      area_id = coalesce($4, area_id), last_name = coalesce(last_name, $5), first_name = coalesce(first_name, $6), email = coalesce(email, $7), phone = coalesce(phone, $8),
      text_excerpt = coalesce($9, text_excerpt), ai_status = 'OK', ai_error = NULL, updated_at = now() WHERE id = $1`,
    [id, ai.summary || null, ruolo, areaId, ai.last_name || null, ai.first_name || null, ai.email || null, ai.phone || null, (text || '').slice(0, 4000) || null, sovrascrivi]);
    return { ...ai, role_target: ruolo };
  } catch (e) {
    await q(`UPDATE cv_box SET ai_status = 'ERRORE', ai_error = $2, ai_tries = ai_tries + 1 WHERE id = $1`, [id, String(e.message).slice(0, 500)]);
    throw e;
  }
}

/** Ritenta le sintesi non riuscite (al massimo 5 tentativi per CV, 5 CV per giro). Restituisce { fatte, fallite }. */
export async function ritentaSintesi({ limite = 5, tentativi = 5 } = {}) {
  if (!config.anthropicKey) return { fatte: 0, fallite: 0, motivo: 'API Claude non configurata' };
  const ids = (await many(`SELECT id FROM cv_box WHERE ai_status = 'ERRORE' AND ai_tries < $2 AND data IS NOT NULL ORDER BY id LIMIT $1`, [limite, tentativi])).map((r) => r.id);
  let fatte = 0, fallite = 0; const ok = [];
  for (const id of ids) { try { await analizzaCv(id, { sovrascrivi: true }); fatte++; ok.push(id); } catch (e) { fallite++; console.error(`[cv sintesi] CV ${id}: ${e.message}`); } }
  return { fatte, fallite, ok };
}

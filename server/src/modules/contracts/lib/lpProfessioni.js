// Una volta sola (v0.99.33): gli incarichi professionali senza professione scelta ricevono quella riconoscibile nella disciplina scritta
// a mano in passato ("Infermiere (prelievi e assistenza sanitaria)" → Infermiere). Riempie SOLO i campi vuoti; la disciplina resta com'è.
import { one, many, q } from '../db.js';
import { professioneDaTesto } from './professioni.js';

export async function professioniLpDaTesto() {
  if (await one(`SELECT 1 FROM public.app_settings WHERE key='contracts.lp_professione_da_testo'`)) return { saltato: 'già fatto' };
  const rows = await many(`SELECT l.resource_id, l.discipline FROM lp_contracts l WHERE l.profession IS NULL AND coalesce(l.discipline, '') <> ''`);
  const rep = { esaminati: rows.length, riempiti: 0, non_riconosciuti: [] };
  for (const r of rows) {
    const p = professioneDaTesto(r.discipline);
    if (!p) { rep.non_riconosciuti.push(r.resource_id); continue; }
    await q(`UPDATE lp_contracts SET profession = $2, specialty = coalesce(specialty, $3) WHERE resource_id = $1 AND profession IS NULL`, [r.resource_id, p.profession, p.specialty]);
    rep.riempiti++;
  }
  await q(`INSERT INTO public.app_settings (key, value) VALUES ('contracts.lp_professione_da_testo', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify({ at: new Date().toISOString(), ...rep })]);
  await q(`INSERT INTO public.audit_log (action, module_key, entity, label, data) VALUES ('LP_PROFESSIONE_DA_TESTO', 'contracts', 'migration', 'Incarichi professionali: professione letta dalla disciplina scritta a mano', $1)`, [JSON.stringify(rep)]);
  return rep;
}

// Finance Management · Oggi, Conti e tesoreria, Scadenze e impegni (v0.99.90, CEO 19/12/2026).
//  GET  /oggi                               cosa c'è da fare adesso (ogni profilo vede la sua parte)
//  GET  /tesoreria/riconciliazione          movimenti del periodo con lo stato (chiuso, proposto, aperto)
//  POST /tesoreria/movimenti/:id/chiudi     chiude un movimento (categoria, sede, nota, documento)
//  POST /tesoreria/movimenti/:id/riapri     toglie la chiusura registrata a mano
//  POST /tesoreria/conferma-proposte        conferma in blocco le proposte indicate
//  GET  /tesoreria/previsione               previsione di cassa a 13 settimane
//  GET  /impegni                            tutto ciò che è da pagare, da ogni widget
// Conti e movimenti: CEO, CFO e Finance Support (stessa regola di /api/banca). Scrive Finance Support e gli amministratori.
import { Router } from 'express';
import { z } from 'zod';
import { many, one, q } from '../db.js';
import { ah, bad, notFound, audit, parse, todayRome } from '../lib/util.js';
import { requireManage, canManage, isSigner } from '../lib/access.js';
import { puoVedereBanca } from '../../../lib/banca.js';
import { CATEGORIE, riconciliazione, previsione, impegni } from '../lib/tesoreria.js';
import { parseDate, toIso } from '../lib/schedule.js';
import { contoEconomico, moduloLive } from '../lib/controlloData.js';
import { moduleDb } from '../../../lib/modules.js';
import * as CE from '../lib/contoEconomico.js';

const r = Router();
const MARCA = 'Tesoreria:';   // prefisso della nota con cui Finance qualifica un'entrata nel Recupero Crediti
const DATA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const vedeBanca = (req, _res, next) => (puoVedereBanca(req.suiteUser) ? next() : next(Object.assign(new Error('Conti e movimenti bancari: riservati a CEO, CFO e Finance Support'), { status: 403 })));
export const modoPersonale = (req) => (isSigner(req.user) || req.suiteUser?.level === 'OWNER' ? 'TOTALE' : 'NASCOSTO');
const periodo = (req) => {
  const oggi = todayRome();
  const a = DATA.safeParse(req.query.a).success ? req.query.a : oggi;
  const da = DATA.safeParse(req.query.da).success ? req.query.da : toIso(parseDate(a) - 30 * 86400000);
  if (da > a) throw bad('Periodo non valido: la data iniziale è dopo la finale');
  if (parseDate(a) - parseDate(da) > 370 * 86400000) throw bad('Periodo troppo lungo: al massimo un anno');
  return { da, a };
};

r.get('/tesoreria/riconciliazione', vedeBanca, ah(async (req, res) => res.json({ ...(await riconciliazione(periodo(req))), puo_scrivere: canManage(req.user) })));

const chiusura = z.object({ categoria: z.enum(Object.keys(CATEGORIE)), site_id: z.number().int().positive().nullable().optional(), nota: z.string().trim().max(500).nullable().optional(),
  rif_tipo: z.enum(['ISTANZA', 'SCADENZA', 'FATTURA_FORNITORE', 'VERSAMENTO_CASSA', 'INCASSO_CLIENTE']).nullable().optional(), rif_id: z.string().trim().max(120).nullable().optional() });
async function chiudi(req, id, d) {
  const t = await one('SELECT id, importo FROM public.bank_transactions WHERE id = $1', [id]);
  if (!t) throw notFound('Movimento non trovato');
  const s = CATEGORIE[d.categoria].segno;
  if (s && (s > 0) !== (Number(t.importo) > 0)) throw bad(`"${CATEGORIE[d.categoria].label}" vale per ${s > 0 ? 'le entrate' : 'le uscite'}: questo movimento è ${Number(t.importo) > 0 ? "un'entrata" : "un'uscita"}`);
  if (d.site_id && !(await one('SELECT 1 AS ok FROM public.sites WHERE id = $1', [d.site_id]))) throw bad('Sede inesistente');
  // v0.99.91 · Finance e Recupero Crediti parlano: le entrate dei clienti si abbinano alle fatture solo nel Recupero Crediti; ogni altra
  // entrata chiusa qui viene qualificata anche lì ("non è una fattura cliente"), così non resta tra i bonifici da abbinare.
  if (Number(t.importo) > 0 && await moduloLive('crediti')) {
    if (d.categoria === 'INCASSO_CLIENTI') throw bad('Gli incassi dei clienti si abbinano alle fatture nel Recupero Crediti (Riconciliazione): da lì il movimento risulta chiuso anche qui');
    const cr = await moduleDb('crediti').one('SELECT stato FROM movimenti WHERE bank_transaction_id = $1', [id]);
    if (cr?.stato === 'ABBINATO') throw bad('Questo movimento è già abbinato a fatture di un cliente nel Recupero Crediti: per cambiarlo annulla prima l\'abbinamento lì');
    const { ignora } = await import('../../crediti/lib/riconcilia.js');
    await ignora(id, `${MARCA} ${CATEGORIE[d.categoria].label}${d.nota ? `: ${d.nota}` : ''}`, req.suiteUser?.id || null);
  }
  await q(`INSERT INTO bank_recon (bank_tx_id, categoria, rif_tipo, rif_id, site_id, nota, user_id, user_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (bank_tx_id) DO UPDATE SET categoria = EXCLUDED.categoria, rif_tipo = EXCLUDED.rif_tipo, rif_id = EXCLUDED.rif_id, site_id = EXCLUDED.site_id, nota = EXCLUDED.nota, user_id = EXCLUDED.user_id, user_name = EXCLUDED.user_name, at = now()`,
    [id, d.categoria, d.rif_tipo || null, d.rif_id || null, d.site_id || null, d.nota || null, req.user.id, req.user.full_name || req.user.email]);
}
r.post('/tesoreria/movimenti/:id/chiudi', vedeBanca, requireManage, ah(async (req, res) => {
  const id = Number(req.params.id); if (!Number.isInteger(id)) throw bad('Movimento non valido');
  const d = parse(chiusura, req.body);
  await chiudi(req, id, d);
  await audit(req, 'BANK_RECON', 'bank_transaction', id, { categoria: d.categoria, rif_tipo: d.rif_tipo || null, rif_id: d.rif_id || null });
  res.json({ ok: true });
}));
r.post('/tesoreria/movimenti/:id/riapri', vedeBanca, requireManage, ah(async (req, res) => {
  const id = Number(req.params.id);
  const x = await q('DELETE FROM bank_recon WHERE bank_tx_id = $1', [id]);
  if (!x.rowCount) throw notFound('Questo movimento non ha una chiusura registrata a mano');
  // l'entrata qualificata da qui nel Recupero Crediti torna tra i bonifici da abbinare
  if (await moduloLive('crediti')) await moduleDb('crediti').q(`UPDATE movimenti SET stato = 'DA_ABBINARE', nota = 'Riaperto dalla tesoreria', user_id = NULL, updated_at = now() WHERE bank_transaction_id = $1 AND stato = 'IGNORATO' AND nota LIKE $2`, [id, `${MARCA}%`]).catch(() => {});
  await audit(req, 'BANK_RECON_UNDO', 'bank_transaction', id, {});
  res.json({ ok: true });
}));
r.post('/tesoreria/conferma-proposte', vedeBanca, requireManage, ah(async (req, res) => {
  const d = parse(z.object({ da: DATA, a: DATA, ids: z.array(z.number().int()).min(1).max(500) }), req.body);
  const ric = await riconciliazione({ da: d.da, a: d.a });
  const voluti = new Set(d.ids.map(String)); let n = 0;
  for (const m of ric.righe) {
    if (m.stato !== 'PROPOSTO' || !voluti.has(String(m.id))) continue;
    if (m.proposta.in_crediti) continue;   // si conferma nel Recupero Crediti
    await chiudi(req, m.id, { categoria: m.proposta.categoria, rif_tipo: m.proposta.rif_tipo, rif_id: m.proposta.rif_id, site_id: m.proposta.site_id || null, nota: `Proposta confermata: ${m.proposta.per}`.slice(0, 500) });
    n += 1;
  }
  await audit(req, 'BANK_RECON_BULK', 'bank_transaction', null, { confermati: n });
  res.json({ ok: true, confermati: n });
}));

r.get('/tesoreria/previsione', vedeBanca, ah(async (_req, res) => res.json(await previsione({ settimane: 13 }))));

r.get('/impegni', ah(async (req, res) => {
  const d = await impegni({ oggi: todayRome(), fino: toIso(parseDate(todayRome()) + 100 * 86400000) });
  // stipendi: l'importo è un dato del personale, riservato a CEO e CFO
  const riservato = modoPersonale(req) === 'NASCOSTO';
  const righe = riservato ? d.righe.filter((x) => x.tipo !== 'STIPENDI') : d.righe;
  const per = {};
  for (const x of righe) { per[x.tipo] = per[x.tipo] || { n: 0, importo: 0 }; per[x.tipo].n += 1; per[x.tipo].importo = CE.r2(per[x.tipo].importo + x.importo); }
  const entro = (g) => CE.r2(righe.filter((x) => x.data <= toIso(parseDate(d.oggi) + g * 86400000)).reduce((s, x) => s + x.importo, 0));
  const sedi = await many('SELECT id, name FROM public.sites');
  const nomi = new Map(sedi.map((s) => [s.id, s.name]));
  res.json({ oggi: d.oggi, fino: d.fino, righe: righe.map((x) => ({ ...x, site_name: x.site_id ? nomi.get(x.site_id) || null : null })), per_tipo: per, entro_7: entro(7), entro_30: entro(30), totale: entro(1000), fonti: d.fonti, stipendi_riservati: riservato });
}));

// ---------------------------------------------------------------- Oggi
r.get('/oggi', ah(async (req, res) => {
  const oggi = todayRome(); const u = req.user; const banca = puoVedereBanca(req.suiteUser);
  const ist = await one(`SELECT count(*) FILTER (WHERE status = 'IN_FIRMA')::int AS in_firma, coalesce(sum(amount) FILTER (WHERE status = 'IN_FIRMA'), 0) AS in_firma_importo,
      count(*) FILTER (WHERE status = 'FIRMATA')::int AS da_eseguire, coalesce(sum(amount) FILTER (WHERE status = 'FIRMATA'), 0) AS da_eseguire_importo,
      count(*) FILTER (WHERE status = 'BOZZA')::int AS bozze FROM payment_requests`);
  const mie = isSigner(u) ? await many(`SELECT r.id, r.protocol, r.beneficiary_name, r.purpose, r.amount FROM payment_requests r WHERE r.status = 'IN_FIRMA' AND (r.tier <> 'SINGOLA' OR r.single_signer = $1)
      AND NOT EXISTS (SELECT 1 FROM signatures s WHERE s.request_id = r.id AND s.valid AND s.role = $1) ORDER BY r.request_date, r.id LIMIT 20`, [u.role]).catch(() => []) : [];
  const daEseguire = await many(`SELECT r.id, r.protocol, r.beneficiary_name, r.purpose, r.amount FROM payment_requests r WHERE r.status = 'FIRMATA' ORDER BY r.signed_at NULLS LAST, r.id LIMIT 20`);
  const imp = await impegni({ oggi, fino: toIso(parseDate(oggi) + 30 * 86400000) });
  const riservato = modoPersonale(req) === 'NASCOSTO';
  const scad = imp.righe.filter((x) => !(riservato && x.tipo === 'STIPENDI'));
  let conti = null, movimenti = null;
  if (banca) {
    const ric = await riconciliazione({ da: toIso(parseDate(oggi) - 30 * 86400000), a: oggi });
    conti = { righe: ric.conti, saldo: ric.conti.some((c) => c.saldo != null) ? CE.r2(ric.conti.reduce((s, c) => s + (c.saldo || 0), 0)) : null };
    movimenti = { aperti: ric.totali.aperti, proposti: ric.totali.proposti, chiusi: ric.totali.chiusi, tutti: ric.totali.tutti };
  }
  // conto economico: cosa lo rende incompleto (anno in corso)
  let conto = null;
  try {
    const d = await contoEconomico(CE.periodo(Number(oggi.slice(0, 4)), null, oggi), { personale: modoPersonale(req) });
    const senzaSedeIst = d.centrali.voci.pagamenti.righe.length;
    conto = { anno: d.periodo.anno, ricavi: d.totale.ricavi, costi_diretti: d.totale.costi_diretti, margine_diretto: CE.r2(d.totale.ricavi - d.totale.costi_diretti), costi_centrali: d.totale.costi_centrali, margine: d.totale.margine,
      sedi_senza_ricavi: d.colonne.filter((c) => !c.ricavi && c.costi_diretti > 0).map((c) => c.sede.name), sedi_senza_costi: d.colonne.filter((c) => c.ricavi > 0 && !c.costi_diretti).map((c) => c.sede.name),
      dipendenti_senza_sede: d.fonti.personale?.senza_sede || 0, pagamenti_senza_sede: { n: senzaSedeIst, importo: d.centrali.voci.pagamenti.importo },
      fonti_mancanti: Object.entries(d.fonti).filter(([, f]) => f && f.disponibile === false && !f.riservato).map(([k, f]) => f.nota || k), personale_riservato: riservato };
  } catch (e) { conto = { errore: e.message }; }
  res.json({ oggi, profilo: u.role, firma: { mie, in_firma: ist.in_firma, in_firma_importo: Number(ist.in_firma_importo) }, esecuzione: { righe: daEseguire, n: ist.da_eseguire, importo: Number(ist.da_eseguire_importo) }, bozze: ist.bozze,
    scadenze: { righe: scad.slice(0, 12), n: scad.length, importo: CE.r2(scad.reduce((s, x) => s + x.importo, 0)), scadute: scad.filter((x) => x.scaduto).length }, conti, movimenti, conto, puo_gestire: canManage(u) });
}));

export default r;

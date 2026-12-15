import { Router } from 'express';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { ah, bad, forbidden, notFound, audit, parse, todayRome, eur, itDate } from '../lib/util.js';
import { Params, siteScope, assertSite, isAdmin, requireRole, REVIEW_ROLES, canCount, ensureCashUserId } from '../lib/access.js';
import { BANKNOTES, COINS, DENOMS, dkey, CIRCUITS, computeTotals, STATUS_LABEL } from '../lib/cash.js';
import multer from 'multer';
import { pdfText } from '../lib/pdftext.js';
import { extractCashFigures, nettoAnalitico } from '../lib/gestionale.js';
import { buildSlipPdf } from '../pdf/distinta.js';
import { buildCustodyPdf } from '../pdf/custodia.js';
import crypto from 'node:crypto';
import { sincronizza, chiusurePer, statoCasella, chiusuraDelRendiconto, ingestAllegato } from '../lib/posCasella.js';

const r = Router();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ENVELOPE_RE = /^[A-Za-z0-9-]{6,40}$/;

async function event(c, reportId, ev, detail, userId) {
  await c.query('INSERT INTO report_events (report_id, event, detail, user_id) VALUES ($1,$2,$3,$4)', [reportId, ev, detail || null, userId]);
}

async function loadReport(user, id) {
  const rep = await one(`SELECT r.*, s.company_id, s.name AS site_name, s.code AS site_code FROM cash_reports r
    JOIN sites_v s ON s.id=r.site_id WHERE r.id=$1`, [id]);
  if (!rep) throw notFound('Rendiconto non trovato');
  await assertSite(user, rep.site_id);
  return rep;
}

async function fullReport(id) {
  const rep = await one(`SELECT r.id, r.site_id, r.report_date, r.status, r.created_by, r.operator_id, ou.full_name AS operator_name, r.cash_float, r.coins_total, r.cash_counted, r.cash_to_deposit,
      r.pos_total, r.transfer_total, r.expected_total, r.expected_cash, r.expected_pos, r.expected_transfer, r.stamps_total, r.stamps_source, r.envelope_code, r.envelope_at,
      r.slip_number, r.slip_revision, r.slip_sha256, r.processed_at, r.pickup_operator, r.pickup_at,
      r.verified_amount, r.verified_at, r.verified_note, r.deposit_id, r.notes, r.created_at, r.updated_at,
      r.system_pdf_name, r.system_pdf_at, r.system_extracted, (r.system_pdf IS NOT NULL) AS has_system_pdf,
      (r.slip_pdf IS NOT NULL) AS has_pdf, vu.full_name AS verified_by_name, dep.number AS deposit_number, dep.status AS deposit_status,
      s.name AS site_name, s.code AS site_code, s.company_id, c.name AS company_name, c.code AS company_code,
      pu.full_name AS processed_by_name, cu.full_name AS created_by_name
    FROM cash_reports r JOIN sites_v s ON s.id=r.site_id JOIN companies_v c ON c.id=s.company_id
    LEFT JOIN users_v pu ON pu.id=r.processed_by LEFT JOIN users_v cu ON cu.id=r.created_by LEFT JOIN users_v vu ON vu.id=r.verified_by LEFT JOIN users_v ou ON ou.id=r.operator_id
    LEFT JOIN cash_deposits dep ON dep.id=r.deposit_id WHERE r.id=$1`, [id]);
  const den = await many('SELECT denom, qty FROM report_denominations WHERE report_id=$1', [id]);
  rep.denominations = Object.fromEntries(DENOMS.map((d) => [dkey(d), den.find((x) => Number(x.denom) === d)?.qty || 0]));
  rep.receipts = await many('SELECT * FROM pos_receipts WHERE report_id=$1 ORDER BY id', [id]);
  rep.transfers = await many('SELECT * FROM bank_transfers WHERE report_id=$1 ORDER BY id', [id]);
  rep.events = await many(`SELECT e.*, u.full_name FROM report_events e LEFT JOIN users_v u ON u.id=e.user_id WHERE report_id=$1 ORDER BY at`, [id]);
  rep.nonconformities = await many('SELECT id, kind, severity, title, status, created_at FROM nonconformities WHERE report_id=$1 ORDER BY id', [id]);
  const t = computeTotals(rep);
  Object.assign(rep, { notes_total: t.notes_total, day_total: Number((Number(rep.cash_to_deposit) + Number(rep.pos_total) + Number(rep.transfer_total)).toFixed(2)) });
  rep.difference = rep.expected_total == null ? null : Number((rep.day_total - rep.expected_total).toFixed(2));
  rep.verified_difference = rep.verified_amount == null ? null : Number((rep.verified_amount - rep.cash_to_deposit).toFixed(2));
  return rep;
}

r.get('/', ah(async (req, res) => {
  const P = new Params();
  const where = [siteScope(req.user, P)];
  const { site_id, company_id, status, from, to } = req.query;
  if (site_id) where.push(`r.site_id = ${P.add(Number(site_id))}`);
  if (company_id) where.push(`s.company_id = ${P.add(Number(company_id))}`);
  if (status) where.push(`r.status = ANY(${P.add(String(status).split(','))})`);
  if (from) where.push(`r.report_date >= ${P.add(from)}`);
  if (to) where.push(`r.report_date <= ${P.add(to)}`);
  const limit = Math.min(Number(req.query.limit) || 500, 2000);
  res.json(await many(`SELECT r.id, r.site_id, r.report_date, r.status, r.created_by, r.operator_id, ou.full_name AS operator_name, r.cash_counted, r.cash_float, r.cash_to_deposit, r.pos_total, r.transfer_total,
      r.expected_total, r.envelope_code, r.slip_number, r.pickup_at, r.verified_amount, r.verified_at, r.deposit_id, dep.number AS deposit_number,
      (r.cash_to_deposit + r.pos_total + r.transfer_total) AS day_total,
      s.name AS site_name, s.code AS site_code, c.name AS company_name, c.id AS company_id,
      (SELECT count(*)::int FROM nonconformities n WHERE n.report_id=r.id AND n.status<>'CHIUSA') AS open_nc
    FROM cash_reports r JOIN sites_v s ON s.id=r.site_id JOIN companies_v c ON c.id=s.company_id LEFT JOIN cash_deposits dep ON dep.id=r.deposit_id LEFT JOIN users_v ou ON ou.id=r.operator_id
    WHERE ${where.join(' AND ')} ORDER BY r.report_date DESC, s.name, ou.full_name LIMIT ${limit}`, P.values));
}));

r.get('/:id', ah(async (req, res) => {
  await loadReport(req.user, Number(req.params.id));
  res.json(await fullReport(Number(req.params.id)));
}));

// Fase di conteggio (bozza, busta, distinta, PDF gestionale): operatori e amministratori. Cassiere e Finance non compilano.
const countOnly = (req, _res, next) => (canCount(req.user) ? next() : next(forbidden('La compilazione del rendiconto è riservata agli operatori di sede')));
r.use((req, _res, next) => (req.user.role === 'FINANCE' && req.method !== 'GET' ? next(forbidden('Il profilo Finance consulta i rendiconti in sola lettura')) : next()));

r.post('/', countOnly, ah(async (req, res) => {
  const d = parse(z.object({ site_id: z.number().int(), report_date: isoDate, operator_id: z.number().int().optional() }), req.body);
  const site = await assertSite(req.user, d.site_id);
  if (!site.active) throw bad('Sede non attiva');
  if (d.report_date < site.start_date) throw bad(`La sede ${site.name} è operativa dal ${itDate(site.start_date)}: nessun rendiconto atteso prima`);
  if (d.report_date > todayRome()) throw bad('Non si può rendicontare una data futura');
  // cassa per operatore: un rendiconto per sede, giorno e operatore. Gli amministratori possono aprire la cassa di un altro
  // operatore della sede: `operator_id` è l'id dell'utente Suite (elenco GET /users, vista operators_v); la chiave esterna
  // cash_reports.operator_id resta la riga tecnica di cash.users, creata se l'operatore non è ancora entrato in Cash.
  let operatorId = req.user.id;
  let opCashFloat = req.user.cash_float;
  if (d.operator_id && d.operator_id !== req.user.suite_user_id) {
    if (!isAdmin(req.user)) throw forbidden('Puoi aprire solo la tua cassa');
    const op = await one(`SELECT o.id, o.cash_float FROM operators_v o WHERE o.id=$1 AND o.active AND o.role='OPERATOR' AND $2::int = ANY(o.site_ids)`, [d.operator_id, site.id]);
    if (!op) throw bad('Operatore non assegnato a questa sede');
    operatorId = await ensureCashUserId(op.id);
    opCashFloat = op.cash_float;
  }
  const ex = await one('SELECT id FROM cash_reports WHERE site_id=$1 AND report_date=$2 AND operator_id=$3', [d.site_id, d.report_date, operatorId]);
  if (ex) return res.status(409).json({ error: 'Esiste già il rendiconto di questa cassa per la data', id: ex.id });
  const opRow = { cash_float: opCashFloat };
  const cashFloat = opRow?.cash_float != null ? Number(opRow.cash_float) : Number(site.cash_float);
  const row = await tx(async (c) => {
    const rep = (await c.query(`INSERT INTO cash_reports (site_id, report_date, cash_float, cash_to_deposit, created_by, updated_by, operator_id)
      VALUES ($1,$2,$3,$4,$5,$5,$6) RETURNING id`, [d.site_id, d.report_date, cashFloat, -cashFloat, req.user.id, operatorId])).rows[0];
    await event(c, rep.id, 'CREATO', `Fondo cassa ${eur(cashFloat)}${opRow?.cash_float != null ? ' (fondo dell\'operatore)' : ''}`, req.user.id);
    return rep;
  });
  await audit(req, 'REPORT_CREATE', 'report', row.id, d);
  res.status(201).json(row);
}));

const money = z.number().min(0).max(10_000_000);
// v0.99.64: storni e rimborsi. Una riga POS o un bonifico può essere negativo (denaro restituito), mai zero; i valori del
// gestionale possono essere negativi allo stesso modo. Chi inserisce una riga negativa ne scrive il motivo.
const moneySigned = z.number().min(-10_000_000).max(10_000_000);
const importoRiga = (max) => z.number().min(-max).max(max).refine((n) => n !== 0, 'L\'importo non può essere zero');
const motivoStorno = (x, ctx) => {
  if (x.amount < 0 && !(x.note || '').trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: 'Importo negativo: scrivi il motivo dello storno o del rimborso' });
};
const updateSchema = z.object({
  denominations: z.record(z.string(), z.number().int().min(0).max(100000)).default({}),
  expected_total: moneySigned.nullable().optional(),
  expected_cash: money.nullable().optional(),
  expected_pos: moneySigned.nullable().optional(),
  expected_transfer: moneySigned.nullable().optional(),
  stamps_total: money.nullable().optional(),                    // v0.99.66: bolli della giornata, fuori dalla base delle royalty
  notes: z.string().max(2000).nullable().optional(),
  receipts: z.array(z.object({
    terminal_id: z.string().max(40).nullable().optional(),
    receipt_number: z.string().max(40).nullable().optional(),
    circuit: z.enum(CIRCUITS),
    amount: importoRiga(1_000_000),
    auth_code: z.string().max(40).nullable().optional(),
    note: z.string().max(200).nullable().optional(),
    inbox_id: z.number().int().positive().nullable().optional(),   // v0.99.47: riga nata da una chiusura arrivata a pos@
  }).superRefine(motivoStorno)).max(2000).default([]),
  transfers: z.array(z.object({
    // v0.99.80: facoltativo; se c'è deve avere almeno 5 caratteri
    cro: z.string().trim().max(40).nullable().optional().transform((v) => v || null).refine((v) => v == null || v.length >= 5, 'CRO/TRN troppo corto: almeno 5 caratteri, oppure lascialo vuoto'),
    amount: importoRiga(10_000_000),
    payer: z.string().max(120).nullable().optional(),
    value_date: isoDate.nullable().optional(),
    note: z.string().max(200).nullable().optional(),
  }).superRefine(motivoStorno)).max(500).default([]),
});

r.put('/:id', countOnly, ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (rep.status !== 'DRAFT') throw bad('Il rendiconto non è in bozza: sbloccalo o chiedi la riapertura a un amministratore');
  const d = parse(updateSchema, req.body);
  for (const k of Object.keys(d.denominations)) if (!DENOMS.includes(Number(k))) throw bad(`Taglio non ammesso: ${k}`);
  const cros = d.transfers.filter((t) => t.cro).map((t) => t.cro.trim().toUpperCase());
  if (new Set(cros).size !== cros.length) throw bad('CRO duplicato nello stesso rendiconto');
  if (cros.length) {
    const dup = await one(`SELECT t.cro, r.report_date FROM bank_transfers t JOIN cash_reports r ON r.id=t.report_id
      WHERE upper(t.cro) = ANY($1) AND t.report_id <> $2 LIMIT 1`, [cros, rep.id]);
    if (dup) throw bad(`CRO ${dup.cro} già registrato nel rendiconto del ${dup.report_date}`);
  }
  // v0.99.47: una riga può citare solo una chiusura di pos@ di QUESTA sede e di QUESTO giorno, non già registrata in un altro rendiconto
  const inboxIds = [...new Set(d.receipts.map((x) => x.inbox_id).filter(Boolean))];
  for (const iid of inboxIds) {
    if (!(await chiusuraDelRendiconto(rep, iid))) throw bad('Una riga POS cita una chiusura della casella che non appartiene a questa sede e a questo giorno');
    const altrove = await one('SELECT r.id FROM pos_receipts p JOIN cash_reports r ON r.id=p.report_id WHERE p.inbox_id=$1 AND p.report_id<>$2 LIMIT 1', [iid, rep.id]);
    if (altrove) throw bad(`La chiusura POS è già registrata nel rendiconto n. ${altrove.id}`);
  }
  const t = computeTotals({ ...d, cash_float: rep.cash_float });
  await tx(async (c) => {
    await c.query('DELETE FROM report_denominations WHERE report_id=$1', [rep.id]);
    for (const den of DENOMS) {
      const qty = Number(d.denominations[dkey(den)] ?? d.denominations[den] ?? 0);
      if (qty) await c.query('INSERT INTO report_denominations (report_id, denom, qty) VALUES ($1,$2,$3)', [rep.id, den, qty]);
    }
    await c.query('DELETE FROM pos_receipts WHERE report_id=$1', [rep.id]);
    for (const x of d.receipts) {
      await c.query('INSERT INTO pos_receipts (report_id, terminal_id, receipt_number, circuit, amount, auth_code, note, inbox_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [rep.id, x.terminal_id || null, x.receipt_number || null, x.circuit, x.amount, x.auth_code || null, x.note || null, x.inbox_id || null]);
    }
    await c.query('UPDATE pos_inbox SET report_id=NULL WHERE report_id=$1 AND NOT (id = ANY($2::int[]))', [rep.id, inboxIds]);
    if (inboxIds.length) await c.query('UPDATE pos_inbox SET report_id=$1 WHERE id = ANY($2::int[])', [rep.id, inboxIds]);
    await c.query('DELETE FROM bank_transfers WHERE report_id=$1', [rep.id]);
    for (const x of d.transfers) {
      await c.query('INSERT INTO bank_transfers (report_id, cro, amount, payer, value_date, note) VALUES ($1,$2,$3,$4,$5,$6)',
        [rep.id, x.cro ? x.cro.trim().toUpperCase() : null, x.amount, x.payer || null, x.value_date || null, x.note || null]);
    }
    await c.query(`UPDATE cash_reports SET coins_total=$2, cash_counted=$3, cash_to_deposit=$4, pos_total=$5, transfer_total=$6,
      expected_total=$7, expected_cash=$10, expected_pos=$11, expected_transfer=$12, notes=$8, updated_by=$9, updated_at=now() WHERE id=$1`,
    [rep.id, t.coins_total, t.cash_counted, t.cash_to_deposit, t.pos_total, t.transfer_total, d.expected_total ?? null, d.notes ?? null, req.user.id,
      d.expected_cash ?? null, d.expected_pos ?? null, d.expected_transfer ?? null]);
    // i bolli cambiano solo se il campo è stato inviato e il valore è diverso: così resta scritto se vengono dal PDF o da una mano
    if (d.stamps_total !== undefined && (d.stamps_total ?? null) !== (rep.stamps_total == null ? null : Number(rep.stamps_total))) {
      await c.query('UPDATE cash_reports SET stamps_total=$2, stamps_source=$3 WHERE id=$1', [rep.id, d.stamps_total ?? null, d.stamps_total == null ? null : 'MANUALE']);
    }
  });
  res.json(await fullReport(rep.id));
}));

// Registrazione busta Mondialpol: DRAFT -> CLOSED
r.post('/:id/envelope', countOnly, ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (rep.status !== 'DRAFT') throw bad('Busta già registrata');
  if (Number(rep.cash_to_deposit) < 0) throw bad(`Il contante contato è inferiore al fondo cassa di ${eur(-rep.cash_to_deposit)}: verifica il conteggio o apri una non conformità`);
  const needsEnvelope = Number(rep.cash_to_deposit) > 0;
  // Richiesta del CEO (05/11/2026): prima di registrare la distinta l'operatore conferma che i dati sono corretti e, se non ha
  // inserito POS o bonifici, che è corretto così; il PDF della chiusura cassa del gestionale (GIPO) è obbligatorio; la giornata
  // può chiudere a 0 euro (nessun incasso) con la conferma esplicita.
  const nPos = (await one('SELECT count(*)::int AS n, coalesce(sum(amount),0)::numeric AS tot FROM pos_receipts WHERE report_id=$1', [rep.id]));
  const nTr = (await one('SELECT count(*)::int AS n, coalesce(sum(amount),0)::numeric AS tot FROM bank_transfers WHERE report_id=$1', [rep.id]));
  const conf = parse(z.object({ conferma_dati: z.boolean().optional(), conferma_no_pos: z.boolean().optional(), conferma_no_bonifici: z.boolean().optional(), conferma_zero: z.boolean().optional() }).passthrough(), req.body || {});
  const giornataZero = Number(rep.cash_to_deposit) === 0 && nPos.n === 0 && nTr.n === 0;
  if (giornataZero && !conf.conferma_zero) throw bad('Giornata a 0 euro: conferma la chiusura senza incassi');
  // Con la cassa a zero confermata il PDF del gestionale non serve (CEO, 06/11/2026): non c'è chiusura da riscontrare
  // v0.99.65 (CEO, 09/12/2026): una giornata di soli storni (nessun contante da versare, nessun incasso POS o bonifico positivo)
  // non ha una chiusura cassa da riscontrare: il PDF del gestionale non serve.
  const positivi = (await one(`SELECT (SELECT count(*) FROM pos_receipts WHERE report_id=$1 AND amount > 0) + (SELECT count(*) FROM bank_transfers WHERE report_id=$1 AND amount > 0) AS n`, [rep.id])).n;
  const soloStorni = Number(rep.cash_to_deposit) === 0 && Number(positivi) === 0 && (nPos.n + nTr.n) > 0;
  if (!giornataZero && !soloStorni && !rep.system_pdf) throw bad('Carica prima il PDF della chiusura cassa del gestionale (GIPO): è obbligatorio per registrare la distinta');
  if (!conf.conferma_dati) throw bad('Conferma che i dati inseriti sono corretti');
  if (nPos.n === 0 && !conf.conferma_no_pos) throw bad('Nessuno scontrino POS inserito: conferma che nella giornata non ci sono stati incassi POS');
  if (nTr.n === 0 && !conf.conferma_no_bonifici) throw bad('Nessun bonifico inserito: conferma che nella giornata non ci sono stati bonifici');
  let code = null;
  if (needsEnvelope) {
    const d = parse(z.object({ code: z.string().trim(), confirm: z.string().trim() }).passthrough(), req.body);
    code = d.code.toUpperCase();
    if (!ENVELOPE_RE.test(code)) throw bad('Codice busta non valido: 6-40 caratteri, lettere, numeri o trattino');
    if (code !== d.confirm.toUpperCase()) throw bad('I due codici busta non coincidono');
    const dup = await one('SELECT r.report_date, s.name FROM cash_reports r JOIN sites_v s ON s.id=r.site_id WHERE envelope_code=$1', [code]);
    if (dup) throw bad(`Busta ${code} già usata: ${dup.name}, ${dup.report_date}`);
  }
  await tx(async (c) => {
    await c.query(`UPDATE cash_reports SET status='CLOSED', envelope_code=$2, envelope_at=now(), envelope_by=$3, updated_at=now() WHERE id=$1`, [rep.id, code, req.user.id]);
    await event(c, rep.id, 'BUSTA_REGISTRATA', code ? `Busta Mondialpol ${code}, importo ${eur(rep.cash_to_deposit)}` : (giornataZero ? 'Giornata chiusa a 0 euro (nessun incasso)' : 'Nessun contante da versare'), req.user.id);
    const storni = await c.query(`SELECT 'POS' AS tipo, amount, note FROM pos_receipts WHERE report_id=$1 AND amount < 0
      UNION ALL SELECT 'Bonifico', amount, note FROM bank_transfers WHERE report_id=$1 AND amount < 0`, [rep.id]);
    for (const s of storni.rows) await event(c, rep.id, 'STORNO', `${s.tipo} ${eur(s.amount)}: ${s.note || 'motivo non indicato'}`, req.user.id);
    await event(c, rep.id, 'CONFERMA_DATI', `Dati confermati dall'operatore${nPos.n === 0 ? '; nessun POS confermato' : ''}${nTr.n === 0 ? '; nessun bonifico confermato' : ''}`, req.user.id);
  });
  await audit(req, 'REPORT_ENVELOPE', 'report', rep.id, { code });
  res.json(await fullReport(rep.id));
}));

// Sblocco (prima dell'elaborazione): CLOSED -> DRAFT
r.post('/:id/unlock', countOnly, ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (rep.status !== 'CLOSED') throw bad('Sblocco possibile solo prima di elaborare la distinta');
  await tx(async (c) => {
    await c.query(`UPDATE cash_reports SET status='DRAFT', envelope_code=NULL, envelope_at=NULL, envelope_by=NULL, updated_at=now() WHERE id=$1`, [rep.id]);
    await event(c, rep.id, 'SBLOCCATO', `Annullata registrazione busta ${rep.envelope_code || ''}`.trim(), req.user.id);
  });
  await audit(req, 'REPORT_UNLOCK', 'report', rep.id);
  res.json(await fullReport(rep.id));
}));

// Elaborazione distinta PDF: CLOSED -> PROCESSED
r.post('/:id/process', countOnly, ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (rep.status !== 'CLOSED') throw bad('Per elaborare la distinta registra prima la busta Mondialpol');
  const full = await fullReport(rep.id);
  const company = await one('SELECT * FROM companies_v WHERE id=$1', [full.company_id]);
  const site = await one('SELECT * FROM sites_v WHERE id=$1', [full.site_id]);
  const revision = rep.slip_revision + 1;
  const number = `${company.code}-${site.code}-${full.report_date.replaceAll('-', '')}`;
  const processedAt = new Date();
  const pdf = await buildSlipPdf({ report: full, company, site, number, revision, processedBy: req.user.full_name, processedAt });
  const sha = crypto.createHash('sha256').update(pdf).digest('hex');
  await tx(async (c) => {
    await c.query(`UPDATE cash_reports SET status='PROCESSED', slip_number=$2, slip_revision=$3, slip_pdf=$4, slip_sha256=$5,
      processed_by=$6, processed_at=$7, updated_at=now() WHERE id=$1`, [rep.id, number, revision, pdf, sha, req.user.id, processedAt]);
    await event(c, rep.id, 'DISTINTA_ELABORATA', `Distinta ${number} rev. ${revision}`, req.user.id);
  });
  await audit(req, 'REPORT_PROCESS', 'report', rep.id, { number, revision, sha });
  res.json(await fullReport(rep.id));
}));

r.get('/:id/pdf', ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (!rep.slip_pdf) throw notFound('Distinta non ancora elaborata');
  res.type('application/pdf')
    .set('Content-Disposition', `inline; filename="Distinta_${rep.slip_number}_rev${rep.slip_revision}.pdf"`)
    .send(rep.slip_pdf);
}));

// Operazione logistica (amministratore di sede): PROCESSED -> PICKED_UP
// L'amministratore riceve la busta sigillata dalla logistica, la porta in cassaforte e registra chi l'ha consegnata.
r.post('/:id/pickup', requireRole(...REVIEW_ROLES), ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (rep.status !== 'PROCESSED') throw bad('L\'operazione logistica si registra dopo l\'elaborazione della distinta');
  const d = parse(z.object({ operator_name: z.string().trim().min(3).max(120), picked_at: z.string().datetime({ offset: true }).optional() }), req.body);
  const at = d.picked_at ? new Date(d.picked_at) : new Date();
  if (at > new Date(Date.now() + 5 * 60000)) throw bad('Data nel futuro');
  await tx(async (c) => {
    await c.query(`UPDATE cash_reports SET status='PICKED_UP', pickup_operator=$2, pickup_at=$3, pickup_registered_by=$4, updated_at=now() WHERE id=$1`,
      [rep.id, d.operator_name, at, req.user.id]);
    await event(c, rep.id, 'LOGISTICA', `Busta ricevuta in cassaforte. Operatore logistica: ${d.operator_name}`, req.user.id);
  });
  await audit(req, 'REPORT_PICKUP', 'report', rep.id, d);
  res.json(await fullReport(rep.id));
}));

// Riconteggio e verifica (amministratore di sede): PICKED_UP -> VERIFIED. Chiude il ciclo della rendicontazione.
r.post('/:id/verify', requireRole(...REVIEW_ROLES), ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (rep.status !== 'PICKED_UP' && !(rep.status === 'PROCESSED' && Number(rep.cash_to_deposit) === 0)) throw bad('Il riconteggio si registra dopo l\'operazione logistica');
  const d = parse(z.object({ amount: z.number().min(0), note: z.string().max(500).nullable().optional() }), req.body);
  const diff = Number((d.amount - Number(rep.cash_to_deposit)).toFixed(2));
  await tx(async (c) => {
    await c.query(`UPDATE cash_reports SET status='VERIFIED', verified_amount=$2, verified_at=now(), verified_by=$3, verified_note=$4, updated_at=now() WHERE id=$1`,
      [rep.id, d.amount, req.user.id, d.note || null]);
    await event(c, rep.id, 'VERIFICATO', `Riconteggio ${eur(d.amount)}${diff ? `, differenza ${eur(diff)}` : ', nessuna differenza'}${d.note ? `. ${d.note}` : ''}`, req.user.id);
    if (diff !== 0) {
      const nc = (await c.query(`INSERT INTO nonconformities (company_id, site_id, report_id, kind, severity, title, description, created_by)
        VALUES ($1,$2,$3,'ERRORE',$4,$5,$6,$7) RETURNING id`,
      [rep.company_id, rep.site_id, rep.id, Math.abs(diff) >= 50 ? 'ALTA' : 'MEDIA',
        `Differenza al riconteggio ${eur(diff)}`,
        `Busta ${rep.envelope_code || '-'}: distinta ${eur(rep.cash_to_deposit)}, riconteggiato ${eur(d.amount)}. Differenza ${eur(diff)}. Generata automaticamente al riconteggio.`,
        req.user.id])).rows[0];
      await event(c, rep.id, 'NC_AUTOMATICA', `Aperta non conformità #${nc.id}`, req.user.id);
    }
  });
  await audit(req, 'REPORT_VERIFY', 'report', rep.id, { ...d, diff });
  res.json(await fullReport(rep.id));
}));

// Annulla l'ultimo passaggio (amministratori): torna allo stato precedente, con motivazione
const PREV = { CLOSED: 'DRAFT', PROCESSED: 'CLOSED', PICKED_UP: 'PROCESSED', VERIFIED: 'PICKED_UP' };
r.post('/:id/undo', requireRole(...REVIEW_ROLES), ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  const d = parse(z.object({ reason: z.string().trim().min(5).max(500) }), req.body);
  if (rep.status === 'DEPOSITED') throw bad('Rendiconto incluso in un versamento: annulla prima il versamento');
  const prev = PREV[rep.status];
  if (!prev) throw bad('Nessun passaggio da annullare');
  await tx(async (c) => {
    const sets = { updated_at: 'now()' };
    let detail = `${STATUS_LABEL[rep.status]} annullato, torna a ${STATUS_LABEL[prev]}. ${d.reason}`;
    if (rep.status === 'CLOSED') Object.assign(sets, { status: "'DRAFT'", envelope_code: 'NULL', envelope_at: 'NULL', envelope_by: 'NULL' });
    if (rep.status === 'PROCESSED') Object.assign(sets, { status: "'CLOSED'", slip_pdf: 'NULL', processed_at: 'NULL', processed_by: 'NULL' });
    if (rep.status === 'PICKED_UP') Object.assign(sets, { status: "'PROCESSED'", pickup_operator: 'NULL', pickup_at: 'NULL', pickup_registered_by: 'NULL' });
    if (rep.status === 'VERIFIED') Object.assign(sets, { status: "'PICKED_UP'", verified_amount: 'NULL', verified_at: 'NULL', verified_by: 'NULL', verified_note: 'NULL' });
    if (rep.status === 'VERIFIED' && Number(rep.cash_to_deposit) === 0 && !rep.pickup_at) sets.status = "'PROCESSED'";
    await c.query(`UPDATE cash_reports SET ${Object.entries(sets).map(([k, v]) => `${k}=${v}`).join(', ')} WHERE id=$1`, [rep.id]);
    await event(c, rep.id, 'ANNULLATO', detail, req.user.id);
  });
  await audit(req, 'REPORT_UNDO', 'report', rep.id, { from: rep.status, to: prev, reason: d.reason });
  res.json(await fullReport(rep.id));
}));

// Riapertura completa (amministratori), solo prima dell'operazione logistica
r.post('/:id/reopen', requireRole(...REVIEW_ROLES), ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (!['CLOSED', 'PROCESSED'].includes(rep.status)) throw bad('Riapertura completa possibile solo prima dell\'operazione logistica. Usa "Annulla ultimo passaggio".');
  const d = parse(z.object({ reason: z.string().trim().min(5).max(500) }), req.body);
  await tx(async (c) => {
    await c.query(`UPDATE cash_reports SET status='DRAFT', envelope_code=NULL, envelope_at=NULL, envelope_by=NULL,
      slip_pdf=NULL, processed_at=NULL, processed_by=NULL, updated_at=now() WHERE id=$1`, [rep.id]);
    await event(c, rep.id, 'RIAPERTO', `${d.reason}${rep.slip_number ? ` (annullata distinta rev. ${rep.slip_revision}, busta ${rep.envelope_code || '-'})` : ''}`, req.user.id);
  });
  await audit(req, 'REPORT_REOPEN', 'report', rep.id, d);
  res.json(await fullReport(rep.id));
}));

// ---------- Scontrini POS dalla casella pos@ (v0.99.47) ----------
// La pagina del rendiconto in bozza chiama questo indirizzo ogni minuto e con "Recupera chiusura del …": la casella viene letta (al più
// una volta ogni 50 secondi in tutta la Suite) e tornano SOLO le chiusure con il TML della sede e la data del rendiconto. Il rendiconto
// non viene toccato: le righe le aggiunge la pagina, e si salvano con il resto. Si aspetta la lettura per 20 secondi al massimo; se la
// casella ha molti messaggi arretrati la lettura prosegue e il resto arriva al giro successivo.
r.post('/:id/pos-casella', countOnly, ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  let lettura = { letta: false, motivo: 'il rendiconto non è in bozza' };
  if (rep.status === 'DRAFT') lettura = await Promise.race([sincronizza({ forza: Boolean(req.body?.forza), userId: req.user.id }), new Promise((ok) => setTimeout(() => ok({ letta: false, in_corso: true, motivo: 'lettura in corso' }), 20_000))]);
  res.json({ ...(await statoCasella()), lettura, data: rep.report_date, ...(await chiusurePer(rep)) });
}));
r.get('/:id/pos-casella/:inboxId/file', ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  const x = await chiusuraDelRendiconto(rep, Number(req.params.inboxId));
  if (!x || !x.ha_file) throw notFound('Scontrino non trovato per questo rendiconto');
  const f = await one('SELECT file, mime, filename FROM pos_inbox WHERE id=$1', [x.id]);
  res.type(f.mime || 'application/octet-stream').set('Content-Disposition', `inline; filename="${String(f.filename || 'scontrino').replace(/[^\w.\- ]+/g, '_')}"`).send(f.file);
}));
// Collaudo (solo fuori produzione, solo amministratori): registra un file come se fosse arrivato a pos@
r.post('/pos-casella/simula', upload.single('file'), ah(async (req, res) => {
  if (process.env.NODE_ENV === 'production' || !isAdmin(req.user)) throw forbidden('Disponibile solo in collaudo');
  if (!req.file) throw bad('File mancante');
  res.json(await ingestAllegato({ fromEmail: req.body?.from || 'collaudo@esempio.test', subject: req.body?.subject || 'Collaudo', filename: req.file.originalname, mime: req.file.mimetype, buffer: req.file.buffer, simulato: true, userId: req.user.id }));
}));

// PDF del gestionale: caricamento, estrazione automatica degli importi, conferma
r.post('/:id/system-pdf', countOnly, upload.single('file'), ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (rep.status !== 'DRAFT') throw bad('Il file del gestionale si carica finché il rendiconto è in bozza');
  if (!req.file) throw bad('File mancante');
  if (req.file.mimetype !== 'application/pdf' && !req.file.originalname.toLowerCase().endsWith('.pdf')) throw bad('Serve un file PDF');
  let text = '';
  try {
    text = await pdfText(req.file.buffer);
  } catch { throw bad('PDF non leggibile'); }
  text = text.replace(/^-- \d+ of \d+ --$/gm, '');
  let extracted = extractCashFigures(text);
  // v0.99.82: seconda chiusura del giorno nella stessa sede con il tabulato dell'intera giornata: si tolgono i documenti già
  // presenti nel tabulato delle chiusure create prima di questa (letti dal loro PDF archiviato, se non hanno l'elenco salvato)
  if (extracted.format === 'analitico_fatturazione' && extracted.docs?.length) {
    const prima = await many(`SELECT r.id, r.system_extracted, r.system_pdf, u.full_name AS operatore FROM cash_reports r LEFT JOIN users_v u ON u.id = coalesce(r.operator_id, r.created_by)
       WHERE r.site_id=$1 AND r.report_date=$2 AND r.id < $3 AND r.system_pdf IS NOT NULL ORDER BY r.id`, [rep.site_id, rep.report_date, rep.id]);
    const gia = new Map();
    for (const p of prima) {
      let ex = p.system_extracted; if (typeof ex === 'string') { try { ex = JSON.parse(ex); } catch { ex = null; } }
      if (ex?.format === 'analitico_fatturazione' && !Array.isArray(ex.docs)) { try { ex = extractCashFigures((await pdfText(p.system_pdf)).replace(/^-- \d+ of \d+ --$/gm, '')); } catch { ex = null; } }
      if (ex?.format !== 'analitico_fatturazione') continue;
      // della chiusura precedente contano i documenti che le sono rimasti (se anche lei ne aveva tolti, quelli sono di un'altra ancora)
      const suoi = new Set(ex.tolti?.numeri || []);
      for (const d of ex.docs || []) if (!suoi.has(String(d.n)) && !gia.has(String(d.n))) gia.set(String(d.n), { tot: d.tot, report_id: p.id, operatore: p.operatore });
    }
    extracted = nettoAnalitico(extracted, gia);
  }
  await q(`UPDATE cash_reports SET system_pdf=$2, system_pdf_name=$3, system_pdf_at=now(), system_extracted=$4, updated_at=now() WHERE id=$1`,
    [rep.id, req.file.buffer, req.file.originalname, JSON.stringify(extracted)]);
  // tracciato riconosciuto: compila subito le sezioni del gestionale (contanti, POS, bonifici, totale); restano modificabili
  extracted.applied = false;
  extracted.date_mismatch = !!(extracted.date && extracted.date !== rep.report_date);
  // v0.99.67: il tabulato "analitico fatturazione" si applica solo se è di un giorno solo e quadra con la propria riga dei totali
  const leggibile = extracted.format === 'stampa_cassa' || (extracted.format === 'analitico_fatturazione' && !extracted.warnings?.length);
  if (extracted.format === 'analitico_fatturazione' && extracted.date_to && extracted.date_to !== extracted.date) extracted.date_mismatch = true;
  if (leggibile && !extracted.date_mismatch) {
    await q('UPDATE cash_reports SET expected_cash=$2, expected_pos=$3, expected_transfer=$4, expected_total=$5 WHERE id=$1', [rep.id, extracted.cash, extracted.pos, extracted.transfer, extracted.total]);
    extracted.applied = true;
  }
  // v0.99.66: bolli della giornata letti dalla riga "Totale bolli"
  if (!extracted.date_mismatch) await q('UPDATE cash_reports SET stamps_total=$2, stamps_source=$3 WHERE id=$1', [rep.id, extracted.stamps, extracted.stamps != null ? 'PDF' : 'NON_LETTO']);
  await q(`INSERT INTO report_events (report_id, event, detail, user_id) VALUES ($1,'GESTIONALE',$2,$3)`, [rep.id, `Caricato ${req.file.originalname}${extracted.total != null ? `, totale letto ${eur(extracted.total)}` : ', importi non riconosciuti'}${extracted.tolti ? `; tolti ${extracted.tolti.documenti} documenti della chiusura precedente per ${eur(extracted.tolti.totale)} (tabulato della giornata ${eur(extracted.giornata.totale)})` : ''}`, req.user.id]);
  await audit(req, 'REPORT_SYSTEM_PDF', 'report', rep.id, { file: req.file.originalname, extracted });
  res.json({ extracted, report: await fullReport(rep.id) });
}));

r.get('/:id/system-pdf', ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  const row = await one('SELECT system_pdf, system_pdf_name FROM cash_reports WHERE id=$1', [rep.id]);
  if (!row?.system_pdf) throw notFound('Nessun file del gestionale');
  res.type('application/pdf').set('Content-Disposition', `inline; filename="${row.system_pdf_name || 'gestionale.pdf'}"`).send(row.system_pdf);
}));

r.delete('/:id/system-pdf', countOnly, ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (rep.status !== 'DRAFT') throw bad('Modificabile solo in bozza');
  await q('UPDATE cash_reports SET system_pdf=NULL, system_pdf_name=NULL, system_pdf_at=NULL, system_extracted=NULL WHERE id=$1', [rep.id]);
  res.json({ ok: true });
}));

// Eliminazione: l'amministratore può eliminare qualsiasi rendiconto con motivazione; l'operatore solo le proprie bozze mai elaborate
r.delete('/:id', ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  const reason = String(req.body?.reason || req.query.reason || '').trim();
  if (rep.status === 'DEPOSITED') throw bad('Rendiconto incluso in un versamento: annulla prima il versamento');
  if (isAdmin(req.user)) {
    if (rep.status !== 'DRAFT' && reason.length < 5) throw bad('Indica la motivazione dell\'eliminazione (almeno 5 caratteri)');
  } else {
    if (rep.status !== 'DRAFT' || rep.slip_revision > 0) throw bad('Puoi eliminare solo bozze mai elaborate. Per gli altri casi chiedi a un amministratore.');
    if (rep.created_by !== req.user.id && rep.operator_id !== req.user.id) throw forbidden('Solo il titolare della cassa o un amministratore può eliminarla');
  }
  const snapshot = await fullReport(rep.id);
  delete snapshot.events;
  await q('DELETE FROM cash_reports WHERE id=$1', [rep.id]);
  await audit(req, 'REPORT_DELETE', 'report', rep.id, { reason: reason || null, status: rep.status, site: rep.site_name, date: rep.report_date,
    envelope: rep.envelope_code, slip: rep.slip_number, snapshot });
  res.json({ ok: true });
}));

// Modulo catena di custodia (dalla distinta elaborata in avanti)
r.get('/:id/custody.pdf', ah(async (req, res) => {
  const rep = await loadReport(req.user, Number(req.params.id));
  if (!['PROCESSED', 'PICKED_UP', 'VERIFIED', 'DEPOSITED'].includes(rep.status)) throw bad('Il modulo si genera dopo l\'elaborazione della distinta');
  const full = await fullReport(rep.id);
  const company = await one('SELECT * FROM companies_v WHERE id=$1', [full.company_id]);
  const site = await one('SELECT * FROM sites_v WHERE id=$1', [full.site_id]);
  const pdf = await buildCustodyPdf({ report: full, company, site, preparedBy: full.processed_by_name, preparedAt: full.processed_at });
  res.type('application/pdf').set('Content-Disposition', `inline; filename="Custodia_${rep.envelope_code || rep.slip_number}.pdf"`).send(pdf);
}));

export { STATUS_LABEL };
export default r;

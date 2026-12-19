// Business Hub v0.99.85 (CEO, 17/12/2026) · riorganizzazione sul modello Lead → Account → Opportunità → Contratto → Attività.
// Montate sotto /api/business/hub:
//   GET  /oggi                         cosa fare oggi, in un posto solo (azioni, offerte in attesa, posta, contratti, verifiche, gestionale)
//   GET  /gestionale/senza-account     clienti del gestionale (StudioLab/Synclab) che lavorano e non hanno un account nel Business Hub
//   GET  /accounts/:id/gestionale      tutto ciò che il gestionale sa del cliente (i cinque insiemi della Data API), in una lettura
//   GET  /accounts/:id/gestionale.xlsx gli stessi dati in un file
//   POST /accounts/:id/gestionale/aggiorna  aggiornamento immediato dal gestionale (clienti, accettazioni, documenti, listini)
// Sola lettura dei dati della Suite: nessuna tabella nuova, le cose restano una volta sola dove sono.
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { one, many } from '../db.js';
import { ah, bad, audit, todayRome } from '../lib/util.js';
import { getSettings } from '../lib/rules.js';
import { LINEE_KEYS, FASI, faseLabel, ultimoAvanzamento, giorniDa, inStallo } from '../lib/hub.js';
import { loadAccount } from './hub.js';
import { puoImpostareAttivo } from '../lib/hub.js';

const r = Router();
const n2 = (v) => (v == null ? null : Math.round(Number(v) * 100) / 100);
const giorno = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const piu = (iso, gg) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + gg); return d.toISOString().slice(0, 10); };
/** Primo giorno del mese di n mesi prima di quello di `iso`. */
export const meseFa = (iso, n) => { const y = Number(iso.slice(0, 4)); const m = Number(iso.slice(5, 7)) - 1 - n; const d = new Date(Date.UTC(y, m, 1)); return d.toISOString().slice(0, 10); };
const lineaDi = (req) => (LINEE_KEYS.includes(req.query.linea) ? req.query.linea : null);

// ------------------------------------------------------------------------------------------------------------------ Oggi
/** Regola pura: offerte in attesa = account in fase 4 o 5 la cui data di fase è più vecchia di `giorni`. */
export function offerteInAttesa(accounts, { oggi, giorni = 7 }) {
  return accounts.filter((a) => [4, 5].includes(Number(a.fase_corrente)) && !a.cliente_attivo).map((a) => {
    const d = a.phase_dates?.[a.fase_corrente] || a.phase_dates?.[4] || null;
    return { ...a, dal: d, giorni: d ? giorniDa(d, oggi) : null };
  }).filter((a) => a.giorni == null || a.giorni >= giorni).sort((x, y) => (y.giorni ?? 9999) - (x.giorni ?? 9999));
}

r.get('/oggi', ah(async (req, res) => {
  const linea = lineaDi(req);
  const mie = req.query.mie === '1';
  const io = req.suiteUser?.id || null;
  const s = await getSettings();
  const soglia = Number(s.hub_stallo_giorni) || 45;
  const oggi = todayRome();
  const acc = (await many(`SELECT a.id, a.organization_id, o.name AS org_name, a.linea, a.fase_corrente, a.phase_dates, a.cliente_attivo, a.prospect, a.priorita, a.fatturato_fy_atteso,
      a.prossima_azione, a.data_prossima_azione, a.owner_user_id, uo.full_name AS owner_name, coalesce(o.city, a.sedi->0->>'citta') AS citta
    FROM accounts a JOIN public.organizations o ON o.id=a.organization_id LEFT JOIN public.users uo ON uo.id=a.owner_user_id
   WHERE ($1::text IS NULL OR a.linea=$1) AND ($2::int IS NULL OR a.owner_user_id=$2)`, [linea, mie ? io : null]))
    .map((a) => { const ua = ultimoAvanzamento(a.phase_dates); return { ...a, fase_label: faseLabel(a.fase_corrente), ultimo_avanzamento: ua, giorni_da_avanzamento: giorniDa(ua, oggi), stallo: inStallo(a, soglia, oggi) }; });
  const ids = acc.map((a) => a.id);
  const azioni = acc.filter((a) => a.data_prossima_azione && giorno(a.data_prossima_azione) <= piu(oggi, 3))
    .map((a) => ({ ...a, data_prossima_azione: giorno(a.data_prossima_azione), scaduta: giorno(a.data_prossima_azione) < oggi, oggi: giorno(a.data_prossima_azione) === oggi }))
    .sort((x, y) => x.data_prossima_azione.localeCompare(y.data_prossima_azione));
  const offerte = offerteInAttesa(acc, { oggi, giorni: 7 });
  const stalli = acc.filter((a) => a.stallo).sort((x, y) => (y.giorni_da_avanzamento || 0) - (x.giorni_da_avanzamento || 0));
  const senzaOwner = acc.filter((a) => !a.owner_user_id && a.fase_corrente >= 1 && a.fase_corrente <= 6);
  const senzaAzione = acc.filter((a) => a.fase_corrente >= 1 && a.fase_corrente <= 5 && !a.cliente_attivo && !a.data_prossima_azione);
  const daConfermare = await many(`SELECT DISTINCT ON (a.id) a.id, o.name AS org_name, a.linea, x.oggetto, x.at FROM activities x JOIN accounts a ON a.id=x.account_id JOIN public.organizations o ON o.id=a.organization_id
     WHERE x.esito='DA_CONFERMARE' AND NOT a.cliente_attivo AND a.id = ANY($1::int[]) ORDER BY a.id, x.at DESC`, [ids]);
  const daVerificare = await many(`SELECT a.id, o.name AS org_name, a.linea, count(*)::int AS n FROM documenti d JOIN accounts a ON a.id=d.account_id JOIN public.organizations o ON o.id=a.organization_id
     WHERE d.da_verificare AND a.id = ANY($1::int[]) GROUP BY a.id, o.name, a.linea ORDER BY o.name`, [ids]);
  const criticita = await many(`SELECT k.id, k.account_id, k.gravita, k.titolo, k.aperta_at, o.name AS org_name, a.linea FROM criticita k JOIN accounts a ON a.id=k.account_id JOIN public.organizations o ON o.id=a.organization_id
     WHERE k.chiusa_at IS NULL AND a.id = ANY($1::int[]) ORDER BY CASE k.gravita WHEN 'CRITICA' THEN 0 WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END, k.aperta_at LIMIT 30`, [ids]);
  // la posta e i contratti non hanno owner: si mostrano per linea anche con "solo i miei"
  const email = await many(`SELECT id, linea, received_at, from_email, from_name, subject FROM email_in WHERE stato='DA_ASSEGNARE' AND ($1::text IS NULL OR linea=$1) ORDER BY received_at DESC LIMIT 12`, [linea]);
  const nEmail = (await one(`SELECT count(*)::int AS n FROM email_in WHERE stato='DA_ASSEGNARE' AND ($1::text IS NULL OR linea=$1)`, [linea])).n;
  const contratti = await many(`SELECT c.id, c.protocol, c.kind, c.status, c.end_date, o.name AS org_name, (c.end_date - CURRENT_DATE)::int AS giorni,
      (SELECT a.id FROM accounts a WHERE a.organization_id=c.org_id AND a.linea=c.kind LIMIT 1) AS account_id
    FROM contracts c JOIN public.organizations o ON o.id=c.org_id
   WHERE c.status IN ('FIRMATO','AUTORIZZATO','ATTIVO') AND c.end_date IS NOT NULL AND c.end_date <= CURRENT_DATE + 60 AND ($1::text IS NULL OR c.kind=$1) ORDER BY c.end_date LIMIT 40`, [linea]);
  const proposte = await many(`SELECT c.id, c.protocol, c.kind, c.status, c.updated_at, o.name AS org_name, (CURRENT_DATE - c.updated_at::date)::int AS giorni,
      (SELECT a.id FROM accounts a WHERE a.organization_id=c.org_id AND a.linea=c.kind LIMIT 1) AS account_id
    FROM contracts c JOIN public.organizations o ON o.id=c.org_id
   WHERE c.status IN ('BOZZA','PROPOSTA') AND ($1::text IS NULL OR c.kind=$1) ORDER BY c.updated_at LIMIT 40`, [linea]);
  // gestionale: clienti attivi in ritardo sul pro quota e clienti che lavorano senza account (solo Service e Medicina del Lavoro)
  let gestionale = { disponibile: false, nota: null, in_ritardo: [], senza_account: 0 };
  if (!linea || linea !== 'PP') {
    try {
      const attivi = acc.filter((a) => a.cliente_attivo && ['SRV', 'MDL'].includes(a.linea));
      if (attivi.length) {
        const { correlazioneAccounts } = await import('../lib/synclabAccount.js');
        const c = await correlazioneAccounts(attivi, { oggi });
        gestionale.disponibile = c.disponibile; gestionale.nota = c.nota;
        gestionale.in_ritardo = attivi.map((a) => ({ a, x: c.per_account.get(a.id) })).filter(({ x }) => x && ['GIALLO', 'ROSSO'].includes(x.semaforo))
          .map(({ a, x }) => ({ id: a.id, org_name: a.org_name, linea: a.linea, semaforo: x.semaforo, maturato: x.maturato, pro_quota: x.pro_quota?.importo ?? null, scostamento_pct: x.scostamento_pct }))
          .sort((x, y) => (x.scostamento_pct ?? 0) - (y.scostamento_pct ?? 0));
      }
      gestionale.senza_account = (await senzaAccount()).length;
    } catch (e) { gestionale.nota = `Gestionale: lettura non riuscita (${e.message})`; }
  }
  let richiamo = null;
  if (!linea || linea === 'SRV') { try { richiamo = await (await import('../lib/richiamo.js')).anteprimaRichiamo(); } catch { richiamo = null; } }
  let pp = null;
  if (!linea || linea === 'PP') { try { pp = await (await import('../lib/puntoPrelievi.js')).promemoriaPP(); } catch { pp = null; } }
  res.json({
    linea, mie, oggi, soglia_stallo: soglia,
    conta: { azioni_scadute: azioni.filter((a) => a.scaduta).length, azioni_oggi: azioni.filter((a) => a.oggi).length, offerte: offerte.length, email: nEmail, contratti: contratti.length,
      da_confermare: daConfermare.length, da_verificare: daVerificare.length, stalli: stalli.length, senza_owner: senzaOwner.length, senza_azione: senzaAzione.length, criticita: criticita.length,
      in_ritardo: gestionale.in_ritardo.length, senza_account: gestionale.senza_account, proposte: proposte.length },
    azioni: azioni.slice(0, 60), offerte: offerte.slice(0, 40), stalli: stalli.slice(0, 30), senza_owner: senzaOwner.slice(0, 30), senza_azione: senzaAzione.slice(0, 30),
    da_confermare: daConfermare, da_verificare: daVerificare, criticita, email, contratti, proposte, gestionale, richiamo, pp,
  });
}));

// ------------------------------------------------------------------------------------------- Analisi: conversione e previsione
// v0.99.86 · conversione per fase (tassi e tempi mediani) e previsione pesata della pipeline per fase, mese di firma attesa e owner.
r.get('/analisi', ah(async (req, res) => {
  const linea = lineaDi(req);
  const { previsione } = await import('../lib/analisi.js');
  const acc = await many(`SELECT a.id, o.name AS org_name, a.linea, a.fase_corrente, a.phase_dates, a.cliente_attivo, a.fatturato_fy_atteso, uo.full_name AS owner_name
    FROM accounts a JOIN public.organizations o ON o.id=a.organization_id LEFT JOIN public.users uo ON uo.id=a.owner_user_id WHERE ($1::text IS NULL OR a.linea=$1)`, [linea]);
  const oggi = todayRome();
  const attivi = acc.filter((a) => a.cliente_attivo);
  res.json({ linea, oggi, fasi: FASI, ...previsione(acc, { oggi, mesi: 6 }), attivi: { n: attivi.length, valore: attivi.reduce((t, a) => t + Number(a.fatturato_fy_atteso || 0), 0) }, account: acc.length });
}));

// ------------------------------------------------------------------------------------------- Gestionale: clienti senza account
/** Clienti attivi del gestionale con accettazioni negli ultimi 90 giorni e nessun account Service o Medicina del Lavoro. */
/**
 * v0.99.95 (CEO 19/12/2026: "non posso cliccarci o entrarci! Dove devo attivarli?"): i clienti che lavorano nel gestionale (accettazioni
 * negli ultimi 12 mesi) e non sono ancora clienti attivi nel Business Hub: senza Legal entity, senza account, oppure con l'account non
 * ancora attivato. Esclusi quelli tolti a mano dal perimetro (Escludi). Ogni riga porta l'account, se c'è, per poterci entrare.
 */
export async function senzaAccount() {
  return many(`SELECT v.client_id, v.client_code, v.legal_name, v.vat_number, v.stato_abbinamento, v.organization_id, o.name AS org_name, c.city, c.province, c.email,
      x.accettazioni, x.ultima, x.prima, x.mdl, a.id AS account_id, a.linea AS account_linea, coalesce(a.cliente_attivo, FALSE) AS cliente_attivo
    FROM synclab.clients_td v
    JOIN synclab.clients c ON c.instance_id=v.instance_id AND c.id=v.client_id
    JOIN LATERAL (SELECT count(*)::int AS accettazioni, max(r.date) AS ultima, min(r.date) AS prima, count(*) FILTER (WHERE r.occupational_medicine)::int AS mdl FROM synclab.requests r
                   WHERE r.instance_id=v.instance_id AND r.client_id=v.client_id AND r.disponibilita='ATTIVO' AND r.deleted_at IS NULL AND r.date >= CURRENT_DATE - 365) x ON x.accettazioni > 0
    LEFT JOIN public.organizations o ON o.id=v.organization_id
    LEFT JOIN LATERAL (SELECT a.id, a.linea, a.cliente_attivo FROM accounts a WHERE a.organization_id=v.organization_id AND a.linea IN ('SRV','MDL') ORDER BY a.cliente_attivo DESC, a.id LIMIT 1) a ON TRUE
   WHERE v.disponibilita='ATTIVO' AND coalesce(v.active, TRUE) AND (o.id IS NULL OR o.kind='CLIENTE') AND v.perimetro_forzato IS DISTINCT FROM FALSE
     AND NOT coalesce(a.cliente_attivo, FALSE)
   ORDER BY x.accettazioni DESC, v.legal_name LIMIT 300`).catch(() => []);
}
r.get('/gestionale/senza-account', ah(async (req, res) => res.json({ righe: await senzaAccount(), puo_attivare: puoImpostareAttivo(req.user?.role, req.suiteUser?.level) })));
// Apre l'account di un cliente del gestionale: Legal entity e sede service dai dati del gestionale (se mancano), abbinamento, scheda.
r.post('/gestionale/:clientId/apri', ah(async (req, res) => {
  const c = await one(`SELECT c.instance_id, c.id AS client_id, c.client_code, c.legal_name, c.vat_number, c.fiscal_code, c.address, c.city, c.province, c.postal_code, c.phone1, c.email, c.invoice_email, c.active,
      m.organization_id, m.site_id FROM synclab.clients c LEFT JOIN synclab.client_map m ON m.instance_id=c.instance_id AND m.client_id=c.id WHERE c.id=$1 AND c.disponibilita='ATTIVO' ORDER BY c.instance_id LIMIT 1`, [req.params.clientId]);
  if (!c) throw bad('Cliente del gestionale non trovato');
  if (!String(c.legal_name || '').trim() || !String(c.client_code || '').trim()) throw bad('Il cliente del gestionale non ha ragione sociale o codice');
  let orgId = c.organization_id;
  if (!orgId) {
    const A = await import('../../../lib/synclab/abbinamenti.js');
    const cr = await A.creaDaClient(c, { req, userId: req.suiteUser?.id || null });
    orgId = cr.org.id;
    await A.abbinaManuale({ clientId: c.client_id, organizationId: orgId, siteId: cr.site?.id || null, userId: req.suiteUser?.id || null, req, origine: 'Business Hub > Dal gestionale' });
  }
  const { creaScheda } = await import('../lib/schedeAnagrafica.js');
  const sc = await creaScheda(orgId, { linea: /^MDL/i.test(c.client_code) ? 'MDL' : 'SRV', fonte: 'gestionale', userId: req.user.id });
  await audit(req, 'HUB_DAL_GESTIONALE', 'account', sc.account_id, { client_code: c.client_code, creato: sc.creato });
  if (c.organization_id) (await import('../../../lib/synclab/abbinamenti.js')).fattureAlRecuperoCrediti().catch(() => {});
  res.json({ account_id: sc.account_id, creato: sc.creato, organization_id: orgId });
}));
// Toglie dall'elenco un codice del gestionale che non è un cliente (es. PROVA): fuori dal perimetro, non viene più proposto né creato.
r.post('/gestionale/:clientId/escludi', ah(async (req, res) => {
  if (!puoImpostareAttivo(req.user?.role, req.suiteUser?.level)) throw Object.assign(new Error('Riservato al CEO o a un Admin del modulo'), { status: 403 });
  const c = await one(`SELECT instance_id, id, client_code FROM synclab.clients WHERE id=$1 ORDER BY instance_id LIMIT 1`, [req.params.clientId]);
  if (!c) throw bad('Cliente del gestionale non trovato');
  const { q: run } = await import('../../../db.js');
  await run(`INSERT INTO synclab.client_map (instance_id, client_id, organization_id, site_id, fonte, perimetro_b2b, note, updated_by) VALUES ($1,$2,NULL,NULL,'MANUALE',FALSE,$3,$4)
     ON CONFLICT (instance_id, client_id) DO UPDATE SET fonte='MANUALE', perimetro_b2b=FALSE, note=EXCLUDED.note, updated_by=EXCLUDED.updated_by, updated_at=now()`, [c.instance_id, c.id, 'Escluso dal Business Hub: non è un cliente', req.suiteUser?.id || null]);
  await audit(req, 'HUB_GESTIONALE_ESCLUSO', 'synclab_client', null, { client_code: c.client_code });
  res.json({ ok: true });
}));

// ------------------------------------------------------------------------------------------- Gestionale: scheda del cliente
const CAMPI_ANAGRAFICA = [['vat_number', 'Partita IVA', 'vat_number'], ['address', 'Indirizzo', 'address'], ['postal_code', 'CAP', 'zip'], ['city', 'Comune', 'city'], ['province', 'Provincia', 'province'], ['phone1', 'Telefono', 'phone'], ['email', 'Email', 'email']];
const normTxt = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Regola pura: differenze tra l'anagrafica della Suite e quella del gestionale, campo per campo (vuoti e uguali esclusi). */
export function differenzeAnagrafica(org, client) {
  return CAMPI_ANAGRAFICA.map(([kc, etichetta, ko]) => ({ campo: etichetta, suite: org?.[ko] ?? null, gestionale: client?.[kc] ?? null }))
    .filter((d) => d.gestionale && normTxt(d.suite) !== normTxt(d.gestionale)).map((d) => ({ ...d, manca: !d.suite }));
}

export async function gestionaleDiAccount(a, { mesi = 24 } = {}) {
  const oggi = todayRome();
  const L = await import('../../../lib/synclab/letture.js');
  const disp = await L.disponibilita();
  if (!disp) return { disponibile: false, motivo: 'La copia dei dati del gestionale non è attiva (Amministrazione > Connettori > StudioLAB > Dati Synclab)' };
  const clients = await many(`SELECT c.instance_id, c.id AS client_id, c.client_code, c.legal_name, c.vat_number, c.fiscal_code, c.address, c.city, c.province, c.postal_code, c.phone1, c.phone2, c.email, c.invoice_email,
      c.non_conformity_email, c.active, c.operating_company, c.site_description, c.site_address, c.site_city, c.price_list_id, c.extra_price_list_id, c.first_seen_at, c.updated_at, v.stato_abbinamento, v.perimetro_b2b,
      (SELECT l.code || coalesce(' · ' || l.description, '') FROM synclab.price_lists l WHERE l.instance_id=c.instance_id AND l.id=c.price_list_id) AS listino_base,
      (SELECT count(*)::int FROM synclab.price_list_items i WHERE i.instance_id=c.instance_id AND i.price_list_id=c.price_list_id) AS listino_righe,
      (SELECT l.code || coalesce(' · ' || l.description, '') FROM synclab.price_lists l WHERE l.instance_id=c.instance_id AND l.id=c.extra_price_list_id) AS listino_extra
    FROM synclab.clients_td v JOIN synclab.clients c ON c.instance_id=v.instance_id AND c.id=v.client_id
   WHERE v.organization_id=$1 AND v.disponibilita='ATTIVO' ORDER BY c.client_code`, [a.organization_id]);
  const stato = await (await import('../../../lib/synclab/sync.js')).statoSincronizzazione().catch(() => null);
  const aggiornamento = Object.fromEntries((stato?.insiemi || []).map((i) => [i.dataset, { nome: i.nome, abilitato: i.abilitato, alle: i.ambito?.checkpoint_at || null, record: i.locali?.attivi ?? null }]));
  const base = { disponibile: true, oggi, clients, aggiornamento, in_corso: Boolean(stato?.in_corso), intraday_minuti: stato?.impostazioni?.sync_intraday_minuti ?? null };
  if (!clients.length) return { ...base, abbinato: false, motivo: 'La Legal entity non è abbinata a un cliente del gestionale: abbinala dalla scheda Panoramica ("Abbina al cliente del gestionale")' };
  const org = await one('SELECT name, vat_number, address, zip, city, province, phone, email FROM public.organizations WHERE id=$1', [a.organization_id]);
  const da = meseFa(oggi, mesi - 1);
  const scheda = await L.schedaClienteSynclab({ chiave: String(a.organization_id), da, a: oggi });
  const cid = clients.map((c) => c.client_id); const inst = clients[0].instance_id;
  const stati = await L.statiErogati();
  // tempi di refertazione: dalla creazione dell'accettazione al referto, per mese (solo accettazioni con il referto)
  const tempi = await many(`SELECT to_char(r.date, 'YYYY-MM') AS mese, count(*)::int AS accettazioni, count(r.report_at_local)::int AS refertate,
      round((avg(extract(epoch FROM (r.report_at_local - r.created_at_local)) / 3600) FILTER (WHERE r.report_at_local >= r.created_at_local))::numeric, 1) AS ore_medie,
      round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (r.report_at_local - r.created_at_local)) / 3600) FILTER (WHERE r.report_at_local >= r.created_at_local))::numeric, 1) AS ore_mediana,
      round((percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM (r.report_at_local - r.created_at_local)) / 3600) FILTER (WHERE r.report_at_local >= r.created_at_local))::numeric, 1) AS ore_p90
    FROM synclab.requests r WHERE r.instance_id=$1 AND r.client_id = ANY($2::text[]) AND r.disponibilita='ATTIVO' AND r.deleted_at IS NULL AND r.state = ANY($3::int[]) AND r.date >= $4::date
   GROUP BY 1 ORDER BY 1`, [inst, cid, stati, meseFa(oggi, 11)]);
  const mix = await one(`SELECT count(*)::int AS accettazioni, count(*) FILTER (WHERE r.occupational_medicine)::int AS medicina_lavoro, min(r.date) AS prima, max(r.date) AS ultima,
      count(DISTINCT r.date)::int AS giorni_con_accettazioni, count(*) FILTER (WHERE r.date >= CURRENT_DATE - 30)::int AS ultimi_30, count(*) FILTER (WHERE r.date >= CURRENT_DATE - 60 AND r.date < CURRENT_DATE - 30)::int AS precedenti_30
    FROM synclab.requests r WHERE r.instance_id=$1 AND r.client_id = ANY($2::text[]) AND r.disponibilita='ATTIVO' AND r.deleted_at IS NULL AND r.state = ANY($3::int[])`, [inst, cid, stati]);
  const tipi = await many(`SELECT coalesce(nullif(r.patient_type, ''), 'non indicato') AS tipo, count(*)::int AS n FROM synclab.requests r
     WHERE r.instance_id=$1 AND r.client_id = ANY($2::text[]) AND r.disponibilita='ATTIVO' AND r.deleted_at IS NULL AND r.state = ANY($3::int[]) AND r.date >= CURRENT_DATE - 365 GROUP BY 1 ORDER BY 2 DESC`, [inst, cid, stati]);
  const giorniSenza = mix?.ultima ? giorniDa(giorno(mix.ultima), oggi) : null;
  const variazione = mix && mix.precedenti_30 > 0 ? Math.round(((mix.ultimi_30 - mix.precedenti_30) / mix.precedenti_30) * 100) : null;
  const avvisi = [];
  if (giorniSenza != null && giorniSenza > 30 && a.cliente_attivo) avvisi.push({ tono: 'red', testo: `Nessuna accettazione da ${giorniSenza} giorni (ultima il ${giorno(mix.ultima).split('-').reverse().join('/')})` });
  if (variazione != null && variazione <= -30) avvisi.push({ tono: 'amber', testo: `Accettazioni in calo del ${Math.abs(variazione)}% negli ultimi 30 giorni rispetto ai 30 precedenti (${mix.ultimi_30} contro ${mix.precedenti_30})` });
  const diff = differenzeAnagrafica(org, clients[0]);
  if (diff.length) avvisi.push({ tono: 'grey', testo: `${diff.length} dati anagrafici diversi tra Suite e gestionale` });
  if (clients.some((c) => c.active === false)) avvisi.push({ tono: 'amber', testo: 'Nel gestionale il cliente risulta non attivo' });
  if (!clients.some((c) => c.price_list_id)) avvisi.push({ tono: 'amber', testo: 'Nel gestionale il cliente non ha un listino assegnato' });
  return { ...base, abbinato: true, periodo: scheda.periodo, andamento: scheda.andamento, totale: scheda.totale, esami: scheda.esami, prezzi: scheda.prezzi, documenti: scheda.documenti, giornaliero: scheda.giornaliero,
    tempi: tempi.map((t) => ({ ...t, ore_medie: n2(t.ore_medie), ore_mediana: n2(t.ore_mediana), ore_p90: n2(t.ore_p90) })),
    mix: mix ? { ...mix, prima: giorno(mix.prima), ultima: giorno(mix.ultima), giorni_senza: giorniSenza, variazione_30: variazione, tipi } : null,
    anagrafica: { suite: org, differenze: diff }, avvisi, fonte: L.fonteProduzione(stati, aggiornamento.requests?.alle || null, await L.scontoTestata()) };
}

r.get('/accounts/:id/gestionale', ah(async (req, res) => {
  const a = await loadAccount(req.params.id);
  if (!['SRV', 'MDL'].includes(a.linea)) return res.json({ disponibile: false, motivo: 'Il gestionale di laboratorio riguarda i clienti Service e Medicina del Lavoro' });
  res.json(await gestionaleDiAccount(a));
}));

r.get('/accounts/:id/gestionale.xlsx', ah(async (req, res) => {
  const a = await loadAccount(req.params.id);
  const g = ['SRV', 'MDL'].includes(a.linea) ? await gestionaleDiAccount(a) : { disponibile: false };
  if (!g.disponibile || !g.abbinato) throw bad(g.motivo || 'Nessun dato del gestionale per questo cliente');
  const wb = new ExcelJS.Workbook(); wb.creator = 'Suite TD · Business Hub';
  const foglio = (nome, colonne, righe) => {
    const ws = wb.addWorksheet(nome, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = colonne.map(([header, key, width, numFmt]) => ({ header, key, width: width || 16, style: numFmt ? { numFmt } : {} }));
    righe.forEach((x) => ws.addRow(x));
    const h = ws.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1C505E' } }; });
    return ws;
  };
  const E = '#,##0.00 "€"';
  foglio('Anagrafica', [['Codice', 'client_code', 12], ['Ragione sociale', 'legal_name', 40], ['Partita IVA', 'vat_number', 16], ['Codice fiscale', 'fiscal_code', 18], ['Indirizzo', 'address', 34], ['CAP', 'postal_code', 8], ['Comune', 'city', 20], ['Prov.', 'province', 7],
    ['Telefono', 'phone1', 16], ['Telefono 2', 'phone2', 16], ['Email', 'email', 30], ['Email fatture', 'invoice_email', 30], ['Email non conformità', 'non_conformity_email', 30], ['Attivo', 'attivo', 8], ['Listino base', 'listino_base', 30], ['Listino extra', 'listino_extra', 30]],
  g.clients.map((c) => ({ ...c, attivo: c.active === false ? 'no' : 'sì' })));
  foglio('Andamento mensile', [['Mese', 'mese', 10], ['Accettazioni', 'accettazioni', 14], ['Esami', 'esami', 10], ['Produzione', 'valore', 16, E], ['Documenti emessi', 'doc', 18, E]],
    g.andamento.map((m) => ({ mese: m.mese, accettazioni: m.accettazioni ?? null, esami: m.esami ?? null, valore: m.valore == null ? null : Number(m.valore), doc: m.documenti?.fatturato == null ? null : Number(m.documenti.fatturato) })));
  foglio('Esami più richiesti', [['Codice', 'codice', 12], ['Descrizione', 'descrizione', 46], ['Esami', 'esami', 10], ['Accettazioni', 'accettazioni', 14], ['Valore', 'valore', 16, E], ['Prezzo medio', 'prezzo_medio', 14, E]], g.esami);
  foglio('Tempi di refertazione', [['Mese', 'mese', 10], ['Accettazioni', 'accettazioni', 14], ['Refertate', 'refertate', 12], ['Ore medie', 'ore_medie', 12], ['Ore mediana', 'ore_mediana', 12], ['Ore 90° percentile', 'ore_p90', 18]], g.tempi);
  foglio('Documenti', [['Numero', 'invoice_number', 16], ['Data', 'date', 12], ['Tipo', 'document_type', 16], ['Classe', 'classe', 16], ['Contributo netto', 'contributo', 16, E], ['Totale', 'total', 16, E]],
    g.documenti.map((d) => ({ ...d, date: giorno(d.date) })));
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  await audit(req, 'HUB_GESTIONALE_XLSX', 'account', a.id, { clients: g.clients.length });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="gestionale_${String(a.org_name).replace(/[^A-Za-z0-9]+/g, '_').slice(0, 40)}_${todayRome()}.xlsx"`);
  res.send(buf);
}));

// Aggiornamento immediato: i delta degli insiemi che riguardano il cliente, uno dopo l'altro, in coda con i cicli automatici. Parte e
// risponde subito: la pagina rilegge lo stato ("aggiornato alle").
let aggiornamentoInCorso = null;
r.post('/accounts/:id/gestionale/aggiorna', ah(async (req, res) => {
  const a = await loadAccount(req.params.id);
  const S = await import('../../../lib/synclab/sync.js');
  const imp = await S.impostazioni();
  if (!imp.data_api_enabled) throw bad('La Data API del gestionale non è abilitata (Amministrazione > Connettori > StudioLAB > Dati Synclab)');
  if (aggiornamentoInCorso) return res.status(202).json({ avviato: false, in_corso: true, da: aggiornamentoInCorso });
  aggiornamentoInCorso = new Date().toISOString();
  const insiemi = ['clients', 'requests', 'invoices', 'price-lists'].filter((d) => imp.datasets.includes(d));
  (async () => { for (const d of insiemi) { try { await S.eseguiCiclo(d, { modo: 'DELTA', origine: 'MANUALE' }); } catch (e) { console.warn(`[business:gestionale] ${d}: ${e.message}`); } } })().finally(() => { aggiornamentoInCorso = null; });
  await audit(req, 'HUB_GESTIONALE_AGGIORNA', 'account', a.id, { insiemi });
  res.status(202).json({ avviato: true, insiemi });
}));

export { FASI };
export default r;

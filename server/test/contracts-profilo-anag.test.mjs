// v0.99.23 · Gestione del Personale, profilo ANAG (CEO, 29/11/2026): chi amministra le sedi inserisce i dipendenti (anagrafica, sede,
// ruolo) ma non vede e non decide nulla di retributivo o contrattuale. Sui liberi professionisti fa ciò che fa il profilo LP.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Profilo ANAG', { skip: SALTA }, () => {
  let H, S, db, O, A, d, id = {};
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite(); db = new pg.Client({ connectionString: S.url }); await db.connect();
    d = await H.datiProva(S.base); O = d.o;
    const email = 'rosa.anagtest@toscanadiagnostica.it';
    const p = await O.post('/api/people', { kind: 'DIPENDENTE', status: 'ATTIVO', last_name: 'Anagtest', first_name: 'Rosa', email, site_id: d.site.hq });
    const u = await O.post('/api/users', { person_id: p.j.id, email, level: 'ADMIN', send_invite: false, grants: [] });
    const uid = u.j?.id ?? u.j?.user?.id ?? (await db.query('SELECT id FROM public.users WHERE lower(email)=$1', [email])).rows[0].id;
    assert.ok((await O.put(`/api/users/${uid}`, { level: 'ADMIN', status: 'ACTIVE', auth_provider: 'LOCAL' })).s < 300);
    const rp = await O.post(`/api/users/${uid}/reset-password`, {});
    assert.equal((await O.post('/api/travaso/contracts/run')).s, 200);
    assert.equal((await O.put(`/api/users/${uid}/grants/contracts`, { profile: 'ANAG', scopes: [] })).s, 200, 'il profilo lo assegna il titolare');
    A = await H.entra(H.client(S.base), email, rp.j.temporaryPassword, 'Anag-Test-2026xy');
    // un dipendente con contratto e retribuzione, un libero professionista con compenso, un tirocinante
    const dip = await O.post('/api/contracts/resources', { person: { kind: 'DIPENDENTE', status: 'ATTIVO', last_name: 'Pagato', first_name: 'Piero', site_id: d.site.hq, iban: 'IT60X0542811101000000123456', notes: 'nota riservata HR' }, employment: { contract_type: 'TIND', level: '3', job_title: 'Impiegato', ral: 31000, weekly_hours: 40, start_date: '2026-01-01' } });
    assert.equal(dip.s, 201, dip.text); id.dip = dip.j.id;
    const lp = await O.post('/api/contracts/resources', { person: { kind: 'LP', status: 'ATTIVO', last_name: 'Libero', first_name: 'Luca', site_id: d.site.pp1 }, lp: { profession: 'Psicologo', fees: [{ type: 'FISSO', description: 'Fisso', amount: 1000, unit: 'mese' }], est_monthly_cost: 1000 } });
    assert.equal(lp.s, 201, lp.text); id.lp = lp.j.id;
  }, { timeout: 300000 });
  after(async () => { await db?.end(); await S?.stop(); });

  test('elenco: tutte le persone, ma dei dipendenti nessun dato economico; filtro per sede', async () => {
    const l = await A.get('/api/contracts/resources');
    assert.equal(l.s, 200);
    const dip = l.j.find((x) => x.id === id.dip), lp = l.j.find((x) => x.id === id.lp);
    assert.ok(dip && lp);
    for (const k of ['ral', 'ral_current', 'cost_annual', 'cost_monthly', 'cost_year', 'level', 'contract_type', 'iban', 'notes', 'weekly_hours']) assert.equal(dip[k], undefined, k);
    assert.equal(dip.job_title, 'Impiegato'); assert.ok(dip.site_name);
    assert.equal(Number(lp.cost_monthly), 1000, 'dei liberi professionisti i compensi sì, come il profilo LP');
    assert.ok(!JSON.stringify(dip).includes('31000'));
    const perSede = await A.get(`/api/contracts/resources?site_id=${d.site.pp1}`);
    assert.deepEqual(perSede.j.map((x) => x.id), [id.lp]);
    // il titolare continua a vedere tutto
    assert.equal(Number((await O.get('/api/contracts/resources')).j.find((x) => x.id === id.dip).ral), 31000);
  });

  test('scheda del dipendente: solo anagrafica, sede e ruolo', async () => {
    const r = await A.get(`/api/contracts/resources/${id.dip}`);
    assert.equal(r.s, 200); assert.equal(r.j.solo_anagrafica, true);
    assert.deepEqual(Object.keys(r.j.employment).sort(), ['job_title', 'start_date', 'work_site', 'work_site_id', 'work_site_name']);
    assert.equal(r.j.payroll, null); assert.deepEqual([r.j.letters, r.j.documents, r.j.attachments, r.j.deadlines], [[], [], [], []]);
    const testo = JSON.stringify(r.j);
    for (const vietato of ['31000', 'IT60X', 'nota riservata', '"ral"', '"base_pay"', '"level"']) assert.ok(!testo.includes(vietato), vietato);
    assert.equal((await A.get(`/api/contracts/resources/${id.lp}`)).j.lp.fees.length, 1, 'la scheda del libero professionista resta completa');
  });

  test('inserimento e modifica: anagrafica, sede, categoria e ruolo sì; contratto e retribuzione no', async () => {
    const no = await A.post('/api/contracts/resources', { person: { kind: 'DIPENDENTE', last_name: 'Nuovo', first_name: 'Nino', site_id: d.site.hq }, employment: { ral: 50000 } });
    assert.equal(no.s, 403, 'con il contratto dentro viene rifiutato');
    const si = await A.post('/api/contracts/resources', { person: { kind: 'DIPENDENTE', status: 'ATTIVO', last_name: 'Nuovo', first_name: 'Nino', site_id: d.site.hq, staff_category: 'ACCETTAZIONE', iban: 'IT00FINTO', hired_at: '2026-12-11' } });
    assert.equal(si.s, 201, si.text); id.nuovo = si.j.id;
    assert.equal((await A.put(`/api/contracts/resources/${id.nuovo}`, { job_title: 'Addetta accettazione', site_id: d.site.pp1, phone: '3330000000' })).s, 200);
    const visto = (await O.get(`/api/contracts/resources/${id.nuovo}`)).j;
    assert.equal(visto.resource.iban ?? null, null, 'l\'IBAN non passa da questo profilo');
    assert.equal(visto.employment.job_title, 'Addetta accettazione'); assert.equal(visto.resource.staff_category, 'ACCETTAZIONE'); assert.equal(visto.resource.site_id, d.site.pp1);
    // sul dipendente con contratto: l'anagrafica si corregge, IBAN e note HR restano intatti
    assert.equal((await A.put(`/api/contracts/resources/${id.dip}`, { phone: '3331112222', iban: null, notes: null })).s, 200);
    const dopo = (await O.get(`/api/contracts/resources/${id.dip}`)).j.resource;
    assert.equal(dopo.iban, 'IT60X0542811101000000123456'); assert.equal(dopo.notes, 'nota riservata HR'); assert.equal(dopo.phone, '3331112222');
    for (const [m, p, b] of [['put', `/resources/${id.dip}/employment`, { ral: 99000 }], ['put', `/resources/${id.dip}/terminate`, { date: '2026-12-31', reason: 'DIMISSIONI' }], ['del', `/resources/${id.dip}`], ['put', `/resources/${id.dip}`, { kind: 'LP' }],
      ['post', `/resources/${id.dip}/documents/generate`, { kind: 'CONTRATTO' }], ['post', `/resources/${id.dip}/deadlines`, { title: 'x', due_date: '2027-01-01' }], ['post', '/ccnl/simulate', { ral: 30000 }], ['put', `/resources/${id.dip}/suspend`, { reason: 'MALATTIA', from: '2026-12-01' }], ['put', `/resources/${id.lp}/suspend`, { reason: 'MALATTIA', from: '2026-12-01' }], ['post', '/scouting/letters', {}]])
      assert.equal((await A[m](`/api/contracts${p}`, b)).s, 403, `${m} ${p}`);
    for (const p of [`/resources/${id.dip}/attachments`, '/stats/dashboard', '/stats/costs.xlsx?kind=DIPENDENTE', '/ccnl/levels', '/scouting/cv', '/scouting/letters', '/settings', '/audit', '/people-inbox', '/benefit', '/formazione/ecm', '/mdl'])
      { const r = await A.get(`/api/contracts${p}`); assert.ok(r.s === 403 || (p.startsWith('/stats/costs') && r.s === 200), `${p}: ${r.s}`); }
    assert.equal(Number((await O.get(`/api/contracts/resources/${id.dip}`)).j.employment.ral), 31000, 'la RAL non è cambiata');
  });

  test('sui liberi professionisti fa ciò che fa il profilo LP; Scadenzario senza scadenze del personale', async () => {
    assert.equal((await A.put(`/api/contracts/resources/${id.lp}/lp`, { profession: 'Psicologo', fees: [{ type: 'FISSO', description: 'Fisso', amount: 1200, unit: 'mese' }], est_monthly_cost: 1200 })).s, 200);
    const sc = await A.get('/api/contracts/stats/deadlines'); assert.equal(sc.s, 200); assert.ok((sc.j.items || sc.j).every?.((x) => x.kind === 'LP') ?? true);
    const { visibiliA } = await import('../src/lib/scadenzario.js');
    assert.equal(visibiliA([{ modulo: 'contracts', tipo: 'Contratto' }], { level: 'ADMIN', grants: { contracts: { profile: 'ANAG' } } }).length, 0);
  });
});

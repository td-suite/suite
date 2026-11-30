// v0.99.35 · Una persona, due funzioni, due mail, due accessi. Funzioni in più sulla persona, accesso per funzione, unione di due schede
// della stessa persona (la mail della scheda assorbita diventa una funzione, il suo utente resta), Room con la persona una volta sola.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Persona con due funzioni e due accessi', { skip: SALTA }, () => {
  let H, S, db, O, sede, A, B, uA, uB;
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o; sede = D.site.pp1;
    assert.equal((await O.post('/api/travaso/contracts/run')).s, 200);
    assert.equal((await O.post('/api/travaso/room/run')).s, 200);
    const pers = async (email) => (await db.query(`INSERT INTO public.people (kind, status, last_name, first_name, email, site_id) VALUES ('ESTERNO','ATTIVO','Gestore','Prova',$1,$2) RETURNING id`, [email, sede])).rows[0].id;
    A = await pers('sede.ospitante@example.test'); B = await pers('accettazione.punto@example.test');
    const ut = async (email, pid) => (await db.query(`INSERT INTO public.users (email, full_name, first_name, last_name, level, status, person_id, auth_provider, is_external) VALUES ($1,'Gestore Prova','Prova','Gestore','USER','ACTIVE',$2,'LOCAL',TRUE) RETURNING id`, [email, pid])).rows[0].id;
    uA = await ut('sede.ospitante@example.test', A); uB = await ut('accettazione.punto@example.test', B);
    // la scheda B è nel personale di accettazione della sede in Room
    const g = await O.get(`/api/room/strutture/${sede}`); const doc = g.j.struttura;
    doc.personale.push({ id: 'acc1', nome: 'Gestore Prova', tipo: 'accettazione', person_id: B, esterno: true, contratto: 'lp', oreContratto: 18, giorniSett: 5, attrezzature: [], dispositivi: [], disp: {} });
    assert.equal((await O.put(`/api/room/strutture/${sede}`, { data: doc, version: g.j.version })).s, 200);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('unione di due schede: anteprima, poi una persona con due funzioni e i due accessi di prima', async () => {
    assert.equal((await O.post(`/api/people/${A}/merge`, { from_id: B })).s, 400, 'serve il nome della funzione assorbita');
    const pre = await O.post(`/api/people/${A}/merge`, { from_id: B, label: 'Accettazione', dry: true });
    assert.equal(pre.s, 200, pre.text); assert.equal(pre.j.dry, true); assert.deepEqual(pre.j.sedi_room, [sede]); assert.equal(pre.j.utenti_spostati.length, 1);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.people WHERE id=$1', [B])).rows[0].n, 1, 'l\'anteprima non tocca nulla');
    const m = await O.post(`/api/people/${A}/merge`, { from_id: B, label: 'Accettazione', label_keep: 'Referente della sede ospitante' });
    assert.equal(m.s, 200, m.text);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.people WHERE id=$1', [B])).rows[0].n, 0, 'la seconda scheda non c\'è più');
    const us = (await db.query('SELECT id, email, person_id, status, function_id FROM public.users WHERE id = ANY($1) ORDER BY id', [[uA, uB]])).rows;
    assert.deepEqual(us.map((u) => [u.person_id, u.status]), [[A, 'ACTIVE'], [A, 'ACTIVE']], 'entrambi gli accessi restano, sulla stessa persona');
    assert.equal(us[0].function_id, null); assert.ok(us[1].function_id);
    const f = (await O.get(`/api/people/${A}/functions`)).j;
    assert.deepEqual(f.map((x) => [x.principale, x.label, x.email, x.accesso?.user_id]), [[true, 'Referente della sede ospitante', 'sede.ospitante@example.test', uA], [false, 'Accettazione', 'accettazione.punto@example.test', uB]]);
  });

  test('Room: la persona compare una volta, con la mail della funzione scelta', async () => {
    const r = (await O.get(`/api/room/strutture/${sede}`)).j.struttura.personale.filter((x) => x.nome === 'Gestore Prova');
    assert.equal(r.length, 1); assert.deepEqual([r[0].person_id, r[0].esterno, r[0].fuoriHr ?? null], [A, true, null], 'la riga di Room è passata alla persona tenuta');
    const el = (await O.get(`/api/room/strutture/${sede}/esterni`)).j.filter((x) => x.id === A);
    assert.equal(el.length, 1); assert.deepEqual(el[0].accessi.map((a) => [a.email, a.funzione]), [['sede.ospitante@example.test', 'Referente della sede ospitante'], ['accettazione.punto@example.test', 'Accettazione']]);
    const g = await O.get(`/api/room/strutture/${sede}`); const doc = g.j.struttura; doc.personale.find((x) => x.id === 'acc1').utente_id = uB;
    assert.equal((await O.put(`/api/room/strutture/${sede}`, { data: doc, version: g.j.version })).s, 200);
    const dopo = (await O.get(`/api/room/strutture/${sede}`)).j.struttura.personale.find((x) => x.id === 'acc1'); assert.equal(dopo.email, 'accettazione.punto@example.test', JSON.stringify(dopo));
  });

  test('funzione aggiunta a mano con il suo accesso; email già usate rifiutate; funzione con accesso attivo non si toglie', async () => {
    assert.equal((await O.post(`/api/people/${A}/functions`, { label: 'Doppia', email: 'sede.ospitante@example.test' })).s, 400, 'è la mail principale');
    assert.equal((await O.post(`/api/people/${A}/functions`, { label: 'Doppia', email: 'accettazione.punto@example.test' })).s, 400, 'già di un\'altra funzione');
    const n = await O.post(`/api/people/${A}/functions`, { label: 'Prelievi', email: 'prelievi.punto@example.test', crea_accesso: true, send_invite: false });
    assert.equal(n.s, 201, n.text); assert.ok(n.j.accesso?.user_id, JSON.stringify(n.j.accesso));
    const u = (await db.query('SELECT person_id, function_id, email FROM public.users WHERE id=$1', [n.j.accesso.user_id])).rows[0];
    assert.deepEqual([u.person_id, u.function_id, u.email], [A, n.j.id, 'prelievi.punto@example.test']);
    assert.equal((await O.del(`/api/people/${A}/functions/${n.j.id}`)).s, 400, 'accesso attivo');
    await db.query(`UPDATE public.users SET status='DISABLED' WHERE id=$1`, [n.j.accesso.user_id]);
    assert.equal((await O.del(`/api/people/${A}/functions/${n.j.id}`)).s, 200);
    assert.equal((await O.get(`/api/people/${A}/functions`)).j.length, 2);
  });

  test('persone diverse non si uniscono per errore', async () => {
    const X = (await db.query(`INSERT INTO public.people (kind, status, last_name, first_name, email) VALUES ('ESTERNO','ATTIVO','Altro','Nome','altro.nome@example.test') RETURNING id`)).rows[0].id;
    const r = await O.post(`/api/people/${A}/merge`, { from_id: X, label: 'Altro' }); assert.equal(r.s, 400); assert.match(r.text, /nomi sono diversi/);
    assert.equal((await O.post(`/api/people/${A}/merge`, { from_id: A, label: 'x' })).s, 400);
  });
});

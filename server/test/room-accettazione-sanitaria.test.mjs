// v0.99.33 · Categoria "Accettazione e attività sanitaria": l'infermiere dei centri piccoli copre il desk e, nello stesso orario, affianca
// i medici. HR accetta la categoria solo per le professioni sanitarie (aree SNT); Room la porta nel personale di accettazione con il
// segno ancheSanitario; il motore la usa per desk e supporto e segnala l'affiancamento fuori turno. Dati sintetici.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/modules/room/lib/engine.js';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Motore: accettazione e attività sanitaria in contemporanea', () => {
  const sede = (disp) => {
    const s = E.newStruttura();
    for (let d = 0; d < 7; d++) s.hours[d] = d < 5 ? { closed: false, open: '08:00', close: '14:00' } : { closed: true, open: '08:00', close: '13:00' };
    const inf = { ...E.newPerson('accettazione'), nome: 'Infermiera Prova', ancheSanitario: true, contratto: 'dipendente', oreContratto: 30, giorniSett: 5, disp: E.dispFromHours(s.hours) };
    const med = { ...E.newPerson('medico'), nome: 'Medico Prova', richiedeSanitario: true, disp: E.emptyDisp() };
    med.disp[0] = disp;
    const amb = { ...E.newRoom(s), nome: 'Ambulatorio 1', disp: E.dispFromHours(s.hours) };
    s.personale = [inf, med]; s.ambulatori = [amb];
    return { s, inf, med };
  };
  test('copre il desk e nello stesso orario affianca il medico; nessuna scopertura e nessun avviso di fuori turno', () => {
    const { s, inf, med } = sede([{ from: '09:00', to: '11:00' }]);
    const p = E.computePlan(s);
    const a = p.assigns.find((x) => x.medId === med.id);
    assert.ok(a, `visita assegnata (non assegnate: ${JSON.stringify(p.unassigned)})`);
    assert.equal(a.sanId, inf.id, 'il supporto sanitario è la persona di accettazione e attività sanitaria');
    const turno = (p.weeks?.[0]?.deskShifts || p.deskShifts).find((x) => x.personId === inf.id && x.d === 0);
    assert.ok(turno && turno.s <= a.s && turno.e >= a.e, 'durante la visita è di turno al desk');
    assert.ok(!p.crit.some((c) => /accettazione e attività sanitaria/.test(c.t)));
  });
  test('senza la categoria, una persona di sola accettazione non viene proposta come sanitario', () => {
    const { s, inf, med } = sede([{ from: '09:00', to: '11:00' }]); delete inf.ancheSanitario;
    const p = E.computePlan(s);
    assert.ok(!p.assigns.some((x) => x.medId === med.id && x.sanId === inf.id));
  });
});

describe('HR e Room: categoria Accettazione e attività sanitaria', { skip: SALTA }, () => {
  let H, S, O, sede, pid;
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    S = await H.avviaSuite();
    const D = await H.datiProva(S.base); O = D.o; sede = D.site.pp1;
    assert.equal((await O.post('/api/travaso/contracts/run')).s, 200);
    assert.equal((await O.post('/api/travaso/room/run')).s, 200);
  }, { timeout: 240000 });
  after(async () => { await S?.stop(); });

  test('libera professionista con la sola disciplina scritta a mano: in Room è personale sanitario e la professione viene riempita una volta sola', async () => {
    const c = await O.post('/api/contracts/resources', { person: { kind: 'LP', last_name: 'Verdi', first_name: 'Lia', status: 'ATTIVO', site_id: sede }, lp: { discipline: 'Infermiere (prelievi e assistenza sanitaria)' } });
    assert.equal(c.s, 201, c.text);
    const g0 = await O.get(`/api/room/strutture/${sede}`);
    if (!g0.j.struttura.personale.some((x) => x.nome === 'Verdi Lia')) assert.equal((await O.put(`/api/room/strutture/${sede}`, { data: g0.j.struttura, version: g0.j.version })).s, 200);
    const riga = (await O.get(`/api/room/strutture/${sede}`)).j.struttura.personale.find((x) => x.nome === 'Verdi Lia');
    assert.deepEqual([riga?.tipo, riga?.profilo], ['sanitario', 'Infermiere'], 'non tra i medici');
    const j = await O.post('/api/jobs/contracts:lp-professioni/run'); assert.equal(j.s, 200, j.text);
    const lp = (await O.get(`/api/contracts/resources/${c.j.id}`)).j.lp;
    assert.deepEqual([lp.profession, lp.discipline], ['Infermiere', 'Infermiere (prelievi e assistenza sanitaria)'], `professione riempita, disciplina intatta (job: ${j.text.slice(0, 200)})`);
  });

  test('solo professioni sanitarie; in Room è nel personale di accettazione con il profilo e il segno ancheSanitario', async () => {
    const c = await O.post('/api/contracts/resources', { person: { kind: 'DIPENDENTE', last_name: 'Bianchi', first_name: 'Ada', status: 'ATTIVO', site_id: sede } });
    assert.equal(c.s, 201, c.text); pid = c.j.id;
    const no = await O.put(`/api/contracts/resources/${pid}`, { staff_category: 'ACCETTAZIONE_SANITARIA', profession: 'Medico chirurgo' });
    assert.equal(no.s, 400, no.text); assert.match(no.text, /professioni sanitarie/);
    assert.equal((await O.put(`/api/contracts/resources/${pid}`, { staff_category: 'ACCETTAZIONE_SANITARIA' })).s, 400, 'senza professione');
    const si = await O.put(`/api/contracts/resources/${pid}`, { staff_category: 'ACCETTAZIONE_SANITARIA', profession: 'Infermiere' });
    assert.equal(si.s, 200, si.text);
    const r = (await O.get(`/api/contracts/resources/${pid}`)).j.resource;
    assert.deepEqual([r.staff_category, r.profession], ['ACCETTAZIONE_SANITARIA', 'Infermiere']);
    const g0 = await O.get(`/api/room/strutture/${sede}`); assert.equal(g0.s, 200, g0.text);
    if (!g0.j.struttura.personale.some((x) => x.nome === 'Bianchi Ada')) assert.equal((await O.put(`/api/room/strutture/${sede}`, { data: g0.j.struttura, version: g0.j.version })).s, 200, 'sede configurata in Room');
    const elenco = (await O.get(`/api/room/strutture/${sede}`)).j.struttura.personale;
    const riga = elenco.find((x) => x.nome === 'Bianchi Ada');
    assert.ok(riga, `la persona compare in Room (presenti: ${elenco.map((x) => x.nome).join(', ')})`);
    assert.deepEqual([riga.tipo, riga.ancheSanitario, riga.profilo], ['accettazione', true, 'Infermiere']);
    // tornando a sola accettazione il segno sparisce
    assert.equal((await O.put(`/api/contracts/resources/${pid}`, { staff_category: 'ACCETTAZIONE' })).s, 200);
    const dopo = (await O.get(`/api/room/strutture/${sede}`)).j.struttura.personale.find((x) => x.nome === 'Bianchi Ada');
    assert.deepEqual([dopo.tipo, dopo.ancheSanitario ?? null], ['accettazione', null]);
  });
});

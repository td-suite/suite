// v0.99.20 · Room Planning (CEO, 29/11/2026): il personale di sede deriva da Gestione del Personale. Sezione dalla categoria del
// dipendente e dalla professione (dalla v0.99.44 infermieri, ostetriche, TSRM, fisioterapisti e TSLB → Personale sanitario; altre → Attività Specialistica); niente
// inserimento a mano; al primo avvio ciò che era in Room passa in HR.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Regole pure', () => {
  let R, P;
  before(async () => { R = await import('../src/modules/room/lib/personaleHr.js'); P = await import('../src/modules/contracts/lib/professioni.js'); });
  test('sezione di Room dalla professione e dalla categoria', () => {
    assert.equal(P.gruppoRoom('Infermiere'), 'sanitario'); assert.equal(P.gruppoRoom('Fisioterapista'), 'sanitario'); assert.equal(P.gruppoRoom('Tecnico sanitario di radiologia medica'), 'sanitario');
    for (const n of ['Infermiere pediatrico', 'Ostetrica/o', 'Tecnico sanitario di laboratorio biomedico']) assert.equal(P.gruppoRoom(n), 'sanitario', n);
    // v0.99.44 (CEO, 01/12/2026): le altre professioni delle aree L/SNT passano in Attività Specialistica
    for (const n of ['Dietista', 'Logopedista', 'Podologo', 'Igienista dentale', 'Tecnico audiometrista', 'Assistente sanitario', 'Ortottista – Assistente di oftalmologia']) assert.equal(P.gruppoRoom(n), 'medico', n);
    assert.ok(P.SANITARIO_ROOM.every((n) => P.professione(n)), 'ogni voce esiste nell\'elenco delle professioni');
    assert.equal(P.eSnt('Dietista'), true, 'resta una professione delle aree L/SNT');
    assert.equal(P.gruppoRoom('Medico chirurgo'), 'medico'); assert.equal(P.gruppoRoom('Psicologo'), 'medico'); assert.equal(P.gruppoRoom('Biologo'), 'medico'); assert.equal(P.gruppoRoom('Altro'), 'medico'); assert.equal(P.gruppoRoom(null), 'medico');
    const r = (p) => R.rigaDaHr({ id: 1, last_name: 'Rossi', first_name: 'Ada', ...p });
    assert.equal(r({ kind: 'DIPENDENTE' }), null, 'dipendente senza categoria: non entra in Room');
    assert.equal(r({ kind: 'DIPENDENTE', staff_category: 'ACCETTAZIONE' }).tipo, 'accettazione');
    assert.deepEqual([r({ kind: 'DIPENDENTE', staff_category: 'SANITARIO', profession: 'Infermiere' }).tipo, r({ kind: 'DIPENDENTE', staff_category: 'SANITARIO', profession: 'Infermiere' }).profilo, r({ kind: 'DIPENDENTE', staff_category: 'SANITARIO', profession: 'Infermiere' }).contratto], ['sanitario', 'Infermiere', 'dipendente']);
    assert.equal(r({ kind: 'DIPENDENTE', staff_category: 'SANITARIO', profession: 'Medico chirurgo', specialty: 'Radiodiagnostica' }).tipo, 'medico');
    assert.deepEqual([r({ kind: 'LP', lp_profession: 'Medico chirurgo', lp_specialty: 'Oftalmologia' }).tipo, r({ kind: 'LP', lp_profession: 'Medico chirurgo', lp_specialty: 'Oftalmologia' }).specialita], ['medico', 'Oftalmologia']);
    assert.equal(r({ kind: 'LP', lp_profession: 'Fisioterapista' }).tipo, 'sanitario');
    assert.equal(r({ kind: 'LP' }), null, 'libero professionista senza professione né disciplina riconoscibile: non entra in Room');
    assert.deepEqual([r({ kind: 'LP', lp_discipline: 'Infermiere (prelievi e assistenza sanitaria)' }).tipo, r({ kind: 'LP', lp_discipline: 'Infermiere (prelievi e assistenza sanitaria)' }).profilo], ['sanitario', 'Infermiere'], 'professione letta dalla disciplina scritta a mano');
    assert.deepEqual([r({ kind: 'LP', lp_discipline: 'Anatomia Patologica e Direzione Sanitaria' }).tipo, r({ kind: 'LP', lp_discipline: 'Anatomia Patologica e Direzione Sanitaria' }).specialita], ['medico', 'Anatomia patologica']);
    assert.equal(r({ kind: 'LP', lp_discipline: 'Elaborazione contabilità (consulente esterna)' }), null, 'consulente non sanitario: non entra in Room');
    assert.equal(r({ kind: 'ESTERNO' }), null);
  });
  test('allineamento: aggiunge, aggiorna i soli campi di HR, segnala chi non risulta, non tocca le impostazioni di Room', () => {
    const room = [
      { id: 'a', nome: 'Rossi Ada', tipo: 'sanitario', contratto: 'dipendente', person_id: 1, disp: { 0: [{ from: '08:00', to: '14:00' }] }, oreSettimana: 36 },
      { id: 'b', nome: 'Verdi Ugo', tipo: 'medico', person_id: 2, discipline: ['Oculistica'], disciplina: 'Oculistica', roomId: 'r1' },
      { id: 'c', nome: 'Neri Ivo', tipo: 'accettazione', person_id: 3 },
      { id: 'd', nome: 'Punto prelievi', tipo: 'altro' },
    ];
    const hr = [
      { person_id: 1, nome: 'Rossi Ada', tipo: 'sanitario', contratto: 'lp', profilo: 'Infermiere', specialita: 'Infermiere' },
      { person_id: 2, nome: 'Verdi Ugo Maria', tipo: 'medico', contratto: 'lp', profilo: 'Medico chirurgo', specialita: 'Oftalmologia' },
      { person_id: 9, nome: 'Blu Lia', tipo: 'medico', contratto: 'lp', profilo: 'Psicologo', specialita: 'Psicologo' },
    ];
    const { personale: p, cambiato } = R.allinea(room, hr);
    assert.equal(cambiato, true); assert.equal(p.length, 5);
    const a = p.find((x) => x.id === 'a'); assert.equal(a.profilo, 'Infermiere'); assert.equal(a.contratto, 'lp', 'il rapporto di lavoro è quello di HR'); assert.equal(a.email, undefined); assert.equal(a.oreSettimana, 36); assert.equal(a.daHr, true);
    const b = p.find((x) => x.id === 'b'); assert.equal(b.nome, 'Verdi Ugo Maria'); assert.deepEqual(b.discipline, ['Oftalmologia'], 'la specialità è quella di HR'); assert.deepEqual(b.disciplineExtra, [], 'Oculistica è la stessa cosa: non diventa un\'integrazione'); assert.equal(b.specialitaHr, 'Oftalmologia'); assert.equal(b.roomId, 'r1');
    assert.equal(p.find((x) => x.id === 'c').fuoriHr, true, 'non risulta più in HR: resta, segnalato');
    assert.equal(p.find((x) => x.id === 'd').fuoriHr, undefined);
    const n = p.find((x) => x.person_id === 9); assert.equal(n.tipo, 'medico'); assert.deepEqual(n.discipline, ['Psicologo']); assert.equal(n.contratto, 'lp');
    assert.equal(R.allinea(p, hr).cambiato, false, 'idempotente');
  });
  test('specialità: quella di HR più le integrazioni di Room; i nomi di Room e di HR si riconoscono per abbinare gli ambulatori', async () => {
    const E = await import('../src/modules/room/lib/engine.js');
    assert.equal(E.discKey('Oftalmologia'), E.discKey('Oculistica')); assert.equal(E.discKey('Radiodiagnostica'), E.discKey('radiologia')); assert.notEqual(E.discKey('Cardiologia'), E.discKey('Neurologia'));
    assert.equal(E.discComuni(['Oftalmologia'], ['Oculistica', 'Ortopedia']), true); assert.equal(E.discComuni(['Psicologo'], ['Cardiologia']), false);
    const hr = [{ person_id: 2, nome: 'Verdi Ugo', tipo: 'medico', contratto: 'lp', specialita: 'Oftalmologia' }];
    // in Room aveva due specialità: quella che coincide con HR sparisce, l'altra resta come integrazione
    const uno = R.allinea([{ id: 'b', nome: 'Verdi Ugo', tipo: 'medico', person_id: 2, discipline: ['Oculistica', 'Medicina dello sport'] }], hr).personale[0];
    assert.deepEqual([uno.discipline, uno.disciplineExtra], [['Oftalmologia', 'Medicina dello sport'], ['Medicina dello sport']]);
    // un'integrazione aggiunta con "Altro" resta agli allineamenti successivi; se HR cambia specialità, cambia solo quella
    const due = R.allinea([{ ...uno, disciplineExtra: ['Medicina dello sport', 'Ecografia'], discipline: ['Oftalmologia', 'Medicina dello sport', 'Ecografia'] }], [{ ...hr[0], specialita: 'Radiodiagnostica' }]).personale[0];
    assert.deepEqual(due.discipline, ['Radiodiagnostica', 'Medicina dello sport', 'Ecografia']);
  });

  test('da Room a HR: il profilo scritto in Room diventa professione dell\'elenco', () => {
    const f = R.professioneDaRoom;
    assert.deepEqual(f({ tipo: 'sanitario', profilo: 'Infermiere' }), { profession: 'Infermiere', specialty: null });
    assert.deepEqual(f({ tipo: 'sanitario', profilo: 'Ostetrica' }), { profession: 'Ostetrica/o', specialty: null });
    assert.deepEqual(f({ tipo: 'sanitario', profilo: 'Tecnico Sanitario di Radiologia Medica' }), { profession: 'Tecnico sanitario di radiologia medica', specialty: null });
    assert.deepEqual(f({ tipo: 'sanitario', profilo: 'OSS' }), { profession: 'Altro', specialty: 'OSS' });
    assert.deepEqual(f({ tipo: 'medico', disciplina: 'Radiodiagnostica' }), { profession: 'Medico chirurgo', specialty: 'Radiodiagnostica' });
    assert.equal(f({ tipo: 'medico', disciplina: 'Oculistica' }).daVerificare, 'Oculistica');
    assert.equal(f({ tipo: 'sanitario' }), null);
  });
});

describe('Dal database: HR decide, Room segue', { skip: SALTA }, () => {
  let H, S, db, O, d, id = {};
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite(); db = new pg.Client({ connectionString: S.url }); await db.connect();
    d = await H.datiProva(S.base); O = d.o;
    assert.equal((await O.post('/api/travaso/contracts/run')).s, 200); assert.equal((await O.post('/api/travaso/room/run')).s, 200);
    const crea = async (kind, cognome, extra = {}) => { const r = await O.post('/api/contracts/resources', { person: { kind, status: 'ATTIVO', last_name: cognome, first_name: 'Prova', site_id: d.site.pp1, ...extra.person }, ...(extra.lp ? { lp: extra.lp } : {}) }); assert.equal(r.s, 201, r.text); return r.j.id; };
    id.acc = await crea('DIPENDENTE', 'Accetta'); id.inf = await crea('DIPENDENTE', 'Infermi'); id.imp = await crea('DIPENDENTE', 'Impiegato');
    id.med = await crea('LP', 'Medico', { lp: { profession: 'Medico chirurgo', specialty: 'Oftalmologia' } });
    id.fis = await crea('LP', 'Fisio', { lp: { profession: 'Fisioterapista' } });
    id.altrove = await crea('LP', 'Altrove', { person: { site_id: d.site.hq }, lp: { profession: 'Psicologo' } });
  }, { timeout: 300000 });
  after(async () => { await db?.end(); await S?.stop(); });

  test('scheda del dipendente: categoria e professione dalle tendine, controlli', async () => {
    assert.equal((await O.put(`/api/contracts/resources/${id.acc}`, { staff_category: 'ACCETTAZIONE' })).s, 200);
    assert.equal((await O.put(`/api/contracts/resources/${id.inf}`, { staff_category: 'SANITARIO' })).s, 400, 'sanitario senza professione');
    assert.equal((await O.put(`/api/contracts/resources/${id.inf}`, { staff_category: 'SANITARIO', profession: 'Infermiere', specialty: 'Radiodiagnostica' })).s, 400, 'specialità di un\'altra professione');
    assert.equal((await O.put(`/api/contracts/resources/${id.inf}`, { staff_category: 'SANITARIO', profession: 'Infermiere' })).s, 200);
    const r = (await O.get(`/api/contracts/resources/${id.inf}`)).j.resource;
    assert.equal(r.staff_category, 'SANITARIO'); assert.equal(r.profession, 'Infermiere'); assert.deepEqual(r.work_site_ids, []);
    assert.equal((await O.put(`/api/contracts/resources/${id.inf}`, { last_name: 'Infermi' })).s, 200, 'una modifica senza categoria non la tocca');
    assert.equal((await O.get(`/api/contracts/resources/${id.inf}`)).j.resource.profession, 'Infermiere');
  });

  test('Room: all\'apertura la sede prende il personale da HR, nelle sezioni giuste; dal client non si aggiunge nessuno', async () => {
    // prima configurazione della sede in Room (vuota)
    const g0 = await O.get(`/api/room/strutture/${d.site.pp1}`); assert.equal(g0.s, 200, g0.text);
    const salva = await O.put(`/api/room/strutture/${d.site.pp1}`, { data: { ...g0.j.struttura, personale: [{ id: 'finto', nome: 'Inventato Dal Client', tipo: 'medico', disp: {} }] }, version: g0.j.version });
    assert.equal(salva.s, 200, salva.text);
    const g = await O.get(`/api/room/strutture/${d.site.pp1}`);
    const per = Object.fromEntries(g.j.struttura.personale.map((x) => [x.nome, x]));
    assert.equal(per['Accetta Prova'].tipo, 'accettazione'); assert.equal(per['Infermi Prova'].tipo, 'sanitario'); assert.equal(per['Infermi Prova'].profilo, 'Infermiere'); assert.equal(per['Infermi Prova'].contratto, 'dipendente');
    assert.equal(per['Medico Prova'].tipo, 'medico'); assert.deepEqual(per['Medico Prova'].discipline, ['Oftalmologia']); assert.equal(per['Medico Prova'].contratto, 'lp');
    assert.equal(per['Fisio Prova'].tipo, 'sanitario');
    assert.equal(per['Impiegato Prova'], undefined, 'dipendente senza categoria');
    assert.equal(per['Altrove Prova'], undefined, 'è di un\'altra sede');
    assert.ok(per['Inventato Dal Client'] && !per['Inventato Dal Client'].daHr, 'la riga senza persona resta com\'è, non agganciata');
    // HR aggiunge la sede fra quelle in cui opera: compare; HR la toglie: resta segnalata
    assert.equal((await O.put(`/api/contracts/resources/${id.altrove}`, { work_site_ids: [d.site.pp1] })).s, 200);
    let p2 = (await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura.personale.find((x) => x.nome === 'Altrove Prova');
    assert.equal(p2.tipo, 'medico'); assert.equal(p2.daHr, true);
    assert.equal((await O.put(`/api/contracts/resources/${id.altrove}`, { work_site_ids: [] })).s, 200);
    p2 = (await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura.personale.find((x) => x.nome === 'Altrove Prova');
    assert.equal(p2.fuoriHr, true);
    // impostazioni di Room conservate fra un allineamento e l'altro
    const g3 = await O.get(`/api/room/strutture/${d.site.pp1}`); const doc = g3.j.struttura; doc.personale.find((x) => x.nome === 'Medico Prova').durataPrestazione = '30';
    assert.equal((await O.put(`/api/room/strutture/${d.site.pp1}`, { data: doc, version: g3.j.version })).s, 200);
    assert.equal((await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura.personale.find((x) => x.nome === 'Medico Prova').durataPrestazione, '30');
  });

  test('primo avvio: ciò che era in Room passa in HR (categoria, professione, sede), una volta sola', async () => {
    const nuova = async (kind, cognome) => (await db.query(`INSERT INTO public.people (kind, status, last_name, first_name, site_id) VALUES ($1,'ATTIVO',$2,'Vecchio',$3) RETURNING id`, [kind, cognome, d.site.hq])).rows[0].id;
    const a = await nuova('DIPENDENTE', 'Sportello'), b = await nuova('DIPENDENTE', 'Ostetri'), c = await nuova('LP', 'Radiolo');
    const riga = (nome, tipo, extra) => ({ id: nome, nome, tipo, disp: {}, ...extra });
    const cur = (await db.query('SELECT data FROM room.site_ext WHERE site_id=$1', [d.site.pp1])).rows[0].data;
    cur.personale.push(riga('Sportello Vecchio', 'accettazione', { person_id: a }), riga('Ostetri Vecchio', 'sanitario', { profilo: 'Ostetrica' }), riga('Radiolo Vecchio', 'medico', { person_id: c, disciplina: 'Radiodiagnostica' }));
    await db.query('UPDATE room.site_ext SET data=$2 WHERE site_id=$1', [d.site.pp1, JSON.stringify(cur)]);
    await db.query(`DELETE FROM public.app_settings WHERE key='room.personale_in_hr'`);
    const j = await O.post('/api/jobs/room:personale-hr/run'); assert.equal(j.s, 200, j.text);
    const x = Object.fromEntries((await db.query('SELECT person_id, staff_category, profession, work_site_ids FROM contracts.person_ext WHERE person_id = ANY($1::int[])', [[a, b, c]])).rows.map((r) => [r.person_id, r]));
    assert.equal(x[a].staff_category, 'ACCETTAZIONE'); assert.deepEqual(x[a].work_site_ids, [d.site.pp1]);
    assert.equal(x[b].staff_category, 'SANITARIO'); assert.equal(x[b].profession, 'Ostetrica/o');
    const lp = (await db.query('SELECT profession, specialty FROM contracts.lp_contracts WHERE resource_id=$1', [c])).rows[0];
    assert.deepEqual([lp.profession, lp.specialty], ['Medico chirurgo', 'Radiodiagnostica']);
    const per = (await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura.personale;
    for (const n of ['Sportello Vecchio', 'Ostetri Vecchio', 'Radiolo Vecchio']) { const r = per.find((y) => y.nome === n); assert.equal(r.daHr, true, n); assert.equal(r.fuoriHr, undefined, n); }
    // seconda esecuzione: il passaggio non si ripete (una categoria tolta a mano in HR non viene rimessa)
    await db.query('UPDATE contracts.person_ext SET staff_category=NULL, profession=NULL WHERE person_id=$1', [b]);
    assert.equal((await O.post('/api/jobs/room:personale-hr/run')).s, 200);
    assert.equal((await db.query('SELECT staff_category FROM contracts.person_ext WHERE person_id=$1', [b])).rows[0].staff_category, null);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE action='ROOM_PERSONALE_IN_HR'`)).rows[0].n, 1);
  });

  test('orario contrattuale ed email: da HR quando ci sono; quelli scritti in Room passano in HR una volta sola', async () => {
    const e = await O.put(`/api/contracts/resources/${id.inf}/employment`, { weekly_hours: 30, weekly_days: 6, max_daily_hours: 6 });
    assert.equal(e.s, 200, e.text);
    assert.equal((await O.put(`/api/contracts/resources/${id.inf}`, { email: 'infermi.prova@example.test' })).s, 200);
    let per = (await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura.personale;
    const inf = per.find((x) => x.nome === 'Infermi Prova');
    assert.deepEqual([inf.orarioDaHr, Number(inf.oreContratto), Number(inf.giorniSett), Number(inf.maxOreGiorno), inf.email], [true, 30, 6, 6, 'infermi.prova@example.test']);
    assert.equal(per.find((x) => x.nome === 'Accetta Prova').orarioDaHr, undefined, 'senza contratto in HR l\'orario resta di Room');
    // Room aveva ore, giorni, massimo ed email per chi in HR non ha contratto né email: passano in HR
    const cur = (await db.query('SELECT data FROM room.site_ext WHERE site_id=$1', [d.site.pp1])).rows[0].data;
    Object.assign(cur.personale.find((x) => x.nome === 'Accetta Prova'), { oreContratto: '20', giorniSett: '5', maxOreGiorno: '4', email: 'Accetta@Example.test' });
    await db.query('UPDATE room.site_ext SET data=$2 WHERE site_id=$1', [d.site.pp1, JSON.stringify(cur)]);
    await db.query(`DELETE FROM public.app_settings WHERE key='room.orari_in_hr'`);
    assert.equal((await O.post('/api/jobs/room:personale-hr/run')).s, 200);
    const emp = (await db.query('SELECT weekly_hours, weekly_days, max_daily_hours FROM contracts.employments WHERE resource_id=$1', [id.acc])).rows[0];
    assert.deepEqual([Number(emp.weekly_hours), emp.weekly_days, Number(emp.max_daily_hours)], [20, 5, 4]);
    assert.equal((await db.query('SELECT email FROM public.people WHERE id=$1', [id.acc])).rows[0].email, 'accetta@example.test');
    const acc = (await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura.personale.find((x) => x.nome === 'Accetta Prova');
    assert.deepEqual([acc.orarioDaHr, Number(acc.oreContratto), acc.email], [true, 20, 'accetta@example.test']);
    assert.equal(Number((await db.query('SELECT weekly_hours FROM contracts.employments WHERE resource_id=$1', [id.inf])).rows[0].weekly_hours), 30, 'il contratto già in HR non si tocca');
  });

  test('una persona nuova in HR con la sede compare in Room da sola, senza aprire la sede', async () => {
    const r = await O.post('/api/contracts/resources', { person: { kind: 'LP', status: 'ATTIVO', last_name: 'Subito', first_name: 'Sara', site_id: d.site.pp1 }, lp: { profession: 'Psicologo' } });
    assert.equal(r.s, 201);
    let riga = null;
    for (let i = 0; i < 30 && !riga; i++) { await new Promise((ok) => setTimeout(ok, 200)); riga = (await db.query('SELECT data FROM room.site_ext WHERE site_id=$1', [d.site.pp1])).rows[0].data.personale.find((x) => x.nome === 'Subito Sara'); }
    assert.ok(riga, 'riga creata in Room dal salvataggio in HR'); assert.equal(riga.tipo, 'medico');
  });

  test('sospensione (maternità, malattia): HR la registra, Room non pianifica la persona e non riceve il motivo; al rientro torna da sola', async () => {
    const oggi = new Date().toISOString().slice(0, 10); const tra = (g) => new Date(Date.now() + g * 86400000).toISOString().slice(0, 10);
    assert.equal((await O.put(`/api/contracts/resources/${id.med}/suspend`, { reason: 'MATERNITA', from: oggi, until: tra(-1) })).s, 400, 'rientro prima dell\'inizio');
    assert.equal((await O.put(`/api/contracts/resources/${id.med}/suspend`, { reason: 'MATERNITA', from: oggi, until: tra(90), note: 'rientro da confermare' })).s, 200);
    const r = (await O.get(`/api/contracts/resources/${id.med}`)).j.resource;
    assert.deepEqual([r.sospeso, r.suspension_reason], [true, 'MATERNITA']);
    assert.equal((await O.get('/api/contracts/resources?kind=LP')).j.find((x) => x.id === id.med).sospeso, true);
    const riga = (await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura.personale.find((x) => x.nome === 'Medico Prova');
    assert.deepEqual([riga.sospeso, riga.sospesoFino], [true, tra(90)]);
    assert.ok(!JSON.stringify(riga).includes('MATERNITA') && !JSON.stringify(riga).includes('rientro da confermare'), 'a Room non arriva il motivo');
    const E = await import('../src/modules/room/lib/engine.js');
    const doc = (await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura;
    doc.personale = doc.personale.filter((x) => Array.isArray(x.attrezzature) && x.disp && Array.isArray(x.disp[0]));   // le righe di prova scritte a mano non hanno la forma completa
    const piano = E.computePlan(doc);
    assert.ok(!JSON.stringify([piano.assigns, piano.unassigned, piano.deskShifts]).includes(riga.id), 'la persona sospesa non entra nel piano');
    // controprova: senza sospensione, con una disponibilità, il piano la considera (assegnata o non allocata)
    const doc2 = JSON.parse(JSON.stringify(doc)); const m2 = doc2.personale.find((x) => x.id === riga.id); delete m2.sospeso; m2.disp[0] = [{ from: '09:00', to: '12:00' }];
    assert.ok(JSON.stringify([E.computePlan(doc2).assigns, E.computePlan(doc2).unassigned]).includes(riga.id), 'attiva: entra nel piano');
    m2.sospeso = true; assert.ok(!JSON.stringify([E.computePlan(doc2).assigns, E.computePlan(doc2).unassigned]).includes(riga.id));
    // sospensione già finita: di nuovo attiva senza interventi
    await db.query('UPDATE contracts.person_ext SET suspended_from=$2, suspended_until=$3 WHERE person_id=$1', [id.med, tra(-30), tra(-1)]);
    assert.equal((await O.get(`/api/contracts/resources/${id.med}`)).j.resource.sospeso, false);
    assert.equal((await O.get(`/api/room/strutture/${d.site.pp1}`)).j.struttura.personale.find((x) => x.nome === 'Medico Prova').sospeso, undefined);
    assert.equal((await O.put(`/api/contracts/resources/${id.med}/resume`, {})).s, 200);
    assert.equal((await O.put(`/api/contracts/resources/${id.med}/resume`, {})).s, 400);
  });

  test('rubriche Outlook e Gmail: aperte a chi gestisce il personale, chiuse ai profili ristretti', async () => {
    const R = await import('../src/routes/rubriche.js'); assert.ok(R.default);
    const src = (await import('node:fs')).readFileSync(new URL('../src/routes/rubriche.js', import.meta.url), 'utf8');
    assert.match(src, /conPersonale = \(u\) => \['ADMIN', 'HR', 'LP', 'ANAG'\]/);
  });
});

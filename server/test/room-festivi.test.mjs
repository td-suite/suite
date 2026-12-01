// v0.99.43 · Room legge le festività dal Piano Ferie (CEO, 01/12/2026: "Sui turni, leggi le festività. Trovi tutto in Piano Ferie!
// Altrimenti sembra che ci siano turni scoperti"). Festivi nazionali, festivi aziendali aggiunti, date escluse, patrono della sede:
// in un giorno festivo la sede vale come chiusa. Niente turni generati (quelli generati prima si tolgono), nessun turno scoperto nel
// Fabbisogno, nessun impegno previsto in Presenze, chiusura nel Calendario, ore non contate nel Cockpit.
// Parte pura sempre; integrazione con la Suite su un database temporaneo solo con DATABASE_URL_TEST. Dati solo fittizi.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('Festivi per Room (regola pura, stesse regole del Piano Ferie)', () => {
  let F, C;
  before(async () => { F = await import('../src/modules/room/lib/festivi.js'); C = await import('../src/lib/cockpitMonitor.js'); });
  test('dicembre 2026: Immacolata, Natale, Santo Stefano; festivo aziendale aggiunto; data esclusa; patrono solo per la sua sede', () => {
    const f = F.calcolaFestivi('2026-12-01', '2026-12-31', { impostazioni: { festivi_aggiunti: [{ data: '2026-12-24', nome: 'Vigilia (chiusura aziendale)' }], festivi_esclusi: ['2026-12-26'] }, patroni: [{ site_id: 7, giorno: '12-13', santo: 'Santa Lucia' }] });
    assert.deepEqual([...f.comuni.keys()], ['2026-12-08', '2026-12-24', '2026-12-25']);
    assert.deepEqual(f.locali, [{ sede_id: 7, data: '2026-12-13', nome: 'Patrono: Santa Lucia' }]);
    assert.equal(f.nome(7, '2026-12-13'), 'Patrono: Santa Lucia'); assert.equal(f.nome(8, '2026-12-13'), null);
    assert.equal(f.nome(8, '2026-12-08'), 'Immacolata Concezione'); assert.equal(f.nome(8, '2026-12-26'), null, 'esclusa da HR');
    assert.deepEqual(f.chiusure().map((c) => [c.sede_id, c.dal, c.al]), [[null, '2026-12-08', '2026-12-08'], [null, '2026-12-24', '2026-12-24'], [null, '2026-12-25', '2026-12-25'], [7, '2026-12-13', '2026-12-13']]);
  });
  test('a cavallo d\'anno, Lunedì dell\'Angelo e 4 ottobre (disattivabile)', () => {
    const f = F.calcolaFestivi('2026-12-20', '2027-04-30');
    assert.deepEqual([...f.comuni.keys()], ['2026-12-25', '2026-12-26', '2027-01-01', '2027-01-06', '2027-03-29', '2027-04-25']);
    assert.equal(F.calcolaFestivi('2026-10-01', '2026-10-31').nome(1, '2026-10-04') != null, true);
    assert.equal(F.calcolaFestivi('2026-10-01', '2026-10-31', { impostazioni: { festa_4_ottobre: false } }).nome(1, '2026-10-04'), null);
  });
  test('Cockpit, copertura ambulatori: le ore di un giorno festivo non sono ore da coprire', () => {
    const disp = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, d < 5 ? [{ from: '09:00', to: '13:00' }] : []]));
    const hours = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { closed: d >= 5, open: '08:00', close: '19:00' }]));
    const sedi = [{ id: 7, hours, ambulatori: [{ id: 'a1', discipline: ['Cardiologia'], disp }] }];
    const giorni = ['2026-12-07', '2026-12-08', '2026-12-09'];   // lunedì, martedì (Immacolata), mercoledì
    const turni = [{ sede_id: 7, data: '2026-12-07', ora_da: '09:00', ora_a: '13:00', room_id: 'a1', prof_id: 1 }, { sede_id: 7, data: '2026-12-09', ora_da: '09:00', ora_a: '13:00', room_id: 'a1', prof_id: 1 }];
    assert.equal(C.coperturaAmbulatori({ sedi, turni, chiusure: [], giorni }).pct < 100, true, 'senza festivi il martedì risulta scoperto');
    assert.equal(C.coperturaAmbulatori({ sedi, turni, chiusure: F.calcolaFestivi('2026-12-01', '2026-12-31').chiusure(), giorni }).pct, 100);
  });
});

describe('Room e festivi, con la Suite su un database temporaneo', { skip: SALTA }, () => {
  let S, o, db; const id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  before(async () => {
    S = await avviaSuite();
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/room/run', {}), 'avvio Room');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    id.sede = (await uno(`INSERT INTO public.sites (code, name, kind, city, province) VALUES ('POL-T', 'Poliambulatorio Prova', 'POLIAMBULATORIO', 'Firenze', 'FI') RETURNING id`)).id;
    id.med = (await uno(`INSERT INTO public.people (kind, status, last_name, first_name, discipline) VALUES ('MEDICO', 'ATTIVO', 'Prova', 'Medico', 'Cardiologia') RETURNING id`)).id;
    // sede aperta dal lunedì al venerdì con un medico in ambulatorio 09-13
    const g7 = (f) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(f));
    const lv = (from, to) => g7((d) => [d, d < 5 ? [{ from, to }] : []]);
    const cur = must(await o.get(`/api/room/strutture/${id.sede}`), 'sede');
    const data = { hours: g7((d) => [d, { closed: d >= 5, open: '08:00', close: '19:00' }]), deskCapacity: 1, deskCapAM: 1, deskCapPM: 1, deskSplit: '14:00', plan: { markers: {} },
      ambulatori: [{ id: 'a1', nome: 'Ambulatorio 1', discipline: ['Cardiologia'], attrezzature: [], disp: lv('08:00', '19:00') }],
      personale: [{ id: 'm', nome: 'Medico Prova', tipo: 'medico', person_id: id.med, disciplina: 'Cardiologia', discipline: ['Cardiologia'], attrezzature: [], richiedeSanitario: false, dispositivi: [], supporto: '', disp: lv('09:00', '13:00') }] };
    must(await o.put(`/api/room/strutture/${id.sede}`, { data, version: cur.version }), 'salvataggio della sede');
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('genera dicembre 2026: nessun turno l\'8 e il 25; i turni generati in passato nei festivi si tolgono, quelli a mano restano', async () => {
    const ins = (data, nota, prof) => uno(`INSERT INTO room.turni (mese, sede_id, data, ora_da, ora_a, prof_id, profilo, nota) VALUES ('2026-12', $1, $2, '09:00', '13:00', $3, 'Medico', $4) RETURNING id`, [id.sede, data, prof, nota]);
    id.vecchio = (await ins('2026-12-08', 'generato dalla pianificazione', null)).id;   // scoperto generato prima della v0.99.43
    id.mano = (await ins('2026-12-25', 'guardia concordata', null)).id;                  // inserito a mano: non si tocca
    const g = must(await o.post('/api/room/personale/turni/genera', { mese: '2026-12', sede_id: id.sede }), 'genera');
    assert.equal(g.rimossi_festivi, 1); assert.equal(g.festivi_fonte, 'festivi nazionali (Piano Ferie non avviato)');
    assert.deepEqual(g.festivi.map((f) => f.data), ['2026-12-08', '2026-12-25', '2026-12-26']);
    const t = must(await o.get(`/api/room/personale/turni?mese=2026-12&sede_id=${id.sede}`), 'turni');
    const delMedico = t.turni.filter((x) => x.prof_id === id.med).map((x) => x.data.slice(0, 10));
    assert.equal(delMedico.length, 21, '23 giorni feriali meno 8 e 25 dicembre'); assert.ok(!delMedico.includes('2026-12-08') && !delMedico.includes('2026-12-25') && delMedico.includes('2026-12-07'));
    assert.ok(!t.turni.some((x) => x.id === id.vecchio)); assert.equal(t.turni.find((x) => x.id === id.mano).festivo, 'Natale');
    assert.deepEqual(t.festivi.map((f) => [f.data, f.nome]), [['2026-12-08', 'Immacolata Concezione'], ['2026-12-25', 'Natale'], ['2026-12-26', 'Santo Stefano']]);
  });
  test('Fabbisogno, Presenze e Calendario: il festivo non è uno scoperto, non prevede impegni, compare come chiusura', async () => {
    assert.deepEqual(must(await o.get('/api/room/personale/fabbisogno?mese=2026-12'), 'fabbisogno').turniScoperti, [], 'il turno a mano senza persona di Natale non è uno scoperto');
    // v0.99.46: il contatore della voce di menu segue la stessa regola della pagina (prima contava anche i turni nei festivi)
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM room.turni WHERE mese='2026-12' AND prof_id IS NULL`)).rows[0].n > 0, true, 'in archivio il turno senza persona di Natale c\'è');
    assert.deepEqual(must(await o.get('/api/room/badges?mese=2026-12'), 'contatore'), { scoperti: 0 });
    const g8 = must(await o.get(`/api/room/personale/presenze/giorno?sede_id=${id.sede}&data=2026-12-08`), 'giornata festiva');
    assert.deepEqual(g8.pianificati, []); assert.match(g8.pianoErrore, /Giorno festivo: Immacolata Concezione \(Piano Ferie\)/);
    assert.equal(must(await o.get(`/api/room/personale/presenze/giorno?sede_id=${id.sede}&data=2026-12-09`), 'giornata feriale').pianificati.length, 1);
    const ev = must(await o.get('/api/room/calendario/eventi?dal=2026-12-01&al=2026-12-31'), 'eventi');
    assert.deepEqual(ev.filter((e) => e.festivo).map((e) => [e.kind, e.sede_id, e.dal, e.id]), [['CHIUSURA', null, '2026-12-08', null], ['CHIUSURA', null, '2026-12-25', null], ['CHIUSURA', null, '2026-12-26', null]]);
  });
  test('con il Piano Ferie avviato: festivo aziendale, data esclusa e patrono della sede arrivano in Room', async () => {
    // tabelle del Piano Ferie come le crea il modulo (solo le due che Room legge)
    await db.query(`CREATE SCHEMA IF NOT EXISTS ferie; CREATE TABLE IF NOT EXISTS ferie.impostazioni (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS ferie.patroni (site_id INT PRIMARY KEY, giorno TEXT NOT NULL, santo TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`INSERT INTO ferie.impostazioni (key, value) VALUES ('festivi_aggiunti', $1), ('festivi_esclusi', $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify([{ data: '2026-12-24', nome: 'Vigilia' }]), JSON.stringify(['2026-12-08'])]);
    await db.query(`INSERT INTO ferie.patroni (site_id, giorno, santo) VALUES ($1, '12-14', 'San Prova') ON CONFLICT (site_id) DO UPDATE SET giorno = EXCLUDED.giorno`, [id.sede]);
    const g = must(await o.post('/api/room/personale/turni/genera', { mese: '2026-12', sede_id: id.sede }), 'genera');
    assert.equal(g.festivi_fonte, 'Piano Ferie');
    assert.deepEqual(g.festivi.map((f) => [f.data, f.sede_id]), [['2026-12-14', id.sede], ['2026-12-24', null], ['2026-12-25', null], ['2026-12-26', null]]);
    assert.equal(g.rimossi_festivi, 2, 'i turni del 14 (patrono) e del 24 (festivo aziendale) generati prima si tolgono');
    const giorni = must(await o.get(`/api/room/personale/turni?mese=2026-12&sede_id=${id.sede}`), 'turni').turni.filter((x) => x.prof_id === id.med).map((x) => x.data.slice(0, 10));
    assert.ok(giorni.includes('2026-12-08'), 'l\'8 dicembre, escluso dai festivi da HR, torna giorno di lavoro');
    assert.ok(!giorni.includes('2026-12-14') && !giorni.includes('2026-12-24') && !giorni.includes('2026-12-25'));
  });
});

// v0.99.18 · Gestione del Personale (CEO, 28/11/2026): la disciplina del libero professionista si sceglie da tendine annidate
// (professione → specializzazione), "Altro" si scrive a mano; professione e specializzazione sono anche filtri dell'elenco.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Professioni e specialità: elenco e regole pure', () => {
  let P;
  before(async () => { P = await import('../src/modules/contracts/lib/professioni.js'); });
  test('elenco del file: 30 professioni, 51 specialità mediche, odontoiatria divisa in tre; server e web identici', () => {
    assert.equal(P.PROFESSIONI.length, 30);
    assert.equal(P.professione('Medico chirurgo').specialita.length, 51);
    assert.deepEqual(P.professione('Odontoiatra').specialita.map((s) => s.nome), ['Chirurgia orale', 'Ortognatodonzia', 'Odontoiatria pediatrica']);
    assert.deepEqual(P.professione('Infermiere').specialita, []);
    assert.equal(fs.readFileSync(new URL('../src/modules/contracts/lib/professioni.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../../web/src/modules/contracts/professioni.js', import.meta.url), 'utf8'));
  });
  test('la disciplina si ricava dalla scelta; Altro vuole il testo; una specialità di un\'altra professione è rifiutata', () => {
    assert.deepEqual(P.disciplinaDa({ profession: 'Medico chirurgo', specialty: 'Radiodiagnostica', discipline: 'qualsiasi' }), { ok: true, disciplina: 'Radiodiagnostica' });
    assert.equal(P.disciplinaDa({ profession: 'Medico chirurgo' }).disciplina, 'Medico chirurgo');
    assert.equal(P.disciplinaDa({ profession: 'Fisioterapista' }).disciplina, 'Fisioterapista');
    assert.equal(P.disciplinaDa({ profession: 'Infermiere', specialty: 'Radiodiagnostica' }).ok, false);
    assert.equal(P.disciplinaDa({ profession: 'Altro' }).ok, false);
    assert.equal(P.disciplinaDa({ profession: 'Altro', discipline: 'Osteopata' }).disciplina, 'Osteopata');
    assert.equal(P.disciplinaDa({ profession: 'Stregone' }).ok, false);
    assert.equal(P.disciplinaDa({ discipline: 'Anatomia Patologica' }).disciplina, 'Anatomia Patologica', 'senza professione resta il testo (dati di prima, importazione)');
    assert.deepEqual([P.sceltaDa('anatomia patologica'), P.sceltaDa('Infermiere'), P.sceltaDa('Osteopata'), P.sceltaDa('')],
      [{ profession: 'Medico chirurgo', specialty: 'Anatomia patologica' }, { profession: 'Infermiere', specialty: '' }, { profession: 'Altro', specialty: '' }, { profession: '', specialty: '' }]);
  });
});

describe('Incarico del libero professionista: salvataggio e filtri', { skip: SALTA }, () => {
  let H, S, db, O, id = {};
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    O = (await H.datiProva(S.base)).o;
    assert.equal((await O.post('/api/travaso/contracts/run')).s, 200);
    const p = async (cognome) => (await db.query(`INSERT INTO public.people (kind, status, last_name, first_name) VALUES ('LP','ATTIVO',$1,'Prova') RETURNING id`, [cognome])).rows[0].id;
    id.rx = await p('Radiologo'); id.inf = await p('Infermiera'); id.altro = await p('Osteopata'); id.vecchio = await p('Vecchio'); id.strano = await p('Strano');
    await db.query(`INSERT INTO contracts.lp_contracts (resource_id, discipline) VALUES ($1, 'Anatomia Patologica'), ($2, 'Naturopatia')`, [id.vecchio, id.strano]);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('il server ricava la disciplina dalla scelta e rifiuta ciò che non è in elenco', async () => {
    assert.equal((await O.put(`/api/contracts/resources/${id.rx}/lp`, { profession: 'Medico chirurgo', specialty: 'Radiodiagnostica', discipline: 'testo ignorato' })).s, 200);
    assert.equal((await O.put(`/api/contracts/resources/${id.inf}/lp`, { profession: 'Infermiere' })).s, 200);
    assert.equal((await O.put(`/api/contracts/resources/${id.altro}/lp`, { profession: 'Altro' })).s, 400, 'Altro senza testo');
    assert.equal((await O.put(`/api/contracts/resources/${id.altro}/lp`, { profession: 'Altro', discipline: 'Osteopata' })).s, 200);
    assert.equal((await O.put(`/api/contracts/resources/${id.inf}/lp`, { profession: 'Infermiere', specialty: 'Pediatria' })).s, 400);
    assert.equal((await O.put(`/api/contracts/resources/${id.inf}/lp`, { profession: 'Professione inventata' })).s, 400);
    const r = (await db.query(`SELECT resource_id, profession, specialty, discipline FROM contracts.lp_contracts WHERE resource_id = ANY($1::int[]) ORDER BY resource_id`, [[id.rx, id.inf, id.altro]])).rows;
    assert.deepEqual(r.map((x) => [x.profession, x.specialty, x.discipline]), [['Medico chirurgo', 'Radiodiagnostica', 'Radiodiagnostica'], ['Infermiere', null, 'Infermiere'], ['Altro', null, 'Osteopata']]);
  });

  test('filtri dell\'elenco: professione, specializzazione, Altro; la disciplina scritta a mano in passato si ritrova per nome', async () => {
    const elenco = async (q) => { const r = await O.get(`/api/contracts/resources?kind=LP&${q}`); assert.equal(r.s, 200, r.text); return (Array.isArray(r.j) ? r.j : r.j.rows).map((x) => x.last_name).sort(); };
    assert.deepEqual(await elenco('profession=Medico%20chirurgo'), ['Radiologo', 'Vecchio']);
    assert.deepEqual(await elenco('profession=Medico%20chirurgo&specialty=Radiodiagnostica'), ['Radiologo']);
    assert.deepEqual(await elenco('profession=Medico%20chirurgo&specialty=Anatomia%20patologica'), ['Vecchio']);
    assert.deepEqual(await elenco('profession=Infermiere'), ['Infermiera']);
    assert.deepEqual(await elenco('profession=Altro'), ['Osteopata', 'Strano']);
  });
});

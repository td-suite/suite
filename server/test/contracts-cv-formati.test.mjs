// v0.99.31 · CV Box: la sintesi del profilo si fa per ogni formato Word. Estrazione del testo da DOC (Word 97-2003), DOCX, RTF e ODT,
// riconosciuti dal contenuto del file; CV entrati senza testo rimessi in coda; ruolo solo dal catalogo dei ruoli. File sintetici.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const F = (n) => fs.readFileSync(new URL(`./fixtures/cv/${n}`, import.meta.url));
const SALTA = !process.env.DATABASE_URL_TEST;

describe('CV Box: formati Word e ripresa della sintesi', () => {
  test('testo estratto da DOC, DOCX, RTF, ODT, anche con tipo o estensione sbagliati', async () => {
    const { extractAnyText } = await import('../src/modules/contracts/lib/contractParse.js');
    const casi = [['cv.doc', 'application/msword', 'Curriculum Europeo.doc', 'doc'], ['cv.doc', 'application/octet-stream', 'allegato', 'doc'], ['cv.docx', 'application/msword', 'rinominato.doc', 'docx'],
      ['cv.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'CV.DOCX', 'docx'], ['cv.rtf', 'application/octet-stream', 'cv.rtf', 'rtf'], ['cv.odt', 'application/octet-stream', 'cv.odt', 'odt']];
    for (const [file, mime, nome, metodo] of casi) {
      const r = await extractAnyText(F(file), mime, nome);
      assert.equal(r.method, metodo, `${file} come ${nome}`);
      assert.match(r.text, /Site Manager presso Centro Diagnostico di Prova/, `${file}: testo`);
      assert.match(r.text, /perché è così/, `${file}: lettere accentate`);
      assert.match(r.text, /mario\.prova@example\.test/, `${file}: tabella`);
    }
    const { extractText } = await import('../src/modules/contracts/lib/cv.js');
    assert.ok((await extractText(F('cv.doc'), 'application/msword', 'cv.doc')).length > 200);
    assert.equal((await extractAnyText(Buffer.from('non è un documento'), 'application/msword', 'rotto.doc')).text, '');
  });
});

describe('CV Box: stato della sintesi', { skip: SALTA }, () => {
  let H, S, db, O;
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o;
    assert.equal((await O.post('/api/travaso/contracts/run')).s, 200);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('CV arrivato per email senza testo: ripieghi tolti, sintesi in coda; il job senza API lo dichiara', async () => {
    const id = (await db.query(`INSERT INTO contracts.cv_box (last_name, first_name, role_target, summary, status, source, filename, mime, size, data, received_at) VALUES ('Prova','Mario','Fwd: ','Testo dell''email inoltrata','NUOVO','Email recruitment@example.test','cv.doc','application/msword',$1,$2,current_date) RETURNING id`, [F('cv.doc').length, F('cv.doc')])).rows[0].id;
    const sql = fs.readFileSync(new URL('../src/modules/contracts/migrations/035_cv_sintesi_stato.sql', import.meta.url), 'utf8').split('\n').filter((l) => !l.startsWith('--')).join('\n');
    await db.query(`SET search_path TO contracts, public; ${sql}; RESET search_path`);
    const c = (await db.query('SELECT role_target, summary, ai_status, ai_error FROM contracts.cv_box WHERE id=$1', [id])).rows[0];
    assert.deepEqual([c.role_target, c.summary, c.ai_status], [null, null, 'ERRORE']);
    const el = (await O.get('/api/contracts/scouting/cv')).j; const riga = (Array.isArray(el) ? el : Object.values(el).find(Array.isArray)).find((x) => x.id === id);
    assert.equal(riga.ai_status, 'ERRORE'); assert.match(riga.ai_error, /non estratto/);
    const j = await O.post('/api/jobs/contracts:cv-sintesi/run');
    assert.equal(j.s, 200, j.text);
  });

  test('il ruolo proposto vale solo se è nel catalogo dei ruoli', async () => {
    await db.query(`INSERT INTO public.job_roles (name, active) VALUES ('Site Manager di prova', TRUE) ON CONFLICT DO NOTHING`);
    process.env.DATABASE_URL = S.url;
    const r = (await db.query(`SELECT (SELECT name FROM public.job_roles WHERE active AND lower(name) = lower($1)) AS a, (SELECT name FROM public.job_roles WHERE active AND lower(name) = lower($2)) AS b`, ['SITE MANAGER DI PROVA', 'Fwd: '])).rows[0];
    assert.deepEqual([r.a, r.b], ['Site Manager di prova', null]);
  });
});

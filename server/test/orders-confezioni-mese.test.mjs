// v0.99.31 · Ordini, Produzione: le confezioni al mese = pezzi consumati ÷ pezzi per confezione. Gli articoli del catalogo Silva hanno
// pack_size 1 (si ordina la scatola): i pezzi contenuti si leggono dalla descrizione (unit_pieces) e pack_size resta quello di Silva.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Confezioni al mese dal consumo', { skip: SALTA }, () => {
  let H, S, db, O, sede; const A = {};
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o; sede = D.site.pp1;
    assert.equal((await O.post('/api/travaso/orders/run')).s, 200);
    await db.query(`INSERT INTO orders.categories (code, name) VALUES ('PROVA','Prova') ON CONFLICT DO NOTHING`);
    const a = async (k, code, name, pack = 1) => { A[k] = (await db.query(`INSERT INTO orders.articles (code, silva_code, source, category_code, name, unit, pack_size, pack_label, visible_all) VALUES ($1,$1,'SILVA','PROVA',$2,'Cf',$3,'confezione',TRUE) RETURNING id`, [code, name, pack])).rows[0].id; };
    await a('giallo', 'CM-1', 'Provetta di prova t/giallo gel+attivatore asp.5ml. 1x100pz.');
    await a('urine', 'CM-2', 'Provetta di prova cilindrica urine asp.9ml. 100 pz.');
    await a('sfuso', 'CM-3', 'Contenitore di prova con tappo a vite ster. Sfusi 1pz.');
    await a('ignoto', 'CM-4', 'Articolo di prova senza indicazione');
    await a('gia100', 'CM-5', 'Provetta di prova 100 pz. già a pezzi', 100);
    // stessa regola della migrazione 026, rieseguita sugli articoli appena inseriti
    const sql = fs.readFileSync(new URL('../src/modules/orders/migrations/026_pezzi_per_unita.sql', import.meta.url), 'utf8');
    await db.query(`SET search_path TO orders, public; ${sql.split('\n').filter((l) => !l.startsWith('--')).join('\n')}; RESET search_path`);
    const esami = [['X1', 'giallo', 897], ['X2', 'urine', 97], ['X3', 'sfuso', 85], ['X4', 'ignoto', 40], ['X5', 'gia100', 250]];
    for (const [c, k, n] of esami) {
      await db.query(`INSERT INTO orders.exam_mappings (exam_code, exam_name, article_id, qty_per_exam, source) VALUES ($1, $2, $3, 1, 'MANUALE')`, [c, `Esame di prova ${c}`, A[k]]);
      await db.query(`INSERT INTO orders.production (struttura_id, month, exam_code, qty, source) VALUES ($1, date_trunc('month', now())::date, $2, $3, 'MANUALE')`, [sede, c, n]);
    }
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('pezzi letti dalla descrizione; pack_size (unità ordinate a Silva) intatto', async () => {
    const r = (await db.query('SELECT code, pack_size, unit_pieces FROM orders.articles WHERE code LIKE $1 ORDER BY code', ['CM-%'])).rows;
    assert.deepEqual(r.map((x) => [x.code, x.pack_size, x.unit_pieces]), [['CM-1', 1, 100], ['CM-2', 1, 100], ['CM-3', 1, 1], ['CM-4', 1, null], ['CM-5', 100, null]]);
    const { pezziDaNome } = await import('../src/modules/orders/lib/pezzi.js');
    assert.deepEqual(['Provetta 1x100pz.', 'urine 9ml. 100 pz.', 'Sfusi 1pz.', '2 x 50 pezzi', 'asp.3,5ml senza numero'].map(pezziDaNome), [100, 100, 1, 100, null]);
  });

  test('confezioni al mese = pezzi ÷ pezzi per confezione', async () => {
    const c = (await O.get(`/api/orders/stock/consumption?struttura_id=${sede}`)).j;
    const di = (k) => c.items.find((x) => x.article_id === A[k]);
    assert.deepEqual([di('giallo').units, di('giallo').packs, di('giallo').pezzi_confezione], [897, 8.97, 100]);
    assert.deepEqual([di('urine').units, di('urine').packs], [97, 0.97]);
    assert.deepEqual([di('sfuso').units, di('sfuso').packs, di('sfuso').pezzi_da_indicare], [85, 85, false]);
    assert.deepEqual([di('ignoto').packs, di('ignoto').pezzi_da_indicare], [40, true], 'senza indicazione: calcolo su 1, segnalato');
    assert.deepEqual([di('gia100').packs, di('gia100').pezzi_confezione], [2.5, 100], 'pack_size già a pezzi: non si moltiplica');
  });

  test('la scheda articolo corregge i pezzi; il nome dell\'esame arriva dalla correlazione', async () => {
    const art = (await O.get('/api/orders/articles?all=1')).j.find((x) => x.id === A.ignoto);
    const r = await O.put(`/api/orders/articles/${A.ignoto}`, { name: art.name, unit: art.unit, pack_size: art.pack_size, pack_label: art.pack_label, unit_pieces: 20 });
    assert.equal(r.s, 200, r.text);
    const c = (await O.get(`/api/orders/stock/consumption?struttura_id=${sede}`)).j;
    assert.equal(c.items.find((x) => x.article_id === A.ignoto).packs, 2);
    const p = (await O.get(`/api/orders/production?struttura_id=${sede}`)).j;
    assert.equal(p.find((x) => x.exam_code === 'X1').exam_name, 'Esame di prova X1');
  });
});

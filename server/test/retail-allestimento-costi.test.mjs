// Retail v0.99.86 (CEO, 17/12/2026) · allestimento sulla planimetria della sede e costo per test dalla distinta base di Ordini.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Retail 0.99.86: costo per test (regole pure)', () => {
  test('costo di un pezzo dalla confezione; costo dei materiali; materiali senza prezzo', async () => {
    const A = await import('../src/modules/retail/routes/allestimento.js');
    assert.equal(A.costoPezzo({ unit_price: 12, pack_size: 1, unit_pieces: 100 }), 0.12);
    assert.equal(A.costoPezzo({ unit_price: 30, pack_size: 10, unit_pieces: null }), 3);
    assert.equal(A.costoPezzo({ unit_price: null, pack_size: 1 }), null); assert.equal(A.costoPezzo({ unit_price: 0, pack_size: 1 }), null);
    assert.deepEqual(A.costoMateriali([{ qty_per_exam: 1, unit_price: 12, pack_size: 1, unit_pieces: 100 }, { qty_per_exam: 2, unit_price: 30, pack_size: 10 }]), { costo: 6.12, materiali: 2, senza_prezzo: 0, completo: true });
    assert.deepEqual(A.costoMateriali([{ qty_per_exam: 1, unit_price: 12, pack_size: 100 }, { qty_per_exam: 1, unit_price: null, pack_size: 1 }]), { costo: 0.12, materiali: 2, senza_prezzo: 1, completo: false });
    assert.deepEqual(A.costoMateriali([{ qty_per_exam: 1, unit_price: null, pack_size: 1 }]), { costo: null, materiali: 1, senza_prezzo: 1, completo: false });
    assert.deepEqual(A.costoMateriali([]), { costo: null, materiali: 0, senza_prezzo: 0, completo: false });
  });
});

describe('Retail 0.99.86: planimetria con allestimento e costo per test da Ordini', { skip: SALTA }, () => {
  let H, S, db, O, D, id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const must = (r, c) => { assert.ok(r.s < 300, `${c}: ${r.s} ${r.text}`); return r.j; };
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    D = await H.datiProva(S.base); O = D.o;
    must(await O.post('/api/travaso/retail/run'), 'retail'); must(await O.post('/api/travaso/orders/run'), 'orders');
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('allestimento: elementi di esposizione e dotazioni, posizione sulla pianta, planimetria unica della Suite', async () => {
    const sede = D.site.pp1;
    const zona = (await uno(`SELECT id FROM retail.exposure_zones WHERE code='QUADRI'`)).id;
    assert.ok(zona, 'la zona Quadri e pannelli nasce con la migrazione');
    id.item = (await uno(`INSERT INTO retail.exposure_items (site_id, zone_id, material, format, status) VALUES ($1,$2,'Quadro istituzionale','70x100','INSTALLATO') RETURNING id`, [sede, zona])).id;
    id.asset = (await uno(`INSERT INTO retail.site_assets (site_id, kind, name, quantity) VALUES ($1,'MONITOR','Monitor sala d''attesa 43 pollici',1) RETURNING id`, [sede])).id;
    let a = must(await O.get(`/api/retail/sedi/${sede}/allestimento`), 'allestimento');
    assert.equal(a.planimetria, null); assert.deepEqual(a.elementi.map((e) => [e.tipo, e.nome, e.plan_x]), [['ESPOSIZIONE', 'Quadro istituzionale', null], ['DOTAZIONE', 'Monitor sala d\'attesa 43 pollici', null]]);
    assert.equal((await fetch(`${S.base}/api/retail/sedi/${sede}/planimetria/file`, { headers: { cookie: O.cookie, 'X-Requested-With': 'td-suite' } })).status, 404);
    // planimetria caricata una volta sola nell'anagrafica delle sedi
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await db.query(`INSERT INTO public.site_documents (site_id, kind, filename, mime, size, sha256, data) VALUES ($1,'PLANIMETRIA','pianta.png','image/png',$2,'prova',$3)`, [sede, png.length, png]);
    a = must(await O.get(`/api/retail/sedi/${sede}/allestimento`), 'allestimento 2');
    assert.deepEqual([a.planimetria.filename, a.planimetria.pdf], ['pianta.png', false]);
    const f = await fetch(`${S.base}/api/retail/sedi/${sede}/planimetria/file`, { headers: { cookie: O.cookie, 'X-Requested-With': 'td-suite' } });
    assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'image/png'); assert.equal(Buffer.from(await f.arrayBuffer()).length, png.length);
    assert.equal((await O.put(`/api/retail/sedi/${sede}/allestimento/posizione`, { tipo: 'ESPOSIZIONE', id: id.item, x: 42.5, y: 18 })).s, 200);
    assert.equal((await O.put(`/api/retail/sedi/${sede}/allestimento/posizione`, { tipo: 'DOTAZIONE', id: id.asset, x: 80, y: 60.25 })).s, 200);
    assert.equal((await O.put(`/api/retail/sedi/${sede}/allestimento/posizione`, { tipo: 'ESPOSIZIONE', id: id.item, x: 120, y: 10 })).s, 400, 'fuori dalla pianta');
    assert.equal((await O.put(`/api/retail/sedi/${sede}/allestimento/posizione`, { tipo: 'ESPOSIZIONE', id: id.item, x: 10, y: null })).s, 400, 'posizione incompleta');
    assert.equal((await O.put(`/api/retail/sedi/${D.site.hq}/allestimento/posizione`, { tipo: 'ESPOSIZIONE', id: id.item, x: 10, y: 10 })).s, 404, 'elemento di un\'altra sede');
    a = must(await O.get(`/api/retail/sedi/${sede}/allestimento`), 'allestimento 3');
    assert.equal(a.collocati, 2); assert.deepEqual(a.elementi.map((e) => [e.plan_x, e.plan_y]), [[42.5, 18], [80, 60.25]]);
    assert.equal((await O.put(`/api/retail/sedi/${sede}/allestimento/posizione`, { tipo: 'DOTAZIONE', id: id.asset, x: null, y: null })).s, 200);
    assert.equal(must(await O.get(`/api/retail/sedi/${sede}/allestimento`), 'allestimento 4').collocati, 1);
  });

  test('costo per test: materiali dalle correlazioni di Ordini, confronto con il costo di Retail, margine; "usa il costo di Ordini" solo dove manca', async () => {
    await db.query(`INSERT INTO orders.categories (code, name) VALUES ('PROVA','Prova') ON CONFLICT DO NOTHING`);
    const art = async (code, price, pieces) => (await uno(`INSERT INTO orders.articles (code, silva_code, category_code, name, unit, pack_size, pack_label, source, unit_price, unit_pieces) VALUES ($1,$1,'PROVA',$1,'pz',1,'Confezione','SILVA',$2,$3) RETURNING id`, [code, price, pieces])).id;
    const provetta = await art('PROVETTA', 12, 100); const ago = await art('AGO', 8, 100); const senza = await art('SENZAPREZZO', null, 50);
    await db.query(`INSERT INTO orders.exam_mappings (exam_code, exam_name, article_id, qty_per_exam) VALUES ('GLU','Glicemia',$1,1),('GLU','Glicemia',$2,1),('TSH','TSH',$1,1),('TSH','TSH',$3,1),('SOLO','Solo senza prezzo',$3,1)`, [provetta, ago, senza]);
    const prod = async (code, descr, price, cost, fonte) => (await uno(`INSERT INTO retail.products (code, description, price, cost, cost_source, active) VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id`, [code, descr, price, cost, fonte])).id;
    id.glu = await prod('GLU', 'Glicemia', 3, null, null); id.tsh = await prod('TSH', 'TSH riflesso', 9, 4, 'MANUALE'); id.eco = await prod('ECO', 'Ecografia', 60, null, null); id.car = await prod('CARO', 'Sotto costo', 1, 5, 'DISTINTA');
    const c = must(await O.get('/api/retail/costi'), 'costi');
    assert.equal(c.ordini_attivo, true);
    const r = Object.fromEntries(c.righe.filter((x) => ['GLU', 'TSH', 'ECO', 'CARO'].includes(x.code)).map((x) => [x.code, x]));
    assert.deepEqual([r.GLU.cost, r.GLU.costo_ordini, r.GLU.materiali, r.GLU.ordini_completo, r.GLU.margine, r.GLU.margine_pct], [null, 0.2, 2, true, 2.8, 93.3]);
    assert.deepEqual([r.TSH.cost, r.TSH.costo_ordini, r.TSH.materiali_senza_prezzo, r.TSH.ordini_completo, r.TSH.scostamento, r.TSH.margine], [4, 0.12, 1, false, -3.88, 5]);
    assert.deepEqual([r.ECO.cost, r.ECO.costo_ordini, r.ECO.margine], [null, null, null]);
    assert.equal(r.CARO.margine, -4);
    assert.ok(c.sintesi.sotto_costo >= 1 && c.sintesi.solo_ordini >= 1 && c.sintesi.esami_correlati === 3 && c.sintesi.correlazioni === 5);
    const ap = must(await O.post('/api/retail/costi/applica', {}), 'applica');
    assert.equal(ap.aggiornate, 1, 'solo GLU: senza costo in Retail e distinta completa');
    assert.deepEqual(await uno('SELECT cost::float AS cost, cost_source FROM retail.products WHERE id=$1', [id.glu]), { cost: 0.2, cost_source: 'ORDINI' });
    assert.deepEqual(await uno('SELECT cost::float AS cost, cost_source FROM retail.products WHERE id=$1', [id.tsh]), { cost: 4, cost_source: 'MANUALE' }, 'il costo inserito a mano non si tocca');
    // il costo di Ordini segue i prezzi d'acquisto: cambia il prezzo, si riapplica
    await db.query('UPDATE orders.articles SET unit_price=24 WHERE id=$1', [provetta]);
    assert.equal(must(await O.post('/api/retail/costi/applica', {}), 'riapplica').aggiornate, 1);
    assert.equal((await uno('SELECT cost::float AS cost FROM retail.products WHERE id=$1', [id.glu])).cost, 0.32);
  });
});

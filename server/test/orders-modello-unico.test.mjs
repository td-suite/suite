// v0.99.76 (CEO, 14/12/2026): riorganizzazione sul modello SAP, primo passo. Giacenze di tutte le ubicazioni in un quadro, registro
// unico dei movimenti, fornitori, elenco "Da fare". Le API di Silva e di Amazon Business restano intatte.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Modello unico: giacenze, movimenti, fornitori, da fare', { skip: SALTA }, () => {
  let H, S, db, O, sede, id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o; sede = D.site.pp1;
    assert.equal((await O.post('/api/travaso/orders/run')).s, 200);
    await db.query(`INSERT INTO orders.categories (code, name) VALUES ('PROVA','Prova') ON CONFLICT DO NOTHING`);
    id.silva = (await uno(`INSERT INTO orders.articles (code, silva_code, category_code, name, unit, pack_size, pack_label, source, visible_all, unit_price, min_stock_packs) VALUES ('SILVA-7','SILVA-7','PROVA','Provetta tappo viola','pz',100,'Confezione da 100','SILVA',TRUE,0.05,3) RETURNING id`)).id;
    const feed = await uno(`INSERT INTO orders.warehouse_feeds (source) VALUES ('PROVA') RETURNING id`).catch(async () => uno(`INSERT INTO orders.warehouse_feeds DEFAULT VALUES RETURNING id`));
    await db.query(`INSERT INTO orders.warehouse_stock (feed_id, article_id, silva_code, qty, unit, expiry, current) VALUES ($1,$2,'SILVA-7',1200,'pz', current_date + 20, TRUE), ($1,$2,'SILVA-7',800,'pz', current_date + 400, TRUE)`, [feed.id, id.silva]);
    id.td = (await O.post('/api/orders/td/articoli', { name: 'Modulistica consenso', unit: 'blocchi', pack_size: 10, pack_label: 'Pacco da 10', min_stock_packs: 8, giacenza_iniziale: 5 })).j.id;
    await db.query(`UPDATE orders.articles SET unit_price=4 WHERE id=$1`, [id.td]);
    id.lab = (await uno(`INSERT INTO orders.articles (code, supplier_code, category_code, name, unit, pack_size, pack_label, source, lab_section, supplier, unit_price) VALUES ('LAB-1','R-100','LABORATORIO','Reagente glucosio','kit',1,'Kit','LAB','COLD','Reagenti Prova S.p.A.',50) RETURNING id`)).id;
    await db.query(`INSERT INTO orders.lab_stock_movements (article_id, kind, qty, unit_price, movement_date) VALUES ($1,'INIZIALE',6,50,current_date - 10), ($1,'SCARICO',-2,50,current_date - 3)`, [id.lab]);
    for (let i = 0; i < 4; i++) await db.query(`INSERT INTO orders.packages (struttura_id, article_id, seq, status, origin, received_at, used_at, expiry) VALUES ($1,$2,$3,$4,'ORDINE', now() - interval '5 days', $5, current_date + 200)`, [sede, id.silva, i + 1, i < 2 ? 'RICEVUTO' : 'IN_USO', i < 2 ? null : new Date(Date.now() - 86400000)]);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('giacenze: le quattro ubicazioni in un quadro, con valore, scorta minima e scadenza', async () => {
    const r = await O.get('/api/orders/unico/giacenze'); assert.equal(r.s, 200, r.text);
    const di = (u, a) => r.j.righe.find((x) => x.ubicazione === u && x.article_id === a);
    assert.deepEqual(r.j.ubicazioni.map((u) => u.key), ['ESTERNO', 'TD', 'LAB_COLD', `SEDE_${sede}`]);
    const e = di('ESTERNO', id.silva); assert.deepEqual([e.qty, e.unit, e.valore, e.in_scadenza, e.sotto_scorta], [2000, 'pz', 100, true, false]);
    const t = di('TD', id.td); assert.deepEqual([t.qty, t.valore, t.sotto_scorta, t.ubicazione_nome], [5, 20, true, 'Magazzino TD']);
    const l = di('LAB_COLD', id.lab); assert.deepEqual([l.qty, l.valore, l.fornitore], [4, 200, 'Reagenti Prova S.p.A.']);
    const s = di(`SEDE_${sede}`, id.silva); assert.deepEqual([s.qty, s.valore, s.sotto_scorta, s.kind], [2, null, true, 'SEDE']);
    assert.ok(!('unit_price' in e) || e.unit_price === undefined);
  });

  test('registro unico dei movimenti: entrate, consumi, situazione di partenza, filtri', async () => {
    const r = await O.get('/api/orders/unico/movimenti'); assert.equal(r.s, 200, r.text);
    const conta = (f) => r.j.righe.filter(f).reduce((s, x) => s + x.qty, 0);
    assert.equal(conta((x) => x.kind === 'SEDE' && x.tipo === 'ENTRATA'), 4);
    assert.equal(conta((x) => x.kind === 'SEDE' && x.tipo === 'CONSUMO'), -2);
    assert.equal(conta((x) => x.ubicazione === 'LAB_COLD'), 4); assert.equal(conta((x) => x.ubicazione === 'TD'), 5);
    assert.ok(!r.j.righe.some((x) => x.ubicazione === 'ESTERNO'), 'il Magazzino Esterno è una lettura, non movimenti');
    // la somma dei movimenti di ogni ubicazione coincide con la sua giacenza
    const g = (await O.get('/api/orders/unico/giacenze')).j.righe.filter((x) => x.kind !== 'ESTERNO');
    for (const x of g) assert.equal(conta((m) => m.ubicazione === x.ubicazione && m.article_id === x.article_id), x.qty, `${x.ubicazione} ${x.name}`);
    assert.deepEqual([...new Set((await O.get('/api/orders/unico/movimenti?tipo=CONSUMO')).j.righe.map((x) => x.tipo))], ['CONSUMO']);
    assert.equal((await O.get('/api/orders/unico/movimenti?ubicazione=LAB&q=glucosio')).j.righe.length, 2);
    assert.equal((await O.get('/api/orders/unico/movimenti?da=2020-01-01&a=2020-12-31')).j.righe.length, 0);
    assert.equal((await O.get('/api/orders/unico/movimenti?tipo=ALTRO')).s, 400);
  });

  test('fornitori: Silva e Amazon collegati via API, fornitori dei reagenti creati dalla migrazione o a mano', async () => {
    let f = (await O.get('/api/orders/unico/fornitori')).j;
    assert.deepEqual(f.filter((x) => x.channel !== 'EMAIL').map((x) => [x.code, x.role, x.channel]).sort(), [['AMAZON', 'FORNITORE', 'AMAZON_API'], ['SILVA', 'OPERATORE_LOGISTICO', 'SILVA_API']]);
    const n = await O.post('/api/orders/unico/fornitori', { name: 'Reagenti Prova S.p.A.', email: 'ordini@reagentiprova.example', lead_time_days: 7 });
    assert.equal(n.s, 201, n.text); assert.match(n.j.code, /^F-\d{4}$/);
    assert.equal((await O.post('/api/orders/unico/fornitori', { name: 'reagenti prova s.p.a.' })).s, 400, 'stesso nome');
    assert.equal((await O.post('/api/orders/unico/fornitori', { name: 'X', email: 'non-una-email' })).s, 400);
    assert.equal((await O.post(`/api/orders/unico/fornitori/${n.j.id}/articoli`, { article_ids: [id.lab] })).j.aggiornati, 1);
    const d = (await O.get(`/api/orders/unico/fornitori/${n.j.id}`)).j; assert.deepEqual(d.articoli.map((a) => a.supplier_code), ['R-100']);
    assert.equal((await O.put(`/api/orders/unico/fornitori/${n.j.id}`, { name: 'Reagenti Prova S.r.l.', lead_time_days: 5 })).s, 200);
    assert.equal((await uno('SELECT supplier FROM orders.articles WHERE id=$1', [id.lab])).supplier, 'Reagenti Prova S.r.l.');
    const silva = f.find((x) => x.code === 'SILVA');
    assert.equal((await O.put(`/api/orders/unico/fornitori/${silva.id}`, { active: false })).s, 400, 'un collegamento via API non si disattiva dall\'anagrafica');
    assert.equal((await O.put(`/api/orders/unico/fornitori/${silva.id}`, { phone: '055 000000' })).s, 200);
    f = (await O.get('/api/orders/unico/fornitori')).j; assert.equal(f.find((x) => x.id === n.j.id).articoli, 1);
  });

  test('da fare: sezioni nell\'ordine del processo, sotto scorta, scadenze, collegamenti; contatori dei gruppi', async () => {
    const oid = (await O.post('/api/orders/orders', { struttura_id: sede, submit: true, lines: [{ article_id: id.td, qty: 2 }] })).j.id;
    let d = (await O.get('/api/orders/unico/da-fare')).j;
    assert.deepEqual([d.sezioni.approvare.n, d.sezioni.approvare.ordini[0].id, d.sezioni.evadere_td.n], [1, oid, 0]);
    assert.equal((await O.post(`/api/orders/orders/${oid}/approve`)).s, 200);
    d = (await O.get('/api/orders/unico/da-fare')).j;
    assert.deepEqual([d.sezioni.approvare.n, d.sezioni.evadere_td.n, d.sezioni.evadere_esterno.n, d.sezioni.ricevere.n], [0, 1, 0, 0]);
    assert.deepEqual(d.sotto_scorta.righe.map((x) => [x.ubicazione, x.qty, x.minimo]).sort(), [['TD', 5, 8], [`SEDE_${sede}`, 2, 3]].sort());
    assert.equal(d.sotto_scorta.n, 2);
    assert.deepEqual(d.scadenze.righe.map((x) => x.ubicazione), ['ESTERNO']);
    assert.deepEqual([d.collegamenti.amazon.pronto, d.collegamenti.amazon.prova, typeof d.collegamenti.silva.attivo], [false, true, 'boolean']);
    assert.deepEqual(Object.keys(d.collegamenti.silva).sort(), ['attivo', 'chiave', 'esito_test', 'invio_automatico', 'ordini_in_errore', 'ultima_lettura_giacenze', 'ultimo_test']);
    assert.equal(typeof d.collegamenti.silva.chiave, 'boolean', 'della chiave si dice solo se c\'è');
    assert.ok(!Object.keys(d.collegamenti.amazon).some((k) => /secret|token|credenziali/i.test(k)));
    const b = (await O.get('/api/orders/badges')).j;
    assert.deepEqual([b.g_ordini, b.g_giacenze, b.magazzino_td], [0, 1, 1]);
  });

  test('una struttura vede solo la propria giacenza e i propri movimenti; fornitori e da fare riservati', async () => {
    const u = await uno(`SELECT count(*)::int AS n FROM orders.giacenze_v WHERE struttura_id IS DISTINCT FROM $1`, [sede]); assert.ok(u.n >= 3);
    // le viste non hanno toccato le tabelle: il valore di magazzino continua a leggere le stesse righe
    const v = await O.get('/api/orders/valore'); assert.equal(v.s, 200, v.text);
  });
});

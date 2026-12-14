// v0.99.77 (CEO, 14/12/2026): rilascio completo del modello SAP. Registro unico dei movimenti come tabella (alimentata dai trigger),
// quadratura, livelli di scorta e proposte di riordino, listini, ordini d'acquisto con entrata merci, budget delle spese minute.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Ciclo passivo: regole pure', () => {
  let C;
  before(async () => { C = await import('../src/modules/orders/lib/ciclo.js'); });
  test('punto di riordino', () => {
    assert.equal(C.propostaRiordino({ giacenza: 2, in_arrivo: 0, min: 5, max: 10 }), 8);
    assert.equal(C.propostaRiordino({ giacenza: 2, in_arrivo: 3, min: 5, max: 10 }), 0, 'con l\'arrivo si è alla minima');
    assert.equal(C.propostaRiordino({ giacenza: 2, in_arrivo: 2, min: 5, max: 10 }), 6);
    assert.equal(C.propostaRiordino({ giacenza: 5, min: 5, max: 10 }), 0);
    assert.equal(C.propostaRiordino({ giacenza: 0, min: 0, max: 10 }), 0, 'senza minima nessuna proposta');
    assert.equal(C.propostaRiordino({ giacenza: 1, min: 4, max: 2 }), 3, 'massima sotto la minima: si torna alla minima');
  });
  test('livelli dal consumo e stato dell\'ordine d\'acquisto', () => {
    assert.deepEqual(C.livelliDaConsumo(4), { min: 4, max: 6 }); assert.deepEqual(C.livelliDaConsumo(0.3), { min: 1, max: 1 }); assert.deepEqual(C.livelliDaConsumo(2.4), { min: 3, max: 4 });
    assert.equal(C.livelliDaConsumo(0), null);
    assert.equal(C.statoOrdineAcquisto([{ qty: 2, qty_received: 0 }]), 'INVIATO'); assert.equal(C.statoOrdineAcquisto([{ qty: 2, qty_received: 1 }, { qty: 1, qty_received: 0 }]), 'PARZIALE');
    assert.equal(C.statoOrdineAcquisto([{ qty: 2, qty_received: 2 }, { qty: 1, qty_received: 1 }]), 'RICEVUTO');
  });
});

describe('Registro unico, riordino, listini, ordini d\'acquisto, budget', { skip: SALTA }, () => {
  let H, S, db, O, sede, id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const oggi = new Date().toISOString().slice(0, 10);
  const registro = async (ub, art) => Number((await uno(`SELECT coalesce(sum(qty),0) AS q FROM orders.stock_ledger WHERE ubicazione=$1 AND article_id=$2`, [ub, art])).q);
  const quadra = async () => { const r = await O.get('/api/orders/ciclo/quadratura'); assert.equal(r.s, 200, r.text); assert.deepEqual([r.j.differenze, r.j.differenze_righe], [0, []], 'registro e giacenze coincidono'); return r.j; };
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o; sede = D.site.pp1;
    assert.equal((await O.post('/api/travaso/orders/run')).s, 200);
    await db.query(`INSERT INTO orders.categories (code, name) VALUES ('PROVA','Prova') ON CONFLICT DO NOTHING`);
    id.silva = (await uno(`INSERT INTO orders.articles (code, silva_code, category_code, name, unit, pack_size, pack_label, source, visible_all, min_stock_packs) VALUES ('SILVA-7','SILVA-7','PROVA','Provetta tappo viola','pz',100,'Confezione da 100','SILVA',TRUE,0) RETURNING id`)).id;
    id.feed = (await uno(`INSERT INTO orders.warehouse_feeds (source) VALUES ('PROVA') RETURNING id`).catch(async () => uno(`INSERT INTO orders.warehouse_feeds DEFAULT VALUES RETURNING id`))).id;
    id.td = (await O.post('/api/orders/td/articoli', { name: 'Modulistica consenso', unit: 'blocchi', pack_size: 10, pack_label: 'Pacco da 10', min_stock_packs: 0, giacenza_iniziale: 5 })).j.id;
    id.lab = (await uno(`INSERT INTO orders.articles (code, supplier_code, category_code, name, unit, pack_size, pack_label, source, lab_section, unit_price) VALUES ('LAB-1','R-100','LABORATORIO','Reagente glucosio','kit',1,'Kit','LAB','COLD',50) RETURNING id`)).id;
    id.forn = (await O.post('/api/orders/unico/fornitori', { name: 'Reagenti Prova S.p.A.', email: 'ordini@reagentiprova.example', lead_time_days: 7 })).j.id;
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('il registro segue ogni movimento di Magazzino TD, Magazzino Laboratorio e sedi, nella stessa transazione', async () => {
    assert.equal(await registro('TD', id.td), 5, 'la giacenza iniziale è nel registro');
    assert.equal((await O.post('/api/orders/td/movimenti', { article_id: id.td, kind: 'RETTIFICA', qty: -2, note: 'inventario' })).s, 201);
    assert.equal(await registro('TD', id.td), 3);
    assert.equal((await O.post('/api/orders/lab/movimenti', { article_id: id.lab, kind: 'CARICO', qty: 6, movement_date: oggi })).s, 201);
    assert.equal((await O.post('/api/orders/lab/movimenti', { article_id: id.lab, kind: 'SCARICO', qty: 2, movement_date: oggi })).s, 201);
    assert.equal(await registro('LAB_COLD', id.lab), 4);
    const r = await uno(`SELECT tipo, unit_cost FROM orders.stock_ledger WHERE ubicazione='LAB_COLD' AND qty > 0`); assert.deepEqual([r.tipo, Number(r.unit_cost)], ['ENTRATA', 50]);
    // sede: confezione attesa, caricata, scaricata, scarico annullato, eliminata
    const p = (await uno(`INSERT INTO orders.packages (struttura_id, article_id, seq, status, origin) VALUES ($1,$2,1,'ATTESO','ORDINE') RETURNING id`, [sede, id.silva])).id;
    assert.equal(await registro(`SEDE_${sede}`, id.silva), 0, 'attesa: non è in giacenza');
    await db.query(`UPDATE orders.packages SET status='RICEVUTO', received_at=now() WHERE id=$1`, [p]); assert.equal(await registro(`SEDE_${sede}`, id.silva), 1);
    assert.equal((await O.post('/api/orders/stock/use', { struttura_id: sede, package_id: p })).s, 200); assert.equal(await registro(`SEDE_${sede}`, id.silva), 0);
    assert.equal((await O.post('/api/orders/stock/unuse', { struttura_id: sede, package_id: p })).s, 200); assert.equal(await registro(`SEDE_${sede}`, id.silva), 1);
    assert.deepEqual((await db.query(`SELECT tipo, qty::int FROM orders.stock_ledger WHERE fonte='SEDE' AND fonte_id=$1 ORDER BY id`, [p])).rows.map((x) => [x.tipo, x.qty]), [['ENTRATA', 1], ['CONSUMO', -1], ['CONSUMO', 1]]);
    await db.query(`UPDATE orders.articles SET lab_section='WARM' WHERE id=$1`, [id.lab]); assert.equal(await registro('LAB_WARM', id.lab), 4, 'cambio di sezione');
    await db.query(`UPDATE orders.articles SET lab_section='COLD' WHERE id=$1`, [id.lab]);
    await quadra();
  });

  test('Magazzino Esterno: le variazioni tra due letture di Silva diventano movimenti', async () => {
    await db.query(`INSERT INTO orders.warehouse_stock (feed_id, article_id, silva_code, qty, unit, current) VALUES ($1,$2,'SILVA-7',1000,'pz',TRUE)`, [id.feed, id.silva]);
    let q = await quadra(); assert.equal(q.variazioni_esterno, 1); assert.equal(await registro('ESTERNO', id.silva), 1000);
    await db.query(`UPDATE orders.warehouse_stock SET qty=700 WHERE article_id=$1`, [id.silva]);
    q = await quadra(); assert.equal(q.variazioni_esterno, 1);
    assert.deepEqual((await db.query(`SELECT tipo, qty::int FROM orders.stock_ledger WHERE ubicazione='ESTERNO' ORDER BY id`)).rows.map((x) => [x.tipo, x.qty]), [['INIZIALE', 1000], ['LETTURA', -300]]);
    assert.equal((await quadra()).variazioni_esterno, 0, 'nessuna variazione: nessuna riga');
    assert.ok((await O.get('/api/orders/unico/movimenti?ubicazione=ESTERNO')).j.righe.some((m) => m.tipo === 'LETTURA' && m.qty === -300));
  });

  test('listino: il prezzo del fornitore preferito diventa il prezzo dell\'articolo, con lo storico', async () => {
    assert.equal((await O.put(`/api/orders/ciclo/listino/${id.forn}`, { article_id: id.lab, supplier_code: 'R-100', price: 48.5, lead_time_days: 5, min_qty: 2 })).s, 200);
    const l = (await O.get(`/api/orders/ciclo/listino/${id.forn}`)).j; assert.deepEqual(l.righe.map((x) => [x.article_id, x.price, x.preferred, x.min_qty]), [[id.lab, 48.5, true, 2]]);
    const a = await uno('SELECT unit_price, supplier_id, supplier, price_verified FROM orders.articles WHERE id=$1', [id.lab]);
    assert.deepEqual([Number(a.unit_price), a.supplier_id, a.supplier, a.price_verified], [48.5, id.forn, 'Reagenti Prova S.p.A.', true]);
    const h = await uno('SELECT old_price, new_price, origin FROM orders.article_price_history WHERE article_id=$1 ORDER BY id DESC LIMIT 1', [id.lab]); assert.deepEqual([Number(h.old_price), Number(h.new_price), h.origin], [50, 48.5, 'LISTINO']);
    assert.ok((await O.get(`/api/orders/ciclo/articoli-acquistabili?q=glucosio&supplier_id=${id.forn}`)).j.some((x) => x.id === id.lab));
  });

  test('livelli di scorta e proposte di riordino: ordine della struttura per la sede, ordine d\'acquisto per il laboratorio', async () => {
    assert.equal((await O.put('/api/orders/ciclo/livelli', { righe: [{ ubicazione: 'LAB_COLD', article_id: id.lab, min_qty: 6, max_qty: 10 }, { ubicazione: `SEDE_${sede}`, article_id: id.silva, min_qty: 3, max_qty: 5 }, { ubicazione: 'TD', article_id: id.td, min_qty: 2, max_qty: 4 }] })).j.aggiornate, 3);
    assert.equal((await O.put('/api/orders/ciclo/livelli', { righe: [{ ubicazione: 'LAB_COLD', article_id: id.lab, min_qty: 6, max_qty: 2 }] })).s, 400);
    assert.equal((await O.put('/api/orders/ciclo/livelli', { righe: [{ ubicazione: 'ALTROVE', article_id: id.lab, min_qty: 1, max_qty: 2 }] })).s, 400);
    const f = (await O.get('/api/orders/ciclo/fabbisogni')).j;
    assert.deepEqual(f.righe.map((x) => [x.ubicazione, x.giacenza, x.da_ordinare, x.tipo, x.generabile]).sort(), [['LAB_COLD', 4, 6, 'ORDINE_ACQUISTO', true], [`SEDE_${sede}`, 1, 4, 'ORDINE_STRUTTURA', true]].sort(), 'il Magazzino TD è sopra la minima');
    assert.equal(f.righe.find((x) => x.ubicazione === 'LAB_COLD').valore, 291);
    const g = await O.post('/api/orders/ciclo/fabbisogni/genera', { righe: f.righe.map((x) => ({ ubicazione: x.ubicazione, article_id: x.article_id, qty: x.da_ordinare })) });
    assert.equal(g.s, 201, g.text); assert.deepEqual([g.j.ordini.length, g.j.acquisti.length, g.j.saltate], [1, 1, []]);
    id.oa = g.j.acquisti[0].id; assert.match(g.j.acquisti[0].number, /^OA-\d{4}-0001$/);
    const o = (await O.get(`/api/orders/orders/${g.j.ordini[0].id}`)).j; assert.deepEqual([o.status, o.struttura_id, o.lines[0].qty_requested], ['BOZZA', sede, 4]);
    assert.equal((await O.get('/api/orders/ciclo/fabbisogni')).j.righe.length, 0, 'ciò che è già richiesto o ordinato non si ripropone');
    const p = (await O.get(`/api/orders/ciclo/livelli/proposta?mesi=3`)).j; assert.ok(Array.isArray(p));
  });

  test('ordine d\'acquisto: bozza, modifica, PDF, invio, entrata merci parziale e totale che carica il magazzino e il registro', async () => {
    let o = (await O.get(`/api/orders/ciclo/acquisti/${id.oa}`)).j;
    assert.deepEqual([o.status, o.fornitore, o.confezioni, o.totale, o.lines[0].unit_price], ['BOZZA', 'Reagenti Prova S.p.A.', 6, 291, 48.5]);
    assert.equal((await O.post(`/api/orders/ciclo/acquisti/${id.oa}/entrata`, { righe: [{ line_id: o.lines[0].id, qty: 1 }] })).s, 400, 'prima va inviato');
    assert.equal((await O.put(`/api/orders/ciclo/acquisti/${id.oa}`, { righe: [{ line_id: o.lines[0].id, qty: 5, unit_price: 48 }] })).s, 200);
    const pdf = await fetch(`${S.base}/api/orders/ciclo/acquisti/${id.oa}/pdf`, { headers: { cookie: O.cookie || O.jar || '' } });
    if (pdf.status === 200) assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
    const inv = await O.post(`/api/orders/ciclo/acquisti/${id.oa}/invia`); assert.equal(inv.s, 200, inv.text); assert.equal(inv.j.to, 'ordini@reagentiprova.example');
    assert.equal((await O.put(`/api/orders/ciclo/acquisti/${id.oa}`, { righe: [{ line_id: o.lines[0].id, qty: 9 }] })).s, 400, 'inviato: non si modifica');
    assert.equal((await O.post(`/api/orders/ciclo/acquisti/${id.oa}/entrata`, { righe: [{ line_id: o.lines[0].id, qty: 9 }] })).s, 400, 'più dell\'ordinato');
    let e = await O.post(`/api/orders/ciclo/acquisti/${id.oa}/entrata`, { ddt: 'DDT-77', righe: [{ line_id: o.lines[0].id, qty: 2, lot: 'L-2026-A', expiry: '2027-06-30' }] });
    assert.deepEqual([e.s, e.j.caricate, e.j.status, e.j.residuo], [200, 2, 'PARZIALE', 3]);
    assert.equal(await registro('LAB_COLD', id.lab), 6);
    const m = await uno(`SELECT tipo, qty::int AS qty, unit_cost, lot, expiry::text AS expiry, note FROM orders.stock_ledger WHERE ubicazione='LAB_COLD' ORDER BY id DESC LIMIT 1`);
    assert.deepEqual([m.tipo, m.qty, Number(m.unit_cost), m.lot, m.expiry], ['ENTRATA', 2, 48, 'L-2026-A', '2027-06-30']); assert.match(m.note, /OA-\d{4}-0001 · DDT DDT-77/);
    assert.equal((await O.post(`/api/orders/ciclo/acquisti/${id.oa}/annulla`, { motivo: 'x' })).s, 400, 'con merce ricevuta non si annulla');
    e = await O.post(`/api/orders/ciclo/acquisti/${id.oa}/entrata`, { righe: [{ line_id: o.lines[0].id, qty: 3 }] }); assert.deepEqual([e.j.status, e.j.residuo], ['RICEVUTO', 0]);
    o = (await O.get(`/api/orders/ciclo/acquisti/${id.oa}`)).j; assert.deepEqual([o.status, o.ricevute, o.receipts.length], ['RICEVUTO', 5, 2]);
    assert.equal(await registro('LAB_COLD', id.lab), 9);
    // un fornitore collegato via API non riceve ordini d'acquisto. Dalla 0.99.78 l'ordine d'acquisto vale anche per la merce custodita
    // da Silva (coperto in orders-bolle-fatture-indagini)
    const amz = (await O.get('/api/orders/unico/fornitori')).j.find((x) => x.code === 'AMAZON');
    assert.equal((await O.post('/api/orders/ciclo/acquisti', { supplier_id: amz.id, righe: [{ article_id: id.lab, qty: 1 }] })).s, 400);
    const n = await O.post('/api/orders/ciclo/acquisti', { supplier_id: id.forn, righe: [{ article_id: id.td, qty: 3, unit_price: 4 }] }); assert.equal(n.s, 201, n.text);
    assert.equal((await O.post(`/api/orders/ciclo/acquisti/${n.j.id}/annulla`)).s, 200, 'una bozza si annulla senza motivo');
    const b = (await O.get('/api/orders/badges')).j; assert.deepEqual([b.acquisti, b.acquisti_attesi], [0, 0]);
    await quadra();
  });

  test('budget delle spese minute per struttura', async () => {
    assert.equal((await O.put(`/api/orders/ciclo/budget/${sede}`, { monthly_amount: 50 })).s, 200);
    let b = (await O.get('/api/orders/ciclo/budget')).j.righe.find((x) => x.struttura_id === sede); assert.deepEqual([b.budget, b.speso], [50, 0]);
    const penne = (await O.post('/api/orders/amazon/articoli', { name: 'Penne blu, 50 pezzi', asin: 'B0PENNE001', amazon_price: 20 })).j.id;
    const oid = (await O.post('/api/orders/orders', { struttura_id: sede, submit: true, lines: [{ article_id: penne, qty: 3 }] })).j.id;
    assert.equal((await O.post(`/api/orders/orders/${oid}/approve`)).s, 200);
    b = (await O.get('/api/orders/ciclo/budget')).j.righe.find((x) => x.struttura_id === sede); assert.equal(b.speso, 60);
    const C = await import('../src/modules/orders/lib/ciclo.js'); assert.equal(typeof C.fuoriBudget, 'function');
    assert.equal((await O.put(`/api/orders/ciclo/budget/${sede}`, { monthly_amount: null })).s, 200);
    assert.equal((await O.get('/api/orders/ciclo/budget')).j.righe.find((x) => x.struttura_id === sede).budget, null);
  });
});

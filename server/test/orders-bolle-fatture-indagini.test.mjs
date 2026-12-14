// v0.99.78 (CEO, 14/12/2026): IVA indetraibile, Amazon Business senza API, bolle di consegna dalla casella con riscontro, fatture dei
// fornitori con riscontro a tre vie, consumo teorico dagli esami, indagini di mercato con pagina pubblica di offerta.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Bolle, fatture, consumo teorico, indagini: regole pure', () => {
  let B, F, T, I, A;
  before(async () => { process.env.ORDERS_DOC_MOCK = '1'; B = await import('../src/modules/orders/lib/bolle.js'); F = await import('../src/modules/orders/lib/fatture.js'); T = await import('../src/modules/orders/lib/teorico.js'); I = await import('../src/modules/orders/lib/indagini.js'); A = await import('../src/modules/orders/lib/amazonBusiness.js'); });
  test('lettura della bolla: mai dati inventati, date italiane, righe senza quantità scartate', () => {
    const l = B.validaBolla({ e_bolla: true, fornitore: { nome: ' Reagenti  Prova S.p.A. ', partita_iva: 'IT 0123456 0482' }, numero: '77/A', data: '12/12/2026', riferimento_ordine: 'Vs. ordine OA-2026-0001',
      righe: [{ codice: 'R-100', descrizione: 'Reagente', quantita: '3,0', lotto: 'L1', scadenza: '2027-06-30' }, { codice: 'X', quantita: 0 }, { descrizione: '', codice: '', quantita: 4 }] });
    assert.deepEqual([l.supplier_name, l.supplier_vat, l.ddt_date, l.righe.length, l.righe[0].qty, l.righe[0].scadenza], ['Reagenti Prova S.p.A.', '01234560482', '2026-12-12', 1, 3, '2027-06-30']);
    assert.deepEqual(B.validaBolla({ e_bolla: false, motivo: 'è una fattura' }), { e_bolla: false, motivo: 'è una fattura' });
    assert.equal(B.validaBolla({ righe: [], data: 'ieri' }).ddt_date, null);
    assert.equal(B.tipoFile(Buffer.from('%PDF-1.7 ....')), 'application/pdf'); assert.equal(B.tipoFile(Buffer.from('ciao a tutti')), null);
  });
  test('riscontro della bolla con l\'ordine', () => {
    const ordine = [{ id: 1, article_id: 10, name: 'A', qty: 5, qty_received: 2 }, { id: 2, article_id: 11, name: 'B', qty: 4, qty_received: 0 }];
    let r = B.riscontraBolla({ righe: [{ article_id: 10, qty: 3 }], ordine, variazioni: new Map([[10, 300]]) });
    assert.deepEqual([r.conforme, r.righe[0].esito, r.righe[0].residuo, r.righe[0].silva, r.non_consegnate.map((x) => x.name)], [true, 'OK', 3, 300, ['B']]);
    r = B.riscontraBolla({ righe: [{ article_id: 10, qty: 4 }, { article_id: 99, qty: 1 }, { article_id: null, qty: 1, descrizione: 'boh' }], ordine });
    assert.deepEqual(r.righe.map((x) => x.esito), ['ECCEDENZA', 'NON_ORDINATO', 'NON_RICONOSCIUTO']); assert.equal(r.conforme, false);
    r = B.riscontraBolla({ righe: [{ article_id: 10, qty: 1 }], ordine: null }); assert.deepEqual([r.senza_ordine, r.righe[0].esito, r.conforme], [true, 'SENZA_ORDINE', false]);
    r = B.riscontraBolla({ righe: [{ article_id: 10, qty: 2 }, { article_id: 10, qty: 2 }], ordine }); assert.deepEqual(r.righe.map((x) => x.esito), ['OK', 'ECCEDENZA'], 'due righe dello stesso articolo si sommano');
  });
  test('riscontro a tre vie della fattura', () => {
    const ordine = new Map([[1, { name: 'A', qty: 5, qty_received: 3, unit_price: 10, gia_fatturato: 1 }]]);
    let r = F.riscontroTreVie({ righe: [{ po_line_id: 1, qty: 2, unit_price: 10 }], ordine, net: 20 }); assert.deepEqual([r.conforme, r.differenze], [true, []]);
    r = F.riscontroTreVie({ righe: [{ po_line_id: 1, qty: 3, unit_price: 10.5 }], ordine, net: 31.5 }); assert.deepEqual(r.righe[0].esiti.map((e) => e.tipo), ['PREZZO', 'QUANTITA']);
    r = F.riscontroTreVie({ righe: [{ po_line_id: 1, qty: 2, unit_price: 10.04 }], ordine, net: 20.08 }); assert.equal(r.conforme, true, 'dentro la tolleranza di mezzo punto');
    r = F.riscontroTreVie({ righe: [{ po_line_id: null, qty: 1, unit_price: 5, description: 'trasporto' }], ordine, net: 5 }); assert.deepEqual(r.righe[0].esiti.map((e) => e.tipo), ['SENZA_ORDINE']);
    r = F.riscontroTreVie({ righe: [{ po_line_id: 1, qty: 2, unit_price: 10 }], ordine, net: 25 }); assert.match(r.differenze[0], /non coincide con l'imponibile/);
  });
  test('consumo teorico: segnali sulla giacenza inserita e sul consumo', () => {
    const s = (x) => T.segnaleTeorico(x).map((y) => y.tipo);
    assert.deepEqual(s({ teorico: 8, effettivo: 8, attesa: 4, inserita: 1 }), ['MANCA']); assert.deepEqual(s({ teorico: 8, effettivo: 8, attesa: 4, inserita: 7 }), ['AVANZA']);
    assert.deepEqual(s({ teorico: 8, effettivo: 8, attesa: 4, inserita: 3 }), [], 'una confezione su otto teoriche è sotto soglia');
    assert.deepEqual(s({ teorico: 8, effettivo: 12 }), ['CONSUMO_ALTO']); assert.deepEqual(s({ teorico: 8, effettivo: 2 }), ['CONSUMO_BASSO']); assert.deepEqual(s({ teorico: 0.4, effettivo: 0 }), []);
  });
  test('indagini: prezzi nel testo, confronto delle offerte, offerta di Amazon', () => {
    assert.deepEqual(I.prezziNelTesto('Provette a € 12,90 (IVA esclusa), prima 15.50 EUR, cod. 12345'), [12.9, 15.5]);
    const c = I.confrontaOfferte({ current_price: 10, qty_year: 200 }, [{ id: 1, price: 9 }, { id: 2, price: 8.5 }, { id: 3, price: null }], 8);
    assert.deepEqual([c.migliore.id, c.risparmio_unitario, c.risparmio_pct, c.risparmio_annuo, c.amazon_piu_basso, c.classifica.length], [2, 1.5, 15, 300, true, 2]);
    assert.equal(I.confrontaOfferte({ current_price: null, qty_year: 10 }, [{ price: 3 }]).risparmio_annuo, null);
    const o = A.leggiOffertaAmazon({ includedDataTypes: { OFFERS: [{ price: { value: { amount: 7.6 } }, listPrice: { value: { amount: 9.5 } }, availability: 'IN_STOCK', quantityPrice: { quantityPriceTiers: [{ quantityDisplay: '10', price: { value: { amount: 7 } } }] } }] } }, 9);
    assert.deepEqual([o.price, o.list_price, o.in_offerta, o.risparmio_pct, o.scaglioni], [7.6, 9.5, true, 15.6, [{ da: 10, prezzo: 7 }]]);
    assert.equal(A.leggiOffertaAmazon({ includedDataTypes: { OFFERS: [] } }), null);
    assert.equal(A.leggiOffertaAmazon({ includedDataTypes: { OFFERS: [{ price: { value: { amount: 9 } } }] } }, 9).in_offerta, false);
  });
});

describe('Bolle, fatture, Amazon a mano, consumo teorico, indagini: nella Suite', { skip: SALTA }, () => {
  let H, S, db, O, sede, id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const carica = async (percorso, nome, contenuto) => { const fd = new FormData(); fd.append('file', new Blob([contenuto]), nome); const r = await fetch(`${S.base}${percorso}`, { method: 'POST', headers: { cookie: O.cookie, 'X-Requested-With': 'td-suite' }, body: fd }); return { s: r.status, j: await r.json().catch(() => null) }; };
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite({ env: { ORDERS_DOC_MOCK: '1' } });
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o; sede = D.site.pp1;
    assert.equal((await O.post('/api/travaso/orders/run')).s, 200);
    await db.query(`INSERT INTO orders.categories (code, name) VALUES ('PROVA','Prova') ON CONFLICT DO NOTHING`);
    id.silva = (await uno(`INSERT INTO orders.articles (code, silva_code, category_code, name, unit, pack_size, pack_label, source, visible_all, unit_price) VALUES ('SILVA-7','SILVA-7','PROVA','Provetta tappo viola','pz',100,'Confezione da 100','SILVA',TRUE,12) RETURNING id`)).id;
    id.lab = (await uno(`INSERT INTO orders.articles (code, supplier_code, category_code, name, unit, pack_size, pack_label, source, lab_section, unit_price, vat_rate) VALUES ('LAB-1','R-100','LABORATORIO','Reagente glucosio','kit',1,'Kit','LAB','COLD',50,22) RETURNING id`)).id;
    id.forn = (await O.post('/api/orders/unico/fornitori', { name: 'Reagenti Prova S.p.A.', email: 'ordini@reagentiprova.example', vat_number: '01234560482' })).j.id;
    await O.put(`/api/orders/ciclo/listino/${id.forn}`, { article_id: id.lab, supplier_code: 'R-100', price: 50 });
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('ordine d\'acquisto anche per la merce custodita da Silva, con IVA; bolla letta, abbinata, riscontrata e confermata', async () => {
    const oa = await O.post('/api/orders/ciclo/acquisti', { supplier_id: id.forn, righe: [{ article_id: id.silva, qty: 5 }, { article_id: id.lab, qty: 2 }] });
    assert.equal(oa.s, 201, oa.text); id.oa = oa.j.id; id.oaNum = oa.j.number;
    let o = (await O.get(`/api/orders/ciclo/acquisti/${id.oa}`)).j; assert.deepEqual([o.totale, o.iva], [160, 35.2]);
    assert.equal((await O.post(`/api/orders/ciclo/acquisti/${id.oa}/invia`)).s, 200);
    const corpo = JSON.stringify({ e_bolla: true, fornitore: { nome: 'REAGENTI PROVA SPA', partita_iva: 'IT01234560482' }, numero: 'DDT-77', data: new Date().toISOString().slice(0, 10), riferimento_ordine: `Vs. ord. ${id.oaNum}`,
      righe: [{ codice: 'SILVA-7', descrizione: 'Provetta tappo viola', quantita: 3 }, { codice: 'R 100', descrizione: 'Reagente glucosio', quantita: 2, lotto: 'L-9', scadenza: '2027-06-30' }, { codice: 'ZZZ', descrizione: 'Omaggio', quantita: 1 }] });
    const c = await carica('/api/orders/documenti/bolle', 'bolla.json', corpo); assert.equal(c.s, 201); id.bolla = c.j.id; assert.equal(c.j.status, 'DA_VERIFICARE');
    assert.equal((await carica('/api/orders/documenti/bolle', 'copia.json', corpo)).j.doppio, true, 'lo stesso file non entra due volte');
    const b = (await O.get(`/api/orders/documenti/bolle/${id.bolla}`)).j;
    assert.deepEqual([b.fornitore, b.po_number, b.ddt_number, b.lines.map((l) => l.article_id), b.riscontro.righe.map((r) => r.esito)], ['Reagenti Prova S.p.A.', id.oaNum, 'DDT-77', [id.silva, id.lab, null], ['OK', 'OK', 'NON_RICONOSCIUTO']]);
    assert.equal(b.lines[1].come, 'codice a listino'); assert.equal(b.riscontro.conforme, false);
    const conf = await O.post(`/api/orders/documenti/bolle/${id.bolla}/conferma`); assert.equal(conf.s, 200, conf.text); assert.deepEqual([conf.j.caricate, conf.j.status, conf.j.da_guardare], [5, 'PARZIALE', 1]);
    o = (await O.get(`/api/orders/ciclo/acquisti/${id.oa}`)).j; assert.deepEqual(o.lines.map((l) => [l.name, l.qty_received]).sort(), [['Provetta tappo viola', 3], ['Reagente glucosio', 2]]);
    assert.equal(Number((await uno(`SELECT coalesce(sum(qty),0) AS q FROM orders.stock_ledger WHERE ubicazione='LAB_COLD' AND article_id=$1`, [id.lab])).q), 2, 'il laboratorio si carica');
    assert.equal(Number((await uno(`SELECT count(*) AS n FROM orders.stock_ledger WHERE article_id=$1`, [id.silva])).n), 0, 'la merce di Silva entra con la lettura delle giacenze, non da qui');
    assert.equal((await uno('SELECT count(*)::int AS n FROM orders.purchase_receipts WHERE delivery_note_id=$1', [id.bolla])).n, 2);
    const f = await fetch(`${S.base}/api/orders/documenti/bolle/${id.bolla}/file`, { headers: { cookie: O.cookie } }); assert.equal(f.status, 200);
  });

  test('bolla senza ordine d\'acquisto: resta in evidenza, non si conferma, si archivia solo con il motivo; non bolla', async () => {
    const c = await carica('/api/orders/documenti/bolle', 'senza.json', JSON.stringify({ e_bolla: true, fornitore: { nome: 'Sconosciuto S.r.l.' }, numero: '9', righe: [{ codice: 'SILVA-7', quantita: 2 }] }));
    const b = (await O.get(`/api/orders/documenti/bolle/${c.j.id}`)).j; assert.deepEqual([b.po_id, b.riscontro.senza_ordine, b.riscontro.righe[0].esito], [null, true, 'SENZA_ORDINE']);
    assert.equal((await O.post(`/api/orders/documenti/bolle/${c.j.id}/conferma`)).s, 400);
    assert.equal((await O.post(`/api/orders/documenti/bolle/${c.j.id}/archivia`, {})).s, 400);
    const st = (await O.get('/api/orders/documenti/bolle')).j.stato; assert.deepEqual([st.da_verificare, st.senza_ordine, st.casella], [1, 1, 'bolle@toscanadiagnostica.it']);
    const cor = await O.put(`/api/orders/documenti/bolle/${c.j.id}`, { supplier_id: id.forn, po_id: id.oa }); assert.equal(cor.s, 200, cor.text); assert.equal(cor.j.riscontro.righe[0].esito, 'OK');
    assert.equal((await O.post(`/api/orders/documenti/bolle/${c.j.id}/archivia`, { nota: 'doppia spedizione, verificata con il fornitore' })).s, 200);
    const n = await carica('/api/orders/documenti/bolle', 'altro.json', JSON.stringify({ e_bolla: false, motivo: 'è un listino' })); assert.equal(n.j.status, 'NON_BOLLA');
    assert.equal((await carica('/api/orders/documenti/bolle', 'x.txt', 'non sono un documento')).s, 400);
    assert.equal((await O.get('/api/orders/badges')).j.bolle, 0);
  });

  test('fattura del fornitore: riscontro a tre vie, approvazione, pagamento, Scadenziario', async () => {
    const righe = (await O.get(`/api/orders/documenti/fatture/fatturabili/${id.forn}`)).j;
    const lab = righe.find((r) => r.article_id === id.lab), sil = righe.find((r) => r.article_id === id.silva); assert.deepEqual([lab.qty_received, sil.qty_received, lab.gia_fatturato], [2, 3, 0]);
    const scad = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10); const oggi = new Date().toISOString().slice(0, 10);
    let f = await O.post('/api/orders/documenti/fatture', { supplier_id: id.forn, number: 'FT-1', invoice_date: oggi, due_date: scad, net: 136, vat: 29.92, total: 165.92, righe: [{ po_line_id: lab.po_line_id, qty: 2, unit_price: 50 }, { po_line_id: sil.po_line_id, qty: 3, unit_price: 12 }] });
    assert.equal(f.s, 201, f.text); assert.deepEqual([f.j.conforme, f.j.differenze], [true, []]); id.ft = f.j.id;
    assert.equal((await O.post('/api/orders/documenti/fatture', { supplier_id: id.forn, number: 'FT-1', invoice_date: oggi, net: 1, righe: [{ qty: 1, unit_price: 1 }] })).s, 400, 'stessa fattura due volte');
    assert.equal((await O.post('/api/orders/documenti/fatture', { supplier_id: id.forn, number: 'FT-X', invoice_date: oggi, net: 100, vat: 22, total: 150, righe: [{ qty: 1, unit_price: 100 }] })).s, 400, 'imponibile più IVA diverso dal totale');
    assert.equal((await O.post(`/api/orders/documenti/fatture/${id.ft}/pagata`, {})).s, 400, 'prima si approva');
    assert.equal((await O.post(`/api/orders/documenti/fatture/${id.ft}/approva`, {})).s, 200);
    f = await O.post('/api/orders/documenti/fatture', { supplier_id: id.forn, number: 'FT-2', invoice_date: oggi, due_date: scad, net: 26, vat: 5.72, righe: [{ po_line_id: sil.po_line_id, qty: 2, unit_price: 13 }] });
    assert.equal(f.j.conforme, false); assert.equal(f.j.differenze.length, 2, 'prezzo più alto e quantità oltre il ricevuto (3 già fatturate)'); id.ft2 = f.j.id;
    assert.equal((await O.post(`/api/orders/documenti/fatture/${id.ft2}/approva`, {})).s, 400, 'difforme: serve la motivazione');
    assert.equal((await O.post(`/api/orders/documenti/fatture/${id.ft2}/approva`, { nota: 'aumento di listino concordato per iscritto' })).j.forzata, true);
    assert.equal((await O.put(`/api/orders/documenti/fatture/${id.ft}`, { supplier_id: id.forn, number: 'FT-1', invoice_date: oggi, net: 1, righe: [{ qty: 1, unit_price: 1 }] })).s, 400, 'approvata: non si modifica');
    const sc = await O.get('/api/scadenzario'); if (sc.s === 200) assert.ok(JSON.stringify(sc.j).includes('FT-1'));
    assert.equal((await O.post(`/api/orders/documenti/fatture/${id.ft}/pagata`, {})).s, 200);
    const d = (await O.get(`/api/orders/documenti/fatture/${id.ft}`)).j; assert.deepEqual([d.status, d.ordini, d.total, d.lines.length], ['PAGATA', id.oaNum, 165.92, 2]);
    assert.equal((await O.post(`/api/orders/documenti/fatture/${id.ft}/annulla`, { motivo: 'x' })).s, 400);
    const l = await carica('/api/orders/documenti/fatture/leggi', 'ft.json', JSON.stringify({ e_fattura: true, numero: 'FT-9', imponibile: 10 })); assert.equal(l.j.numero, 'FT-9');
  });

  test('Amazon Business senza API: ordinato a mano sul sito, poi arrivo e giacenza', async () => {
    const penne = (await O.post('/api/orders/amazon/articoli', { name: 'Penne blu, 50 pezzi', asin: 'B0PENNE001', amazon_price: 8 })).j.id;
    const oid = (await O.post('/api/orders/orders', { struttura_id: sede, submit: true, lines: [{ article_id: penne, qty: 2 }] })).j.id;
    assert.equal((await O.post(`/api/orders/orders/${oid}/approve`)).s, 200);
    const da = (await O.get(`/api/orders/amazon/ordini/${oid}/da-ordinare`)).j; assert.deepEqual(da.map((r) => [r.asin, r.qty, r.url]), [['B0PENNE001', 2, 'https://www.amazon.it/dp/B0PENNE001']]);
    assert.equal((await O.post(`/api/orders/amazon/ordini/${oid}/manuale`, { numero: 'x' })).s, 400);
    assert.equal((await O.post(`/api/orders/amazon/ordini/${oid}/manuale`, { numero: '405-1234567-7654321', totale: 19.52 })).s, 200);
    let o = (await O.get(`/api/orders/orders/${oid}`)).j; assert.deepEqual([o.status, o.amazon_manual, o.amazon_order_ids, Number(o.amazon_total)], ['PRESO_IN_CARICO', true, ['405-1234567-7654321'], 19.52]);
    assert.equal((await O.post(`/api/orders/amazon/ordini/${oid}/manuale`, { numero: '405-1234567-7654321' })).s, 400, 'una volta sola');
    assert.deepEqual((await O.post(`/api/orders/amazon/ordini/${oid}/arrivo`, {})).j.status, 'CHIUSO');
    assert.equal((await O.post(`/api/orders/amazon/articoli/${penne}/offerta`)).s, 400, 'senza API la lettura del prezzo non è disponibile');
    id.penne = penne;
  });

  test('IVA indetraibile nelle giacenze e nel valore', async () => {
    const g = (await O.get('/api/orders/unico/giacenze')).j.righe.find((x) => x.ubicazione === 'LAB_COLD'); assert.deepEqual([g.qty, g.valore, g.iva], [2, 100, 22]);
    assert.equal((await O.get('/api/orders/valore')).j.iva_indetraibile, 22);
  });

  test('consumo teorico dagli esami contro consumo effettivo e giacenza inserita', async () => {
    const mese = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
    await db.query(`INSERT INTO orders.exam_mappings (exam_code, exam_name, article_id, qty_per_exam) VALUES ('EMO','Emocromo',$1,1)`, [id.silva]);
    await db.query(`INSERT INTO orders.production (struttura_id, month, exam_code, exam_name, qty, source) VALUES ($1,$2,'EMO','Emocromo',800,'IMPORT')`, [sede, `${mese}-01`]);
    for (let i = 0; i < 12; i++) await db.query(`INSERT INTO orders.packages (struttura_id, article_id, seq, status, origin, received_at, used_at) VALUES ($1,$2,$3,'IN_USO','ORDINE',$4::date + 1,$4::date + 10)`, [sede, id.silva, i + 1, `${mese}-01`]);
    const r = await O.get(`/api/orders/stats/consumo-teorico?mese=${mese}`); assert.equal(r.s, 200, r.text);
    const x = r.j.righe.find((y) => y.article_id === id.silva);
    assert.deepEqual([x.esami, x.pezzi_confezione, x.teorico, x.effettivo, x.differenza, x.segnali.map((s) => s.tipo)], [800, 100, 8, 12, 4, ['CONSUMO_ALTO']]);
    assert.equal((await O.get('/api/orders/stats/consumo-teorico?mese=2026-13x')).s, 400);
    assert.equal((await O.get('/api/orders/stats/consumo-teorico')).s, 200);
  });

  test('indagine di mercato: articoli, invitati attuali e di mercato, pagina pubblica di offerta, confronto, adozione', async () => {
    const scad = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const s = await O.post('/api/orders/documenti/indagini', { title: 'Reagenti di chimica clinica', deadline: scad, articoli: [{ article_id: id.lab, qty_year: 120 }] }); assert.equal(s.s, 201, s.text); assert.match(s.j.number, /^IM-\d{4}-0001$/);
    const sid = s.j.id;
    assert.equal((await O.post(`/api/orders/documenti/indagini/${sid}/invia`)).s, 400, 'senza invitati');
    assert.equal((await O.post(`/api/orders/documenti/indagini/${sid}/invitati`, { lista: [{ name: 'Nuovo Fornitore S.r.l.', email: 'non-valida' }] })).s, 400);
    assert.equal((await O.post(`/api/orders/documenti/indagini/${sid}/invitati`, { lista: [{ supplier_id: id.forn }, { name: 'Nuovo Fornitore S.r.l.', email: 'offerte@nuovofornitore.example' }] })).j.aggiunti, 2);
    const w = await O.post(`/api/orders/documenti/indagini/${sid}/ricerca`); assert.equal(w.s, 200, w.text); assert.equal(w.j.articoli, 1);
    let d = (await O.get(`/api/orders/documenti/indagini/${sid}`)).j;
    assert.deepEqual([d.items[0].current_price, d.items[0].web.amazon.disponibile, d.items[0].web.google.disponibile, d.invites.map((v) => v.origin).sort()], [50, false, false, ['ATTUALE', 'MERCATO']]);
    assert.match(d.items[0].web.google.cerca_a_mano, /^https:\/\/www\.google\.com\/search/); assert.ok(d.candidati.attuali.find((f) => f.id === id.forn).invitato);
    const inv = await O.post(`/api/orders/documenti/indagini/${sid}/invia`); assert.equal(inv.s, 200, inv.text); assert.equal(inv.j.destinatari, 2);
    assert.equal((await uno('SELECT status FROM orders.market_surveys WHERE id=$1', [sid])).status, 'APERTA');
    assert.ok(!JSON.stringify(d).includes('token_hash') && !JSON.stringify(inv.j).includes('/offerta/'), 'né il collegamento né la sua impronta escono dalle API interne');
    // la pagina pubblica: il collegamento vale solo per chi lo ha ricevuto (qui si imposta un codice noto sull'invito di mercato)
    const token = crypto.randomBytes(24).toString('base64url'); const mercato = d.invites.find((v) => v.origin === 'MERCATO');
    await db.query('UPDATE orders.market_survey_invites SET token_hash=$2 WHERE id=$1', [mercato.id, crypto.createHash('sha256').update(token).digest('hex')]);
    const pub = H.client(S.base);
    assert.equal((await pub.get('/api/orders/offerta/collegamento-sbagliato-ma-lungo-abbastanza')).s, 404);
    const pag = await pub.get(`/api/orders/offerta/${token}`); assert.equal(pag.s, 200, pag.text);
    assert.deepEqual([pag.j.numero, pag.j.aperta, pag.j.fornitore, pag.j.articoli.map((a) => [a.name, a.qty_year])], [s.j.number, true, 'Nuovo Fornitore S.r.l.', [['Reagente glucosio', 120]]]);
    assert.ok(!('current_price' in pag.j.articoli[0]) && !JSON.stringify(pag.j).includes('Reagenti Prova'), 'al fornitore non si mostrano il prezzo attuale né gli altri invitati');
    assert.equal((await pub.post(`/api/orders/offerta/${token}`, { righe: [{ item_id: pag.j.articoli[0].id, price: 44 }] }, { csrf: false })).s, 403, 'senza l\'intestazione della Suite');
    assert.equal((await pub.post(`/api/orders/offerta/${token}`, { righe: [] })).s, 400);
    const off = await pub.post(`/api/orders/offerta/${token}`, { referente: 'Mario Rossi', validita_giorni: 90, pagamento: '60 giorni data fattura', righe: [{ item_id: pag.j.articoli[0].id, price: 44, supplier_code: 'NF-77', lead_time_days: 4, min_qty: 5 }, { item_id: 999999, price: 1 }] });
    assert.equal(off.s, 200, off.text); assert.equal(off.j.righe, 1);
    d = (await O.get(`/api/orders/documenti/indagini/${sid}`)).j;
    assert.deepEqual([d.risposte, d.items[0].confronto.migliore.price, d.items[0].confronto.risparmio_unitario, d.items[0].confronto.risparmio_pct, d.risparmio_annuo_possibile], [1, 44, 6, 12, 720]);
    const ad = await O.post(`/api/orders/documenti/indagini/offerte/${d.items[0].offerte[0].id}/adotta`); assert.equal(ad.s, 200, ad.text); assert.deepEqual([ad.j.fornitore, ad.j.prezzo, ad.j.prima], ['Nuovo Fornitore S.r.l.', 44, 50]);
    const a = await uno('SELECT unit_price, supplier, price_source FROM orders.articles WHERE id=$1', [id.lab]); assert.deepEqual([Number(a.unit_price), a.supplier], [44, 'Nuovo Fornitore S.r.l.']); assert.match(a.price_source, /Indagine di mercato IM-/);
    const nuovo = (await O.get('/api/orders/unico/fornitori')).j.find((f) => f.name === 'Nuovo Fornitore S.r.l.'); assert.equal(nuovo.email, 'offerte@nuovofornitore.example');
    assert.deepEqual((await O.get(`/api/orders/ciclo/listino/${nuovo.id}`)).j.righe.map((r) => [r.price, r.preferred, r.supplier_code, r.min_qty]), [[44, true, 'NF-77', 5]]);
    assert.equal((await O.post(`/api/orders/documenti/indagini/${sid}/chiudi`)).s, 200);
    assert.equal((await pub.post(`/api/orders/offerta/${token}`, { righe: [{ item_id: pag.j.articoli[0].id, price: 40 }] })).s, 400, 'indagine chiusa');
    assert.equal((await pub.get(`/api/orders/offerta/${token}`)).j.aperta, false);
  });
});

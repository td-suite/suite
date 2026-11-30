// v0.99.38 · Magazzino Laboratorio (effetti sul bilancio) e Magazzino TD ospitato da una sede. File sintetici costruiti nel test.
//  - anagrafica dal file "Elenco reagenti": sezione obbligatoria, codice unico, prezzo verificato / di origine / assente;
//  - situazione di partenza PER CODICE (mai per posizione), tutto o niente, una volta sola, valore al prezzo del momento;
//  - file con giacenze collegate a un altro file: rifiutato;
//  - movimenti: mai giacenza negativa; articoli del laboratorio fuori da catalogo e Magazzino Esterno;
//  - la giacenza mensile della sede che ospita il Magazzino TD aggiorna la giacenza TD e lo storno la rimette.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

const SALTA = !process.env.DATABASE_URL_TEST;
const libro = async (righe, { nome = 'Elenco Reagenti', intestazioneA = 5 } = {}) => { const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet(nome); ws.getCell('A1').value = 'ELENCO DI PROVA'; righe.forEach((r, i) => r.forEach((v, j) => { if (v !== undefined && v !== null) ws.getCell(intestazioneA + i, j + 1).value = v; })); return Buffer.from(await wb.xlsx.writeBuffer()); };
const ANA = [
  ['Codice Prodotto', 'Descrizione Prodotto', 'Cosa è / A cosa serve', 'Tipo articolo', 'Fornitore', 'Cold/Warm', 'Piattaforma / Strumento', 'Settore', 'CONFEZIONAMENTO\n(completato)', 'Test o unità\nper confezione', 'Fonte', 'Prezzo/conf.\nfile di origine\n(EUR)', 'PREZZO/CONF.\nVERIFICATO su documento\n(EUR)', 'x', 'y', 'z', 'Fonte del prezzo (documento)'],
  ['AA-100', 'Reagente di prova A', 'Serve alle prove', 'Reagente', 'FORNITORE UNO', 'Cold Room', 'Strumento X', 'Chimica', '200', 200, 'c', 90, 100, null, null, null, 'Contratto di prova'],
  ['BB-200', 'Calibratore di prova B', null, 'Calibratore', 'FORNITORE UNO', 'Cold Room', null, null, '1', 1, 'c', 0, 0],
  [30300, 'Consumabile di prova C', null, 'Consumabile / ricambio', 'FORNITORE DUE', 'Warm Room', null, null, '50', 50, 'c', 12.5, null],
  ['DD-400', 'Senza prezzo D', null, 'Reagente', 'FORNITORE DUE', 'Warm Room'],
  [null, 'Riga senza codice', null, 'Reagente', 'X', 'Cold Room'],
  ['AA-100', 'Doppione di A', null, 'Reagente', 'X', 'Cold Room'],
  ['EE-500', 'Sezione sbagliata', null, 'Reagente', 'X', 'Frigo'],
];

describe('Magazzino Laboratorio: letture dei file (senza database)', () => {
  test('anagrafica: articoli validi, scarti con il motivo, regola del prezzo', async () => {
    const L = await import('../src/modules/orders/lib/magazzinoLab.js');
    const a = await L.leggiAnagrafica(await libro(ANA));
    assert.deepEqual(a.riepilogo, { articoli: 4, cold: 2, warm: 2, prezzo_verificato: 2, prezzo_non_verificato: 1, senza_prezzo: 1, scartate: 3 });
    assert.deepEqual(a.articoli.map((x) => [x.codice, x.sezione, x.prezzo, x.prezzo_verificato, x.unita_per_confezione]), [['AA-100', 'COLD', 100, true, 200], ['BB-200', 'COLD', 0, true, 1], ['30300', 'WARM', 12.5, false, 50], ['DD-400', 'WARM', null, false, null]]);
    assert.deepEqual(a.scarti.map((s) => [s.riga, s.motivo.split(' (')[0].split(':')[0]]), [[10, 'manca il codice del prodotto'], [11, 'codice ripetuto'], [12, 'sezione non indicata o non riconosciuta']]);
  });
  test('giacenze: per codice, testi e righe senza codice scartati, scadenze lette; file collegato a un altro file rifiutato', async () => {
    const L = await import('../src/modules/orders/lib/magazzinoLab.js');
    const g = await L.leggiGiacenze(await libro([['Codice Prodotto', 'Descrizione Prodotto', 'Tipo', 'Fornitore', null, 'Piattaforma', 'Settore', 'Giacenze', 'Ordine', 'SCADENZA', 'SCADENZA II'],
      [30300, 'Consumabile C', null, null, null, null, null, 7], ['AA-100', 'Reagente A', null, null, null, null, null, 4, null, '31/10/2027 (1)', '31/01/2028 (3)'], ['BB-200', 'Calibratore B', null, null, null, null, null, '13 FLACONI'],
      ['DD-400', 'D', null, null, null, null, null, '-'], [null, null, null, null, null, null, null, 2], ['ZZ-999', 'Non in anagrafica', null, null, null, null, null, 5], ['AA-100', 'Reagente A bis', null, null, null, null, null, 1], ['FF-600', 'Vuota', null, null, null, null, null, null]], { nome: 'Foglio1' }));
    assert.deepEqual(g.righe.map((x) => [x.codice, x.qty]), [['30300', 7], ['ZZ-999', 5]], 'il codice ripetuto con giacenza non entra con nessuna delle sue righe');
    assert.deepEqual(g.scarti.map((s) => [s.riga, s.motivo.split(':')[0].split(' (')[0]]), [[7, 'codice presente su più righe'], [8, 'giacenza non numerica'], [10, 'giacenza 2 senza codice del prodotto'], [12, 'codice presente su più righe']]);
    assert.equal(g.senza_giacenza, 2);
    // stesso foglio, ma le giacenze sono formule verso un altro file (come "Elenco reagenti v.3"): rifiutato
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Elenco'); ws.getCell('A5').value = 'Codice Prodotto'; ws.getCell('S5').value = 'Giacenze';
    ws.getCell('A6').value = 'AA-100'; ws.getCell('S6').value = { formula: '[1]Foglio1!$H6', result: 4 };
    await assert.rejects(async () => L.leggiGiacenze(Buffer.from(await wb.xlsx.writeBuffer())), /collegate a un altro file/);
    // poche celle collegate in un file di numeri scritti: non si rifiuta il file, quelle righe vanno sistemate; codice "0" = codice mancante
    const m = await L.leggiGiacenze(await libro([['Codice Prodotto', 'Descrizione Prodotto', null, null, null, null, null, 'Giacenze'], ['AA-100', 'A', null, null, null, null, null, 4], [30300, 'C', null, null, null, null, null, 2], ['BB-200', 'B', null, null, null, null, null, { formula: "'[1]Elenco'!$H9", result: 3 }], [0, 'Senza codice', null, null, null, null, null, 1], ['DD-400', 'D', null, null, null, null, null, { formula: "'[1]Elenco'!$H9", result: 0 }]], { nome: 'Foglio1' }));
    assert.deepEqual(m.righe.map((x) => [x.codice, x.qty]), [['AA-100', 4], ['30300', 2]]);
    assert.deepEqual(m.scarti.map((s) => [s.riga, s.motivo.split(':')[0].replace(/ \d+ /, ' N ')]), [[8, 'giacenza N letta da una formula collegata a un altro file'], [9, 'giacenza N senza codice del prodotto']]);
  });
});

describe('Magazzino Laboratorio e Magazzino TD presso una sede', { skip: SALTA }, () => {
  let H, S, db, O, sede;
  const carica = async (url, buf, campi = {}) => { const fd = new FormData(); fd.append('file', new Blob([buf]), 'prova.xlsx'); for (const [k, v] of Object.entries(campi)) fd.append(k, v); const r = await fetch(S.base + url, { method: 'POST', headers: { 'X-Requested-With': 'td-suite', cookie: O.cookie }, body: fd }); const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* */ } return { s: r.status, j, text }; };
  const giac = (righe) => libro([['Codice Prodotto', 'Descrizione Prodotto', null, null, null, null, null, 'Giacenze', null, 'SCADENZA'], ...righe], { nome: 'Foglio1' });
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o; sede = D.site.hq;
    assert.equal((await O.post('/api/travaso/orders/run')).s, 200);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('anagrafica: anteprima senza scrivere, poi importazione; ripetuta aggiorna e non duplica', async () => {
    const buf = await libro(ANA);
    const pre = await carica('/api/orders/lab/import/anagrafica', buf); assert.equal(pre.s, 200, pre.text); assert.equal(pre.j.dry, true);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM orders.articles WHERE source='LAB'`)).rows[0].n, 0, 'l\'anteprima non scrive');
    const imp = await carica('/api/orders/lab/import/anagrafica', buf, { conferma: '1' }); assert.deepEqual([imp.s, imp.j.creati, imp.j.aggiornati], [200, 4, 0]);
    const bis = await carica('/api/orders/lab/import/anagrafica', buf, { conferma: '1' }); assert.deepEqual([bis.j.creati, bis.j.aggiornati], [0, 4]);
    const r = (await db.query(`SELECT supplier_code, lab_section, unit_price::float AS p, price_verified, visible_all, visible_sedi, category_code, unit_pieces FROM orders.articles WHERE source='LAB' ORDER BY supplier_code`)).rows;
    assert.deepEqual(r.map((x) => [x.supplier_code, x.lab_section, x.p, x.price_verified, x.visible_all || x.visible_sedi, x.unit_pieces]), [['30300', 'WARM', 12.5, false, false, 50], ['AA-100', 'COLD', 100, true, false, 200], ['BB-200', 'COLD', 0, true, false, 1], ['DD-400', 'WARM', null, null, false, null]]);
    // solo suoi: fuori dal catalogo degli ordini e dal Magazzino Esterno
    assert.ok(!(await O.get('/api/orders/articles?all=1')).j.some((a) => a.source === 'LAB'));
    assert.ok(!JSON.stringify((await O.get('/api/orders/warehouse')).j).includes('Reagente di prova A'));
  });

  test('situazione di partenza: per codice, tutto o niente, valore al prezzo del momento, una volta sola', async () => {
    // ordine delle righe volutamente diverso dall'anagrafica: conta il codice
    const sporco = await giac([[30300, 'C', null, null, null, null, null, 7], ['ZZ-999', 'ignoto', null, null, null, null, null, 5], ['AA-100', 'A', null, null, null, null, null, 4, null, '31/10/2027 (4)'], ['DD-400', 'D', null, null, null, null, null, 3]]);
    const pre = await carica('/api/orders/lab/import/giacenza-iniziale', sporco, { data: '2026-11-30' });
    assert.equal(pre.s, 200, pre.text); assert.equal(pre.j.dry, true);
    assert.deepEqual([pre.j.riepilogo.totale.articoli, pre.j.riepilogo.totale.confezioni, pre.j.riepilogo.totale.valore, pre.j.riepilogo.totale.senza_prezzo, pre.j.riepilogo.totale.confezioni_senza_prezzo, pre.j.riepilogo.totale.prezzo_non_verificato], [3, 14, 487.5, 1, 3, 1]);
    assert.deepEqual([pre.j.riepilogo.cold.valore, pre.j.riepilogo.warm.valore], [400, 87.5]);
    assert.match(pre.j.scarti[0].motivo, /non presente nell'anagrafica/);
    const no = await carica('/api/orders/lab/import/giacenza-iniziale', sporco, { data: '2026-11-30', conferma: '1' });
    assert.equal(no.s, 400, 'con righe da sistemare non registra nulla'); assert.equal((await db.query('SELECT count(*)::int AS n FROM orders.lab_stock_movements')).rows[0].n, 0);
    const pulito = await giac([[30300, 'C', null, null, null, null, null, 7], ['AA-100', 'A', null, null, null, null, null, 4, null, '31/10/2027 (4)'], ['DD-400', 'D', null, null, null, null, null, 3], ['BB-200', 'B', null, null, null, null, null, 0]]);
    const ok = await carica('/api/orders/lab/import/giacenza-iniziale', pulito, { data: '2026-11-30', conferma: '1' });
    assert.equal(ok.s, 200, ok.text); assert.equal(ok.j.righe, 3);
    const m = (await db.query(`SELECT a.supplier_code, m.kind, m.qty, m.unit_price::float AS p, to_char(m.movement_date,'YYYY-MM-DD') AS d, to_char(m.expiry,'YYYY-MM-DD') AS e FROM orders.lab_stock_movements m JOIN orders.articles a ON a.id=m.article_id ORDER BY a.supplier_code`)).rows;
    assert.deepEqual(m.map((x) => [x.supplier_code, x.kind, x.qty, x.p, x.d, x.e]), [['30300', 'INIZIALE', 7, 12.5, '2026-11-30', null], ['AA-100', 'INIZIALE', 4, 100, '2026-11-30', '2027-10-31'], ['DD-400', 'INIZIALE', 3, null, '2026-11-30', null]]);
    const s = (await O.get('/api/orders/lab')).j;
    assert.deepEqual([s.totali.totale.confezioni, s.totali.totale.valore, s.totali.COLD.valore, s.totali.WARM.valore, s.totali.totale.senza_prezzo_con_giacenza, s.totali.totale.valore_iniziale, String(s.data_iniziale).slice(0, 10)], [14, 487.5, 400, 87.5, 1, 487.5, '2026-11-30']);
    // non si registra due volte
    const bis = await carica('/api/orders/lab/import/giacenza-iniziale', pulito, { data: '2026-11-30', conferma: '1' });
    assert.equal(bis.s, 400); assert.equal((await db.query('SELECT count(*)::int AS n FROM orders.lab_stock_movements')).rows[0].n, 3);
    await assert.rejects(db.query(`INSERT INTO orders.lab_stock_movements (article_id, kind, qty, movement_date) SELECT article_id, 'INIZIALE', 1, current_date FROM orders.lab_stock_movements LIMIT 1`), /lab_stock_movements_iniziale_uq/);
  });

  test('movimenti: scarico e carico aggiornano giacenza e valore; mai sotto zero; il valore iniziale resta fermo se cambia il prezzo', async () => {
    const a = (await O.get('/api/orders/lab')).j.articoli.find((x) => x.supplier_code === 'AA-100');
    assert.equal((await O.post('/api/orders/lab/movimenti', { article_id: a.id, kind: 'SCARICO', qty: 9, movement_date: '2026-12-01' })).s, 400, 'più della giacenza');
    assert.equal((await O.post('/api/orders/lab/movimenti', { article_id: a.id, kind: 'RETTIFICA', qty: -1, movement_date: '2026-12-01' })).s, 400, 'rettifica senza motivo');
    assert.equal((await O.post('/api/orders/lab/movimenti', { article_id: a.id, kind: 'SCARICO', qty: 1, movement_date: '2026-12-01' })).s, 201);
    assert.equal((await O.post('/api/orders/lab/movimenti', { article_id: a.id, kind: 'CARICO', qty: 2, movement_date: '2026-12-02', unit_price: 110, lot: 'L1', expiry: '2028-01-31' })).s, 201);
    await db.query(`UPDATE orders.articles SET unit_price = 120 WHERE id=$1`, [a.id]);
    const dopo = (await O.get('/api/orders/lab')).j.articoli.find((x) => x.id === a.id);
    assert.deepEqual([dopo.giacenza, dopo.valore, dopo.iniziale, dopo.valore_iniziale], [5, 600, 4, 400]);
    const x = await fetch(S.base + '/api/orders/lab/prospetto.xlsx', { headers: { cookie: O.cookie } }); assert.equal(x.status, 200);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await x.arrayBuffer())); assert.match(String(wb.worksheets[0].getCell('A1').value), /Magazzino Laboratorio/);
  });

  test('Magazzino TD presso una sede: la giacenza mensile della sede aggiorna la giacenza TD; lo storno la rimette', async () => {
    const art = await O.post('/api/orders/td/articoli', { name: 'Modulistica di prova', unit: 'blocchi', pack_size: 10, pack_label: 'Pacco da 10', giacenza_iniziale: 10 }); assert.equal(art.s, 201, art.text);
    const aid = art.j.id; const tdG = async () => (await db.query('SELECT coalesce(sum(qty),0)::int AS g FROM orders.td_stock_movements WHERE article_id=$1', [aid])).rows[0].g;
    assert.equal(await tdG(), 10);
    assert.equal((await O.put('/api/orders/td/sede', { struttura_id: sede })).s, 200);
    assert.equal((await O.get('/api/orders/td')).j.sede.id, sede);
    const cid = (await O.post('/api/orders/stock/counts/open', { struttura_id: sede })).j.id;
    const riga = (await O.get(`/api/orders/stock/counts/${cid}`)).j.lines.find((l) => l.article_id === aid);
    assert.deepEqual([riga.system_qty, riga.counted_qty], [10, 10], 'la giacenza della sede elenca l\'articolo interno con la giacenza del Magazzino TD');
    assert.equal((await O.put(`/api/orders/stock/counts/${cid}`, { lines: [{ article_id: aid, counted_qty: 7 }] })).s, 200);
    const c = await O.post(`/api/orders/stock/counts/${cid}/confirm`); assert.equal(c.s, 200, c.text); assert.equal(c.j.rettifiche_magazzino_td, 1);
    assert.equal(await tdG(), 7);
    const mv = (await db.query(`SELECT kind, qty, stock_count_id, note FROM orders.td_stock_movements WHERE article_id=$1 AND stock_count_id IS NOT NULL`, [aid])).rows[0];
    assert.deepEqual([mv.kind, mv.qty, mv.stock_count_id], ['RETTIFICA', -3, cid]); assert.match(mv.note, /contate 7, in giacenza 10/);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM orders.packages WHERE article_id=$1`, [aid])).rows[0].n, 0, 'nessuna confezione di sede per l\'articolo interno');
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM orders.order_lines WHERE order_id=$1 AND article_id=$2`, [c.j.orderId, aid])).rows[0].n, 0, 'l\'articolo interno non entra nell\'ordine generato');
    const r = await O.post(`/api/orders/stock/counts/${cid}/reopen`, { motivo: 'conteggio da rifare' }); assert.equal(r.s, 200, r.text);
    assert.equal(await tdG(), 10, 'riaprendo la giacenza la rettifica del Magazzino TD viene tolta');
    // un'altra sede non tocca il Magazzino TD
    assert.equal((await O.put('/api/orders/td/sede', { struttura_id: null })).s, 200);
    const cid2 = (await O.post('/api/orders/stock/counts/open', { struttura_id: sede })).j.id;
    assert.ok(cid2);
  });
});

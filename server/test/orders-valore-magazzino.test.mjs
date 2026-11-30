// v0.99.40 · Valore di magazzino: i tre magazzini (Esterno, TD, Laboratorio) con il valore che va a bilancio.
//  - valore di riga = quantità × prezzo, al centesimo; totali = somma delle righe; le righe senza prezzo restano fuori e sono contate;
//  - prezzi: storico di ogni cambio, "verificato" solo con il documento, listino Excel con anteprima e controllo ID + codice;
//  - chiusura: rifiutata con riserve gravi senza conferma espressa; fotografia riga per riga con impronta; nuova versione nello stesso
//    giorno; il database rifiuta modifiche e cancellazioni; un cambio di prezzo successivo non tocca la chiusura;
//  - aggiornamento a richiesta del Magazzino Esterno: senza collegamento Silva risponde con un errore chiaro e non tocca nulla.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Valore di magazzino: calcoli (senza database)', () => {
  test('totali in centesimi, righe senza prezzo fuori dal valore, impronta sensibile a ogni campo', async () => {
    const V = await import('../src/modules/orders/lib/valoreMagazzino.js');
    const righe = [{ warehouse: 'ESTERNO', qty: 3, unit_price: 0.1, price_verified: true, value: 0.3 }, { warehouse: 'ESTERNO', qty: 3, unit_price: 0.1, price_verified: false, value: 0.3 }, { warehouse: 'ESTERNO', qty: 3, unit_price: 0.1, price_verified: true, value: 0.3 },
      { warehouse: 'TD', qty: 5, unit_price: null, price_verified: null, value: null }, { warehouse: 'LAB', qty: 2, unit_price: 0, price_verified: true, value: 0 }];
    const t = V.totali(righe);
    assert.deepEqual([t.articoli, t.quantita, t.valore, t.senza_prezzo, t.quantita_senza_prezzo, t.prezzo_non_verificato, t.valore_non_verificato, t.prezzo_zero], [5, 16, 0.9, 1, 5, 1, 0.3, 1]);
    const base = [{ warehouse: 'LAB', section: 'COLD', article_id: 1, code: 'A', name: 'x', unit: 'conf', qty: 2, unit_price: 10, price_verified: true, value: 20 }];
    const h = V.impronta('2026-11-30', 1, base);
    assert.match(h, /^[0-9a-f]{64}$/); assert.equal(h, V.impronta('2026-11-30', 1, structuredClone(base)));
    for (const cambia of [{ qty: 3 }, { unit_price: 10.0001 }, { value: 20.01 }, { code: 'B' }, { price_verified: false }, { warehouse: 'TD' }]) assert.notEqual(h, V.impronta('2026-11-30', 1, [{ ...base[0], ...cambia }]));
    assert.notEqual(h, V.impronta('2026-12-01', 1, base)); assert.notEqual(h, V.impronta('2026-11-30', 2, base));
    const ris = V.riserve({ ESTERNO: V.totali([righe[0]]), TD: V.totali([righe[3]]), LAB: V.totali([righe[4]]) }, { esterno_letto_il: '2020-01-01T10:00:00Z', esterno_letto_oggi: false, lab_articoli: 3, lab_iniziale: null });
    assert.deepEqual(ris.map((x) => [x.codice, x.magazzino, x.grave]), [['ESTERNO_NON_AGGIORNATO', 'ESTERNO', true], ['LAB_SENZA_PARTENZA', 'LAB', true], ['SENZA_PREZZO', 'TD', true], ['PREZZO_ZERO', 'LAB', false]]);
  });
});

describe('Magazzino Laboratorio: scadenze impossibili nel file delle giacenze (senza database)', () => {
  test('29/02 di un anno non bisestile e giorno 80: la giacenza si legge, la data resta nelle note ed è segnalata', async () => {
    const L = await import('../src/modules/orders/lib/magazzinoLab.js');
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Foglio1');
    [['Codice Prodotto', 'Descrizione Prodotto', null, null, null, null, null, 'Giacenze', null, 'SCADENZA', 'SCADENZA II'], ['AA-1', 'a', null, null, null, null, null, 3, null, '29/02/2027 (1)', '31/03/2027 (2)'], ['BB-2', 'b', null, null, null, null, null, 1, null, '80/09/2027']].forEach((r, i) => r.forEach((v, j) => { if (v != null) ws.getCell(5 + i, j + 1).value = v; }));
    const g = await L.leggiGiacenze(Buffer.from(await wb.xlsx.writeBuffer()));
    assert.deepEqual(g.righe.map((x) => [x.codice, x.qty, x.lotti.map((l) => l.scadenza || `testo:${l.testo}`)]), [['AA-1', 3, ['testo:29/02/2027 (1)', '2027-03-31']], ['BB-2', 1, ['testo:80/09/2027']]]);
    assert.equal(g.scarti.length, 0); assert.match(g.avvisi[0], /2 scadenze hanno una data impossibile/);
  });
});

describe('Valore di magazzino: quadro, prezzi e chiusure', { skip: SALTA && 'DATABASE_URL_TEST non impostata' }, () => {
  let H, S, db, O;
  const carica = async (url, buf, campi = {}, nome = 'prova.xlsx') => { const fd = new FormData(); fd.append('file', new Blob([buf]), nome); for (const [k, v] of Object.entries(campi)) fd.append(k, v); const r = await fetch(S.base + url, { method: 'POST', headers: { 'X-Requested-With': 'td-suite', cookie: O.cookie }, body: fd }); const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* */ } return { s: r.status, j, text }; };
  const quadro = async () => (await O.get('/api/orders/valore')).j;
  const riga = (q, codice) => q.righe.find((r) => r.code === codice);
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o;
    assert.equal((await O.post('/api/travaso/orders/run')).s, 200);
    await db.query('UPDATE orders.warehouse_stock SET current = FALSE'); // parte da un Magazzino Esterno vuoto
    await db.query(`DELETE FROM orders.app_settings WHERE key='silva_last_feed_at'`);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('quadro vuoto: nessun valore e le riserve che lo dicono; niente da chiudere', async () => {
    const q = await quadro();
    assert.equal(q.totali.totale.valore, 0); assert.equal(q.righe.length, 0);
    assert.ok(q.riserve.some((x) => x.codice === 'ESTERNO_MAI_LETTO' && x.grave)); assert.ok(q.riserve.some((x) => x.codice === 'LAB_VUOTO'));
    assert.equal((await O.post('/api/orders/valore/chiusure', { label: 'Prova a vuoto', conferma_riserve: true })).s, 400);
  });

  test('tre magazzini nel quadro: quantità giuste, senza prezzo nessun valore; la chiusura è rifiutata', async () => {
    // Esterno: lettura (file) con due articoli, uno su due lotti
    const csv = 'codice;descrizione;lotto;scadenza;quantita;unita\nVAL-EST-1;Provetta di prova;L1;2027-12-31;100;pezzi\nVAL-EST-1;Provetta di prova;L2;2028-01-31;20;pezzi\nVAL-EST-2;Guanti di prova;;;3;confezioni\n';
    const feed = await carica('/api/orders/warehouse/import', Buffer.from(csv), {}, 'giacenze.csv'); assert.equal(feed.s, 200, feed.text);
    // TD: un articolo interno con 4 confezioni
    assert.equal((await O.post('/api/orders/td/articoli', { name: 'Modulo interno di prova', unit: 'n.', pack_size: 50, pack_label: 'risma da 50', giacenza_iniziale: 4 })).s, 201);
    // Laboratorio: due articoli, situazione di partenza con 2 e 5 confezioni
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Elenco Reagenti');
    [['Codice Prodotto', 'Descrizione Prodotto', 'Cosa è / A cosa serve', 'Tipo articolo', 'Fornitore', 'Cold/Warm', 'Piattaforma / Strumento', 'Settore', 'CONFEZIONAMENTO\n(completato)', 'Test o unità\nper confezione', 'Fonte', 'Prezzo/conf.\nfile di origine\n(EUR)', 'PREZZO/CONF.\nVERIFICATO su documento\n(EUR)', 'x', 'y', 'z', 'Fonte del prezzo (documento)'],
      ['VAL-LAB-C', 'Reagente freddo', null, 'Reagente', 'FORNITORE', 'Cold Room', null, null, '100', 100, 'c', 90, 100.5, null, null, null, 'Contratto di prova'], ['VAL-LAB-W', 'Consumabile caldo', null, 'Consumabile / ricambio', 'FORNITORE', 'Warm Room', null, null, '10', 10, 'c', 7.33, null]]
      .forEach((r, i) => r.forEach((v, j) => { if (v != null) ws.getCell(5 + i, j + 1).value = v; }));
    assert.equal((await carica('/api/orders/lab/import/anagrafica', Buffer.from(await wb.xlsx.writeBuffer()), { conferma: '1' })).s, 200);
    const wg = new ExcelJS.Workbook(); const wsg = wg.addWorksheet('Foglio1');
    [['Codice Prodotto', 'Descrizione Prodotto', null, null, null, null, null, 'Giacenze'], ['VAL-LAB-C', 'c', null, null, null, null, null, 2], ['VAL-LAB-W', 'w', null, null, null, null, null, 5]].forEach((r, i) => r.forEach((v, j) => { if (v != null) wsg.getCell(5 + i, j + 1).value = v; }));
    const gi = await carica('/api/orders/lab/import/giacenza-iniziale', Buffer.from(await wg.xlsx.writeBuffer()), { data: H.oggi?.() || new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }), conferma: '1' }); assert.equal(gi.s, 200, gi.text);

    const q = await quadro();
    assert.deepEqual(q.righe.map((r) => [r.warehouse, r.section, r.code, r.qty, r.unit_price, r.value]), [['ESTERNO', null, 'VAL-EST-1', 120, null, null], ['ESTERNO', null, 'VAL-EST-2', 3, null, null], ['TD', null, q.righe[2].code, 4, null, null], ['LAB', 'COLD', 'VAL-LAB-C', 2, 100.5, 201], ['LAB', 'WARM', 'VAL-LAB-W', 5, 7.33, 36.65]]);
    assert.deepEqual([q.totali.ESTERNO.valore, q.totali.ESTERNO.senza_prezzo, q.totali.ESTERNO.quantita_senza_prezzo, q.totali.TD.senza_prezzo, q.totali.LAB.valore, q.totali.LAB_COLD.valore, q.totali.LAB_WARM.valore, q.totali.totale.valore, q.totali.LAB.prezzo_non_verificato], [0, 2, 123, 1, 237.65, 201, 36.65, 237.65, 1]);
    assert.equal(q.fonti.esterno_letto_oggi, true);
    assert.deepEqual(q.riserve.filter((x) => x.grave).map((x) => [x.codice, x.magazzino]), [['SENZA_PREZZO', 'ESTERNO'], ['SENZA_PREZZO', 'TD']]);
    const no = await O.post('/api/orders/valore/chiusure', { label: 'Chiusura di prova' });
    assert.equal(no.s, 400); assert.match(no.j.error || no.text || JSON.stringify(no.j), /riserv/i);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM orders.inventory_closings')).rows[0].n, 0);
  });

  test('prezzi: quattro decimali, verificato solo con il documento, storico di ogni cambio', async () => {
    const q = await quadro(); const e1 = riga(q, 'VAL-EST-1'); const td = q.righe.find((r) => r.warehouse === 'TD');
    assert.equal((await O.put(`/api/orders/valore/prezzi/${e1.article_id}`, { unit_price: 0.0834, price_verified: true })).s, 400, 'verificato senza documento');
    assert.equal((await O.put(`/api/orders/valore/prezzi/${e1.article_id}`, { unit_price: -1 })).s, 400);
    assert.equal((await O.put(`/api/orders/valore/prezzi/${e1.article_id}`, { unit_price: 0.0834, price_verified: true, price_source: 'Fattura di prova 12/2026' })).s, 200);
    assert.equal((await O.put(`/api/orders/valore/prezzi/${e1.article_id}`, { unit_price: 0.0834, price_verified: true, price_source: 'Fattura di prova 12/2026' })).j.cambiato, false, 'stesso prezzo: nessuna riga di storico');
    assert.equal((await O.put(`/api/orders/valore/prezzi/${td.article_id}`, { unit_price: 12.5 })).s, 200);
    const dopo = await quadro();
    assert.deepEqual([riga(dopo, 'VAL-EST-1').value, riga(dopo, 'VAL-EST-1').price_verified, dopo.righe.find((r) => r.warehouse === 'TD').value, dopo.totali.ESTERNO.valore, dopo.totali.ESTERNO.senza_prezzo, dopo.totali.totale.valore], [10.01, true, 50, 10.01, 1, 297.66]);
    const st = (await O.get(`/api/orders/valore/prezzi/${e1.article_id}/storico`)).j;
    assert.deepEqual(st.map((x) => [x.old_price, Number(x.new_price), x.verified, x.origin]), [[null, 0.0834, true, 'MANUALE']]);
  });

  test('listino Excel: anteprima senza scrivere, ID e codice devono coincidere, poi aggiornamento con storico', async () => {
    const x = await fetch(S.base + '/api/orders/valore/prezzi/listino.xlsx', { headers: { cookie: O.cookie } }); assert.equal(x.status, 200);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await x.arrayBuffer())); const ws = wb.worksheets[0];
    const righe = []; ws.eachRow((row, i) => { if (i > 1) righe.push({ i, id: row.getCell(1).value, codice: String(row.getCell(4).value) }); });
    assert.equal(righe.length, 5);
    const e2 = righe.find((r) => r.codice === 'VAL-EST-2'); const w = righe.find((r) => r.codice === 'VAL-LAB-W'); const c = righe.find((r) => r.codice === 'VAL-LAB-C');
    ws.getCell(e2.i, 9).value = '4,20'; ws.getCell(e2.i, 10).value = 'sì'; ws.getCell(e2.i, 11).value = 'Offerta di prova';
    ws.getCell(w.i, 9).value = 8; ws.getCell(w.i, 10).value = 'sì';                       // verificato senza documento: scartata
    ws.getCell(c.i, 1).value = e2.id; ws.getCell(c.i, 9).value = 999;                       // ID di un altro articolo: scartata
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const pre = await carica('/api/orders/valore/prezzi/import', buf); assert.equal(pre.s, 200, pre.text);
    assert.deepEqual([pre.j.dry, pre.j.riepilogo.da_aggiornare, pre.j.riepilogo.nuovi_prezzi, pre.j.riepilogo.invariate, pre.j.riepilogo.scartate], [true, 1, 1, 2, 2]);
    assert.deepEqual(pre.j.scarti.map((s) => s.motivo.split(' (')[0].split(':')[0]).sort(), ['ID e codice non coincidono', 'prezzo indicato come verificato ma senza il documento']);
    assert.equal(riga(await quadro(), 'VAL-EST-2').unit_price, null, 'l\'anteprima non scrive');
    const ok = await carica('/api/orders/valore/prezzi/import', buf, { conferma: '1' }); assert.equal(ok.s, 200, ok.text);
    const q = await quadro();
    assert.deepEqual([riga(q, 'VAL-EST-2').unit_price, riga(q, 'VAL-EST-2').value, riga(q, 'VAL-EST-2').price_verified, riga(q, 'VAL-LAB-C').unit_price, q.totali.ESTERNO.valore, q.totali.totale.valore, q.totali.totale.senza_prezzo], [4.2, 12.6, true, 100.5, 22.61, 310.26, 0]);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM orders.article_price_history WHERE origin='LISTINO'`)).rows[0].n, 1);
  });

  test('chiusura: fotografia con impronta, versioni, nessuna modifica possibile, indipendente dai prezzi successivi', async () => {
    const q = await quadro();
    assert.deepEqual(q.riserve.filter((x) => x.grave), []);
    const ch = await O.post('/api/orders/valore/chiusure', { label: 'Chiusura di prova', note: 'prima' });
    assert.equal(ch.s, 201, JSON.stringify(ch.j)); assert.deepEqual([ch.j.version, ch.j.righe, ch.j.totali.totale.valore], [1, 5, 310.26]);
    const d = (await O.get(`/api/orders/valore/chiusure/${ch.j.id}`)).j;
    assert.deepEqual([d.integra, d.valida, d.hash === ch.j.hash, d.righe.length, d.closing_date, d.totals.ESTERNO.valore, d.totals.TD.valore, d.totals.LAB.valore], [true, true, true, 5, q.oggi, 22.61, 50, 237.65]);
    assert.equal(Math.round(d.righe.reduce((t, r) => t + Math.round(r.value * 100), 0)), 31026, 'la somma delle righe salvate è il totale');
    assert.ok(d.reserves.some((x) => x.codice === 'PREZZO_NON_VERIFICATO'), 'le riserve non gravi restano scritte');
    // il database rifiuta modifiche e cancellazioni
    await assert.rejects(db.query('UPDATE orders.inventory_closing_lines SET value = value + 1 WHERE closing_id = $1', [ch.j.id]), /non si modificano/);
    await assert.rejects(db.query('DELETE FROM orders.inventory_closing_lines WHERE closing_id = $1', [ch.j.id]), /non si modificano/);
    await assert.rejects(db.query(`UPDATE orders.inventory_closings SET totals = '{}' WHERE id = $1`, [ch.j.id]), /non si modificano/);
    await assert.rejects(db.query('DELETE FROM orders.inventory_closings WHERE id = $1', [ch.j.id]), /non si modificano/);
    // dopo la chiusura cambiano un prezzo e una giacenza: il vivo cambia, la chiusura no
    assert.equal((await O.put(`/api/orders/valore/prezzi/${riga(q, 'VAL-EST-2').article_id}`, { unit_price: 5 })).s, 200);
    const lab = riga(q, 'VAL-LAB-C');
    assert.equal((await O.post('/api/orders/lab/movimenti', { article_id: lab.article_id, kind: 'SCARICO', qty: 1 })).s, 201);
    assert.equal((await quadro()).totali.totale.valore, 212.16);
    const d2 = (await O.get(`/api/orders/valore/chiusure/${ch.j.id}`)).j; assert.deepEqual([d2.integra, d2.totals.totale.valore, d2.hash], [true, 310.26, ch.j.hash]);
    // seconda chiusura nello stesso giorno: versione 2, la prima resta ma non è più quella valida
    const ch2 = await O.post('/api/orders/valore/chiusure', { label: 'Chiusura di prova corretta' });
    assert.deepEqual([ch2.s, ch2.j.version, ch2.j.totali.totale.valore], [201, 2, 212.16]); assert.notEqual(ch2.j.hash, ch.j.hash);
    const elenco = (await quadro()).chiusure;
    assert.deepEqual(elenco.map((c) => [c.version, c.valida, c.totals.totale.valore]), [[2, true, 212.16], [1, false, 310.26]]);
    for (const url of [`/api/orders/valore/chiusure/${ch.j.id}/prospetto.xlsx`, '/api/orders/valore/prospetto.xlsx']) {
      const x = await fetch(S.base + url, { headers: { cookie: O.cookie } }); assert.equal(x.status, 200);
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await x.arrayBuffer()));
      const testo = []; wb.worksheets[0].eachRow((row) => testo.push(row.values.filter(Boolean).join(' | '))); const tutto = testo.join('\n');
      if (url.includes('chiusure')) { assert.ok(tutto.includes(ch.j.hash)); assert.match(tutto, /SOSTITUITA/); assert.match(tutto, /310\.26/); } else assert.match(tutto, /PROVVISORIA/);
    }
  });

  test('riserva grave: Esterno non letto oggi blocca la chiusura finché non è confermata, e resta scritta', async () => {
    await db.query(`UPDATE orders.app_settings SET value = '2026-01-01T08:00:00.000Z' WHERE key='silva_last_feed_at'`);
    const q = await quadro(); assert.equal(q.fonti.esterno_letto_oggi, false);
    assert.equal((await O.post('/api/orders/valore/chiusure', { label: 'Con Esterno vecchio' })).s, 400);
    const ok = await O.post('/api/orders/valore/chiusure', { label: 'Con Esterno vecchio', conferma_riserve: true });
    assert.equal(ok.s, 201); assert.equal(ok.j.version, 3);
    assert.ok((await O.get(`/api/orders/valore/chiusure/${ok.j.id}`)).j.reserves.some((x) => x.codice === 'ESTERNO_NON_AGGIORNATO' && x.grave));
  });

  test('aggiornamento a richiesta del Magazzino Esterno: senza collegamento Silva errore chiaro, giacenze intatte', async () => {
    const prima = (await quadro()).totali.ESTERNO;
    const r = await O.post('/api/orders/valore/aggiorna-esterno');
    assert.equal(r.s, 400); assert.match(JSON.stringify(r.j), /Silva/);
    assert.deepEqual((await quadro()).totali.ESTERNO, prima);
  });
});

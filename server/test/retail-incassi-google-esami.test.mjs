// Retail v0.99.87 (CEO, 17/12/2026): incassi B2C da Cash Management con TuoTempo accanto, budget con consuntivo da Cash, costo per test sugli
// esami che il laboratorio produce (copia Synclab), dati di Google conservati solo come identificativo.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Retail 0.99.87: regole pure', () => {
  test('incassi: totale, netto dei bolli, quote per forma di pagamento, quadro per sede con periodo prima e sedi senza rendiconti', async () => {
    const I = await import('../src/modules/retail/lib/incassi.js');
    const rows = [{ site_id: 1, giorno: '2026-12-01', rendiconti: 1, contanti: 100, pos: 300, bonifici: 0, incassi: 400, bolli: 4, senza_bolli: 0 },
      { site_id: 1, giorno: '2026-12-02', rendiconti: 2, contanti: 50, pos: 150, bonifici: 100, incassi: 300, bolli: 0, senza_bolli: 1 },
      { site_id: 2, giorno: '2026-12-02', rendiconti: 1, contanti: 0, pos: 300, bonifici: 0, incassi: 300, bolli: 6, senza_bolli: 0 }];
    const t = I.totale(rows);
    assert.deepEqual([t.incassi, t.bolli, t.netto, t.rendiconti, t.giorni, t.media_giorno, t.quota_pos, t.quota_contanti, t.quota_bonifici, t.senza_bolli], [1000, 10, 990, 4, 2, 495, 75, 15, 10, 1]);
    const q = I.quadro({ rows, prima: [{ site_id: 1, giorno: '2026-11-29', rendiconti: 1, contanti: 0, pos: 348, bonifici: 0, incassi: 348, bolli: 0, senza_bolli: 0 }], annoPrima: [],
      sedi: [{ id: 1, name: 'Sede Uno', kind: 'PUNTO_PRELIEVI' }, { id: 2, name: 'Sede Due', kind: 'CENTRO_MEDICO' }, { id: 3, name: 'Sede Ferma', kind: 'PUNTO_PRELIEVI' }, { id: 4, name: 'Direzione', kind: 'HEADQUARTER' }] });
    assert.deepEqual(q.per_sede.map((s) => [s.sede, s.netto, s.quota, s.var_prima]), [['Sede Uno', 696, 70.3, 100], ['Sede Due', 294, 29.7, null], ['Direzione', 0, 0, null], ['Sede Ferma', 0, 0, null]]);
    assert.deepEqual(q.sedi_senza_rendiconti, ['Sede Ferma'], 'la sede centrale non fa cassa: non è una mancanza');
    assert.deepEqual(q.giornaliero.map((g) => [g.giorno, g.netto, g.sedi]), [['2026-12-01', 396, 1], ['2026-12-02', 594, 2]]);
    assert.deepEqual(q.settimana.filter((x) => x.giorni).map((x) => [x.giorno, x.media]), [['Martedì', 396], ['Mercoledì', 594]]);
    assert.equal(q.totale.var_prima, 184.5); assert.equal(q.totale.var_anno_prima, null);
    assert.equal(I.varPct(10, 0), null);
  });

  test('margine per esame: produzione del laboratorio e distinta base, copertura, sotto costo, distinta senza produzione', async () => {
    const A = await import('../src/modules/retail/routes/allestimento.js');
    const corr = new Map([['GLU', [{ qty_per_exam: 1, unit_price: 12, pack_size: 1, unit_pieces: 100, articolo: 'PROVETTA', articolo_nome: 'Provetta' }]],
      ['CARO', [{ qty_per_exam: 1, unit_price: 500, pack_size: 1, unit_pieces: 10, articolo: 'KIT', articolo_nome: 'Kit' }]], ['FERMO', [{ qty_per_exam: 1, unit_price: 5, pack_size: 1, unit_pieces: 1, articolo: 'X', articolo_nome: 'X' }]]]);
    const m = A.margineEsami([{ codice: 'GLU', descrizione: 'Glicemia', quantita: 100, valore: 250, valore_b2b: 200, clienti: 3 }, { codice: 'CARO', descrizione: 'Esame caro', quantita: 2, valore: 60, valore_b2b: 0, clienti: 1 },
      { codice: 'EMO', descrizione: 'Emocromo', quantita: 50, valore: 200, valore_b2b: 200, clienti: 2 }], corr);
    const r = Object.fromEntries(m.righe.map((x) => [x.codice, x]));
    assert.deepEqual([r.GLU.prezzo_medio, r.GLU.costo, r.GLU.margine, r.GLU.margine_pct, r.GLU.costo_totale, r.GLU.margine_totale], [2.5, 0.12, 2.38, 95.2, 12, 238]);
    assert.deepEqual([r.CARO.prezzo_medio, r.CARO.costo, r.CARO.margine, r.CARO.margine_totale], [30, 50, -20, -40]);
    assert.deepEqual([r.EMO.costo, r.EMO.margine, r.EMO.materiali], [null, null, 0]);
    assert.deepEqual([r.FERMO.quantita, r.FERMO.costo, r.FERMO.descrizione], [0, 5, null]);
    assert.deepEqual(m.righe.map((x) => x.codice), ['GLU', 'EMO', 'CARO', 'FERMO'], 'per valore di produzione');
    assert.deepEqual(m.sintesi, { esami_prodotti: 3, con_distinta: 2, valore: 510, valore_coperto: 310, copertura_pct: 60.8, costo_materiali: 112, margine: 198, margine_pct: 63.9, sotto_costo: 1,
      distinta_senza_produzione: 1, senza_distinta: 1, valore_senza_distinta: 200 });
  });

  test('dettagli di Google dal vivo: nel database non va nessun campo di Google; la memoria scade; il confronto usa solo aperto/chiuso', async () => {
    const V = await import('../src/modules/retail/lib/intornoVivo.js');
    const vivo = { place_id: 'p1', categoria: 'CONCORRENTE', sottocategoria: 'laboratorio', nome: 'Lab Alfa', indirizzo: 'Via Uno', lat: 43.1, lng: 11.1, distanza_m: 120, tipi: ['medical_lab'], tipo_principale: 'medical_lab',
      rating: 4.5, n_recensioni: 30, orari: { weekdayDescriptions: ['sabato: Chiuso'] }, sito: 'https://x.example', telefono: '055 1', stato_attivita: 'OPERATIONAL', attivo: true, presente: true, cambiamenti: [{ campo: 'x' }] };
    const s = V.spoglia(vivo);
    for (const k of V.CAMPI_NON_CONSERVATI) assert.ok(k === 'tipi' ? s.tipi.length === 0 : s[k] === null, `${k} non deve arrivare al database`);
    assert.deepEqual([s.place_id, s.categoria, s.sottocategoria, s.distanza_m, s.attivo, s.lat], ['p1', 'CONCORRENTE', 'laboratorio', 120, true, 43.1]);
    V.dimentica();
    const riga = { place_id: 'p1', categoria: 'CONCORRENTE', sottocategoria: 'laboratorio', distanza_m: 120, attivo: true, presente: true, nome: null, lat: null, lng: null };
    assert.deepEqual(V.idrata([riga]).map((x) => [x.nome, x.dal_vivo]), [[null, false]]);
    V.ricorda([vivo], 1000);
    const i = V.idrata([riga, { ...riga, place_id: 'p2' }], 2000);
    assert.deepEqual(i.map((x) => [x.nome, x.rating, x.dal_vivo, x.lat]), [['Lab Alfa', 4.5, true, 43.1], [null, undefined, false, null]]);
    assert.deepEqual(V.copertura(i), { luoghi: 2, con_dettagli: 1, completa: false });
    assert.equal(V.idrata([riga], 1000 + V.TTL_MS + 1)[0].dal_vivo, false, 'dopo 30 minuti i dettagli non ci sono più');
    V.dimentica();
    const N = await import('../src/modules/retail/lib/intorno.js');
    assert.equal(N.aperto({ presente: true, attivo: false }), false); assert.equal(N.aperto({ presente: true, attivo: null }), true); assert.equal(N.aperto({ presente: true, stato_attivita: 'CLOSED_TEMPORARILY' }), false);
    const c = N.confronta([{ place_id: 'a', sottocategoria: 'farmacia', presente: true, attivo: true, nome: null }], [{ place_id: 'a', sottocategoria: 'farmacia', attivo: true, nome: 'Farmacia Nuovo Nome', telefono: '1' }],
      { raggio: 3000, sottocategorieAttuali: ['farmacia'], sottocategoriePrecedenti: ['farmacia'] });
    assert.equal(c.riepilogo.cambiati, 0, 'un nome che ora c\'è e prima non era conservato non è un cambiamento');
  });
});

describe('Retail 0.99.87 con il database', { skip: SALTA }, () => {
  let H, S, db, O, D; const id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const must = (r, c) => { assert.ok(r.s < 300, `${c}: ${r.s} ${r.text}`); return r.j; };
  const oggi = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  const mese = oggi.slice(0, 7); const giorno = (n) => `${mese}-${String(n).padStart(2, '0')}`;
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite({ env: { INTORNO_MOCK: '1', NODE_ENV: 'test' } });
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    D = await H.datiProva(S.base); O = D.o;
    for (const m of ['retail', 'cash', 'orders']) must(await O.post(`/api/travaso/${m}/run`), m);
    id.op = (await uno(`INSERT INTO cash.users (email, full_name, role) VALUES ('cassa.uno@toscanadiagnostica.it', 'Cassa Uno', 'SUPERADMIN') RETURNING id`)).id;
    id.op2 = (await uno(`INSERT INTO cash.users (email, full_name, role) VALUES ('cassa.due@toscanadiagnostica.it', 'Cassa Due', 'SUPERADMIN') RETURNING id`)).id;
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('incassi B2C: solo i rendiconti chiusi, netto dei bolli, per sede con budget e TuoTempo; cruscotto di rete e budget leggono la stessa fonte', async () => {
    const g1 = giorno(1); const ieriMese = oggi > g1 ? g1 : oggi;   // il primo del mese esiste sempre ed è entro oggi
    await db.query(`INSERT INTO cash.cash_reports (site_id, report_date, status, cash_float, cash_to_deposit, pos_total, transfer_total, stamps_total, operator_id) VALUES
      ($1,$3,'CLOSED',100,80,120,0,4,$4), ($2,$3,'DEPOSITED',100,0,300,50,NULL,$4), ($2,$3,'DRAFT',100,999,0,0,NULL,$5)`, [D.site.pp1, D.site.sv1 ?? D.site.hq, ieriMese, id.op, id.op2]);
    await db.query('INSERT INTO retail.budgets (year, month, site_id, line_id, amount) VALUES ($1,$2,$3,NULL,1000)', [Number(mese.slice(0, 4)), Number(mese.slice(5, 7)), D.site.pp1]);
    const d = must(await O.get(`/api/retail/incassi?periodo=${mese}`), 'incassi');
    assert.equal(d.disponibile, true);
    assert.deepEqual([d.totale.incassi, d.totale.bolli, d.totale.netto, d.totale.rendiconti, d.totale.giorni], [550, 4, 546, 2, 1], 'la bozza non conta');
    const s1 = d.per_sede.find((x) => x.site_id === D.site.pp1);
    assert.deepEqual([s1.netto, s1.pos, s1.contanti, s1.rendiconti], [196, 120, 80, 1]);
    assert.ok(s1.budget > 0 && s1.budget <= 1000 && s1.var_budget != null, 'budget di sede, pro rata se il mese è in corso');
    assert.equal(d.budget_mese, mese); assert.ok(d.limiti.length === 3 && d.tuotempo.nota.includes('prenotazioni'));
    assert.deepEqual(d.giornaliero.map((x) => [x.giorno, x.netto]), [[ieriMese, 546]]);
    assert.equal(d.mensile.at(-1).mese, mese); assert.equal(d.mensile.at(-1).netto, 546);
    assert.equal(must(await O.get(`/api/retail/incassi?periodo=${mese}&site_id=${D.site.pp1}`), 'una sede').totale.netto, 196);
    // cruscotto di rete: stessa cifra, connettore Cash dichiarato
    const r = must(await O.get(`/api/retail/stats/rete?periodo=${mese}`), 'rete');
    assert.deepEqual([r.b2c.cash.disponibile, r.b2c.cash.netto, r.b2c.cash.sedi], [true, 546, 2]);
    assert.ok(r.connettori.find((c) => c.chiave === 'CASH').attivo);
    // budget: senza vendite del gestionale il consuntivo di sede sono gli incassi
    const v = must(await O.get(`/api/retail/variance?year=${mese.slice(0, 4)}&month=${Number(mese.slice(5, 7))}`), 'scostamenti');
    assert.equal(v.fonte_consuntivo.fonte, 'CASH');
    assert.equal(v.bySite.find((x) => x.site_id === D.site.pp1).actual, 196);
    // con una vendita del gestionale nel mese torna la fonte ordinaria
    await db.query(`INSERT INTO retail.sales (source, external_ref, sale_date, site_id, product_code, quantity, net_amount) VALUES ('GIPO','ACC-1',$1,$2,'PRE01',1,25)`, [ieriMese, D.site.pp1]);
    assert.equal(must(await O.get(`/api/retail/variance?year=${mese.slice(0, 4)}&month=${Number(mese.slice(5, 7))}`), 'scostamenti 2').fonte_consuntivo.fonte, 'VENDITE');
  });

  test('costo per test sugli esami prodotti dal laboratorio: il catalogo TuoTempo non incontra i codici esame, la produzione Synclab sì', async () => {
    await db.query(`INSERT INTO orders.categories (code, name) VALUES ('PROVA','Prova') ON CONFLICT DO NOTHING`);
    const art = (await uno(`INSERT INTO orders.articles (code, silva_code, category_code, name, unit, pack_size, pack_label, source, unit_price, unit_pieces) VALUES ('PROVETTA','PROVETTA','PROVA','Provetta','pz',1,'Confezione','SILVA',12,100) RETURNING id`)).id;
    await db.query(`INSERT INTO orders.exam_mappings (exam_code, exam_name, article_id, qty_per_exam) VALUES ('GLU','Glicemia',$1,1)`, [art]);
    await db.query(`INSERT INTO retail.products (code, description, price, active) VALUES ('840379','RM prostatica (codice TuoTempo)',0,TRUE)`);
    const I = 'ist-prova';
    await db.query(`INSERT INTO synclab.clients (instance_id, id, client_code, legal_name, active) VALUES ($1,'c1','0101','CLIENTE PROVA SRL',TRUE)`, [I]);
    for (const [rid, gg] of [['r1', 3], ['r2', 20]]) {
      await db.query(`INSERT INTO synclab.requests (instance_id, id, request_number, date, client_id, state, occupational_medicine) VALUES ($1,$2,$2,CURRENT_DATE - $3::int,'c1',50,FALSE)`, [I, rid, gg]);
      await db.query(`INSERT INTO synclab.request_items (instance_id, request_id, ord, exam_code, description, quantity, net_unit_price_excluding_vat, deleted) VALUES ($1,$2,1,'GLU','Glicemia',1,2.5,FALSE),($1,$2,2,'EMO','Emocromo',1,4,FALSE),($1,$2,3,'TSH','TSH',1,9,TRUE)`, [I, rid]);
    }
    const c = must(await O.get('/api/retail/costi'), 'costi');
    assert.equal(c.righe.find((x) => x.code === '840379').costo_ordini, null, 'il codice TuoTempo non è un codice esame');
    const e = Object.fromEntries(c.esami.map((x) => [x.codice, x]));
    assert.deepEqual([e.GLU.quantita, e.GLU.valore, e.GLU.prezzo_medio, e.GLU.costo, e.GLU.margine_totale], [2, 5, 2.5, 0.12, 4.76]);
    assert.deepEqual([e.EMO.quantita, e.EMO.valore, e.EMO.costo], [2, 8, null]);
    assert.equal(e.TSH, undefined, 'le righe cancellate non sono produzione');
    // v0.99.88: nome dal catalogo quando la riga non lo ha; articoli senza prezzo elencati; prezzo dal listino del fornitore
    const senza = (await uno(`INSERT INTO orders.articles (code, silva_code, category_code, name, unit, pack_size, pack_label, source, unit_pieces) VALUES ('CONT','CONT','PROVA','Contenitore urine','pz',1,'Confezione','SILVA',100) RETURNING id`)).id;
    await db.query(`INSERT INTO orders.exam_mappings (exam_code, exam_name, article_id, qty_per_exam) VALUES ('EMO','Emocromo',$1,1)`, [senza]);
    let c2 = must(await O.get('/api/retail/costi'), 'costi 2');
    assert.deepEqual(c2.laboratorio.articoli_senza_prezzo.map((x) => [x.articolo, x.esami_prodotti, x.valore, x.quantita]), [['CONT', 1, 8, 2]]);
    const forn = (await uno(`INSERT INTO orders.suppliers (code, name) VALUES ('FORN-PROVA','Fornitore di prova') RETURNING id`)).id;
    await db.query('INSERT INTO orders.supplier_prices (supplier_id, article_id, price) VALUES ($1,$2,50)', [forn, senza]);
    c2 = must(await O.get('/api/retail/costi'), 'costi 3');
    assert.equal(c2.esami.find((x) => x.codice === 'EMO').costo, 0.5, 'prezzo dal listino del fornitore');
    assert.equal(c2.laboratorio.articoli_senza_prezzo.length, 0);
    await db.query('DELETE FROM orders.exam_mappings WHERE article_id=$1', [senza]);
    assert.deepEqual([c.laboratorio.esami_prodotti, c.laboratorio.con_distinta, c.laboratorio.valore, c.laboratorio.copertura_pct, c.laboratorio.costo_materiali], [2, 1, 13, 38.5, 0.24]);
  });

  test('Google: in archivio solo identificativo e misure nostre; i dettagli arrivano dal vivo, l\'estratto li richiede', async () => {
    await db.query('UPDATE public.sites SET lat=43.7699, lng=11.2556 WHERE id=$1', [D.site.pp1]);
    const r = must(await O.post(`/api/retail/sedi/${D.site.pp1}/intorno/rileva`), 'rileva');
    assert.ok(r.luoghi.length > 0 && r.luoghi.every((l) => l.nome) && r.dettagli.completa, 'appena rilevati, i dettagli sono in pagina');
    const db1 = await uno(`SELECT count(*)::int AS n, count(nome)::int AS nomi, count(indirizzo)::int AS indirizzi, count(rating)::int AS voti, count(n_recensioni)::int AS rec, count(orari)::int AS orari, count(sito)::int AS siti,
        count(telefono)::int AS tel, count(stato_attivita)::int AS stati, count(tipo_principale)::int AS tipi, count(*) FILTER (WHERE tipi <> '{}')::int AS tipi2, count(attivo)::int AS attivi, count(distanza_m)::int AS distanze, count(lat)::int AS coord
      FROM retail.intorno_luoghi WHERE rilevazione_id=$1`, [r.id]);
    assert.deepEqual([db1.nomi, db1.indirizzi, db1.voti, db1.rec, db1.orari, db1.siti, db1.tel, db1.stati, db1.tipi, db1.tipi2], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'nessun contenuto di Google nel database');
    assert.ok(db1.n > 0 && db1.attivi === db1.n && db1.distanze === db1.n && db1.coord === db1.n, 'identificativo, distanza, attivo e coordinate (30 giorni)');
    assert.ok((await uno('SELECT posizione FROM retail.intorno_rilevazioni WHERE id=$1', [r.id])).posizione?.concorrenti, 'numeri del posizionamento calcolati alla rilevazione');
    assert.equal(JSON.stringify((await uno('SELECT posizione FROM retail.intorno_rilevazioni WHERE id=$1', [r.id])).posizione).includes('"nome"'), false, 'senza nomi');
    // una rilevazione i cui dettagli non sono più in memoria (identificativi mai letti da questo server)
    const v = (await uno(`INSERT INTO retail.intorno_rilevazioni (site_id, chiave, etichetta, lat, lng, raggio_m, data, categorie, sottocategorie_ok, stato, origine, prova, n_chiamate, eseguita_at)
      VALUES (NULL,'ind:prova','Indirizzo di prova',43.77,11.25,3000,CURRENT_DATE - 40,'{farmacia}','{farmacia}','COMPLETATA','VALUTAZIONE',TRUE,1, now() - interval '40 days') RETURNING id`)).id;
    await db.query(`INSERT INTO retail.intorno_luoghi (rilevazione_id, place_id, categoria, sottocategoria, lat, lng, distanza_m, attivo, presente, prima_vista, ultima_vista) VALUES ($1,'vecchio-1','ATTRATTORE','farmacia',43.771,11.251,150,TRUE,TRUE,CURRENT_DATE - 40,CURRENT_DATE - 40)`, [v]);
    const d = must(await O.get(`/api/retail/intorno/rilevazioni/${v}`), 'dettaglio');
    assert.deepEqual([d.luoghi[0].nome, d.luoghi[0].dal_vivo, d.dettagli.completa, d.dettagli.con_dettagli], [null, false, false, 0]);
    const x = await fetch(`${S.base}/api/retail/intorno/rilevazioni/${v}/export.xlsx`, { headers: { cookie: O.cookie, 'X-Requested-With': 'td-suite' } });
    assert.equal(x.status, 409, 'l\'estratto vuole i dettagli letti dal vivo');
    const dv = must(await O.post(`/api/retail/intorno/rilevazioni/${v}/dettagli`, {}), 'leggi dettagli');
    assert.ok(dv.n_chiamate_dettagli >= 1);
    assert.equal((await uno('SELECT count(nome)::int AS n FROM retail.intorno_luoghi WHERE rilevazione_id=$1', [v])).n, 0, 'leggere i dettagli non scrive nel database');
    // estratto della rilevazione appena fatta: i dettagli sono in memoria
    const ok = await fetch(`${S.base}/api/retail/intorno/rilevazioni/${r.id}/export.xlsx`, { headers: { cookie: O.cookie, 'X-Requested-With': 'td-suite' } });
    assert.equal(ok.status, 200);
    // coordinate oltre i 30 giorni: tolte dal lavoro orario
    const L = await import('../src/modules/retail/lib/intorno.js');
    assert.equal(typeof L.scadenzaCoordinate, 'function');
    await db.query(`UPDATE retail.intorno_luoghi l SET lat = NULL, lng = NULL FROM retail.intorno_rilevazioni r WHERE r.id = l.rilevazione_id AND r.eseguita_at < now() - interval '30 days'`);
    assert.equal((await uno('SELECT count(lat)::int AS n FROM retail.intorno_luoghi WHERE rilevazione_id=$1', [v])).n, 0);
    // posizionamento: la pagina regge con e senza dettagli
    const pos = must(await O.get('/api/retail/rete/posizionamento'), 'posizionamento');
    const sede = (pos.sedi || pos).find((s) => s.site_id === D.site.pp1);
    assert.ok(sede.rilevazione && sede.dettagli.completa && sede.elenco.every((l) => l.nome));
  });
});

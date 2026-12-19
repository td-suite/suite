// Business Hub v0.99.85 (CEO, 17/12/2026) · riorganizzazione sul modello Lead → Account → Opportunità → Contratto → Attività.
// Oggi (cosa fare, in un posto solo), gestionale del cliente (tutti i dati StudioLab/Synclab), clienti del gestionale senza account,
// lead intorno a una sede (Google dal vivo, niente salvato), aggiornamento di giorno di tutti gli insiemi. Solo dati sintetici.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const SALTA = !process.env.DATABASE_URL_TEST;

test('email automatiche: newsletter, ricevute e notifiche non sono posta da assegnare; gli indirizzi di persone sì', async () => {
  const { mittenteAutomatico } = await import('../src/modules/business/lib/caselle.js');
  for (const e of ['no-reply@email.shopify.com', 'receipts@stripe.com', 'hello@render.com', 'newsletter@fornitore.it', 'noreply@clinica.it', 'notifications@github.com', 'promo@mail.azienda.com']) assert.equal(mittenteAutomatico(e), true, e);
  for (const e of ['mario.rossi@clinicaprova.it', 'info@laboratoriox.it', 'amministrazione@rsa.it', 'direzione@kosgroup.com', 'team@studiomedico.it', '', null]) assert.equal(mittenteAutomatico(e), false, String(e));
});

describe('Business Hub 0.99.85: regole pure', () => {
  test('offerte in attesa: fasi 4 e 5 ferme da almeno 7 giorni, le più vecchie prima; mai i clienti attivi', async () => {
    const C = await import('../src/modules/business/routes/crm.js');
    const acc = [
      { id: 1, fase_corrente: 4, phase_dates: { 4: '2026-12-01' }, cliente_attivo: false },
      { id: 2, fase_corrente: 4, phase_dates: { 4: '2026-12-14' }, cliente_attivo: false },
      { id: 3, fase_corrente: 5, phase_dates: { 4: '2026-11-01', 5: '2026-11-20' }, cliente_attivo: false },
      { id: 4, fase_corrente: 4, phase_dates: { 4: '2026-10-01' }, cliente_attivo: true },
      { id: 5, fase_corrente: 2, phase_dates: { 2: '2026-10-01' }, cliente_attivo: false },
    ];
    assert.deepEqual(C.offerteInAttesa(acc, { oggi: '2026-12-17', giorni: 7 }).map((a) => [a.id, a.giorni]), [[3, 27], [1, 16]]);
  });
  test('differenze di anagrafica: solo i campi diversi, ignorando maiuscole, accenti e punteggiatura; "manca" se la Suite è vuota', async () => {
    const C = await import('../src/modules/business/routes/crm.js');
    const d = C.differenzeAnagrafica({ vat_number: 'IT 01234560482', address: 'Via Roma, 1', city: 'Firenze', province: 'FI', zip: null, phone: '055 111', email: 'a@x.it' },
      { vat_number: '01234560482', address: 'VIA ROMA 1', city: 'Firénze', province: 'FI', postal_code: '50100', phone1: '055 222', email: null });
    assert.deepEqual(d.map((x) => [x.campo, x.manca]), [['Partita IVA', false], ['CAP', true], ['Telefono', false]]);
    assert.equal(C.meseFa('2026-12-17', 23), '2025-01-01'); assert.equal(C.meseFa('2026-03-31', 3), '2025-12-01');
  });
  test('aggiornamento di giorno degli altri insiemi: ogni max(3 × N, 180) minuti, mai con la Data API spenta', async () => {
    const S = await import('../src/lib/synclab/sync.js');
    const adesso = new Date('2026-12-17T10:00:00Z');
    assert.equal(S.altriDaEseguire({ imp: { data_api_enabled: true, sync_intraday_minuti: 60 }, stato: null, adesso }), true);
    assert.equal(S.altriDaEseguire({ imp: { data_api_enabled: true, sync_intraday_minuti: 60 }, stato: { altri_at: '2026-12-17T08:00:00Z' }, adesso }), false);
    assert.equal(S.altriDaEseguire({ imp: { data_api_enabled: true, sync_intraday_minuti: 60 }, stato: { altri_at: '2026-12-17T07:00:00Z' }, adesso }), true);
    assert.equal(S.altriDaEseguire({ imp: { data_api_enabled: true, sync_intraday_minuti: 120 }, stato: { altri_at: '2026-12-17T05:00:00Z' }, adesso }), false, '3 × 120 = 6 ore');
    assert.equal(S.altriDaEseguire({ imp: { data_api_enabled: false, sync_intraday_minuti: 60 }, stato: null, adesso }), false);
  });
});

describe('Business Hub 0.99.85: Oggi, gestionale del cliente, lead intorno a una sede', { skip: SALTA }, () => {
  let H, S, db, D, O, google, chiamate = [], id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const must = (r, c) => { assert.ok(r.s < 300, `${c}: ${r.s} ${r.text}`); return r.j; };
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    google = http.createServer((req, res) => {
      let corpo = ''; req.on('data', (c) => { corpo += c; }); req.on('end', () => {
        chiamate.push({ p: req.url, mask: req.headers['x-goog-fieldmask'], corpo });
        res.setHeader('Content-Type', 'application/json');
        // tre luoghi: due entro 3 km dal centro (43.77, 11.25), uno a circa 11 km; uno senza sito
        res.end(JSON.stringify({ places: [
          { id: 'place-vicino-000001', displayName: { text: 'Studio Medico Vicino' }, formattedAddress: 'Via Uno 1, Firenze', websiteUri: 'https://studiovicino.example', nationalPhoneNumber: '055 000001', location: { latitude: 43.771, longitude: 11.251 }, rating: 4.6, userRatingCount: 120, googleMapsUri: 'https://maps.google.com/?cid=1', businessStatus: 'OPERATIONAL' },
          { id: 'place-medio-0000002', displayName: { text: 'Cliente Test Uno' }, formattedAddress: 'Via Due 2, Firenze', location: { latitude: 43.78, longitude: 11.26 }, businessStatus: 'OPERATIONAL' },
          { id: 'place-lontano-00003', displayName: { text: 'Studio Lontano' }, formattedAddress: 'Via Tre 3, Prato', websiteUri: 'https://lontano.example', location: { latitude: 43.87, longitude: 11.25 }, businessStatus: 'OPERATIONAL' },
        ] }));
      });
    });
    await new Promise((r) => google.listen(0, '127.0.0.1', r));
    S = await H.avviaSuite({ env: { NODE_ENV: 'test', SCOUTING_CONSENTI_LOCALE: '1' } });
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    D = await H.datiProva(S.base); O = D.o;
    must(await O.post('/api/travaso/business/run'), 'travaso');
    await db.query(`UPDATE public.sites SET lat=43.77, lng=11.25 WHERE id=$1`, [D.site.pp1]);
    must(await O.put('/api/connectors/GOOGLE', { enabled: true, base_url: `http://127.0.0.1:${google.address().port}`, credentials: { api_key: 'chiave-google-di-prova' } }), 'connettore google');
    // account Service sul cliente di prova, in fase "offerta inviata" da 20 giorni e con un'azione scaduta
    id.acc = (await uno(`INSERT INTO business.accounts (organization_id, linea, prospect, fase_corrente, phase_dates, prossima_azione, data_prossima_azione, fatturato_fy_atteso)
      VALUES ($1,'SRV',TRUE,4,$2,'Richiamare per la risposta',CURRENT_DATE - 2,50000) RETURNING id`, [D.org.c1, JSON.stringify({ 1: '2026-10-01', 4: new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10) })])).id;
    // copia del gestionale: il cliente abbinato alla Legal entity, un secondo cliente che lavora senza account
    const I = 'ist-prova';
    await db.query(`INSERT INTO synclab.clients (instance_id, id, client_code, legal_name, vat_number, address, city, province, postal_code, phone1, email, invoice_email, non_conformity_email, price_list_id, active)
      VALUES ($1,'c1','0101','CLIENTE TEST UNO SRL','09999990481','Via del Gestionale 9','Firenze','FI','50123','055 777','info@c1.example','fatture@c1.example','nc@c1.example','pl1',TRUE),
             ($1,'c2','0202','LABORATORIO SENZA ACCOUNT SRL','08888880482','Via Altra 2','Prato','PO','59100',NULL,'info@c2.example',NULL,NULL,NULL,TRUE)`, [I]);
    await db.query(`INSERT INTO synclab.client_map (instance_id, client_id, organization_id, fonte) VALUES ($1,'c1',$2,'MANUALE')`, [I, D.org.c1]);
    await db.query(`INSERT INTO synclab.price_lists (instance_id, id, code, description, active) VALUES ($1,'pl1','L01','Listino service',TRUE)`, [I]);
    await db.query(`INSERT INTO synclab.price_list_items (instance_id, price_list_id, ord, exam_code, description, net_unit_price_excluding_vat) VALUES ($1,'pl1',1,'GLU','Glicemia',2.5)`, [I]);
    const acc = async (rid, cli, giorniFa, oreReferto) => {
      await db.query(`INSERT INTO synclab.requests (instance_id, id, request_number, date, client_id, state, created_at_local, report_at_local, occupational_medicine)
        VALUES ($1,$2,$2,CURRENT_DATE - $3::int,$4,50,(CURRENT_DATE - $3::int) + time '08:00',CASE WHEN $5::int IS NULL THEN NULL ELSE (CURRENT_DATE - $3::int) + time '08:00' + ($5::int || ' hours')::interval END,FALSE)`, [I, rid, giorniFa, cli, oreReferto]);
      await db.query(`INSERT INTO synclab.request_items (instance_id, request_id, ord, exam_code, description, quantity, net_unit_price_excluding_vat, deleted) VALUES ($1,$2,1,'GLU','Glicemia',1,2.5,FALSE),($1,$2,2,'EMO','Emocromo',1,4,FALSE)`, [I, rid]);
    };
    await acc('r1', 'c1', 3, 24); await acc('r2', 'c1', 5, 30); await acc('r3', 'c1', 40, 48); await acc('r4', 'c1', 45, null);
    await acc('r5', 'c2', 10, 20); await acc('r6', 'c2', 12, 20);
    await db.query(`INSERT INTO synclab.invoices (instance_id, id, invoice_number, document_type, date, client_id, net_taxable_amount, total, net_revenue_contribution, cancelled, proforma)
      VALUES ($1,'f1','FT-1','INVOICE',CURRENT_DATE - 20,'c1',100,122,100,FALSE,FALSE)`, [I]);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); await new Promise((r) => google.close(r)); });

  test('Oggi: azione scaduta, offerta in attesa, cliente del gestionale senza account; filtro per linea e "solo i miei"', async () => {
    const d = must(await O.get('/api/business/hub/oggi'), 'oggi');
    assert.equal(d.linea, null);
    assert.deepEqual(d.azioni.filter((a) => a.id === id.acc).map((a) => [a.scaduta, a.prossima_azione]), [[true, 'Richiamare per la risposta']]);
    const off = d.offerte.find((a) => a.id === id.acc); assert.ok(off && off.giorni >= 19 && off.giorni <= 21, JSON.stringify(off));
    assert.ok(d.conta.azioni_scadute >= 1 && d.conta.offerte >= 1);
    assert.equal(d.gestionale.senza_account, 2, 'v0.99.95: chi lavora nel gestionale e non è cliente attivo, con o senza account');
    assert.equal(must(await O.get('/api/business/hub/oggi?linea=MDL'), 'mdl').azioni.length, 0);
    assert.equal(must(await O.get('/api/business/hub/oggi?mie=1'), 'mie').azioni.filter((a) => a.id === id.acc).length, 0, 'l\'account non ha owner');
    const b = must(await O.get('/api/business/badges'), 'badges'); assert.ok(b.oggi >= 1);
  });

  test('clienti del gestionale da attivare (v0.99.95): chi lavora e non è cliente attivo, con l\'account se c\'è; aprire crea Legal entity, sede e scheda', async () => {
    const r = must(await O.get('/api/business/hub/gestionale/senza-account'), 'senza').righe;
    assert.deepEqual(r.map((x) => [x.client_code, x.legal_name, x.accettazioni, Boolean(x.account_id)]), [['0101', 'CLIENTE TEST UNO SRL', 4, true], ['0202', 'LABORATORIO SENZA ACCOUNT SRL', 2, false]]);
    const senza = r.find((x) => x.client_code === '0202');
    const ap = must(await O.post(`/api/business/hub/gestionale/${senza.client_id}/apri`, {}), 'apri');
    assert.ok(ap.account_id && ap.organization_id);
    const r2 = must(await O.get('/api/business/hub/gestionale/senza-account'), 'senza 2');
    assert.equal(r2.righe.find((x) => x.client_code === '0202').account_id, ap.account_id); assert.equal(r2.puo_attivare, true);
    must(await O.put(`/api/business/hub/accounts/${ap.account_id}/attivo`, { attivo: true, dal: '2026-11-01' }), 'attiva');
    assert.ok(!must(await O.get('/api/business/hub/gestionale/senza-account'), 'senza 3').righe.some((x) => x.client_code === '0202'), 'attivato: esce dall\'elenco');
  });

  test('gestionale del cliente: anagrafica e differenze, andamento, tempi di refertazione, esami, documenti, avvisi; file XLSX', async () => {
    const g = must(await O.get(`/api/business/hub/accounts/${id.acc}/gestionale`), 'gestionale');
    assert.equal(g.disponibile, true); assert.equal(g.abbinato, true);
    assert.deepEqual(g.clients.map((c) => [c.client_code, c.invoice_email, c.non_conformity_email, c.listino_base, c.listino_righe]), [['0101', 'fatture@c1.example', 'nc@c1.example', 'L01 · Listino service', 1]]);
    assert.ok(g.anagrafica.differenze.some((x) => x.campo === 'Partita IVA' || x.campo === 'Indirizzo'), 'almeno una differenza con la Suite');
    assert.equal(g.andamento.length, 24);
    assert.equal(g.totale.accettazioni, 4); assert.equal(g.totale.esami, 8); assert.equal(Number(g.totale.valore), 26);
    assert.deepEqual(g.esami.map((e) => e.codice).sort(), ['EMO', 'GLU']);
    assert.equal(g.documenti.length, 1); assert.equal(g.documenti[0].invoice_number, 'FT-1');
    assert.equal(g.mix.accettazioni, 4); assert.equal(g.mix.ultimi_30, 2); assert.equal(g.mix.precedenti_30, 2); assert.equal(g.mix.giorni_senza, 3);
    const refertate = g.tempi.reduce((t, x) => t + x.refertate, 0); assert.equal(refertate, 3, 'una accettazione senza referto');
    assert.ok(g.tempi.every((t) => t.ore_mediana == null || (t.ore_mediana >= 24 && t.ore_mediana <= 48)));
    const x = await fetch(`${S.base}/api/business/hub/accounts/${id.acc}/gestionale.xlsx`, { headers: { cookie: O.cookie, 'X-Requested-With': 'td-suite' } });
    assert.equal(x.status, 200); assert.match(x.headers.get('content-type'), /spreadsheetml/);
    const buf = Buffer.from(await x.arrayBuffer()); assert.equal(buf.subarray(0, 2).toString(), 'PK'); assert.ok(buf.length > 5000);
    // linea Punti Prelievo: il gestionale di laboratorio non si applica
    const pp = (await uno(`INSERT INTO business.accounts (organization_id, linea, prospect, fase_corrente) VALUES ($1,'PP',TRUE,0) RETURNING id`, [D.org.p1])).id;
    assert.equal(must(await O.get(`/api/business/hub/accounts/${pp}/gestionale`), 'pp').disponibile, false);
    // senza Data API accesa l'aggiornamento immediato lo dice
    const ag = await O.post(`/api/business/hub/accounts/${id.acc}/gestionale/aggiorna`, {});
    assert.equal(ag.s, 400); assert.match(ag.text, /Data API del gestionale non è abilitata/);
  });

  test('lead intorno a una sede: ordinati per distanza, fuori raggio esclusi, già account riconosciuto, niente salvato da Google', async () => {
    const sedi = must(await O.get('/api/business/scouting/intorno/sedi'), 'sedi'); assert.ok(sedi.some((s) => s.id === D.site.pp1));
    const r = must(await O.post('/api/business/scouting/google/intorno', { linea: 'SRV', testo: 'studio medico', site_id: D.site.pp1, raggio_m: 3000 }), 'intorno');
    assert.deepEqual(r.luoghi.map((l) => l.nome), ['Studio Medico Vicino', 'Cliente Test Uno'], 'il luogo a 11 km resta fuori');
    assert.ok(r.luoghi[0].distanza_m < r.luoghi[1].distanza_m && r.luoghi[1].distanza_m <= 3000);
    assert.deepEqual([r.luoghi[0].rating, r.luoghi[0].recensioni, r.luoghi[0].mappa, r.luoghi[0].gia], [4.6, 120, 'https://maps.google.com/?cid=1', false]);
    assert.equal(r.luoghi[1].account_id, id.acc, 'stessa ragione sociale di un account della linea'); assert.equal(r.luoghi[1].sito, null);
    const c = chiamate.pop(); const corpo = JSON.parse(c.corpo);
    assert.equal(c.p, '/v1/places:searchText'); assert.match(c.mask, /places\.location/); assert.match(c.mask, /places\.googleMapsUri/);
    assert.equal(corpo.rankPreference, 'DISTANCE'); assert.deepEqual(corpo.locationBias.circle, { center: { latitude: 43.77, longitude: 11.25 }, radius: 3000 });
    assert.equal((await uno(`SELECT count(*)::int AS n FROM business.scout_candidati WHERE fonte='GOOGLE'`)).n, 0, 'la ricerca non salva nulla');
    assert.equal((await O.post('/api/business/scouting/google/intorno', { linea: 'SRV', testo: 'studio medico' })).s, 400, 'serve una sede o un punto');
  });
});

describe('Business Hub 0.99.86: conversione per fase e previsione (regole pure)', () => {
  test('conversione con "in corso" che non conta contro; probabilità dallo storico o di riferimento; previsione pesata per mese', async () => {
    const A = await import('../src/modules/business/lib/analisi.js');
    const oggi = '2026-12-17';
    const mk = (id, fase, date, v = 10000, extra = {}) => ({ id, org_name: `A${id}`, linea: 'SRV', fase_corrente: fase, phase_dates: date, cliente_attivo: false, fatturato_fy_atteso: v, ...extra });
    // sei account entrati in fase 4: quattro passati in 5 dopo 10, 20, 20, 30 giorni; uno fermo da 90 giorni; uno entrato da 5 giorni
    const acc = [
      mk(1, 5, { 4: '2026-09-01', 5: '2026-09-11' }), mk(2, 5, { 4: '2026-09-01', 5: '2026-09-21' }), mk(3, 6, { 4: '2026-09-01', 5: '2026-09-21', 6: '2026-10-01' }),
      mk(4, 7, { 4: '2026-08-01', 5: '2026-08-31', 6: '2026-09-10', 7: '2026-10-01' }, 10000, { cliente_attivo: true }),
      mk(5, 4, { 4: '2026-09-18' }), mk(6, 4, { 4: '2026-12-12' }),
    ];
    const c = A.conversione(acc, { oggi });
    const c45 = c.find((x) => x.da === 4);
    assert.deepEqual([c45.raggiunta, c45.passati, c45.in_corso, c45.fermi, c45.tasso, c45.giorni_mediana, c45.affidabile], [6, 4, 1, 1, 0.8, 20, true]);
    const p = A.probabilita(c);
    assert.equal(p[6].p, 1); assert.equal(p[4].fonte !== 'RIFERIMENTO', true);
    // 5→6: due passati su quattro entrati, i due rimasti sono in corso o fermi secondo la mediana (10 giorni): pochi casi → riferimento
    assert.equal(c.find((x) => x.da === 5).affidabile, false);
    assert.equal(p[5].p, 0.7, 'riferimento 0,70 / 1');
    assert.equal(p[4].p, Math.round(0.8 * 0.7 * 1000) / 1000); assert.equal(p[4].fonte, 'MISTA');
    assert.equal(p[1].p, 0.56, 'tutti e sei hanno superato le fasi 1, 2 e 3: lo storico dà 100% su quei passaggi');
    assert.equal(A.probabilita(A.conversione([], { oggi }))[1].p, 0.1, 'senza storico valgono le probabilità di riferimento');
    const f = A.previsione(acc, { oggi, mesi: 6 });
    assert.equal(f.totale.n, 5, 'il cliente attivo non è pipeline');
    assert.equal(f.per_fase.find((x) => x.fase === 6).pesato, 10000, 'il firmato vale per intero');
    assert.equal(f.per_fase.find((x) => x.fase === 4).pesato, 2 * 5600);
    assert.equal(f.totale.pesato, 10000 + 2 * 7000 + 2 * 5600);
    assert.equal(f.per_mese.length, 6); assert.equal(f.per_mese[0].mese, '2026-12');
    assert.equal(f.per_mese.reduce((t, m) => t + m.n, 0) + f.oltre.n, 4, 'le firme attese riguardano le fasi da 1 a 5');
    assert.ok(f.righe.every((r) => r.fase === 6 || r.firma_attesa >= oggi), 'una firma attesa non è mai nel passato');
    assert.equal(A.previsione([mk(9, 2, { 2: '2026-12-01' }, 0)], { oggi }).totale.senza_valore, 1);
  });
});

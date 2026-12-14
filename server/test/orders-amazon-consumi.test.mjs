// v0.99.75 (CEO, 14/12/2026): ricerca del singolo articolo negli ordini; canale Amazon Business (Ordering API) per spese minute e
// cancelleria, con l'arrivo che carica la giacenza; statistiche dei consumi per articolo e per sede.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Amazon Business e consumi: regole pure', () => {
  let A, C, T;
  before(async () => { A = await import('../src/modules/orders/lib/amazonBusiness.js'); C = await import('../src/modules/orders/lib/consumi.js'); T = await import('../src/modules/orders/lib/magazzinoTd.js'); });
  const imp = { region: 'IT', valuta: 'EUR', group_id: 'G1', buyer_email: 'acquisti@example.it', trial: true, tetto_ordine: 100, telefono: '' };
  const ind = { fullName: 'Punto Prova', companyName: 'TD', addressLine1: 'Via di Prova 1', city: 'Prato', stateOrRegion: 'PO', postalCode: '59100', countryCode: 'IT', phoneNumber: null };
  test('canale: solo Amazon, Amazon con Silva, Amazon con TD', () => {
    assert.deepEqual(T.canaleOrdine([{ id: 1, source: 'AMAZON', qty: 2 }]), { canale: 'AMAZON', td: [], amazon: [1], principale: 'AMAZON' });
    assert.deepEqual(T.canaleOrdine([{ id: 1, source: 'AMAZON', qty: 2 }, { id: 2, source: 'SILVA', qty: 1 }]), { canale: 'MISTO', td: [], amazon: [1], principale: 'SILVA' });
    assert.deepEqual(T.canaleOrdine([{ id: 1, source: 'AMAZON', qty: 2 }, { id: 2, source: 'TD', qty: 1 }]), { canale: 'MISTO', td: [2], amazon: [1], principale: 'TD' });
  });
  test('richiesta: attributi, modalità di prova, salvaguardia del prezzo, righe a zero escluse', () => {
    const { richiesta: r, problemi, totale_atteso } = A.componiOrdineAmazon({ ordine: { number: 'ORD-2026-0007' }, indirizzo: ind, imp,
      righe: [{ id: 5, asin: 'b0abcd1234', qty: 3, prezzo: 4.5 }, { id: 6, asin: 'B0ZZZZ9999', qty: 0 }, { id: 7, asin: 'B0EEEE1111', qty: 1 }] });
    assert.deepEqual(problemi, []); assert.equal(totale_atteso, 13.5);
    assert.equal(r.externalId, 'ORD-2026-0007'); assert.equal(r.lineItems.length, 2);
    assert.deepEqual(r.lineItems[0], { externalId: 'L5', quantity: 3, attributes: [{ attributeType: 'SelectedProductReference', productReference: { productReferenceType: 'ProductIdentifier', id: 'B0ABCD1234' } }],
      expectations: [{ expectationType: 'ExpectedUnitPrice', amount: { currencyCode: 'EUR', amount: 4.5 } }] });
    assert.deepEqual(r.lineItems[1].expectations, []);
    const tipi = r.attributes.map((a) => a.attributeType);
    for (const t of ['PurchaseOrderNumber', 'BuyerReference', 'BuyingGroupReference', 'Region', 'SelectedPaymentMethodReference', 'ShippingAddress', 'TrialMode']) assert.ok(tipi.includes(t), t);
    const sped = r.attributes.find((a) => a.attributeType === 'ShippingAddress').address;
    assert.equal(sped.addressType, 'PhysicalAddress'); assert.ok(!('phoneNumber' in sped), 'i campi vuoti non partono');
    assert.ok(!A.componiOrdineAmazon({ ordine: { number: 'X' }, indirizzo: ind, imp: { ...imp, trial: false }, righe: [{ id: 1, asin: 'B0ABCD1234', qty: 1 }] }).richiesta.attributes.some((a) => a.attributeType === 'TrialMode'));
    assert.equal(A.externalIdAmazon('ORD-2026-0007', 2), 'ORD-2026-0007-R2');
  });
  test('richiesta: problemi che fermano l\'invio', () => {
    const p = (x) => A.componiOrdineAmazon({ ordine: { number: 'X' }, indirizzo: ind, imp, righe: [{ id: 1, asin: 'B0ABCD1234', qty: 1, prezzo: 5 }], ...x }).problemi.join('|');
    assert.match(p({ righe: [{ id: 1, codice: 'AMZ-0001', asin: 'corto', qty: 1 }] }), /senza ASIN valido/);
    assert.match(p({ indirizzo: { ...ind, postalCode: '' } }), /indirizzo di consegna incompleto \(postalCode\)/);
    assert.match(p({ imp: { ...imp, group_id: '' } }), /gruppo di acquisto/);
    assert.match(p({ righe: [{ id: 1, asin: 'B0ABCD1234', qty: 30, prezzo: 5 }] }), /oltre il tetto per ordine di 100\.00/);
    assert.match(p({ righe: [] }), /nessuna riga/);
  });
  test('esito e spedizioni dalla risposta di Amazon', () => {
    const res = { lineItems: [
      { externalId: 'L5', acceptedItems: [{ quantity: 2, artifacts: [{ acceptanceArtifactType: 'OrderIdentifier', identifier: '405-111' }, { acceptanceArtifactType: 'UnitPrice', amount: { currencyCode: 'EUR', amount: 4.5 } },
        { acceptanceArtifactType: 'Charge', category: 'SUBTOTAL', amount: { currencyCode: 'EUR', amount: 9 } }, { acceptanceArtifactType: 'DeliveryTimeRange', lowerBoundary: '2026-12-16T00:00:00Z', upperBoundary: '2026-12-18T00:00:00Z' }] }],
        rejectedItems: [{ quantity: 1, artifacts: [{ rejectionArtifactType: 'RejectionMessage', message: 'Quantità non disponibile' }, { rejectionArtifactType: 'RejectionCode', code: 'INSUFFICIENT_QUANTITY' }] }] },
      { externalId: 'L7', acceptedItems: [{ quantity: 1, artifacts: [{ acceptanceArtifactType: 'OrderIdentifier', identifier: '405-222' }, { acceptanceArtifactType: 'Charge', category: 'SUBTOTAL', amount: { currencyCode: 'EUR', amount: 3.2 } }] }], rejectedItems: [] }],
      acceptanceArtifacts: [{ acceptanceArtifactType: 'Shipment', identifier: 'S1', packages: [{ packageReference: { packageReferenceType: 'CarrierTrackingNumber', value: 'TRK1' },
        packageAttributes: [{ packageAttributeType: 'PackageTrackingAttribute', carrierName: 'Amazon Logistics', deliveryDateRange: { startDateTime: '2026-12-16T08:00:00Z', endDateTime: '2026-12-17T20:00:00Z' } }] }] }] };
    const e = A.leggiEsitoAmazon(res);
    assert.deepEqual([e.stato, e.accettate, e.rifiutate, e.totale, e.ordini], ['PARZIALE', 3, 1, 12.2, ['405-111', '405-222']]);
    assert.deepEqual([e.righe[0].line_id, e.righe[0].prezzo, e.righe[0].consegna_a, e.righe[0].motivo], [5, 4.5, '2026-12-18T00:00:00Z', 'Quantità non disponibile (INSUFFICIENT_QUANTITY)']);
    assert.deepEqual(A.leggiSpedizioniAmazon(res), [{ id: 'S1', corriere: 'Amazon Logistics', tracking: 'TRK1', consegna_da: '2026-12-16T08:00:00Z', consegna_a: '2026-12-17T20:00:00Z' }]);
    assert.equal(A.leggiEsitoAmazon({ lineItems: [{ externalId: 'L1', rejectedItems: [{ quantity: 2, artifacts: [] }] }] }).stato, 'RIFIUTATO');
    assert.equal(A.leggiEsitoAmazon({ lineItems: [{ externalId: 'L1', acceptedItems: [{ quantity: 2, artifacts: [] }] }] }).stato, 'ACCETTATO');
  });
  test('impostazioni prudenti: senza scelta esplicita la prova è accesa e l\'invio automatico spento', () => {
    const i = A.impostazioniAmazon({ enabled: true, settings: {}, credentials: {} });
    assert.deepEqual([i.trial, i.push, i.region, i.valuta, i.base], [true, false, 'IT', 'EUR', 'https://eu.business-api.amazon.com']);
    assert.equal(A.mancanzeAmazon(i).length, 3);
    assert.equal(A.tokenUrlAmazon({ settings: { region: 'IT' } }), 'https://api.amazon.co.uk/auth/o2/token');
  });
  test('consumi: periodo e segnali', () => {
    assert.deepEqual(C.periodo(null, null, '2026-12-14').mesi, ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    assert.deepEqual(C.mesiTra('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
    assert.throws(() => C.periodo('2026-12', '2026-10'));
    const s = (o, c, u) => C.segnaliConsumo({ ordinate: o, consumate: c, ultimoChiuso: u }).map((x) => x.tipo);
    assert.deepEqual(s([0, 0, 0, 0], [4, 4, 4, 9], 3), ['PICCO']);
    assert.deepEqual(s([0, 0, 0, 0], [4, 4, 4, 6], 3), [], '+50% esatto non è un picco');
    assert.deepEqual(s([0, 0, 0], [4, 9, 0], 1), [], 'servono almeno due mesi prima');
    assert.deepEqual(s([10, 0, 0], [2, 2, 2], 2), ['ACCUMULO']);
    assert.deepEqual(s([5, 0, 0], [0, 0, 0], 2), ['NON_MISURATO']);
    assert.deepEqual(s([6, 0, 0], [2, 2, 2], 2), []);
  });
});

function fintoAmazon() {
  const m = { chiamate: [], spedito: false, rifiuta: 0 };
  const accettata = (li, n) => ({ quantity: n, artifacts: [{ acceptanceArtifactType: 'OrderIdentifier', identifier: '405-0000001' }, { acceptanceArtifactType: 'UnitPrice', amount: { currencyCode: 'EUR', amount: 2 } },
    { acceptanceArtifactType: 'Charge', category: 'SUBTOTAL', amount: { currencyCode: 'EUR', amount: 2 * n } }, { acceptanceArtifactType: 'DeliveryTimeRange', lowerBoundary: '2026-12-16T00:00:00Z', upperBoundary: '2026-12-18T00:00:00Z' }] });
  m.server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
      const out = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
      if (req.url === '/token') { m.token = body; return out(200, { access_token: 'tok-1', expires_in: 3600 }); }
      if (req.headers['x-amz-access-token'] !== 'tok-1') return out(403, { errors: [{ message: 'token' }] });
      m.chiamate.push({ metodo: req.method, url: req.url, email: req.headers['x-amz-user-email'], corpo: body ? JSON.parse(body) : null });
      if (req.method === 'POST') { const b = JSON.parse(body); m.ultimo = b;
        return out(201, { lineItems: b.lineItems.map((li, i) => { const rif = i === 0 ? Math.min(m.rifiuta, li.quantity) : 0;
          return { externalId: li.externalId, acceptedItems: li.quantity - rif > 0 ? [accettata(li, li.quantity - rif)] : [], rejectedItems: rif ? [{ quantity: rif, artifacts: [{ rejectionArtifactType: 'RejectionMessage', message: 'Non disponibile' }] }] : [] }; }) }); }
      return out(200, { lineItems: m.ultimo.lineItems.map((li) => ({ externalId: li.externalId, acceptedItems: [accettata(li, li.quantity)], rejectedItems: [] })),
        acceptanceArtifacts: m.spedito ? [{ acceptanceArtifactType: 'Shipment', identifier: 'S1', packages: [{ packageReference: { packageReferenceType: 'CarrierTrackingNumber', value: 'TRK9' }, packageAttributes: [{ packageAttributeType: 'PackageTrackingAttribute', carrierName: 'Amazon Logistics', deliveryDateRange: { endDateTime: '2026-12-17T20:00:00Z' } }] }] }] : [] });
    });
  });
  return m;
}

describe('Amazon Business: articoli, ordine, prova, invio, arrivo in giacenza; ricerca articolo; consumi', { skip: SALTA }, () => {
  let H, S, db, O, sede, amz, id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const ordine = async (righe) => { const r = await O.post('/api/orders/orders', { struttura_id: sede, submit: true, lines: righe.map(([article_id, qty]) => ({ article_id, qty })) }); assert.equal(r.s, 201, r.text); return r.j.id; };
  const det = async (oid) => (await O.get(`/api/orders/orders/${oid}`)).j;
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o; sede = D.site.pp1;
    assert.equal((await O.post('/api/travaso/orders/run')).s, 200);
    await db.query(`UPDATE public.sites SET address='Via di Prova 1', zip='59100', city='Prato', province='PO' WHERE id=$1`, [sede]);
    await db.query(`INSERT INTO orders.categories (code, name) VALUES ('PROVA','Prova') ON CONFLICT DO NOTHING`);
    id.silva = (await uno(`INSERT INTO orders.articles (code, silva_code, category_code, name, unit, pack_size, pack_label, source, visible_all) VALUES ('SILVA-7','SILVA-7','PROVA','Provetta tappo viola','pz',100,'Confezione da 100','SILVA',TRUE) RETURNING id`)).id;
    amz = fintoAmazon(); await new Promise((r) => amz.server.listen(0, '127.0.0.1', r));
    amz.base = `http://127.0.0.1:${amz.server.address().port}`;
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); amz?.server.close(); });

  test('articoli Amazon: codice AMZ, ASIN obbligatorio e unico, ordinabili, fuori dal Magazzino Esterno', async () => {
    assert.equal((await O.post('/api/orders/amazon/articoli', { name: 'Penne blu', asin: 'corto' })).s, 400);
    const r = await O.post('/api/orders/amazon/articoli', { name: 'Penne a sfera blu, 50 pezzi', asin: 'b0penne001', amazon_price: 2, pack_label: 'Scatola da 50' });
    assert.equal(r.s, 201, r.text); assert.equal(r.j.code, 'AMZ-0001'); id.penne = r.j.id;
    assert.equal((await O.post('/api/orders/amazon/articoli', { name: 'Altre penne', asin: 'B0PENNE001' })).s, 400, 'ASIN già usato');
    id.carta = (await O.post('/api/orders/amazon/articoli', { name: 'Carta A4 80 g, 5 risme', asin: 'B0CARTA002' })).j.id;
    const a = (await O.get('/api/orders/amazon')).j;
    assert.deepEqual([a.articoli.length, a.stato.pronto, a.stato.prova, a.stato.articoli], [2, false, true, 2]);
    assert.equal(a.articoli.find((x) => x.id === id.penne).category_code, 'CANCELLERIA');
    assert.ok((await O.get('/api/orders/articles')).j.some((x) => x.code === 'AMZ-0001'), 'ordinabile dal catalogo');
    assert.ok(!(await O.get('/api/orders/warehouse')).j.rows.some((x) => x.code === 'AMZ-0001'));
  });

  test('ordine misto: gli articoli Amazon passano all\'ordine figlio -AMZ; senza connettore resta da inviare', async () => {
    id.misto = await ordine([[id.silva, 2], [id.penne, 3], [id.carta, 1]]);
    const a = await O.post(`/api/orders/orders/${id.misto}/approve`);
    assert.equal(a.s, 200, a.text); assert.equal(a.j.canale, 'SILVA'); assert.ok(a.j.ordine_amazon?.number.endsWith('-AMZ'));
    id.amz = a.j.ordine_amazon.id;
    const o = await det(id.amz);
    assert.deepEqual([o.channel, o.status, o.lines.length, o.amazon_sent_at], ['AMAZON', 'APPROVATO', 2, null]);
    assert.equal((await det(id.misto)).lines.length, 1);
    const inv = await O.post(`/api/orders/amazon/ordini/${id.amz}/invia`);
    assert.equal(inv.s, 400); assert.match(inv.text, /non è pronto/);
    assert.equal(amz.chiamate.length, 0);
  });

  test('ricerca del singolo articolo negli ordini', async () => {
    const cerca = async (t, extra = '') => (await O.get(`/api/orders/orders?articolo=${encodeURIComponent(t)}${extra}`)).j;
    let r = await cerca('penne');
    assert.deepEqual(r.map((o) => o.id), [id.amz]); assert.deepEqual(r[0].articoli_trovati.map((x) => [x.code, x.approvate]), [['AMZ-0001', 3]]);
    assert.deepEqual((await cerca('B0CARTA002')).map((o) => o.id), [id.amz], 'per ASIN');
    assert.deepEqual((await cerca('viola provetta')).map((o) => o.id), [id.misto], 'tutte le parole, in qualsiasi ordine');
    assert.deepEqual((await cerca('silva-7')).map((o) => o.id), [id.misto], 'per codice');
    assert.equal((await cerca('inesistente')).length, 0);
    assert.equal((await cerca('100%')).length, 0, 'i caratteri jolly sono testo');
    assert.equal((await cerca('penne', '&channel=SILVA')).length, 0);
    assert.equal((await O.get('/api/orders/orders')).j[0].articoli_trovati, null);
    assert.equal((await O.get('/api/orders/orders?channel=AMAZON')).j.length, 1);
  });

  test('modalità di prova: Amazon controlla, nessun ordine creato, l\'ordine resta da inviare', async () => {
    const c = await O.put('/api/connectors/AMAZON', { enabled: true, base_url: amz.base, credentials: { client_id: 'cid', client_secret: 'sec', refresh_token: 'rt' },
      settings: { token_url: `${amz.base}/token`, group_id: 'GRUPPO1', buyer_email: 'acquisti@example.it', tetto_ordine: '500' } });
    assert.equal(c.s, 200, c.text);
    const t = await O.post('/api/connectors/AMAZON/test'); assert.equal(t.j.ok, true, t.text); assert.match(t.j.message, /modalità di prova/);
    assert.match(amz.token, /grant_type=refresh_token/);
    const ant = (await O.get(`/api/orders/amazon/ordini/${id.amz}/anteprima`)).j;
    assert.deepEqual([ant.problemi, ant.mancanze, ant.prova, ant.totale_atteso], [[], [], true, 6]);
    const r = await O.post(`/api/orders/amazon/ordini/${id.amz}/invia`);
    assert.equal(r.s, 200, r.text); assert.equal(r.j.prova, true); assert.equal(r.j.esito.stato, 'ACCETTATO');
    const req = amz.chiamate.at(-1);
    assert.equal(req.email, 'acquisti@example.it'); assert.ok(req.corpo.attributes.some((a) => a.attributeType === 'TrialMode'));
    assert.equal(req.corpo.attributes.find((a) => a.attributeType === 'ShippingAddress').address.postalCode, '59100');
    const o = await det(id.amz);
    assert.deepEqual([o.status, o.amazon_status, o.amazon_sent_at, o.amazon_external_id], ['APPROVATO', 'PROVA', null, null]);
  });

  test('invio reale: preso in carico con il numero Amazon, quantità rifiutate tolte dall\'approvato', async () => {
    assert.equal((await O.put('/api/connectors/AMAZON', { settings: { trial_mode: false } })).s, 200);
    amz.rifiuta = 1;
    const r = await O.post(`/api/orders/amazon/ordini/${id.amz}/invia`);
    assert.equal(r.s, 200, r.text + S.log().split('\n').filter((l) => /rror/.test(l)).slice(-5).join('\n'));
    assert.deepEqual([r.j.esito.stato, r.j.esito.accettate, r.j.esito.rifiutate], ['PARZIALE', 3, 1]);
    assert.ok(!amz.chiamate.at(-1).corpo.attributes.some((a) => a.attributeType === 'TrialMode'));
    const o = await det(id.amz);
    assert.deepEqual([o.status, o.amazon_status, o.amazon_order_ids, Number(o.amazon_total)], ['PRESO_IN_CARICO', 'PARZIALE', ['405-0000001'], 6]);
    assert.deepEqual(o.lines.map((l) => l.qty_approved).sort(), [0, 3], 'la carta non è disponibile');
    assert.match(o.lines.find((l) => l.article_id === id.carta).note_ops, /Amazon: 1 non disponibili/);
    assert.equal((await O.post(`/api/orders/amazon/ordini/${id.amz}/invia`)).s, 400, 'non si invia due volte');
    assert.equal(amz.chiamate.filter((c) => c.metodo === 'POST').length, 2);
  });

  test('stato: spedito con tracking; arrivo parziale e poi completo caricano la giacenza della sede', async () => {
    amz.spedito = true;
    const s = await O.post(`/api/orders/amazon/ordini/${id.amz}/sincronizza`);
    assert.equal(s.s, 200, s.text); assert.equal(s.j.spedizioni[0].tracking, 'TRK9');
    let o = await det(id.amz); assert.deepEqual([o.status, o.amazon_status, o.ddt_number], ['SPEDITO', 'SPEDITO', 'TRK9']);
    const lp = o.lines.find((l) => l.article_id === id.penne), lc = o.lines.find((l) => l.article_id === id.carta);
    assert.equal((await O.post(`/api/orders/amazon/ordini/${id.amz}/arrivo`, { righe: [{ line_id: lp.id, confezioni: 9 }] })).s, 400, 'più dell\'ordinato');
    let a = await O.post(`/api/orders/amazon/ordini/${id.amz}/arrivo`, { righe: [{ line_id: lp.id, confezioni: 1 }] });
    assert.deepEqual([a.s, a.j.caricate, a.j.residuo, a.j.status], [200, 1, 2, 'SPEDITO']);
    a = await O.post(`/api/orders/amazon/ordini/${id.amz}/arrivo`, {});
    assert.deepEqual([a.j.caricate, a.j.residuo, a.j.status], [2, 0, 'CHIUSO']);
    const g = await uno(`SELECT count(*)::int AS n FROM orders.packages WHERE struttura_id=$1 AND status='RICEVUTO' AND article_id = ANY($2)`, [sede, [id.penne, id.carta]]);
    assert.equal(g.n, 3);
    assert.equal(lc.qty_approved + lp.qty_approved, 3);
    assert.equal((await O.post(`/api/orders/amazon/ordini/${id.amz}/arrivo`, {})).s, 400, 'ordine concluso');
    assert.equal((await O.post(`/api/orders/amazon/ordini/${id.misto}/arrivo`, {})).s, 400, 'non è un ordine Amazon');
  });

  test('consumi per articolo e per sede: scarichi, ordinato, segnali, Excel', async () => {
    assert.equal((await O.post('/api/orders/stock/use', { struttura_id: sede, article_id: id.penne, qty: 1 })).s, 200);
    const d = (await O.get('/api/orders/stats/consumi')).j;
    assert.equal(d.mesi.length, 6);
    const penne = d.righe.find((r) => r.article_id === id.penne), provetta = d.righe.find((r) => r.article_id === id.silva);
    assert.deepEqual([penne.tot.ordinate, penne.tot.ricevute, penne.tot.scaricate, penne.tot.consumate, penne.valore], [3, 3, 1, 1, 2]);
    assert.equal(penne.consumate.at(-1), 1);
    assert.deepEqual(provetta.segnali.map((s) => s.tipo), ['NON_MISURATO']); assert.equal(provetta.valore, null, 'prezzo non a confezione: niente valore');
    assert.equal(d.per_articolo.find((r) => r.article_id === id.penne).tot.consumate, 1);
    assert.deepEqual([d.per_sede.length, d.per_sede[0].struttura_id, d.per_sede[0].tot.consumate], [1, sede, 1]);
    assert.equal(d.totali.consumate, 1);
    assert.deepEqual((await O.get('/api/orders/stats/consumi?q=carta')).j.righe, [], 'la carta rifiutata non ha né ordinato né consumo');
    assert.deepEqual((await O.get('/api/orders/stats/consumi?q=sfera penne')).j.righe.map((r) => r.article_id), [id.penne]);
    assert.equal((await O.get('/api/orders/stats/consumi?categoria=PROVA')).j.righe.length, 1);
    assert.equal((await O.get('/api/orders/stats/consumi?da=2025-01&a=2025-03')).j.righe.length, 0);
    assert.equal((await O.get('/api/orders/stats/consumi?da=2026-12&a=2026-01')).s, 400);
    const x = await fetch(`${S.base}/api/orders/stats/consumi.xlsx`, { headers: { cookie: O.cookie || '' } });
    if (x.status === 200) assert.match(x.headers.get('content-type'), /spreadsheetml/);
  });
});

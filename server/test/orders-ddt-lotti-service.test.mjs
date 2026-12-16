// v0.99.83 (CEO, 16/12/2026) · Magazzino TD: lotto e scadenza sulla giacenza iniziale; l'uscita scala i lotti per scadenza ed emette il
// DDT numerato, in PDF, trasmesso al vettore con ritiro e consegna; il cliente Service non tiene giacenza: consegnato = consumato, chiuso.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Magazzino TD: regola pura dei lotti', () => {
  test('esce prima il lotto che scade prima; ciò che avanza esce senza lotto', async () => {
    const T = await import('../src/modules/orders/lib/magazzinoTd.js');
    assert.deepEqual(T.dividiPerLotto(5, [{ lot: 'A', expiry: '2027-01-31', qty: 3 }, { lot: 'B', expiry: '2027-06-30', qty: 10 }]), [{ lot: 'A', expiry: '2027-01-31', qty: 3 }, { lot: 'B', expiry: '2027-06-30', qty: 2 }]);
    assert.deepEqual(T.dividiPerLotto(4, [{ lot: 'A', expiry: null, qty: 1 }]), [{ lot: 'A', expiry: null, qty: 1 }, { lot: null, expiry: null, qty: 3 }]);
    assert.deepEqual(T.dividiPerLotto(2, []), [{ lot: null, expiry: null, qty: 2 }]);
  });
});

describe('Magazzino TD: lotti, DDT al vettore, cliente Service senza giacenza', { skip: SALTA }, () => {
  let H, S, db, O, D, id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const tutti = async (sql, p = []) => (await db.query(sql, p)).rows;
  const ordine = async (struttura, righe) => {
    const r = await O.post('/api/orders/orders', { struttura_id: struttura, submit: true, lines: righe.map(([article_id, qty]) => ({ article_id, qty })) });
    assert.equal(r.s, 201, r.text);
    const a = await O.post(`/api/orders/orders/${r.j.id}/approve`); assert.equal(a.s, 200, a.text);
    return r.j.id;
  };
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    D = await H.datiProva(S.base); O = D.o;
    assert.equal((await O.post('/api/travaso/orders/run')).s, 200);
    await db.query(`INSERT INTO orders.categories (code, name) VALUES ('PROVA','Prova') ON CONFLICT DO NOTHING`);
    id.lab = (await uno(`INSERT INTO public.sites (code, name, kind, address, zip, city, province, organization_id) VALUES ('T-LAB','Laboratorio Test','LABORATORIO','Via del Laboratorio 9','50019','Sesto Fiorentino','FI',$1) RETURNING id`, [D.org.td])).id;
    await db.query(`UPDATE public.sites SET address='Via del Service 3', zip='50100', city='Firenze', province='FI' WHERE id=$1`, [D.site.sv1]);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('articolo nuovo: la giacenza iniziale porta lotto e scadenza; la pagina mostra i lotti in giacenza', async () => {
    assert.equal((await O.post('/api/orders/td/articoli', { name: 'Senza giacenza', unit: 'kit', pack_size: 1, pack_label: 'Kit', lot: 'X1' })).s, 400, 'lotto senza confezioni');
    const r = await O.post('/api/orders/td/articoli', { name: 'Kit paternità', unit: 'kit', pack_size: 1, pack_label: 'Kit singolo', giacenza_iniziale: 4, lot: 'KP-001', expiry: '2027-03-31', visible_all: true });
    assert.equal(r.s, 201, r.text); id.kit = r.j.id;
    assert.equal((await O.post('/api/orders/td/movimenti', { article_id: id.kit, kind: 'CARICO', qty: 6, lot: 'KP-002', expiry: '2027-09-30' })).s, 201);
    assert.equal((await O.post('/api/orders/td/movimenti', { article_id: id.kit, kind: 'CARICO', qty: 2 })).s, 201);
    const a = (await O.get('/api/orders/td')).j.articoli.find((x) => x.id === id.kit);
    assert.equal(a.giacenza, 12);
    assert.deepEqual(a.lotti, [{ lot: 'KP-001', expiry: '2027-03-31', qty: 4 }, { lot: 'KP-002', expiry: '2027-09-30', qty: 6 }]);
    const m = await uno(`SELECT lot, expiry::text AS expiry, note FROM orders.td_stock_movements WHERE article_id=$1 ORDER BY id LIMIT 1`, [id.kit]);
    assert.deepEqual(m, { lot: 'KP-001', expiry: '2027-03-31', note: 'Giacenza iniziale' });
  });

  test('uscita verso una sede: lotti scalati per scadenza, DDT numerato con ritiro e consegna, PDF, trasmissione al vettore', async () => {
    id.o1 = await ordine(D.site.pp1, [[id.kit, 5]]);
    const t = await O.get(`/api/orders/td/ordini/${id.o1}/trasporto`);
    assert.equal(t.s, 200, t.text);
    assert.deepEqual([t.j.pickup.name, t.j.pickup.city, t.j.destination.name, t.j.carrier], ['Laboratorio Test', 'Sesto Fiorentino', 'Punto Prelievi Test', 'Silva']);
    assert.match(t.j.causale, /Trasferimento/);
    // senza email del vettore il DDT nasce lo stesso e resta da trasmettere
    const u = await O.post(`/api/orders/td/ordini/${id.o1}/uscita`, { trasporto: { colli: 2, note: 'Ritiro entro le 12' } });
    assert.equal(u.s, 200, u.text);
    const anno = new Date().getFullYear();
    assert.deepEqual([u.j.status, u.j.confezioni, u.j.ddt.number, u.j.ddt.vettore], ['SPEDITO', 5, `TD 0001/${anno}`, 'FALLITA']);
    assert.match(u.j.ddt.vettore_errore, /Email del vettore non impostata/);
    const mov = await tutti(`SELECT qty, lot, expiry::text AS expiry FROM orders.td_stock_movements WHERE order_id=$1 ORDER BY id`, [id.o1]);
    assert.deepEqual(mov, [{ qty: -4, lot: 'KP-001', expiry: '2027-03-31' }, { qty: -1, lot: 'KP-002', expiry: '2027-09-30' }]);
    const d = await uno(`SELECT number, colli, note, causale, carrier, lines, pickup, destination, recipient, pdf IS NOT NULL AS pdf, carrier_email_status FROM orders.ddt WHERE order_id=$1`, [id.o1]);
    assert.deepEqual([d.colli, d.note, d.carrier, d.pdf, d.carrier_email_status], [2, 'Ritiro entro le 12', 'Silva', true, 'FALLITA']);
    assert.deepEqual(d.lines.map((l) => [l.name, l.qty, l.lots.map((x) => [x.lot, x.qty])]), [['Kit paternità', 5, [['KP-001', 4], ['KP-002', 1]]]]);
    assert.equal(d.pickup.address, 'Via del Laboratorio 9'); assert.equal(d.destination.address, 'Via di Prova 1');
    assert.equal((await uno('SELECT ddt_number FROM orders.orders WHERE id=$1', [id.o1])).ddt_number, d.number);
    const pdf = await fetch(`${S.base}/api/orders/td/ddt/${u.j.ddt.id}/pdf`, { headers: { cookie: O.cookie || '' } }).catch(() => null);
    const bytes = await uno('SELECT substring(pdf from 1 for 5) AS h, length(pdf) AS n FROM orders.ddt WHERE id=$1', [u.j.ddt.id]);
    assert.equal(bytes.h.toString('latin1'), '%PDF-'); assert.ok(bytes.n > 5000); void pdf;
    // con l'email del vettore la trasmissione parte: oggetto con ritiro e consegna, DDT in allegato
    assert.equal((await O.put('/api/connectors/SILVA', { enabled: true, settings: { order_email: 'ritiri@vettore.invalid' } })).s, 200);
    const again = await O.post(`/api/orders/td/ddt/${u.j.ddt.id}/vettore`);
    assert.equal(again.s, 200, again.text); assert.equal(again.j.to, 'ritiri@vettore.invalid');
    const mail = await uno(`SELECT to_addr, subject, body, attachment_name, status FROM orders.email_log WHERE kind='DDT_VETTORE' ORDER BY id DESC LIMIT 1`);
    assert.equal(mail.to_addr, 'ritiri@vettore.invalid');
    assert.match(mail.subject, /Ritiro e consegna · DDT TD 0001\/\d{4} · da Laboratorio Test a Punto Prelievi Test/);
    assert.match(mail.body, /RITIRO presso: Laboratorio Test, Via del Laboratorio 9/); assert.match(mail.body, /CONSEGNA a: Punto Prelievi Test, Via di Prova 1/); assert.match(mail.body, /5 × Kit paternità/);
    assert.match(mail.attachment_name, /^DDT_TD_0001_\d{4}\.pdf$/);
    const el = (await O.get('/api/orders/td/ddt')).j;
    assert.deepEqual([el.length, el[0].number, el[0].confezioni, el[0].colli], [1, d.number, 5, 2]);
    // la consegna alla sede porta lotto e scadenza sulle confezioni da caricare
    assert.equal((await O.post(`/api/orders/orders/${id.o1}/delivered`, {})).s, 200);
    const pk = await tutti(`SELECT lot, count(*)::int AS n, min(status) AS st FROM orders.packages WHERE order_id=$1 GROUP BY lot ORDER BY lot`, [id.o1]);
    assert.deepEqual(pk, [{ lot: 'KP-001', n: 4, st: 'ATTESO' }, { lot: 'KP-002', n: 1, st: 'ATTESO' }]);
    assert.equal((await uno('SELECT status FROM orders.orders WHERE id=$1', [id.o1])).status, 'CONSEGNATO', 'la sede TD deve ancora caricare');
  });

  test('cliente Service: nessuna giacenza. Alla consegna il processo è chiuso, il materiale è consumato, il secondo DDT prosegue la numerazione', async () => {
    id.o2 = await ordine(-D.org.c1, [[id.kit, 3]]);
    const t = (await O.get(`/api/orders/td/ordini/${id.o2}/trasporto`)).j;
    assert.match(t.causale, /service/); assert.equal(t.destination.address, 'Via del Service 3');
    const u = await O.post(`/api/orders/td/ordini/${id.o2}/uscita`, {});
    assert.equal(u.s, 200, u.text); assert.match(u.j.ddt.number, /^TD 0002\//); assert.equal(u.j.ddt.vettore, 'NON_CONFIGURATA', 'in prova la posta non è configurata: il tentativo verso il vettore è registrato');
    const d = await O.post(`/api/orders/orders/${id.o2}/delivered`, {});
    assert.equal(d.s, 200, d.text); assert.equal(d.j.status, 'CHIUSO');
    const o = await uno('SELECT status, closed_at IS NOT NULL AS chiuso FROM orders.orders WHERE id=$1', [id.o2]);
    assert.deepEqual(o, { status: 'CHIUSO', chiuso: true });
    const pk = await tutti(`SELECT status, count(*)::int AS n FROM orders.packages WHERE order_id=$1 GROUP BY status`, [id.o2]);
    assert.deepEqual(pk, [{ status: 'IN_USO', n: 3 }], 'niente da caricare, niente in giacenza');
    const reg = await uno(`SELECT coalesce(sum(qty),0)::int AS saldo, count(*)::int AS righe FROM orders.stock_ledger WHERE order_id=$1 AND fonte='SEDE'`, [id.o2]);
    assert.deepEqual(reg, { saldo: 0, righe: 6 }, 'registro unico: entrata e consumo, saldo zero');
    assert.equal((await uno('SELECT sum(qty_received)::int AS n FROM orders.order_lines WHERE order_id=$1', [id.o2])).n, 3);
  });
});

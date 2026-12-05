// v0.99.62 (CEO, 05/12/2026): ordine mensile del laboratorio. Conta del Magazzino Laboratorio, consumo, scorta obiettivo
// (consumo medio x 1,5), quantità da ordinare, approvazione del COO, XLSX e PDF a Procurement e Finance.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import pg from 'pg';
import { avviaSuite, client, entra, OWNER, SALTA } from './helpers/suiteTest.mjs';

test('regola di calcolo: consumo a 30 giorni, media con i mesi precedenti, obiettivo x 1,5, da ordinare', async () => {
  const { calcolaRiga } = await import('../src/modules/orders/lib/ordineLab.js');
  assert.deepEqual(calcolaRiga({ uscite: 10, giorni: 30, giacenza: 4 }), { consumo: 10, media: 10, mesi: 1, obiettivo: 15, da_ordinare: 11 });
  assert.deepEqual(calcolaRiga({ uscite: 10, giorni: 15, giacenza: 0 }), { consumo: 20, media: 20, mesi: 1, obiettivo: 30, da_ordinare: 30 }, 'periodo di 15 giorni riportato al mese');
  assert.deepEqual(calcolaRiga({ uscite: 6, giorni: 30, precedenti: [12, 9, 100], giacenza: 20 }), { consumo: 6, media: 9, mesi: 3, obiettivo: 14, da_ordinare: 0 }, 'media su tre mesi al massimo; scorta sufficiente');
  assert.equal(calcolaRiga({ uscite: -3, giorni: 30, giacenza: 0 }).consumo, 0, 'merce ritrovata non è consumo negativo');
  assert.equal(calcolaRiga({ uscite: 1, giorni: 30, giacenza: 0 }).obiettivo, 2, '1,5 arrotondato per eccesso');
});

describe('Ordine mensile del laboratorio', { skip: SALTA }, () => {
  let S, o, db; const id = {};
  const must = (r, cosa) => { assert.ok(r.s < 300, `${cosa}: ${r.s} ${r.text || JSON.stringify(r.j)}`); return r.j; };
  before(async () => {
    S = await avviaSuite(); o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale); must(await o.post('/api/travaso/orders/run'), 'avvio');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const art = async (cod, nome, forn, prezzo, iniziale) => { const a = (await db.query(`INSERT INTO orders.articles (code, category_code, name, unit, pack_size, pack_label, source, lab_section, supplier, supplier_code, unit_price, active) VALUES ($1,'LABORATORIO',$2,'pz',1,'confezione','LAB','COLD',$3,$1,$4,true) RETURNING id`, [cod, nome, forn, prezzo])).rows[0].id;
      if (iniziale) await db.query(`INSERT INTO orders.lab_stock_movements (article_id, kind, qty, unit_price, movement_date) VALUES ($1,'INIZIALE',$2,$3,'2026-11-30')`, [a, iniziale, prezzo]); return a; };
    id.a = await art('LAB-A', 'Reagente A', 'Abbott', 100, 20); id.b = await art('LAB-B', 'Reagente B', 'Abbott', 50, 10); id.c = await art('LAB-C', 'Terreno C', 'bioMérieux', null, 6); id.d = await art('LAB-D', 'Fermo D', null, 10, 0);
    await db.query(`INSERT INTO orders.lab_stock_movements (article_id, kind, qty, unit_price, movement_date) VALUES ($1,'SCARICO',-4,100,'2026-12-10')`, [id.a]);
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('conta di dicembre: rettifiche, consumo dal 30/11, obiettivo e proposta', async () => {
    const c = must(await o.get('/api/orders/lab-ordine/conta?mese=2026-12'), 'conta');
    assert.equal(c.periodo_da, '2026-11-30'); assert.equal(c.articoli.find((x) => x.id === id.a).giacenza, 16);
    // A: a sistema 16, contate 8 (30 giorni: uscite 4 + 8 = 12); B: confermata; C: contate 0 (uscite 6); D: fermo a zero
    const r = must(await o.post('/api/orders/lab-ordine/conta', { month: '2026-12', count_date: '2026-12-30', righe: [{ article_id: id.a, qty: 8 }, { article_id: id.c, qty: 0 }] }), 'conferma'); id.o = r.id;
    assert.deepEqual([r.rettifiche, r.giorni, r.periodo_da], [2, 30, '2026-11-30']);
    const x = must(await o.get(`/api/orders/lab-ordine/${id.o}`), 'ordine'); const L = Object.fromEntries(x.righe.map((l) => [l.supplier_code, l]));
    assert.deepEqual([L['LAB-A'].stock_before, L['LAB-A'].stock, L['LAB-A'].consumption, L['LAB-A'].target, L['LAB-A'].qty], [16, 8, 12, 18, 10]);
    assert.deepEqual([L['LAB-B'].stock, L['LAB-B'].consumption, L['LAB-B'].target, L['LAB-B'].qty], [10, 0, 0, 0], 'nessun consumo: nessun ordine');
    assert.deepEqual([L['LAB-C'].stock, L['LAB-C'].consumption, L['LAB-C'].target, L['LAB-C'].qty, L['LAB-C'].importo], [0, 6, 9, 9, null]);
    assert.equal(L['LAB-D'], undefined, 'articolo fermo e senza scorta: fuori dal prospetto');
    assert.deepEqual(x.totali, { articoli: 2, confezioni: 19, importo: 1000, senza_prezzo: 1, fornitori: 2 });
    assert.equal(must(await o.get('/api/orders/lab'), 'magazzino').articoli.find((a) => a.id === id.a).giacenza, 8, 'la giacenza del magazzino è quella contata');
    assert.equal((await o.post('/api/orders/lab-ordine/conta', { month: '2026-12', count_date: '2026-12-31', righe: [] })).s, 400, 'una sola giacenza per mese');
    assert.equal(must(await o.get('/api/orders/badges'), 'contatori').ordine_lab, 1);
  });

  test('il COO corregge e approva: XLSX e PDF su carta intestata, email a Procurement e Finance; poi non si modifica', async () => {
    const x = must(await o.get(`/api/orders/lab-ordine/${id.o}`), 'ordine'); const la = x.righe.find((l) => l.supplier_code === 'LAB-A');
    assert.equal(must(await o.put(`/api/orders/lab-ordine/${id.o}/righe/${la.id}`, { qty: 12 }), 'correzione').totali.confezioni, 21);
    for (const est of ['xlsx', 'pdf']) { const f = await fetch(`${S.base}/api/orders/lab-ordine/${id.o}/ordine.${est}`, { headers: { cookie: o.cookie } }); assert.equal(f.status, 200); const b = Buffer.from(await f.arrayBuffer());
      if (est === 'pdf') assert.equal(b.subarray(0, 5).toString(), '%PDF-');
      else { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(b); const t = []; wb.worksheets[0].eachRow((r) => t.push(r.values.slice(1).join('|'))); assert.ok(t.some((l) => l.startsWith('Abbott|LAB-A|Reagente A|Cold Room|confezione|8|12|18|12|100|1200')), t.join('\n')); assert.ok(t.some((l) => l.startsWith('Totale|'))); assert.equal(wb.worksheets[1].name, 'Prospetto completo'); } }
    const ap = must(await o.post(`/api/orders/lab-ordine/${id.o}/approva`, {}), 'approvazione');
    assert.equal(ap.ordine.status, 'APPROVATO'); assert.ok(ap.ordine.approved_by_name); assert.match(ap.destinatari, /acquisti@toscanadiagnostica\.it, amministrazione@toscanadiagnostica\.it/);
    const mail = (await db.query(`SELECT to_addr, subject, attachment_name FROM orders.email_log WHERE kind='ORDINE_LAB' ORDER BY id DESC LIMIT 1`)).rows[0];
    assert.match(mail.subject, /Ordine mensile del laboratorio · dicembre 2026 · approvato/); assert.match(mail.attachment_name, /\.xlsx, .*\.pdf/);
    assert.equal((await o.put(`/api/orders/lab-ordine/${id.o}/righe/${la.id}`, { qty: 1 })).s, 400); assert.equal((await o.post(`/api/orders/lab-ordine/${id.o}/annulla`, {})).s, 400); assert.equal((await o.post(`/api/orders/lab-ordine/${id.o}/approva`, {})).s, 400);
    assert.equal(must(await o.get('/api/orders/badges'), 'contatori').ordine_lab, 0);
  });

  test('gennaio: la media usa anche dicembre; un ordine da approvare si annulla e la giacenza torna quella di prima', async () => {
    await db.query(`INSERT INTO orders.lab_stock_movements (article_id, kind, qty, unit_price, movement_date) VALUES ($1,'CARICO',12,100,'2027-01-05')`, [id.a]);   // arrivo dell'ordine: non è consumo
    const r = must(await o.post('/api/orders/lab-ordine/conta', { month: '2027-01', count_date: '2027-01-29', righe: [{ article_id: id.a, qty: 14 }] }), 'gennaio');
    const L = must(await o.get(`/api/orders/lab-ordine/${r.id}`), 'ordine').righe.find((l) => l.supplier_code === 'LAB-A');
    assert.deepEqual([L.stock_before, L.stock, L.consumption, L.avg_consumption, L.months_used, L.target, L.qty], [20, 14, 6, 9, 2, 14, 0], 'consumo 6 in 30 giorni, media (6 + 12) / 2 = 9, obiettivo 14, giacenza 14: niente da ordinare');
    must(await o.post(`/api/orders/lab-ordine/${r.id}/annulla`, {}), 'annulla');
    assert.equal(must(await o.get('/api/orders/lab'), 'magazzino').articoli.find((a) => a.id === id.a).giacenza, 20);
    assert.equal(must(await o.get('/api/orders/lab-ordine/conta?mese=2027-01'), 'conta').esistente, null, 'il mese si può ricontare');
  });

  test('chi non è del laboratorio, di Operations o approvatore non entra; un utente Procurement conta ma non approva', async () => {
    const bcrypt = (await import('bcryptjs')).default; const PW = 'Ordine-Lab-2026x!';
    const utente = async (email, profilo) => { const u = (await db.query(`INSERT INTO public.users (email, full_name, first_name, last_name, level, status, auth_provider, password_hash, must_change_password) VALUES ($1,'Utente Prova','Ugo','Prova','USER','ACTIVE','LOCAL',$2,false) RETURNING id`, [email, await bcrypt.hash(PW, 4)])).rows[0].id;
      await db.query(`INSERT INTO public.grants (user_id, module_key, profile) VALUES ($1,'orders',$2)`, [u, profilo]);
      const c = client(S.base); const r = await c.post('/api/auth/login', { email, password: PW }); if (r.s >= 300) throw new Error(`login ${email}: ${r.s}`); const da = (await c.get('/api/auth/me')).j?.user?.consensi_da_accettare || []; if (da.length) await c.post('/api/consensi/accetta', { documenti: da }); return c; };
    const p = await utente('procurement.test@toscanadiagnostica.it', 'PROCUREMENT');
    const el = must(await p.get('/api/orders/lab-ordine'), 'elenco'); assert.deepEqual([el.conta, el.approva], [true, false]);
    assert.equal(must(await o.get('/api/orders/lab-ordine'), 'impostazioni').impostazioni.approvatori, 'valentina.zezza@toscanadiagnostica.it', 'v0.99.63: approva il COO indicato dal CEO');
    const r = must(await p.post('/api/orders/lab-ordine/conta', { month: '2027-01', count_date: '2027-01-29', righe: [] }), 'conta di Procurement');
    assert.equal((await p.post(`/api/orders/lab-ordine/${r.id}/approva`, {})).s, 403, 'approva solo il COO');
    must(await o.put('/api/orders/lab-ordine/impostazioni', { destinatari: 'acquisti@toscanadiagnostica.it', approvatori: 'procurement.test@toscanadiagnostica.it', fattore: 1.5 }), 'impostazioni');
    assert.equal(must(await p.post(`/api/orders/lab-ordine/${r.id}/approva`, {}), 'approva da elenco').ordine.status, 'APPROVATO');
    assert.equal((await p.put('/api/orders/lab-ordine/impostazioni', { destinatari: 'x@y.it', approvatori: '', fattore: 2 })).s, 403);
  });
});

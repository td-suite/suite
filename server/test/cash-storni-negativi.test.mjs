// v0.99.64 · Cash Management, storni e rimborsi (CEO, 09/12/2026): "Abbiamo fatto uno storno rimborsato tramite BB. Devi poter
// prevedere chiusure anche solo con BB o POS, negative." Una riga POS o un bonifico può essere negativo, con il motivo scritto;
// il rendiconto si chiude senza versamento anche con il totale della giornata negativo. Dati solo fittizi.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('Cash: chiusure con storni (importi negativi)', { skip: SALTA }, () => {
  let S, o, db; const id = {};
  const GIORNO = '2026-11-04';
  const fondo = { '50': 2 };                       // contante pari al fondo cassa: niente da versare
  const conPdf = (rid) => db.query(`UPDATE cash.cash_reports SET system_pdf=$2, system_pdf_name='chiusura.pdf', system_pdf_at=now() WHERE id=$1`, [rid, Buffer.from('%PDF-1.4 finto')]);
  before(async () => {
    S = await avviaSuite();
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/cash/run', {}), 'avvio Cash');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    id.td = must(await o.post('/api/organizations', { name: 'Toscana Diagnostica S.r.l.', kind: 'SOCIETA', code: 'TD', vat_number: '07528130482' }), 'td').id;
    const sede = async (code, name) => { const s = must(await o.post('/api/sites', { code, name, kind: 'POLIAMBULATORIO', organization_id: id.td }), 'sede'); await db.query(`UPDATE public.sites SET opened_at='2026-01-01' WHERE id=$1`, [s.id]); must(await o.put(`/api/cash/sites/${s.id}`, { cash_float: 100 }), 'fondo'); return s.id; };
    id.a = await sede('ST-A', 'Sede Storno BB'); id.b = await sede('ST-B', 'Sede Storno POS');
    id.repA = must(await o.post('/api/cash/reports', { site_id: id.a, report_date: GIORNO }), 'rendiconto A').id;
    id.repB = must(await o.post('/api/cash/reports', { site_id: id.b, report_date: GIORNO }), 'rendiconto B').id;
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('bonifico negativo: rifiutato senza motivo e a zero, accettato con il motivo; i totali diventano negativi', async () => {
    const riga = { cro: 'STORNO0411A', payer: 'Paziente di prova', value_date: GIORNO, amount: -543.9 };
    const senza = await o.put(`/api/cash/reports/${id.repA}`, { denominations: fondo, receipts: [], transfers: [riga] });
    assert.equal(senza.s, 400); assert.match(senza.text, /motivo dello storno/);
    const zero = await o.put(`/api/cash/reports/${id.repA}`, { denominations: fondo, receipts: [], transfers: [{ ...riga, amount: 0 }] });
    assert.equal(zero.s, 400); assert.match(zero.text, /non può essere zero/);
    const r = must(await o.put(`/api/cash/reports/${id.repA}`, { denominations: fondo, receipts: [], expected_total: -543.9, expected_transfer: -543.9, transfers: [{ ...riga, note: 'Rimborso prestazione non eseguita' }] }), 'salva');
    assert.deepEqual([Number(r.cash_to_deposit), Number(r.pos_total), Number(r.transfer_total), Number(r.day_total), Number(r.difference)], [0, 0, -543.9, -543.9, 0]);
  });

  test('chiusura senza versamento con il solo bonifico negativo, distinta e verifica', async () => {
    // v0.99.65: giornata di soli storni, il PDF del gestionale non serve
    const c = must(await o.post(`/api/cash/reports/${id.repA}/envelope`, { conferma_dati: true, conferma_no_pos: true }), 'chiusura');
    assert.equal(c.status, 'CLOSED'); assert.equal(c.envelope_code, null);
    const ev = (await db.query(`SELECT event, detail FROM cash.report_events WHERE report_id=$1 AND event='STORNO'`, [id.repA])).rows;
    assert.equal(ev.length, 1); assert.match(ev[0].detail, /Bonifico .*543,90.*Rimborso prestazione non eseguita/);
    const p = must(await o.post(`/api/cash/reports/${id.repA}/process`, {}), 'distinta');
    assert.equal(p.status, 'PROCESSED');
    const pdf = await fetch(`${S.base}/api/cash/reports/${id.repA}/pdf`, { headers: { cookie: o.cookie } });
    assert.equal(pdf.status, 200); assert.ok((await pdf.arrayBuffer()).byteLength > 1000);
    const v = must(await o.post(`/api/cash/reports/${id.repA}/verify`, { amount: 0 }), 'verifica');
    assert.equal(v.status, 'VERIFIED');
  });

  test('chiusura con il solo POS negativo', async () => {
    const riga = { circuit: 'CARTA_CREDITO', terminal_id: '12345', receipt_number: '0042', amount: -20 };
    const senza = await o.put(`/api/cash/reports/${id.repB}`, { denominations: fondo, transfers: [], receipts: [riga] });
    assert.equal(senza.s, 400);
    const r = must(await o.put(`/api/cash/reports/${id.repB}`, { denominations: fondo, transfers: [], receipts: [{ ...riga, note: 'Storno doppio addebito' }] }), 'salva');
    assert.deepEqual([Number(r.pos_total), Number(r.day_total)], [-20, -20]);
    // con un incasso positivo accanto allo storno il PDF del gestionale torna obbligatorio
    must(await o.put(`/api/cash/reports/${id.repB}`, { denominations: fondo, transfers: [], receipts: [{ ...riga, note: 'Storno doppio addebito' }, { circuit: 'BANCOMAT', amount: 50 }] }), 'salva 2');
    const senzaPdf = await o.post(`/api/cash/reports/${id.repB}/envelope`, { conferma_dati: true, conferma_no_bonifici: true });
    assert.equal(senzaPdf.s, 400); assert.match(senzaPdf.text, /PDF della chiusura cassa/);
    must(await o.put(`/api/cash/reports/${id.repB}`, { denominations: fondo, transfers: [], receipts: [{ ...riga, note: 'Storno doppio addebito' }] }), 'salva 3');
    const c = must(await o.post(`/api/cash/reports/${id.repB}/envelope`, { conferma_dati: true, conferma_no_bonifici: true }), 'chiusura');
    assert.equal(c.status, 'CLOSED');
  });

  test('il contante sotto il fondo cassa resta bloccato', async () => {
    const sede = must(await o.post('/api/sites', { code: 'ST-C', name: 'Sede Contante', kind: 'POLIAMBULATORIO', organization_id: id.td }), 'sede').id;
    await db.query(`UPDATE public.sites SET opened_at='2026-01-01' WHERE id=$1`, [sede]); must(await o.put(`/api/cash/sites/${sede}`, { cash_float: 100 }), 'fondo');
    const rid = must(await o.post('/api/cash/reports', { site_id: sede, report_date: GIORNO }), 'rendiconto').id;
    must(await o.put(`/api/cash/reports/${rid}`, { denominations: { '50': 1 }, receipts: [], transfers: [] }), 'salva');
    await conPdf(rid);
    const c = await o.post(`/api/cash/reports/${rid}/envelope`, { conferma_dati: true, conferma_no_pos: true, conferma_no_bonifici: true });
    assert.equal(c.s, 400); assert.match(c.text, /inferiore al fondo cassa/);
  });
});

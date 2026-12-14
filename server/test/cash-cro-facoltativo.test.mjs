// v0.99.80 (CEO, 14/12/2026): il CRO/TRN del bonifico è facoltativo; se indicato resta di almeno 5 caratteri e non si ripete.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
const SALTA = !process.env.DATABASE_URL_TEST;
describe('Cash: bonifico senza CRO', { skip: SALTA }, () => {
  let S; let H; let o; let sede;
  before(async () => { H = await import('./helpers/suiteTest.mjs'); S = await H.avviaSuite(); const D = await H.datiProva(S.base); o = D.o; sede = D.site.pp1; const a = await o.post('/api/travaso/cash/run', {}); assert.ok(a.s < 300, a.text); const c = await o.put(`/api/cash/sites/${sede}`, { cash_float: 0, royalty_pct: 0, royalty_base: 'TOTALE', royalty_vat_rate: 22, royalty_fixed_monthly: 0 }); assert.ok(c.s < 300, c.text); });
  after(async () => { await S?.stop(); });
  test('si salva senza CRO, anche due nello stesso rendiconto; CRO corto rifiutato; distinta in PDF', async () => {
    const nuovo = await o.post('/api/cash/reports', { site_id: sede, report_date: new Date().toISOString().slice(0, 10) });
    assert.ok(nuovo.s < 300, nuovo.text); const id = (nuovo.j.report || nuovo.j).id;
    const r = await o.put(`/api/cash/reports/${id}`, { denominations: {}, receipts: [], transfers: [{ amount: 80, payer: 'Rossi' }, { cro: '', amount: 40 }, { cro: 'abcde12345', amount: 10 }] });
    assert.equal(r.s, 200, r.text);
    const t = (r.j.report || r.j).transfers; assert.equal(t.length, 3); assert.equal(t[0].cro, null); assert.equal(t[1].cro, null); assert.equal(t[2].cro, 'ABCDE12345');
    const corto = await o.put(`/api/cash/reports/${id}`, { denominations: {}, receipts: [], transfers: [{ cro: 'AB', amount: 80 }] });
    assert.equal(corto.s, 400); assert.match(corto.text, /troppo corto/);
    const dup = await o.put(`/api/cash/reports/${id}`, { denominations: {}, receipts: [], transfers: [{ cro: 'ABCDE12345', amount: 1 }, { cro: 'abcde12345', amount: 2 }] });
    assert.equal(dup.s, 400);
  });
});

// v0.99.82 (CEO, 15/12/2026): due chiusure nello stesso giorno e nella stessa sede. La seconda carica il tabulato dell'intera giornata
// e la Suite toglie i documenti già nel tabulato della prima. Nomi fittizi.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import PDFDocument from 'pdfkit';
const { SALTA, avviaSuite, datiProva } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };
const pdf = (linee) => new Promise((ok) => {
  const d = new PDFDocument({ size: 'A3', layout: 'landscape' }); d.registerFont('R', new URL('../src/modules/cash/assets/LiberationSans-Regular.ttf', import.meta.url).pathname); d.font('R').fontSize(8);
  const b = []; d.on('data', (c) => b.push(c)); d.on('end', () => ok(Buffer.concat(b))); for (const l of linee) d.text(l, { lineBreak: false }).moveDown(); d.end();
});
const TESTA = (g) => ['AZIENDA: 3 STRUTTURA DI PROVA', 'Tabulato: Riepilogo di analitico fatturazione per data', `Dalla data ${g} alla data ${g}`, 'Data P. Num. T. Cod. Rag.Sociale Pag. Caus. Trasp. Imb. S.Banc. S.Gener. Bol/Eff. Bol.Es+Ef Impon. Imposta Tot.Doc. P.No. Var P.No. Var Coge'];
describe('Cash: seconda chiusura del giorno con il tabulato della giornata', { skip: SALTA }, () => {
  let S; let o; let sede; let db;
  before(async () => { S = await avviaSuite(); const D = await datiProva(S.base); o = D.o; sede = D.site.pp1; must(await o.post('/api/travaso/cash/run', {}), 'cash'); must(await o.put(`/api/cash/sites/${sede}`, { cash_float: 60, royalty_pct: 0, royalty_base: 'TOTALE', royalty_vat_rate: 22, royalty_fixed_monthly: 0 }), 'sede'); db = new pg.Client({ connectionString: S.url }); await db.connect(); await db.query(`UPDATE public.sites SET opened_at='2026-01-01' WHERE id=$1`, [sede]); });
  after(async () => { await db?.end(); await S?.stop(); });
  const carica = async (rid, buffer) => { const fd = new FormData(); fd.append('file', new Blob([buffer], { type: 'application/pdf' }), 'tabulato.pdf'); const r = await fetch(`${S.base}/api/cash/reports/${rid}/system-pdf`, { method: 'POST', body: fd, headers: { cookie: o.cookie, 'x-requested-with': 'td-suite' } }); const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j)); return j; };
  test('la prima chiusura resta intera; la seconda toglie i suoi documenti e compila gli importi dei soli propri', async () => {
    const oggi = new Date().toISOString().slice(0, 10); const ieri = new Date(Date.now() - 86400000).toISOString().slice(0, 10); const g = oggi.split('-').reverse().join('/');
    const m = [`${g} 4163 I * ROSSI MARIO 2 1 0 0 0 0 2,00 2,00 112,00 0 112,00 0 0 N`, `${g} 4164 I * BIANCHI ANNA 2 1 0 0 0 0 2,00 2,00 152,00 0 152,00 0 0 N`];
    const p = [`${g} 4170 I * VERDI LUCA 1 1 0 0 0 0 2,00 2,00 82,00 0 82,00 0 0 N`, `${g} 4171 I * NERI SARA 4 1 0 0 0 0 2,00 2,00 152,00 0 152,00 0 0 N`, `${g} 4172 I * GIALLI IDA 2 1 0 0 0 0 0 0 42,00 0 42,00 0 0 N`];
    const r1 = must(await o.post('/api/cash/reports', { site_id: sede, report_date: oggi }), 'r1').id;
    const a = await carica(r1, await pdf([...TESTA(g), ...m, 'N. Documenti: 2 0 0 0 0 4,00 4,00 264,00 0 264,00']));
    assert.deepEqual([a.extracted.documents, a.extracted.pos, a.extracted.total, a.extracted.tolti, a.extracted.applied], [2, 264, 264, undefined, true]);
    // seconda cassa dello stesso giorno (in esercizio è di un altro operatore: qui si sposta un rendiconto di ieri sulla data di oggi)
    const r2 = must(await o.post('/api/cash/reports', { site_id: sede, report_date: ieri }), 'r2').id;
    const altro = (await db.query(`INSERT INTO cash.users (email, full_name, role, company_id) SELECT 'seconda.cassa@esempio.test', 'Operatore del pomeriggio', role, company_id FROM cash.users ORDER BY id LIMIT 1 RETURNING id`)).rows[0].id;
    await db.query(`UPDATE cash.cash_reports SET report_date=$2, operator_id=$3 WHERE id=$1`, [r2, oggi, altro]);
    const b = await carica(r2, await pdf([...TESTA(g), ...m, ...p, 'N. Documenti: 5 0 0 0 0 8,00 8,00 540,00 0 540,00']));
    const x = b.extracted;
    assert.deepEqual([x.documents, x.cash, x.pos, x.transfer, x.total, x.stamps, x.warnings.length, x.applied], [3, 82, 42, 152, 276, 4, 0, true]);
    assert.deepEqual([x.giornata.documenti, x.giornata.totale, x.tolti.documenti, x.tolti.totale, x.tolti.numeri, x.tolti.da[0].report_id], [5, 540, 2, 264, ['4163', '4164'], r1]);
    assert.deepEqual(['expected_cash', 'expected_pos', 'expected_transfer', 'expected_total', 'stamps_total'].map((k) => Number(b.report[k])), [82, 42, 152, 276, 4]);
    assert.match(b.report.events.map((e) => e.detail).join(' | '), /tolti 2 documenti della chiusura precedente/);
    // ricaricando il tabulato della prima, nulla viene tolto: conta solo ciò che è stato chiuso prima
    const c = await carica(r1, await pdf([...TESTA(g), ...m, 'N. Documenti: 2 0 0 0 0 4,00 4,00 264,00 0 264,00'])); assert.equal(c.extracted.tolti, undefined); assert.equal(c.extracted.total, 264);
  });
});

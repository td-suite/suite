// v0.99.66 · Cash Management, royalty di sede (CEO, 10/12/2026): "eliminare dal valore totale a cui si applica la percentuale i
// bolli (i 2 euro per accettazione!)". I bolli si leggono dalla riga "Totale bolli" della chiusura cassa del gestionale o si scrivono
// a mano nel rendiconto; la base della percentuale è l'incassato meno i bolli. Dati solo fittizi.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import PDFDocument from 'pdfkit';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };
// La stampa di prova usa un carattere TrueType: il lettore della Suite (pdf-parse 1.x) non legge i caratteri standard di pdfkit
const stampaCassa = (bolli) => new Promise((ok) => {
  const d = new PDFDocument(); d.registerFont('R', new URL('../src/modules/cash/assets/LiberationSans-Regular.ttf', import.meta.url).pathname); d.font('R');
  const b = []; d.on('data', (c) => b.push(c)); d.on('end', () => ok(Buffer.concat(b)));
  for (const l of ['Stampa cassa', 'Dal 06/10/2026 Al 06/10/2026', 'Totale incassato 300,00', ...(bolli == null ? [] : [`Totale bolli ${bolli}`]), 'Totali per modalità di pagamento', 'Bonifico 300,00']) d.text(l);
  d.end();
});

describe('Regole pure', () => {
  test('la riga "Totale bolli" della chiusura cassa si legge; senza riga il dato manca', async () => {
    const { extractCashFigures } = await import('../src/modules/cash/lib/gestionale.js');
    const t = 'Dal 06/10/2026 Al 06/10/2026\nTotale incassato 1.240,00 €\nTotale bolli 12,00 €\nTotali per modalità di pagamento\nContanti 240,00\nPOS 1.000,00\n';
    assert.equal(extractCashFigures(t).stamps, 12);
    assert.equal(extractCashFigures(t.replace('Totale bolli 12,00 €\n', '')).stamps, null);
  });
  test('la percentuale si applica all\'incassato meno i bolli; la quota fissa non cambia', async () => {
    const { computeSiteRoyalty } = await import('../src/modules/cash/lib/siteRoyalty.js');
    const k = computeSiteRoyalty({ royalty_base: 'TOTALE', royalty_fixed_monthly: 100, royalty_pct: 10, royalty_vat_rate: 22 }, { cash: 200, pos: 500, transfer: 300, stamps: 40 });
    assert.deepEqual([k.gross_base, k.stamps, k.base, k.variable, k.fixed, k.taxable, k.vat, k.total], [1000, 40, 960, 96, 100, 196, 43.12, 239.12]);
    assert.equal(computeSiteRoyalty({ royalty_base: 'TOTALE', royalty_fixed_monthly: 0, royalty_pct: 10, royalty_vat_rate: 0 }, { cash: 0, pos: 0, transfer: 100 }).base, 100);
  });
});

describe('Royalty di sede al netto dei bolli', { skip: SALTA }, () => {
  let S, o, db; const id = {};
  before(async () => {
    S = await avviaSuite();
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/cash/run', {}), 'avvio Cash');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    id.td = must(await o.post('/api/organizations', { name: 'Toscana Diagnostica S.r.l.', kind: 'SOCIETA', code: 'TD', vat_number: '07528130482' }), 'td').id;
    id.host = must(await o.post('/api/organizations', { name: 'Studio Ospitante di prova', kind: 'PARTNER' }), 'ospitante').id;
    id.sede = must(await o.post('/api/sites', { code: 'BL-A', name: 'Punto prelievi Bolli', kind: 'POLIAMBULATORIO', organization_id: id.td }), 'sede').id;
    await db.query(`UPDATE public.sites SET opened_at='2026-01-01', tenure='OSPITATA', host_organization_id=$2 WHERE id=$1`, [id.sede, id.host]);
    must(await o.put(`/api/cash/sites/${id.sede}`, { cash_float: 100, royalty_pct: 10, royalty_base: 'TOTALE', royalty_vat_rate: 22, royalty_fixed_monthly: 0 }), 'condizioni');
    const giorno = async (data, importo, cro) => {
      const rid = must(await o.post('/api/cash/reports', { site_id: id.sede, report_date: data }), 'rendiconto').id;
      must(await o.put(`/api/cash/reports/${rid}`, { denominations: { '50': 2 }, receipts: [], transfers: [{ cro, amount: importo }] }), 'salva');
      return rid;
    };
    id.r1 = await giorno('2026-10-05', 500, 'BOLLI100501'); id.r2 = await giorno('2026-10-06', 300, 'BOLLI100601'); id.r3 = await giorno('2026-10-07', 200, 'BOLLI100701');
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('i bolli entrano nel rendiconto: a mano, dal PDF caricato, dal PDF già archiviato', async () => {
    // 1: a mano
    const a = must(await o.put(`/api/cash/reports/${id.r1}`, { denominations: { '50': 2 }, receipts: [], transfers: [{ cro: 'BOLLI100501', amount: 500 }], stamps_total: 20 }), 'bolli a mano');
    assert.deepEqual([Number(a.stamps_total), a.stamps_source], [20, 'MANUALE']);
    const neg = await o.put(`/api/cash/reports/${id.r1}`, { denominations: { '50': 2 }, receipts: [], transfers: [{ cro: 'BOLLI100501', amount: 500 }], stamps_total: -2 });
    assert.equal(neg.s, 400);
    // 2: dal PDF caricato ora
    const fd = new FormData(); fd.append('file', new Blob([await stampaCassa('6,00')], { type: 'application/pdf' }), 'chiusura.pdf');
    const up = await fetch(`${S.base}/api/cash/reports/${id.r2}/system-pdf`, { method: 'POST', body: fd, headers: { cookie: o.cookie, 'x-requested-with': 'td-suite' } });
    const uj = await up.json(); assert.equal(up.status, 200, JSON.stringify(uj));
    assert.deepEqual([uj.extracted.stamps, Number(uj.report.stamps_total), uj.report.stamps_source], [6, 6, 'PDF']);
    // un salvataggio successivo che non invia i bolli non li cancella
    const dopo = must(await o.put(`/api/cash/reports/${id.r2}`, { denominations: { '50': 2 }, receipts: [], transfers: [{ cro: 'BOLLI100601', amount: 300 }] }), 'salva');
    assert.deepEqual([Number(dopo.stamps_total), dopo.stamps_source], [6, 'PDF']);
    // 3: PDF archiviato prima della v0.99.66, senza il dato: si rilegge al calcolo delle royalty
    await db.query(`UPDATE cash.cash_reports SET system_pdf=$2, system_pdf_name='vecchia.pdf', system_pdf_at=now() WHERE id=$1`, [id.r3, await stampaCassa('4,00')]);
    await db.query(`UPDATE cash.cash_reports SET system_pdf=$2, system_pdf_name='c.pdf', system_pdf_at=now() WHERE id=$1 AND system_pdf IS NULL`, [id.r1, Buffer.from('%PDF-1.4 finto')]);
    for (const rid of [id.r1, id.r2, id.r3]) must(await o.post(`/api/cash/reports/${rid}/envelope`, { conferma_dati: true, conferma_no_pos: true }), 'chiusura');
  });

  test('riepilogo del mese: base = incassi meno bolli; conferma, PDF e vista del mese confermato', async () => {
    const s = must(await o.get('/api/cash/canoni/summary?period=2026-10'), 'riepilogo');
    const r = s.rows.find((x) => x.site_id === id.sede);
    assert.deepEqual([r.revenue.total, r.stamps, r.gross_base, r.base, r.variable, r.total, r.senza_bolli], [1000, 30, 1000, 970, 97, 118.34, 0]);
    const lette = (await db.query(`SELECT stamps_total::float AS b, stamps_source AS f FROM cash.cash_reports WHERE id=$1`, [id.r3])).rows[0];
    assert.deepEqual([lette.b, lette.f], [4, 'PDF']);
    must(await o.post(`/api/cash/canoni/sites/${id.sede}/confirm`, { period: '2026-10' }), 'conferma');
    const st = (await db.query(`SELECT base::float AS base, stamps::float AS stamps, variable::float AS v FROM cash.site_royalty_statements WHERE site_id=$1`, [id.sede])).rows[0];
    assert.deepEqual([st.base, st.stamps, st.v], [970, 30, 97]);
    const c = must(await o.get('/api/cash/canoni/summary?period=2026-10'), 'riepilogo 2').rows.find((x) => x.site_id === id.sede);
    assert.deepEqual([c.confirmed, c.stamps, c.gross_base, c.base], [true, 30, 1000, 970]);
    const pdf = await fetch(`${S.base}/api/cash/canoni/sites/${id.sede}/pdf?period=2026-10`, { headers: { cookie: o.cookie } });
    assert.equal(pdf.status, 200); assert.ok((await pdf.arrayBuffer()).byteLength > 2000);
    const p = must(await o.get('/api/cash/canoni/partner?months=6'), 'partner');
    assert.deepEqual([p.cells[`${id.sede}:2026-10`].stamps, p.cells[`${id.sede}:2026-10`].base], [30, 970]);
  });

  test('un rendiconto senza bolli letti viene contato e segnalato, e vale zero', async () => {
    const rid = must(await o.post('/api/cash/reports', { site_id: id.sede, report_date: '2026-11-03' }), 'rendiconto').id;
    must(await o.put(`/api/cash/reports/${rid}`, { denominations: { '50': 2 }, receipts: [], transfers: [{ cro: 'BOLLI110301', amount: 100 }] }), 'salva');
    await db.query(`UPDATE cash.cash_reports SET system_pdf=$2, system_pdf_name='senza.pdf', system_pdf_at=now() WHERE id=$1`, [rid, await stampaCassa(null)]);
    must(await o.post(`/api/cash/reports/${rid}/envelope`, { conferma_dati: true, conferma_no_pos: true }), 'chiusura');
    const r = must(await o.get('/api/cash/canoni/summary?period=2026-11'), 'riepilogo').rows.find((x) => x.site_id === id.sede);
    assert.deepEqual([r.stamps, r.base, r.senza_bolli], [0, 100, 1]);
  });
});

// v0.99.67 · "Riepilogo di analitico fatturazione per data" (CEO, 10/12/2026): alcune strutture allegano questo tabulato al posto
// della stampa cassa; la colonna "Pag." dice come è stato pagato ogni documento: 1 contante, 2 POS/carte, 4 bonifico. Nomi fittizi.
describe('Tabulato "analitico fatturazione"', () => {
  const testa = "AZIENDA: 3 STRUTTURA DI PROVA\nTabulato: Riepilogo di analitico fatturazione per data Data Stampa: 10/12/2026\n1\nDalla data 09/12/2026 alla data 09/12/2026 Pagina:\nData P. Num. T. Cod. Rag.Sociale Pag. Caus. Trasp. Imb. S.Banc. S.Gener. Bol/Eff. Bol.Es+Ef Impon. Imposta Tot.Doc. P.No. Var P.No. Var Coge\n";
  const righe = ['09/12/2026 4111 I * ROSSI MARIO 2 1 0 0 0 0 2,00 2,00 112,00 0 112,00 0 0 N', '09/12/2026 4112 I * BIANCHI ANNA 2 1 0 0 0 0 2,00 2,00 1.102,00 0 1.102,00 0 0 N',
    '09/12/2026 4113 I * VERDI 2 LUCA 1 1 0 0 0 0 2,00 2,00 82,00 0 82,00 0 0 N', '09/12/2026 4114 I * NERI SARA 4 1 0 0 0 0 0 0 40,00 0 40,00 0 0 N'];
  test('contanti, POS e bonifici dalla colonna Pag.; bolli dalla colonna Bol/Eff.; data dal periodo, non dalla data di stampa', async () => {
    const { extractCashFigures } = await import('../src/modules/cash/lib/gestionale.js');
    const x = extractCashFigures(`${testa}${righe.join('\n')}\nN. Documenti: 4 0 0 0 0 6,00 6,00 1336,00 0 1336,00\n`);
    assert.deepEqual([x.format, x.documents, x.cash, x.pos, x.transfer, x.other, x.total, x.stamps, x.date, x.date_to, x.warnings.length, x.confidence],
      ['analitico_fatturazione', 4, 82, 1214, 40, 0, 1336, 6, '2026-12-09', '2026-12-09', 0, 1]);
  });
  test('totale del tabulato diverso dalla somma, codice di pagamento non previsto: avvisi, niente compilazione automatica', async () => {
    const { extractCashFigures } = await import('../src/modules/cash/lib/gestionale.js');
    const x = extractCashFigures(`${testa}${righe.join('\n')}\n09/12/2026 4115 I * GIALLI IDA 3 1 0 0 0 0 0 0 10,00 0 10,00 0 0 N\nN. Documenti: 6 0 0 0 0 6,00 6,00 1400,00 0 1400,00\n`);
    assert.deepEqual([x.other, x.total, x.warnings.length], [10, 1346, 3]);
    assert.match(x.warnings.join(' | '), /dichiara 6 documenti, ne ho letti 5.*totale di 1400,00.*non previsto/);
  });
  // v0.99.81 (CEO, 14/12/2026): stampa con una colonna in più in coda alla riga (tre zeri prima della lettera); prima il codice Pag.
  // veniva letto dalla colonna accanto e il totale restava a zero. Nomi fittizi.
  test('stampa con una colonna in più in coda: Pag. e Tot.Doc. letti dalla colonna giusta', async () => {
    const { extractCashFigures, rigaAnalitico } = await import('../src/modules/cash/lib/gestionale.js');
    const r2 = ['14/12/2026 4170 I * ROSSI MARIO 2 1 0 0 0 0 2,00 2,00 122,00 0 122,00 0 0 0 N', '14/12/2026 4178 I * NERI SARA 4 1 0 0 0 0 2,00 2,00 152,00 0 152,00 0 0 0 N',
      '14/12/2026 4180 I * VERDI LUCA 1 1 0 0 0 0 2,00 2,00 82,00 0 82,00 0 0 0 N', '14/12/2026 4184 I * BIANCHI ANNA 2 1 0 0 0 0 0 0 42,00 0 42,00 0 0 0 N'];
    const x = extractCashFigures(`AZIENDA: 3 – STRUTTURA DI PROVA\nTabulato: Riepilogo di analitico fatturazione per data\nDalla data 14/12/2026 alla data 14/12/2026 – Data stampa: 14/12/2026 – Pagina 1\nData P. Num. T. Cod. Rag. Sociale Pag. Caus. Trasp. Imb. S.Banc. S.Gener. Bol/Eff. Bol.Es+Ef Impon. Imposta Tot.Doc. P.No. Var P.No Var Co\n${r2.join('\n')}\nN. Documenti: 4 0 0 0 0 6,00 6,00 398,00 0 398,00\n`);
    assert.deepEqual([x.documents, x.cash, x.pos, x.transfer, x.total, x.stamps, x.date, x.warnings.length], [4, 82, 164, 152, 398, 6, '2026-12-14', 0]);
    assert.deepEqual(rigaAnalitico('09/12/2026 4113 I * VERDI 2 LUCA 1 1 0 0 0 0 2,00 2,00 82,00 0 82,00 0 0 N'), { numero: '4113', pag: 1, tot: 82, bollo: 2 });
    assert.deepEqual(rigaAnalitico('09/12/2026 4113 I * STUDIO 3 4 1 0 0 0 0 2,00 2,00 82,00 0 82,00 0 0 0 N'), { numero: '4113', pag: 4, tot: 82, bollo: 2 });
    assert.equal(rigaAnalitico('Dalla data 14/12/2026 alla data 14/12/2026'), null);
  });
  // v0.99.82 (CEO, 15/12/2026): la seconda chiusura del giorno carica il tabulato dell'intera giornata; si tolgono i documenti della prima
  test('seconda chiusura: dal tabulato della giornata si tolgono i documenti della chiusura precedente', async () => {
    const { extractCashFigures, nettoAnalitico } = await import('../src/modules/cash/lib/gestionale.js');
    const t = (rr, n, tot, bolli) => `${testa}${rr.join('\n')}\nN. Documenti: ${n} 0 0 0 0 ${bolli} ${bolli} ${tot} 0 ${tot}\n`;
    const mattina = extractCashFigures(t(righe.slice(0, 2), 2, '1214,00', '4,00'));
    const giornata = extractCashFigures(t(righe, 4, '1336,00', '6,00'));
    assert.deepEqual(mattina.docs.map((d) => d.n), ['4111', '4112']); assert.ok(!JSON.stringify(giornata.docs).includes('ROSSI'), 'nell\'elenco salvato non ci sono nomi');
    const gia = new Map(mattina.docs.map((d) => [d.n, { tot: d.tot, report_id: 7, operatore: 'Operatore del mattino' }]));
    const x = nettoAnalitico(giornata, gia);
    assert.deepEqual([x.documents, x.cash, x.pos, x.transfer, x.total, x.stamps, x.warnings.length], [2, 82, 0, 40, 122, 2, 0]);
    assert.deepEqual([x.giornata.documenti, x.giornata.totale, x.tolti.documenti, x.tolti.totale, x.tolti.numeri, x.tolti.da[0].report_id], [4, 1336, 2, 1214, ['4111', '4112'], 7]);
    // nessun documento in comune: il tabulato resta com'è; importo diverso sullo stesso numero: avviso
    assert.equal(nettoAnalitico(giornata, new Map([['9999', { tot: 1, report_id: 7 }]])), giornata);
    const y = nettoAnalitico(giornata, new Map([['4111', { tot: 100, report_id: 7 }]]));
    assert.equal(y.documents, 3); assert.match(y.warnings.join(' '), /documento 4111 .* importo diverso \(100,00 contro 112,00/);
  });
  test('la stampa cassa di GIPO continua a essere letta come prima', async () => {
    const { extractCashFigures } = await import('../src/modules/cash/lib/gestionale.js');
    const x = extractCashFigures('Dal 06/10/2026 Al 06/10/2026\nTotale incassato 1.240,00 €\nTotali per modalità di pagamento\nContanti 240,00\nPOS 1.000,00\n');
    assert.deepEqual([x.format, x.cash, x.pos, x.total, x.date], ['stampa_cassa', 240, 1000, 1240, '2026-10-06']);
  });
});

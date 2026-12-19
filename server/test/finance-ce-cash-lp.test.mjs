// v0.99.74 (CEO 13/12/2026) · Conto economico di sede: A) la sede senza un flusso di ricavi diretto nel mese prende i ricavi dagli
// incassi di Cash (al netto dei bolli noti); B) il rendiconto di Room approvato o inviato è il costo del libero professionista nel
// mese, sulle sedi in cui è maturato, e sostituisce la stima dal tariffario. Parte pura sempre; integrazione con DATABASE_URL_TEST.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('costo dal rendiconto di Room (puro)', () => {
  let CE; before(async () => { CE = await import('../src/modules/finance/lib/contoEconomico.js'); });
  test('compenso più cassa su una sede; la ritenuta non riduce il costo', () => {
    const d = { perSede: [{ sedeId: 578, ore: 76, importo: 1900 }], oneri: { compenso: 1900, cassa: 76, iva: 0, ritenuta: 380, imponibile: 1976, netto: 1596 } };
    const c = CE.costoRendiconto(d, 1976, 'ESCLUSA');
    assert.equal(c.costo, 1976); assert.deepEqual(c.quote, [{ site_id: 578, importo: 1976, ore: 76 }]);
  });
  test('due sedi: quote in proporzione al compenso, la somma torna al centesimo; IVA come costo se impostata', () => {
    const d = { perSede: [{ sedeId: 1, ore: 10, importo: 333.33 }, { sedeId: 2, ore: 20, importo: 666.67 }], oneri: { compenso: 1000, cassa: 40, iva: 228.8, imponibile: 1040 } };
    const a = CE.costoRendiconto(d, 1040, 'ESCLUSA');
    assert.equal(a.costo, 1040); assert.equal(CE.r2(a.quote[0].importo + a.quote[1].importo), 1040);
    assert.equal(CE.costoRendiconto(d, 1040, 'COSTO').costo, 1268.8);
  });
  test('compenso fisso senza presenze: tutto sulla sede della persona; senza oneri vale l\'importo del rendiconto', () => {
    assert.deepEqual(CE.costoRendiconto({ perSede: [], oneri: { compenso: 2000, cassa: 0, imponibile: 2000 } }, 2000).quote, [{ site_id: null, importo: 2000, ore: null }]);
    assert.equal(CE.costoRendiconto({}, 850).costo, 850);
  });
  test('la riga dei ricavi da Cash è tra i ricavi', () => {
    assert.ok(CE.RIGHE_RICAVI.includes('ricavi_cash'));
    const conto = CE.componiConto({ sedi: [{ id: 1, code: 'A', name: 'A', kind: 'PUNTO_PRELIEVI' }], movimenti: [{ riga: 'ricavi_cash', site_id: 1, importo: 1000 }, { riga: 'incassi_cash', site_id: 1, importo: 1026 }, { riga: 'lp', site_id: 1, importo: 400 }], fonti: {} });
    assert.equal(conto.colonne[0].ricavi, 1000); assert.equal(conto.colonne[0].margine, 600);
  });
});

describe('conto economico con Cash e rendiconti di Room (integrazione)', { skip: SALTA }, () => {
  let S, O, db, sede, altra, persona;
  before(async () => {
    S = await avviaSuite(); O = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    for (const k of ['cash', 'contracts', 'room']) must(await O.post(`/api/travaso/${k}/run`, {}), k);
    // Finance Management si avvia con il travaso da una sorgente vuota di prova (nessun dato copiato), poi LIVE
    const lf = `${S.url.match(/\/([^/?]+)(\?|$)/)[1]}_lf`;
    const adm = new pg.Client({ connectionString: S.url }); await adm.connect(); await adm.query(`CREATE DATABASE ${lf}`); await adm.end();
    must(await O.put('/api/legacy/sources/finance/credential', { database_url: S.url.replace(/\/([^/?]+)(\?|$)/, `/${lf}$2`) + (S.url.includes('?') ? '&' : '?') + 'sslmode=disable' }), 'sorgente Finance');
    must(await O.post('/api/travaso/finance/run', {}), 'travaso Finance'); must(await O.post('/api/travaso/finance/live', {}), 'Finance LIVE');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const td = must(await O.post('/api/organizations', { name: 'Toscana Diagnostica S.r.l.', kind: 'SOCIETA', code: 'TD', vat_number: '07528130482' }), 'td').id;
    sede = must(await O.post('/api/sites', { code: 'QRT', name: 'Quarrata', kind: 'PUNTO_PRELIEVI', organization_id: td }), 'sede').id;
    altra = must(await O.post('/api/sites', { code: 'PST', name: 'Pistoia', kind: 'PUNTO_PRELIEVI', organization_id: td }), 'altra').id;
    await db.query(`UPDATE public.sites SET opened_at='2026-01-01' WHERE id = ANY($1)`, [[sede, altra]]);
    must(await O.put(`/api/cash/sites/${sede}`, { cash_float: 100 }), 'fondo cassa');
    persona = must(await O.post('/api/people', { kind: 'LP', status: 'ATTIVO', last_name: 'Provalp', first_name: 'Mario', email: 'mario.provalp@example.org', site_id: sede }), 'persona').id;
    // due rendiconti di cassa chiusi a novembre nella sede (1.000 e 500 di POS, bolli 26 sul primo, non noti sul secondo)
    for (const [g, pos, bolli] of [['2026-11-04', 1000, 26], ['2026-11-05', 500, null]]) {
      const id = must(await O.post('/api/cash/reports', { site_id: sede, report_date: g }), 'rendiconto').id;
      await db.query(`UPDATE cash.cash_reports SET status='CLOSED', pos_total=$2, cash_to_deposit=0, transfer_total=0, stamps_total=$3 WHERE id=$1`, [id, pos, bolli]);
    }
    await db.query(`INSERT INTO room.rendiconti (prof_id, mese, stato, ore, importo, dettaglio) VALUES ($1, '2026-11', 'INVIATO', 76, 1976, $2)`,
      [persona, JSON.stringify({ perSede: [{ sedeId: sede, sede: 'Quarrata', ore: 76, importo: 1900, presenze: 25 }], oneri: { compenso: 1900, cassa: 76, iva: 0, ritenuta: 0, imponibile: 1976, netto: 1976, totaleFattura: 1976 } })]);
    await db.query(`INSERT INTO room.rendiconti (prof_id, mese, stato, ore, importo, dettaglio) VALUES ($1, '2026-10', 'BOZZA', 10, 250, '{}')`, [persona]);
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('novembre: ricavi dagli incassi, bolli compresi, costo LP dal rendiconto inviato', async () => {
    const d = must(await O.get(`/api/finance/controllo/conto-economico?anno=2026&mese=11&site_id=${sede}`), 'conto');
    const c = d.colonne[0];
    assert.equal(c.voci.ricavi_cash.importo, 1500, 'v0.99.93: i bolli sono ricavo, si tolgono solo dalle royalty');
    assert.equal(c.voci.incassi_cash.importo, 1500, 'la riga di controllo resta');
    assert.equal(c.ricavi, 1500);
    assert.equal(c.voci.lp.importo, 1976);
    assert.match(c.voci.lp.righe[0].descrizione, /Provalp Mario · rendiconto 11\/2026 approvato e inviato · 76 ore: compenso .*1\.900,00.* \+ cassa .*76,00/);
    assert.equal(c.voci.lp.da_indicare, 0, 'nessuna riga "da indicare" nel mese coperto dal rendiconto');
    assert.match(d.fonti.ricavi_cash.nota, /Sedi nel periodo: 1/);
    assert.ok(d.righe.some((r) => r.key === 'ricavi_cash' && r.gruppo === 'RICAVI'));
  });
  test('ottobre: il rendiconto in bozza è il costo stimato del mese, segnato come stima (v0.99.92)', async () => {
    const d = must(await O.get(`/api/finance/controllo/conto-economico?anno=2026&mese=10&site_id=${sede}`), 'conto');
    assert.equal(d.colonne[0].voci.lp.importo, 250); assert.equal(d.colonne[0].voci.lp.righe[0].stima, true); assert.match(d.colonne[0].voci.lp.righe[0].descrizione, /in bozza/);
    assert.equal(d.colonne[0].voci.ricavi_cash.importo, 0);
  });
  test('la sede senza rendiconti di cassa non ha ricavi da Cash; export XLSX e PDF riescono', async () => {
    const d = must(await O.get(`/api/finance/controllo/conto-economico?anno=2026&mese=11&site_id=${altra}`), 'conto');
    assert.equal(d.colonne[0].voci.ricavi_cash.importo, 0);
    for (const f of ['xlsx', 'pdf']) { const r = await O.get(`/api/finance/controllo/conto-economico/export.${f}?anno=2026&mese=11`); assert.equal(r.s, 200, f); }
  });
});

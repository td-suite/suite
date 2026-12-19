// v0.99.90 (CEO 19/12/2026) · Finance Management riorganizzato: riconciliazione attiva dei movimenti bancari, previsione di cassa a
// 13 settimane, impegni da ogni widget, fatture dei fornitori e budget nel conto economico, personale come totale di sede.
// Parte pura sempre; integrazione con DATABASE_URL_TEST.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://nessuno@127.0.0.1:1/nessun_database';
const H = await import('./helpers/suiteTest.mjs');

describe('tesoreria (puro)', () => {
  let T, CE; before(async () => { T = await import('../src/modules/finance/lib/tesoreria.js'); CE = await import('../src/modules/finance/lib/contoEconomico.js'); });
  test('categoria dal testo, solo nel verso giusto', () => {
    assert.equal(T.categoriaDaTesto({ importo: -5200, causale: 'Emolumenti novembre', controparte: '' }), 'STIPENDI');
    assert.equal(T.categoriaDaTesto({ importo: -310, causale: 'DELEGA F24', controparte: 'Agenzia Entrate' }), 'IMPOSTE');
    assert.equal(T.categoriaDaTesto({ importo: 840.5, causale: 'ACCREDITO POS 12/12', controparte: 'NEXI' }), 'INCASSO_POS');
    assert.equal(T.categoriaDaTesto({ importo: -840.5, causale: 'storno pos', controparte: 'NEXI' }), null, 'un accredito POS non è mai un\'uscita');
    assert.equal(T.categoriaDaTesto({ importo: -12, causale: 'Commissioni bonifico', controparte: '' }), 'COMMISSIONI');
    assert.equal(T.categoriaDaTesto({ importo: -100, causale: 'pagamento', controparte: 'Rossi' }), null);
  });
  test('fattura del fornitore: nome riconosciuto chiude, solo importo vale se candidato unico', () => {
    const fat = [{ id: 1, total: 1220, invoice_date: '2026-11-10', supplier: 'Silva Diagnostici S.r.l.' }, { id: 2, total: 300, invoice_date: '2026-11-12', supplier: 'Beta Lab' }, { id: 3, total: 300, invoice_date: '2026-11-13', supplier: 'Gamma' }];
    const usc = [{ id: 10, importo: 1220, data: '2026-12-09', controparte: 'SILVA DIAGNOSTICI SRL' }, { id: 11, importo: 300, data: '2026-12-01', controparte: 'Bonifico' }];
    const c = T.abbinaFornitori(usc, fat);
    assert.deepEqual(c.map((x) => [x.fattura, x.uscita, x.p]), [[1, 10, 90]], 'i 300 euro hanno due fatture candidate: nessuna proposta');
  });
  test('stato del movimento: chiusura a mano, documento certo, proposta, aperto', () => {
    const m = { id: 5, data: '2026-12-01', importo: -100, controparte: 'X', causale: 'pagamento' };
    assert.equal(T.statoMovimento(m, { recon: { categoria: 'ALTRO' } }).stato, 'CHIUSO');
    assert.equal(T.statoMovimento(m, { istanza: { istanza: 7, p: 100, per: 'importo e IBAN del beneficiario' } }).come, 'AUTOMATICO');
    const p = T.statoMovimento(m, { istanza: { istanza: 7, p: 75, per: 'importo e nome' } });
    assert.equal(p.stato, 'PROPOSTO'); assert.equal(p.proposta.rif_tipo, 'ISTANZA');
    assert.equal(T.statoMovimento(m, {}).stato, 'APERTO');
    assert.equal(T.statoMovimento({ ...m, causale: 'Commissioni' }, {}).proposta.categoria, 'COMMISSIONI');
  });
  test('previsione: il saldo scende con gli impegni e sale con le entrate; settimana sotto zero segnalata', () => {
    const p = T.settimanePrevisione({ oggi: '2026-12-21', saldo: 10000, entrataSettimanale: 2000, settimane: 4,
      impegni: [{ data: '2026-12-22', importo: 3000, tipo: 'AFFITTO' }, { data: '2026-12-29', importo: 15000, tipo: 'STIPENDI', stima: true }] });
    assert.equal(p.settimane.length, 4);
    assert.equal(p.settimane[0].saldo_fine, 9000, 'lunedì: settimana intera di entrate, meno 3.000');
    assert.equal(p.settimane[1].saldo_fine, -4000); assert.equal(p.settimane[1].di_cui_stimate, 15000);
    assert.equal(p.sotto_zero, 2); assert.equal(p.minimo.saldo, -4000);
    assert.equal(T.settimanePrevisione({ oggi: '2026-12-21', saldo: null, impegni: [] }).settimane[0].saldo_fine, null, 'senza saldo non si inventa');
  });
  test('personale: totale per sede senza nomi, o fuori dal conto', () => {
    const mov = [{ riga: 'personale', site_id: 1, importo: 3000, modulo: 'Gestione del personale', descrizione: 'Rossi Anna · RAL 30.000' }, { riga: 'personale', site_id: 1, importo: 2000, modulo: 'Gestione del personale', descrizione: 'Bianchi Luca' },
      { riga: 'personale', site_id: null, importo: 4000, modulo: 'Gestione del personale', descrizione: 'Verdi' }, { riga: 'canone', site_id: 1, importo: 900 }];
    const t = CE.personalePerSede(mov, 'TOTALE');
    assert.equal(t.length, 3); const s1 = t.find((x) => x.riga === 'personale' && x.site_id === 1);
    assert.equal(s1.importo, 5000); assert.match(s1.descrizione, /^2 dipendenti/); assert.ok(!t.some((x) => /Rossi|Bianchi|Verdi|RAL/.test(x.descrizione || '')));
    assert.deepEqual(CE.personalePerSede(mov, 'NASCOSTO').map((x) => x.riga), ['canone']);
  });
  test('budget del periodo: dodicesimi e scostamenti', () => {
    const b = CE.budgetPeriodo({ ricavi: 120000, costi: 60000 }, 3, { ricavi: 33000, costi: 12000 });
    assert.equal(b.ricavi, 30000); assert.equal(b.costi, 15000); assert.equal(b.margine, 15000); assert.equal(b.scost_ricavi, 3000); assert.equal(b.scost_margine, 6000); assert.equal(b.pct_ricavi, 110);
    assert.equal(CE.budgetPeriodo(null, 3, {}), null);
    assert.ok(CE.RIGHE_COSTI.includes('fornitori'));
  });
});

describe('Finance riorganizzato (integrazione)', { skip: H.SALTA }, () => {
  let S, db, O, D, lf = null; const must = (r, cosa) => { assert.ok(r.s < 300, `${cosa}: ${r.s} ${r.text}`); return r.j; };
  const oggi = new Date(); const g = (n) => new Date(oggi.getTime() + n * 86400000).toISOString().slice(0, 10);
  const mov = (data, importo, controparte, causale) => db.query(`INSERT INTO bank_transactions (iban, chiave, booking_date, importo, controparte, causale) VALUES ('IT60X0542811101000000123456', $1, $2, $3, $4, $5) RETURNING id`, [`k${Math.random()}`, data, importo, controparte, causale]).then((r) => Number(r.rows[0].id));
  before(async () => {
    const pg = (await import('pg')).default; S = await H.avviaSuite({}); db = new pg.Client({ connectionString: S.url }); await db.connect(); D = await H.datiProva(S.base); O = D.o;
    lf = `${S.url.match(/\/([^/?]+)(\?|$)/)[1]}_lf`;
    const adm = new pg.Client({ connectionString: S.url }); await adm.connect(); await adm.query(`CREATE DATABASE ${lf}`); await adm.end();
    must(await O.put('/api/legacy/sources/finance/credential', { database_url: S.url.replace(/\/([^/?]+)(\?|$)/, `/${lf}$2`) + (S.url.includes('?') ? '&' : '?') + 'sslmode=disable' }), 'sorgente');
    must(await O.post('/api/travaso/finance/run', {}), 'travaso finance'); must(await O.post('/api/travaso/finance/live', {}), 'finance LIVE');
    for (const k of ['orders', 'contracts']) must(await O.post(`/api/travaso/${k}/run`, {}), k);
    const cn = (await db.query(`INSERT INTO bank_connections (aspsp_name, state, status) VALUES ('Banca di Prova', 'st-prova', 'ATTIVA') RETURNING id`)).rows[0].id;
    await db.query(`INSERT INTO bank_accounts (connection_id, uid, iban, name, saldo, saldo_at) VALUES ($1, 'u1', 'IT60X0542811101000000123456', 'Conto ordinario', 50000, now())`, [cn]);
  }, { timeout: 240000 });
  after(async () => { if (lf) await db?.query(`DROP DATABASE IF EXISTS ${lf} WITH (FORCE)`).catch(() => {}); await db?.end().catch(() => {}); await S?.stop(); });

  test('riconciliazione: fattura del fornitore proposta, commissioni dal testo, chiusura a mano e riapertura', async () => {
    const sup = (await db.query(`INSERT INTO orders.suppliers (code, name) VALUES ('SILVAPROVA', 'Silva Diagnostici S.r.l.') RETURNING id`)).rows[0].id;
    await db.query(`INSERT INTO orders.supplier_invoices (supplier_id, number, invoice_date, due_date, net, vat, total, status) VALUES ($1, 'FT-100', $2, $3, 1000, 220, 1220, 'APPROVATA'), ($1, 'FT-101', $2, $4, 500, 110, 610, 'CONFORME')`, [sup, g(-20), g(10), g(20)]);
    const pagata = await mov(g(-3), -1220, 'SILVA DIAGNOSTICI SRL', 'Saldo fattura FT-100');
    const comm = await mov(g(-2), -4.5, '', 'Commissioni su bonifici');
    const ignoto = await mov(g(-1), -777, 'Mario Rossi', 'pagamento');
    await mov(g(-1), 2500, 'CLIENTE ALFA SPA', 'Saldo fatture');
    const r = must(await O.get(`/api/finance/tesoreria/riconciliazione?da=${g(-30)}&a=${g(0)}`), 'riconciliazione');
    const per = (id) => r.righe.find((x) => Number(x.id) === id);
    assert.equal(per(pagata).stato, 'PROPOSTO'); assert.equal(per(pagata).proposta.rif_tipo, 'FATTURA_FORNITORE'); assert.match(per(pagata).proposta.per, /FT-100/);
    assert.equal(per(comm).proposta.categoria, 'COMMISSIONI');
    assert.equal(per(ignoto).stato, 'APERTO');
    assert.equal(r.totali.aperti.n, 2); assert.equal(r.totali.proposti.n, 2);
    assert.match(r.conti[0].iban, /^IT60 … 3456$/, 'IBAN mascherato');
    assert.ok(!JSON.stringify(r).includes('IT60X0542811101000000123456'));
    assert.equal(must(await O.post('/api/finance/tesoreria/conferma-proposte', { da: g(-30), a: g(0), ids: [pagata, comm] }), 'conferma').confermati, 2);
    assert.equal((await O.post(`/api/finance/tesoreria/movimenti/${ignoto}/chiudi`, { categoria: 'INCASSO_POS' })).s, 400, 'categoria di entrata su un\'uscita');
    must(await O.post(`/api/finance/tesoreria/movimenti/${ignoto}/chiudi`, { categoria: 'ALTRO', nota: 'Rimborso a un paziente', site_id: D.site.pp1 }), 'chiudi');
    const r2 = must(await O.get(`/api/finance/tesoreria/riconciliazione?da=${g(-30)}&a=${g(0)}`), 'riconciliazione 2');
    assert.equal(r2.totali.chiusi.n, 3); assert.equal(r2.totali.aperti.n, 1);
    assert.equal(r2.per_categoria.find((x) => x.categoria === 'FORNITORE').uscite, 1220);
    must(await O.post(`/api/finance/tesoreria/movimenti/${ignoto}/riapri`, {}), 'riapri');
    assert.equal((await O.post(`/api/finance/tesoreria/movimenti/${ignoto}/riapri`, {})).s, 404);
  });

  test('impegni e previsione: fatture non pagate alla scadenza, saldo dai conti, 13 settimane', async () => {
    const i = must(await O.get('/api/finance/impegni'), 'impegni');
    const f = i.righe.filter((x) => x.tipo === 'FORNITORE');
    assert.equal(f.length, 2); assert.equal(i.per_tipo.FORNITORE.importo, 1830);
    assert.ok(f.find((x) => /FT-100/.test(x.descrizione)).certo); assert.match(f.find((x) => /FT-101/.test(x.descrizione)).descrizione, /da approvare in Ordini/);
    const p = must(await O.get('/api/finance/tesoreria/previsione'), 'previsione');
    assert.equal(p.saldo, 50000); assert.equal(p.settimane.length, 13);
    assert.equal(p.entrata_settimanale, 312.5, '2.500 di entrate in 8 settimane');
    const uscite = p.settimane.reduce((s, x) => s + x.uscite, 0);
    assert.equal(Math.round(uscite), 1830);
    assert.ok(p.settimane[12].saldo_fine > 50000);
  });

  test('conto economico: fatture dei fornitori tra i costi, budget di sede, personale come totale e riservato', async () => {
    const anno = Number(g(-20).slice(0, 4));
    must(await O.put('/api/finance/controllo/budget', { anno, righe: [{ site_id: D.site.pp1, ricavi: 120000, costi: 60000 }] }), 'budget');
    const d = must(await O.get(`/api/finance/controllo/conto-economico?anno=${anno}`), 'conto');
    assert.equal(d.personale, 'TOTALE');
    const tutte = [...d.colonne.map((c) => c.voci.fornitori), d.centrali.voci.fornitori];
    assert.equal(tutte.reduce((s, v) => s + (v?.importo ?? v?.totale ?? 0), 0), 1830, 'le due fatture sono costo per data della fattura');
    const pp1 = d.colonne.find((c) => c.sede.id === D.site.pp1);
    assert.ok(pp1.budget && pp1.budget.ricavi > 0); assert.equal(typeof pp1.margine_diretto, 'number');
    assert.ok(d.totale.budget);
    const b = must(await O.get(`/api/finance/controllo/budget?anno=${anno}`), 'leggi budget');
    assert.equal(b.sedi.find((s) => s.id === D.site.pp1).ricavi, 120000);
    const o = must(await O.get('/api/finance/oggi'), 'oggi');
    assert.equal(o.conti.saldo, 50000); assert.ok(o.scadenze.n >= 2); assert.ok(o.conto && !o.conto.errore, o.conto?.errore);
    assert.ok(o.movimenti.aperti.n >= 1);
  });
});

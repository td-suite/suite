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
  test('sede non ancora attiva: ciò che è datato prima dell\'apertura esce dal conto', () => {
    const ap = new Map([[7, { dal: '2027-02-01', mai: false }], [8, { dal: null, mai: true }]]);
    const r = CE.soloSediAttive([{ site_id: 7, data: '2027-01-15', importo: 100 }, { site_id: 7, data: '2027-01', importo: 50 }, { site_id: 7, data: '2027-02', importo: 30 }, { site_id: 7, data: '2027-02-01', importo: 20 },
      { site_id: 8, data: '2027-06-01', importo: 9 }, { site_id: 1, data: '2026-01-01', importo: 5 }, { site_id: null, data: '', importo: 4 }, { site_id: 7, data: '', importo: 3 }], ap, '2027-01-31');
    assert.deepEqual(r.movimenti.map((m) => m.importo), [30, 20, 5, 4]); assert.equal(r.esclusi.n, 4); assert.equal(r.esclusi.importo, 162);
    assert.equal(CE.dopo('2026-04-01', '2027-02-01'), '2027-02-01'); assert.equal(CE.dopo(null, '2027-02-01'), '2027-02-01');
  });
  test('bolli della cassa: un valore impossibile resta non letto, mai un numero sbagliato', async () => {
    const G = await import('../src/modules/cash/lib/gestionale.js');
    assert.ok(G.bolloValido(0, 190)); assert.ok(G.bolloValido(2, 190)); assert.ok(!G.bolloValido(190, 190), 'il bollo non è mai il totale'); assert.ok(!G.bolloValido(22, 100));
    assert.ok(G.bolliPlausibili(26, 1000)); assert.ok(G.bolliPlausibili(null, 500)); assert.ok(!G.bolliPlausibili(190, 190));
    assert.equal(G.extractCashFigures('Totale incassato 190,00\nTotale bolli 190,00').stamps, null);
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

  test('Finance e Recupero Crediti parlano: una sola verità sulle entrate', async () => {
    const pos = await mov(g(-2), 640, 'NEXI', 'ACCREDITO POS'); const cli = await mov(g(-2), 5000, 'CLINICA BETA SRL', 'Saldo fatture'); const altro = await mov(g(-2), 90, 'Rossi', 'restituzione');
    await db.query(`INSERT INTO crediti.movimenti (bank_transaction_id, stato) VALUES ($1, 'DA_ABBINARE'), ($2, 'DA_ABBINARE')`, [cli, altro]);
    const leggi = async () => must(await O.get(`/api/finance/tesoreria/riconciliazione?da=${g(-5)}&a=${g(0)}`), 'ric');
    let r = await leggi(); const per = (id) => r.righe.find((x) => Number(x.id) === id);
    assert.equal(r.crediti.attivo, true); assert.equal(per(cli).in_crediti, true); assert.equal(r.crediti.da_abbinare, 2);
    assert.equal((await O.post(`/api/finance/tesoreria/movimenti/${cli}/chiudi`, { categoria: 'INCASSO_CLIENTI' })).s, 400, 'gli incassi dei clienti si abbinano nel Recupero Crediti');
    // classificata qui come POS: nel Recupero Crediti esce dai bonifici da abbinare
    must(await O.post(`/api/finance/tesoreria/movimenti/${pos}/chiudi`, { categoria: 'INCASSO_POS' }), 'pos');
    let c = (await db.query('SELECT stato, nota FROM crediti.movimenti WHERE bank_transaction_id = $1', [pos])).rows[0];
    assert.equal(c.stato, 'IGNORATO'); assert.match(c.nota, /^Tesoreria: Accredito POS/);
    must(await O.post(`/api/finance/tesoreria/movimenti/${pos}/riapri`, {}), 'riapri');
    assert.equal((await db.query('SELECT stato FROM crediti.movimenti WHERE bank_transaction_id = $1', [pos])).rows[0].stato, 'DA_ABBINARE');
    // qualificata nel Recupero Crediti: qui è chiusa con la stessa spiegazione
    must(await O.post(`/api/crediti/movimenti/${altro}/ignora`, { nota: 'Restituzione di un anticipo' }), 'ignora in crediti');
    r = await leggi(); assert.equal(per(altro).stato, 'CHIUSO'); assert.match(per(altro).nota, /Recupero Crediti: Restituzione/);
    // abbinata a fatture lì: chiusa qui e non più modificabile da qui
    await db.query(`UPDATE crediti.movimenti SET stato = 'ABBINATO' WHERE bank_transaction_id = $1`, [cli]);
    r = await leggi(); assert.equal(per(cli).stato, 'CHIUSO'); assert.equal(per(cli).categoria, 'INCASSO_CLIENTI');
    assert.equal((await O.post(`/api/finance/tesoreria/movimenti/${cli}/chiudi`, { categoria: 'ALTRO' })).s, 400);
  });


  test('sede che apre in futuro: il suo personale non è né sulla sede né tra i costi centrali, né tra gli stipendi', async () => {
    const anno = Number(g(0).slice(0, 4));
    const td = (await db.query('SELECT organization_id FROM public.sites WHERE id = $1', [D.site.pp1])).rows[0].organization_id;
    const futura = must(await O.post('/api/sites', { code: 'FUT', name: 'Sede Futura', kind: 'PUNTO_PRELIEVI', organization_id: td }), 'sede').id;
    await db.query(`UPDATE public.sites SET opened_at = $2 WHERE id = $1`, [futura, g(40)]);
    const leggi = async () => { const d = must(await O.get(`/api/finance/controllo/conto-economico?anno=${anno}`), 'conto'); return { d, tot: d.colonne.reduce((s, c) => s + c.voci.personale.importo, 0) + d.centrali.voci.personale.importo }; };
    const prima = (await leggi()).tot;
    const stip = async () => must(await O.get('/api/finance/impegni'), 'imp').righe.filter((x) => x.tipo === 'STIPENDI' && x.data <= g(35)).reduce((s, x) => s + x.importo, 0);
    const stipPrima = await stip();
    const pid = must(await O.post('/api/people', { kind: 'DIPENDENTE', status: 'ATTIVO', last_name: 'Futuri', first_name: 'Ada', email: 'ada.futuri@example.org', site_id: futura }), 'persona').id;
    await db.query(`INSERT INTO contracts.employments (resource_id, start_date, ral, work_site_id, contract_type) VALUES ($1, $2, 30000, NULL, 'TIND')`, [pid, `${anno}-01-01`]);
    await db.query('UPDATE public.people SET site_id = $2 WHERE id = $1', [pid, futura]);
    const dopo = await leggi();
    assert.equal(dopo.tot, prima, 'la persona di una sede non ancora attiva non costa');
    assert.ok(!dopo.d.colonne.some((c) => c.sede.id === futura));
    assert.ok(dopo.d.avvisi.some((a) => /Sede Futura/.test(a)), JSON.stringify(dopo.d.avvisi));
    assert.equal(await stip(), stipPrima, 'né entra negli stipendi prima dell\'apertura');
    // la stessa persona, con la sede aperta, costa: la sede di lavoro viene dall'anagrafica quando il contratto non la indica
    await db.query(`UPDATE public.sites SET opened_at = $2 WHERE id = $1`, [futura, `${anno}-01-01`]);
    const aperta = await leggi();
    assert.ok(aperta.tot > prima); assert.ok(aperta.d.colonne.find((c) => c.sede.id === futura).voci.personale.importo > 0, 'sulla sede, non tra i centrali');
  });
});

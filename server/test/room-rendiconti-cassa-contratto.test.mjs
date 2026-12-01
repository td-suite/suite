// v0.99.45 · Room, rendiconti (CEO, 01/12/2026): "prepara versione con il tipo di cassa. lo impostiamo direttamente in gestione del
// personale sul contratto! E quindi di conseguenza viene preso qui su Rendiconti."
// 1) Regime, cassa, IVA e ritenuta si impostano sull'incarico LP in Gestione del Personale; i rendiconti di Room li leggono da lì.
// 2) La cassa non è mai una ritenuta: si somma al compenso. Il tipo decide la base della ritenuta: cassa professionale fuori,
//    rivalsa INPS gestione separata dentro.
// 3) Salvando il contratto, i rendiconti ancora aperti della persona si ricalcolano; approvati e inviati no.
// Parte pura sempre; parte d'integrazione su un database temporaneo solo con DATABASE_URL_TEST. Dati solo fittizi.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('Regole pure', () => {
  let F, P;
  before(async () => { F = await import('../src/modules/contracts/lib/fiscaleLp.js'); P = await import('../src/modules/room/lib/personale.js'); });

  test('cassa professionale 4% con ritenuta 20%: la cassa si somma, la ritenuta è sul solo compenso', () => {
    assert.deepEqual(F.calcolaOneri(1000, { cassaPct: 4, cassaTipo: 'PROFESSIONALE', ivaPct: 0, ritPct: 20 }),
      { compenso: 1000, cassa: 40, imponibile: 1040, iva: 0, baseRitenuta: 1000, ritenuta: 200, totaleFattura: 1040, netto: 840 });
  });
  test('rivalsa INPS 4% con IVA 22% e ritenuta 20%: la rivalsa è nella base della ritenuta e dell\'IVA', () => {
    assert.deepEqual(F.calcolaOneri(1000, { cassaPct: 4, cassaTipo: 'RIVALSA_INPS', ivaPct: 22, ritPct: 20 }),
      { compenso: 1000, cassa: 40, imponibile: 1040, iva: 228.8, baseRitenuta: 1040, ritenuta: 208, totaleFattura: 1268.8, netto: 1060.8 });
  });
  test('il caso segnalato: 76 ore a 25 €, ENPAPI 4%, forfettario → fattura 1.976, nessuna ritenuta; mai 1.824', () => {
    const f = F.fiscaleDaContratto({ tax_regime: 'FORFETTARIO', pension_fund: 'ENPAPI', pension_percent: '4.00', vat_percent: null, withholding_percent: null });
    assert.deepEqual(f, { regime: 'FORFETTARIO', cassaCodice: 'ENPAPI', cassaNome: 'ENPAPI', cassaTipo: 'PROFESSIONALE', cassaPct: 4, ivaPct: 0, ritPct: 0 });
    const o = F.calcolaOneri(1900, f);
    assert.deepEqual([o.cassa, o.imponibile, o.ritenuta, o.totaleFattura, o.netto], [76, 1976, 0, 1976, 1976]);
  });
  test('dal contratto: percentuale abituale se non indicata; ENPAM e "nessuna" senza contributo; forfettario azzera IVA e ritenuta', () => {
    assert.equal(F.fiscaleDaContratto(null), null);
    assert.equal(F.fiscaleDaContratto({ tax_regime: null, pension_fund: null, pension_percent: null, vat_percent: null, withholding_percent: null }), null, 'contratto senza dati fiscali: decide la scheda di Room');
    assert.equal(F.fiscaleDaContratto({ pension_fund: 'ENPAB' }).cassaPct, 4);
    assert.equal(F.fiscaleDaContratto({ pension_fund: 'ENPAP' }).cassaPct, 2);
    const m = F.fiscaleDaContratto({ tax_regime: 'ORDINARIO', pension_fund: 'ENPAM', pension_percent: 2, vat_percent: 0, withholding_percent: 20 });
    assert.deepEqual([m.cassaPct, m.cassaTipo, m.ritPct], [0, null, 20]);
    const fo = F.fiscaleDaContratto({ tax_regime: 'FORFETTARIO', pension_fund: 'INPS_GS', vat_percent: 22, withholding_percent: 20 });
    assert.deepEqual([fo.cassaPct, fo.cassaTipo, fo.ivaPct, fo.ritPct], [4, 'RIVALSA_INPS', 0, 0]);
    assert.deepEqual([F.fiscaleDaContratto({ pension_fund: 'ALTRA', pension_percent: 5 }).cassaPct, F.fiscaleDaContratto({ pension_fund: 'ALTRA' }).cassaPct], [5, 0]);
  });
  test('avvisi: il 4% messo come ritenuta viene segnalato; un contratto corretto non dà avvisi', () => {
    const a = F.avvisiFiscali({ tax_regime: 'ORDINARIO', pension_fund: null, pension_percent: null, vat_percent: 0, withholding_percent: 4 });
    assert.equal(a.length, 1); assert.match(a[0], /Ritenuta d'acconto al 4%/); assert.match(a[0], /cassa previdenziale/);
    assert.deepEqual(F.avvisiFiscali({ tax_regime: 'ORDINARIO', pension_fund: 'ENPAPI', pension_percent: 4, vat_percent: 0, withholding_percent: 20 }), []);
    assert.deepEqual(F.avvisiFiscali({ tax_regime: 'FORFETTARIO', pension_fund: 'ENPAPI', pension_percent: 4, vat_percent: 0, withholding_percent: 0 }), []);
    assert.equal(F.avvisiFiscali({ pension_fund: 'ALTRA' }).length, 1);
    assert.equal(F.avvisiFiscali({ pension_percent: 4 }).length, 1);
    assert.equal(F.avvisiFiscali({ pension_fund: 'ENPAPI', pension_percent: 2 }).length, 1);
  });
  test('etichette della riga cassa', () => {
    assert.equal(F.etichettaCassa({ cassaTipo: 'PROFESSIONALE', cassaNome: 'ENPAPI', cassaPct: 4 }), 'Cassa previdenziale ENPAPI 4%');
    assert.equal(F.etichettaCassa({ cassaTipo: 'RIVALSA_INPS', cassaNome: 'INPS gestione separata', cassaPct: 4 }), 'Rivalsa INPS gestione separata 4%');
    assert.equal(F.etichettaCassa({ cassaPct: 4 }), 'Cassa previdenziale 4%');
  });
  test('il contratto prevale sulla scheda di Room; senza dati sul contratto la scheda resta com\'è', () => {
    const prof = { id: 1, dati: { compenso: { tipo: 'ORARIO', tariffaOraria: 25, regime: 'ORDINARIO', cassaPrevidenziale: '', ivaPercent: 0, ritenutaAcconto: '4' } } };
    const pres = (ora_da, ora_a) => ({ id: 1, sede_id: 7, data: '2026-11-16', ora_da, ora_a, stato: 'CONFERMATA' });
    const sbagliato = P.calcolaRendiconto(prof, [pres('08:00', '18:00')]);
    assert.deepEqual([sbagliato.oneri.cassa, sbagliato.oneri.ritenuta, sbagliato.oneri.netto, sbagliato.compenso.fiscaleDa], [0, 10, 240, 'ROOM']);
    const p2 = P.applicaFiscaleContratto(prof, { tax_regime: 'ORDINARIO', pension_fund: 'ENPAPI', pension_percent: 4, vat_percent: 0, withholding_percent: 20 });
    assert.notEqual(p2, prof); assert.equal(prof.dati.compenso.ritenutaAcconto, '4', 'la scheda di Room non viene toccata');
    const c = P.calcolaRendiconto(p2, [pres('08:00', '18:00')]);
    assert.deepEqual(c.oneri, { compenso: 250, cassa: 10, imponibile: 260, iva: 0, baseRitenuta: 250, ritenuta: 50, totaleFattura: 260, netto: 210 });
    assert.deepEqual([c.compenso.cassaTipo, c.compenso.cassaNome, c.compenso.fiscaleDa, c.compenso.tariffaOraria], ['PROFESSIONALE', 'ENPAPI', 'CONTRATTO', 25]);
    assert.equal(P.applicaFiscaleContratto(prof, null), prof);
    assert.equal(P.applicaFiscaleContratto(prof, { tax_regime: null, pension_fund: null }), prof);
  });
  test('la copia per il browser è identica alla libreria del server', async () => {
    const fs = await import('node:fs');
    assert.equal(fs.readFileSync(new URL('../../web/src/modules/contracts/fiscaleLp.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../src/modules/contracts/lib/fiscaleLp.js', import.meta.url), 'utf8'));
  });
});

describe('Dal contratto ai rendiconti, con la Suite su un database temporaneo', { skip: SALTA }, () => {
  let S, o, db; const id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const rend = async (rid) => must(await o.get(`/api/room/personale/rendiconti/${rid}`), 'rendiconto');
  const conferma = (prof_id, data) => o.post('/api/room/personale/presenze/conferma', { sede_id: id.sede, data, items: [{ prof_id, ora_da: '08:00', ora_a: '18:00', origine: 'EXTRA' }] });
  const lpBase = { discipline: 'Infermieristica', activities: [], degrees: [], fees: [], auto_renew: true, notice_days: 30 };
  before(async () => {
    S = await avviaSuite();
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/contracts/run', {}), 'avvio Gestione del Personale');
    must(await o.post('/api/travaso/room/run', {}), 'avvio Room');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    id.sede = (await uno(`INSERT INTO public.sites (code, name, kind, city, province) VALUES ('POL-C', 'Poliambulatorio Cassa', 'POLIAMBULATORIO', 'Firenze', 'FI') RETURNING id`)).id;
    const persona = async (cognome, conContratto) => { const pid = (await uno(`INSERT INTO public.people (kind, status, last_name, first_name, email) VALUES ('LP', 'ATTIVO', $1, 'Prova', $2) RETURNING id`, [cognome, `${cognome.toLowerCase()}@esempio.test`])).id;
      // scheda di Room compilata come nel caso segnalato: il 4% nel campo della ritenuta, cassa vuota
      await db.query(`INSERT INTO room.person_ext (person_id, tipo, profilo, dati) VALUES ($1, 'sanitario', 'Infermiere', $2)`, [pid, JSON.stringify({ sediAbilitate: [id.sede], compenso: { tipo: 'ORARIO', tariffaOraria: 25, regime: 'ORDINARIO', cassaPrevidenziale: '', ivaPercent: 0, ritenutaAcconto: '4' } })]);
      if (conContratto) await db.query(`INSERT INTO contracts.lp_contracts (resource_id, discipline) VALUES ($1, 'Infermieristica')`, [pid]);
      return pid; };
    id.a = await persona('Gamma', true); id.b = await persona('Delta', false); id.c = await persona('Epsilon', true);
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('contratto senza dati fiscali: il rendiconto usa la scheda di Room (4% trattato da ritenuta, come oggi)', async () => {
    must(await conferma(id.a, '2026-11-16'), 'conferma'); must(await conferma(id.a, '2026-11-17'), 'conferma');
    must(await o.post('/api/room/personale/rendiconti/genera', { mese: '2026-11', prof_ids: [id.a] }), 'genera');
    id.rend = (await uno('SELECT id FROM room.rendiconti WHERE prof_id=$1 AND mese=$2', [id.a, '2026-11'])).id;
    const r = await rend(id.rend);
    assert.deepEqual([r.dettaglio.oneri.compenso, r.dettaglio.oneri.cassa, r.dettaglio.oneri.ritenuta, r.dettaglio.oneri.netto, r.dettaglio.compenso.fiscaleDa], [500, 0, 20, 480, 'ROOM']);
    const p = must(await o.get(`/api/room/personale/professionisti/${id.a}`), 'scheda');
    assert.deepEqual([p.fiscaleContratto, p.haContrattoLp, p.fiscaleAvvisi], [null, true, []]);
  });

  test('imposto ENPAPI 4% e forfettario sul contratto: la bozza si ricalcola subito, la cassa si somma e non c\'è ritenuta', async () => {
    const r1 = must(await o.put(`/api/contracts/resources/${id.a}/lp`, { ...lpBase, tax_regime: 'FORFETTARIO', pension_fund: 'ENPAPI', pension_percent: 4, vat_percent: 0, withholding_percent: 0 }), 'salva contratto');
    assert.equal(r1.rendicontiRicalcolati, 1);
    const r = await rend(id.rend);
    assert.deepEqual(r.dettaglio.oneri, { compenso: 500, cassa: 20, imponibile: 520, iva: 0, baseRitenuta: 500, ritenuta: 0, totaleFattura: 520, netto: 520 });
    assert.deepEqual([r.dettaglio.compenso.cassaTipo, r.dettaglio.compenso.cassaNome, r.dettaglio.compenso.cassaPct, r.dettaglio.compenso.regime, r.dettaglio.compenso.fiscaleDa], ['PROFESSIONALE', 'ENPAPI', 4, 'FORFETTARIO', 'CONTRATTO']);
    assert.equal(Number(r.importo), 520); assert.equal(r.stato, 'BOZZA');
    const lp = await uno('SELECT tax_regime, pension_fund, pension_percent, vat_percent, withholding_percent FROM contracts.lp_contracts WHERE resource_id=$1', [id.a]);
    assert.deepEqual([lp.tax_regime, lp.pension_fund, Number(lp.pension_percent), Number(lp.vat_percent), Number(lp.withholding_percent)], ['FORFETTARIO', 'ENPAPI', 4, 0, 0]);
    const p = must(await o.get(`/api/room/personale/professionisti/${id.a}`), 'scheda');
    assert.deepEqual(p.fiscaleContratto, { regime: 'FORFETTARIO', cassaCodice: 'ENPAPI', cassaNome: 'ENPAPI', cassaTipo: 'PROFESSIONALE', cassaPct: 4, ivaPct: 0, ritPct: 0 });
    const scheda = await uno('SELECT dati FROM room.person_ext WHERE person_id=$1', [id.a]);
    assert.equal(scheda.dati.compenso.ritenutaAcconto, '4', 'la scheda di Room non viene riscritta: semplicemente non conta più');
  });

  test('ordinario con ENPAPI 4% e ritenuta 20%: ritenuta sul solo compenso; con rivalsa INPS la base comprende la rivalsa', async () => {
    must(await o.put(`/api/contracts/resources/${id.a}/lp`, { ...lpBase, tax_regime: 'ORDINARIO', pension_fund: 'ENPAPI', pension_percent: 4, vat_percent: 0, withholding_percent: 20 }), 'salva contratto');
    assert.deepEqual((await rend(id.rend)).dettaglio.oneri, { compenso: 500, cassa: 20, imponibile: 520, iva: 0, baseRitenuta: 500, ritenuta: 100, totaleFattura: 520, netto: 420 });
    must(await o.put(`/api/contracts/resources/${id.a}/lp`, { ...lpBase, tax_regime: 'ORDINARIO', pension_fund: 'INPS_GS', pension_percent: 4, vat_percent: 22, withholding_percent: 20 }), 'salva contratto');
    const r = await rend(id.rend);
    assert.deepEqual(r.dettaglio.oneri, { compenso: 500, cassa: 20, imponibile: 520, iva: 114.4, baseRitenuta: 520, ritenuta: 104, totaleFattura: 634.4, netto: 530.4 });
    assert.equal(r.dettaglio.compenso.cassaTipo, 'RIVALSA_INPS');
  });

  test('un rendiconto approvato non si ricalcola quando cambia il contratto; uno nuovo prende i dati correnti', async () => {
    must(await conferma(id.c, '2026-11-18'), 'conferma');
    must(await o.put(`/api/contracts/resources/${id.c}/lp`, { ...lpBase, tax_regime: 'FORFETTARIO', pension_fund: 'ENPAPI', pension_percent: 4 }), 'salva contratto');
    must(await o.post('/api/room/personale/rendiconti/genera', { mese: '2026-11', prof_ids: [id.c] }), 'genera');
    const rid = (await uno('SELECT id FROM room.rendiconti WHERE prof_id=$1 AND mese=$2', [id.c, '2026-11'])).id;
    assert.deepEqual([(await rend(rid)).dettaglio.oneri.totaleFattura, (await rend(rid)).dettaglio.oneri.netto], [260, 260]);
    await db.query(`UPDATE room.rendiconti SET stato='APPROVATO' WHERE id=$1`, [rid]);
    const r1 = must(await o.put(`/api/contracts/resources/${id.c}/lp`, { ...lpBase, tax_regime: 'ORDINARIO', pension_fund: 'ENPAPI', pension_percent: 4, vat_percent: 0, withholding_percent: 20 }), 'salva contratto');
    assert.equal(r1.rendicontiRicalcolati, 0);
    assert.equal((await rend(rid)).dettaglio.oneri.netto, 260, 'approvato: resta quello approvato');
  });

  test('chi non ha un incarico LP continua con la scheda di Room; valori fuori elenco rifiutati', async () => {
    must(await conferma(id.b, '2026-11-19'), 'conferma');
    must(await o.post('/api/room/personale/rendiconti/genera', { mese: '2026-11', prof_ids: [id.b] }), 'genera');
    const rid = (await uno('SELECT id FROM room.rendiconti WHERE prof_id=$1 AND mese=$2', [id.b, '2026-11'])).id;
    assert.equal((await rend(rid)).dettaglio.compenso.fiscaleDa, 'ROOM');
    const p = must(await o.get(`/api/room/personale/professionisti/${id.b}`), 'scheda');
    assert.deepEqual([p.fiscaleContratto, p.haContrattoLp], [null, false]);
    assert.equal((await o.put(`/api/contracts/resources/${id.a}/lp`, { ...lpBase, pension_fund: 'INVENTATA' })).s, 400);
    assert.equal((await o.put(`/api/contracts/resources/${id.a}/lp`, { ...lpBase, pension_percent: 80 })).s, 400);
  });
});

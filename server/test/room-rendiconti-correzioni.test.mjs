// v0.99.42 · Room, rendiconti (CEO, 01/12/2026).
// 1) Dal Responsabile del personale sanitario in su (RESP_SAN, ADMIN) si possono correggere le presenze già confermate dai gestori di
//    sede anche quando sono in un rendiconto, finché il rendiconto non è approvato e inviato: il rendiconto si ricalcola da solo e la
//    correzione resta nel registro. Per i gestori di sede la presenza in un rendiconto resta bloccata. Un rendiconto approvato ma non
//    inviato si riapre (torna in bozza, l'approvazione decade).
// 2) La cassa previdenziale (4%) non è una ritenuta: si somma al compenso e forma l'imponibile, su cui si calcolano IVA e ritenuta.
// Parte pura sempre; parte d'integrazione con la Suite vera su un database temporaneo solo con DATABASE_URL_TEST. Dati solo fittizi.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('Regole pure', () => {
  let P, A;
  before(async () => { P = await import('../src/modules/room/lib/personale.js'); A = await import('../src/modules/room/lib/access.js'); });
  const prof = (compenso) => ({ dati: { compenso } });
  const pres = (ora_da, ora_a, stato = 'CONFERMATA') => ({ id: 1, sede_id: 7, data: '2026-11-16', ora_da, ora_a, stato });

  test('la cassa previdenziale si somma al compenso e forma l\'imponibile; IVA e ritenuta si calcolano sull\'imponibile', () => {
    // 40 ore a 25 €: compenso 1.000; cassa 4% = 40; imponibile 1.040; IVA 22% = 228,80; ritenuta 20% = 208; fattura 1.268,80; netto 1.060,80
    const c = P.calcolaRendiconto(prof({ tipo: 'ORARIO', tariffaOraria: 25, cassaPrevidenziale: 4, ivaPercent: 22, ritenutaAcconto: 20 }), [pres('08:00', '18:00'), pres('08:00', '18:00'), pres('08:00', '18:00'), pres('08:00', '18:00')]);
    assert.deepEqual(c.oneri, { compenso: 1000, cassa: 40, imponibile: 1040, iva: 228.8, baseRitenuta: 1040, ritenuta: 208, totaleFattura: 1268.8, netto: 1060.8 });
    assert.equal(c.importo, 1040, 'l\'importo del rendiconto è l\'imponibile, cassa compresa');
    assert.equal(c.ore, 40);
  });
  test('forfettario con cassa 4%: imponibile = compenso + cassa, niente IVA né ritenuta', () => {
    const c = P.calcolaRendiconto(prof({ tipo: 'ORARIO', tariffaOraria: 30, cassaPrevidenziale: 4, ivaPercent: 0, ritenutaAcconto: 0 }), [pres('08:00', '13:00')]);
    assert.deepEqual(c.oneri, { compenso: 150, cassa: 6, imponibile: 156, iva: 0, baseRitenuta: 156, ritenuta: 0, totaleFattura: 156, netto: 156 });
  });
  test('senza cassa nulla cambia: imponibile = compenso; compenso fisso: la cassa si somma al fisso', () => {
    const c = P.calcolaRendiconto(prof({ tipo: 'ORARIO', tariffaOraria: 20, ritenutaAcconto: 20 }), [pres('09:00', '13:00'), pres('09:00', '13:00', 'ASSENTE')]);
    assert.deepEqual(c.oneri, { compenso: 80, cassa: 0, imponibile: 80, iva: 0, baseRitenuta: 80, ritenuta: 16, totaleFattura: 80, netto: 64 });
    const f = P.calcolaRendiconto(prof({ tipo: 'FISSO', fissoMensile: 2000, cassaPrevidenziale: 4, ritenutaAcconto: 20 }), [pres('09:00', '13:00')]);
    assert.deepEqual(f.oneri, { compenso: 2000, cassa: 80, imponibile: 2080, iva: 0, baseRitenuta: 2080, ritenuta: 416, totaleFattura: 2080, netto: 1664 });
  });
  test('chi può correggere una presenza già in un rendiconto: RESP_SAN e ADMIN, solo a rendiconto aperto', () => {
    for (const role of ['RESP_SAN', 'ADMIN']) {
      for (const st of ['BOZZA', 'DA_APPROVARE', 'RESPINTO']) assert.equal(A.canModificarePresenzaInRendiconto({ role }, st), true, `${role} ${st}`);
      for (const st of ['APPROVATO', 'INVIATO', null, undefined]) assert.equal(A.canModificarePresenzaInRendiconto({ role }, st), false, `${role} ${st}`);
    }
    for (const role of ['PLANNER', 'VIEWER', 'PROF', undefined]) assert.equal(A.canModificarePresenzaInRendiconto({ role }, 'BOZZA'), false, `${role}: sotto il Responsabile sanitario resta bloccata`);
    assert.equal(A.canModificarePresenzaInRendiconto(null, 'BOZZA'), false);
  });
});

describe('Correzione delle presenze in un rendiconto aperto, con la Suite su un database temporaneo', { skip: SALTA }, () => {
  let S, o, db; const id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const giorno = async (data = '2026-11-16') => must(await o.get(`/api/room/personale/presenze/giorno?sede_id=${id.sede}&data=${data}`), 'giornata');
  const rend = async () => must(await o.get(`/api/room/personale/rendiconti/${id.rend}`), 'rendiconto');
  const conferma = (items, data = '2026-11-16') => o.post('/api/room/personale/presenze/conferma', { sede_id: id.sede, data, items });
  before(async () => {
    S = await avviaSuite();
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/room/run', {}), 'avvio Room');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    id.sede = (await uno(`INSERT INTO public.sites (code, name, kind, city, province) VALUES ('POL-T', 'Poliambulatorio Prova', 'POLIAMBULATORIO', 'Firenze', 'FI') RETURNING id`)).id;
    const persona = async (cognome) => { const pid = (await uno(`INSERT INTO public.people (kind, status, last_name, first_name, email) VALUES ('LP', 'ATTIVO', $1, 'Prova', $2) RETURNING id`, [cognome, `${cognome.toLowerCase()}@esempio.test`])).id;
      await db.query(`INSERT INTO room.person_ext (person_id, tipo, profilo, dati) VALUES ($1, 'sanitario', 'Infermiere', $2)`, [pid, JSON.stringify({ sediAbilitate: [id.sede], compenso: { tipo: 'ORARIO', tariffaOraria: 25, cassaPrevidenziale: 4, ivaPercent: 0, ritenutaAcconto: 20 } })]); return pid; };
    id.a = await persona('Alfa'); id.b = await persona('Beta');
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('rendiconto generato: la cassa è nell\'imponibile; la presenza risulta in rendiconto ma correggibile dalla gestione', async () => {
    must(await conferma([{ prof_id: id.a, ora_da: '08:00', ora_a: '12:00', origine: 'EXTRA' }]), 'conferma');
    must(await conferma([{ prof_id: id.a, ora_da: '08:00', ora_a: '14:00', origine: 'EXTRA' }], '2026-11-17'), 'conferma');
    assert.deepEqual(must(await o.post('/api/room/personale/rendiconti/genera', { mese: '2026-11', prof_ids: [id.a] }), 'genera'), { created: 1, updated: 0 });
    id.rend = (await uno('SELECT id FROM room.rendiconti WHERE prof_id=$1 AND mese=$2', [id.a, '2026-11'])).id;
    const r = await rend();
    // 10 ore a 25 € = 250; cassa 4% = 10; imponibile 260; ritenuta 20% = 52; netto 208
    assert.deepEqual(r.dettaglio.oneri, { compenso: 250, cassa: 10, imponibile: 260, iva: 0, baseRitenuta: 260, ritenuta: 52, totaleFattura: 260, netto: 208 });
    assert.equal(Number(r.importo), 260); assert.equal(Number(r.ore), 10);
    const g = await giorno(); id.p1 = g.presenze[0].id;
    assert.deepEqual([g.presenze[0].rendiconto_stato, g.presenze[0].modificabile, g.locked], ['BOZZA', true, false]);
  });

  test('correzione dell\'orario a rendiconto in bozza: il rendiconto si ricalcola, lo stato resta, il registro la riporta', async () => {
    const r1 = must(await conferma([{ id: id.p1, prof_id: id.a, ora_da: '08:00', ora_a: '10:00', origine: 'EXTRA', nota: 'uscita anticipata' }]), 'correzione');
    assert.equal(r1.rendicontiRicalcolati, 1);
    const r = await rend();
    assert.deepEqual([r.stato, Number(r.ore), Number(r.importo), r.dettaglio.oneri.compenso, r.dettaglio.oneri.cassa], ['BOZZA', 8, 208, 200, 8]);
    assert.equal(r.dettaglio.righe.find((x) => x.presenzaId === id.p1).oraA, '10:00');
    const a = await uno(`SELECT data FROM room.audit_log WHERE action='PRESENZE_CORREZIONE_IN_RENDICONTO' ORDER BY id DESC LIMIT 1`);
    assert.deepEqual([a.data.corrette[0].prima.ora_a, a.data.corrette[0].dopo.ora_a, a.data.rendiconti], ['12:00', '10:00', [id.rend]]);
    // riproposta senza modifiche: non tocca la conferma e non ricalcola
    assert.equal(must(await conferma([{ id: id.p1, prof_id: id.a, ora_da: '08:00', ora_a: '10:00', origine: 'EXTRA', nota: 'uscita anticipata' }]), 'riproposta').rendicontiRicalcolati, 0);
  });

  test('a rendiconto "Da approvare": assenza, presenza nuova e rimozione si riflettono subito nel rendiconto', async () => {
    must(await o.post(`/api/room/personale/rendiconti/${id.rend}/stato`, { stato: 'DA_APPROVARE' }), 'in approvazione');
    must(await conferma([{ id: id.p1, prof_id: id.a, ora_da: '08:00', ora_a: '10:00', stato: 'ASSENTE', origine: 'EXTRA' }]), 'assente');
    let r = await rend(); assert.deepEqual([r.stato, Number(r.ore), r.dettaglio.oneri.imponibile], ['DA_APPROVARE', 6, 156]);
    const n = must(await conferma([{ prof_id: id.a, ora_da: '15:00', ora_a: '17:00', origine: 'EXTRA' }], '2026-11-18'), 'presenza nuova');
    r = await rend(); assert.deepEqual([Number(r.ore), r.dettaglio.oneri.imponibile], [8, 208]);
    assert.equal((await uno('SELECT rendiconto_id FROM room.presenze WHERE id=$1', [n.ids[0]])).rendiconto_id, id.rend, 'la presenza nuova entra nel rendiconto aperto');
    assert.equal(must(await o.del(`/api/room/personale/presenze/${n.ids[0]}`), 'rimozione').rendicontiRicalcolati, 1);
    r = await rend(); assert.deepEqual([Number(r.ore), r.dettaglio.oneri.imponibile], [6, 156]);
  });

  test('cambio di persona: la presenza esce dal rendiconto della prima e non entra in rendiconti chiusi', async () => {
    must(await conferma([{ id: id.p1, prof_id: id.b, ora_da: '08:00', ora_a: '10:00', stato: 'CONFERMATA', origine: 'EXTRA' }]), 'cambio persona');
    assert.equal((await uno('SELECT rendiconto_id FROM room.presenze WHERE id=$1', [id.p1])).rendiconto_id, null);
    assert.equal(Number((await rend()).ore), 6);
    must(await conferma([{ id: id.p1, prof_id: id.a, ora_da: '08:00', ora_a: '10:00', stato: 'CONFERMATA', origine: 'EXTRA' }]), 'ritorno');
    await db.query('UPDATE room.presenze SET rendiconto_id=$2 WHERE id=$1', [id.p1, id.rend]);
    must(await o.post('/api/room/personale/rendiconti/genera', { mese: '2026-11', prof_ids: [id.a] }), 'non rigenera un rendiconto da approvare');
  });

  test('rendiconto approvato: presenze bloccate anche per la gestione; "Riapri" fa decadere l\'approvazione e sblocca', async () => {
    must(await o.post(`/api/room/personale/rendiconti/${id.rend}/approva`, { invia: false }), 'approva senza invio');
    assert.equal((await rend()).stato, 'APPROVATO');
    const g = await giorno(); assert.deepEqual([g.presenze.find((x) => x.id === id.p1).modificabile, g.locked], [false, true]);
    const ko = await conferma([{ id: id.p1, prof_id: id.a, ora_da: '08:00', ora_a: '11:00', origine: 'EXTRA' }]);
    assert.equal(ko.s, 400); assert.match(ko.text, /già approvato o inviato/);
    const kd = await o.del(`/api/room/personale/presenze/${id.p1}`); assert.equal(kd.s, 400);
    must(await o.post(`/api/room/personale/rendiconti/${id.rend}/stato`, { stato: 'BOZZA' }), 'riapri');
    let r = await rend(); assert.deepEqual([r.stato, r.approvato_da, r.approvato_at], ['BOZZA', null, null]);
    must(await conferma([{ id: id.p1, prof_id: id.a, ora_da: '08:00', ora_a: '11:00', origine: 'EXTRA' }]), 'correzione dopo la riapertura');
    r = await rend(); assert.equal(r.dettaglio.righe.find((x) => x.presenzaId === id.p1).ore, 3);
  });

  test('rendiconto inviato: nessuna correzione, nessuna riapertura', async () => {
    await db.query("UPDATE room.rendiconti SET stato='INVIATO', inviato_at=now() WHERE id=$1", [id.rend]);
    assert.equal((await conferma([{ id: id.p1, prof_id: id.a, ora_da: '08:00', ora_a: '12:00', origine: 'EXTRA' }])).s, 400);
    assert.equal((await o.post(`/api/room/personale/rendiconti/${id.rend}/stato`, { stato: 'BOZZA' })).s, 400);
  });
});

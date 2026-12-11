// v0.99.70 · Room Planning, prestazioni dei professionisti da TuoTempo (CEO, 11/12/2026): "Da TuoTempo vorrei prendere l'associazione
// medico-prestazione già contenuta nelle API e abbinarle al personale di ogni sede in Room, sezione Attività Specialistica. In questo
// [modo] avremo agende allocate in spazi correlate a prestazioni. Sviluppa l'oggetto e collega tutti gli esistenti."
// Finto TuoTempo in processo; Suite su un database temporaneo solo con DATABASE_URL_TEST. Dati e chiave solo fittizi.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('Regola pura: il filtro per risorsa è applicato?', () => {
  test('se ogni risorsa restituisce l\'intero catalogo il filtro è stato ignorato', async () => {
    const { filtroRisorsaApplicato } = await import('../src/modules/retail/lib/tuotempo.js');
    assert.equal(filtroRisorsaApplicato({ R1: ['1', '2'], R2: ['3'] }, 6), true);
    assert.equal(filtroRisorsaApplicato({ R1: ['1', '2', '3', '4', '5', '6'], R2: ['1', '2', '3', '4', '5', '6'] }, 6), false);
    assert.equal(filtroRisorsaApplicato({ R1: ['1', '2', '3', '4', '5', '6'], R2: ['1'] }, 6), true, 'un solo medico che fa tutto non basta a dirlo ignorato');
    assert.equal(filtroRisorsaApplicato({ R1: ['1', '2'] }, 2), true, 'catalogo piccolo o una sola risorsa: non si può dire');
  });
});

function fintoTuotempo() {
  const m = { richieste: [], ignoraFiltro: false };
  const ATT = [['10', 'Visita cardiologica', 'Cardiologia', 30], ['11', 'Ecocardiogramma', 'Cardiologia', 30], ['12', 'ECG', 'Cardiologia', 15], ['20', 'Visita ginecologica', 'Ginecologia', 30], ['21', 'Ecografia transvaginale', 'Ginecologia', 20], ['30', 'Visita dermatologica', 'Dermatologia', 20]];
  const DI = { R1: ['10', '11', '12'], R2: ['20', '21'], R3: ['30'], M1: ['11'] };
  const AREA = { A1: ['10', '11', '20', '21', '30'], A2: ['12'] };
  m.server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const p = u.pathname.replace(/^\/api\/v3\/ist\//, ''); const g = (k) => u.searchParams.get(k);
    m.richieste.push(p + u.search);
    const ok = (righe) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ result: 'OK', return: { results: righe } })); };
    if (req.headers.authorization !== 'Bearer chiave-finta-tt') { res.writeHead(401); return res.end(JSON.stringify({ result: 'ERR', msg: 'not logged in' })); }
    if (p === 'areas') return ok([{ areaid: 'A1', areaTitle: 'Centro Prova Firenze', address: 'Via di Prova 1', cp: '50100', city: 'Firenze' }, { areaid: 'A2', areaTitle: 'Centro Prova Prato', address: 'Via Prato 2', cp: '59100', city: 'Prato' }]);
    if (p === 'activities') {
      let ids = ATT.map((a) => a[0]);
      if (g('areaid')) ids = AREA[g('areaid')] || [];
      if (g('resourceid') && !m.ignoraFiltro) ids = DI[g('resourceid')] || [];
      return ok(ATT.filter((a) => ids.includes(a[0])).map(([activityid, activityTitle, typologyTitle, duration]) => ({ activityid, activityTitle, typologyTitle, typologyid: typologyTitle.slice(0, 3), duration, price: 100, isHidden: activityid === '12' ? 1 : 0 })));
    }
    if (p === 'resources') {
      const tutte = [{ resourceid: 'R1', name: 'Dott. Mario Rossi', email: 'mario.rossi@prova.test', status: 'a', areas: ['A1', 'A2'] }, { resourceid: 'R2', name: 'Dott.ssa Anna Bianchi', email: 'altra@prova.test', status: 'a', areas: ['A1'] },
        { resourceid: 'R3', name: 'Dott. Luca Verdi', email: 'luca.verdi@prova.test', status: 'a', areas: ['A1'] }, { resourceid: 'M1', name: 'Ecografo 1', is_machine: 1, status: 'a', areas: ['A1'] }];
      return ok(g('areaid') ? tutte.filter((r) => r.areas.includes(g('areaid'))) : tutte);
    }
    return ok([]);
  });
  return m;
}

describe('Associazione medico-prestazione di TuoTempo nel personale di Room', { skip: SALTA }, () => {
  let S, o, db, tt; const id = {};
  before(async () => {
    tt = fintoTuotempo(); await new Promise((ok) => tt.server.listen(0, '127.0.0.1', ok));
    S = await avviaSuite({ env: { TUOTEMPO_PAUSA_MS: '0', TUOTEMPO_PAUSA_PAGINE_MS: '0' } });
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    for (const k of ['retail', 'room']) must(await o.post(`/api/travaso/${k}/run`, {}), `avvio ${k}`);
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    must(await o.put('/api/connectors/TUOTEMPO', { enabled: true, base_url: `http://127.0.0.1:${tt.server.address().port}/api/v3`, credentials: { api_key: 'chiave-finta-tt' }, settings: { instance: 'ist' } }), 'connettore');
    id.td = must(await o.post('/api/organizations', { name: 'Toscana Diagnostica S.r.l.', kind: 'SOCIETA', code: 'TD', vat_number: '07528130482' }), 'td').id;
    id.sede = must(await o.post('/api/sites', { code: 'CP-FI', name: 'Centro Prova Firenze', kind: 'POLIAMBULATORIO', organization_id: id.td, address: 'Via di Prova 1', zip: '50100', city: 'Firenze' }), 'sede').id;
    await db.query(`UPDATE public.sites SET opened_at='2026-01-01', legacy_refs = coalesce(legacy_refs, '{}'::jsonb) || '{"tuotempo":"A1"}'::jsonb WHERE id=$1`, [id.sede]);
    const persona = async (cognome, nome, email, rif) => (await db.query(`INSERT INTO public.people (kind, status, last_name, first_name, email, legacy_refs) VALUES ('MEDICO','ATTIVO',$1,$2,$3,$4) RETURNING id`, [cognome, nome, email, rif ? JSON.stringify({ tuotempo: rif }) : '{}'])).rows[0].id;
    id.rossi = await persona('Rossi', 'Mario', 'mario.rossi@prova.test', null);        // proposta per email
    id.bianchi = await persona('Bianchi', 'Anna', 'anna.bianchi@prova.test', 'R2');     // abbinamento confermato
    id.neri = await persona('Neri', 'Paolo', 'paolo.neri@prova.test', null);            // nessuna risorsa TuoTempo
    const riga = (rid, nome, pid) => ({ id: rid, nome, tipo: 'medico', person_id: pid, contratto: 'lp', disp: {} });
    await db.query(`INSERT INTO room.site_ext (site_id, data) VALUES ($1,$2) ON CONFLICT (site_id) DO UPDATE SET data = EXCLUDED.data`, [id.sede, JSON.stringify({ personale: [riga('m1', 'Rossi Mario', id.rossi), riga('m2', 'Bianchi Anna', id.bianchi), riga('m3', 'Neri Paolo', id.neri)], ambulatori: [] })]);
  });
  after(async () => { await db?.end(); await S?.stop(); await new Promise((ok) => tt.server.close(ok)); });

  test('prima dell\'allineamento: nessuna prestazione, nessun errore', async () => {
    const r = must(await o.get(`/api/room/strutture/${id.sede}/prestazioni`), 'prestazioni');
    assert.equal(r.disponibile, true); assert.deepEqual(r.persone, {}); assert.equal(r.letto_al, null);
  });

  test('allineamento: una chiamata per risorsa attiva, strumenti compresi (v0.99.71), coppie salvate', async () => {
    const out = must(await o.post('/api/retail/tuotempo/allinea', {}), 'allinea');
    assert.deepEqual([out.associazioni_risorse, out.associazioni_coppie, out.associazioni_salvate], [4, 7, true]);
    const perRisorsa = tt.richieste.filter((x) => /^activities\?.*resourceid=/.test(x));
    assert.equal(perRisorsa.length, 4); assert.ok(perRisorsa.every((x) => /fields=activityid/.test(x)) && perRisorsa.some((x) => /resourceid=M1/.test(x)));
    assert.equal((await db.query('SELECT count(*)::int AS n FROM retail.tuotempo_risorsa_attivita')).rows[0].n, 7);
  });

  test('Room: prestazioni per professionista, limitate all\'area della sede; proposta e abbinamento confermato distinti', async () => {
    const r = must(await o.get(`/api/room/strutture/${id.sede}/prestazioni`), 'prestazioni');
    assert.equal(r.area.areaid, 'A1'); assert.ok(r.letto_al);
    const rossi = r.persone[id.rossi], bianchi = r.persone[id.bianchi];
    assert.deepEqual(Object.keys(r.righe).sort(), ['m1', 'm2'], 'v0.99.71: le stesse prestazioni anche per riga del personale');
    assert.deepEqual(rossi.risorse.map((x) => [x.resourceid, x.confermato, x.come, x.nella_sede]), [['R1', false, 'EMAIL', true]]);
    assert.deepEqual(rossi.prestazioni.map((x) => [x.titolo, x.tipologia, x.durata, x.nella_sede, x.online]), [['ECG', 'Cardiologia', 15, false, false], ['Ecocardiogramma', 'Cardiologia', 30, true, true], ['Visita cardiologica', 'Cardiologia', 30, true, true]]);
    assert.deepEqual(bianchi.risorse.map((x) => [x.resourceid, x.confermato]), [['R2', true]]);
    assert.deepEqual(bianchi.prestazioni.map((x) => x.titolo), ['Ecografia transvaginale', 'Visita ginecologica']);
    assert.equal(r.persone[id.neri], undefined, 'chi non ha una risorsa TuoTempo non ha prestazioni');
  });

  test('TuoTempo che ignora il filtro per risorsa: nulla viene sovrascritto e l\'allineamento lo dice', async () => {
    tt.ignoraFiltro = true;
    const out = must(await o.post('/api/retail/tuotempo/allinea', {}), 'allinea');
    assert.equal(out.associazioni_salvate, false); assert.match(out.avvisi.join(' '), /filtro resourceid non è applicato/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM retail.tuotempo_risorsa_attivita')).rows[0].n, 7, 'restano le coppie dell\'ultimo allineamento riuscito');
    tt.ignoraFiltro = false;
  });

  // v0.99.71 (CEO, 11/12/2026): "troverai anche Risorse che in realtà sono Strumenti di Diagnostica (tipo RM 0.4T) [...] Nell'abbinamento
  // deve poter essere possibile non solo la persona ma anche un abbinamento tra Risorsa TuoTempo e Attività Specialistica nel widget Room."
  test('abbinamento scelto in Room: uno strumento senza persona prende le prestazioni della sua agenda; la scelta a mano prevale sulla persona', async () => {
    const ag = must(await o.get(`/api/room/strutture/${id.sede}/agende-tuotempo`), 'agende');
    assert.deepEqual(ag.agende.map((a) => [a.resourceid, a.strumento, a.prestazioni, a.nella_sede]).sort(), [['M1', true, 1, true], ['R1', false, 3, true], ['R2', false, 2, true], ['R3', false, 1, true]]);
    assert.equal(ag.agende.find((a) => a.resourceid === 'R2').persona, 'Bianchi Anna');
    const righe = [{ id: 'eco', person_id: null, ttRisorse: ['M1'] }, { id: 'm1', person_id: id.rossi, ttRisorse: ['R3'] }, { id: 'm2', person_id: id.bianchi }, { id: 'vuota', person_id: null, ttRisorse: ['NON-ESISTE'] }];
    const r = must(await o.post(`/api/room/strutture/${id.sede}/prestazioni`, { righe }), 'prestazioni');
    assert.deepEqual(r.righe.eco.risorse.map((x) => [x.resourceid, x.strumento, x.manuale, x.prestazioni]), [['M1', true, true, ['11']]]);
    assert.deepEqual(r.righe.eco.prestazioni.map((x) => [x.titolo, x.agende]), [['Ecocardiogramma', ['Ecografo 1']]]);
    assert.deepEqual(r.righe.m1.risorse.map((x) => [x.resourceid, x.manuale]), [['R3', true]], 'la scelta a mano prevale sulla proposta della persona');
    assert.deepEqual(r.righe.m1.prestazioni.map((x) => x.titolo), ['Visita dermatologica']);
    assert.deepEqual(r.righe.m2.risorse.map((x) => [x.resourceid, x.manuale, x.confermato]), [['R2', false, true]]);
    assert.equal(r.righe.vuota, undefined);
    // la lettura con POST non scrive nulla nella sede
    assert.equal((await db.query(`SELECT data->'personale'->0->'ttRisorse' AS t FROM room.site_ext WHERE site_id=$1`, [id.sede])).rows[0].t, null);
  });

  test('chi non vede la sede non vede le prestazioni', async () => {
    const anonimo = await client(S.base).get(`/api/room/strutture/${id.sede}/prestazioni`);
    assert.ok([401, 403].includes(anonimo.s));
  });
});

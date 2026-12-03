// v0.99.59 (CEO, 03/12/2026): sul PDF del rendiconto mensile i dati a cui intestare la fattura e le scadenze per inviarla.
// I testi stanno nelle Impostazioni di Room; il PDF li legge da /portale/fatturazione (lo legge anche il professionista).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { avviaSuite, client, entra, OWNER, SALTA } from './helpers/suiteTest.mjs';

const QUI = path.dirname(fileURLToPath(import.meta.url));

test('il foglio del rendiconto disegna i due riquadri e li riceve da pdfRendiconto', () => {
  const pdf = fs.readFileSync(path.join(QUI, '../../web/src/modules/room/lib/rendicontoPdf.js'), 'utf8');
  assert.match(pdf, /fatturazione = null/); assert.match(pdf, /Dati per la fatturazione/); assert.match(pdf, /Invio della fattura: scadenze/);
  const lib = fs.readFileSync(path.join(QUI, '../../web/src/modules/room/lib/personale.js'), 'utf8');
  assert.match(lib, /api\.get\('\/portale\/fatturazione'\)/); assert.match(lib, /disegnaRendiconto\(doc, autoTable, r, \{ logo, fatturazione \}\)/);
});

describe('Room: dati per la fatturazione e scadenze del rendiconto', { skip: SALTA }, () => {
  let S, o;
  before(async () => { S = await avviaSuite(); o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale); assert.equal((await o.post('/api/travaso/room/run', {})).s, 200); }, { timeout: 240000 });
  after(async () => { await S?.stop(); });

  test('predefiniti: i dati di Toscana Diagnostica con il codice SDI, nessuna scadenza; si modificano dalle Impostazioni', async () => {
    const a = await o.get('/api/room/portale/fatturazione'); assert.equal(a.s, 200, a.text);
    assert.deepEqual(a.j.dati.split('\n'), ['Toscana Diagnostica S.r.l.', 'Via di Pratignone, 13/4, 50019 Sesto Fiorentino (FI)', 'P.IVA: 07528130482 – C.F.: 07528130482', 'REA FI-709602 – Codice SDI: M5UXCR1', 'Mail: info@toscanadiagnostica.it', 'PEC: toscanadiagnostica@pec.it', 'Web: www.toscanadiagnostica.it']);
    assert.equal(a.j.scadenze, '');
    const imp = (await o.get('/api/room/settings')).j; assert.equal(imp.rendiconto_fatturazione, a.j.dati); assert.equal(imp.rendiconto_scadenze, '');
    assert.equal((await o.put('/api/room/settings', { rendiconto_scadenze: 'Fattura entro il giorno 5 del mese successivo.', rendiconto_fatturazione: `${a.j.dati}\nRiga in più` })).s, 200);
    const b = (await o.get('/api/room/portale/fatturazione')).j;
    assert.equal(b.scadenze, 'Fattura entro il giorno 5 del mese successivo.'); assert.ok(b.dati.endsWith('Riga in più'));
  });
});

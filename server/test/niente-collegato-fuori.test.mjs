// v0.99.72 · Decisione del CEO (12/12/2026): "per me deve tutto stare nella suite. non ci deve più essere niente collegato fuori
// eccetto portale service e sgi per ovvie ragioni di raggiungibilità." Le sorgenti delle dieci app di origine sono spente anche se le
// variabili d'ambiente sono rimaste; nessun modulo ha più un indirizzo esterno; il vecchio lancio porta alla pagina interna.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('Niente collegato fuori dalla Suite', { skip: SALTA }, () => {
  let S, o, db;
  before(async () => {
    // le variabili delle vecchie sorgenti sono ancora nel pannello: non devono avere effetto
    S = await avviaSuite({ env: { LEGACY_CASH_DATABASE_URL: 'postgres://vecchia:app@127.0.0.1:1/cash', LEGACY_ORDERS_DATABASE_URL: 'postgres://vecchia:app@127.0.0.1:1/orders' } });
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    db = new pg.Client({ connectionString: S.url }); await db.connect();
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('nessun modulo ha un indirizzo esterno, nemmeno dopo il riavvio del catalogo', async () => {
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.modules WHERE legacy_url IS NOT NULL OR sso_secret IS NOT NULL')).rows[0].n, 0);
    const mods = must(await o.get('/api/modules'), 'moduli');
    assert.ok(mods.length > 20); assert.ok(mods.every((m) => !m.legacy_url));
  });

  test('le sorgenti delle app di origine risultano non collegate anche con le variabili presenti', async () => {
    const t = must(await o.get('/api/travaso'), 'travaso');
    assert.ok(t.length > 20); assert.deepEqual(t.filter((x) => x.source_enabled).map((x) => x.key), []);
  });

  test('il vecchio lancio verso l\'app esterna porta alla pagina interna del modulo', async () => {
    const r = await fetch(`${S.base}/api/sso/launch/cash?path=/rendiconti`, { headers: { cookie: o.cookie }, redirect: 'manual' });
    assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/cash/rendiconti');
  });
});

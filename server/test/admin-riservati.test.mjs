// Un amministratore (livello ADMIN) non può darsi né dare ad altri un widget riservato: solo il titolare. Domanda del CEO del 28/11/2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { avviaSuite, datiProva, client, entra, SALTA } from './helpers/suiteTest.mjs';

test('ADMIN: nessuna strada per assegnarsi Gestione del Personale', { skip: SALTA }, async () => {
  const S = await avviaSuite();
  try {
    const d = await datiProva(S.base);
    const o = d.o;
    const mk = async (last, email, level) => {
      const p = await o.post('/api/people', { kind: 'DIPENDENTE', status: 'ATTIVO', last_name: last, first_name: 'Prova', email, site_id: d.site.hq });
      assert.ok(p.s < 300, p.text);
      let u = await o.post('/api/users', { person_id: p.j.id, email, level, send_invite: false, grants: [] });
      let id = u.j?.id ?? u.j?.user?.id, pw = u.j?.temporaryPassword;
      if (u.s >= 300) {   // la persona ha già un accesso creato con l'anagrafica: si porta al livello voluto e si reimposta la password
        const l = await o.get(`/api/users?q=${encodeURIComponent(email)}`);
        id = (l.j.rows || l.j.items || l.j.data || l.j).find((x) => x.email === email).id;
        const up = await o.put(`/api/users/${id}`, { level, status: 'ACTIVE', auth_provider: 'LOCAL' }); assert.ok(up.s < 300, up.text);
        const rp = await o.post(`/api/users/${id}/reset-password`, {}); assert.ok(rp.s < 300, rp.text); pw = rp.j.temporaryPassword;
      }
      return { id, pw, person: p.j.id };
    };
    const A = await mk('Admintest', 'ada.admintest@toscanadiagnostica.it', 'ADMIN');
    const U = await mk('Utentetest', 'ugo.utentetest@toscanadiagnostica.it', 'USER');
    assert.ok(A.id && A.pw, 'amministratore creato');
    const a = await entra(client(S.base), 'ada.admintest@toscanadiagnostica.it', A.pw, 'Admin-Test-2026xy');
    const me = await a.get('/api/auth/me');
    assert.equal(me.j.user.level, 'ADMIN');

    // l'amministratore gestisce gli utenti e i widget ordinari
    const ok = await a.put(`/api/users/${U.id}/grants/orders`, { profile: 'VIEWER', scopes: [] });
    console.log('widget ordinario a un altro:', ok.s);

    // 1. su se stesso, 2. su un altro, 3. in massa, 4. per ogni profilo
    for (const prof of ['ADMIN', 'HR', 'VIEWER', 'LP', 'MDL']) {
      const r1 = await a.put(`/api/users/${A.id}/grants/contracts`, { profile: prof, scopes: [] });
      assert.equal(r1.s, 403, `su di sé ${prof}: ${r1.s} ${r1.text}`);
    }
    const r2 = await a.put(`/api/users/${U.id}/grants/contracts`, { profile: 'ADMIN', scopes: [] });
    assert.equal(r2.s, 403, r2.text);
    const r3 = await a.post('/api/users/grants/massa', { user_ids: [A.id, U.id], module_key: 'contracts', profile: 'ADMIN', scopes: [], sovrascrivi: true });
    assert.equal(r3.s, 403, r3.text);
    console.log('messaggio:', r2.j?.error || r2.text);

    // 5. creando un utente nuovo con il widget dentro
    const p2 = await a.post('/api/people', { kind: 'DIPENDENTE', status: 'ATTIVO', last_name: 'Nuovotest', first_name: 'Nino', email: 'nino.nuovotest@toscanadiagnostica.it', site_id: d.site.hq });
    const r5 = await a.post('/api/users', { person_id: p2.j?.id, email: 'nino.nuovotest@toscanadiagnostica.it', level: 'USER', send_invite: false, grants: [{ module_key: 'contracts', profile: 'ADMIN', scopes: [] }] });
    console.log('creazione con widget riservato:', r5.s, (r5.j?.error || '').slice(0, 120));
    // 6. promuoversi o promuovere
    const r6 = await a.put(`/api/users/${A.id}`, { level: 'OWNER' }); const r7 = await a.put(`/api/users/${U.id}`, { level: 'ADMIN' });
    console.log('cambio livello:', r6.s, r7.s);
    assert.ok(r6.s >= 400 && r7.s >= 400);
    // 7. profili di accesso
    const ap = await a.get('/api/access-profiles'); console.log('profili di accesso:', ap.s, Array.isArray(ap.j) ? ap.j.length : JSON.stringify(ap.j).slice(0, 80));
    const crea = await a.post('/api/access-profiles', { name: 'Trucco', grants: [{ module_key: 'contracts', profile: 'ADMIN' }] });
    console.log('crea profilo di accesso:', crea.s);
    // 8. conferma delle proposte
    const r8 = await a.post(`/api/users/${A.id}/grants/confirm-all`, {}); console.log('conferma proposte:', r8.s, JSON.stringify(r8.j));

    // esito: nessun grant contracts a nessuno dei tre, e il modulo respinge
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: S.url }); await c.connect();
    const g = await c.query(`SELECT u.email, g.profile, g.proposed FROM grants g JOIN users u ON u.id=g.user_id WHERE g.module_key='contracts'`);
    await c.end();
    console.log('grant contracts nel database:', JSON.stringify(g.rows));
    assert.equal(g.rows.filter((x) => /admintest|utentetest|nuovotest/.test(x.email)).length, 0);
    for (const p of ['/api/contracts/resources', '/api/contracts/resources?kind=DIPENDENTE', '/api/contracts/dashboard', '/api/contracts/me']) {
      const r = await a.get(p); console.log(p, r.s); assert.ok(r.s === 403 || r.s === 404, `${p}: ${r.s}`);
    }
    const mods = await a.get('/api/modules'); const mine = (mods.j || []).find?.((m) => m.key === 'contracts');
    console.log('contracts nella Home dell\'amministratore:', mine ? JSON.stringify({ access: mine.access ?? mine.granted ?? mine.can_open }) : 'assente');
  } finally { await S.stop(); }
});

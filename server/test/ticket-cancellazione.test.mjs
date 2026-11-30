// v0.99.34 · Ticket: la cancellazione definitiva è riservata all'amministratore, chiede il motivo e lascia traccia nel registro.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Ticket: cancellazione riservata all\'amministratore', { skip: SALTA }, () => {
  let H, S, db, O, tid, altro;
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const D = await H.datiProva(S.base); O = D.o;
    assert.equal((await O.post('/api/travaso/ticket/run')).s, 200);
    const owner = (await db.query('SELECT id FROM public.users WHERE lower(email)=lower($1)', [H.OWNER.email])).rows[0].id;
    const unit = (await db.query('SELECT id FROM public.org_units ORDER BY id LIMIT 1')).rows[0]?.id || (await db.query(`INSERT INTO public.org_units (name) VALUES ('Casella di prova') RETURNING id`)).rows[0].id;
    const nuovo = async (n) => (await db.query(`INSERT INTO ticket.tickets (anno, numero, protocollo, titolo, richiedente_user_id, unit_id, sla_risposta_scadenza, sla_risoluzione_scadenza) VALUES (2026, $1, $2, 'Ticket di prova', $3, $4, now() + interval '1 day', now() + interval '3 days') RETURNING id`, [n, `TK-2026/9${n}`, owner, unit])).rows[0].id;
    tid = await nuovo(901); altro = await nuovo(902);
    // un utente senza profilo amministratore del modulo, richiedente del secondo ticket
    await O.post('/api/people', { kind: 'DIPENDENTE', last_name: 'Semplice', first_name: 'Utente', email: 'utente.semplice@example.test', status: 'ATTIVO' });
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); });

  test('l\'amministratore cancella con il motivo; resta la traccia nel registro', async () => {
    const d = await O.get(`/api/ticket/tickets/${tid}`); assert.equal(d.s, 200, d.text); assert.equal(d.j.permessi.elimina, true);
    assert.equal((await O.post(`/api/ticket/tickets/${tid}/elimina`, {})).s, 400, 'senza motivo');
    const r = await O.post(`/api/ticket/tickets/${tid}/elimina`, { motivo: 'Aperto per errore' }); assert.equal(r.s, 200, r.text);
    assert.equal((await O.get(`/api/ticket/tickets/${tid}`)).s, 404);
    const a = (await db.query(`SELECT label, data FROM public.audit_log WHERE action='TICKET_ELIMINATO' ORDER BY id DESC LIMIT 1`)).rows[0];
    assert.equal(a.label, 'TK-2026/9901'); assert.equal(a.data.motivo, 'Aperto per errore'); assert.equal(a.data.titolo, 'Ticket di prova');
  });

  test('chi non è amministratore del modulo non cancella, nemmeno il proprio ticket', async () => {
    const src = (await import('node:fs')).readFileSync(new URL('../src/modules/ticket/routes/tickets.js', import.meta.url), 'utf8');
    const rotta = src.slice(src.indexOf("r.post('/tickets/:id/elimina',"), src.indexOf("r.post('/tickets/:id/annulla'"));
    assert.match(rotta, /if \(!ctx\.isAdmin\) throw forbidden/);
    assert.ok(rotta.indexOf('!ctx.isAdmin') < rotta.indexOf('DELETE FROM tickets'), 'il controllo precede la cancellazione');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ticket.tickets WHERE id=$1', [altro])).rows[0].n, 1);
  });
});

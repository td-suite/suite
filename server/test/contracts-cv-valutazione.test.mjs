// v0.99.19 · Gestione del Personale, CV Box (CEO, 29/11/2026): le candidature si notificano ai responsabili di funzione, che entrano
// nel modulo con la SOLA valutazione del profilo; a valutazione completata vengono avvisati CEO e HR Manager; punto zero sui CV presenti.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Funzione di un CV: regola pura', () => {
  let C; const FS = [
    { id: 1, name: 'Direzione e Management', per_professione: false, parole: 'direttore generale,dirigente' },
    { id: 2, name: 'Accettazione, Retail, Comunicazione e Marketing', per_professione: false, parole: 'accettazione,front office,marketing' },
    { id: 3, name: 'Laboratorio di Analisi', per_professione: false, parole: 'biolog,tecnico di laboratorio,laboratorio' },
    { id: 6, name: 'Finance', per_professione: false, parole: 'controller,contabil' },
    { id: 7, name: 'Infermieri, Ostetriche, Fisioterapisti', per_professione: true, parole: 'infermier,ostetric,fisioterap' },
    { id: 8, name: 'Medici e Specialisti', per_professione: true, parole: 'medico,cardiolog,specialista in' },
  ];
  before(async () => { C = await import('../src/modules/contracts/lib/candidature.js'); });
  test('la professione prevale sull\'area; poi l\'area; poi le parole del ruolo; altrimenti nessuna funzione', () => {
    const p = (x, aree = {}) => C.proponiFunzione(x, FS, aree);
    assert.equal(p({ role_target: 'Infermiera di ambulatorio', area_id: 16 }, { 16: 2 }), 7, 'infermiera in un punto prelievi: funzione degli infermieri');
    assert.equal(p({ role_target: 'Medico specialista in cardiologia', area_id: 8 }, { 8: 3 }), 8);
    assert.equal(p({ role_target: 'Addetta front office', area_id: 16 }, { 16: 2 }), 2, 'dall\'area');
    assert.equal(p({ role_target: 'Biologa di laboratorio junior' }), 3, 'dalle parole del ruolo, senza area');
    assert.equal(p({ role_target: 'Specialista HSQ / Quality Assurance' }), null, '"specialista" da solo non è un medico');
    assert.equal(p({ role_target: 'Controller', suggerita: 'finance' }), 6, 'nome proposto dalla sintesi automatica');
    assert.equal(p({ role_target: 'Collaborazione con il medico competente: addetta accettazione' }), 8, 'limite dichiarato: la parola nel ruolo basta');
    assert.equal(p({ role_target: 'Giardiniere' }), null);
    assert.equal(p({ summary: 'Fisioterapista con dieci anni di esperienza' }), 7, 'senza ruolo si guarda la sintesi');
  });
});

describe('CV Box: responsabili di funzione, valutazione, notifiche, punto zero', { skip: SALTA }, () => {
  let H, S, db, O, U = {}, C = {}, cv = {}, F = {};
  const PW = 'Valutatore-Test-2026x';
  const notifiche = async (userId) => (await db.query('SELECT title, body, link FROM public.notifications WHERE user_id=$1 ORDER BY id', [userId])).rows;
  const posta = async () => (await db.query('SELECT to_addr, subject FROM public.email_log ORDER BY id')).rows;
  before(async () => {
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite();
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const d = await H.datiProva(S.base); O = d.o;
    const mk = async (cognome, nome, level = 'USER') => {
      const email = `${nome}.${cognome}@toscanadiagnostica.it`.toLowerCase();
      const p = await O.post('/api/people', { kind: 'DIPENDENTE', status: 'ATTIVO', last_name: cognome, first_name: nome, email, site_id: d.site.hq });
      assert.ok(p.s < 300, p.text);
      let u = await O.post('/api/users', { person_id: p.j.id, email, level, send_invite: false, grants: [] });
      let id = u.j?.id ?? u.j?.user?.id;
      if (u.s >= 300) id = (await db.query('SELECT id FROM public.users WHERE lower(email)=$1', [email])).rows[0].id;
      assert.ok((await O.put(`/api/users/${id}`, { level, status: 'ACTIVE', auth_provider: 'LOCAL' })).s < 300);
      const rp = await O.post(`/api/users/${id}/reset-password`, {}); assert.ok(rp.s < 300, rp.text);
      return { id, email, pw: rp.j.temporaryPassword };
    };
    for (const [k, c, n, l] of [['epifani', 'Epifani', 'Francesco'], ['corradi', 'Corradi', 'Angelica'], ['sansoni', 'Sansoni', 'Silvia'], ['zezza', 'Zezza', 'Valentina'], ['greco', 'Greco', 'Rosetta', 'ADMIN'],
      ['cupelli', 'Cupelli', 'Iacopo'], ['malenchini', 'Malenchini', 'Vincenzo'], ['stabile', 'Stabile', 'Federico'], ['estraneo', 'Estraneo', 'Ezio'], ['admin', 'Ammini', 'Ada', 'ADMIN']]) U[k] = await mk(c, n, l);
    // profili che avevano già prima della nomina: Corradi HR, Greco LP (assegnati dal titolare)
    assert.equal((await O.put(`/api/users/${U.corradi.id}/grants/contracts`, { profile: 'HR', scopes: [] })).s, 200);
    assert.equal((await O.put(`/api/users/${U.greco.id}/grants/contracts`, { profile: 'LP', scopes: [] })).s, 200);
    assert.equal((await O.post('/api/travaso/contracts/run')).s, 200);
    const entra = async (k) => { C[k] = await H.entra(H.client(S.base), U[k].email, U[k].pw, PW); };
    for (const k of ['corradi', 'sansoni', 'zezza', 'greco', 'estraneo', 'admin', 'stabile']) await entra(k);
    for (const f of (await db.query('SELECT id, name FROM contracts.cv_funzioni')).rows) F[f.name] = f.id;
  }, { timeout: 300000 });
  after(async () => { await db?.end(); await S?.stop(); });

  test('migrazione: 8 funzioni, responsabili trovati per nome, profilo CV solo a chi non aveva già un profilo, destinatari dell\'esito', async () => {
    assert.equal(Object.keys(F).length, 8);
    const v = (await db.query(`SELECT f.name, u.last_name FROM contracts.cv_funzione_valutatori v JOIN contracts.cv_funzioni f ON f.id=v.funzione_id JOIN public.users u ON u.id=v.suite_user_id ORDER BY f.sort_order, u.last_name`)).rows;
    const di = (n) => v.filter((x) => x.name === n).map((x) => x.last_name).join(',');
    assert.equal(di('Direzione e Management'), 'Corradi,Epifani');
    assert.equal(di('Accettazione, Retail, Comunicazione e Marketing'), 'Corradi,Sansoni');
    assert.equal(di('Laboratorio di Analisi'), 'Corradi,Zezza');
    assert.equal(di('Back Office Business e Flow Management'), 'Corradi,Greco');
    assert.equal(di('Sicurezza e Qualità'), 'Corradi,Cupelli');
    assert.equal(di('Finance'), 'Corradi,Malenchini');
    assert.equal(di('Infermieri, Ostetriche, Fisioterapisti'), 'Corradi,Stabile');
    assert.equal(di('Medici e Specialisti'), 'Corradi,Epifani,Greco');
    const g = Object.fromEntries((await db.query(`SELECT u.last_name, g.profile FROM public.grants g JOIN public.users u ON u.id=g.user_id WHERE g.module_key='contracts'`)).rows.map((x) => [x.last_name, x.profile]));
    assert.equal(g.Corradi, 'HR'); assert.equal(g.Greco, 'LP', 'chi ha già un profilo lo conserva');
    for (const n of ['Sansoni', 'Zezza', 'Cupelli', 'Malenchini', 'Stabile', 'Epifani']) assert.equal(g[n], 'CV', n);
    assert.equal(g.Estraneo, undefined); assert.equal(g.Ammini, undefined);
    const dest = (await db.query(`SELECT value FROM contracts.app_settings WHERE key='cv_esito_destinatari'`)).rows[0].value.split(',').map(Number).sort();
    assert.deepEqual(dest, [U.epifani.id, U.corradi.id].sort());
    assert.ok((await db.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE action='RESTRICTED_GRANT_SET' AND label LIKE '%contracts:CV%'`)).rows[0].n >= 6, 'ogni accesso aperto è nel registro');
  });

  test('arrivo di una candidatura: funzione ricavata, notifica ai soli responsabili della funzione, una volta sola', async () => {
    const carica = async (campi) => {
      const fd = new FormData(); for (const [k, x] of Object.entries(campi)) fd.append(k, x);
      fd.append('file', new Blob(['Curriculum di prova: esperienza pluriennale.'], { type: 'text/plain' }), 'cv.txt'); fd.append('analyze', 'false');
      const r = await fetch(`${S.base}/api/contracts/scouting/cv`, { method: 'POST', headers: { cookie: C.corradi.cookie, 'X-Requested-With': 'td-suite' }, body: fd });
      const j = await r.json(); assert.equal(r.status, 201, JSON.stringify(j)); return j;
    };
    const a = await carica({ last_name: 'Bianchi', first_name: 'Bea', role_target: 'Biologa di laboratorio' });
    const b = await carica({ last_name: 'Neri', first_name: 'Nino', role_target: 'Infermiere' });
    const c = await carica({ last_name: 'Verdi', first_name: 'Vera', role_target: 'Giardiniere' });
    cv = { lab: a.id, inf: b.id, orfano: c.id };
    const fz = Object.fromEntries((await db.query('SELECT id, funzione_id FROM contracts.cv_box')).rows.map((x) => [x.id, x.funzione_id]));
    assert.equal(fz[cv.lab], F['Laboratorio di Analisi']); assert.equal(fz[cv.inf], F['Infermieri, Ostetriche, Fisioterapisti']); assert.equal(fz[cv.orfano], null);
    // laboratorio: Zezza sì; Corradi ha caricato lei il CV e non si avvisa da sola; Sansoni, Stabile no
    const nz = await notifiche(U.zezza.id);
    assert.equal(nz.length, 1); assert.match(nz[0].title, /Nuova candidatura da valutare: Bianchi Bea/); assert.equal(nz[0].link, `/contracts/scouting/valutazioni?cv=${cv.lab}`);
    assert.equal((await notifiche(U.sansoni.id)).length, 0);
    assert.equal((await notifiche(U.stabile.id)).length, 1, 'l\'infermiere a Stabile');
    assert.equal((await notifiche(U.corradi.id)).filter((n) => /da valutare/.test(n.title)).length, 0);
    // senza funzione: ai destinatari dell'esito, perché la smistino (non a chi l'ha caricata)
    const ne = await notifiche(U.epifani.id);
    assert.equal(ne.length, 1); assert.match(ne[0].title, /senza funzione: da smistare/);
    assert.ok((await posta()).some((m) => m.to_addr.includes(U.zezza.email) && /Bianchi Bea/.test(m.subject)), 'anche per email');
    // v0.99.26: le email del CV Box partono dalla casella di selezione, e all'ingresso il CV non ha stelle
    const mitt = (await db.query(`SELECT DISTINCT from_addr FROM public.email_log WHERE subject LIKE 'CV Box:%'`)).rows.map((r) => r.from_addr);
    assert.deepEqual(mitt, ['recruitment@toscanadiagnostica.it']);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM contracts.cv_box WHERE rating IS NOT NULL')).rows[0].n, 0);
    // HR sceglie la funzione dell'orfano: parte la notifica; rifare la stessa scelta non la ripete
    const put = await C.corradi.put(`/api/contracts/scouting/cv/${cv.orfano}`, { funzione_id: F['Accettazione, Retail, Comunicazione e Marketing'] });
    assert.equal(put.s, 200); assert.equal(put.j.notifica.responsabili.map((x) => x.nome).join(), 'Sansoni Silvia');
    await C.corradi.put(`/api/contracts/scouting/cv/${cv.orfano}`, { funzione_id: F['Laboratorio di Analisi'] });
    await C.corradi.put(`/api/contracts/scouting/cv/${cv.orfano}`, { funzione_id: F['Accettazione, Retail, Comunicazione e Marketing'] });
    assert.equal((await notifiche(U.sansoni.id)).length, 1, 'mai due volte la stessa candidatura alla stessa persona');
  });

  test('profilo CV: vede solo le candidature della propria funzione e nient\'altro del modulo', async () => {
    const z = C.zezza;
    const l = await z.get('/api/contracts/scouting/valutazioni');
    assert.equal(l.s, 200); assert.deepEqual(l.j.candidature.map((x) => x.id), [cv.lab]); assert.equal(l.j.funzioni[0].name, 'Laboratorio di Analisi');
    assert.equal(l.j.candidature[0].interview_notes, undefined, 'le note dal colloquio non escono');
    assert.equal((await z.get(`/api/contracts/scouting/valutazioni/${cv.lab}/cv`)).s, 200);
    assert.equal((await z.get(`/api/contracts/scouting/valutazioni/${cv.inf}/cv`)).s, 403, 'il CV di un\'altra funzione');
    assert.equal((await z.put(`/api/contracts/scouting/valutazioni/${cv.inf}`, { esito: 'COLLOQUIO', completa: true })).s, 403);
    assert.deepEqual((await z.get('/api/contracts/badges')).j, { cv_da_valutare: 1 });
    for (const p of ['/scouting/cv', `/scouting/cv/${cv.lab}/download`, `/scouting/cv/${cv.lab}/valutazioni`, '/scouting/cv-funzioni', '/scouting/cv-punto-zero', '/scouting/cv-inbox', '/scouting/letters', '/resources', '/resources?kind=DIPENDENTE',
      '/areas', '/settings', '/stats/deadlines', '/stats/costs.xlsx', '/mdl/scadenze', '/people-inbox', '/audit', '/org/chart', '/ccnl/levels', '/formazione/ecm'])
      assert.equal((await z.get(`/api/contracts${p}`)).s, 403, p);
    for (const [m, p, body] of [['post', '/scouting/cv-punto-zero', {}], ['put', `/scouting/cv/${cv.lab}`, { status: 'SCARTATO' }], ['del', `/scouting/cv/${cv.lab}`], ['post', `/scouting/cv/${cv.lab}/notifica`, {}], ['post', '/resources', { person: { kind: 'LP' } }],
      ['put', `/scouting/cv-funzioni/${F.Finance}`, { valutatori: [U.zezza.id] }]])
      assert.equal((await z[m](`/api/contracts${p}`, body)).s, 403, `${m} ${p}`);
    // Scadenzario della Suite: le scadenze del personale non passano al profilo CV
    // chi non è responsabile e non ha il modulo resta fuori; un amministratore della Suite senza profilo pure
    assert.equal((await C.estraneo.get('/api/contracts/scouting/valutazioni')).s, 403);
    assert.equal((await C.admin.get('/api/contracts/scouting/valutazioni')).s, 403);
  });

  test('profilo LP nominato responsabile (Greco): valuta le sue funzioni, il resto del suo profilo non cambia', async () => {
    const fd = new FormData(); fd.append('last_name', 'Rossi'); fd.append('first_name', 'Rita'); fd.append('role_target', 'Medico specialista in dermatologia'); fd.append('analyze', 'false');
    const r = await fetch(`${S.base}/api/contracts/scouting/cv`, { method: 'POST', headers: { cookie: C.corradi.cookie, 'X-Requested-With': 'td-suite' }, body: fd });
    cv.medico = (await r.json()).id;
    const l = await C.greco.get('/api/contracts/scouting/valutazioni');
    assert.equal(l.s, 200); assert.deepEqual(l.j.candidature.map((x) => x.id), [cv.medico]);
    assert.deepEqual(l.j.funzioni.map((f) => f.name), ['Back Office Business e Flow Management', 'Medici e Specialisti']);
    assert.equal((await C.greco.get('/api/contracts/scouting/cv')).s, 403, 'il CV Box intero resta chiuso al profilo LP');
    assert.equal((await C.greco.get('/api/contracts/resources?kind=DIPENDENTE')).j.every?.((x) => x.kind === 'LP') ?? true, true);
    assert.equal((await C.greco.get('/api/contracts/badges')).j.cv_da_valutare, 1);
  });

  test('valutazione: bozza, completamento con esito, avviso a CEO e HR Manager; i colleghi si vedono dopo la propria', async () => {
    const z = C.zezza;
    assert.equal((await z.put(`/api/contracts/scouting/valutazioni/${cv.lab}`, { completa: true })).s, 400, 'senza esito non si completa');
    const bozza = await z.put(`/api/contracts/scouting/valutazioni/${cv.lab}`, { rating: 4, note: 'Buon profilo' });
    assert.equal(bozza.s, 200); assert.equal(bozza.j.completata, false); assert.equal(bozza.j.notificata, false);
    const prima = (await notifiche(U.epifani.id)).length;
    const fine = await z.put(`/api/contracts/scouting/valutazioni/${cv.lab}`, { esito: 'COLLOQUIO', rating: 4, note: 'Buon profilo, da incontrare', completa: true });
    assert.equal(fine.j.completata, true); assert.equal(fine.j.notificata, true);
    const ne = await notifiche(U.epifani.id), nc = await notifiche(U.corradi.id);
    assert.equal(ne.length, prima + 1);
    assert.match(ne.at(-1).title, /Valutazione completata: Bianchi Bea/); assert.match(ne.at(-1).body, /Zezza Valentina: Da incontrare \(4\/5\).*valutazioni 1 su 2/);
    assert.ok(nc.some((n) => /Valutazione completata: Bianchi Bea/.test(n.title)));
    assert.equal((await db.query('SELECT status FROM contracts.cv_box WHERE id=$1', [cv.lab])).rows[0].status, 'IN_VALUTAZIONE');
    assert.deepEqual((await z.get('/api/contracts/badges')).j, { cv_da_valutare: 0 });
    // Corradi (HR, responsabile di tutte): prima di valutare non vede il giudizio di Zezza nella vista del valutatore; dopo sì
    const vista = async () => (await C.corradi.get('/api/contracts/scouting/valutazioni')).j.candidature.find((x) => x.id === cv.lab);
    assert.equal((await vista()).colleghi, null);
    const mia = await C.corradi.put(`/api/contracts/scouting/valutazioni/${cv.lab}`, { esito: 'IN_EVIDENZA', completa: true });
    assert.equal(mia.j.notificata, true);
    assert.equal((await vista()).colleghi[0].nome, 'Zezza Valentina');
    assert.equal((await notifiche(U.corradi.id)).filter((n) => /Valutazione completata: Bianchi Bea/.test(n.title)).length, 1, 'chi valuta non si avvisa da sola');
    assert.match((await notifiche(U.epifani.id)).at(-1).body, /Corradi Angelica: Da tenere in evidenza.*valutazioni 2 su 2/);
    // correzione senza cambio di esito: nessun nuovo avviso; con cambio di esito sì
    const n0 = (await notifiche(U.epifani.id)).length;
    await z.put(`/api/contracts/scouting/valutazioni/${cv.lab}`, { esito: 'COLLOQUIO', rating: 5, note: 'Confermo' });
    assert.equal((await notifiche(U.epifani.id)).length, n0);
    await z.put(`/api/contracts/scouting/valutazioni/${cv.lab}`, { esito: 'NON_IN_LINEA', rating: 2 });
    assert.match((await notifiche(U.epifani.id)).at(-1).title, /Valutazione modificata: Bianchi Bea/);
    // HR vede nel CV Box chi ha valutato e chi manca
    const d = await C.corradi.get(`/api/contracts/scouting/cv/${cv.lab}/valutazioni`);
    assert.equal(d.j.valutazioni.length, 2); assert.equal(d.j.in_attesa.length, 0);
    const riga = (await C.corradi.get('/api/contracts/scouting/cv')).j.find((x) => x.id === cv.lab);
    assert.equal(riga.val_completate, 2); assert.equal(riga.val_attese, 2); assert.equal(riga.funzione_name, 'Laboratorio di Analisi');
  });

  test('punto zero: anteprima senza invio, poi un messaggio per responsabile con le candidature non ancora valutate', async () => {
    // due CV "già presenti" senza funzione né notifiche
    await db.query(`INSERT INTO contracts.cv_box (last_name, first_name, role_target, status) VALUES ('Vecchi','Vito','Tecnico sanitario di laboratorio biomedico','NUOVO'), ('Antichi','Anna','Addetta front office','NUOVO'), ('Chiusi','Carlo','Biologo','SCARTATO')`);
    const prima = (await db.query('SELECT count(*)::int AS n FROM public.notifications')).rows[0].n;
    const a = await C.corradi.get('/api/contracts/scouting/cv-punto-zero');
    assert.equal(a.s, 200); assert.equal(a.j.classificati.assegnati, 3);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.notifications')).rows[0].n, prima, 'l\'anteprima non invia');
    const per = Object.fromEntries(a.j.responsabili.map((x) => [x.nome, x.candidature]));
    assert.equal(per['Zezza Valentina'], 1, 'Vecchi; Bianchi l\'ha già valutata, Chiusi è scartato');
    assert.equal(per['Sansoni Silvia'], 2, 'Verdi e Antichi');
    assert.equal(per['Stabile Federico'], 1); assert.equal(per['Greco Rosetta'], 1); assert.equal(per['Epifani Francesco'], 1);
    assert.equal(per['Corradi Angelica'], 5, 'tutte le aperte tranne quella che ha già valutato');
    assert.equal((await C.sansoni.post('/api/contracts/scouting/cv-punto-zero', {})).s, 403);
    const inv = await C.corradi.post('/api/contracts/scouting/cv-punto-zero', {});
    assert.equal(inv.s, 200); assert.equal(inv.j.inviato, true);
    const ns = (await notifiche(U.sansoni.id)).at(-1);
    assert.match(ns.title, /2 candidature da valutare \(punto zero\)/); assert.match(ns.body, /Verdi Vera, Antichi Anna/);
    assert.ok((await posta()).some((m) => m.to_addr.includes(U.sansoni.email) && /punto zero/.test(m.subject)));
    assert.ok((await C.corradi.get('/api/contracts/scouting/cv-punto-zero')).j.ultimo_invio);
  });

  test('responsabili: li nomina solo il titolare; la nomina apre il profilo CV, la revoca lo chiude; un amministratore non può', async () => {
    assert.equal((await C.corradi.put(`/api/contracts/scouting/cv-funzioni/${F.Finance}`, { valutatori: [U.estraneo.id] })).s, 403, 'HR non nomina');
    assert.equal((await C.corradi.put(`/api/contracts/scouting/cv-funzioni/${F.Finance}`, { parole: 'controller,contabil,tesoreria' })).s, 200, 'HR corregge parole e aree');
    assert.equal((await C.admin.put(`/api/contracts/scouting/cv-funzioni/${F.Finance}`, { valutatori: [U.admin.id] })).s, 403, 'un amministratore della Suite non si nomina');
    const on = await O.put(`/api/contracts/scouting/cv-funzioni/${F.Finance}`, { valutatori: [U.malenchini.id, U.corradi.id, U.estraneo.id] });
    assert.equal(on.s, 200); assert.deepEqual(on.j.accessi.attivati, [U.estraneo.email]);
    assert.equal((await C.estraneo.get('/api/contracts/scouting/valutazioni')).s, 200);
    assert.equal((await C.estraneo.get('/api/contracts/resources')).s, 403);
    const off = await O.put(`/api/contracts/scouting/cv-funzioni/${F.Finance}`, { valutatori: [U.malenchini.id, U.corradi.id] });
    assert.deepEqual(off.j.accessi.disattivati, [U.estraneo.id]);
    assert.equal((await C.estraneo.get('/api/contracts/scouting/valutazioni')).s, 403);
    // Greco tolta da una funzione conserva il suo profilo LP
    await O.put(`/api/contracts/scouting/cv-funzioni/${F['Back Office Business e Flow Management']}`, { valutatori: [U.corradi.id] });
    await O.put(`/api/contracts/scouting/cv-funzioni/${F['Medici e Specialisti']}`, { valutatori: [U.corradi.id] });
    assert.equal((await db.query(`SELECT profile FROM public.grants WHERE user_id=$1 AND module_key='contracts'`, [U.greco.id])).rows[0].profile, 'LP');
  });

  test('lettera di impegno da un CV del CV Box: il CV passa da solo nel dossier, non va allegato di nuovo', async () => {
    const r = await O.post('/api/contracts/scouting/letters', { person: { kind: 'DIPENDENTE', status: 'IMPEGNO', last_name: 'Bianchi', first_name: 'Bea' }, cv_id: cv.lab, letter: { job_title: 'Biologa', ral: 30000, weekly_hours: 40 } });
    assert.ok(r.s < 300, r.text);
    const box = (await db.query('SELECT status, resource_id FROM contracts.cv_box WHERE id=$1', [cv.lab])).rows[0];
    assert.equal(box.status, 'CONVERTITO'); assert.ok(box.resource_id);
    const att = (await db.query(`SELECT filename, category, notes FROM contracts.attachments WHERE resource_id=$1`, [box.resource_id])).rows;
    assert.deepEqual(att.map((a) => [a.category, a.filename, a.notes]), [['CV', 'cv.txt', 'Da CV Box']]);
    assert.ok((await O.get(`/api/contracts/resources/${box.resource_id}`)).j.resource.cv_attachment_id, 'il CV è collegato alla scheda');
    // v0.99.29: la lettera generata si invia al candidato dalla casella di selezione, con il CEO in copia
    const let_ = (await db.query('SELECT id FROM contracts.commitment_letters WHERE resource_id=$1', [box.resource_id])).rows[0];
    const gen = await O.post(`/api/contracts/scouting/letters/${let_.id}/generate`, {}); assert.ok(gen.s < 300, gen.text);
    const doc = (await db.query(`SELECT id FROM contracts.generated_documents WHERE kind='LETTERA_IMPEGNO' AND ref_id=$1 ORDER BY version DESC LIMIT 1`, [let_.id])).rows[0];
    const bozza = await O.get(`/api/contracts/documents/${doc.id}/invio`);
    assert.equal(bozza.s, 200, bozza.text); assert.equal(bozza.j.da, 'recruitment@toscanadiagnostica.it'); assert.equal(bozza.j.a, ''); assert.match(bozza.j.cc, /titolare\.test@/); assert.match(bozza.j.testo, /^Gentile Bea Bianchi,/);
    // v0.99.30: prima bozza in Word con il testo indicato dal CEO; non cambia lo stato della lettera
    const pb = await O.get(`/api/contracts/documents/${doc.id}/invio?tipo=BOZZA`);
    assert.equal(pb.j.documento.formato, 'DOCX'); assert.match(pb.j.oggetto, /Prima bozza della lettera di impegno all'assunzione/);
    assert.equal(pb.j.testo.split('\n').slice(0, 5).join('\n'), "Gentile Bea Bianchi,\nin allegato trova la prima bozza della lettera di impegno all'assunzione di Toscana Diagnostica, con le condizioni che Le proponiamo.\nLa preghiamo di restituirci i suoi feedback, rispondendo a questa email.\nRestiamo a disposizione per ogni chiarimento.\nCordiali saluti");
    await db.query(`UPDATE contracts.commitment_letters SET status='BOZZA' WHERE id=$1`, [let_.id]);
    const ib = await O.post(`/api/contracts/documents/${doc.id}/invio`, { a: 'bea@example.test', cc: [], oggetto: pb.j.oggetto, testo: pb.j.testo, tipo: 'BOZZA' });
    assert.deepEqual([ib.s, ib.j.formato], [200, 'DOCX']);
    assert.equal((await db.query('SELECT status FROM contracts.commitment_letters WHERE id=$1', [let_.id])).rows[0].status, 'BOZZA', 'la bozza non segna la lettera come inviata');
    await db.query(`DELETE FROM public.email_log WHERE ref=$1`, [`documento:${doc.id}`]);
    assert.equal((await O.post(`/api/contracts/documents/${doc.id}/invio`, { a: '', cc: [], oggetto: bozza.j.oggetto, testo: bozza.j.testo })).s, 400, 'senza email del candidato non parte');
    assert.equal((await C.zezza.post(`/api/contracts/documents/${doc.id}/invio`, { a: 'bea@example.test', cc: [], oggetto: bozza.j.oggetto, testo: bozza.j.testo })).s, 403);
    const inv = await O.post(`/api/contracts/documents/${doc.id}/invio`, { a: 'bea@example.test', cc: [bozza.j.cc], oggetto: bozza.j.oggetto, testo: bozza.j.testo });
    assert.equal(inv.s, 200, inv.text);
    const riga = (await db.query(`SELECT to_addr, from_addr, subject FROM public.email_log WHERE ref=$1`, [`documento:${doc.id}`])).rows[0];
    assert.deepEqual([riga.to_addr, riga.from_addr], ['bea@example.test', 'recruitment@toscanadiagnostica.it']); assert.ok(!/Bianchi/.test(riga.subject), 'nel registro email non finisce il nome');
    assert.ok((await O.get(`/api/contracts/scouting/letters/${let_.id}`)).j.documents[0].sent_at);
  });

  test('Scadenzario: le scadenze del personale non arrivano né al profilo CV né a un amministratore senza profilo', async () => {
    const S2 = await import('../src/lib/scadenzario.js');
    const righe = [{ modulo: 'contracts', tipo: 'Contratto' }, { modulo: 'contracts', tipo: 'Medicina del lavoro' }, { modulo: 'orders', tipo: 'x' }];
    const conta = (u) => S2.visibiliA(righe, u).filter((r) => r.modulo === 'contracts').length;
    assert.equal(conta({ level: 'OWNER' }), 2);
    assert.equal(conta({ level: 'USER', grants: { contracts: { profile: 'HR' } } }), 2);
    assert.equal(conta({ level: 'USER', grants: { contracts: { profile: 'VIEWER' } } }), 2);
    assert.equal(conta({ level: 'USER', grants: { contracts: { profile: 'MDL' } } }), 1);
    assert.equal(conta({ level: 'USER', grants: { contracts: { profile: 'CV' } } }), 0);
    assert.equal(conta({ level: 'ADMIN', grants: { contracts: { profile: 'LP' } } }), 0);
    assert.equal(conta({ level: 'ADMIN', grants: {} }), 0, 'amministratore della Suite senza profilo del modulo');
    assert.equal(S2.visibiliA(righe, { level: 'ADMIN', grants: {} }).length, 1, 'il resto lo vede');
  });
});

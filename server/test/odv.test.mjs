// v0.99.49 · Organismo di Vigilanza (CEO, 03/12/2026): membri con CV e accesso, documenti (Modello 231, Codice etico, Regolamento),
// riunioni con invitati, presenze e audizioni, convocazione da odv@, verbale precompilato con firma del redattore e approvazione
// degli altri membri (giorno e ora), archivio, flussi informativi con il report mensile, piano di vigilanza e rilievi.
// Riservatezza: "Membri + CEO in lettura" (il titolare legge solo i verbali approvati).
// Parte pura sempre; integrazione su un database temporaneo solo con DATABASE_URL_TEST. Dati solo fittizi.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('Regole pure', () => {
  let R, A;
  before(async () => { R = await import('../src/modules/odv/lib/report.js'); A = await import('../src/modules/odv/lib/atti.js'); });
  test('periodi del report: mese, mese precedente, gennaio', () => {
    assert.deepEqual(R.periodoMese('2026-11'), { mk: '2026-11', da: '2026-11-01', a: '2026-11-30', prec: { mk: '2026-10', da: '2026-10-01', a: '2026-10-31' } });
    assert.deepEqual(R.periodoMese('2027-01').prec, { mk: '2026-12', da: '2026-12-01', a: '2026-12-31' });
    assert.equal(R.mesePrecedente('2027-01-03'), '2026-12'); assert.equal(R.mesePrecedente('2026-12-03'), '2026-11');
    assert.equal(R.validoMese('2026-13'), false); assert.equal(R.validoMese('2026-02'), true);
    assert.equal(R.eur(1234.5), '1.234,50 €');
    assert.deepEqual(R.SEZIONI_REPORT.map((s) => s.chiave), ['risultato', 'costi', 'incassi', 'crediti', 'audit', 'circolari', 'sgi', 'integrazione', 'straordinarie', 'clienti_b2b', 'saturazione', 'ordini', 'magazzino', 'nc', 'personale']);
  });
  test('verbale precompilato: un punto per voce dell\'ordine del giorno; presenti, assenti e audizioni nel testo', () => {
    const r = { numero: 3, anno: 2026, data: '2026-12-10', ora_inizio: '10:00', ora_fine: '12:00', luogo: 'Sede di Firenze', modalita: 'PRESENZA', odg: [{ titolo: 'Flussi informativi', relatore: 'A B' }, { titolo: 'Piano di vigilanza 2027' }] };
    const c = A.contenutoIniziale(r);
    assert.deepEqual(c.punti.map((p) => [p.titolo, p.relatore, p.discussione]), [['Flussi informativi', 'A B', ''], ['Piano di vigilanza 2027', '', '']]);
    const membri = [{ id: 1, nome: 'Uno', cognome: 'Alfa', carica: 'PRESIDENTE', tipo: 'ESTERNO' }, { id: 2, nome: 'Due', cognome: 'Beta', carica: 'MEMBRO', tipo: 'INTERNO' }];
    const part = [{ tipo: 'MEMBRO', membro_id: 1, nome: 'Uno', cognome: 'Alfa', ruolo: 'Presidente', presente: true }, { tipo: 'MEMBRO', membro_id: 2, nome: 'Due', cognome: 'Beta', ruolo: 'Membro interno', presente: false, nota: 'giustificato' },
      { tipo: 'ESTERNO', nome: 'Tre', cognome: 'Gamma', ruolo: 'Consulente', presente: true, documento_tipo: 'Carta di identità', documento_numero: 'CA123' }];
    const t = JSON.stringify(A.testoVerbale(r, part, { numero: 3, anno: 2026, redatto_da: 1, contenuto: c }, membri, [{ membro_id: 1, ruolo: 'REDATTORE', firmato_at: '2026-12-10T11:00:00Z' }, { membro_id: 2, ruolo: 'APPROVATORE', firmato_at: null }]));
    assert.match(t, /giovedì 10 dicembre 2026/); assert.match(t, /Sono presenti 1 componenti su 2; assenti: Due Beta/); assert.match(t, /Presiede Uno Alfa/); assert.match(t, /Carta di identità n\. CA123/);
    assert.match(t, /\[Discussione da riportare\]/); assert.match(t, /In attesa di approvazione/); assert.match(t, /chiusa alle ore 12:00/);
  });
});

describe('ODV con la Suite su un database temporaneo', { skip: SALTA }, () => {
  let S, o, db, m1, m2, m3; const id = {}; const PW = 'Membro-Odv-2026x!';
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const OGGI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  const up = async (cl, url, campi, nome = 'file.pdf', tipo = 'application/pdf') => { const fd = new FormData(); for (const [k, v] of Object.entries(campi)) fd.append(k, v); fd.append('file', new Blob([`%PDF-1.4 ${nome}`], { type: tipo }), nome);
    const r = await fetch(`${S.base}${url}`, { method: 'POST', body: fd, headers: { cookie: cl.cookie, 'x-requested-with': 'td-suite' } }); return { s: r.status, j: await r.json().catch(() => null) }; };
  before(async () => {
    S = await avviaSuite();
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/odv/run', {}), 'avvio ODV');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    const bcrypt = (await import('bcryptjs')).default;
    // i tre membri predefiniti ricevono un'email e un utente con il profilo MEMBRO (come farebbe "Crea accesso")
    const membri = (await db.query('SELECT id, cognome, nome, tipo FROM odv.membri ORDER BY id')).rows;
    assert.deepEqual(membri.map((m) => [m.cognome, m.nome, m.tipo]), [['Scopesi', 'Enrico', 'ESTERNO'], ['Pratovecchi', 'Tommaso', 'ESTERNO'], ['Cupelli', 'Iacopo', 'INTERNO']]);
    const accedi = async (m, email) => {
      const pid = (await uno(`INSERT INTO public.people (kind, status, last_name, first_name, email) VALUES ('ESTERNO','ATTIVO',$1,$2,$3) RETURNING id`, [m.cognome, m.nome, email])).id;
      const uid = (await uno(`INSERT INTO public.users (email, full_name, first_name, last_name, level, status, auth_provider, person_id, password_hash, must_change_password) VALUES ($1,$2,$3,$4,'USER','ACTIVE','LOCAL',$5,$6,false) RETURNING id`, [email, `${m.cognome} ${m.nome}`, m.nome, m.cognome, pid, await bcrypt.hash(PW, 4)])).id;
      await db.query(`INSERT INTO public.grants (user_id, module_key, profile) VALUES ($1,'odv','MEMBRO')`, [uid]);
      await db.query('UPDATE odv.membri SET email=$2 WHERE id=$1', [m.id, email]);
      const c = client(S.base); const r = await c.post('/api/auth/login', { email, password: PW }); if (r.s >= 300) throw new Error(`login ${email}: ${r.s} ${r.text}`);
      const da = (await c.get('/api/auth/me')).j?.user?.consensi_da_accettare || []; if (da.length) await c.post('/api/consensi/accetta', { documenti: da }); return c;
    };
    [id.m1, id.m2, id.m3] = membri.map((m) => m.id);
    m1 = await accedi(membri[0], 'scopesi@esempio.test'); m2 = await accedi(membri[1], 'pratovecchi@esempio.test'); m3 = await accedi(membri[2], 'cupelli@esempio.test');
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('profili: il titolare entra come Direzione, i membri come Membro; il Presidente è uno solo', async () => {
    const so = must(await o.get('/api/odv/state'), 'stato').user; const sm = must(await m1.get('/api/odv/state'), 'stato').user;
    assert.deepEqual([so.role, so.isMembro, so.titolare, so.leggeVerbali], ['DIREZIONE', false, true, true]);
    assert.deepEqual([sm.role, sm.isMembro, sm.membroId, sm.casella], ['MEMBRO', true, id.m1, 'odv@toscanadiagnostica.it']);
    const base = { cognome: 'Scopesi', nome: 'Enrico', tipo: 'ESTERNO', email: 'scopesi@esempio.test', qualifica: 'Avvocato', profilo: 'Esperto di responsabilità degli enti', nominato_il: '2026-06-01', scadenza: '2029-05-31', attivo: true };
    must(await o.put(`/api/odv/membri/${id.m1}`, { ...base, carica: 'PRESIDENTE' }), 'presidente');
    const no = await o.put(`/api/odv/membri/${id.m2}`, { cognome: 'Pratovecchi', nome: 'Tommaso', tipo: 'ESTERNO', email: 'pratovecchi@esempio.test', carica: 'PRESIDENTE', attivo: true });
    assert.equal(no.s, 400); assert.match(no.j.error, /già un Presidente/);
    assert.equal((await m2.put(`/api/odv/membri/${id.m2}`, { ...base })).s, 403, 'i membri non cambiano la composizione');
    assert.equal((await up(m2, `/api/odv/membri/${id.m2}/cv`, {}, 'cv-pratovecchi.pdf')).s, 200, 'il membro carica il proprio CV');
    assert.equal((await up(m2, `/api/odv/membri/${id.m1}/cv`, {}, 'altro.pdf')).s, 403);
    const el = must(await o.get('/api/odv/membri'), 'membri');
    assert.deepEqual(el.map((m) => [m.cognome, m.carica, m.ha_cv, m.accesso.profilo]), [['Scopesi', 'PRESIDENTE', false, 'MEMBRO'], ['Cupelli', 'MEMBRO', false, 'MEMBRO'], ['Pratovecchi', 'MEMBRO', true, 'MEMBRO']]);
  });

  test('accesso di un nuovo membro esterno: persona e utente creati con il profilo Membro', async () => {
    const n = must(await o.post('/api/odv/membri', { cognome: 'Nuovi', nome: 'Nora', tipo: 'ESTERNO', carica: 'MEMBRO', email: 'nora.nuovi@esempio.test', attivo: false }), 'nuovo membro');
    const a = must(await o.post(`/api/odv/membri/${n.id}/accesso`, {}), 'accesso');
    assert.equal(a.creato, true);
    const u = await uno(`SELECT u.id, u.level, p.kind, (SELECT profile FROM public.grants g WHERE g.user_id=u.id AND g.module_key='odv') AS profilo FROM public.users u JOIN public.people p ON p.id=u.person_id WHERE u.email='nora.nuovi@esempio.test'`);
    assert.deepEqual([u.level, u.kind, u.profilo], ['USER', 'ESTERNO', 'MEMBRO']);
    assert.equal((await m1.post(`/api/odv/membri/${n.id}/accesso`, {})).s, 403);
  });

  test('documenti: la nuova revisione del Modello manda in archivio la precedente', async () => {
    assert.deepEqual(must(await o.get('/api/odv/home'), 'home').mancanti, ['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV']);
    assert.equal((await up(o, '/api/odv/documenti', { kind: 'MODELLO_231', titolo: 'Modello di Organizzazione, Gestione e Controllo', revisione: '00', data_doc: '2026-06-01', approvato_da: 'CdA del 01/06/2026' }, 'modello-00.pdf')).s, 201);
    assert.equal((await up(o, '/api/odv/documenti', { kind: 'MODELLO_231', titolo: 'Modello di Organizzazione, Gestione e Controllo', revisione: '01' }, 'modello-01.pdf')).s, 201);
    assert.equal((await up(m3, '/api/odv/documenti', { kind: 'REGOLAMENTO_ODV', titolo: 'Regolamento dell\'Organismo di Vigilanza', revisione: '00' }, 'regolamento.pdf')).s, 201, 'anche un membro carica i documenti');
    const d = must(await m1.get('/api/odv/documenti'), 'documenti');
    assert.deepEqual(d.filter((x) => x.kind === 'MODELLO_231').map((x) => [x.revisione, x.corrente]), [['01', true], ['00', false]]);
    const f = await fetch(`${S.base}/api/odv/documenti/${d[0].id}/file`, { headers: { cookie: m1.cookie } }); assert.equal(f.status, 200);
    assert.deepEqual(must(await o.get('/api/odv/home'), 'home').mancanti, ['CODICE_ETICO']);
  });

  test('riunione: membri convocati di diritto, invitati interni dall\'elenco ed esterni con documento, convocazione da odv@', async () => {
    const r = must(await o.post('/api/odv/riunioni', { data: OGGI, ora_inizio: '10:00', ora_fine: '12:00', luogo: 'Direzione Generale, Firenze', modalita: 'MISTA', collegamento: 'https://teams.esempio.test/odv', tipo: 'ORDINARIA',
      odg: [{ titolo: 'Esame dei flussi informativi', relatore: 'Enrico Scopesi' }, { titolo: 'Piano di vigilanza 2027' }] }), 'riunione');
    id.r = r.id;
    assert.deepEqual([r.numero, r.stato, r.partecipanti.map((p) => [p.cognome, p.ruolo, p.invitato])], [1, 'PIANIFICATA', [['Scopesi', 'Presidente', true], ['Pratovecchi', 'Membro esterno', true], ['Cupelli', 'Membro interno', true]]]);
    const pid = (await uno(`INSERT INTO public.people (kind, status, last_name, first_name, email) VALUES ('DIPENDENTE','ATTIVO','Rossi','Mara','mara.rossi@esempio.test') RETURNING id`)).id;
    assert.deepEqual(must(await m1.get('/api/odv/persone?q=ross'), 'persone').map((p) => [p.id, p.cognome]), [[pid, 'Rossi']]);
    must(await o.post(`/api/odv/riunioni/${id.r}/partecipanti`, { tipo: 'INTERNO', person_id: pid, ruolo: 'Responsabile amministrativa' }), 'invitato interno');
    assert.equal((await o.post(`/api/odv/riunioni/${id.r}/partecipanti`, { tipo: 'INTERNO', person_id: pid })).s, 400, 'non due volte');
    assert.equal((await o.post(`/api/odv/riunioni/${id.r}/partecipanti`, { tipo: 'ESTERNO', cognome: '', nome: '' })).s, 400);
    id.est = must(await m1.post(`/api/odv/riunioni/${id.r}/partecipanti`, { tipo: 'ESTERNO', cognome: 'Bianchi', nome: 'Carlo', ruolo: 'Consulente del lavoro', invitato: false }), 'esterno').id;
    const cv = must(await o.post(`/api/odv/riunioni/${id.r}/convoca`, {}), 'convocazione');
    assert.deepEqual([cv.inviata, cv.destinatari.sort(), cv.riunione.stato, cv.riunione.ha_convocazione], [true, ['cupelli@esempio.test', 'mara.rossi@esempio.test', 'pratovecchi@esempio.test', 'scopesi@esempio.test'], 'CONVOCATA', true]);
    const mail = await uno(`SELECT from_addr, subject, to_addr FROM public.email_log WHERE ref=$1 ORDER BY id DESC LIMIT 1`, [`odv:convocazione:${id.r}`]);
    assert.equal(mail.from_addr, 'odv@toscanadiagnostica.it'); assert.match(mail.subject, /Convocazione Organismo di Vigilanza/);
    const docx = await fetch(`${S.base}/api/odv/riunioni/${id.r}/convocazione.docx`, { headers: { cookie: o.cookie } }); assert.equal(docx.status, 200); assert.equal(Buffer.from(await docx.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  });

  test('presenze: solo i membri; l\'esterno presente richiede il documento; la Direzione non vede presenze né documenti', async () => {
    const p = must(await m1.get(`/api/odv/riunioni/${id.r}`), 'riunione').partecipanti; const di = (c) => p.find((x) => x.cognome === c).id;
    const pres = [{ id: di('Scopesi'), presente: true }, { id: di('Pratovecchi'), presente: true, collegato: true }, { id: di('Cupelli'), presente: false, nota: 'assente giustificato' }, { id: di('Rossi'), presente: true }];
    assert.equal((await o.put(`/api/odv/riunioni/${id.r}/presenze`, { presenze: pres })).s, 403);
    const no = await m1.put(`/api/odv/riunioni/${id.r}/presenze`, { presenze: [...pres, { id: id.est, presente: true }] });
    assert.equal(no.s, 400); assert.match(no.j.error, /Carlo Bianchi \(esterno\) indica il documento di identità/);
    const ok = must(await m1.put(`/api/odv/riunioni/${id.r}/presenze`, { presenze: [...pres, { id: id.est, presente: true, documento_tipo: 'Carta di identità', documento_numero: 'CA1234567' }], ora_inizio_effettiva: '10:05', ora_fine_effettiva: '11:50' }), 'presenze');
    assert.deepEqual([ok.stato, ok.ora_inizio_effettiva, ok.partecipanti.find((x) => x.id === id.est).documento_numero], ['SVOLTA', '10:05', 'CA1234567']);
    const dir = must(await o.get(`/api/odv/riunioni/${id.r}`), 'riunione');
    assert.deepEqual([dir.riservato, dir.partecipanti.some((x) => x.presente != null || x.documento_numero), dir.partecipanti.some((x) => x.cognome === 'Bianchi')], [true, false, false], 'la Direzione vede convocati e invitati, non presenze, documenti e persone audite non invitate');
  });

  test('verbale: precompilato, chiuso e firmato dal redattore, approvato dagli altri due con giorno e ora; la Direzione legge solo quello approvato', async () => {
    assert.equal((await o.post(`/api/odv/riunioni/${id.r}/verbale`, {})).s, 403);
    const v = must(await m1.post(`/api/odv/riunioni/${id.r}/verbale`, {}), 'verbale'); id.v = v.id;
    assert.deepEqual([v.stato, v.numero, v.contenuto.punti.map((x) => x.titolo)], ['BOZZA', 1, ['Esame dei flussi informativi', 'Piano di vigilanza 2027']]);
    const inc = await m1.post(`/api/odv/verbali/${id.v}/chiudi`, {}); assert.equal(inc.s, 400); assert.match(inc.j.error, /Manca la discussione di: Esame dei flussi informativi; Piano di vigilanza 2027/);
    const cont = { ...v.contenuto, punti: v.contenuto.punti.map((x, i) => ({ ...x, discussione: `Discussione del punto ${i + 1}.`, decisioni: i ? '' : 'L\'Organismo prende atto.' })) };
    must(await m2.put(`/api/odv/verbali/${id.v}`, { contenuto: cont }), 'bozza');
    assert.deepEqual(must(await o.get('/api/odv/verbali'), 'archivio Direzione'), { riservato: false, solo_approvati: true, verbali: [] });
    assert.equal((await o.get(`/api/odv/verbali/${id.v}`)).s, 403, 'la bozza è riservata ai membri');
    const ch = must(await m1.post(`/api/odv/verbali/${id.v}/chiudi`, {}), 'chiusura');
    assert.deepEqual([ch.stato, ch.firme.map((f) => [f.cognome, f.ruolo, Boolean(f.firmato_at)]), ch.email.destinatari.sort()], ['IN_APPROVAZIONE', [['Scopesi', 'REDATTORE', true], ['Cupelli', 'APPROVATORE', false], ['Pratovecchi', 'APPROVATORE', false]], ['cupelli@esempio.test', 'pratovecchi@esempio.test']]);
    assert.equal((await uno(`SELECT from_addr FROM public.email_log WHERE ref=$1 ORDER BY id DESC LIMIT 1`, [`odv:verbale:${id.v}`])).from_addr, 'odv@toscanadiagnostica.it');
    assert.equal((await m2.put(`/api/odv/verbali/${id.v}`, { contenuto: cont })).s, 400, 'chiuso: non si modifica');
    assert.equal((await m1.post(`/api/odv/verbali/${id.v}/approva`, { esito: 'APPROVATO' })).s, 403, 'il redattore ha già firmato');
    assert.equal(must(await m2.get('/api/odv/badges'), 'contatori').da_approvare, 1);
    const a2 = must(await m2.post(`/api/odv/verbali/${id.v}/approva`, { esito: 'APPROVATO' }), 'approvazione 1');
    assert.equal(a2.stato, 'IN_APPROVAZIONE'); assert.equal((await m2.post(`/api/odv/verbali/${id.v}/approva`, { esito: 'APPROVATO' })).s, 400);
    const a3 = must(await m3.post(`/api/odv/verbali/${id.v}/approva`, { esito: 'APPROVATO' }), 'approvazione 2');
    assert.deepEqual([a3.stato, a3.firme.every((f) => f.firmato_at && f.esito === 'APPROVATO'), Boolean(a3.approvato_at)], ['APPROVATO', true, true]);
    const arch = must(await o.get('/api/odv/verbali'), 'archivio Direzione');
    assert.deepEqual(arch.verbali.map((x) => [x.id, x.stato, x.firme, x.firme_attese]), [[id.v, 'APPROVATO', 3, 3]]);
    assert.equal(must(await o.get(`/api/odv/verbali/${id.v}`), 'verbale approvato').sola_lettura, true);
    const f = await fetch(`${S.base}/api/odv/verbali/${id.v}/file.docx`, { headers: { cookie: o.cookie } }); assert.equal(f.status, 200);
    assert.equal((await m1.put(`/api/odv/riunioni/${id.r}`, { data: OGGI, ora_inizio: '09:00', odg: [] })).s, 400, 'riunione con verbale chiuso: non si modifica');
  });

  test('richiesta di modifica: il verbale torna in bozza e le firme si azzerano', async () => {
    const r = must(await m2.post('/api/odv/riunioni', { data: OGGI, ora_inizio: '15:00', odg: [{ titolo: 'Punto unico' }] }), 'riunione 2');
    const p = must(await m2.get(`/api/odv/riunioni/${r.id}`), 'riunione').partecipanti;
    must(await m2.put(`/api/odv/riunioni/${r.id}/presenze`, { presenze: p.map((x) => ({ id: x.id, presente: true })) }), 'presenze');
    const v = must(await m2.post(`/api/odv/riunioni/${r.id}/verbale`, {}), 'verbale');
    must(await m2.put(`/api/odv/verbali/${v.id}`, { contenuto: { ...v.contenuto, punti: [{ titolo: 'Punto unico', discussione: 'Testo.', decisioni: '' }] } }), 'bozza');
    must(await m2.post(`/api/odv/verbali/${v.id}/chiudi`, {}), 'chiusura');
    assert.equal((await m3.post(`/api/odv/verbali/${v.id}/approva`, { esito: 'RESPINTO' })).s, 400, 'serve la modifica richiesta');
    const b = must(await m3.post(`/api/odv/verbali/${v.id}/approva`, { esito: 'RESPINTO', nota: 'Correggere il punto unico.' }), 'richiesta di modifica');
    assert.deepEqual([b.stato, b.firme, b.chiuso_at], ['BOZZA', [], null]);
  });

  test('flussi informativi: report mensile con le sezioni, note della Direzione, invio da odv@ ai membri; report automatico una volta sola', async () => {
    const mese = OGGI.slice(0, 7);
    must(await o.put(`/api/odv/flussi/note/${mese}`, { operazioni_straordinarie: 'Acquisizione della società Alfa in corso di perfezionamento.', note: '' }), 'note');
    assert.equal((await m1.put(`/api/odv/flussi/note/${mese}`, { operazioni_straordinarie: 'x' })).s, 403);
    const f = must(await o.post('/api/odv/flussi/report', { periodo: mese, invia: true }), 'report');
    assert.deepEqual([f.periodo, f.invio.inviato, f.invio.destinatari.sort()], [mese, true, ['cupelli@esempio.test', 'pratovecchi@esempio.test', 'scopesi@esempio.test']]);
    const dati = (await uno('SELECT dati, octet_length(docx) AS n FROM odv.flussi WHERE id=$1', [f.id]));
    assert.equal(dati.dati.sezioni.length, 15); assert.ok(dati.n > 5000);
    const sez = Object.fromEntries(dati.dati.sezioni.map((s) => [s.chiave, s]));
    assert.equal(sez.personale.disponibile, true, sez.personale.motivo); assert.equal(sez.straordinarie.disponibile, true);
    assert.match(JSON.stringify(sez.straordinarie.blocchi), /Acquisizione della società Alfa/);
    assert.match(sez.incassi.motivo, /Modulo non attivo/, 'Cash non avviato in questa prova: la sezione lo dichiara');
    assert.equal((await uno(`SELECT from_addr FROM public.email_log WHERE ref=$1`, [`odv:flusso:${f.id}`])).from_addr, 'odv@toscanadiagnostica.it');
    const el = must(await m3.get('/api/odv/flussi'), 'flussi');
    assert.deepEqual([el.flussi[0].id, el.flussi[0].ha_docx, Boolean(el.flussi[0].inviato_at), el.sezioni.length], [f.id, true, true, 15]);
    assert.equal((await o.post('/api/odv/flussi/report', { periodo: '2999-01' })).s, 400);
    const d = await fetch(`${S.base}/api/odv/flussi/${f.id}/file.docx`, { headers: { cookie: m3.cookie } }); assert.equal(d.status, 200);
  });

  test('piano di vigilanza riservato ai membri; rilievi: li apre l\'ODV, la Direzione li legge e risponde senza chiuderli', async () => {
    assert.equal((await o.get('/api/odv/attivita')).s, 403);
    const a = must(await m3.post('/api/odv/attivita', { anno: Number(OGGI.slice(0, 4)), area: 'Rapporti con la Pubblica Amministrazione', titolo: 'Verifica delle autorizzazioni sanitarie', membro_id: id.m3, scadenza: OGGI, stato: 'PIANIFICATA' }), 'attività');
    must(await m3.put(`/api/odv/attivita/${a.id}`, { anno: Number(OGGI.slice(0, 4)), titolo: 'Verifica delle autorizzazioni sanitarie', stato: 'CONCLUSA', esito: 'Nessuna anomalia.' }), 'conclusa');
    assert.equal((await o.post('/api/odv/rilievi', { titolo: 'x x' })).s, 403);
    const r = must(await m1.post('/api/odv/rilievi', { titolo: 'Deleghe di spesa da formalizzare', gravita: 'ALTA', destinatario: 'Direzione', azione: 'Formalizzare le deleghe', scadenza: OGGI }), 'rilievo');
    must(await o.put(`/api/odv/rilievi/${r.id}/riscontro`, { riscontro: 'Deleghe in firma al prossimo CdA.' }), 'riscontro');
    const el = must(await o.get('/api/odv/rilievi'), 'rilievi');
    assert.deepEqual(el.map((x) => [x.titolo, x.stato, x.riscontro]), [['Deleghe di spesa da formalizzare', 'IN_CORSO', 'Deleghe in firma al prossimo CdA.']]);
    const h = must(await m1.get('/api/odv/home'), 'home');
    assert.deepEqual([h.k.rilievi_aperti, h.k.attivita_concluse, h.k.verbali_approvati, h.segnalazioni_url], [1, 1, 1, 'https://toscanadiagnostica.wbisweb.it/#/']);
    assert.ok(must(await m1.get('/api/odv/registro'), 'registro').length > 10); assert.equal((await o.get('/api/odv/registro')).s, 403);
  });

  test('report con tutti i moduli attivi: ogni sezione legge dal proprio modulo senza errori (schemi veri, archivi vuoti)', async () => {
    const moduli = ['retail', 'crediti', 'finance', 'cash', 'audit', 'circolari', 'sgi', 'integration', 'business', 'room', 'orders', 'nc'];
    for (const k of moduli) { const r = await o.post(`/api/travaso/${k}/run`, {}); if (r.s >= 300 && !/già attivo|Sorgente non collegata/.test(r.text)) throw new Error(`avvio ${k}: ${r.s} ${r.text}`); }
    const f = must(await o.post('/api/odv/flussi/report', { periodo: OGGI.slice(0, 7) }), 'report');
    const sez = (await uno('SELECT dati FROM odv.flussi WHERE id=$1', [f.id])).dati.sezioni;
    assert.deepEqual(sez.filter((s) => !s.disponibile && !/Modulo non attivo/.test(s.motivo)).map((s) => `${s.chiave}: ${s.motivo}`), [], 'nessuna lettura fallita');
    assert.deepEqual(sez.filter((s) => !s.disponibile).map((s) => s.chiave), ['costi'], 'Finance non si avvia in prova (sorgente non collegata); tutte le altre sezioni leggono');
    assert.ok(sez.find((s) => s.chiave === 'personale').kpi.length === 3);
  });
});


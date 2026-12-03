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
  test('bozza con Claude: riempie solo i campi vuoti, non sovrascrive, conta i segnaposti; la richiesta porta odg, presenti e appunti', async () => {
    const B = await import('../src/modules/odv/lib/bozzaAi.js');
    const cont = { premessa: '', varie: '', chiusura: '', punti: [{ titolo: 'Flussi informativi', relatore: '', discussione: 'Testo già scritto dal redattore.', decisioni: '' }, { titolo: 'Piano di vigilanza 2027', relatore: '', discussione: '', decisioni: '' }] };
    const bozza = { premessa: '', varie: '', punti: [{ titolo: 'flussi  informativi', discussione: 'Testo della bozza.', decisioni: 'L\'Organismo prende atto.' }, { titolo: 'Piano di vigilanza 2027', discussione: 'Il Presidente illustra il piano. [da completare: contenuto del piano]', decisioni: '[da completare: determinazioni dell\'Organismo sul punto]' }] };
    const out = B.applicaBozza(cont, bozza);
    assert.deepEqual([out.riempiti, out.saltati, out.segnaposti], [3, 1, 2]);
    assert.deepEqual(out.contenuto.punti.map((p) => [p.discussione.slice(0, 20), p.decisioni.slice(0, 22)]), [['Testo già scritto da', 'L\'Organismo prende att'], ['Il Presidente illust', '[da completare: determ']]);
    assert.equal(cont.punti[1].discussione, '', 'il contenuto di partenza non viene toccato');
    assert.equal(B.applicaBozza(cont, bozza, { sovrascrivi: true }).contenuto.punti[0].discussione, 'Testo della bozza.');
    const req = B.richiestaBozza({ riunione: { numero: 1, anno: 2026, data: '2026-12-10', tipo: 'ORDINARIA', odg: [{ titolo: 'Flussi informativi', relatore: 'Enrico Scopesi' }] }, partecipanti: [{ tipo: 'MEMBRO', nome: 'Enrico', cognome: 'Scopesi', ruolo: 'Presidente', presente: true }, { tipo: 'MEMBRO', nome: 'Iacopo', cognome: 'Cupelli', presente: false }, { tipo: 'ESTERNO', nome: 'Carlo', cognome: 'Bianchi', ruolo: 'Consulente', presente: true }], appunti: 'Esaminato il report di novembre.' });
    for (const x of ['1. Flussi informativi (relatore: Enrico Scopesi)', 'Componenti presenti: Enrico Scopesi (Presidente)', 'Assenti: Iacopo Cupelli', 'Persone in audizione: Carlo Bianchi (Consulente)', 'Esaminato il report di novembre.']) assert.ok(req.includes(x), x);
    assert.match(B.richiestaBozza({ riunione: { numero: 1, anno: 2026, data: '2026-12-10', odg: [] }, partecipanti: [], appunti: '' }), /nessun appunto: predisponi la sola struttura/);
  });
  test('cockpit dei flussi: sei mesi chiusi, sintesi in parole di mese, semestre e confronto', () => {
    assert.deepEqual(R.seiMesi('2027-02'), ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
    const mesi = R.seiMesi('2026-11');
    const s = R.sintesiSerie({ titolo: 'Incassi delle strutture', unita: '€', disponibile: true, valori: [80000, 90000, 100000, 95000, 110000, 121000] }, mesi);
    assert.equal(s.mese, 'Incassi delle strutture: 121.000 € a novembre, +10% su ottobre (110.000 €).');
    assert.equal(s.semestre, 'Incassi delle strutture: 596.000 € nel semestre, media mensile 99.333 €; mese più alto novembre (121.000 €), più basso giugno (80.000 €).');
    assert.equal(s.confronto, 'Incassi delle strutture: novembre 121.000 € contro una media del semestre di 99.333 € (+21,8%).');
    assert.deepEqual([s.totale, s.variazione_mese], [596000, 10]);
    const p = R.sintesiSerie({ titolo: 'Copertura dei turni', unita: '%', disponibile: true, valori: [null, 90, 92.5, 88, 95, 97] }, mesi);
    assert.equal(p.mese, 'Copertura dei turni: 97% a novembre, +2 punti su ottobre (95%).'); assert.match(p.semestre, /media del semestre 92,5%; minimo a settembre \(88%\), massimo a novembre \(97%\)/);
    assert.match(R.sintesiSerie({ titolo: 'Audit', unita: 'n', disponibile: false, motivo: 'modulo non attivo', valori: [null, null, null, null, null, null] }, mesi).mese, /dato non disponibile \(modulo non attivo\)/);
    assert.match(R.sintesiSerie({ titolo: 'Uscite di personale', unita: 'n', disponibile: true, valori: [0, 0, 0, 0, 0, 2] }, mesi).mese, /Uscite di personale: 2 a novembre, contro 0 a ottobre\./);
  });
  test('convocazione firmata dal Presidente', () => {
    const r = { numero: 1, anno: 2026, data: '2026-12-10', ora_inizio: '10:00', modalita: 'PRESENZA', tipo: 'ORDINARIA', odg: [{ titolo: 'Punto' }] };
    const f = A.testoConvocazione(r, [], { ruolo: 'Il Presidente', nome: 'Enrico Scopesi' }).find((b) => b.firme).firme;
    assert.deepEqual(f, [{ ruolo: 'Il Presidente', nome: 'Enrico Scopesi', quando: '' }]);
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
  let S, o, dz, db, m1, m2, m3; const id = {}; const PW = 'Membro-Odv-2026x!';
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
    assert.deepEqual((await db.query('SELECT cognome, tipo, carica FROM odv.membri ORDER BY id')).rows.map((m) => [m.cognome, m.tipo, m.carica]), [['Scopesi', 'ESTERNO', 'PRESIDENTE'], ['Pratovecchi', 'ESTERNO', 'MEMBRO'], ['Cupelli', 'INTERNO', 'MEMBRO']], 'Scopesi Presidente, Cupelli membro interno, Pratovecchi membro');
    const accedi = async (m, email) => {
      const pid = (await uno(`INSERT INTO public.people (kind, status, last_name, first_name, email) VALUES ('ESTERNO','ATTIVO',$1,$2,$3) RETURNING id`, [m.cognome, m.nome, email])).id;
      const uid = (await uno(`INSERT INTO public.users (email, full_name, first_name, last_name, level, status, auth_provider, person_id, password_hash, must_change_password) VALUES ($1,$2,$3,$4,'USER','ACTIVE','LOCAL',$5,$6,false) RETURNING id`, [email, `${m.cognome} ${m.nome}`, m.nome, m.cognome, pid, await bcrypt.hash(PW, 4)])).id;
      await db.query(`INSERT INTO public.grants (user_id, module_key, profile) VALUES ($1,'odv','MEMBRO')`, [uid]);
      await db.query('UPDATE odv.membri SET email=$2 WHERE id=$1', [m.id, email]);
      const c = client(S.base); const r = await c.post('/api/auth/login', { email, password: PW }); if (r.s >= 300) throw new Error(`login ${email}: ${r.s} ${r.text}`);
      const da = (await c.get('/api/auth/me')).j?.user?.consensi_da_accettare || []; if (da.length) await c.post('/api/consensi/accetta', { documenti: da }); return c;
    };
    [id.m1, id.m2, id.m3] = membri.map((m) => m.id);
    // Direzione che non è il titolare della Suite (amministratore): legge solo i verbali approvati, non vede presenze né bozze
    { const email = 'direzione.test@toscanadiagnostica.it';
      await db.query(`INSERT INTO public.users (email, full_name, first_name, last_name, level, status, auth_provider, password_hash, must_change_password) VALUES ($1,'Direzione Test','Dora','Direzione','ADMIN','ACTIVE','LOCAL',$2,false)`, [email, await bcrypt.hash(PW, 4)]);
      dz = client(S.base); const r = await dz.post('/api/auth/login', { email, password: PW }); if (r.s >= 300) throw new Error(`login direzione: ${r.s} ${r.text}`);
      const da = (await dz.get('/api/auth/me')).j?.user?.consensi_da_accettare || []; if (da.length) await dz.post('/api/consensi/accetta', { documenti: da }); }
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
    // v0.99.52: la scheda si salva così come torna dall'elenco (gli id BIGINT arrivano come stringhe)
    for (const m of el.membri || el) { const b = { ...m }; for (const k of ['id', 'ha_cv', 'cv_nome', 'cv_at', 'accesso', 'anagrafica']) delete b[k]; const r = await o.put(`/api/odv/membri/${m.id}`, b); assert.equal(r.s, 200, `salvataggio di ${m.cognome}: ${JSON.stringify(r.b || r.j || '')}`); }
    assert.equal((await o.put(`/api/odv/membri/${id.m1}`, { ...base, carica: 'PRESIDENTE', person_id: '' })).s, 200);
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

  test('documenti: la Direzione corregge i dati senza ricaricare il file; la correzione va nel registro; i membri non possono', async () => {
    const doc = must(await o.get('/api/odv/documenti'), 'documenti').find((d) => d.kind === 'MODELLO_231' && d.corrente);
    const r = must(await o.put(`/api/odv/documenti/${doc.id}`, { titolo: doc.titolo, revisione: '01', data_doc: '2026-12-03', approvato_da: 'CdA del 31/07/2026', note: '' }), 'correzione');
    assert.equal(r.cambi.approvato_da.a, 'CdA del 31/07/2026');
    const dopo = must(await o.get('/api/odv/documenti'), 'documenti').find((d) => d.id === doc.id);
    assert.deepEqual([dopo.revisione, dopo.data_doc, dopo.approvato_da, dopo.nome, dopo.bytes], ['01', '2026-12-03', 'CdA del 31/07/2026', doc.nome, doc.bytes]);
    assert.equal((await m2.put(`/api/odv/documenti/${doc.id}`, { titolo: 'x x' })).s, 403);
    assert.ok(must(await m1.get('/api/odv/registro'), 'registro').some((x) => x.azione === 'DOCUMENTO_DATI_MODIFICATI'));
  });

  test('riunione: membri convocati di diritto, invitati interni dall\'elenco ed esterni con documento, convocazione da odv@', async () => {
    const r = must(await o.post('/api/odv/riunioni', { data: OGGI, ora_inizio: '10:00', ora_fine: '12:00', luogo: 'Direzione Generale, Firenze', modalita: 'MISTA', collegamento: 'https://teams.esempio.test/odv', tipo: 'ORDINARIA',
      odg: [{ titolo: 'Esame dei flussi informativi', relatore: 'Enrico Scopesi' }, { titolo: 'Piano di vigilanza 2027' }] }), 'riunione');
    id.r = r.id;
    assert.deepEqual([r.numero, r.stato, r.partecipanti.map((p) => [p.cognome, p.ruolo, p.invitato])], [1, 'PIANIFICATA', [['Scopesi', 'Presidente', true], ['Pratovecchi', 'Membro', true], ['Cupelli', 'Membro interno', true]]]);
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
    assert.equal((await dz.put(`/api/odv/riunioni/${id.r}/presenze`, { presenze: pres })).s, 403);
    const no = await m1.put(`/api/odv/riunioni/${id.r}/presenze`, { presenze: [...pres, { id: id.est, presente: true }] });
    assert.equal(no.s, 400); assert.match(no.j.error, /Carlo Bianchi \(esterno\) indica il documento di identità/);
    const ok = must(await m1.put(`/api/odv/riunioni/${id.r}/presenze`, { presenze: [...pres, { id: id.est, presente: true, documento_tipo: 'Carta di identità', documento_numero: 'CA1234567' }], ora_inizio_effettiva: '10:05', ora_fine_effettiva: '11:50' }), 'presenze');
    assert.deepEqual([ok.stato, ok.ora_inizio_effettiva, ok.partecipanti.find((x) => x.id === id.est).documento_numero], ['SVOLTA', '10:05', 'CA1234567']);
    const dir = must(await dz.get(`/api/odv/riunioni/${id.r}`), 'riunione');
    assert.deepEqual([dir.riservato, dir.partecipanti.some((x) => x.presente != null || x.documento_numero), dir.partecipanti.some((x) => x.cognome === 'Bianchi')], [true, false, false], 'la Direzione vede convocati e invitati, non presenze, documenti e persone audite non invitate');
  });

  test('verbale: precompilato, chiuso e firmato dal redattore, approvato dagli altri due con giorno e ora; la Direzione legge solo quello approvato', async () => {
    assert.equal((await dz.post(`/api/odv/riunioni/${id.r}/verbale`, {})).s, 403);
    const v = must(await m1.post(`/api/odv/riunioni/${id.r}/verbale`, {}), 'verbale'); id.v = v.id;
    assert.deepEqual([v.stato, v.numero, v.contenuto.punti.map((x) => x.titolo)], ['BOZZA', 1, ['Esame dei flussi informativi', 'Piano di vigilanza 2027']]);
    const ai = await m1.post(`/api/odv/verbali/${id.v}/bozza-ai`, { appunti: 'x' }); assert.equal(ai.s, 400); assert.match(ai.j.error, /chiave Anthropic non è configurata/);
    assert.equal((await dz.post(`/api/odv/verbali/${id.v}/bozza-ai`, { appunti: 'x' })).s, 403);
    must(await m1.put(`/api/odv/verbali/${id.v}`, { contenuto: { ...v.contenuto, punti: v.contenuto.punti.map((x) => ({ ...x, discussione: 'Testo. [da completare: esito]', decisioni: '' })) } }), 'bozza con segnaposti');
    const seg = await m1.post(`/api/odv/verbali/${id.v}/chiudi`, {}); assert.equal(seg.s, 400); assert.match(seg.j.error, /restano parti "\[da completare"/);
    must(await m1.put(`/api/odv/verbali/${id.v}`, { contenuto: v.contenuto }), 'bozza vuota');
    const inc = await m1.post(`/api/odv/verbali/${id.v}/chiudi`, {}); assert.equal(inc.s, 400); assert.match(inc.j.error, /Manca la discussione di: Esame dei flussi informativi; Piano di vigilanza 2027/);
    const cont = { ...v.contenuto, punti: v.contenuto.punti.map((x, i) => ({ ...x, discussione: `Discussione del punto ${i + 1}.`, decisioni: i ? '' : 'L\'Organismo prende atto.' })) };
    must(await m2.put(`/api/odv/verbali/${id.v}`, { contenuto: cont }), 'bozza');
    assert.deepEqual(must(await dz.get('/api/odv/verbali'), 'archivio Direzione'), { riservato: true, verbali: [] }, 'chi è Direzione ma non titolare non apre i verbali');
    assert.equal((await dz.get(`/api/odv/verbali/${id.v}`)).s, 403, 'la bozza è riservata ai membri');
    // v0.99.55: il titolare della Suite legge e scrive la bozza come un componente, ma non chiude né approva
    { const b = must(await o.get(`/api/odv/verbali/${id.v}`), 'bozza al titolare'); assert.equal(b.sola_lettura, false);
      assert.equal(must(await o.get('/api/odv/verbali'), 'archivio titolare').solo_approvati, false);
      if (b.stato === 'BOZZA') { must(await o.put(`/api/odv/verbali/${id.v}`, { contenuto: b.contenuto }), 'il titolare salva la bozza'); assert.equal((await o.post(`/api/odv/verbali/${id.v}/chiudi`, {})).s, 403, 'la chiusura con firma resta di un componente'); }
      assert.equal((await o.post(`/api/odv/verbali/${id.v}/approva`, { esito: 'APPROVATO' })).s, 403); }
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
    assert.equal((await dz.get(`/api/odv/verbali/${id.v}`)).s, 403); assert.equal(must(await o.get(`/api/odv/verbali/${id.v}`), 'verbale approvato al titolare').stato, 'APPROVATO');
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
    // v0.99.55: senza l'email di un componente la convocazione non parte e la riunione non risulta convocata
    { const pg = (await import('pg')).default; const d2 = new pg.Client({ connectionString: S.url }); await d2.connect();
      await d2.query(`UPDATE odv.partecipanti SET email=NULL WHERE riunione_id=$1 AND membro_id=$2`, [r.id, id.m1]);
      const no = await m2.post(`/api/odv/riunioni/${r.id}/convoca`, {}); assert.equal(no.s, 400); assert.match(JSON.stringify(no.j || no.b || no.text || ''), /manca l'email di Enrico Scopesi/);
      assert.equal((await d2.query('SELECT convocata_at FROM odv.riunioni WHERE id=$1', [r.id])).rows[0].convocata_at, null); await d2.end(); }
    // v0.99.54: la scheda corretta dopo la creazione della riunione arriva ai partecipanti (email per la convocazione, carica)
    const scheda = { cognome: 'Scopesi', nome: 'Enrico', tipo: 'ESTERNO', carica: 'PRESIDENTE', qualifica: 'Avvocato', attivo: true };
    must(await o.put(`/api/odv/membri/${id.m1}`, { ...scheda, email: 'nuova.scopesi@esempio.test' }), 'email corretta');
    const dopo = must(await m2.get(`/api/odv/riunioni/${r.id}`), 'riunione').partecipanti.find((x) => x.membro_id === id.m1);
    assert.deepEqual([dopo.email, dopo.ruolo], ['nuova.scopesi@esempio.test', 'Presidente']);
    must(await o.put(`/api/odv/membri/${id.m1}`, { ...scheda, email: 'scopesi@esempio.test' }), 'email ripristinata');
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
    const ck = must(await o.get('/api/odv/flussi/cockpit?fresco=1'), 'cockpit');
    assert.deepEqual([ck.mesi.length, ck.serie.length, ck.gruppi.length, ck.etichette.length], [6, 15, 4, 6]);
    assert.deepEqual(ck.serie.filter((x) => !x.disponibile && x.motivo !== 'modulo non attivo').map((x) => `${x.chiave}: ${x.motivo}`), [], 'nessuna lettura fallita sugli schemi veri');
    assert.deepEqual(ck.serie.filter((x) => !x.disponibile).map((x) => x.chiave), ['pagamenti']);
    assert.ok(ck.serie.every((x) => x.sintesi.mese && x.sintesi.semestre && x.sintesi.confronto));
  });

  test('tutto il personale: consulta cruscotto, componenti, documenti in vigore e date delle riunioni; nient\'altro; gli esterni senza profilo no', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    const nuovo = async (email) => { await db.query(`INSERT INTO public.users (email, full_name, first_name, last_name, level, status, auth_provider, password_hash, must_change_password) VALUES ($1,'Persona Prova','Paola','Prova','USER','ACTIVE','LOCAL',$2,false)`, [email, await bcrypt.hash(PW, 4)]);
      const c = client(S.base); const r = await c.post('/api/auth/login', { email, password: PW }); if (r.s >= 300) throw new Error(`login ${email}: ${r.s} ${r.text}`);
      const da = (await c.get('/api/auth/me')).j?.user?.consensi_da_accettare || []; if (da.length) await c.post('/api/consensi/accetta', { documenti: da }); return c; };
    const p = await nuovo('personale.test@toscanadiagnostica.it');
    const st = must(await p.get('/api/odv/state'), 'stato').user;
    assert.deepEqual([st.role, st.personale, st.isMembro, st.direzione, st.leggeVerbali, st.redige], ['PERSONALE', true, false, false, false, false]);
    const h = must(await p.get('/api/odv/home'), 'cruscotto');
    assert.deepEqual(Object.keys(h.k).sort(), ['previste', 'svolte'], 'nessun numero su verbali, rilievi, piano e report');
    assert.ok(h.prossime.every((r) => !('luogo' in r)) && h.membri.length === 3 && h.membri.every((m) => !('scadenza' in m)));
    const mm = must(await p.get('/api/odv/membri'), 'componenti');
    assert.deepEqual(Object.keys(mm[0]).sort(), ['attivo', 'carica', 'cognome', 'id', 'nome', 'profilo', 'qualifica', 'tipo'], 'niente email, telefono, CV, accesso');
    const dd = must(await p.get('/api/odv/documenti'), 'documenti');
    assert.ok(dd.length >= 1 && dd.every((d) => d.corrente && ['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV'].includes(d.kind)), 'solo le revisioni in vigore dei tre documenti');
    const f = await fetch(`${S.base}/api/odv/documenti/${dd[0].id}/file`, { headers: { cookie: p.cookie } }); assert.equal(f.status, 200);
    const arch = (await db.query(`SELECT id FROM odv.documenti WHERE NOT corrente LIMIT 1`)).rows[0]; if (arch) assert.equal((await p.get(`/api/odv/documenti/${arch.id}/file`)).s, 404, 'le revisioni in archivio no');
    const rr = must(await p.get('/api/odv/riunioni'), 'calendario');
    assert.ok(rr.length >= 1); assert.deepEqual(Object.keys(rr[0]).sort(), ['anno', 'data', 'id', 'numero', 'ora_fine', 'ora_inizio', 'stato', 'tipo'], 'solo date e orari');
    for (const url of [`/api/odv/riunioni/${rr[0].id}`, '/api/odv/verbali', '/api/odv/flussi', '/api/odv/flussi/cockpit', '/api/odv/rilievi', '/api/odv/attivita', '/api/odv/registro', '/api/odv/persone', `/api/odv/membri/${id.m1}/cv`, `/api/odv/riunioni/${rr[0].id}/convocazione.pdf`])
      assert.equal((await p.get(url)).s, 403, url);
    assert.equal((await p.post('/api/odv/riunioni', { data: OGGI, ora_inizio: '09:00', odg: [{ titolo: 'x' }] })).s, 403);
    assert.equal((await up(p, '/api/odv/documenti', { kind: 'ALTRO', titolo: 'Prova' })).s, 403);
    assert.equal((await p.post('/api/odv/flussi/report', { periodo: '2026-11' })).s, 403);
    assert.deepEqual(must(await p.get('/api/odv/badges'), 'contatori'), { da_approvare: 0, verbali: 0, rilievi: 0, prossime: 0, membro: 0, verbali_visibili: 0, gestione: 0 });
    const tessere = (c) => c.get('/api/home/modules').then((r) => (r.j.areas || []).flatMap((a) => a.modules.map((m) => m.key)));
    assert.ok((await tessere(p)).includes('odv'), 'il widget è nella Home del personale');
    // accesso esterno senza profilo: fuori
    const e = await nuovo('esterno.senza.profilo@esempio.test');
    assert.equal((await e.get('/api/odv/home')).s, 403); assert.ok(!(await tessere(e)).includes('odv'), 'e non nella Home di un esterno senza profilo');
    assert.ok((await tessere(m1)).includes('odv'), 'il componente esterno con profilo lo vede');
  });

  test('membro interno già in anagrafica e già utente: la scheda si collega da sola (persona, email, qualifica) e riceve il profilo Membro', async () => {
    const pid = (await uno(`INSERT INTO public.people (kind, status, last_name, first_name, email, phone, job_title) VALUES ('DIPENDENTE','ATTIVO','Interni','Ivo','ivo.interni@esempio.test','055 000111','Responsabile Sicurezza e Qualità') RETURNING id`)).id;
    const uid = (await uno(`INSERT INTO public.users (email, full_name, first_name, last_name, level, status, auth_provider, person_id) VALUES ('ivo.interni@esempio.test','Interni Ivo','Ivo','Interni','USER','ACTIVE','ENTRA',$1) RETURNING id`, [pid])).id;
    const m = must(await o.post('/api/odv/membri', { cognome: 'interni', nome: 'IVO', tipo: 'INTERNO', carica: 'MEMBRO', attivo: true }), 'membro senza email');
    const x = must(await o.get('/api/odv/membri'), 'membri').find((y) => y.id === m.id);
    assert.deepEqual([x.person_id, x.email, x.telefono, x.qualifica, x.accesso.profilo, x.anagrafica.rapporto], [pid, 'ivo.interni@esempio.test', '055 000111', 'Responsabile Sicurezza e Qualità', 'MEMBRO', 'DIPENDENTE']);
    assert.equal((await uno(`SELECT profile FROM public.grants WHERE user_id=$1 AND module_key='odv'`, [uid])).profile, 'MEMBRO');
    // omonimi in anagrafica: nessun collegamento automatico
    await db.query(`INSERT INTO public.people (kind, status, last_name, first_name) VALUES ('DIPENDENTE','ATTIVO','Doppi','Dario'), ('LP','ATTIVO','Doppi','Dario')`);
    const d = must(await o.post('/api/odv/membri', { cognome: 'Doppi', nome: 'Dario', tipo: 'INTERNO', carica: 'MEMBRO', attivo: false }), 'omonimo');
    assert.equal(must(await o.get('/api/odv/membri'), 'membri').find((y) => y.id === d.id).person_id, null);
  });
});


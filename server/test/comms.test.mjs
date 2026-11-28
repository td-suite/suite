// v0.99.15 · Comunicazione (CEO, 28/11/2026): liste di distribuzione uniche (personale per tipo e struttura in cui lavora, clienti,
// contatti), consensi, esclusioni, campagne con prova, approvazione e invio, disiscrizione, liste a disposizione di Circolari.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const SALTA = !process.env.DATABASE_URL_TEST;

describe('Comunicazione: regole pure', () => {
  let R;
  before(async () => { R = await import('../src/modules/comms/lib/regole.js'); });
  test('telefoni, elenco incollato, SMS, campi', () => {
    assert.deepEqual([R.normTelefono('347 123 4567'), R.normTelefono('0039 347-1234567'), R.normTelefono('12'), R.cellulare('+39055776511')], ['+393471234567', '+393471234567', null, false]);
    const l = R.leggiIncollati('Mario Rossi <m.rossi@x.it>\n3471234567; Anna Bianchi\nboh\nm.rossi@x.it');
    assert.deepEqual([l.validi.length, l.scarti, l.validi[0].cognome, l.validi[1].telefono], [2, ['boh'], 'Rossi', '+393471234567']);
    assert.deepEqual([R.contaSms('a'.repeat(160)).parti, R.contaSms('a'.repeat(161)).parti, R.contaSms('ciao 😀').unicode], [1, 2, true]);
    assert.equal(R.personalizza('Gentile {nome} {cognome},', { nome: 'Anna' }), 'Gentile Anna,');
    assert.ok(R.controllaTesto({ canale: 'EMAIL', oggetto: 'x', corpo: 'Ciao {pippo}' }).some((a) => a.bloccante));
    assert.ok(R.controllaTesto({ canale: 'SMS', corpo: 'Il suo referto è pronto' }).some((a) => !a.bloccante && /referto/.test(a.testo)));
  });
  test('chi riceve: indirizzo, doppioni, esclusioni, consenso promozionale, tetto, clienti solo email', () => {
    const d = [{ origine: 'CONTATTO', ref: 1, email: 'a@x.it' }, { origine: 'CONTATTO', ref: 2, email: 'b@x.it' }, { origine: 'PERSONALE', ref: 3, email: 'A@x.it' }, { origine: 'CLIENTE', ref: 'O4', email: 'c@x.it', telefono: '3331112223' },
      { origine: 'CONTATTO', ref: 5, email: 'd@x.it' }, { origine: 'CONTATTO', ref: 6, email: 'e@x.it' }, { origine: 'CONTATTO', ref: 7 }, { origine: 'PERSONALE', ref: 8, email: 'p@x.it' }];
    const opt = { consensi: new Map([[1, 'CONCESSO'], [2, 'REVOCATO'], [5, 'CONCESSO'], [6, 'CONCESSO']]), esclusioni: new Set(['d@x.it']), recenti: new Map([['e@x.it', 2]]), tetto: 2 };
    const p = R.filtraDestinatari(d, { canale: 'EMAIL', finalita: 'PROMOZIONALE', ...opt });
    assert.deepEqual(p.ok.map((x) => x.indirizzo), ['a@x.it', 'c@x.it', 'p@x.it']);
    assert.deepEqual(p.esclusi.map((x) => x.motivo), ['consenso revocato', 'doppione: indirizzo già presente', 'in lista di esclusione', 'già 2 messaggi promozionali negli ultimi 7 giorni', 'email mancante o non valida']);
    const i = R.filtraDestinatari(d, { canale: 'EMAIL', finalita: 'ISTITUZIONALE', ...opt });
    assert.equal(i.ok.length, 5, 'istituzionale: niente consenso, ma esclusioni e doppioni sì');
    const s = R.filtraDestinatari(d, { canale: 'SMS', finalita: 'PROMOZIONALE', ...opt });
    assert.deepEqual([s.ok.length, s.esclusi.find((x) => x.ref === 'O4').motivo], [0, 'cliente senza consenso registrato: promozione solo per email']);
    assert.deepEqual([R.serveApprovazione(5, 'PROMOZIONALE'), R.serveApprovazione(100, 'ISTITUZIONALE'), R.serveApprovazione(101, 'ISTITUZIONALE')], [true, false, true]);
    assert.deepEqual([R.inFascia('SMS', new Date('2026-11-29T10:00:00Z')), R.inFascia('SMS', new Date('2026-11-30T10:00:00Z')), R.inFascia('SMS', new Date('2026-11-30T21:00:00Z')), R.inFascia('EMAIL', new Date('2026-11-29T23:00:00Z'))], [false, true, false, true]);
  });
});

describe('Comunicazione: statistiche, regole pure', () => {
  let S, I;
  before(async () => { S = await import('../src/modules/comms/lib/statistiche.js'); I = await import('../src/modules/comms/lib/invio.js'); });
  test('eventi del fornitore email, stati degli SMS, alias, tassi', () => {
    const e = S.leggiEventoBrevo({ event: 'click', email: 'A@x.it', 'message-id': '<1@b>', tags: ['campagna-7'], link: 'https://x.it', ts_event: 1764300000 });
    assert.deepEqual([e.tipo, e.email, e.messageId, e.campagnaId, e.link], ['CLIC', 'a@x.it', '<1@b>', 7, 'https://x.it']);
    assert.deepEqual(['delivered', 'unique_opened', 'proxy_open', 'hard_bounce', 'invalid_email', 'soft_bounce', 'spam', 'unsubscribed', 'request'].map((t) => S.leggiEventoBrevo({ event: t, email: 'a@x.it' })?.tipo || null),
      ['CONSEGNATO', 'APERTO', 'APERTO', 'RIMBALZO_DEFINITIVO', 'RIMBALZO_DEFINITIVO', 'RIMBALZO_TEMPORANEO', 'RECLAMO', 'DISISCRITTO', null]);
    assert.deepEqual([S.leggiStatoSms('DLVRD').consegnato, S.leggiStatoSms('DELIVERY_RECEIVED').consegnato, S.leggiStatoSms('UNKNRCPT').rimbalzo, S.leggiStatoSms('KO').rimbalzo, S.leggiStatoSms('WAITING').definitivo], [true, true, 'DEFINITIVO', 'TEMPORANEO', false]);
    assert.deepEqual(I.leggiAlias({ alias: [{ alias: 'TD', 'alias-state': 2 }, { alias: 'Prova', 'alias-state': 7 }, { alias: 'Vecchio', 'alias-state': 3 }], result: 'OK' }).map((a) => [a.alias, a.utilizzabile]), [['TD', true], ['Prova', false], ['Vecchio', false]]);
    const t = S.conTassi({ inviati: 200, consegnati: 190, aperti: 95, cliccati: 19, rimbalzi: 6, non_consegnati: 4, disiscritti: 2 }, 'EMAIL');
    assert.deepEqual([t.tasso_consegna, t.tasso_apertura, t.tasso_clic, t.tasso_rimbalzo, t.tasso_disiscrizione], [95, 50, 10, 5, 1]);
    assert.equal(S.conTassi({ inviati: 10, consegnati: 0, aperti: 0, cliccati: 0, rimbalzi: 0, non_consegnati: 0 }, 'EMAIL').tasso_consegna, null, 'senza esiti dal fornitore i tassi non si dichiarano');
  });
});

describe('Comunicazione: liste, consensi, campagne, disiscrizione, Circolari', { skip: SALTA }, () => {
  let H, S, db, O, D, finto, spedite = [], id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  before(async () => {
    // fornitore email finto: registra ciò che riceve e risponde come Brevo
    finto = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { spedite.push({ url: req.url, key: req.headers['api-key'], body: JSON.parse(b || '{}') }); res.writeHead(201, { 'content-type': 'application/json' }); res.end(JSON.stringify({ messageId: `<m${spedite.length}@finto>` })); }); });
    await new Promise((ok) => finto.listen(0, '127.0.0.1', ok));
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite({ env: { COMMS_BREVO_API_KEY: 'chiave-di-prova', COMMS_BREVO_URL: `http://127.0.0.1:${finto.address().port}`, COMMS_PAUSA_MS: '0' } });
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    D = await H.datiProva(S.base); O = D.o;
    const sedi = (await db.query(`SELECT id FROM public.sites WHERE active ORDER BY id LIMIT 2`)).rows.map((x) => x.id); id.s1 = sedi[0]; id.s2 = sedi[1];
    const p = async (kind, cognome, email, phone, site) => (await uno(`INSERT INTO public.people (kind, status, last_name, first_name, email, phone, site_id) VALUES ($1,'ATTIVO',$2,'Prova',$3,$4,$5) RETURNING id`, [kind, cognome, email, phone, site])).id;
    id.lp1 = await p('LP', 'Alfa', 'alfa@prova.it', '3471110001', id.s1);
    id.lp2 = await p('LP', 'Beta', 'beta@prova.it', null, null);
    id.dip = await p('DIPENDENTE', 'Gamma', 'gamma@prova.it', '3471110003', id.s2);
    await db.query(`INSERT INTO public.people (kind, status, last_name, first_name, email, site_id) VALUES ('LP','CESSATO','Cessato','Prova','cessato@prova.it',$1)`, [id.s1]);
    // Beta non ha sede in anagrafica ma ha turni in Room Planning nella sede 1
    if ((await uno(`SELECT to_regclass('room.turni') AS r`)).r) await db.query(`INSERT INTO room.turni (mese, sede_id, data, ora_da, ora_a, prof_id) VALUES (to_char(current_date, 'YYYY-MM'), $1, current_date, '08:00', '12:00', $2)`, [id.s1, id.lp2]);
    else id.senzaRoom = true;
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); finto?.close(); });

  test('il widget è in Direzione, il vecchio Comunicazione si chiama Community, i modelli di partenza ci sono', async () => {
    const m = (await db.query(`SELECT key, name, area FROM public.modules WHERE key IN ('comms','comunicazione') ORDER BY key`)).rows;
    assert.deepEqual(m.map((x) => [x.key, x.name, x.area]), [['comms', 'Comunicazione', 'DIREZIONE'], ['comunicazione', 'Community', 'RETAIL_FLOW']]);
    const mod = (await O.get('/api/comms/modelli')).j;
    assert.ok(mod.filter((x) => x.canale === 'EMAIL').length >= 5 && mod.some((x) => x.canale === 'SMS') && mod.some((x) => x.canale === 'WHATSAPP'));
    const c = (await O.get('/api/comms/cruscotto')).j.canali;
    assert.deepEqual([c.EMAIL.collegato, c.SMS.collegato, c.WHATSAPP.collegato], [true, false, false]);
  });

  test('lista dinamica dal personale: liberi professionisti di una struttura (sede in anagrafica o turni), cessati esclusi', async () => {
    const a = await O.post('/api/comms/liste/anteprima', { fonte: 'PERSONALE', tipi: ['LP'], sedi: [id.s1] });
    assert.equal(a.s, 200, a.text);
    assert.deepEqual(a.j.destinatari.map((d) => d.cognome).sort(), id.senzaRoom ? ['Alfa'] : ['Alfa', 'Beta']);
    assert.match(a.j.regola_testo, /liberi professionisti che lavora in/);
    const tutti = await O.post('/api/comms/liste/anteprima', { fonte: 'PERSONALE', tipi: ['LP', 'DIPENDENTE'], sedi: [] });
    assert.ok(['Alfa', 'Beta', 'Gamma'].every((c) => tutti.j.destinatari.some((d) => d.cognome === c)) && !tutti.j.destinatari.some((d) => d.cognome === 'Cessato'));
    const l = await O.post('/api/comms/liste', { nome: 'LP della sede 1', tipo: 'DINAMICA', per_circolari: true, regola: { fonte: 'PERSONALE', tipi: ['LP'], sedi: [id.s1] } });
    assert.equal(l.s, 201, l.text); id.listaLp = l.j.id;
    assert.equal((await O.post('/api/comms/liste', { nome: 'lp DELLA sede 1', tipo: 'STATICA' })).s, 400, 'nome già usato');
    const el = (await O.get('/api/comms/liste')).j.find((x) => x.id === id.listaLp);
    assert.deepEqual([el.numeri.totale, el.numeri.con_cellulare], id.senzaRoom ? [1, 1] : [2, 1]);
  });

  test('contatti incollati in una lista statica, con e senza consenso; doppioni non creati', async () => {
    id.listaMed = (await O.post('/api/comms/liste', { nome: 'Medici invianti', tipo: 'STATICA' })).j.id;
    const testo = 'Anna Verdi <anna@medici.it>\nluca@medici.it; 3331112223; Luca Neri\nnon valido';
    const prova = await O.post('/api/comms/contatti/importa', { testo, tipo: 'MEDICO', lista_id: id.listaMed });
    assert.deepEqual([prova.j.validi, prova.j.scarti], [2, ['non valido']]);
    assert.equal((await uno('SELECT count(*)::int AS n FROM comms.contatti')).n, 0, 'l\'anteprima non salva');
    const r = await O.post('/api/comms/contatti/importa', { testo, tipo: 'MEDICO', lista_id: id.listaMed, conferma: true });
    assert.deepEqual([r.j.nuovi, r.j.esistenti, r.j.in_lista], [2, 0, 2]);
    const bis = await O.post('/api/comms/contatti/importa', { testo: 'anna@medici.it\nsara@medici.it', tipo: 'MEDICO', lista_id: id.listaMed, conferma: true, consenso: { canali: ['EMAIL'], fonte: 'Modulo firmato in accettazione' } });
    assert.deepEqual([bis.j.nuovi, bis.j.esistenti, bis.j.in_lista], [1, 1, 1]);
    const c = (await O.get('/api/comms/contatti')).j.rows;
    assert.deepEqual(c.map((x) => [x.email, x.consensi?.EMAIL?.stato || null]).sort(), [['anna@medici.it', 'CONCESSO'], ['luca@medici.it', null], ['sara@medici.it', 'CONCESSO']]);
    id.sara = c.find((x) => x.email === 'sara@medici.it').id; id.anna = c.find((x) => x.email === 'anna@medici.it').id;
    assert.equal((await O.post('/api/comms/contatti', { tipo: 'MEDICO', email: 'ANNA@medici.it' })).s, 400, 'stessa email');
    assert.equal((await O.post(`/api/comms/contatti/${id.sara}/consenso`, { canale: 'EMAIL', stato: 'REVOCATO', fonte: 'Richiesta telefonica' })).s, 201);
  });

  test('campagna promozionale: solo chi ha il consenso, serve la prova, serve l\'approvazione; poi parte e la disiscrizione esclude', async () => {
    const c = await O.post('/api/comms/campagne', { nome: 'Prevenzione dicembre', finalita: 'PROMOZIONALE', canale: 'EMAIL', liste: [id.listaMed, id.listaLp], oggetto: 'Per {nome}: prevenzione', corpo: 'Gentile {nome} {cognome},\n\n## Novità\n\nTesto.\n\n[Prenota](https://www.toscanadiagnostica.it)' });
    assert.equal(c.s, 201, c.text); id.camp = c.j.id;
    let d = (await O.get(`/api/comms/campagne/${id.camp}`)).j;
    const personale = id.senzaRoom ? 1 : 2;
    assert.deepEqual([d.verifica.destinatari, d.verifica.esclusi, d.verifica.serve_approvazione], [1 + personale, 2, true], 'Anna con consenso e il personale; Luca senza consenso e Sara revocata fuori');
    assert.ok(d.verifica.blocchi.some((b) => /invio di prova/.test(b)));
    assert.equal((await O.post(`/api/comms/campagne/${id.camp}/invia`, { conferma_destinatari: d.verifica.destinatari })).s, 400, 'senza prova non parte');
    const pr = await O.post(`/api/comms/campagne/${id.camp}/prova`, {});
    assert.equal(pr.s, 200, pr.text);
    assert.deepEqual([spedite.length, spedite[0].key, spedite[0].body.sender.email, spedite[0].body.subject.startsWith('[PROVA] ')], [1, 'chiave-di-prova', 'info@toscanadiagnostica.it', true]);
    assert.equal((await O.post(`/api/comms/campagne/${id.camp}/invia`, { conferma_destinatari: 99 })).s, 400, 'numero dei destinatari da riconfermare');
    const ch = await O.post(`/api/comms/campagne/${id.camp}/invia`, { conferma_destinatari: 1 + personale });
    assert.equal(ch.j.stato, 'IN_APPROVAZIONE', ch.text);
    assert.equal(spedite.length, 1, 'niente parte prima dell\'approvazione');
    assert.equal((await O.get('/api/comms/badges')).j.da_approvare, 1);
    assert.equal((await O.post(`/api/comms/campagne/${id.camp}/approva`, { approva: true })).j.stato, 'APPROVATA');
    const via = await O.post(`/api/comms/campagne/${id.camp}/invia`, { conferma_destinatari: 1 + personale });
    assert.equal(via.j.stato, 'IN_INVIO', via.text);
    // nelle prove il pianificatore è spento: il giro della coda si avvia a richiesta
    const giro = await O.post('/api/jobs/comms:coda/run', {});
    assert.equal(giro.s, 200, giro.text); assert.deepEqual([giro.j.result.inviati, giro.j.result.concluse], [1 + personale, 1]);
    d = (await O.get(`/api/comms/campagne/${id.camp}`)).j;
    assert.deepEqual([d.stato, d.esito.inviati, d.esito.in_coda], ['INVIATA', 1 + personale, 0]);
    const anna = spedite.find((x) => x.body.to[0].email === 'anna@medici.it');
    assert.equal(anna.body.subject, 'Per Anna: prevenzione');
    assert.match(anna.body.htmlContent, /Gentile Anna Verdi,[\s\S]*<h2[^>]*>Novità<\/h2>[\s\S]*>Prenota<\/a>/);
    const url = anna.body.headers['List-Unsubscribe'].slice(1, -1);
    assert.match(url, /\/api\/comms\/pub\/d\//);
    const pag = await fetch(url.replace(/^https?:\/\/[^/]+/, S.base));
    assert.equal(pag.status, 200); assert.match(await pag.text(), /a•••@medici\.it/);
    assert.equal((await fetch(url.replace(/^https?:\/\/[^/]+/, S.base), { method: 'POST' })).status, 200);
    assert.deepEqual((await O.get('/api/comms/esclusioni')).j.map((e) => [e.indirizzo, e.motivo]), [['anna@medici.it', 'DISISCRIZIONE']]);
    const e = (await O.get('/api/comms/esclusioni')).j[0];
    assert.equal((await O.del(`/api/comms/esclusioni/${e.id}`)).s, 400, 'una disiscrizione non si annulla');
    // una nuova campagna istituzionale non raggiunge più Anna
    const c2 = (await O.post('/api/comms/campagne', { nome: 'Avviso', finalita: 'ISTITUZIONALE', canale: 'EMAIL', liste: [id.listaMed], oggetto: 'Avviso', corpo: 'Testo' })).j.id;
    const v2 = (await O.get(`/api/comms/campagne/${c2}`)).j.verifica;
    assert.deepEqual([v2.destinatari, v2.motivi['in lista di esclusione'], v2.serve_approvazione], [2, 1, false]);
  });

  test('statistiche: gli eventi del fornitore diventano consegne, aperture, clic, rimbalzi; il rimbalzo definitivo esclude da solo', async () => {
    const segreto = (await uno(`SELECT value FROM comms.impostazioni WHERE key='webhook_segreto'`)).value;
    const manda = (corpo, s = segreto) => fetch(`${S.base}/api/comms/pub/eventi/brevo/${s}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    assert.equal((await manda({ event: 'delivered', email: 'anna@medici.it' }, 'x'.repeat(segreto.length))).status, 404, 'segreto sbagliato');
    const anna = spedite.find((x) => x.body.to[0].email === 'anna@medici.it'); const alfa = spedite.find((x) => x.body.to[0].email === 'alfa@prova.it');
    const idAnna = `<m${spedite.indexOf(anna) + 1}@finto>`; const tag = [`campagna-${id.camp}`];
    const r = await manda([{ event: 'delivered', email: 'anna@medici.it', 'message-id': idAnna, tags: tag }, { event: 'unique_opened', email: 'anna@medici.it', 'message-id': idAnna, tags: tag }, { event: 'opened', email: 'anna@medici.it', 'message-id': idAnna, tags: tag },
      { event: 'click', email: 'Anna@Medici.it', 'message-id': idAnna, tags: tag, link: 'https://www.toscanadiagnostica.it' }, { event: 'click', email: 'anna@medici.it', 'message-id': idAnna, tags: tag, link: 'https://www.toscanadiagnostica.it' },
      { event: 'hard_bounce', email: 'alfa@prova.it', tags: tag, reason: 'mailbox does not exist' }, { event: 'delivered', email: 'sconosciuto@altrove.it', tags: tag }, { event: 'request', email: 'anna@medici.it', tags: tag }]);
    assert.equal(r.status, 200); assert.equal((await r.json()).registrati, 6, 'gli eventi di indirizzi non della campagna e quelli che non interessano si saltano');
    assert.ok(alfa, 'Alfa era tra i destinatari');
    const e = (await O.get(`/api/comms/campagne/${id.camp}`)).j.esito;
    const inviati = e.inviati;
    assert.deepEqual([e.consegnati, e.aperti, e.cliccati, e.rimbalzi, e.esiti_ricevuti, e.tasso_apertura, e.tasso_clic], [1, 1, 1, 1, true, 100, 100]);
    assert.deepEqual(e.link, [{ link: 'https://www.toscanadiagnostica.it', persone: 1, clic: 2 }]);
    assert.deepEqual(e.liste.map((l) => [l.lista, l.inviati]).sort(), [['LP della sede 1', inviati - 1], ['Medici invianti', 1]]);
    assert.ok((await O.get('/api/comms/esclusioni')).j.some((x) => x.indirizzo === 'alfa@prova.it' && x.motivo === 'RIMBALZO'), 'rimbalzo definitivo in esclusione');
    const cl = (await O.get(`/api/comms/campagne/${id.camp}/destinatari?filtro=cliccati`)).j;
    assert.deepEqual(cl.map((x) => [x.indirizzo, x.aperture, x.clic, x.disiscritto]), [['anna@medici.it', 2, 2, true]]);
    assert.deepEqual((await O.get(`/api/comms/campagne/${id.camp}/destinatari?filtro=non_consegnati`)).j.map((x) => x.indirizzo), ['alfa@prova.it']);
    const csv = await O.get(`/api/comms/campagne/${id.camp}/destinatari.csv`);
    assert.equal(csv.s, 200); assert.match(csv.text, /"Nome";"Indirizzo"/); assert.match(csv.text, /anna@medici\.it/);
    const st = (await O.get('/api/comms/statistiche?giorni=30')).j;
    const em = st.canali.find((c) => c.canale === 'EMAIL');
    assert.deepEqual([em.campagne, em.inviati, em.consegnati, em.rimbalzi, em.disiscritti], [1, inviati, 1, 1, 1]);
    assert.equal(st.campagne[0].id, id.camp);
    const v = await O.post('/api/comms/canali/SMS/verifica', {});
    assert.deepEqual([v.s, v.j.ok], [200, false]); assert.match(v.j.passi[0].testo, /COMMS_TWILIO_IE1_KEY_SID/);
    assert.match((await O.get('/api/comms/riferimenti')).j.webhook_email, /\/api\/comms\/pub\/eventi\/brevo\//);
  });

  test('canale non collegato: la campagna SMS si prepara ma non parte', async () => {
    const c = (await O.post('/api/comms/campagne', { nome: 'SMS chiusura', finalita: 'ISTITUZIONALE', canale: 'SMS', liste: [id.listaLp], corpo: 'Toscana Diagnostica: sede chiusa il 24/12.' })).j.id;
    const v = (await O.get(`/api/comms/campagne/${c}`)).j.verifica;
    assert.equal(v.destinatari, 1, 'solo chi ha un cellulare');
    assert.ok(v.blocchi.some((b) => /non collegato/.test(b)) && v.blocchi.some((b) => /mittente/.test(b)));
    assert.equal((await O.post(`/api/comms/campagne/${c}/prova`, { telefono: '3471234567' })).s, 400);
  });

  test('Circolari: la lista "per Circolari" compare tra le liste di Circolari con i destinatari che hanno un\'email', async () => {
    assert.equal((await O.post('/api/travaso/circolari/run')).s, 200);
    const liste = await O.get('/api/circolari/liste');
    assert.equal(liste.s, 200, liste.text);
    const l = liste.j.find((x) => x.automatica === `COMMS:${id.listaLp}`);
    assert.ok(l, 'specchiata'); assert.equal(l.nome, 'LP della sede 1 (Comunicazione)'); assert.equal(l.n_destinatari, id.senzaRoom ? 1 : 2);
    assert.ok(!liste.j.some((x) => x.automatica === `COMMS:${id.listaMed}`), 'solo quelle segnate per Circolari');
    await O.put(`/api/comms/liste/${id.listaLp}`, { nome: 'LP della sede 1', per_circolari: false });
    const dopo = (await O.get('/api/circolari/liste')).j.find((x) => x.automatica === `COMMS:${id.listaLp}`);
    assert.equal(dopo.attiva, false, 'tolta da Circolari: disattivata, non eliminata');
  });
});

describe('Comunicazione: SMS e WhatsApp con Twilio (fornitore finto)', { skip: SALTA }, () => {
  let H, S, db, O, finto, chiamate = [], id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const MODELLI = { contents: [
    { sid: 'HXapprovato', friendly_name: 'promo_prevenzione', language: 'it', variables: { 2: 'dicembre' }, types: { 'twilio/text': { body: 'Gentile {{1}}, a {{2}} la prevenzione ha un prezzo dedicato.' } }, approval_requests: { status: 'approved', category: 'MARKETING' } },
    { sid: 'HXservizio', friendly_name: 'avviso_sede', language: 'it', types: { 'twilio/text': { body: 'Gentile {{1}}, la sede osserva un orario diverso.' } }, approval_requests: { status: 'approved', category: 'UTILITY' } },
    { sid: 'HXattesa', friendly_name: 'in_attesa', language: 'it', types: { 'twilio/text': { body: 'Testo' } }, approval_requests: { status: 'pending', category: 'MARKETING' } }], meta: { next_page_url: null } };
  before(async () => {
    finto = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      const form = Object.fromEntries(new URLSearchParams(b)); chiamate.push({ method: req.method, url: req.url, auth: Buffer.from(String(req.headers.authorization || '').replace('Basic ', ''), 'base64').toString(), form });
      const json = (st, o) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url.startsWith('/v1/ContentAndApprovals')) return json(200, MODELLI);
      if (req.url.includes('/IncomingPhoneNumbers.json')) return json(200, { incoming_phone_numbers: [{ phone_number: '+390550000001', friendly_name: 'Centralino', capabilities: { sms: true } }] });
      if (req.method === 'POST' && req.url.endsWith('/Messages.json')) return form.To.endsWith('0009') ? json(400, { code: 21211, message: 'Invalid To number', status: 400 }) : json(201, { sid: `SM${String(chiamate.length).padStart(32, '0')}`, status: 'queued' });
      json(404, { message: 'non previsto' }); }); });
    await new Promise((ok) => finto.listen(0, '127.0.0.1', ok));
    const u = `http://127.0.0.1:${finto.address().port}`;
    H = await import('./helpers/suiteTest.mjs');
    const pg = (await import('pg')).default;
    S = await H.avviaSuite({ env: { COMMS_TWILIO_ACCOUNT_SID: 'AC1', COMMS_TWILIO_IE1_KEY_SID: 'SKie1', COMMS_TWILIO_IE1_KEY_SECRET: 'segretoIE1', COMMS_TWILIO_KEY_SID: 'SKus1', COMMS_TWILIO_KEY_SECRET: 'segretoUS1',
      COMMS_TWILIO_IE1_URL: u, COMMS_TWILIO_URL: u, COMMS_TWILIO_CONTENT_URL: u, COMMS_PAUSA_MS: '0' } });
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    O = (await H.datiProva(S.base)).o;
    const sede = (await uno(`SELECT id FROM public.sites WHERE active ORDER BY id LIMIT 1`)).id;
    for (const [c, t] of [['Uno', '3471110001'], ['Due', '3471110002'], ['Nove', '3471110009']]) await db.query(`INSERT INTO public.people (kind, status, last_name, first_name, phone, site_id) VALUES ('LP','ATTIVO',$1,'Prova',$2,$3)`, [c, t, sede]);
    id.lista = (await O.post('/api/comms/liste', { nome: 'LP con cellulare', tipo: 'DINAMICA', regola: { fonte: 'PERSONALE', tipi: ['LP'], sedi: [sede] } })).j.id;
  }, { timeout: 240000 });
  after(async () => { await db?.end().catch(() => {}); await S?.stop(); finto?.close(); });

  test('canali collegati, verifica, mittenti: numeri letti da Twilio e mittente con il nome aggiunto a mano', async () => {
    const c = (await O.get('/api/comms/cruscotto')).j.canali;
    assert.deepEqual([c.SMS.collegato, c.SMS.fornitore, c.WHATSAPP.collegato], [true, 'Twilio (regione Irlanda)', true]);
    const v = await O.post('/api/comms/canali/SMS/verifica', {});
    assert.equal(v.j.ok, true, v.text); assert.match(v.j.passi[1].testo, /\+390550000001/);
    assert.equal((await O.post('/api/comms/canali/WHATSAPP/verifica', {})).j.ok, true);
    assert.deepEqual((await O.post('/api/comms/mittenti/sms/aggiorna', {})).j.alias, ['+390550000001']);
    assert.equal((await O.post('/api/comms/mittenti', { canale: 'SMS', valore: 'Nome troppo lungo per un SMS' })).s, 400);
    id.alfa = (await O.post('/api/comms/mittenti', { canale: 'SMS', valore: 'TOSCANADIAG' })).j.id;
    assert.equal((await O.post('/api/comms/mittenti', { canale: 'WHATSAPP', valore: 'TOSCANADIAG' })).s, 400, 'WhatsApp vuole un numero');
    id.wa = (await O.post('/api/comms/mittenti', { canale: 'WHATSAPP', valore: '055 776511' })).j.id;
    assert.deepEqual((await O.get('/api/comms/riferimenti')).j.mittenti.filter((m) => m.canale !== 'EMAIL').map((m) => m.valore).sort(), ['+390550000001', '+39055776511', 'TOSCANADIAG']);
  });

  test('SMS: parte dalla regione Irlanda con il mittente scelto; lo stato arriva da Twilio; il numero che non riceverà mai va in esclusione', async () => {
    const c = (await O.post('/api/comms/campagne', { nome: 'Chiusura sede', finalita: 'ISTITUZIONALE', canale: 'SMS', liste: [id.lista], mittente_id: id.alfa, corpo: 'Toscana Diagnostica: {nome}, la sede è chiusa il 24/12.' })).j.id;
    const pr = await O.post(`/api/comms/campagne/${c}/prova`, { telefono: '347 999 0000' });
    assert.equal(pr.s, 200, pr.text);
    const prova = chiamate.filter((x) => x.method === 'POST').pop();
    assert.deepEqual([prova.url, prova.auth, prova.form.From, prova.form.To], ['/2010-04-01/Accounts/AC1/Messages.json', 'SKie1:segretoIE1', 'TOSCANADIAG', '+393479990000']);
    assert.match(prova.form.Body, /^PROVA Toscana Diagnostica: /); assert.match(prova.form.StatusCallback, /\/api\/comms\/pub\/eventi\/twilio\//);
    const v = (await O.get(`/api/comms/campagne/${c}`)).j.verifica;
    assert.deepEqual([v.destinatari, v.blocchi, v.costo_stimato], [3, [], 0.27]);
    assert.equal((await O.post(`/api/comms/campagne/${c}/invia`, { conferma_destinatari: 3 })).j.stato, 'IN_INVIO');
    const giro = (await O.post('/api/jobs/comms:coda/run', {})).j.result;
    if (!v.in_fascia) { assert.equal(giro.inviati, 0, 'fuori fascia oraria gli SMS non partono'); return; }
    assert.deepEqual([giro.inviati, giro.falliti, giro.concluse], [2, 1, 1], 'il numero rifiutato da Twilio è respinto');
    const inv = (await db.query(`SELECT indirizzo, fornitore_id, stato FROM comms.invii WHERE campagna_id=$1 ORDER BY indirizzo`, [c])).rows;
    assert.deepEqual(inv.map((x) => [x.indirizzo, x.stato]), [['+393471110001', 'INVIATO'], ['+393471110002', 'INVIATO'], ['+393471110009', 'FALLITO']]);
    const segreto = (await uno(`SELECT value FROM comms.impostazioni WHERE key='webhook_segreto'`)).value;
    const stato = (corpo, sg = segreto) => fetch(`${S.base}/api/comms/pub/eventi/twilio/${sg}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(corpo).toString() });
    assert.equal((await stato({ MessageSid: inv[0].fornitore_id, MessageStatus: 'delivered' }, 'y'.repeat(segreto.length))).status, 404);
    assert.equal((await stato({ MessageSid: inv[0].fornitore_id, MessageStatus: 'sent' })).status, 204);
    assert.equal((await stato({ MessageSid: inv[0].fornitore_id, MessageStatus: 'delivered' })).status, 204);
    assert.equal((await stato({ MessageSid: inv[1].fornitore_id, MessageStatus: 'undelivered', ErrorCode: '30006' })).status, 204);
    const e = (await O.get(`/api/comms/campagne/${c}`)).j.esito;
    assert.deepEqual([e.inviati, e.consegnati, e.rimbalzi, e.falliti, e.tasso_consegna], [2, 1, 1, 1, 50]);
    assert.deepEqual((await O.get('/api/comms/esclusioni')).j.map((x) => [x.canale, x.indirizzo, x.motivo]), [['SMS', '+393471110002', 'RIMBALZO']]);
  });

  test('WhatsApp: solo modelli approvati da Meta; il modello marketing obbliga la finalità promozionale; variabili compilate per destinatario', async () => {
    const m = (await O.get('/api/comms/whatsapp/modelli')).j;
    assert.deepEqual(m.modelli.map((x) => [x.sid, x.approvato, x.categoria, x.variabili]), [['HXapprovato', true, 'MARKETING', ['1', '2']], ['HXservizio', true, 'UTILITY', ['1']], ['HXattesa', false, 'MARKETING', []]]);
    const base = { nome: 'Prevenzione su WhatsApp', canale: 'WHATSAPP', liste: [id.lista], mittente_id: id.wa, corpo: '' };
    assert.equal((await O.post('/api/comms/campagne', { ...base, finalita: 'PROMOZIONALE', wa_modello_sid: 'HXattesa' })).s, 400, 'modello non approvato');
    assert.equal((await O.post('/api/comms/campagne', { ...base, finalita: 'PROMOZIONALE', wa_modello_sid: 'HXapprovato', wa_variabili: { 1: '', 2: '' } })).s, 400, 'variabile da compilare');
    const sbagliata = (await O.post('/api/comms/campagne', { ...base, finalita: 'ISTITUZIONALE', wa_modello_sid: 'HXapprovato', wa_variabili: { 1: '{nome}' } })).j.id;
    assert.ok((await O.get(`/api/comms/campagne/${sbagliata}`)).j.verifica.blocchi.some((b) => /categoria marketing/.test(b)));
    const c = (await O.post('/api/comms/campagne', { ...base, finalita: 'PROMOZIONALE', wa_modello_sid: 'HXapprovato', wa_variabili: { 1: '{nome} {cognome}' } })).j.id;
    const d = (await O.get(`/api/comms/campagne/${c}`)).j;
    assert.deepEqual([d.corpo, d.wa_variabili, d.wa_categoria], ['Gentile {nome} {cognome}, a dicembre la prevenzione ha un prezzo dedicato.', { 1: '{nome} {cognome}', 2: 'dicembre' }, 'MARKETING']);
    assert.equal((await O.post(`/api/comms/campagne/${c}/prova`, { telefono: '+39 347 999 0000' })).s, 200);
    const prova = chiamate.filter((x) => x.method === 'POST').pop();
    assert.deepEqual([prova.auth, prova.form.From, prova.form.To, prova.form.ContentSid, prova.form.Body], ['SKus1:segretoUS1', 'whatsapp:+39055776511', 'whatsapp:+393479990000', 'HXapprovato', undefined]);
    assert.deepEqual(JSON.parse(prova.form.ContentVariables), { 1: 'Titolare Test', 2: 'dicembre' });
    const v = (await O.get(`/api/comms/campagne/${c}`)).j.verifica;
    assert.deepEqual([v.blocchi, v.serve_approvazione], [[], true], 'promozionale: sempre con approvazione');
  });
});

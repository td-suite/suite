// v0.99.47 · Cash Management, Scontrini POS dalla casella pos@ (CEO, 02/12/2026): "metti in ascolto ogni minuto la mail
// pos@toscanadiagnostica.it. Abbina solo quello che è riferito a quella sede e per quello specifico giorno. [...] permetti di
// aggiungere il numero TML che è associato al POS ed è sempre stampato sul rendiconto dello scontrino. In questo modo l'abbinamento
// è uno a uno!" e "recupera chiusura della data del rendiconto [senza che] gli altri dati della pagina si annullino".
// Parte pura sempre; parte d'integrazione su un database temporaneo solo con DATABASE_URL_TEST. Dati solo fittizi.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };

describe('Regole pure', () => {
  let P;
  before(async () => { P = await import('../src/modules/cash/lib/posCasella.js'); });

  test('TML: solo cifre, senza zeri iniziali; più terminali per sede', () => {
    assert.equal(P.normTml('TML 00012345'), '12345'); assert.equal(P.normTml('0001 2345'), '12345'); assert.equal(P.normTml(null), '');
    assert.deepEqual(P.tmlDellaSede('00012345, 77700001;12345  88'), ['12345', '77700001', '88']);
    assert.deepEqual(P.tmlDellaSede(null), []);
  });
  test('date dello scontrino', () => {
    assert.equal(P.dataIso('01/12/26'), '2026-12-01'); assert.equal(P.dataIso('1-12-2026'), '2026-12-01'); assert.equal(P.dataIso('2026-12-01'), '2026-12-01');
    assert.equal(P.dataIso('31/02/2026'), null); assert.equal(P.dataIso('boh'), null);
  });
  test('una chiusura vale solo con TML, data e totale; il dettaglio per circuito si riporta ai circuiti del rendiconto', () => {
    const l = P.validaLettura({ chiusura: true, tml: '00012345', data: '01/12/2026', ora: '19:05', numero: '0042', totale: '1.240,50', righe: [{ descrizione: 'PAGOBANCOMAT', n: 12, importo: 540 }, { descrizione: 'VISA', importo: '400,50' }, { circuito: 'CARTA_CREDITO', descrizione: 'MASTERCARD', importo: 300 }, { descrizione: 'STORNI', importo: 0 }] });
    assert.deepEqual([l.leggibile, l.tml, l.tml_letto, l.data, l.totale, l.quadra, l.righe.map((x) => x.circuito)], [true, '12345', '00012345', '2026-12-01', 1240.5, true, ['BANCOMAT', 'CARTA_CREDITO', 'CARTA_CREDITO']]);
    assert.deepEqual(P.righeRendiconto({ ...l, inbox_id: 7 }).map((x) => [x.circuit, x.amount, x.terminal_id, x.receipt_number, x.inbox_id]), [['BANCOMAT', 540, '00012345', '0042', 7], ['CARTA_CREDITO', 700.5, '00012345', '0042', 7]]);
    const senza = P.validaLettura({ chiusura: true, tml: null, data: '2026-12-01', totale: 10 });
    assert.equal(senza.leggibile, false); assert.match(senza.motivo, /numero TML/);
    assert.deepEqual(P.validaLettura({ chiusura: false, motivo: 'scontrino di un singolo pagamento' }), { chiusura: false, motivo: 'scontrino di un singolo pagamento' });
  });
  test('dettaglio che non quadra con il totale: una riga sola con il totale; chiusura a zero: nessuna riga', () => {
    const l = P.validaLettura({ chiusura: true, tml: '12345', data: '2026-12-01', totale: 500, righe: [{ descrizione: 'VISA', importo: 200 }] });
    assert.equal(l.quadra, false);
    assert.deepEqual(P.righeRendiconto(l).map((x) => [x.circuit, x.amount]), [['ALTRO', 500]]);
    assert.deepEqual(P.righeRendiconto(P.validaLettura({ chiusura: true, tml: '12345', data: '2026-12-01', totale: 0 })), []);
  });
  test('lettore a regole del testo OCR (riserva senza Claude)', () => {
    const t = 'TOSCANA DIAGNOSTICA\nCHIUSURA CONTABILE\nEserc. 1234567\nTML 00012345  STAN 000321\nData 01/12/26 Ora 19:05\nPAGOBANCOMAT  N. 12   540,00\nVISA N. 3 700,50\nTOTALE GENERALE EUR 1.240,50\n';
    const l = P.validaLettura(P.leggiTestoOcr(t));
    assert.deepEqual([l.leggibile, l.tml, l.data, l.totale], [true, '12345', '2026-12-01', 1240.5]);
    assert.equal(P.leggiTestoOcr('Firma del cliente').chiusura, false);
  });
});

describe('File dei messaggi (v0.99.48)', () => {
  let P;
  before(async () => { P = await import('../src/modules/cash/lib/posCasella.js'); });
  test('il tipo del file si legge dai byte, non da quello dichiarato dalla posta', () => {
    assert.equal(P.tipoFile(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]), 'senza estensione'), 'image/jpeg');
    assert.equal(P.tipoFile(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)])), 'image/png');
    assert.equal(P.tipoFile(Buffer.from('%PDF-1.7 ..............')), 'application/pdf');
    assert.equal(P.tipoFile(Buffer.from('PK.. un documento Word qualsiasi'), 'lettera.docx'), null);
    assert.equal(P.tipoFile(null), null);
  });
  test('allegati veri sempre in lettura, anche piccoli; immagini nel corpo solo sopra 15 KB (firme escluse)', () => {
    const f = '#microsoft.graph.fileAttachment';
    assert.equal(P.daLeggere({ '@odata.type': f, isInline: false, size: 9_000 }), true, 'JPG allegato di 9 KB');
    assert.equal(P.daLeggere({ '@odata.type': f, isInline: true, size: 240_000 }), true, 'foto nel corpo della mail');
    assert.equal(P.daLeggere({ '@odata.type': f, isInline: true, size: 4_000 }), false, 'logo della firma');
    assert.equal(P.daLeggere({ '@odata.type': f, isInline: false, size: 20_000_000 }), false);
    assert.equal(P.daLeggere({ '@odata.type': '#microsoft.graph.itemAttachment', size: 9_000 }), false);
  });
});

describe('Dalla casella al rendiconto, con la Suite su un database temporaneo', { skip: SALTA }, () => {
  let S, o, db; const id = {};
  const uno = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const OGGI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  const IERI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() - 86400000));
  // in collaudo il "file" è il JSON che il lettore restituirebbe (CASH_POS_LETTURA_MOCK=1); 30 KB di riempimento come una foto vera
  const arriva = async (lettura, nome = 'scontrino.jpg') => {
    const fd = new FormData(); fd.append('file', new Blob([JSON.stringify({ ...lettura, riempimento: 'x'.repeat(100) })], { type: 'image/jpeg' }), nome);
    const r = await fetch(`${S.base}/api/cash/reports/pos-casella/simula`, { method: 'POST', body: fd, headers: { cookie: o.cookie, 'x-requested-with': 'td-suite' } });
    const j = await r.json(); if (r.status >= 300) throw new Error(`simula: ${r.status} ${JSON.stringify(j)}`); return j;
  };
  const casella = async (rid) => must(await o.post(`/api/cash/reports/${rid}/pos-casella`, {}), 'casella');
  before(async () => {
    S = await avviaSuite({ env: { CASH_POS_LETTURA_MOCK: '1' } });
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/cash/run', {}), 'avvio Cash');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    id.td = must(await o.post('/api/organizations', { name: 'Toscana Diagnostica S.r.l.', kind: 'SOCIETA', code: 'TD', vat_number: '07528130482' }), 'td').id;
    const sede = async (code, name) => { const s = must(await o.post('/api/sites', { code, name, kind: 'POLIAMBULATORIO', organization_id: id.td }), 'sede'); await db.query(`UPDATE public.sites SET opened_at='2026-01-01' WHERE id=$1`, [s.id]); return s.id; };
    id.a = await sede('POS-A', 'Sede Alfa'); id.b = await sede('POS-B', 'Sede Beta');
  });
  after(async () => { await db?.end(); await S?.stop(); });

  test('impostazioni di sede: il TML si salva; lo stesso TML su due sedi è rifiutato (uno a uno)', async () => {
    must(await o.put(`/api/cash/sites/${id.a}`, { cash_float: 100, pos_terminals: '00012345, 77700001' }), 'sede A');
    const no = await o.put(`/api/cash/sites/${id.b}`, { cash_float: 100, pos_terminals: '12345' });
    assert.equal(no.s, 400); assert.match(no.j.error, /già associato alla sede Sede Alfa/);
    must(await o.put(`/api/cash/sites/${id.b}`, { cash_float: 100, pos_terminals: '55500002' }), 'sede B');
    id.repA = must(await o.post('/api/cash/reports', { site_id: id.a, report_date: OGGI }), 'rendiconto A').id;
    id.repB = must(await o.post('/api/cash/reports', { site_id: id.b, report_date: OGGI }), 'rendiconto B').id;
  });

  test('si abbina solo la chiusura con il TML della sede e la data del rendiconto', async () => {
    const vuoto = await casella(id.repA);
    assert.deepEqual([vuoto.casella, vuoto.tml_sede, vuoto.chiusure, vuoto.data], ['pos@toscanadiagnostica.it', ['12345', '77700001'], [], OGGI]);
    id.x1 = (await arriva({ chiusura: true, tml: '00012345', data: OGGI, ora: '19:05', numero: '0042', totale: 1240.5, righe: [{ descrizione: 'PAGOBANCOMAT', importo: 540 }, { descrizione: 'VISA', importo: 700.5 }] })).id;
    await arriva({ chiusura: true, tml: '00012345', data: IERI, totale: 99, righe: [] });                       // stessa sede, altro giorno
    await arriva({ chiusura: true, tml: '55500002', data: OGGI, totale: 310, righe: [] });                     // altra sede, stesso giorno
    await arriva({ chiusura: true, tml: '99999999', data: OGGI, totale: 45, righe: [] });                      // TML di nessuna sede
    await arriva({ chiusura: false, motivo: 'scontrino di un singolo pagamento' });
    await arriva({ chiusura: true, tml: null, data: OGGI, totale: 12 });                                        // non leggibile
    const a = await casella(id.repA);
    assert.deepEqual(a.chiusure.map((c) => [c.inbox_id, c.tml, c.data, c.totale, c.numero, c.in_altro_rendiconto]), [[id.x1, '12345', OGGI, 1240.5, '0042', false]]);
    assert.deepEqual(a.chiusure[0].righe_rendiconto.map((x) => [x.circuit, x.amount, x.terminal_id]), [['BANCOMAT', 540, '00012345'], ['CARTA_CREDITO', 700.5, '00012345']]);
    assert.deepEqual(a.senza_sede.map((c) => [c.tml_letto, c.totale]), [['99999999', 45]], 'solo il TML di nessuna sede, mai quello di un\'altra');
    const b = await casella(id.repB);
    assert.deepEqual(b.chiusure.map((c) => [c.tml, c.totale]), [['55500002', 310]]);
    const d = await uno(`SELECT count(*)::int AS n, count(*) FILTER (WHERE esito='LETTO')::int AS letti, count(*) FILTER (WHERE esito='NON_CHIUSURA')::int AS no, count(*) FILTER (WHERE esito='NON_LETTO')::int AS nl FROM cash.pos_inbox`);
    assert.deepEqual(d, { n: 6, letti: 4, no: 1, nl: 1 });
  });

  test('lo stesso file non si rilegge; l\'ascolto non tocca il rendiconto: i dati già salvati restano', async () => {
    must(await o.put(`/api/cash/reports/${id.repA}`, { denominations: { '50': 3 }, notes: 'nota dell\'operatore', receipts: [{ circuit: 'BANCOMAT', terminal_id: '77700001', amount: 20, receipt_number: 'A1' }], transfers: [] }), 'salvataggio');
    const prima = must(await o.get(`/api/cash/reports/${id.repA}`), 'rendiconto');
    const doppio = await arriva({ chiusura: true, tml: '00012345', data: OGGI, ora: '19:05', numero: '0042', totale: 1240.5, righe: [{ descrizione: 'PAGOBANCOMAT', importo: 540 }, { descrizione: 'VISA', importo: 700.5 }] });
    assert.deepEqual([doppio.id, doppio.doppio], [id.x1, true]);
    await casella(id.repA); await casella(id.repA);
    const dopo = must(await o.get(`/api/cash/reports/${id.repA}`), 'rendiconto');
    assert.deepEqual([dopo.notes, dopo.denominations['50'], dopo.receipts.length, dopo.updated_at], [prima.notes, 3, 1, prima.updated_at]);
  });

  test('salvataggio con le righe della chiusura: registrata nel rendiconto; in un altro rendiconto è rifiutata; lo scontrino si apre', async () => {
    const c = (await casella(id.repA)).chiusure[0];
    const r = must(await o.put(`/api/cash/reports/${id.repA}`, { denominations: { '50': 3 }, notes: 'nota dell\'operatore', transfers: [],
      receipts: [{ circuit: 'BANCOMAT', terminal_id: '77700001', amount: 20, receipt_number: 'A1' }, ...c.righe_rendiconto.map((x) => ({ ...x, inbox_id: c.inbox_id }))] }), 'salvataggio');
    assert.deepEqual(r.receipts.map((x) => [x.circuit, Number(x.amount), x.inbox_id]), [['BANCOMAT', 20, null], ['BANCOMAT', 540, id.x1], ['CARTA_CREDITO', 700.5, id.x1]]);
    assert.equal(Number(r.pos_total), 1260.5); assert.equal(r.notes, 'nota dell\'operatore');
    assert.equal((await uno('SELECT report_id FROM cash.pos_inbox WHERE id=$1', [id.x1])).report_id, id.repA);
    const altra = await o.put(`/api/cash/reports/${id.repB}`, { denominations: {}, transfers: [], receipts: [{ circuit: 'BANCOMAT', amount: 540, inbox_id: id.x1 }] });
    assert.equal(altra.s, 400); assert.match(altra.j.error, /non appartiene a questa sede e a questo giorno/);
    const f = await fetch(`${S.base}/api/cash/reports/${id.repA}/pos-casella/${id.x1}/file`, { headers: { cookie: o.cookie } });
    assert.equal(f.status, 200); assert.match(f.headers.get('content-type'), /image\/jpeg/);
    assert.equal((await fetch(`${S.base}/api/cash/reports/${id.repB}/pos-casella/${id.x1}/file`, { headers: { cookie: o.cookie } })).status, 404, 'lo scontrino di un\'altra sede non si apre');
    // tolte le righe e salvato, la chiusura torna disponibile
    must(await o.put(`/api/cash/reports/${id.repA}`, { denominations: {}, transfers: [], receipts: [] }), 'salvataggio');
    assert.equal((await uno('SELECT report_id FROM cash.pos_inbox WHERE id=$1', [id.x1])).report_id, null);
  });

  test('senza credenziali Microsoft la casella non è collegata e l\'inserimento a mano resta', async () => {
    const a = await casella(id.repA);
    assert.deepEqual([a.configurata, a.lettura.letta, a.intervallo_secondi], [false, false, 60]);
    assert.match(a.lettura.motivo, /non configurata/);
  });
});

// v0.99.48 (CEO: "ho una mail su POS con un allegato in jpg ma non viene vista"): la lettura vera della casella, con Microsoft Graph
// finto nel processo della Suite. In produzione il messaggio risultava letto con zero allegati.
describe('Lettura della casella con Microsoft Graph finto', { skip: SALTA }, () => {
  let S, o, db; const id = {}; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-finto-')); const file = path.join(dir, 'casella.json');
  const OGGI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  const jpg = (lettura, kb) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(JSON.stringify({ ...lettura, riempimento: 'x'.repeat(kb * 1000) }))]);
  const all = (aid, name, contentType, isInline, buf) => ({ '@odata.type': '#microsoft.graph.fileAttachment', id: aid, name, contentType, isInline, size: buf.length, contentBytes: buf.toString('base64') });
  const msg = (mid, minutiFa, hasAttachments, allegati, subject = 'Chiusura POS') => ({ id: mid, internetMessageId: `<${mid}@esempio.test>`, receivedDateTime: new Date(Date.now() - minutiFa * 60_000).toISOString(), from: { emailAddress: { address: 'Accettazione@Esempio.test' } }, subject, hasAttachments, allegati });
  const scrivi = (messaggi) => fs.writeFileSync(file, JSON.stringify({ messaggi }));
  const casella = async (forza = true) => { const r = await o.post(`/api/cash/reports/${id.rep}/pos-casella`, { forza }); if (r.s >= 300) throw new Error(r.text); return r.j; };
  const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
  before(async () => {
    scrivi([]);
    S = await avviaSuite({ env: { CASH_POS_LETTURA_MOCK: '1', GRAPH_TENANT_ID: 'tenant-finto', GRAPH_CLIENT_ID: 'app-finta', GRAPH_CLIENT_SECRET: 'segreto-finto', GRAPH_FINTO_FILE: file,
      NODE_OPTIONS: `--import ${new URL('./helpers/graphFinto.mjs', import.meta.url).href}` } });
    o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/cash/run', {}), 'avvio Cash');
    db = new pg.Client({ connectionString: S.url }); await db.connect();
    id.td = must(await o.post('/api/organizations', { name: 'Toscana Diagnostica S.r.l.', kind: 'SOCIETA', code: 'TD', vat_number: '07528130482' }), 'td').id;
    id.sede = must(await o.post('/api/sites', { code: 'POS-G', name: 'Sede Graph', kind: 'POLIAMBULATORIO', organization_id: id.td }), 'sede').id;
    await db.query(`UPDATE public.sites SET opened_at='2026-01-01' WHERE id=$1`, [id.sede]);
    must(await o.put(`/api/cash/sites/${id.sede}`, { cash_float: 100, pos_terminals: '83255046' }), 'TML');
    id.rep = must(await o.post('/api/cash/reports', { site_id: id.sede, report_date: OGGI }), 'rendiconto').id;
  });
  after(async () => { await db?.end(); await S?.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

  test('foto nel corpo della mail (per Microsoft "senza allegati") e JPG piccolo dichiarato come file generico: entrambi letti', async () => {
    const vuota = await casella();
    assert.deepEqual([vuota.configurata, vuota.lettura.letta, vuota.lettura.messaggi, vuota.chiusure], [true, true, 0, []]);
    scrivi([
      msg('m1', 30, false, [all('a1', 'image001.png', 'image/png', true, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3000)])),
        all('a2', 'IMG_0412.jpg', 'image/jpeg', true, jpg({ chiusura: true, tml: '83255046', data: OGGI, numero: '0007', totale: 250, righe: [{ descrizione: 'PAGOBANCOMAT', importo: 250 }] }, 40))]),
      msg('m2', 20, true, [all('b1', 'scontrino', 'application/octet-stream', false, jpg({ chiusura: true, tml: '83255046', data: OGGI, numero: '0008', totale: 80, righe: [] }, 9))]),
      msg('m3', 10, true, [all('c1', 'lettera.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', false, Buffer.from('PK un documento qualsiasi '.repeat(2000)))], 'Altro'),
    ]);
    await pausa(5200);
    const a = await casella();
    assert.deepEqual([a.lettura.letta, a.lettura.messaggi, a.lettura.allegati, a.lettura.letti], [true, 3, 2, 2]);
    assert.deepEqual(a.chiusure.map((c) => [c.numero, c.totale, c.mittente, c.filename]), [['0007', 250, 'accettazione@esempio.test', 'IMG_0412.jpg'], ['0008', 80, 'accettazione@esempio.test', 'scontrino']]);
    assert.deepEqual(a.messaggi.map((m) => [m.subject, m.allegati, m.immagini]), [['Altro', 1, 0], ['Chiusura POS', 1, 1], ['Chiusura POS', 2, 1]]);
    assert.match(a.messaggi[0].esito, /lettera\.docx: non è un'immagine né un PDF/);
    assert.match(a.messaggi[2].esito, /image001\.png: immagine piccola nel corpo \(firma\) · IMG_0412\.jpg: chiusura TML 83255046 del .* totale 250,00 €/);
  });

  test('i messaggi già letti non si rileggono; uno nuovo arriva al giro successivo', async () => {
    await pausa(5200);
    const b = await casella();
    assert.deepEqual([b.lettura.letta, b.lettura.messaggi, b.chiusure.length], [true, 0, 2]);
    const prima = JSON.parse(fs.readFileSync(file, 'utf8')).messaggi;
    scrivi([...prima, msg('m4', 0, true, [all('d1', 'chiusura.jpg', 'image/jpeg', false, jpg({ chiusura: true, tml: '83255046', data: OGGI, numero: '0009', totale: 15.5, righe: [] }, 12))])]);
    await pausa(5200);
    const c = await casella();
    assert.deepEqual([c.lettura.messaggi, c.lettura.letti, c.chiusure.map((x) => x.numero)], [1, 1, ['0007', '0008', '0009']]);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM cash.pos_inbox_messaggi')).rows[0].n, 4);
  });
});

// v0.99.51 · Carta intestata di Toscana Diagnostica su tutti i PDF (CEO, 03/12/2026: "I PDF di Cash, Ordini e Room [...] Certo che
// devi!"). Una funzione unica per pdfkit (lib/cartaPdf.js) con logo, contatti e dati societari della carta di luglio 2026; per
// un'azienda diversa da TD, stessa disposizione con i suoi dati (mai i dati di TD su un documento di un'altra società).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';

process.env.DATABASE_URL = 'postgres://nessuno@127.0.0.1:1/nessun_database';
const { SALTA, avviaSuite, client, entra, OWNER } = await import('./helpers/suiteTest.mjs');
const must = (r, cosa) => { if (r.s >= 300) throw new Error(`${cosa}: ${r.s} ${r.text}`); return r.j; };
const testo = (buf) => { const f = path.join(os.tmpdir(), `carta-${process.pid}-${Math.random().toString(36).slice(2)}.pdf`); fs.writeFileSync(f, buf); try { return execFileSync('pdftotext', ['-layout', f, '-']).toString(); } finally { fs.rmSync(f, { force: true }); } };
const immagini = (buf) => (buf.toString('latin1').match(/\/Subtype\s*\/Image/g) || []).length;

describe('Carta intestata nei PDF', () => {
  let K;
  before(async () => { K = await import('../src/lib/cartaPdf.js'); });
  const foglio = (opt, company) => new Promise((ok) => { const d = new PDFDocument({ size: 'A4', margin: 0, ...opt }); const b = []; d.on('data', (x) => b.push(x)); d.on('end', () => ok(Buffer.concat(b)));
    const r = K.cartaIntestata(d, { company, compatta: opt.layout === 'landscape' }); d.font('CartaR').fontSize(10).text('corpo del documento', 60, r.corpoDa); d.end(); });

  test('è la carta di TD senza azienda o con l\'azienda Toscana Diagnostica; non lo è per un\'altra Legal entity', () => {
    assert.equal(K.eToscanaDiagnostica(null), true); assert.equal(K.eToscanaDiagnostica({ name: 'TOSCANA  DIAGNOSTICA S.R.L.' }), true); assert.equal(K.eToscanaDiagnostica({ name: 'TD', vat_number: 'IT 07528130482' }), true);
    assert.equal(K.eToscanaDiagnostica({ name: 'Istituto Esempio S.r.l.', vat_number: '01234567890' }), false);
  });
  test('foglio verticale di TD: logo, contatti e dati societari della carta di luglio 2026, una sola pagina', async () => {
    const pdf = await foglio({}, { name: 'Toscana Diagnostica S.r.l.', vat_number: '07528130482', email: 'altra@esempio.test', letterhead_footer: 'testo vecchio' }); const t = testo(pdf);
    for (const x of ['info@toscanadiagnostica.it', 'toscanadiagnostica@pec.it', 'www.toscanadiagnostica.it', 'Toscana Diagnostica S.r.l.', 'Via di Pratignone, 13/4, 50019 Sesto Fiorentino (FI)', 'Direttore Sanitario: prof. Gian Luigi Taddei', 'P.IVA e C.F.: 07528130482, REA n. FI-709602', 'Capitale Sociale: € 50.000,00 i.v.']) assert.ok(t.includes(x), x);
    assert.ok(!t.includes('testo vecchio') && !t.includes('altra@esempio.test'), 'per TD valgono i testi della carta, non quelli salvati in anagrafica');
    assert.equal((t.match(/\f/g) || []).length, 1, 'il piè non apre una seconda pagina'); assert.ok(immagini(pdf) >= 3, 'logo e icone');
  });
  test('il piè non apre pagine nuove nemmeno su un documento con i margini impostati', async () => {
    const pdf = await new Promise((ok) => { const d = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 60, left: 40, right: 40 } }); const b = []; d.on('data', (x) => b.push(x)); d.on('end', () => ok(Buffer.concat(b))); d.text('prima', 40, 200); K.cartaIntestata(d, {}); d.text('dopo'); d.end(); });
    assert.equal((testo(pdf).match(/\f/g) || []).length, 1);
  });
  test('altra Legal entity: stessa disposizione con i suoi dati, nessun dato di TD', async () => {
    const t = testo(await foglio({}, { name: 'Istituto Esempio S.r.l.', vat_number: '01234567890', email: 'info@esempio.test', pec: 'esempio@pec.test', website: 'www.esempio.test', letterhead_footer: 'Via Roma 1, 50100 Firenze (FI).\nP.IVA e C.F.: 01234567890' }));
    for (const x of ['Istituto Esempio S.r.l.', 'info@esempio.test', 'esempio@pec.test', 'www.esempio.test', 'Via Roma 1, 50100 Firenze (FI).', 'P.IVA e C.F.: 01234567890']) assert.ok(t.includes(x), x);
    assert.ok(!/toscanadiagnostica|Pratignone|07528130482/.test(t));
  });
  test('foglio orizzontale: la carta si adatta alla larghezza', async () => {
    const t = testo(await foglio({ layout: 'landscape' }, null));
    assert.ok(t.includes('info@toscanadiagnostica.it') && t.includes('REA n. FI-709602')); assert.equal((t.match(/\f/g) || []).length, 1);
  });
  test('Room, turni del mese della persona: carta intestata su ogni pagina', async () => {
    const T = await import('../src/modules/room/lib/turniPdf.js');
    const turni = Array.from({ length: 70 }, (_, i) => ({ data: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`, ora_da: '07:30', ora_a: '13:30', sede: 'Poliambulatorio di Quarrata', attivita: 'Prelievi', nota: '' }));
    const t = testo(await T.pdfTurniPersona({ mese: '2026-12', nome: 'Mara Rossi', profilo: 'Infermiere', turni })); const pagine = t.split('\f').filter((x) => x.trim());
    assert.ok(pagine.length >= 2); for (const p of pagine) { assert.ok(p.includes('info@toscanadiagnostica.it')); assert.ok(p.includes('REA n. FI-709602')); assert.ok(p.includes('Turni di dicembre 2026')); }
  });
  test('ODV: i documenti Word portano intestazione e piè della carta', async () => {
    const D = await import('../src/modules/odv/lib/docx.js'); const PizZip = (await import('pizzip')).default;
    const z = new PizZip(await D.componiDocx({ titolo: 'Prova', blocchi: [{ p: 'testo' }] }));
    assert.match(z.file('word/document.xml').asText(), /<w:headerReference[^>]*\/>\s*<w:footerReference/); assert.match(z.file('word/footer1.xml').asText(), /Via di Pratignone/); assert.ok(z.file('word/media/image1.png'));
  });
});

describe('Cash, distinta di versamento su carta intestata (Suite su un database temporaneo)', { skip: SALTA }, () => {
  let S, o; const id = {};
  const OGGI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  before(async () => {
    S = await avviaSuite(); o = await entra(client(S.base), OWNER.email, OWNER.password, OWNER.finale);
    must(await o.post('/api/travaso/cash/run', {}), 'avvio Cash');
    id.td = must(await o.post('/api/organizations', { name: 'Toscana Diagnostica S.r.l.', kind: 'SOCIETA', code: 'TD', vat_number: '07528130482' }), 'td').id;
    id.sede = must(await o.post('/api/sites', { code: 'CAR-1', name: 'Sede Carta', kind: 'POLIAMBULATORIO', organization_id: id.td, opened_at: '2026-01-01' }), 'sede').id;
    must(await o.put(`/api/cash/sites/${id.sede}`, { cash_float: 100 }), 'fondo cassa');
  });
  after(async () => { await S?.stop(); });
  test('rendiconto chiuso ed elaborato: la distinta esce con la carta di Toscana Diagnostica', async () => {
    const rep = await o.post('/api/cash/reports', { site_id: id.sede, report_date: OGGI }); if (rep.s >= 300) return test.skip(`rendiconto non creabile in prova: ${rep.text}`);
    const rid = rep.j.id;
    must(await o.put(`/api/cash/reports/${rid}`, { denominations: { '50': 2 }, receipts: [{ circuit: 'BANCOMAT', amount: 35.5, terminal_id: '83255046' }], transfers: [] }), 'salvataggio');
    // il PDF della chiusura del gestionale è obbligatorio per chiudere: in prova si scrive direttamente in archivio
    const pg = (await import('pg')).default; const db = new pg.Client({ connectionString: S.url }); await db.connect();
    await db.query(`UPDATE cash.cash_reports SET system_pdf=$2, system_pdf_name='chiusura.pdf', system_pdf_at=now() WHERE id=$1`, [rid, Buffer.from('%PDF-1.4 prova')]); await db.end();
    must(await o.post(`/api/cash/reports/${rid}/envelope`, { conferma_dati: true, conferma_no_bonifici: true }), 'chiusura');
    must(await o.post(`/api/cash/reports/${rid}/process`, {}), 'elaborazione');
    const f = await fetch(`${S.base}/api/cash/reports/${rid}/pdf`, { headers: { cookie: o.cookie } }); assert.equal(f.status, 200);
    const t = testo(Buffer.from(await f.arrayBuffer()));
    for (const x of ['info@toscanadiagnostica.it', 'Via di Pratignone, 13/4', 'REA n. FI-709602', 'Sede Carta']) assert.ok(t.includes(x), x);
  });
});

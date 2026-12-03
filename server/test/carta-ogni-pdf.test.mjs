// v0.99.52: nessun PDF del server con una testata propria. Ogni file che crea un PDF passa dalla carta intestata (lib/cartaPdf.js),
// direttamente o tramite la testata comune del proprio modulo; cartaSuOgniPagina mette la carta su tutte le pagine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { cartaSuOgniPagina } from '../src/lib/cartaPdf.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const tutti = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tutti(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
// passano dalla testata comune del modulo, che usa la carta
const TRAMITE = { 'modules/cash/pdf/controllo.js': 'distinta.js', 'modules/cash/pdf/custodia.js': 'distinta.js', 'modules/cash/pdf/versamento.js': 'distinta.js', 'modules/cash/routes/royalty.js': 'distinta.js', 'modules/cash/routes/siteRoyalty.js': 'distinta.js' };

test('ogni file che genera un PDF usa la carta intestata', () => {
  const senza = [];
  for (const f of tutti(SRC)) {
    const s = fs.readFileSync(f, 'utf8'); if (!s.includes('new PDFDocument(') || f.endsWith('cartaPdf.js')) continue;
    const rel = path.relative(SRC, f).replace(/\\/g, '/');
    if (/cartaPdf\.js/.test(s) || (TRAMITE[rel] && s.includes(TRAMITE[rel]))) continue;
    senza.push(rel);
  }
  assert.deepEqual(senza, [], `PDF senza carta intestata: ${senza.join(', ')}`);
  assert.match(fs.readFileSync(path.join(SRC, 'modules/cash/pdf/distinta.js'), 'utf8'), /cartaPdf\.js/);
});

test('cartaSuOgniPagina: intestazione e piè su tutte le pagine, contenuto dentro la pagina', async () => {
  const doc = new PDFDocument({ size: 'A4', margin: 40 }); cartaSuOgniPagina(doc);
  const pezzi = []; doc.on('data', (c) => pezzi.push(c)); const fine = new Promise((r) => doc.on('end', r));
  doc.fontSize(12).text('Prima pagina di prova', 40, 40); doc.addPage(); doc.text('Seconda pagina di prova', 40, 40);
  doc.addPage({ size: 'A4', layout: 'landscape' }); doc.text('Terza pagina orizzontale', 40, 40); doc.end(); await fine;
  const f = path.join(os.tmpdir(), `carta52-${process.pid}.pdf`); fs.writeFileSync(f, Buffer.concat(pezzi));
  try {
    for (const [n, atteso] of [[1, 'Prima pagina'], [2, 'Seconda pagina'], [3, 'Terza pagina']]) {
      const t = execFileSync('pdftotext', ['-f', String(n), '-l', String(n), '-layout', f, '-']).toString();
      assert.match(t, new RegExp(atteso)); assert.match(t, /info@toscanadiagnostica\.it/); assert.match(t, /REA n\. FI-709602/);
    }
    assert.match(execFileSync('pdfinfo', [f]).toString(), /Pages:\s+3/);
  } finally { fs.rmSync(f, { force: true }); }
});

test('Manuale distribuito: contiene il capitolo dell\'Organismo di Vigilanza', () => {
  const t = execFileSync('pdftotext', [path.join(SRC, 'modules/suiteguida/assets/manuale.pdf'), '-'], { maxBuffer: 64e6 }).toString();
  for (const c of ['32. Organismo di Vigilanza', '29. Recupero Crediti', '30. Public Affairs', '31. Comunicazione']) assert.ok(t.includes(c), c);
});

// v0.99.58: in produzione (03/12/2026) la stampa della pipeline dal Business Hub teneva fermo il server e Render rispondeva 502.
// Con la carta nel documento pdfkit rileggeva il file del carattere a ogni doc.font() del documento: 120 righe, 15 secondi di blocco.
test('la carta non rallenta il documento: il carattere si legge una volta, non a ogni cella', async () => {
  const FONT = path.join(SRC, 'modules/business/assets/LiberationSans-Regular.ttf');
  const doc = new PDFDocument({ size: 'A4', margin: 0 }); cartaSuOgniPagina(doc);
  doc.registerFont('R', FONT); doc.registerFont('B', path.join(SRC, 'modules/business/assets/LiberationSans-Bold.ttf'));
  const pezzi = []; doc.on('data', (c) => pezzi.push(c)); const fine = new Promise((r) => doc.on('end', r));
  const t0 = Date.now();
  for (let i = 0; i < 10000; i++) doc.font(i % 2 ? 'B' : 'R').fontSize(7).widthOfString('cella');   // quante ne fa una stampa di 100 righe e 50 colonne
  doc.text('fine', 40, 40); doc.end(); await fine; const ms = Date.now() - t0;
  assert.ok(ms < 2500, `10.000 cambi di carattere in ${ms} ms: il file del carattere viene riletto ogni volta`);
  assert.ok(Buffer.concat(pezzi).length > 5000);
});

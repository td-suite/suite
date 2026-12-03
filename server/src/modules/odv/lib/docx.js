// Impaginazione dei documenti dell'ODV (convocazione, verbale, report mensile) sulla CARTA INTESTATA di Toscana Diagnostica (luglio
// 2026): è il file templates/carta_intestata_2026-07.docx già usato dal Business Hub e dai Referti, con il logo e i contatti in testa e
// i dati societari al piede. v0.99.50 (CEO, 03/12/2026: "Hai in memoria la carta intestata di TD. Perché inventare? Usala!"): prima il
// modulo disegnava una propria testata. Meccanismo e primitive di business/lib/pacchettoDocx.js: del template si tengono testa, piè di
// pagina e stili, in mezzo va il corpo; qui il numero di pagina del piè resta. Font Arial, colori della carta.
// Un documento è una lista di blocchi: { h1 }, { h2 }, { p, bold, italic, size, align }, { elenco: [] }, { numerato: [] },
// { tabella: { head: [], rows: [[]], widths: [percentuali] } }, { kv: [[chiave, valore]] }, { spazio }, { firme: [{ nome, ruolo, quando }] }.
import fs from 'node:fs';
import PizZip from 'pizzip';
import { TEMPLATE_CARTA, C, LARGHEZZA, p, r, tabella, tabellaDati, testata, titoletto, elencoPuntato, vuoto, bordo, nil, margini } from '../../business/lib/pacchettoDocx.js';

const numerico = (v) => /^[-+]?[\d.]+(,\d+)?\s?(€|%|h)?$/.test(String(v ?? '').trim()) || /^\d[\d.]*\s\(/.test(String(v ?? '').trim());
const larghezze = (widths, n) => { const w = (widths && widths.length === n ? widths : Array.from({ length: n }, () => 100 / n)); const tot = w.reduce((a, b) => a + b, 0); const out = w.map((x) => Math.floor((LARGHEZZA * x) / tot)); out[n - 1] += LARGHEZZA - out.reduce((a, b) => a + b, 0); return out; };
const cellaTesto = (v, i, o = {}) => p(r(v ?? '', { sz: 18, color: C.testo, b: o.b }), { line: 252, jc: i > 0 && numerico(v) ? 'right' : 'left' });

export function blocchiXml(blocchi) {
  const out = [];
  for (const b of blocchi) {
    if (b.h1 != null) out.push(p(r(b.h1, { b: true, sz: 26, color: C.scuro }), { before: 320, after: 140, keepNext: true, border: bordo('bottom', C.accento, 12, 3) }));
    else if (b.h2 != null) out.push(titoletto(b.h2, { before: 200 }));
    else if (b.p != null) out.push(p(r(b.p, { sz: b.size || 20, b: b.bold, i: b.italic, color: b.italic ? C.grigio : C.testo }), { jc: b.align || 'both', after: b.after ?? 120, before: b.before ?? 0, line: 288 }));
    else if (b.elenco) out.push(elencoPuntato(b.elenco, { sz: 20 }));
    else if (b.numerato) b.numerato.forEach((x, i) => out.push(p([r(`${i + 1}.`, { b: true, color: C.scuro, sz: 20 }), r(`\t${x}`, { sz: 20 })], { tabs: '<w:tab w:val="left" w:pos="360"/>', ind: 'w:left="360" w:hanging="360"', after: 70, line: 276 })));
    else if (b.tabella) {
      const n = Math.max(b.tabella.head?.length || 0, ...b.tabella.rows.map((x) => x.length), 1); const w = larghezze(b.tabella.widths, n);
      const tot = (riga) => /^totale$/i.test(String(riga[0] ?? '').trim());
      out.push(tabellaDati((b.tabella.head?.length ? b.tabella.head : Array.from({ length: n }, () => '')).map((t, i) => ({ t, w: w[i] })), b.tabella.rows.map((riga) => Array.from({ length: n }, (_, i) => cellaTesto(riga[i], i, { b: tot(riga) })))));
      out.push(vuoto(160));
    } else if (b.kv) {
      const w = larghezze([34, 66], 2);
      out.push(tabella(w, b.kv.map(([k, v]) => [{ c: p(r(k, { b: true, sz: 18, color: C.scuro }), { line: 252 }), w: w[0], fill: C.chiaro, borders: [nil('top'), nil('left'), bordo('bottom', C.bianco, 8), nil('right')].join(''), mar: [90, 120, 90, 120] },
        { c: p(r(v ?? '', { sz: 18, color: C.testo }), { line: 252 }), w: w[1], borders: [nil('top'), nil('left'), bordo('bottom', C.bordo, 4), nil('right')].join(''), mar: [90, 120, 90, 120] }])));
      out.push(vuoto(160));
    } else if (b.firme && b.firme.length) {
      const w = larghezze(null, b.firme.length);
      out.push(vuoto(240));
      out.push(tabella(w, [b.firme.map((f, i) => ({ w: w[i], mar: [60, 80, 60, 80], borders: [bordo('top', C.bordo, 6), nil('left'), nil('bottom'), nil('right')].join(''),
        c: [p(r(f.ruolo || '', { sz: 16, color: C.grigio }), { jc: 'center', after: 40 }), p(r(f.nome, { b: true, sz: 20, color: C.scuro }), { jc: 'center', after: 30 }), p(r(f.quando || '', { sz: 15, i: true, color: C.grigio }), { jc: 'center' })].join('') }))]));
    } else if (b.spazio) out.push(vuoto(b.spazio));
  }
  return out.join('');
}

let tpl = null;
function carta() {
  if (!tpl) {
    const buf = fs.readFileSync(TEMPLATE_CARTA);
    const src = (new PizZip(buf).file('word/document.xml')?.asText() || '').replace(/\r\n?/g, '\n');
    const ib = src.indexOf('<w:body>'), is = src.lastIndexOf('<w:sectPr');
    if (ib < 0 || is < ib) throw new Error('Carta intestata non valida: manca <w:body> o <w:sectPr>');
    tpl = { buf, head: src.slice(0, ib + '<w:body>'.length), sect: src.slice(is) };
  }
  return tpl;
}

/** Documento su carta intestata: testata con occhiello, titolo e sottotitolo, poi i blocchi. Il piè della carta (dati societari e numero di pagina) resta com'è. */
export async function componiDocx({ titolo, sottotitolo = null, riservato = true, blocchi = [], occhiello = null }) {
  const { buf, head, sect } = carta();
  const zip = new PizZip(buf);
  const corpo = testata(occhiello || `Organismo di Vigilanza ex D.Lgs. 231/2001${riservato ? ' · Documento riservato' : ''}`, titolo, sottotitolo) + blocchiXml(blocchi);
  zip.file('word/document.xml', head + corpo + margini(sect));
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** DOCX → PDF con LibreOffice; null se la conversione non è disponibile (il DOCX resta comunque). */
export async function inPdf(docx) {
  try { const { docxToPdf } = await import('../../circolari/lib/pdf.js'); return await docxToPdf(docx); }
  catch (e) { console.warn(`[odv] PDF non prodotto: ${String(e.message).slice(0, 160)}`); return null; }
}

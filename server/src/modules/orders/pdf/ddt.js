// v0.99.83 · Documento di trasporto del Magazzino TD su carta intestata (DPR 472/1996: numero progressivo, data, mittente, destinatario,
// vettore, natura, qualità e quantità dei beni). Riporta luogo di ritiro e luogo di destinazione: è il documento che viaggia con il collo.
import PDFDocument from 'pdfkit';
import bwipjs from 'bwip-js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { itDate } from '../lib/util.js';
import { cartaIntestata } from '../../../lib/cartaPdf.js';

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const C = { teal: '#1C505E', blue: '#71B1BD', jet: '#01212C', grey: '#5B6B70', line: '#C9D9DC', light: '#EEF4F5' };
const MM = 2.8346;
const PAGE = { w: 595.28, h: 841.89 };
const M = { left: 18 * MM, right: 18 * MM, bottom: 14 * MM };
const W = PAGE.w - M.left - M.right;
const TOP = 46 * MM;
const BOTTOM = PAGE.h - 30 * MM;
const fullDT = (d) => (d ? new Date(d).toLocaleString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const dove = (p) => [p?.address, [p?.zip, p?.city, p?.province && `(${p.province})`].filter(Boolean).join(' ')].filter(Boolean).join(', ');

export async function buildDdtPdf({ ddt, order, company }) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, bufferPages: true, info: { Title: `DDT ${ddt.number}`, Author: company.name, Subject: 'Documento di trasporto', Creator: 'Suite TD' } });
  doc.registerFont('R', path.join(ASSETS, 'LiberationSans-Regular.ttf'));
  doc.registerFont('B', path.join(ASSETS, 'LiberationSans-Bold.ttf'));
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));
  let bc = null; try { bc = await bwipjs.toBuffer({ bcid: 'code128', text: order.number, scale: 2, height: 9, includetext: false, backgroundcolor: 'FFFFFF' }); } catch { /* senza codice a barre */ }
  const newPage = () => {
    doc.addPage(); cartaIntestata(doc, { company, margine: 18 });
    doc.font('B').fontSize(8.5).fillColor(C.teal).text(`Documento di trasporto ${ddt.number} · ordine ${order.number}`, M.left, TOP - 14, { width: W });
    doc.moveTo(M.left, TOP - 3).lineTo(PAGE.w - M.right, TOP - 3).lineWidth(.6).strokeColor(C.blue).stroke();
    return TOP + 2;
  };
  const section = (y, title) => { doc.rect(M.left, y, W, 14).fill(C.teal); doc.font('B').fontSize(9).fillColor('#fff').text(title, M.left + 6, y + 3, { width: W - 12 }); return y + 18; };
  const box = (x, y, w, h, label, righe) => {
    doc.rect(x, y, w, h).lineWidth(.6).strokeColor(C.line).stroke();
    doc.font('B').fontSize(7).fillColor(C.teal).text(label.toUpperCase(), x + 6, y + 5, { width: w - 12 });
    let yy = y + 16;
    righe.filter(Boolean).forEach((r, i) => { doc.font(i === 0 ? 'B' : 'R').fontSize(i === 0 ? 9.5 : 8.5).fillColor(C.jet).text(r, x + 6, yy, { width: w - 12 }); yy = doc.y + 1.5; });
  };
  const kv = (x, y, w, label, value) => {
    doc.font('R').fontSize(7).fillColor(C.grey).text(label, x, y, { width: w });
    doc.font('B').fontSize(9).fillColor(C.jet).text(value || '–', x, y + 9, { width: w - 6 });
  };
  let y = newPage();

  doc.font('B').fontSize(16).fillColor(C.jet).text('Documento di trasporto', M.left, y);
  doc.font('B').fontSize(12).fillColor(C.teal).text(`N. ${ddt.number} del ${itDate(ddt.issued_at)}`, M.left, y + 21);
  doc.font('R').fontSize(8).fillColor(C.grey).text(`D.P.R. 14 agosto 1996, n. 472 · ordine ${order.number}${order.urgent ? ' · URGENTE' : ''}`, M.left, y + 38);
  if (bc) { doc.image(bc, PAGE.w - M.right - 150, y, { width: 150, height: 28 }); doc.font('R').fontSize(7.5).fillColor(C.grey).text(order.number, PAGE.w - M.right - 150, y + 30, { width: 150, align: 'center' }); }
  y += 56;

  const half = (W - 10) / 2;
  box(M.left, y, half, 62, 'Mittente', [company.name, dove(company), company.vat_number && `P. IVA ${company.vat_number}`, company.phone && `Tel. ${company.phone}`]);
  box(M.left + half + 10, y, half, 62, 'Destinatario', [ddt.recipient.name, dove(ddt.recipient), ddt.recipient.vat_number && `P. IVA ${ddt.recipient.vat_number}`]);
  y += 70;
  box(M.left, y, half, 62, 'Luogo di ritiro', [ddt.pickup.name, dove(ddt.pickup), ddt.pickup.phone && `Tel. ${ddt.pickup.phone}`]);
  box(M.left + half + 10, y, half, 62, 'Luogo di destinazione (consegna)', [ddt.destination.name, dove(ddt.destination), [ddt.destination.referente && `Rif. ${ddt.destination.referente}`, ddt.destination.phone && `Tel. ${ddt.destination.phone}`].filter(Boolean).join(' · ')]);
  y += 72;

  const q4 = W / 4;
  kv(M.left + q4 * 2, y, q4, 'Trasporto a cura del', 'Vettore'); kv(M.left + q4 * 3, y, q4, 'Vettore', ddt.carrier); kv(M.left, y, q4 * 2, 'Causale del trasporto', ddt.causale);
  y = Math.max(y + 28, doc.y + 8);
  kv(M.left, y, q4, 'Numero colli', String(ddt.colli)); kv(M.left + q4, y, q4, 'Aspetto esteriore dei beni', ddt.aspetto || 'Scatola'); kv(M.left + q4 * 2, y, q4 * 2, 'Emesso da', `${ddt.user_name || ''} ${fullDT(ddt.issued_at)}`.trim());
  y += 30;

  y = section(y, 'Beni trasportati (quantità in confezioni)');
  const cols = [{ t: 'Codice', w: 62 }, { t: 'Descrizione', w: W - 62 - 70 - 150 }, { t: 'Confezioni', w: 70, al: 'right' }, { t: 'Lotto · scadenza', w: 150 }];
  const header = () => { let x = M.left; doc.rect(M.left, y, W, 13).fill(C.light); doc.font('B').fontSize(7).fillColor(C.teal); for (const c of cols) { doc.text(c.t, x + 3, y + 3.5, { width: c.w - 6, align: c.al || 'left', lineBreak: false }); x += c.w; } y += 15; };
  header();
  let tot = 0;
  for (const l of ddt.lines) {
    const lotti = (l.lots || []).map((p) => `${p.lot ? `lotto ${p.lot}` : 'senza lotto'}${p.expiry ? ` · scad. ${itDate(p.expiry)}` : ''}${(l.lots.length > 1 || p.qty !== l.qty) ? ` (${p.qty})` : ''}`).join('\n') || '–';
    const desc = `${l.name}${l.pack_label ? ` · ${l.pack_label}` : ''}`;
    doc.font('R').fontSize(8.5);
    const h = Math.max(16, doc.heightOfString(desc, { width: cols[1].w - 6 }) + 6, doc.heightOfString(lotti, { width: cols[3].w - 6 }) + 6);
    if (y + h > BOTTOM - 120) { y = newPage(); header(); }
    let x = M.left;
    doc.font('R').fontSize(8).fillColor(C.jet).text(l.code, x + 3, y + 3, { width: cols[0].w - 6, lineBreak: false }); x += cols[0].w;
    doc.font('R').fontSize(8.5).text(desc, x + 3, y + 3, { width: cols[1].w - 6 }); x += cols[1].w;
    doc.font('B').fontSize(9).text(String(l.qty), x + 3, y + 3, { width: cols[2].w - 6, align: 'right' }); x += cols[2].w;
    doc.font('R').fontSize(8).text(lotti, x + 3, y + 3, { width: cols[3].w - 6 });
    y += h; tot += l.qty;
    doc.moveTo(M.left, y).lineTo(PAGE.w - M.right, y).lineWidth(.4).strokeColor(C.line).stroke();
  }
  doc.font('B').fontSize(9).fillColor(C.jet).text(`Totale confezioni: ${tot}`, M.left, y + 5, { width: W - cols[3].w - 3, align: 'right' });
  y += 24;
  if (ddt.note) { doc.font('R').fontSize(7).fillColor(C.grey).text('Annotazioni per il vettore', M.left, y); doc.font('R').fontSize(9).fillColor(C.jet).text(ddt.note, M.left, y + 9, { width: W }); y = doc.y + 10; }

  if (y > BOTTOM - 96) y = newPage();
  y = Math.max(y, BOTTOM - 96);
  const t3 = (W - 20) / 3;
  [['Firma del mittente', 'Data e ora del ritiro'], ['Firma del vettore', 'Data e ora della consegna'], ['Firma del destinatario', 'Riserve']].forEach(([a, b], i) => {
    const x = M.left + i * (t3 + 10);
    doc.rect(x, y, t3, 84).lineWidth(.6).strokeColor(C.line).stroke();
    doc.font('B').fontSize(7).fillColor(C.teal).text(a.toUpperCase(), x + 6, y + 5, { width: t3 - 12 });
    doc.moveTo(x + 6, y + 42).lineTo(x + t3 - 6, y + 42).lineWidth(.4).strokeColor(C.grey).stroke();
    doc.font('R').fontSize(7).fillColor(C.grey).text(b, x + 6, y + 48, { width: t3 - 12 });
    doc.moveTo(x + 6, y + 76).lineTo(x + t3 - 6, y + 76).lineWidth(.4).strokeColor(C.grey).stroke();
  });

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) { doc.switchToPage(i); doc.font('R').fontSize(7.5).fillColor(C.grey).text(`DDT ${ddt.number} · pagina ${i + 1} di ${range.count}`, M.left, PAGE.h - M.bottom - 32, { width: W, align: 'right' }); }
  doc.end();
  return done;
}

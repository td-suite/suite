// Carta intestata di Toscana Diagnostica (luglio 2026) per i PDF disegnati con pdfkit.
// Regola della Suite (CEO, 03/12/2026): ogni documento esce sulla carta intestata, nessun modulo disegna una propria intestazione.
// I DOCX usano il file business/templates/carta_intestata_2026-07.docx; qui la stessa carta è ridisegnata per pdfkit con le sue
// immagini (logo e icone estratti dal file, in assets/carta) e i suoi testi: logo in alto a sinistra, contatti in alto a destra, dati
// societari centrati al piede. Vale per fogli verticali e orizzontali (si adatta alla larghezza della pagina).
// Per una Legal entity diversa da Toscana Diagnostica (Cash e Ordini lavorano per azienda) la disposizione è la stessa, con logo,
// contatti e dati societari di quella azienda: mai i dati di TD su un documento di un'altra società.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// v0.99.58: pdfkit rilegge e riesamina il file del carattere a ogni doc.font() quando lo stesso file è già nel documento con un altro
// nome (CartaR/CartaB della carta e R/B del documento sono lo stesso file): circa 150 ms a chiamata, bloccanti. Con la carta su ogni pagina una
// stampa di molte pagine teneva fermo il server per decine di secondi (502 in produzione, 03/12/2026). Dopo la prima lettura il
// carattere si tiene nella memoria del documento sotto il nome con cui è stato chiesto (vedi font(), più sotto).
const registrati = new WeakSet();
const usa = (doc, nome) => doc.font(nome);

const QUI = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(QUI, '..', 'assets', 'carta');
const FONT = path.join(QUI, '..', 'modules', 'cash', 'assets');
export const MM = 2.8346;
export const CARTA = {
  societa: 'Toscana Diagnostica S.r.l.', piva: '07528130482', colore: '#1B505F',
  contatti: [['icona-mail.png', 'info@toscanadiagnostica.it'], ['icona-mail.png', 'toscanadiagnostica@pec.it'], ['icona-web.png', 'www.toscanadiagnostica.it']],
  piede: ['Via di Pratignone, 13/4, 50019 Sesto Fiorentino (FI). Tel. e Fax: 055776511. Direttore Sanitario: prof. Gian Luigi Taddei.', 'P.IVA e C.F.: 07528130482, REA n. FI-709602 – Capitale Sociale: € 50.000,00 i.v.'],
  logo: path.join(ASSETS, 'logo.png'),
  // geometria della carta (mm): margini laterali 20, logo 72 × 22,8 a 12,5 dal bordo alto
  margine: 20, logoW: 72, logoH: 22.8, logoY: 12.5, corpoDa: 40, corpoFinoA: 27,
};
/** È la carta di Toscana Diagnostica? Sì senza azienda, o se l'azienda è TD (partita IVA o ragione sociale). */
export const eToscanaDiagnostica = (company) => !company || String(company.vat_number || '').replace(/\D/g, '') === CARTA.piva || /toscana\s+diagnostica/i.test(String(company.name || ''));

function font(doc) {
  if (doc._cartaFont) return; doc._cartaFont = true;
  if (registrati.has(doc)) return;   // una volta per documento, non a ogni pagina
  registrati.add(doc);
  // Il rimedio vale per TUTTI i caratteri registrati nel documento, non solo per quelli della carta: il carattere che pdfkit non tiene
  // in memoria è quello registrato per secondo sullo stesso file, cioè quasi sempre quello del documento (R/B), usato in ogni cella.
  const fontDiPdfkit = doc.font;
  doc.font = function fontConMemoria(src, family, size) {
    const r = fontDiPdfkit.call(this, src, family, size);
    if (typeof src === 'string' && this._registeredFonts?.[src] && this._fontFamilies && !this._fontFamilies[src] && this._font) this._fontFamilies[src] = this._font;
    return r;
  };
  try { doc.registerFont('CartaR', path.join(FONT, 'LiberationSans-Regular.ttf')); doc.registerFont('CartaB', path.join(FONT, 'LiberationSans-Bold.ttf')); }
  catch { doc.registerFont('CartaR', 'Helvetica'); doc.registerFont('CartaB', 'Helvetica-Bold'); }
}

/**
 * Disegna intestazione e piè della carta sulla pagina corrente. Opzioni: company (azienda del documento, per Cash e Ordini),
 * margine (mm, laterale: per allinearsi al corpo del documento), compatta (fogli orizzontali o con poco spazio: logo più piccolo).
 * Ritorna { corpoDa, corpoFinoA } in punti: dove può iniziare e dove deve finire il contenuto.
 */
export function cartaIntestata(doc, { company = null, margine = CARTA.margine, compatta = false } = {}) {
  font(doc);
  const W = doc.page.width, H = doc.page.height, mx = margine * MM, td = eToscanaDiagnostica(company);
  const k = compatta ? 0.72 : 1; const lw = CARTA.logoW * k * MM, lh = CARTA.logoH * k * MM, ly = (compatta ? 7 : CARTA.logoY) * MM;
  // il piè sta dentro il margine basso della pagina: senza azzerarlo pdfkit aprirebbe una pagina nuova a ogni riga del piè
  const margini = { ...doc.page.margins }, posizione = { x: doc.x, y: doc.y }; doc.page.margins = { ...margini, bottom: 0, top: 0 };
  doc.save();
  // logo
  const logo = td ? CARTA.logo : company.logo;
  if (logo) { try { doc.image(logo, mx, ly, td ? { width: lw } : { fit: [lw, lh] }); } catch { /* logo non leggibile */ } }
  else usa(doc, 'CartaB').fontSize(16).fillColor(CARTA.colore).text(String(company?.name || ''), mx, ly + 6, { lineBreak: false });
  // contatti a destra
  const contatti = td ? CARTA.contatti : [company.email && ['icona-mail.png', company.email], company.pec && ['icona-mail.png', company.pec], company.website && ['icona-web.png', company.website]].filter(Boolean);
  let y = ly + (compatta ? 2.2 : 6.6) * MM; const passo = (compatta ? 4.4 : 5.3) * MM;
  usa(doc, 'CartaR').fontSize(compatta ? 7.5 : 8).fillColor(CARTA.colore);
  for (const [icona, testo] of contatti) {
    const x = W - mx - doc.widthOfString(testo);
    try { doc.image(path.join(ASSETS, icona), x - 12, y - 0.6, { width: 8.6 }); } catch { /* icona assente */ }
    doc.text(testo, x, y, { lineBreak: false }); y += passo;
  }
  // piè: ragione sociale in grassetto, poi i dati societari
  const nome = td ? CARTA.societa : String(company.name || '');
  const righe = td ? CARTA.piede : String(company.letterhead_footer || [company.address, [company.zip, company.city, company.province && `(${company.province})`].filter(Boolean).join(' '), company.vat_number && `P.IVA ${company.vat_number}`].filter(Boolean).join(', ')).split(/\r?\n/).filter(Boolean);
  const corpo = compatta ? 7 : 8, passoP = corpo + 2.2; let fy = H - (compatta ? 6 : 8.5) * MM - passoP * (righe.length + 1);
  usa(doc, 'CartaB').fontSize(corpo + 0.5).fillColor(CARTA.colore).text(nome, mx, fy, { width: W - 2 * mx, align: 'center', lineBreak: false }); fy += passoP;
  usa(doc, 'CartaR').fontSize(corpo);
  for (const t of righe) { doc.text(t, mx, fy, { width: W - 2 * mx, align: 'center', lineGap: 1 }); fy = Math.max(fy + passoP, doc.y + 1); }
  doc.restore();
  doc.page.margins = margini; doc.x = posizione.x; doc.y = posizione.y;
  return { corpoDa: (compatta ? 30 : CARTA.corpoDa) * MM, corpoFinoA: H - (compatta ? 20 : CARTA.corpoFinoA) * MM };
}

/**
 * Carta intestata "in fascia" per i prospetti e i rapporti (tabelle su più pagine, spesso orizzontali): la stessa carta in 56 punti di
 * altezza. Logo a sinistra, titolo del documento al centro, contatti a destra; al piede i dati societari in tre righe.
 * margine in PUNTI (quello del documento). Il contenuto parte da 66 punti e deve fermarsi a 48 dal fondo: le eventuali righe proprie
 * del documento (nota, "Pagina n di N") vanno a 41 punti dal fondo, sopra i dati societari.
 */
export function cartaFascia(doc, { company = null, titolo = '', sottotitolo = '', margine = 40 } = {}) {
  font(doc);
  const W = doc.page.width, H = doc.page.height, td = eToscanaDiagnostica(company);
  const margini = { ...doc.page.margins }, posizione = { x: doc.x, y: doc.y }; doc.page.margins = { ...margini, bottom: 0, top: 0 };
  doc.save();
  const lh = 30, lw = lh * 1012 / 320; const logo = td ? CARTA.logo : company.logo;
  if (logo) { try { doc.image(logo, margine, 13, td ? { height: lh } : { fit: [lw, lh] }); } catch { /* logo non leggibile */ } }
  else usa(doc, 'CartaB').fontSize(11).fillColor(CARTA.colore).text(String(company?.name || ''), margine, 22, { width: lw + 30, lineBreak: false, ellipsis: true });
  const contatti = td ? CARTA.contatti : [company.email && ['icona-mail.png', company.email], company.pec && ['icona-mail.png', company.pec], company.website && ['icona-web.png', company.website]].filter(Boolean);
  usa(doc, 'CartaR').fontSize(7).fillColor(CARTA.colore); let y = 17, sinistra = W - margine;
  for (const [icona, testo] of contatti) { const x = W - margine - doc.widthOfString(testo); sinistra = Math.min(sinistra, x - 13);
    try { doc.image(path.join(ASSETS, icona), x - 10.5, y - 0.4, { width: 7.4 }); } catch { /* icona assente */ }
    doc.text(testo, x, y, { lineBreak: false }); y += 9.6; }
  const tx = margine + lw + 16, tw = Math.max(80, sinistra - tx - 10);
  if (titolo) { usa(doc, 'CartaB').fontSize(10).fillColor('#01212C'); const alto = doc.heightOfString(String(titolo), { width: tw }); doc.text(String(titolo), tx, alto > 14 ? 15 : 21, { width: tw, height: 26, ellipsis: true }); }
  if (sottotitolo) usa(doc, 'CartaR').fontSize(7.5).fillColor('#5B6B70').text(String(sottotitolo), tx, 40, { width: tw, lineBreak: false, ellipsis: true });
  const nome = td ? CARTA.societa : String(company.name || '');
  const righe = td ? CARTA.piede : String(company.letterhead_footer || '').split(/\r?\n/).filter(Boolean).slice(0, 2);
  let fy = H - 8 - 8.6 * (righe.length + 1);
  usa(doc, 'CartaB').fontSize(6.9).fillColor(CARTA.colore).text(nome, margine, fy, { width: W - 2 * margine, align: 'center', lineBreak: false }); fy += 8.6;
  usa(doc, 'CartaR').fontSize(6.5);
  for (const t of righe) { doc.text(t, margine, fy, { width: W - 2 * margine, align: 'center', lineBreak: false, ellipsis: true }); fy += 8.6; }
  doc.restore();
  doc.page.margins = margini; doc.x = posizione.x; doc.y = posizione.y;
  return { corpoDa: 66, corpoFinoA: H - 48, rigaPropria: H - 41 };
}

/**
 * Mette la carta intestata (in fascia) su OGNI pagina di un documento già impaginato, senza riscriverne il disegno: a ogni pagina
 * nuova disegna intestazione e piè della carta e poi riduce in proporzione l'area di disegno, così tutto ciò che il documento disegna
 * (pensato per la pagina intera) finisce tra l'intestazione e il piè. Va chiamata subito dopo `new PDFDocument(...)`.
 * Il documento non deve più disegnare un proprio logo: è nella carta.
 */
export function cartaSuOgniPagina(doc, { company = null, margine = 28 } = {}) {
  const ALTO = 58, BASSO = 42;
  const applica = () => {
    cartaFascia(doc, { company, margine });
    const W = doc.page.width, H = doc.page.height, s = (H - ALTO - BASSO) / H;
    doc.transform(s, 0, 0, s, (W * (1 - s)) / 2, ALTO);
  };
  if (doc.page) applica();
  doc.on('pageAdded', applica);
  return doc;
}

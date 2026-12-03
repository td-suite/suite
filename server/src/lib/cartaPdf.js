// Carta intestata di Toscana Diagnostica (luglio 2026) per i PDF disegnati con pdfkit.
// Regola della Suite (CEO, 03/12/2026): ogni documento esce sulla carta intestata, nessun modulo disegna una propria intestazione.
// I DOCX usano il file business/templates/carta_intestata_2026-07.docx; qui la stessa carta è ridisegnata per pdfkit con le sue
// immagini (logo e icone estratti dal file, in assets/carta) e i suoi testi: logo in alto a sinistra, contatti in alto a destra, dati
// societari centrati al piede. Vale per fogli verticali e orizzontali (si adatta alla larghezza della pagina).
// Per una Legal entity diversa da Toscana Diagnostica (Cash e Ordini lavorano per azienda) la disposizione è la stessa, con logo,
// contatti e dati societari di quella azienda: mai i dati di TD su un documento di un'altra società.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  else doc.font('CartaB').fontSize(16).fillColor(CARTA.colore).text(String(company?.name || ''), mx, ly + 6, { lineBreak: false });
  // contatti a destra
  const contatti = td ? CARTA.contatti : [company.email && ['icona-mail.png', company.email], company.pec && ['icona-mail.png', company.pec], company.website && ['icona-web.png', company.website]].filter(Boolean);
  let y = ly + (compatta ? 2.2 : 6.6) * MM; const passo = (compatta ? 4.4 : 5.3) * MM;
  doc.font('CartaR').fontSize(compatta ? 7.5 : 8).fillColor(CARTA.colore);
  for (const [icona, testo] of contatti) {
    const x = W - mx - doc.widthOfString(testo);
    try { doc.image(path.join(ASSETS, icona), x - 12, y - 0.6, { width: 8.6 }); } catch { /* icona assente */ }
    doc.text(testo, x, y, { lineBreak: false }); y += passo;
  }
  // piè: ragione sociale in grassetto, poi i dati societari
  const nome = td ? CARTA.societa : String(company.name || '');
  const righe = td ? CARTA.piede : String(company.letterhead_footer || [company.address, [company.zip, company.city, company.province && `(${company.province})`].filter(Boolean).join(' '), company.vat_number && `P.IVA ${company.vat_number}`].filter(Boolean).join(', ')).split(/\r?\n/).filter(Boolean);
  const corpo = compatta ? 7 : 8, passoP = corpo + 2.2; let fy = H - (compatta ? 6 : 8.5) * MM - passoP * (righe.length + 1);
  doc.font('CartaB').fontSize(corpo + 0.5).fillColor(CARTA.colore).text(nome, mx, fy, { width: W - 2 * mx, align: 'center', lineBreak: false }); fy += passoP;
  doc.font('CartaR').fontSize(corpo);
  for (const t of righe) { doc.text(t, mx, fy, { width: W - 2 * mx, align: 'center', lineGap: 1 }); fy = Math.max(fy + passoP, doc.y + 1); }
  doc.restore();
  doc.page.margins = margini; doc.x = posizione.x; doc.y = posizione.y;
  return { corpoDa: (compatta ? 30 : CARTA.corpoDa) * MM, corpoFinoA: H - (compatta ? 20 : CARTA.corpoFinoA) * MM };
}

// Carta intestata di Toscana Diagnostica (luglio 2026) per i PDF disegnati nel browser con jsPDF (unità: mm).
// Regola della Suite (CEO, 03/12/2026): ogni documento esce sulla carta intestata, nessun modulo disegna una propria intestazione.
// Stessa carta di server/src/lib/cartaPdf.js e del file business/templates/carta_intestata_2026-07.docx: logo in alto a sinistra,
// contatti in alto a destra, dati societari centrati al piede. Le immagini sono quelle estratte dalla carta (cartella carta/).
import LOGO from './carta/logo.png?inline';
import ICONA_MAIL from './carta/icona-mail.png?inline';
import ICONA_WEB from './carta/icona-web.png?inline';

export const CARTA = {
  societa: 'Toscana Diagnostica S.r.l.', colore: [27, 80, 95], logo: LOGO,
  contatti: [[ICONA_MAIL, 'info@toscanadiagnostica.it'], [ICONA_MAIL, 'toscanadiagnostica@pec.it'], [ICONA_WEB, 'www.toscanadiagnostica.it']],
  piede: ['Via di Pratignone, 13/4, 50019 Sesto Fiorentino (FI). Tel. e Fax: 055776511. Direttore Sanitario: prof. Gian Luigi Taddei.', 'P.IVA e C.F.: 07528130482, REA n. FI-709602 – Capitale Sociale: € 50.000,00 i.v.'],
};
const dim = (doc) => ({ W: doc.internal.pageSize.getWidth(), H: doc.internal.pageSize.getHeight() });

/** Intestazione sulla pagina corrente. compatta: fogli orizzontali (logo più piccolo, in 24 mm). Ritorna { logoFinoA, contattiDa, corpoDa } in mm. */
export function testataCarta(doc, { margine = 20, compatta = false } = {}) {
  const { W } = dim(doc); const lw = compatta ? 50 : 72, lh = lw * 320 / 1012, ly = compatta ? 4.5 : 12.5;
  try { doc.addImage(CARTA.logo, 'PNG', margine, ly, lw, lh, 'carta-logo', 'FAST'); } catch { /* logo non caricato */ }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(compatta ? 7.5 : 8); doc.setTextColor(...CARTA.colore);
  let y = ly + (compatta ? 4.6 : 9.2); const passo = compatta ? 4.3 : 5.3; let minX = W;
  for (const [icona, testo] of CARTA.contatti) {
    const x = W - margine - doc.getTextWidth(testo); minX = Math.min(minX, x - 4.4);
    try { doc.addImage(icona, 'PNG', x - 4.2, y - 2.5, 3, 3, icona === ICONA_MAIL ? 'carta-mail' : 'carta-web', 'FAST'); } catch { /* icona non caricata */ }
    doc.text(testo, x, y); y += passo;
  }
  return { logoFinoA: margine + lw, contattiDa: minX, corpoDa: compatta ? 26 : 40 };
}
/** Piè sulla pagina corrente: ragione sociale e dati societari; nota = testo piccolo a sinistra sopra il piè, pagina = testo a destra. Ritorna la y (mm) sopra cui deve finire il corpo. */
export function piedeCarta(doc, { margine = 20, compatta = false, nota = null, pagina = null } = {}) {
  const { W, H } = dim(doc); const corpo = compatta ? 6.6 : 8, passo = compatta ? 3.1 : 3.7; let y = H - (compatta ? 3.4 : 8.6) - passo * CARTA.piede.length;
  doc.setTextColor(...CARTA.colore);
  if (nota || pagina) { doc.setFont('helvetica', 'normal'); doc.setFontSize(compatta ? 6.2 : 7); if (nota) doc.text(String(nota), margine, y - passo - 0.6); if (pagina) doc.text(String(pagina), W - margine, y - passo - 0.6, { align: 'right' }); }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(corpo + 0.4); doc.text(CARTA.societa, W / 2, y, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(corpo);
  for (const t of CARTA.piede) { y += passo; doc.text(t, W / 2, y, { align: 'center' }); }
  return H - (compatta ? 15 : 27);
}
/**
 * Mette il piè della carta su tutte le pagine al momento del salvataggio o dell'esportazione (i documenti di rete di Room aggiungono
 * pagine dopo la prima). Con testataSuTutte anche l'intestazione sulle pagine successive alla prima.
 */
export function cartaAlSalvataggio(doc, opzioni = {}) {
  let fatto = false;
  const completa = () => { if (fatto) return; fatto = true; const n = doc.getNumberOfPages(); const corrente = doc.getCurrentPageInfo().pageNumber;
    for (let i = 1; i <= n; i++) { doc.setPage(i); if (i > 1 && opzioni.testataSuTutte) testataCarta(doc, opzioni); piedeCarta(doc, { ...opzioni, pagina: n > 1 ? `Pagina ${i} di ${n}` : null }); } doc.setPage(corrente); };
  for (const metodo of ['save', 'output']) { const orig = doc[metodo].bind(doc); doc[metodo] = (...a) => { completa(); return orig(...a); }; }
  return doc;
}

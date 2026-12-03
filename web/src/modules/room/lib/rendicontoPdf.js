// Rendiconto compensi in PDF (v0.99.43, CEO 01/12/2026: "rifai il rendiconto PDF più bello, in verticale, A4").
// A4 verticale, palette Toscana Diagnostica: testata con logo e mese, scheda del professionista, quattro indicatori, prestazioni
// confermate, riepilogo per sede, totali per la fattura (compenso + cassa = imponibile, IVA, ritenuta, netto), approvazione, piè di pagina
// con numero di pagina. Solo disegno: jsPDF e autoTable arrivano da fuori (lib/exports.js), così il foglio si prova anche fuori dal browser.
// I rendiconti generati prima della v0.99.42 (senza oneri.compenso) si stampano con le voci di allora.
import { etichettaCassa } from '../../contracts/fiscaleLp.js';
import { testataCarta, piedeCarta } from '../../../lib/cartaPdf.js';

const JET = [1, 33, 44], TEAL = [28, 80, 94], PACIFIC = [113, 177, 189], CANARY = [247, 240, 82], CORN = [255, 250, 227], GREY = [96, 110, 116], LINE = [221, 229, 232], SOFT = [243, 247, 248];
const W = 210, H = 297, M = 16, CW = W - 2 * M;
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
const STATO = { BOZZA: 'Bozza', DA_APPROVARE: 'Da approvare', APPROVATO: 'Approvato', INVIATO: 'Inviato', RESPINTO: 'Respinto' };
const eur = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(Number(n || 0)).replace(/ /g, ' ');
const oreTxt = (h) => { const m = Math.round(Number(h || 0) * 60); return m % 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}'` : `${m / 60}h`; };
const meseTxt = (m) => { const [y, mm] = String(m || '').split('-'); return mm ? `${MESI[Number(mm) - 1]} ${y}` : ''; };
const itD = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const gg = (iso) => GIORNI[(new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7];
const maiuscola = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function disegnaRendiconto(doc, autoTable, r, { logo = null, generatoIl = new Date(), fatturazione = null } = {}) {
  const det = r.dettaglio || {}, o = det.oneri || {}, c = det.compenso || {}, prof = det.professionista || {};
  const nuovo = o.compenso != null;
  // cassa professionale: la ritenuta si calcola sul solo compenso (v0.99.45)
  const soloCompenso = Boolean(c.cassaPct) && c.cassaTipo === 'PROFESSIONALE';
  const nomeCassa = etichettaCassa(c);
  const fisso = det.tipo === 'FISSO';
  const font = (stile, corpo, colore = JET) => { doc.setFont('helvetica', stile); doc.setFontSize(corpo); doc.setTextColor(...colore); };
  const etichetta = (t, x, y) => { font('bold', 6.5, PACIFIC); doc.text(String(t).toUpperCase(), x, y, { charSpace: 0.35 }); };

  // ---- testata
  // carta intestata di Toscana Diagnostica (v0.99.51); sotto, a sinistra il tipo di documento e a destra il mese
  testataCarta(doc, { margine: M });
  etichetta('Rendiconto compensi', M, 44);
  font('bold', 19, TEAL); doc.text(maiuscola(meseTxt(r.mese)), W - M, 46, { align: 'right' });
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, 50, W - M, 50);

  // ---- professionista e stato
  let y = 58;
  etichetta('Professionista', M, y);
  font('bold', 14); doc.text(String(r.nome || prof.nome || ''), M, y + 7);
  font('normal', 9, GREY);
  const righeProf = [r.profilo || prof.profilo, [prof.piva && `P.IVA ${prof.piva}`, prof.cf && `CF ${prof.cf}`].filter(Boolean).join('  ·  '), c.regime && `Regime ${String(c.regime).toLowerCase()}`].filter(Boolean);
  righeProf.forEach((t, i) => doc.text(String(t), M, y + 12.5 + i * 4.4));
  const xs = W - M - 62;
  etichetta('Stato', xs, y);
  const st = STATO[r.stato] || r.stato || '';
  const ok = ['APPROVATO', 'INVIATO'].includes(r.stato);
  font('bold', 8.5, ok ? [255, 255, 255] : JET);
  const wSt = doc.getTextWidth(st) + 7;
  doc.setFillColor(...(ok ? TEAL : r.stato === 'RESPINTO' ? [244, 214, 210] : CORN)); doc.roundedRect(xs, y + 2.4, wSt, 6.4, 3.2, 3.2, 'F');
  doc.text(st, xs + 3.5, y + 6.8);
  font('normal', 8, GREY);
  const righeStato = [r.approvato_da_nome && r.approvato_at ? `Approvato da ${r.approvato_da_nome}` : null, r.approvato_at ? `il ${new Date(r.approvato_at).toLocaleDateString('it-IT')}` : null, !r.approvato_at && r.generato_at ? `Calcolato il ${new Date(r.generato_at).toLocaleDateString('it-IT')}` : null].filter(Boolean);
  righeStato.forEach((t, i) => doc.text(doc.splitTextToSize(String(t), 62)[0], xs, y + 13.5 + i * 4));
  y += 13 + Math.max(righeProf.length * 4.4, righeStato.length * 4 + 1.5) + 5;

  // ---- indicatori
  const kpi = [
    ['Ore confermate', oreTxt(r.ore), fisso ? 'compenso fisso mensile' : c.tariffaOraria ? `tariffa ${eur(c.tariffaOraria)}/h` : 'tariffa per sede'],
    nuovo ? ['Compenso', eur(o.compenso), c.cassaPct ? `+ cassa ${c.cassaPct}%: ${eur(o.cassa)}` : 'nessuna cassa'] : ['Imponibile', eur(o.imponibile), c.cassaPct ? `cassa ${c.cassaPct}%: ${eur(o.cassa)}` : ''],
    ['Totale fattura', eur(o.totaleFattura), c.ivaPct ? `imponibile ${eur(nuovo ? o.imponibile : Number(o.imponibile) + Number(o.cassa || 0))} + IVA ${c.ivaPct}%` : 'senza IVA'],
    ['Netto a pagare', eur(o.netto), c.ritPct ? `ritenuta ${c.ritPct}%: ${eur(o.ritenuta)}` : 'nessuna ritenuta'],
  ];
  const gap = 3.5, bw = (CW - 3 * gap) / 4, bh = 21;
  kpi.forEach(([l, v, f], i) => {
    const x = M + i * (bw + gap), ultimo = i === 3;
    doc.setFillColor(...(ultimo ? TEAL : SOFT)); doc.roundedRect(x, y, bw, bh, 2, 2, 'F');
    font('bold', 6.3, ultimo ? CANARY : PACIFIC); doc.text(l.toUpperCase(), x + 3.5, y + 5.6, { charSpace: 0.3 });
    font('bold', 12.5, ultimo ? [255, 255, 255] : JET); doc.text(v, x + 3.5, y + 12.6);
    font('normal', 6.6, ultimo ? [214, 232, 236] : GREY); doc.text(doc.splitTextToSize(f, bw - 6)[0] || '', x + 3.5, y + 17.6);
  });
  y += bh + 9;

  // ---- sezioni e tabelle
  const sezione = (t, yy) => { if (yy > H - 68) { doc.addPage(); yy = 48; } font('bold', 10.5, TEAL); doc.text(t, M, yy); doc.setFillColor(...CANARY); doc.rect(M, yy + 1.6, 9, 0.9, 'F'); return yy + 5.5; };
  const tabella = (opz) => { autoTable(doc, { theme: 'plain', margin: { left: M, right: M, top: 46, bottom: 30 }, styles: { font: 'helvetica', fontSize: 8, cellPadding: { top: 1.7, bottom: 1.7, left: 2, right: 2 }, textColor: JET, lineColor: LINE, lineWidth: { bottom: 0.2 }, overflow: 'linebreak' },
    headStyles: { fillColor: TEAL, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.3, lineWidth: 0 }, alternateRowStyles: { fillColor: [250, 252, 252] }, footStyles: { fillColor: SOFT, textColor: JET, fontStyle: 'bold', lineWidth: 0 }, ...opz }); return doc.lastAutoTable.finalY; };

  y = sezione(fisso ? 'Presenze registrate nel mese' : 'Prestazioni confermate', y);
  const righe = det.righe || [];
  if (righe.length) {
    y = tabella({ startY: y,
      head: [['Data', 'Sede', 'Orario', 'Ore', 'Tariffa', 'Importo', 'Attività e note']],
      body: righe.map((x) => [`${gg(x.data)} ${itD(x.data).slice(0, 5)}`, x.sede || '', `${x.oraDa}–${x.oraA}`, oreTxt(x.ore), fisso ? '—' : x.tariffa ? eur(x.tariffa) : 'manca', fisso ? '—' : eur(x.importo), [x.attivita, x.nota].filter(Boolean).join(' · ')]),
      foot: [[{ content: `${righe.length} ${righe.length === 1 ? 'presenza' : 'presenze'}`, colSpan: 3 }, oreTxt(r.ore), '', fisso ? '—' : eur(nuovo ? o.compenso : o.imponibile), '']],
      showFoot: 'lastPage',
      columnStyles: { 0: { cellWidth: 19 }, 1: { cellWidth: 40 }, 2: { cellWidth: 23 }, 3: { cellWidth: 15, halign: 'right' }, 4: { cellWidth: 19, halign: 'right' }, 5: { cellWidth: 22, halign: 'right' }, 6: { cellWidth: 'auto', fontSize: 7.2, textColor: GREY } },
      didParseCell: (h) => { if ([3, 4, 5].includes(h.column.index)) h.cell.styles.halign = 'right'; if (h.section === 'body' && h.column.index === 4 && h.cell.raw === 'manca') h.cell.styles.textColor = [176, 58, 46]; } }) + 9;
  } else { font('normal', 8.5, GREY); doc.text('Nessuna presenza confermata nel mese.', M, y + 3); y += 12; }

  // ---- riepilogo per sede (a sinistra) e totali per la fattura (a destra)
  const voci = [];
  if (nuovo) { voci.push([fisso ? 'Compenso fisso mensile' : 'Compenso delle prestazioni', eur(o.compenso)]); if (c.cassaPct) voci.push([nomeCassa, `+ ${eur(o.cassa)}`]); voci.push(['Imponibile', eur(o.imponibile), 'b']); }
  else { voci.push(['Imponibile', eur(o.imponibile), 'b']); if (c.cassaPct) voci.push([`Cassa previdenziale ${c.cassaPct}%`, `+ ${eur(o.cassa)}`]); }
  if (c.ivaPct) voci.push([`IVA ${c.ivaPct}%`, `+ ${eur(o.iva)}`]);
  voci.push(['Totale fattura', eur(o.totaleFattura), 'tot']);
  if (c.ritPct) voci.push([`Ritenuta d'acconto ${c.ritPct}%${soloCompenso ? ' sul solo compenso' : ''}`, `- ${eur(o.ritenuta)}`]);
  voci.push(['Netto a pagare', eur(o.netto), 'netto']);
  const perSede = det.perSede || [];
  const wt = 84, hRiga = 6.2, hTot = voci.length * hRiga + 15;
  // dati a cui intestare la fattura (v0.99.59): a sinistra, sotto il riepilogo per sede, accanto ai totali
  const wDati = CW - wt - 8;
  font('normal', 7.9, JET);
  const rigDati = String(fatturazione?.dati || '').split('\n').map((t) => t.trim()).filter(Boolean).flatMap((t) => doc.splitTextToSize(t, wDati - 9));
  const hDati = rigDati.length ? 9.5 + rigDati.length * 3.7 + 2 : 0;
  // scadenze per l'invio della fattura: a destra, sotto i totali; solo se indicate nelle Impostazioni
  const rigScad = String(fatturazione?.scadenze || '').trim() ? String(fatturazione.scadenze).trim().split('\n').flatMap((t) => (t.trim() ? doc.splitTextToSize(t.trim(), wt - 10) : [''])) : [];
  const hScad = rigScad.length ? 9.5 + rigScad.length * 3.7 + 2 : 0;
  if (y + Math.max(hTot + (hScad ? hScad + 3 : 0), (perSede.length ? perSede.length * 6 + 18 : 0) + (hDati ? hDati + 2 : 0)) > H - 34) { doc.addPage(); y = 48; }
  const y0 = y;
  let ySin = y0;
  if (perSede.length) {
    ySin = sezione('Riepilogo per sede', y0);
    ySin = tabella({ startY: ySin, margin: { left: M, right: W - M - (CW - wt - 8), top: 46, bottom: 30 }, tableWidth: CW - wt - 8,
      head: [['Sede', 'Presenze', 'Ore', fisso ? '' : 'Importo']], body: perSede.map((s) => [s.sede, String(s.presenze), oreTxt(s.ore), fisso ? '' : eur(s.importo)]),
      columnStyles: { 1: { halign: 'right', cellWidth: 16 }, 2: { halign: 'right', cellWidth: 15 }, 3: { halign: 'right', cellWidth: 21 } }, didParseCell: (h) => { if (h.column.index > 0) h.cell.styles.halign = 'right'; } });
  }
  if (hDati) {
    const yd = perSede.length ? ySin + 1 : y0 - 4;
    doc.setFillColor(...SOFT); doc.roundedRect(M, yd, wDati, hDati, 2.5, 2.5, 'F');
    etichetta('Dati per la fatturazione', M + 4.5, yd + 5.6);
    rigDati.forEach((t, i) => { font(i === 0 ? 'bold' : 'normal', 7.9, JET); doc.text(t, M + 4.5, yd + 10.4 + i * 3.7); });
    ySin = yd + hDati;
  }
  const xt = W - M - wt;
  doc.setFillColor(...SOFT); doc.roundedRect(xt, y0 - 4, wt, hTot, 2.5, 2.5, 'F');
  font('bold', 10.5, TEAL); doc.text('Totali per la fattura', xt + 5, y0 + 2.5);
  let yt = y0 + 10;
  for (const [l, v, tipo] of voci) {
    if (tipo === 'netto') { doc.setFillColor(...TEAL); doc.roundedRect(xt + 2.5, yt - 4.6, wt - 5, 7.6, 1.6, 1.6, 'F'); font('bold', 9.5, [255, 255, 255]); doc.text(l, xt + 5, yt); doc.text(v, xt + wt - 5, yt, { align: 'right' }); yt += hRiga + 1; continue; }
    if (tipo === 'tot') { doc.setDrawColor(...PACIFIC); doc.setLineWidth(0.35); doc.line(xt + 5, yt - 4.3, xt + wt - 5, yt - 4.3); }
    font(tipo ? 'bold' : 'normal', tipo === 'tot' ? 9.5 : 8.6, tipo ? JET : GREY); doc.text(l, xt + 5, yt);
    font(tipo ? 'bold' : 'normal', tipo === 'tot' ? 9.5 : 8.6, JET); doc.text(v, xt + wt - 5, yt, { align: 'right' });
    yt += hRiga;
  }
  let yDes = y0 - 4 + hTot;
  if (hScad) {
    const ys = yDes + 3;
    doc.setFillColor(...CORN); doc.roundedRect(xt, ys, wt, hScad, 2.5, 2.5, 'F'); doc.setFillColor(...CANARY); doc.rect(xt, ys + 1.5, 1.3, hScad - 3, 'F');
    etichetta('Invio della fattura: scadenze', xt + 5, ys + 5.6);
    font('normal', 7.9, JET); rigScad.forEach((t, i) => doc.text(t, xt + 5, ys + 10.4 + i * 3.7));
    yDes = ys + hScad;
  }
  y = Math.max(ySin, yDes) + 6;

  // ---- nota e avvertenza
  const altNota = r.nota ? 12 + doc.splitTextToSize(String(r.nota), CW - 12).length * 4 : 0;
  if (y + altNota + 12 > H - 27) { doc.addPage(); y = 48; }
  if (r.nota) { doc.setFillColor(...CORN); const righeNota = doc.splitTextToSize(String(r.nota), CW - 12); doc.roundedRect(M, y, CW, 8 + righeNota.length * 4, 2, 2, 'F'); doc.setFillColor(...CANARY); doc.rect(M, y, 1.4, 8 + righeNota.length * 4, 'F'); etichetta('Nota', M + 5, y + 4.8); font('normal', 8.5); doc.text(righeNota, M + 5, y + 9); y += 12 + righeNota.length * 4; }
  font('normal', 7.4, GREY);
  const avv = doc.splitTextToSize(`Importi calcolati dalle presenze confermate dai gestori di sede e dalle condizioni di compenso in anagrafica. ${c.cassaPct ? (soloCompenso ? 'Il contributo integrativo della cassa si somma al compenso e forma l\'imponibile IVA; la ritenuta d\'acconto si calcola sul solo compenso. ' : 'La cassa previdenziale si somma al compenso e forma l\'imponibile, su cui si calcolano IVA e ritenuta d\'acconto. ') : ''}Gli oneri fiscali sono indicativi e vanno verificati in fattura. La fattura va intestata a Toscana Diagnostica S.r.l. allegando questo rendiconto.`, CW - 6);
  doc.text(avv, M, y + 2);

  // ---- piè di pagina su ogni pagina
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    if (i > 1) { testataCarta(doc, { margine: M }); font('normal', 7.5, GREY); doc.text(`Rendiconto compensi · ${meseTxt(r.mese)} · ${r.nome || ''}`, M, 40); }
    piedeCarta(doc, { margine: M, nota: `Room Planning · generato il ${generatoIl.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`, pagina: `Pagina ${i} di ${n}` });
  }
  return doc;
}
export const nomeFileRendiconto = (r) => `Rendiconto_${r.mese}_${String(r.nome).replace(/[^\w]+/g, '_')}.pdf`;

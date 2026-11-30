// Magazzino Laboratorio (v0.99.38, CEO 30/11/2026): reagenti, calibratori, controlli e consumabili del laboratorio, in due sezioni
// (Cold Room e Warm Room). Ha effetti sul bilancio: la giacenza è la somma di movimenti datati e con il prezzo, la situazione di
// partenza è un movimento INIZIALE per articolo che non si può registrare due volte, nessuna giacenza scende sotto zero.
//  - Articoli: articles.source = 'LAB', mai ordinabili dalle strutture. Chiave = codice del fornitore (supplier_code).
//  - Valore: quantità × prezzo a confezione IVA esclusa. Il valore iniziale usa il prezzo scritto nel movimento INIZIALE (fermo nel
//    tempo); il valore corrente usa il prezzo attuale dell'articolo. Articoli senza prezzo: valore non calcolabile, contati a parte.
import ExcelJS from 'exceljs';
import { one, many, tx } from '../db.js';
import { bad, notFound } from './util.js';

export const SEZIONI = { COLD: 'Cold Room', WARM: 'Warm Room' };
const pulito = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const chiave = (v) => pulito(v).toUpperCase();
// valore di una cella: risultato della formula, testo ricco appiattito, altrimenti il valore
function valore(cell) {
  let v = cell?.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) v = v.result;
    else if (Array.isArray(v.richText)) v = v.richText.map((t) => t.text).join('');
    else if ('text' in v) v = v.text;
    else if ('error' in v) v = null;
    else if ('formula' in v || 'sharedFormula' in v) v = null;   // formula senza risultato salvato
  }
  return v;
}
const formulaDi = (cell) => { const v = cell?.value; return v && typeof v === 'object' ? (v.formula || v.sharedFormula || cell.formula || '') : ''; };
const esterna = (cell) => /\[[^\]]+\]/.test(String(formulaDi(cell)));
const numero = (v) => { if (typeof v === 'number') return Number.isFinite(v) ? v : null; const s = pulito(v).replace(/\./g, '').replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
const intest = (v) => pulito(v).toLowerCase();

async function apri(buffer) { const wb = new ExcelJS.Workbook(); try { await wb.xlsx.load(buffer); } catch { throw bad('File non leggibile: serve un file Excel (.xlsx)'); } return wb; }
// cerca in tutti i fogli la riga di intestazione che contiene tutte le colonne richieste (per testo iniziale)
function trovaIntestazione(wb, richieste) {
  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(ws.rowCount, 30); r++) {
      const col = {}; ws.getRow(r).eachCell({ includeEmpty: false }, (c, n) => { const t = intest(valore(c)); if (t && !(t in col)) col[t] = n; });
      const trova = (inizio) => { const k = Object.keys(col).find((t) => t.startsWith(inizio)); return k ? col[k] : null; };
      if (richieste.every((x) => trova(x))) return { ws, riga: r, trova };
    }
  }
  return null;
}

/**
 * Legge l'anagrafica dal file "Elenco reagenti" (foglio con le colonne Codice Prodotto, Descrizione Prodotto, Cold/Warm, ...).
 * Non scrive nulla. Ritorna { foglio, articoli, scarti, riepilogo }. Prezzo: quello verificato su documento; se manca, quello del
 * file di origine (segnato come non verificato); se mancano entrambi, prezzo non noto.
 */
export async function leggiAnagrafica(buffer) {
  const wb = await apri(buffer);
  const h = trovaIntestazione(wb, ['codice prodotto', 'descrizione prodotto', 'cold/warm']);
  if (!h) throw bad('Nel file non trovo le colonne "Codice Prodotto", "Descrizione Prodotto" e "Cold/Warm"');
  const c = { cod: h.trova('codice prodotto'), desc: h.trova('descrizione prodotto'), cosa: h.trova('cosa è'), tipo: h.trova('tipo articolo'), forn: h.trova('fornitore'), sez: h.trova('cold/warm'),
    piat: h.trova('piattaforma'), sett: h.trova('settore'), unita: h.trova('test o unità'), pOrig: h.trova('prezzo/conf. file di origine'), pVer: h.trova('prezzo/conf. verificato'), fonte: h.trova('fonte del prezzo') };
  const articoli = []; const scarti = []; const visti = new Map();
  for (let r = h.riga + 1; r <= h.ws.rowCount; r++) {
    const row = h.ws.getRow(r); const g = (n) => (n ? valore(row.getCell(n)) : null);
    const codice = pulito(g(c.cod)); const descrizione = pulito(g(c.desc)); const sezTxt = intest(g(c.sez));
    if (!codice && !descrizione && !sezTxt) continue;   // riga vuota (o con soli valori di calcolo)
    if (!codice) { scarti.push({ riga: r, motivo: 'manca il codice del prodotto', descrizione }); continue; }
    if (!descrizione) { scarti.push({ riga: r, codice, motivo: 'manca la descrizione' }); continue; }
    const sezione = sezTxt.startsWith('cold') ? 'COLD' : sezTxt.startsWith('warm') ? 'WARM' : null;
    if (!sezione) { scarti.push({ riga: r, codice, motivo: `sezione non indicata o non riconosciuta ("${pulito(g(c.sez))}"): deve essere Cold Room o Warm Room` }); continue; }
    if (visti.has(chiave(codice))) { scarti.push({ riga: r, codice, motivo: `codice ripetuto (già alla riga ${visti.get(chiave(codice))})` }); continue; }
    visti.set(chiave(codice), r);
    const pv = numero(g(c.pVer)); const po = numero(g(c.pOrig)); const prezzo = pv != null ? pv : po;
    if (prezzo != null && prezzo < 0) { scarti.push({ riga: r, codice, motivo: 'prezzo negativo' }); continue; }
    const u = numero(g(c.unita));
    articoli.push({ riga: r, codice, descrizione, sezione, cosa: pulito(g(c.cosa)) || null, tipo: pulito(g(c.tipo)) || null, fornitore: pulito(g(c.forn)) || null, piattaforma: pulito(g(c.piat)) || null, settore: pulito(g(c.sett)) || null,
      unita_per_confezione: u != null && u >= 1 && Number.isInteger(u) ? u : null, prezzo: prezzo != null ? Math.round(prezzo * 100) / 100 : null, prezzo_verificato: pv != null, fonte_prezzo: pulito(g(c.fonte)) || null });
  }
  const conta = (f) => articoli.filter(f).length;
  return { foglio: h.ws.name, articoli, scarti, riepilogo: { articoli: articoli.length, cold: conta((a) => a.sezione === 'COLD'), warm: conta((a) => a.sezione === 'WARM'), prezzo_verificato: conta((a) => a.prezzo_verificato),
    prezzo_non_verificato: conta((a) => a.prezzo != null && !a.prezzo_verificato), senza_prezzo: conta((a) => a.prezzo == null), scartate: scarti.length } };
}

/** Scrive l'anagrafica letta: crea gli articoli nuovi e aggiorna quelli esistenti (per codice del fornitore). Non tocca le giacenze. */
export async function importaAnagrafica(letta) {
  return tx(async (c) => {
    let creati = 0, aggiornati = 0;
    for (const a of letta.articoli) {
      const es = (await c.query(`SELECT id FROM articles WHERE source='LAB' AND upper(supplier_code)=$1`, [chiave(a.codice)])).rows[0];
      const etichetta = a.unita_per_confezione && a.unita_per_confezione > 1 ? `confezione da ${a.unita_per_confezione}` : 'confezione';
      const campi = [a.descrizione.slice(0, 200), etichetta, a.unita_per_confezione, a.sezione, a.fornitore, a.codice, a.prezzo, a.prezzo == null ? null : a.prezzo_verificato, a.fonte_prezzo, a.tipo, a.piattaforma, a.settore, a.cosa];
      if (es) {
        await c.query(`UPDATE articles SET name=$2, pack_label=$3, unit_pieces=$4, lab_section=$5, supplier=$6, supplier_code=$7, unit_price=$8, price_verified=$9, price_source=$10, article_type=$11, platform=$12, sector=$13, long_description=$14, updated_at=now() WHERE id=$1`, [es.id, ...campi]);
        aggiornati++;
      } else {
        let code = `LAB-${chiave(a.codice).replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
        if ((await c.query('SELECT 1 FROM articles WHERE code=$1', [code])).rowCount) code = `${code}-${a.riga}`;
        await c.query(`INSERT INTO articles (code, category_code, name, unit, pack_size, pack_label, unit_pieces, lab_section, supplier, supplier_code, unit_price, price_verified, price_source, article_type, platform, sector, long_description,
            source, active, visible_all, visible_sedi, visible_service, sort)
          VALUES ($1,'LABORATORIO',$2,'conf.',1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'LAB',TRUE,FALSE,FALSE,FALSE,(SELECT coalesce(max(sort),0)+1 FROM articles))`, [code, ...campi]);
        creati++;
      }
    }
    return { creati, aggiornati };
  });
}

/**
 * Legge le giacenze da un file con le colonne "Codice Prodotto" e "Giacenze" (più, se ci sono, SCADENZA, SCADENZA II, SCADENZA III).
 * La chiave è il CODICE, mai la posizione della riga. Rifiuta il file se le giacenze sono formule collegate a un altro file: in quel
 * caso i numeri seguono la posizione delle righe dell'altro file e possono finire sull'articolo sbagliato.
 */
export async function leggiGiacenze(buffer) {
  const wb = await apri(buffer);
  const h = trovaIntestazione(wb, ['codice prodotto', 'giacenze']);
  if (!h) throw bad('Nel file non trovo le colonne "Codice Prodotto" e "Giacenze"');
  const cCod = h.trova('codice prodotto'), cQ = h.trova('giacenze'), cDesc = h.trova('descrizione prodotto');
  const cScad = []; h.ws.getRow(h.riga).eachCell((cell, n) => { if (intest(valore(cell)).startsWith('scadenza')) cScad.push(n); });
  const righe = []; const scarti = []; const visti = new Map(); const dateErrate = []; let collegate = 0, codiciCollegati = 0, vuote = 0, conGiacenza = 0;
  for (let r = h.riga + 1; r <= h.ws.rowCount; r++) {
    const row = h.ws.getRow(r); const cellQ = row.getCell(cQ); const cellC = row.getCell(cCod);
    const codice = pulito(valore(cellC)); const grezza = valore(cellQ); const txt = pulito(grezza);
    const qCollegata = esterna(cellQ);
    if (qCollegata) collegate++;
    if (esterna(cellC) && codice) codiciCollegati++;
    if (!codice && !txt) continue;
    conGiacenza++;
    const descrizione = cDesc ? pulito(valore(row.getCell(cDesc))) : '';
    // codice vuoto, oppure "0": è ciò che resta di un collegamento a una cella vuota
    if (!codice || codice === '0') { if (numero(grezza)) scarti.push({ riga: r, motivo: `giacenza ${txt} senza codice del prodotto`, descrizione }); continue; }
    if (qCollegata) { if (numero(grezza)) scarti.push({ riga: r, codice, motivo: `giacenza ${txt} letta da una formula collegata a un altro file: va scritta a mano`, descrizione }); else vuote++; continue; }
    if (!txt) { vuote++; continue; }
    const n = numero(grezza);
    if (n == null) { if (!/^[-/–]$/.test(txt)) scarti.push({ riga: r, codice, motivo: `giacenza non numerica: "${txt}"`, descrizione }); else vuote++; continue; }
    if (n < 0 || !Number.isInteger(n)) { scarti.push({ riga: r, codice, motivo: `giacenza non valida: ${txt} (servono confezioni intere, non negative)`, descrizione }); continue; }
    (visti.get(chiave(codice)) || visti.set(chiave(codice), []).get(chiave(codice))).push(r);
    const lotti = [];
    for (const k of cScad) { const t = pulito(valore(row.getCell(k)) instanceof Date ? valore(row.getCell(k)).toISOString().slice(0, 10).split('-').reverse().join('/') : valore(row.getCell(k))); const m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s*\((\d+)\))?/); const iso = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null; const d = iso ? new Date(`${iso}T00:00:00Z`) : null;
      // data impossibile (29/02 di un anno non bisestile, giorno 80): resta scritta com'è nelle note e viene segnalata, non blocca la giacenza
      if (m && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso && m[3] >= '2000' && m[3] <= '2100') lotti.push({ scadenza: iso, qty: m[4] ? Number(m[4]) : null });
      else if (t) { lotti.push({ testo: t, qty: m && m[4] ? Number(m[4]) : null }); if (m) dateErrate.push(`riga ${r} (${codice}): "${t}"`); } }
    righe.push({ riga: r, codice, descrizione, qty: n, lotti });
  }
  // codice presente su più righe: non si sa se sono due giacenze da sommare o la stessa contata due volte (o un codice sbagliato).
  // Nessuna delle righe con giacenza entra: si decide nel file. Le righe a zero non contano.
  const ripetuti = new Set([...visti.entries()].filter(([, rr]) => rr.length > 1).map(([k]) => k));
  for (let i = righe.length - 1; i >= 0; i--) {
    const x = righe[i]; if (!ripetuti.has(chiave(x.codice))) continue;
    const altre = righe.filter((y) => y !== x && chiave(y.codice) === chiave(x.codice));
    if (x.qty > 0 || altre.some((y) => y.qty > 0)) { if (x.qty > 0) scarti.push({ riga: x.riga, codice: x.codice, descrizione: x.descrizione, motivo: `codice presente su più righe (${visti.get(chiave(x.codice)).join(', ')}), giacenza ${x.qty}: decidere se sommare, tenerne una o correggere il codice` }); righe.splice(i, 1); }
  }
  scarti.sort((p, q) => p.riga - q.riga);
  // il file si rifiuta quando le giacenze sono in gran parte formule verso un altro file; poche celle collegate finiscono tra le righe da sistemare
  if (collegate > 0 && collegate * 2 > conGiacenza) throw bad(`In questo file ${collegate} giacenze sono formule collegate a un altro file ("=[...]Foglio!H..."): i numeri seguono la posizione delle righe dell'altro file e possono finire sull'articolo sbagliato. Carica il file delle giacenze originale, quello in cui le quantità sono scritte accanto al codice.`);
  const avvisiDate = dateErrate.length ? [`${dateErrate.length} ${dateErrate.length === 1 ? 'scadenza ha una data impossibile' : 'scadenze hanno una data impossibile'}: la giacenza si registra, la scadenza resta scritta com'è nelle note. ${dateErrate.join('; ')}`] : [];
  return { foglio: h.ws.name, righe, scarti, avvisi: [...avvisiDate, ...(codiciCollegati ? [`In questo file ${codiciCollegati} codici sono formule collegate a un altro file: i codici letti sono gli ultimi valori salvati. Controlla a campione che quantità e codice siano sulla stessa riga prima di confermare.`] : [])], senza_giacenza: vuote };
}

/**
 * Situazione di partenza: per ogni codice letto con giacenza > 0 registra il movimento INIZIALE alla data indicata, al prezzo attuale
 * dell'articolo. dry: solo anteprima. Non registra nulla se un codice non è in anagrafica o ha già la situazione di partenza: quelle
 * righe finiscono negli scarti e il resto NON viene registrato finché l'elenco non è pulito (tutto o niente).
 */
export async function registraGiacenzaIniziale(letta, { data, dry = true, forza_parziale = false } = {}, userId = null) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data || ''))) throw bad('Data della situazione di partenza non valida');
  const art = new Map((await many(`SELECT a.id, a.supplier_code, a.name, a.lab_section, a.unit_price, a.price_verified, EXISTS (SELECT 1 FROM lab_stock_movements m WHERE m.article_id=a.id AND m.kind='INIZIALE') AS ha_iniziale,
      EXISTS (SELECT 1 FROM lab_stock_movements m WHERE m.article_id=a.id) AS ha_movimenti FROM articles a WHERE a.source='LAB'`)).map((a) => [chiave(a.supplier_code), a]));
  const scarti = [...letta.scarti]; const righe = [];
  for (const x of letta.righe) {
    const a = art.get(chiave(x.codice));
    if (!a) { if (x.qty > 0) scarti.push({ riga: x.riga, codice: x.codice, descrizione: x.descrizione, motivo: `codice non presente nell'anagrafica del Magazzino Laboratorio (giacenza ${x.qty})` }); continue; }
    if (x.qty === 0) continue;
    if (a.ha_iniziale) { scarti.push({ riga: x.riga, codice: x.codice, motivo: 'la situazione di partenza di questo articolo è già registrata' }); continue; }
    const sommaLotti = x.lotti.reduce((t, l) => t + (l.qty || 0), 0);
    righe.push({ ...x, article_id: a.id, nome: a.name, sezione: a.lab_section, prezzo: a.unit_price != null ? Number(a.unit_price) : null, prezzo_verificato: a.price_verified === true,
      valore: a.unit_price != null ? Math.round(x.qty * Number(a.unit_price) * 100) / 100 : null, lotti_non_tornano: x.lotti.some((l) => l.qty != null) && sommaLotti !== x.qty ? sommaLotti : null });
  }
  const tot = (f) => { const r = righe.filter(f); return { articoli: r.length, confezioni: r.reduce((t, x) => t + x.qty, 0), valore: Math.round(r.reduce((t, x) => t + (x.valore || 0), 0) * 100) / 100, senza_prezzo: r.filter((x) => x.prezzo == null).length, confezioni_senza_prezzo: r.filter((x) => x.prezzo == null).reduce((t, x) => t + x.qty, 0), prezzo_non_verificato: r.filter((x) => x.prezzo != null && !x.prezzo_verificato).length }; };
  const riepilogo = { data, totale: tot(() => true), cold: tot((x) => x.sezione === 'COLD'), warm: tot((x) => x.sezione === 'WARM'), scarti: scarti.length, senza_giacenza: letta.senza_giacenza, lotti_non_tornano: righe.filter((x) => x.lotti_non_tornano != null).length };
  if (dry) return { dry: true, riepilogo, righe, scarti, avvisi: letta.avvisi || [] };
  if (scarti.length && !forza_parziale) throw bad(`Ci sono ${scarti.length} righe da sistemare (codici non in anagrafica, giacenze non numeriche o ripetute): la situazione di partenza si registra per intero. Correggi il file oppure conferma espressamente la registrazione delle sole righe valide.`);
  if (!righe.length) throw bad('Nessuna giacenza da registrare');
  const batch = `INIZIALE-${data}-${Date.now()}`;
  await tx(async (c) => {
    for (const x of righe) {
      const scad = x.lotti.filter((l) => l.scadenza).map((l) => l.scadenza).sort()[0] || null;
      const nota = x.lotti.length ? `Scadenze: ${x.lotti.map((l) => (l.scadenza ? `${l.scadenza.split('-').reverse().join('/')}${l.qty != null ? ` (${l.qty})` : ''}` : l.testo)).join(', ')}` : null;
      await c.query(`INSERT INTO lab_stock_movements (article_id, kind, qty, unit_price, movement_date, expiry, note, batch, user_id) VALUES ($1,'INIZIALE',$2,$3,$4::date,$5::date,$6,$7,$8)`, [x.article_id, x.qty, x.prezzo, data, scad, nota, batch, userId]);
    }
  });
  return { dry: false, batch, riepilogo, righe: righe.length, scarti, avvisi: letta.avvisi || [] };
}

const SQL_ARTICOLI = `SELECT a.id, a.code, a.supplier_code, a.name, a.lab_section, a.supplier, a.article_type, a.platform, a.sector, a.pack_label, a.unit_pieces, a.unit_price, a.price_verified, a.price_source, a.long_description, a.active, a.min_stock_packs,
    coalesce(m.g, 0)::int AS giacenza, coalesce(m.iniziale, 0)::int AS iniziale, m.valore_iniziale, m.data_iniziale, m.ultimo, m.prima_scadenza
  FROM articles a LEFT JOIN (SELECT article_id, sum(qty) AS g, sum(qty) FILTER (WHERE kind='INIZIALE') AS iniziale, sum(qty * unit_price) FILTER (WHERE kind='INIZIALE') AS valore_iniziale,
      min(movement_date) FILTER (WHERE kind='INIZIALE') AS data_iniziale, max(created_at) AS ultimo, min(expiry) FILTER (WHERE qty > 0) AS prima_scadenza FROM lab_stock_movements GROUP BY article_id) m ON m.article_id = a.id
  WHERE a.source = 'LAB'`;

/** Articoli del Magazzino Laboratorio con giacenza e valori, e i totali per sezione. */
export async function situazione() {
  const articoli = (await many(`${SQL_ARTICOLI} ORDER BY a.lab_section, a.supplier NULLS LAST, a.name`)).map((a) => ({ ...a, unit_price: a.unit_price != null ? Number(a.unit_price) : null,
    valore: a.unit_price != null ? Math.round(a.giacenza * Number(a.unit_price) * 100) / 100 : null, valore_iniziale: a.valore_iniziale != null ? Number(a.valore_iniziale) : null }));
  const tot = (f) => { const r = articoli.filter(f); const con = r.filter((a) => a.giacenza > 0); return { articoli: r.length, con_giacenza: con.length, confezioni: r.reduce((t, a) => t + a.giacenza, 0), valore: Math.round(r.reduce((t, a) => t + (a.valore || 0), 0) * 100) / 100,
    valore_iniziale: Math.round(r.reduce((t, a) => t + (a.valore_iniziale || 0), 0) * 100) / 100, confezioni_iniziali: r.reduce((t, a) => t + a.iniziale, 0), senza_prezzo_con_giacenza: con.filter((a) => a.unit_price == null).length, prezzo_non_verificato_con_giacenza: con.filter((a) => a.unit_price != null && a.price_verified !== true).length }; };
  return { sezioni: SEZIONI, articoli, totali: { totale: tot(() => true), COLD: tot((a) => a.lab_section === 'COLD'), WARM: tot((a) => a.lab_section === 'WARM') },
    data_iniziale: articoli.map((a) => a.data_iniziale).filter(Boolean).sort()[0] || null };
}

/** Carico (+), scarico (−) o rettifica (con segno e motivo). La giacenza non scende mai sotto zero. */
export async function registraMovimentoLab({ article_id, kind, qty, movement_date, unit_price = null, lot = null, expiry = null, note = null }, userId = null) {
  const n = Math.round(Number(qty));
  if (!['CARICO', 'SCARICO', 'RETTIFICA'].includes(kind)) throw bad('Movimento non valido');
  if (!n) throw bad('Quantità obbligatoria');
  if (kind !== 'RETTIFICA' && n < 0) throw bad('Indica una quantità positiva');
  if (kind === 'RETTIFICA' && !pulito(note)) throw bad('La rettifica vuole il motivo');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(movement_date || ''))) throw bad('Data del movimento obbligatoria');
  const q = kind === 'SCARICO' ? -n : n;
  return tx(async (c) => {
    const a = (await c.query(`SELECT id, name, unit_price FROM articles WHERE id=$1 AND source='LAB' FOR UPDATE`, [article_id])).rows[0];
    if (!a) throw notFound('Articolo del Magazzino Laboratorio inesistente');
    const g = Number((await c.query('SELECT coalesce(sum(qty),0)::int AS g FROM lab_stock_movements WHERE article_id=$1', [a.id])).rows[0].g);
    if (g + q < 0) throw bad(`Giacenza insufficiente: ${a.name} ha ${g} confezioni`);
    const prezzo = unit_price != null && unit_price !== '' ? Number(unit_price) : (a.unit_price != null ? Number(a.unit_price) : null);
    const m = (await c.query(`INSERT INTO lab_stock_movements (article_id, kind, qty, unit_price, movement_date, lot, expiry, note, user_id) VALUES ($1,$2,$3,$4,$5::date,$6,$7::date,$8,$9) RETURNING id`, [a.id, kind, q, prezzo, movement_date, lot, expiry, pulito(note) || null, userId])).rows[0];
    return { id: m.id, giacenza: g + q };
  });
}

export const movimenti = ({ article_id = null, limit = 300 } = {}) => many(`SELECT m.id, m.article_id, a.supplier_code, a.name, a.lab_section, m.kind, m.qty, m.unit_price, m.movement_date, m.lot, m.expiry, m.note, m.batch, m.created_at, u.full_name AS utente
  FROM lab_stock_movements m JOIN articles a ON a.id=m.article_id LEFT JOIN users u ON u.id=m.user_id WHERE ($1::int IS NULL OR m.article_id=$1) ORDER BY m.movement_date DESC, m.id DESC LIMIT $2`, [article_id, Math.min(Number(limit) || 300, 2000)]);

/** Prospetto in Excel: una riga per articolo con giacenza, prezzo e valore, e i totali per sezione. */
export async function prospetto() {
  const s = await situazione();
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Magazzino Laboratorio');
  ws.addRow(['Magazzino Laboratorio · situazione al ' + new Date().toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })]); ws.addRow([`Situazione di partenza: ${s.data_iniziale ? String(s.data_iniziale).slice(0, 10).split('-').reverse().join('/') : 'non registrata'} · valori in euro, IVA esclusa`]); ws.addRow([]);
  ws.addRow(['Sezione', 'Codice', 'Descrizione', 'Fornitore', 'Tipo', 'Confezione', 'Prezzo a confezione', 'Prezzo verificato', 'Giacenza iniziale (conf.)', 'Valore iniziale', 'Giacenza attuale (conf.)', 'Valore attuale']);
  for (const a of s.articoli) ws.addRow([SEZIONI[a.lab_section], a.supplier_code, a.name, a.supplier, a.article_type, a.pack_label, a.unit_price, a.unit_price == null ? 'prezzo non noto' : a.price_verified ? 'sì' : 'no', a.iniziale, a.valore_iniziale, a.giacenza, a.valore]);
  ws.addRow([]);
  for (const [k, n] of [['COLD', 'Totale Cold Room'], ['WARM', 'Totale Warm Room'], ['totale', 'Totale Magazzino Laboratorio']]) ws.addRow([n, '', '', '', '', '', '', '', s.totali[k].confezioni_iniziali, s.totali[k].valore_iniziale, s.totali[k].confezioni, s.totali[k].valore]);
  ws.getRow(1).font = { bold: true, size: 13 }; ws.getRow(4).font = { bold: true }; ws.columns.forEach((c, i) => { c.width = [14, 18, 46, 26, 26, 20, 14, 14, 14, 14, 14, 14][i] || 14; });
  for (const col of [7, 10, 12]) ws.getColumn(col).numFmt = '#,##0.00';
  return wb.xlsx.writeBuffer();
}

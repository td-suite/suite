// Atti dell'ODV: convocazione della riunione e verbale. Il verbale nasce precompilato dai dati della riunione (numero, data, luogo,
// presenti e assenti, persone audite, ordine del giorno): restano da scrivere discussione e decisioni di ciascun punto.
import { config } from '../config.js';
import { componiDocx, inPdf } from './docx.js';
import { dataEstesa, itDataOra, nomeMembro } from './core.js';

const MOD = { PRESENZA: 'in presenza', REMOTO: 'in collegamento da remoto', MISTA: 'in presenza e in collegamento da remoto' };
export const titoloRiunione = (r) => `Riunione n. ${r.numero}/${r.anno} dell'Organismo di Vigilanza`;
const nomeP = (p) => `${p.nome} ${p.cognome}`.trim();
const carica = (m) => (m.carica === 'PRESIDENTE' ? 'Presidente' : m.tipo === 'INTERNO' ? 'Membro interno' : 'Membro');

export function testoConvocazione(r, partecipanti, firmatario) {
  const membri = partecipanti.filter((p) => p.tipo === 'MEMBRO'), invitati = partecipanti.filter((p) => p.tipo !== 'MEMBRO' && p.invitato);
  return [
    { kv: [['Riunione', `n. ${r.numero}/${r.anno} · ${r.tipo === 'STRAORDINARIA' ? 'straordinaria' : 'ordinaria'}`], ['Data e ora', `${dataEstesa(r.data)}, ore ${r.ora_inizio}${r.ora_fine ? ` (termine previsto ore ${r.ora_fine})` : ''}`],
      ['Luogo', `${r.luogo || 'da definire'} · ${MOD[r.modalita]}`], ...(r.collegamento ? [['Collegamento', r.collegamento]] : [])] },
    { p: `I componenti dell'Organismo di Vigilanza di ${config.societa} sono convocati per la riunione sopra indicata, con il seguente ordine del giorno.` },
    { h2: 'Ordine del giorno' }, (r.odg || []).length ? { numerato: r.odg.map((x) => `${x.titolo}${x.relatore ? ` (relatore: ${x.relatore})` : ''}`) } : { p: 'Ordine del giorno da definire.' },
    { h2: 'Convocati' }, { tabella: { head: ['Componente', 'Carica'], rows: membri.map((m) => [nomeP(m), m.ruolo || '']), widths: [60, 40] } },
    ...(invitati.length ? [{ h2: 'Invitati' }, { tabella: { head: ['Persona', 'Funzione o motivo dell\'invito'], rows: invitati.map((p) => [nomeP(p), p.ruolo || (p.tipo === 'ESTERNO' ? 'Esterno' : '')]), widths: [50, 50] } }] : []),
    ...(r.note ? [{ h2: 'Note' }, { p: r.note }] : []),
    { p: 'Chi non può partecipare è pregato di comunicarlo rispondendo a questo indirizzo.' },
    { firme: [{ ruolo: firmatario?.ruolo || 'Per l\'Organismo di Vigilanza', nome: firmatario?.nome || 'Organismo di Vigilanza', quando: '' }] },
  ];
}
export async function documentoConvocazione(r, partecipanti, firmatario) {
  const docx = await componiDocx({ titolo: 'Convocazione', sottotitolo: titoloRiunione(r), riservato: false, blocchi: testoConvocazione(r, partecipanti, firmatario) });
  return { docx, pdf: await inPdf(docx) };
}

/** Contenuto iniziale del verbale: un punto per ogni voce dell'ordine del giorno, da completare. */
export const contenutoIniziale = (r) => ({ premessa: '', punti: (r.odg || []).map((x) => ({ titolo: x.titolo, relatore: x.relatore || '', discussione: '', decisioni: '' })), varie: '', chiusura: '' });

export function testoVerbale(r, partecipanti, v, membri, firme = []) {
  const M = partecipanti.filter((p) => p.tipo === 'MEMBRO'); const pres = M.filter((p) => p.presente === true), ass = M.filter((p) => p.presente !== true);
  const auditi = partecipanti.filter((p) => p.tipo !== 'MEMBRO' && p.presente === true);
  const c = v.contenuto || {}; const pres1 = membri.find((m) => m.carica === 'PRESIDENTE'); const red = membri.find((m) => m.id === v.redatto_da);
  const inizio = r.ora_inizio_effettiva || r.ora_inizio, fine = r.ora_fine_effettiva || r.ora_fine;
  const out = [
    { p: `Il giorno ${dataEstesa(r.data)}, alle ore ${inizio}, ${r.luogo ? `presso ${r.luogo}` : 'nel luogo indicato in convocazione'}, ${MOD[r.modalita]}, si è riunito l'Organismo di Vigilanza di ${config.societa}, nominato ai sensi dell'art. 6 del D.Lgs. 231/2001${r.convocata_at ? `, regolarmente convocato il ${itDataOra(r.convocata_at)}` : ''}.` },
    { h2: 'Presenti' }, { tabella: { head: ['Componente', 'Carica', 'Presenza'], rows: M.map((p) => [nomeP(p), p.ruolo || '', p.presente === true ? (p.collegato ? 'Presente da remoto' : 'Presente') : p.presente === false ? `Assente${p.nota ? ` (${p.nota})` : ''}` : 'Non rilevata']), widths: [44, 30, 26] } },
    { p: `${pres.length === M.length ? 'Sono presenti tutti i componenti' : `Sono presenti ${pres.length} componenti su ${M.length}${ass.length ? `; assenti: ${ass.map(nomeP).join(', ')}` : ''}`}. ${pres1 ? `Presiede ${nomeMembro(pres1)}. ` : ''}${red ? `Redige il verbale ${nomeMembro(red)}.` : ''}` },
    ...(auditi.length ? [{ h2: 'Persone intervenute in audizione' }, { tabella: { head: ['Persona', 'Funzione o motivo', 'Identificazione'], rows: auditi.map((p) => [nomeP(p), p.ruolo || '', p.tipo === 'INTERNO' ? 'Personale interno' : `${p.documento_tipo || 'Documento'} n. ${p.documento_numero || 'non indicato'}`]), widths: [34, 36, 30] } }] : []),
    { h2: 'Ordine del giorno' }, (c.punti || []).length ? { numerato: c.punti.map((x) => x.titolo) } : { p: 'Nessun punto all\'ordine del giorno.' },
    ...(c.premessa?.trim() ? [{ h2: 'Premessa' }, { p: c.premessa.trim() }] : []),
  ];
  (c.punti || []).forEach((x, i) => {
    out.push({ h2: `Punto ${i + 1}. ${x.titolo}` });
    if (x.relatore) out.push({ p: `Relatore: ${x.relatore}.`, italic: true });
    out.push({ p: x.discussione?.trim() || '[Discussione da riportare]' });
    if (x.decisioni?.trim()) { out.push({ p: 'Determinazioni dell\'Organismo', bold: true, after: 60 }); out.push({ p: x.decisioni.trim() }); }
  });
  if (c.varie?.trim()) out.push({ h2: 'Varie ed eventuali' }, { p: c.varie.trim() });
  out.push({ h2: 'Chiusura' }, { p: c.chiusura?.trim() || `Esauriti gli argomenti all'ordine del giorno e nessuno chiedendo la parola, la riunione è dichiarata chiusa${fine ? ` alle ore ${fine}` : ''}, previa stesura del presente verbale.` });
  const F = membri.filter((m) => firme.some((f) => f.membro_id === m.id)).map((m) => { const f = firme.find((x) => x.membro_id === m.id);
    return { ruolo: `${carica(m)}${f.ruolo === 'REDATTORE' ? ' · redattore' : ''}`, nome: nomeMembro(m), quando: f.firmato_at ? `${f.ruolo === 'REDATTORE' ? 'Firmato' : 'Approvato'} il ${itDataOra(f.firmato_at)}` : 'In attesa di approvazione' }; });
  if (F.length) out.push({ firme: F });
  out.push({ p: 'Firme e approvazioni sono registrate nella Suite TD con l\'identità dell\'utente, il giorno e l\'ora.', italic: true, size: 16, align: 'left' });
  return out;
}
export async function documentoVerbale(r, partecipanti, v, membri, firme) {
  const docx = await componiDocx({ titolo: `Verbale n. ${v.numero}/${v.anno}`, sottotitolo: `${titoloRiunione(r)} · ${dataEstesa(r.data)}`, blocchi: testoVerbale(r, partecipanti, v, membri, firme) });
  return { docx, pdf: await inPdf(docx) };
}

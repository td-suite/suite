// Bozza del verbale con Claude (v0.99.51, CEO 03/12/2026: "usando API di Anthropic, sui punti all'ODG predisponi un draft di testo del
// verbale"). Il modello riceve i dati della riunione (ordine del giorno, relatori, presenti, persone in audizione) e gli appunti che
// il redattore scrive prima di chiedere la bozza; restituisce per ogni punto un testo di discussione e le determinazioni.
// Regola ferma: il modello non era alla riunione. Scrive SOLO ciò che risulta dagli appunti; dove gli appunti non dicono nulla lascia
// un segnaposto "[da completare: …]". Un verbale con segnaposti non si può chiudere (routes.js). La bozza riempie i campi vuoti e
// non sovrascrive ciò che il redattore ha già scritto, salvo richiesta esplicita.
import { aiEnabled, askJson } from '../../../lib/claude.js';
import { config } from '../config.js';
import { dataEstesa } from './core.js';

export const SEGNAPOSTO = /\[da completare/i;
export const bozzaDisponibile = () => aiEnabled();

const SISTEMA = `Sei il segretario verbalizzante dell'Organismo di Vigilanza (D.Lgs. 231/2001) di una società sanitaria italiana. Prepari la BOZZA del verbale di una riunione, punto per punto dell'ordine del giorno, in italiano formale da verbale societario: terza persona, tempo presente ("Il Presidente illustra…", "L'Organismo prende atto…"), frasi complete, nessun elenco puntato, nessuna intestazione.
Regole inderogabili:
1. Non eri presente. Riporta soltanto fatti, dati, interventi e decisioni che risultano dagli APPUNTI del redattore. Non inventare numeri, nomi, date, esiti, documenti o decisioni.
2. Se per un punto gli appunti non dicono nulla, o dicono troppo poco, scrivi una frase di apertura neutra coerente con il titolo del punto e poi un segnaposto tra parentesi quadre che comincia con "[da completare: " e dice che cosa manca. Lo stesso per le determinazioni: se dagli appunti non risulta una decisione, scrivi "[da completare: determinazioni dell'Organismo sul punto]".
3. Attribuisci gli interventi solo alle persone indicate negli appunti o come relatori del punto. Le persone in audizione si citano solo nei punti in cui gli appunti le collocano.
4. Nessun giudizio tuo, nessuna raccomandazione che non sia negli appunti.
Rispondi SOLO con un oggetto JSON: {"premessa": "stringa, vuota se non serve", "punti": [{"titolo": "titolo identico a quello ricevuto", "discussione": "testo", "decisioni": "testo"}], "varie": "stringa, vuota se gli appunti non riportano varie"}. Un elemento per ogni punto ricevuto, nello stesso ordine.`;

export function richiestaBozza({ riunione, partecipanti, appunti }) {
  const membri = partecipanti.filter((p) => p.tipo === 'MEMBRO'); const nome = (p) => `${p.nome} ${p.cognome}`.trim();
  return [
    `Società: ${config.societa}. Riunione n. ${riunione.numero}/${riunione.anno} (${riunione.tipo === 'STRAORDINARIA' ? 'straordinaria' : 'ordinaria'}) di ${dataEstesa(riunione.data)}.`,
    `Componenti presenti: ${membri.filter((p) => p.presente === true).map((p) => `${nome(p)} (${p.ruolo || 'membro'})`).join(', ') || 'non rilevati'}. Assenti: ${membri.filter((p) => p.presente === false).map(nome).join(', ') || 'nessuno'}.`,
    `Persone in audizione: ${partecipanti.filter((p) => p.tipo !== 'MEMBRO' && p.presente === true).map((p) => `${nome(p)}${p.ruolo ? ` (${p.ruolo})` : ''}`).join(', ') || 'nessuna'}.`,
    'ORDINE DEL GIORNO:', ...(riunione.odg || []).map((o, i) => `${i + 1}. ${o.titolo}${o.relatore ? ` (relatore: ${o.relatore})` : ''}`),
    '', 'APPUNTI DEL REDATTORE:', String(appunti || '').trim() || '(nessun appunto: predisponi la sola struttura con i segnaposti)',
  ].join('\n');
}

/** Unisce la bozza al contenuto del verbale: riempie i campi vuoti; con sovrascrivi sostituisce anche quelli già scritti. Ritorna { contenuto, riempiti, saltati, segnaposti }. */
export function applicaBozza(contenuto, bozza, { sovrascrivi = false } = {}) {
  const c = { premessa: '', varie: '', chiusura: '', ...contenuto, punti: (contenuto?.punti || []).map((p) => ({ ...p })) };
  let riempiti = 0, saltati = 0; const testo = (v) => String(v ?? '').trim();
  const metti = (obj, k, v) => { if (!testo(v)) return; if (testo(obj[k]) && !sovrascrivi) { saltati++; return; } obj[k] = testo(v); riempiti++; };
  const norm = (s) => testo(s).toLowerCase().replace(/\s+/g, ' ');
  (bozza?.punti || []).forEach((b, i) => { const p = c.punti.find((x) => norm(x.titolo) === norm(b?.titolo)) || c.punti[i]; if (!p) return; metti(p, 'discussione', b.discussione); metti(p, 'decisioni', b.decisioni); });
  metti(c, 'premessa', bozza?.premessa); metti(c, 'varie', bozza?.varie);
  const segnaposti = [c.premessa, c.varie, ...c.punti.flatMap((p) => [p.discussione, p.decisioni])].filter((t) => SEGNAPOSTO.test(testo(t))).length;
  return { contenuto: c, riempiti, saltati, segnaposti };
}

export async function generaBozza({ riunione, partecipanti, appunti, userId = null }) {
  return askJson({ kind: 'odv_verbale', system: SISTEMA, user: richiestaBozza({ riunione, partecipanti, appunti }), maxTokens: 6000, userId, query: `odv bozza verbale ${riunione.numero}/${riunione.anno}`, timeoutMs: 120_000 });
}

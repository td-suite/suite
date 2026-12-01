// Festività per Room Planning (v0.99.43, CEO 01/12/2026: "Sui turni, leggi le festività. Trovi tutto in Piano Ferie").
// Fonte unica: il Piano Ferie. Festivi nazionali (con il Lunedì dell'Angelo e, dal 2026, il 4 ottobre se attivo), festivi aziendali
// aggiunti e date escluse da HR (ferie.impostazioni), santo patrono della sede (ferie.patroni). Room non ha un calendario suo: usa le
// stesse regole pure del Piano Ferie (ferie/lib/calendario.js). Se il Piano Ferie non è ancora avviato valgono i soli festivi nazionali.
// In Room un festivo vale come una chiusura della sede: niente turni generati, niente impegni previsti, niente ore da coprire.
import { one, many } from '../db.js';
import { festiviPer } from '../../ferie/lib/calendario.js';

/** Regola pura: impostazioni e patroni del Piano Ferie → festivi comuni a tutte le sedi e festivi locali (patrono) nel periodo. */
export function calcolaFestivi(dal, al, { impostazioni = {}, patroni = [] } = {}) {
  const anni = []; for (let a = Number(dal.slice(0, 4)); a <= Number(al.slice(0, 4)); a++) anni.push(a);
  const opz = { aggiunti: impostazioni.festivi_aggiunti || [], esclusi: impostazioni.festivi_esclusi || [], quattroOttobre: impostazioni.festa_4_ottobre !== false };
  const dentro = (d) => d >= dal && d <= al;
  const comuni = new Map([...festiviPer(anni, opz)].filter(([d]) => dentro(d)).sort(([a], [b]) => a.localeCompare(b)));
  const locali = [];
  for (const p of patroni) for (const [d, nome] of festiviPer(anni, { ...opz, patrono: p })) if (dentro(d) && !comuni.has(d)) locali.push({ sede_id: Number(p.site_id), data: d, nome });
  const nome = (sedeId, iso) => comuni.get(iso) || locali.find((x) => x.sede_id === Number(sedeId) && x.data === iso)?.nome || null;
  return {
    comuni, locali, nome,
    // elenco per le pagine: sede_id null = tutte le sedi
    elenco: () => [...[...comuni].map(([data, n]) => ({ data, nome: n, sede_id: null })), ...locali].sort((a, b) => a.data.localeCompare(b.data)),
    // nella forma delle chiusure di Room (eventi CHIUSURA): sede_id null = tutte le sedi
    chiusure: () => [...[...comuni].map(([d, n]) => ({ sede_id: null, dal: d, al: d, nota: `Festivo: ${n}`, festivo: true })), ...locali.map((x) => ({ sede_id: x.sede_id, dal: x.data, al: x.data, nota: `Festivo: ${x.nome}`, festivo: true }))],
  };
}

/** Festivi del periodo letti dal Piano Ferie (schema ferie). */
export async function festiviRoom(dal, al) {
  let impostazioni = {}, patroni = [], fonte = 'festivi nazionali (Piano Ferie non avviato)';
  try {
    const ok = await one("SELECT (to_regclass('ferie.impostazioni') IS NOT NULL AND to_regclass('ferie.patroni') IS NOT NULL) AS ok");
    if (ok?.ok) {
      impostazioni = Object.fromEntries((await many("SELECT key, value FROM ferie.impostazioni WHERE key IN ('festivi_aggiunti','festivi_esclusi','festa_4_ottobre')")).map((r) => [r.key, r.value]));
      patroni = await many('SELECT site_id, giorno, santo FROM ferie.patroni');
      fonte = 'Piano Ferie';
    }
  } catch (e) { console.warn(`[room] festivi dal Piano Ferie non letti, valgono i nazionali: ${e.message}`); }
  return { ...calcolaFestivi(String(dal).slice(0, 10), String(al).slice(0, 10), { impostazioni, patroni }), fonte };
}

/**
 * Turni scoperti di un mese (AAAA-MM): senza persona e NON in un giorno festivo della sede. È l'unica regola, usata sia dalla pagina
 * Fabbisogno sia dal contatore della voce di menu (v0.99.46: il contatore contava anche i turni nei festivi, la pagina no).
 */
export async function turniScopertiMese(mese) {
  const [y, m] = String(mese).split('-').map(Number);
  const F = await festiviRoom(`${mese}-01`, `${mese}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`);
  const giorno = (d) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));   // come isoDate di lib/personale.js
  return (await many('SELECT * FROM turni WHERE mese=$1 AND prof_id IS NULL ORDER BY data, sede_id, ora_da', [mese])).filter((t) => !F.nome(t.sede_id, giorno(t.data)));
}

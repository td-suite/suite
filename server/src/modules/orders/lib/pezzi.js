// Pezzi contenuti in una unità di catalogo, letti dalla descrizione dell'articolo: "1x100pz." → 100, "100 pz." → 100, "Sfusi 1pz." → 1.
// Stessa regola della migrazione 026. null quando la descrizione non lo dice: in quel caso vale 1 e l'Area Operations lo corregge.
export function pezziDaNome(nome) {
  const s = String(nome || '');
  const m = s.match(/(\d{1,3})\s*x\s*(\d{1,5})\s*(?:pz|pezzi)/i);
  if (m) return Number(m[1]) * Number(m[2]) || null;
  const u = s.match(/(\d{1,5})\s*(?:pz|pezzi)/i);
  return u ? Number(u[1]) || null : null;
}

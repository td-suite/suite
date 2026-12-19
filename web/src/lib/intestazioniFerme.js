// v0.99.89 (CEO, 19/12/2026: "tieni ferma la barra... fai scorrere le celle sottostanti in modo che i titoli si possano vedere sempre").
// Intestazioni delle tabelle sempre visibili in tutta la Suite. Il solo CSS (position: sticky) non basta: molte tabelle stanno dentro
// riquadri con overflow, che lo annullano. Qui, a ogni scorrimento, le celle di intestazione delle tabelle che stanno uscendo dall'alto
// vengono tenute sotto la barra della Suite (o sotto il bordo dell'area che scorre: riquadro con altezza propria, finestra).
const SCORRE = /(auto|scroll)/;
function areaCheScorre(el) {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (SCORRE.test(s.overflowY) && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}
function limiteDiPagina() {
  let y = 0;
  for (const e of document.querySelectorAll('.topbar, .versione-nuova, .bulkbar')) {
    const s = getComputedStyle(e); if (s.position !== 'fixed' && s.position !== 'sticky') continue;
    const r = e.getBoundingClientRect(); if (r.height && r.top <= y + 2 && r.bottom > y) y = r.bottom;
  }
  return y;
}
export function aggiornaIntestazioni() {
  const pagina = limiteDiPagina();
  for (const thead of document.querySelectorAll('table.t > thead')) {
    const t = thead.parentElement; const celle = thead.querySelectorAll('th');
    if (!celle.length) continue;
    const area = areaCheScorre(t);
    let limite = pagina;
    if (area) {
      limite = area.getBoundingClientRect().top;
      const mh = area.querySelector(':scope > .mh'); if (mh) limite = Math.max(limite, mh.getBoundingClientRect().bottom);
      if (!area.closest('.modal, .modal-bg, .overlay')) limite = Math.max(limite, pagina);
    }
    const r = t.getBoundingClientRect(); const h = thead.getBoundingClientRect().height;
    const d = r.top < limite && r.bottom - h * 2 > limite ? Math.round(limite - r.top) : 0;
    if (thead.__d === d) continue; thead.__d = d;
    thead.classList.toggle('ferma', d > 0);
    for (const c of celle) c.style.transform = d ? `translateY(${d}px)` : '';
  }
}
export function avviaIntestazioniFerme() {
  let attesa = false;
  const chiedi = () => { if (attesa) return; attesa = true; requestAnimationFrame(() => { attesa = false; try { aggiornaIntestazioni(); } catch { /* pagina in aggiornamento */ } }); };
  window.addEventListener('scroll', chiedi, { passive: true, capture: true });
  window.addEventListener('resize', chiedi, { passive: true });
  const iv = setInterval(chiedi, 700);   // contenuti che arrivano dopo (dati caricati, schede cambiate) senza scorrere
  return () => { window.removeEventListener('scroll', chiedi, { capture: true }); window.removeEventListener('resize', chiedi); clearInterval(iv); };
}

// Business Hub v0.99.85 (CEO, 17/12/2026) · la linea di business è un filtro sempre visibile in testa alla pagina, non una sezione del
// menu: Service di Laboratorio, Punti Prelievo, Medicina del Lavoro e, dove ha senso, Tutte. La scelta resta nell'indirizzo (?linea=…) e
// si ricorda sul dispositivo, così passando da una voce all'altra la linea non cambia. Nella stessa fascia le schede della pagina.
import React from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { LINEE } from '../format.js';

const CHIAVE = 'td.business.linea';
const VALIDE = ['SRV', 'PP', 'MDL'];
const ricordata = () => { try { return window.localStorage.getItem(CHIAVE) || ''; } catch { return ''; } };
const ricorda = (v) => { try { window.localStorage.setItem(CHIAVE, v); } catch { /* senza memoria locale la linea resta nell'indirizzo */ } };

/** Linea dell'indirizzo: 'SRV' | 'PP' | 'MDL' | '' (tutte). */
export function useLinea() {
  const [sp] = useSearchParams();
  const v = sp.get('linea');
  return VALIDE.includes(v) ? v : '';
}

/**
 * Garantisce che l'indirizzo porti una linea prima di disegnare la pagina (le pagine la leggono da lì). tutte = la pagina sa mostrare
 * tutte le linee insieme (?linea=ALL); fissa = pagina di una sola linea (niente selettore).
 */
export function ConLinea({ tutte = false, fissa = null, schede = null, children }) {
  const loc = useLocation();
  const [sp, setSp] = useSearchParams();
  const v = sp.get('linea');
  const ok = fissa ? true : VALIDE.includes(v) || (tutte && v === 'ALL');
  if (!ok) {
    const r = ricordata();
    const scelta = VALIDE.includes(r) ? r : (tutte && r === 'ALL' ? 'ALL' : (tutte ? 'ALL' : 'SRV'));
    const n = new URLSearchParams(sp); n.set('linea', scelta);
    return <Navigate replace to={`${loc.pathname}?${n.toString()}`} />;
  }
  const scegli = (k) => { ricorda(k); const n = new URLSearchParams(); n.set('linea', k); for (const c of ['scheda', 'vista', 'sede']) if (sp.get(c)) n.set(c, sp.get(c)); setSp(n); };
  const scheda = schede ? (schede.some(([k]) => k === sp.get('scheda')) ? sp.get('scheda') : schede[0][0]) : null;
  const vaiScheda = (k) => { const n = new URLSearchParams(); if (!fissa && v) n.set('linea', v); if (k !== schede[0][0]) n.set('scheda', k); setSp(n); };
  const figlio = typeof children === 'function' ? children(scheda) : children;
  return (
    <>
      <div className="hubbar" data-testid="hubbar">
        {!fissa && <div className="lineasel" role="group" aria-label="Linea di business">
          {tutte && <button type="button" className={v === 'ALL' ? 'on' : ''} onClick={() => scegli('ALL')}>Tutte le linee</button>}
          {VALIDE.map((k) => <button type="button" key={k} className={v === k ? 'on' : ''} onClick={() => scegli(k)}>{LINEE[k].label}</button>)}
        </div>}
        {fissa && <div className="lineasel"><button type="button" className="on" disabled>{LINEE[fissa].label}</button></div>}
        {schede && <div className="hubtabs" role="tablist">{schede.map(([k, l, n]) => <button type="button" role="tab" key={k} aria-selected={scheda === k} className={scheda === k ? 'on' : ''} onClick={() => vaiScheda(k)}>{l}{n ? <span className="tcount">{n}</span> : null}</button>)}</div>}
      </div>
      {figlio}
    </>
  );
}

/** Reindirizza un vecchio indirizzo al nuovo conservando i parametri (i collegamenti salvati e quelli delle email continuano a funzionare). */
export function Vai({ a, con = {} }) {
  const [sp] = useSearchParams();
  const n = new URLSearchParams(sp);
  for (const [k, val] of Object.entries(con)) n.set(k, val);
  const s = n.toString();
  return <Navigate replace to={`${a}${s ? `?${s}` : ''}`} />;
}

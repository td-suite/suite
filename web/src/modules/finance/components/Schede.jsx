// Finance Management v0.99.90 (CEO, 19/12/2026): il menu ha sei voci, una per compito; le pagine dello stesso compito sono schede in
// testa alla pagina. I percorsi delle pagine di prima non cambiano. [percorso, etichetta, profili che la vedono (vuoto = tutti), flag]
import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api } from '../api.js';
import { base } from '../paths.js';
import { useAuth, isAdmin } from '../auth.jsx';

const BANCA = ['CEO', 'CFO', 'SUPPORT'];
export const GRUPPI = {
  spesa: { titolo: 'Autorizzazioni di spesa', schede: [['da-firmare', 'Da firmare', ['CEO', 'CFO'], 'da_firmare'], ['in-firma', 'In firma', null, 'in_firma'], ['da-eseguire', 'Da eseguire', null, 'da_eseguire'], ['istanze', 'Tutte'], ['archivio', 'Archivio'], ['andamento', 'Andamento']] },
  tesoreria: { titolo: 'Conti e tesoreria', schede: [['tesoreria', 'Riconciliazione', BANCA], ['tesoreria/previsione', 'Previsione di cassa', BANCA], ['quadratura', 'Quadratura del periodo', BANCA], ['banca', 'Conti collegati', BANCA]] },
  conto: { titolo: 'Conto economico di sede', schede: [['conto-economico', 'Conto economico'], ['conto-economico/budget', 'Budget di sede'], ['margine-service', 'Margine clienti Service']] },
  impegni: { titolo: 'Scadenze e impegni', schede: [['impegni', 'Tutto ciò che è da pagare'], ['scadenziario', 'Affitti e utenze', null, 'scadenziario']] },
  admin: { titolo: 'Anagrafiche e amministrazione', schede: [['beneficiari', 'Beneficiari e IBAN'], ['impostazioni', 'Impostazioni', ['SUPPORT']], ['audit', 'Registro attività', []]] },
};

export default function Schede({ g, children }) {
  const { user } = useAuth();
  const [badges, setBadges] = useState({});
  useEffect(() => { let vivo = true; api.get('/badges', { silent: true }).then((b) => vivo && setBadges(b || {})).catch(() => {}); return () => { vivo = false; }; }, [g]);
  const vede = (profili) => !profili || isAdmin(user) || profili.includes(user?.role);
  return (
    <>
      <nav className="gruppo-schede" aria-label={GRUPPI[g].titolo}>
        {GRUPPI[g].schede.filter(([, , profili]) => vede(profili)).map(([p, etichetta, , flag]) => (
          <NavLink key={p} to={`${base}/${p}`} end={['tesoreria', 'conto-economico', 'istanze'].includes(p)} className={({ isActive }) => (isActive ? 'on' : undefined)}>{etichetta}{flag && badges[flag] > 0 ? <span className="conta">{badges[flag]}</span> : null}</NavLink>
        ))}
      </nav>
      {children}
    </>
  );
}

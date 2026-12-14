import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api, BASE } from '../api.js';
import { useAuth, isOps } from '../auth.jsx';
import { GRUPPI } from '../lib/gruppi.js';

// Schede del gruppo in testa alla pagina (solo Area Operations: le strutture hanno il loro menu). La pagina sotto resta com'è.
export default function Gruppo({ g, children }) {
  const { user } = useAuth();
  const [badges, setBadges] = useState({});
  const ops = isOps(user);
  useEffect(() => {
    if (!ops) return undefined;
    let vivo = true; const carica = () => api.get('/badges').then((b) => vivo && setBadges(b || {})).catch(() => {});
    carica(); window.addEventListener('suite:badges', carica);
    return () => { vivo = false; window.removeEventListener('suite:badges', carica); };
  }, [ops, g]);
  if (!ops) return children;
  const gruppo = GRUPPI[g];
  return (
    <>
      <nav className="gruppo-schede" aria-label={gruppo.titolo}>
        <span className="gruppo-titolo">{gruppo.titolo}</span>
        {gruppo.schede.filter(([, , , soloSuper]) => !soloSuper || user.role === 'SUPERADMIN').map(([p, etichetta, badge]) => (
          <NavLink key={p} to={`${BASE}/${p}`} className={({ isActive }) => (isActive ? 'on' : undefined)}>{etichetta}{badge && badges[badge] > 0 && <span className="conta">{badges[badge]}</span>}</NavLink>
        ))}
      </nav>
      {children}
    </>
  );
}

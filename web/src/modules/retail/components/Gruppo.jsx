import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api, base } from '../api.js';
import { GRUPPI } from '../lib/gruppi.js';

// Schede del gruppo in testa alla pagina: la pagina sotto resta com'è. Le schede con un flag compaiono solo se /badges lo accende.
export default function Gruppo({ g, children }) {
  const [badges, setBadges] = useState({});
  useEffect(() => { let vivo = true; api.get('/badges', { silent: true }).then((b) => vivo && setBadges(b || {})).catch(() => {}); return () => { vivo = false; }; }, [g]);
  const gruppo = GRUPPI[g];
  return (
    <>
      <nav className="gruppo-schede" aria-label={gruppo.titolo}>
        {gruppo.schede.filter(([, , flag]) => !flag || badges[flag] > 0).map(([p, etichetta]) => (
          <NavLink key={p || 'radice'} to={p ? `${base}/${p}` : base} end={!p || ['b2c', 'b2b'].includes(p)} className={({ isActive }) => (isActive ? 'on' : undefined)}>{etichetta}</NavLink>
        ))}
      </nav>
      {children}
    </>
  );
}

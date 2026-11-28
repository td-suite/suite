// Modulo Comunicazione: route relative a /comms dentro la cornice della Suite (docs/COMUNICAZIONE.md).
import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Forbidden } from '../../pages/Misc.jsx';
import { Skeleton } from '../../components/ui.jsx';
import { AuthProvider } from './auth.jsx';
import { base, useApi } from './api.js';
import Cruscotto from './pages/Cruscotto.jsx';
import Campagne from './pages/Campagne.jsx';
import Campagna from './pages/Campagna.jsx';
import Modelli from './pages/Modelli.jsx';
import Statistiche from './pages/Statistiche.jsx';
import Liste from './pages/Liste.jsx';
import Contatti from './pages/Contatti.jsx';
import Esclusioni from './pages/Esclusioni.jsx';
import Impostazioni from './pages/Impostazioni.jsx';

export default function Module({ moduleUser }) {
  const st = useApi('/state');
  if (!moduleUser) return null;
  if (!st.data) return <div className="page"><Skeleton lines={6} /></div>;
  const u = st.data.user;
  return (
    <AuthProvider user={u} state={st.data}>
      <Routes>
        <Route path="" element={<Cruscotto />} />
        <Route path="campagne" element={<Campagne />} />
        <Route path="campagne/:id" element={<Campagna />} />
        <Route path="modelli" element={<Modelli />} />
        <Route path="statistiche" element={<Statistiche />} />
        <Route path="liste" element={<Liste />} />
        <Route path="contatti" element={<Contatti />} />
        <Route path="esclusioni" element={<Esclusioni />} />
        <Route path="impostazioni" element={u.role === 'ADMIN' ? <Impostazioni /> : <Forbidden />} />
        <Route path="*" element={<Navigate to={base} replace />} />
      </Routes>
    </AuthProvider>
  );
}

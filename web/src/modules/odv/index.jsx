// Modulo Organismo di Vigilanza: route relative a /odv dentro la cornice della Suite (v0.99.49).
import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Forbidden } from '../../pages/Misc.jsx';
import { base } from './api.js';
import './styles.css';
import Home from './pages/Home.jsx';
import Membri from './pages/Membri.jsx';
import Documenti from './pages/Documenti.jsx';
import Calendario from './pages/Calendario.jsx';
import Verbali, { Verbale } from './pages/Verbali.jsx';
import Flussi from './pages/Flussi.jsx';
import { Piano, Rilievi, Registro, Segnalazioni } from './pages/Vigilanza.jsx';
import { HomeP, MembriP, DocumentiP, CalendarioP } from './pages/Personale.jsx';

export default function Module({ moduleUser }) {
  const u = moduleUser;
  if (!u) return null;
  // v0.99.56: tutto il personale consulta cruscotto, componenti, Modello 231, date delle riunioni e segnalazioni; nient'altro
  if (u.personale) return (
    <div className="page"><Routes>
      <Route path="" element={<HomeP u={u} />} />
      <Route path="membri" element={<MembriP />} />
      <Route path="documenti" element={<DocumentiP />} />
      <Route path="calendario" element={<CalendarioP />} />
      <Route path="segnalazioni" element={<Segnalazioni u={u} />} />
      <Route path="*" element={<Navigate to={base} replace />} />
    </Routes></div>
  );
  return (
    <div className="page"><Routes>
      <Route path="" element={<Home u={u} />} />
      <Route path="membri" element={<Membri u={u} />} />
      <Route path="documenti" element={<Documenti u={u} />} />
      <Route path="calendario" element={<Calendario u={u} />} />
      <Route path="verbali" element={u.leggeVerbali ? <Verbali u={u} /> : <Forbidden />} />
      <Route path="verbali/:id" element={u.leggeVerbali ? <Verbale u={u} /> : <Forbidden />} />
      <Route path="flussi" element={<Flussi u={u} />} />
      <Route path="piano" element={u.isMembro ? <Piano u={u} /> : <Forbidden />} />
      <Route path="rilievi" element={<Rilievi u={u} />} />
      <Route path="segnalazioni" element={<Segnalazioni u={u} />} />
      <Route path="registro" element={u.isMembro ? <Registro /> : <Forbidden />} />
      <Route path="*" element={<Navigate to={base} replace />} />
    </Routes></div>
  );
}

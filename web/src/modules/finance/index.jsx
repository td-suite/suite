// Modulo Finance (Finance Management) dentro la Suite: solo il contenuto delle pagine dell'app (la cornice, la sidebar e l'accesso
// sono della Suite). Percorsi relativi a /finance. Login, Onboarding, Utenti e Profilo dell'app non sono portati.
import React from 'react';
import { Forbidden } from '../../pages/Misc.jsx';   // pagina riservata aperta da URL: "Sezione non abilitata" (debug M2)
import { Routes, Route, Navigate } from 'react-router-dom';
import { FinanceAuthProvider, canManage, isAdmin } from './auth.jsx';
import { ToastProvider } from './components/ui.jsx';
import { base } from './paths.js';
import Dashboard from './pages/Dashboard.jsx';
import Requests from './pages/Requests.jsx';
import RequestForm from './pages/RequestForm.jsx';
import RequestDetail from './pages/RequestDetail.jsx';
import Sign from './pages/Sign.jsx';
import Beneficiaries from './pages/Beneficiaries.jsx';
import Settings from './pages/Settings.jsx';
import Audit from './pages/Audit.jsx';
import Schedule from './pages/Schedule.jsx';
import ContoEconomico from './pages/ContoEconomico.jsx';
import MargineService from './pages/MargineService.jsx';
import Banca from './pages/Banca.jsx';
import Quadratura from './pages/Quadratura.jsx';
import Oggi from './pages/Oggi.jsx';
import Riconciliazione from './pages/Riconciliazione.jsx';
import Previsione from './pages/Previsione.jsx';
import Impegni from './pages/Impegni.jsx';
import Budget from './pages/Budget.jsx';
import Schede from './components/Schede.jsx';
import './finance.css';

export default function Module({ moduleUser }) {
  const user = moduleUser;
  const manager = canManage(user);
  const admin = isAdmin(user);
  const banca = admin || ['CEO', 'CFO', 'SUPPORT'].includes(user?.role);
  return (
    <FinanceAuthProvider user={user}>
      <ToastProvider>
        <Routes>
          <Route path="" element={<Oggi />} />
          <Route path="istanze/nuova" element={manager ? <RequestForm /> : <Forbidden />} />
          <Route path="istanze/:id/modifica" element={manager ? <RequestForm /> : <Forbidden />} />
          <Route path="istanze" element={<Schede g="spesa"><Requests /></Schede>} />
          <Route path="da-firmare" element={<Schede g="spesa"><Requests preset={{ mine: '1' }} /></Schede>} />
          <Route path="in-firma" element={<Schede g="spesa"><Requests preset={{ status: 'IN_FIRMA' }} /></Schede>} />
          <Route path="da-eseguire" element={<Schede g="spesa"><Requests preset={{ status: 'FIRMATA' }} /></Schede>} />
          <Route path="archivio" element={<Schede g="spesa"><Requests archive /></Schede>} />
          <Route path="andamento" element={<Schede g="spesa"><Dashboard /></Schede>} />
          <Route path="istanze/:id" element={<RequestDetail />} />
          <Route path="firma/:token" element={<Sign />} />
          <Route path="tesoreria" element={banca ? <Schede g="tesoreria"><Riconciliazione /></Schede> : <Forbidden />} />
          <Route path="tesoreria/previsione" element={banca ? <Schede g="tesoreria"><Previsione /></Schede> : <Forbidden />} />
          <Route path="quadratura" element={<Schede g="tesoreria"><Quadratura /></Schede>} />
          <Route path="banca" element={<Schede g="tesoreria"><Banca /></Schede>} />
          <Route path="conto-economico" element={<Schede g="conto"><ContoEconomico /></Schede>} />
          <Route path="conto-economico/budget" element={<Schede g="conto"><Budget /></Schede>} />
          <Route path="margine-service" element={<Schede g="conto"><MargineService /></Schede>} />
          <Route path="impegni" element={<Schede g="impegni"><Impegni /></Schede>} />
          <Route path="scadenziario" element={<Schede g="impegni"><Schedule /></Schede>} />
          <Route path="beneficiari" element={<Schede g="admin"><Beneficiaries /></Schede>} />
          <Route path="impostazioni" element={(admin || user?.role === 'SUPPORT') ? <Schede g="admin"><Settings /></Schede> : <Forbidden />} />
          <Route path="audit" element={admin ? <Schede g="admin"><Audit /></Schede> : <Forbidden />} />
          <Route path="*" element={<Navigate to={base} replace />} />
        </Routes>
      </ToastProvider>
    </FinanceAuthProvider>
  );
}

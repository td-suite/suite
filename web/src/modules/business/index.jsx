// Modulo Business Hub dentro la cornice della Suite: solo il contenuto (.page), le voci di menu sono in meta.js
import React from 'react';
import { Forbidden } from '../../pages/Misc.jsx';   // pagina riservata aperta da URL: "Sezione non abilitata" (debug M2)
import { Routes, Route, Navigate, useParams } from 'react-router-dom';
import { AuthProvider, isAdmin, isManager, canEditDossier } from './auth.jsx';
import { ToastProvider } from './components/ui.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Contracts from './pages/Contracts.jsx';
import ContractForm from './pages/ContractForm.jsx';
import ContractDetail from './pages/ContractDetail.jsx';
import Dossier from './pages/Dossier.jsx';
import DossierForm from './pages/DossierForm.jsx';
import { useApi, Loading, ErrorBox } from './components/ui.jsx';
import { BASE } from './api.js';
import Organizations from './pages/Organizations.jsx';
import Dossiers from './pages/Dossiers.jsx';
import Settings from './pages/Settings.jsx';
import Audit from './pages/Audit.jsx';
import HubCruscotto from './pages/HubCruscotto.jsx';
import Pipeline from './pages/Pipeline.jsx';
import Clienti from './pages/Clienti.jsx';
import Scouting from './pages/Scouting.jsx';
import Opportunita from './pages/Opportunita.jsx';
import Account from './pages/Account.jsx';
import EmailDaAssegnare from './pages/EmailDaAssegnare.jsx';
import ClientiAttivi from './pages/ClientiAttivi.jsx';
import PuntiPrelievo from './pages/PuntiPrelievo.jsx';
import SediLocazione from './pages/SediLocazione.jsx';
import Oggi from './pages/Oggi.jsx';
import Previsioni from './pages/Previsioni.jsx';
import LeadIntorno from './pages/LeadIntorno.jsx';
import { ConLinea, Vai, useLinea } from './components/Hubbar.jsx';
import './business.css';

// vecchio indirizzo /business/account/:accountId/contratti/:id → scheda Contratto dell'account con quel contratto scelto
function ContrattoInScheda() {
  const { accountId, id } = useParams();
  return <Navigate replace to={`${BASE}/account/${accountId}?scheda=contratto&contratto=${id}`} />;
}

export default function Module({ moduleKey, mode, moduleUser }) {
  const user = moduleUser;
  const admin = isAdmin(user);
  return (
    <ToastProvider>
      <AuthProvider user={user}>
        <div className="biz" data-mode={mode}>
          <Routes>
            {/* v0.99.85 · sette voci, una per oggetto; la linea è il filtro in testa (components/Hubbar.jsx) */}
            <Route path="" element={<ConLinea tutte schede={[['fare', 'Da fare'], ['posta', 'Posta da assegnare']]}>{(sc) => (sc === 'posta' ? <PostaPerLinea /> : <Oggi />)}</ConLinea>} />
            <Route path="lead" element={<ConLinea schede={[['ricerca', 'Ricerca prospect'], ['intorno', 'Intorno a una sede']]}>{(sc) => (sc === 'intorno' ? <LeadIntorno /> : <Scouting />)}</ConLinea>} />
            <Route path="account" element={<ConLinea tutte><Clienti /></ConLinea>} />
            <Route path="pipeline" element={<ConLinea><Pipeline /></ConLinea>} />
            <Route path="contratti" element={<ConLinea tutte schede={[['elenco', 'Elenco'], ['panoramica', 'Panoramica']]}>{(sc) => (sc === 'panoramica' ? <Dashboard /> : <ContrattiPerLinea />)}</ConLinea>} />
            <Route path="aperture" element={<ConLinea fissa="PP" schede={[['punti', 'Punti prelievo e centri'], ['fascicoli', 'Fascicoli di autorizzazione']]}>{(sc) => (sc === 'fascicoli' ? <Dossiers /> : <PuntiPrelievo />)}</ConLinea>} />
            <Route path="analisi" element={<ConLinea schede={[['cruscotto', 'Cruscotto'], ['previsioni', 'Previsioni e conversione'], ['tabella', 'Tabella completa']]}>{(sc) => (sc === 'tabella' ? <Opportunita /> : sc === 'previsioni' ? <Previsioni /> : <HubCruscotto />)}</ConLinea>} />
            <Route path="account/:id" element={<Account />} />
            <Route path="account/:accountId/contratti/:id" element={<ContrattoInScheda />} />
            {/* indirizzi di prima della 0.99.85: portano alla pagina nuova con gli stessi parametri */}
            <Route path="clienti" element={<Vai a={`${BASE}/account`} />} />
            <Route path="clienti-attivi" element={<Vai a={`${BASE}/account`} con={{ vista: 'attivi' }} />} />
            <Route path="ricerca-prospect" element={<Vai a={`${BASE}/lead`} />} />
            <Route path="email" element={<Vai a={BASE} con={{ scheda: 'posta' }} />} />
            <Route path="contratti-panoramica" element={<Vai a={`${BASE}/contratti`} con={{ scheda: 'panoramica' }} />} />
            <Route path="punti-prelievo" element={<Vai a={`${BASE}/aperture`} />} />
            <Route path="fascicoli" element={<Vai a={`${BASE}/aperture`} con={{ scheda: 'fascicoli' }} />} />
            <Route path="db-opportunita" element={<Vai a={`${BASE}/analisi`} con={{ scheda: 'tabella' }} />} />
            <Route path="contratti-pp" element={<Vai a={`${BASE}/contratti`} con={{ linea: 'PP' }} />} />
            <Route path="service" element={<Vai a={`${BASE}/contratti`} con={{ linea: 'SRV' }} />} />
            <Route path="medicina-del-lavoro" element={<Vai a={`${BASE}/contratti`} con={{ linea: 'MDL' }} />} />
            <Route path="sedi" element={<SediLocazione />} />
            <Route path="contratti/nuovo/:kind" element={isManager(user) ? <ContractForm /> : <Forbidden />} />
            <Route path="contratti/:id/modifica" element={isManager(user) ? <ContractForm /> : <Forbidden />} />
            <Route path="contratti/:id" element={<ContractDetail />} />
            <Route path="contratti/:id/fascicolo" element={<ContractDossierRedirect moduleKey={moduleKey} />} />
            <Route path="fascicoli/nuovo" element={canEditDossier(user) ? <DossierForm /> : <Forbidden />} />
            <Route path="fascicoli/:id" element={<Dossier />} />
            <Route path="organizzazioni" element={<Organizations />} />
            <Route path="partner" element={<Navigate to={`/${moduleKey}/organizzazioni`} replace />} />
            <Route path="impostazioni" element={admin ? <Settings /> : <Forbidden />} />
            <Route path="audit" element={admin ? <Audit /> : <Forbidden />} />
            <Route path="*" element={<Navigate to={`/${moduleKey}`} replace />} />
          </Routes>
        </div>
      </AuthProvider>
    </ToastProvider>
  );
}

// Contratti: un elenco solo, filtrato dalla linea scelta in testa (tutte le linee = tutti i contratti)
function ContrattiPerLinea() {
  const linea = useLinea();
  return <Contracts key={linea || 'tutte'} kind={linea || undefined} />;
}
// Posta da assegnare: con "Tutte le linee" una casella sotto l'altra, altrimenti quella della linea
function PostaPerLinea() {
  const linea = useLinea();
  return linea ? <EmailDaAssegnare /> : <>{['SRV', 'PP', 'MDL'].map((k) => <EmailDaAssegnare key={k} linea={k} />)}</>;
}

// Vecchio percorso del fascicolo (per contratto): porta alla scheda del fascicolo, che ora ha un id proprio
function ContractDossierRedirect({ moduleKey }) {
  const { id } = useParams();
  const c = useApi(`/contracts/${id}`);
  if (c.error) return <div className="page"><ErrorBox error={c.error} /></div>;
  if (!c.data) return <div className="page"><Loading /></div>;
  if (!c.data.dossier) return <div className="page"><ErrorBox error={new Error('Questo contratto non ha un fascicolo di autorizzazione')} /></div>;
  return <Navigate to={`/${moduleKey}/fascicoli/${c.data.dossier.id}`} replace />;
}

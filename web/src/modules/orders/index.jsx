// Modulo Orders dentro la Suite: le pagine dell'app di origine con percorsi relativi al modulo (/orders/...).
// La sidebar dell'app non c'è più (le voci sono in meta.js, le disegna la Suite); Login, Onboarding, Utenti e Profilo
// non si portano (li gestisce la Suite). Il layout shell/side/main è rimosso: il modulo rende solo il contenuto (.page).
import React, { useEffect } from 'react';
import { Forbidden } from '../../pages/Misc.jsx';   // pagina riservata aperta da URL: "Sezione non abilitata" (debug M2)
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth, isOps } from './auth.jsx';
import { ToastProvider } from './components/ui.jsx';
import { BASE } from './api.js';
import { REDIRECT_ARTICOLI } from './lib/magazzino.js';
import Dashboard from './pages/Dashboard.jsx';
import MagazzinoCentrale from './pages/MagazzinoCentrale.jsx';
import Dotazione from './pages/Dotazione.jsx';
import DotazioneSede from './pages/DotazioneSede.jsx';
import Catalog from './pages/Catalog.jsx';
import Orders from './pages/Orders.jsx';
import OrderDetail from './pages/OrderDetail.jsx';
import Supplier from './pages/Supplier.jsx';
import AmazonBusiness from './pages/AmazonBusiness.jsx';
import Consumi from './pages/Consumi.jsx';
import Fabbisogni from './pages/Fabbisogni.jsx';
import Acquisti from './pages/Acquisti.jsx';
import Budget from './pages/Budget.jsx';
import Bolle from './pages/Bolle.jsx';
import Fatture from './pages/Fatture.jsx';
import Indagini from './pages/Indagini.jsx';
import DaFare from './pages/DaFare.jsx';
import GiacenzeUniche from './pages/GiacenzeUniche.jsx';
import Movimenti from './pages/Movimenti.jsx';
import Fornitori from './pages/Fornitori.jsx';
import Gruppo from './components/Gruppo.jsx';
import { GRUPPI } from './lib/gruppi.js';
import MagazzinoTd from './pages/MagazzinoTd.jsx';
import MagazzinoLab from './pages/MagazzinoLab.jsx';
import OrdineLab from './pages/OrdineLab.jsx';
import ValoreMagazzino from './pages/ValoreMagazzino.jsx';
import Deliveries from './pages/Deliveries.jsx';
import LoadingPage from './pages/Loading.jsx';
import Unload from './pages/Unload.jsx';
import Stock from './pages/Stock.jsx';
import StockCount from './pages/StockCount.jsx';
import StockCounts from './pages/StockCounts.jsx';
import Production from './pages/Production.jsx';
import Issues from './pages/Issues.jsx';
import NetworkStock from './pages/NetworkStock.jsx';
import Strutture from './pages/Strutture.jsx';
import Mappings from './pages/Mappings.jsx';
import Settings from './pages/Settings.jsx';
import Audit from './pages/Audit.jsx';
import EmailLog from './pages/EmailLog.jsx';
import './styles.css';

function Gate() {
  const { user } = useAuth();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const ops = isOps(user);
  const sup = user.role === 'SUPERADMIN';
  const kind = user.struttura_kind;
  const td = !ops && kind !== 'CLIENTE';
  return (
    <Routes>
      <Route index element={ops ? <DaFare /> : <Dashboard />} />
      <Route path="magazzino" element={<Gruppo g="giacenze">{ops ? <MagazzinoCentrale /> : <Forbidden />}</Gruppo>} />
      <Route path="magazzino-td" element={<Gruppo g="giacenze">{ops ? <MagazzinoTd /> : <Forbidden />}</Gruppo>} />
      <Route path="amazon-business" element={<Gruppo g="ordini">{ops ? <AmazonBusiness /> : <Forbidden />}</Gruppo>} />
      <Route path="consumi" element={<Gruppo g="analisi">{(ops || td) ? <Consumi /> : <Forbidden />}</Gruppo>} />
      <Route path="bolle" element={<Gruppo g="entrate">{ops ? <Bolle /> : <Forbidden />}</Gruppo>} />
      <Route path="fatture" element={<Gruppo g="entrate">{ops ? <Fatture /> : <Forbidden />}</Gruppo>} />
      <Route path="indagini" element={<Gruppo g="ordini">{ops ? <Indagini /> : <Forbidden />}</Gruppo>} />
      <Route path="fabbisogni" element={<Gruppo g="ordini">{ops ? <Fabbisogni /> : <Forbidden />}</Gruppo>} />
      <Route path="acquisti" element={<Gruppo g="ordini">{ops ? <Acquisti /> : <Forbidden />}</Gruppo>} />
      <Route path="budget" element={<Gruppo g="anagrafiche">{ops ? <Budget /> : <Forbidden />}</Gruppo>} />
      <Route path="giacenze-uniche" element={<Gruppo g="giacenze"><GiacenzeUniche /></Gruppo>} />
      <Route path="movimenti" element={<Gruppo g="giacenze"><Movimenti /></Gruppo>} />
      <Route path="fornitori" element={<Gruppo g="anagrafiche">{ops ? <Fornitori /> : <Forbidden />}</Gruppo>} />
      <Route path="cruscotto" element={<Gruppo g="analisi"><Dashboard /></Gruppo>} />
      <Route path="magazzino-laboratorio" element={<Gruppo g="giacenze">{ops ? <MagazzinoLab /> : <Forbidden />}</Gruppo>} />
      <Route path="ordine-laboratorio" element={<Gruppo g="ordini">{<OrdineLab />}</Gruppo>} />
      <Route path="valore-magazzino" element={<Gruppo g="inventari">{ops ? <ValoreMagazzino /> : <Forbidden />}</Gruppo>} />
      <Route path="dotazione" element={<Gruppo g="ordini">{ops ? <Dotazione /> : <Forbidden />}</Gruppo>} />
      <Route path="dotazione/sedi/:id" element={ops ? <DotazioneSede /> : <Forbidden />} />
      <Route path="catalogo" element={<Gruppo g="ordini">{(ops || kind === 'CLIENTE') ? <Catalog /> : <Navigate to={BASE} replace />}</Gruppo>} />
      <Route path="ordini" element={<Gruppo g="ordini">{<Orders />}</Gruppo>} />
      <Route path="verifica" element={<Gruppo g="ordini">{ops ? <Orders verify /> : <Forbidden />}</Gruppo>} />
      <Route path="fornitore" element={<Gruppo g="ordini">{ops ? <Supplier /> : <Forbidden />}</Gruppo>} />
      <Route path="consegne" element={<Gruppo g="entrate">{ops ? <Deliveries /> : <Forbidden />}</Gruppo>} />
      <Route path="ordini/:id" element={<OrderDetail />} />
      <Route path="carico" element={<Gruppo g="entrate">{<LoadingPage />}</Gruppo>} />
      <Route path="carico/:id" element={<LoadingPage />} />
      {/* v0.99.83: il cliente Service non tiene giacenza, quindi niente scarico e niente pagina del materiale ricevuto */}
      <Route path="scarico" element={kind === 'CLIENTE' && !ops ? <Navigate to={`${BASE}/ordini`} replace /> : <Gruppo g="giacenze">{<Unload />}</Gruppo>} />
      <Route path="giacenza" element={kind === 'CLIENTE' && !ops ? <Navigate to={`${BASE}/ordini`} replace /> : <Gruppo g="giacenze">{<Stock />}</Gruppo>} />
      <Route path="giacenze" element={<Gruppo g="inventari">{(ops || td) ? <StockCounts /> : <Forbidden />}</Gruppo>} />
      <Route path="giacenze/:id" element={(ops || td) ? <StockCount /> : <Forbidden />} />
      <Route path="produzione" element={<Gruppo g="analisi">{(ops || td) ? <Production /> : <Forbidden />}</Gruppo>} />
      <Route path="difformita" element={<Gruppo g="entrate">{<Issues />}</Gruppo>} />
      <Route path="rete" element={<Gruppo g="analisi">{ops ? <NetworkStock /> : <Forbidden />}</Gruppo>} />
      <Route path="correlazioni" element={<Gruppo g="anagrafiche">{ops ? <Mappings /> : <Forbidden />}</Gruppo>} />
      <Route path="strutture" element={<Gruppo g="anagrafiche">{ops ? <Strutture /> : <Forbidden />}</Gruppo>} />
      {/* v0.68.4: "Catalogo articoli" è la scheda "Articoli ordinabili" del Magazzino Esterno */}
      <Route path="articoli" element={ops ? <Navigate to={`${BASE}/${REDIRECT_ARTICOLI}`} replace /> : <Forbidden />} />
      <Route path="invii" element={<Gruppo g="anagrafiche">{ops ? <EmailLog /> : <Forbidden />}</Gruppo>} />
      <Route path="audit" element={<Gruppo g="anagrafiche">{ops ? <Audit /> : <Forbidden />}</Gruppo>} />
      <Route path="impostazioni" element={<Gruppo g="anagrafiche">{sup ? <Settings /> : <Forbidden />}</Gruppo>} />
      <Route path="*" element={<Navigate to={BASE} replace />} />
    </Routes>
  );
}

export default function Module({ moduleUser }) {
  return (
    <ToastProvider>
      <AuthProvider user={moduleUser}>
        <Gate />
      </AuthProvider>
    </ToastProvider>
  );
}

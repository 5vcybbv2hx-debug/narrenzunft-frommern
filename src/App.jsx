import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { ConfirmProvider } from '@/components/ui/ConfirmProvider';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { Guard, ROLLEN_VORSTAND, ROLLEN_FUEHRUNG, ROLLEN_FINANZEN, ROLLEN_KASSE, ROLLEN_MITGLIEDER } from '@/components/RouteGuard';

// Layout
import Layout from './components/Layout';

// Pages
import Dashboard from './pages/Dashboard';
import Mitglieder from './pages/Mitglieder';
import MitgliedDetail from './pages/MitgliedDetail';
import VeranstaltungDetail from './pages/VeranstaltungDetail';
import VeranstaltungNeu from './pages/VeranstaltungNeu';
import Arbeitsdienste from './pages/Arbeitsdienste';
import ArbeitsdienstNeu from './pages/ArbeitsdienstNeu';
import Ehrungen from './pages/Ehrungen.jsx';
import Beitraege from './pages/Beitraege';
import Finanzen from './pages/Finanzen';
import MeineBankdaten from './pages/MeineBankdaten';
import Haes from './pages/Haes';
import HaesDetail from './pages/HaesDetail';
import Umzuege from './pages/Umzuege';
import Profil from './pages/Profil';
import Suche from './pages/Suche';
import Mehr from './pages/Mehr';

import Datenqualitaet from './pages/Datenqualitaet';
import Kalender from './pages/Kalender';
import Ausschuss from './pages/Ausschuss';
import BusfahrerInfo from './pages/BusfahrerInfo';
import SitzungDetail from './pages/SitzungDetail';
import FamilienDashboard from './pages/FamilienDashboard';
import Vereine from './pages/Vereine';
import Sparten from './pages/Sparten';
import SpartenDashboard from './pages/SpartenDashboard';
import AusfahrtDetail from './pages/AusfahrtDetail';
import AusfahrtNeu from './pages/AusfahrtNeu';
import AusfahrtScanner from './pages/AusfahrtScanner';
import Todos from './pages/Todos';
import Shop from './pages/Shop';
import Inventar from './pages/Inventar';
import Berechtigungen from './pages/Berechtigungen';
import Nachrichten from './pages/Nachrichten';
import MitgliedsantragFormular from './pages/MitgliedsantragFormular';
import VerleihAnfrage from './pages/VerleihAnfrage';
import VerleihUebersicht from './pages/VerleihUebersicht';
import Mitgliedsantraege from './pages/Mitgliedsantraege';
import HaesAbgleich from './pages/HaesAbgleich';
import Dokumente from './pages/Dokumente';
import Aufsichtsliste from './pages/Aufsichtsliste';
import Unterschriftenliste from '@/pages/Unterschriftenliste.jsx';
import FahrplanDruck from '@/pages/FahrplanDruck.jsx';
import OffeneAufsichten from './pages/OffeneAufsichten';
import ErziehungsauftragDruck from './pages/ErziehungsauftragDruck';
import NarrenfahrplanDruck from './pages/NarrenfahrplanDruck';
import Reibung from './pages/Reibung';


const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();
  const location = useLocation();

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-5">
          {/* Logo */}
          <div className="w-16 h-16 rounded-xl bg-primary flex items-center justify-center shadow-xl shadow-primary/30">
            <span className="text-3xl">🎭</span>
          </div>
          {/* Vereinsname */}
          <div className="text-center">
            <p className="font-oswald font-semibold text-foreground text-xl uppercase tracking-widest">Narrenzunft</p>
            <p className="text-primary text-xs font-semibold uppercase tracking-[0.3em] mt-0.5">Frommern</p>
          </div>
          {/* Roter Spinner */}
          <div className="w-8 h-8 border-[3px] border-border border-t-primary rounded-full animate-spin" />
          <p className="text-muted-foreground text-xs tracking-wide">Wird geladen…</p>
        </div>
      </div>
    );
  }

  // Öffentliche Routen, die auch ohne Login erreichbar sein müssen
  const PUBLIC_PREFIXES = ['/mitgliedsantrag', '/verleih', '/busfahrer/'];
  const isPublicRoute = PUBLIC_PREFIXES.some(p => location.pathname.startsWith(p));

  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required' && !isPublicRoute) {
      navigateToLogin();
      return null;
    }
  }

  return (
    <div className="overflow-x-clip">
    <Routes location={location}>
      <Route element={<Layout />}>
        {/* ── Öffentlich (alle authentifizierten User) ── */}
        <Route path="/" element={<Dashboard />} />
        <Route path="/kalender" element={<Kalender />} />
        <Route path="/veranstaltungen" element={<Kalender nur="veranstaltung" />} />
        <Route path="/veranstaltungen/:id" element={<VeranstaltungDetail />} />
        <Route path="/ausfahrten" element={<Kalender nur="ausfahrt" />} />
        <Route path="/ausfahrten/:id" element={<AusfahrtDetail />} />
        <Route path="/ausfahrten/:id/aufsicht" element={<Aufsichtsliste />} />
        <Route path="/ausfahrten/:id/unterschriften" element={<Unterschriftenliste />} />
        <Route path="/fahrplan-druck" element={<FahrplanDruck />} />
        <Route path="/offene-aufsichten" element={<OffeneAufsichten />} />
        <Route path="/erziehungsauftrag/:id" element={<ErziehungsauftragDruck />} />
        <Route path="/narrenfahrplan" element={<NarrenfahrplanDruck />} />
        <Route path="/arbeitsdienste" element={<Arbeitsdienste />} />
        <Route path="/haes" element={<Haes />} />
        <Route path="/haes/:id" element={<HaesDetail />} />
        <Route path="/sparten" element={<Sparten />} />
        <Route path="/sparte/:id" element={<SpartenDashboard />} />
        <Route path="/profil" element={<Profil />} />
        <Route path="/suche" element={<Suche />} />
        <Route path="/mehr" element={<Mehr />} />
        <Route path="/dokumente" element={<Dokumente />} />
        <Route path="/nachrichten" element={<Nachrichten />} />

        {/* ── Mitglieder: Detail frei (Seite prüft selbst), Liste nur für Führung ── */}
        <Route path="/mitglieder" element={
          <Guard roles={ROLLEN_MITGLIEDER}><Mitglieder /></Guard>
        } />
        <Route path="/mitglieder/:id" element={<MitgliedDetail />} />

        {/* ── Nur Führung (Vorstand + Stv. + Spartenleiter + Admin) ── */}
        <Route path="/vorstand" element={
          <Guard roles={ROLLEN_FUEHRUNG}><Dashboard /></Guard>
        } />
        <Route path="/veranstaltungen/neu" element={
          <Guard roles={ROLLEN_FUEHRUNG}><VeranstaltungNeu /></Guard>
        } />
        <Route path="/arbeitsdienste/neu" element={
          <Guard roles={ROLLEN_FUEHRUNG}><ArbeitsdienstNeu /></Guard>
        } />
        <Route path="/ausfahrten/neu" element={
          <Guard roles={ROLLEN_FUEHRUNG}><AusfahrtNeu /></Guard>
        } />
        <Route path="/ausfahrten/:id/scanner" element={
          <Guard roles={ROLLEN_FUEHRUNG}><AusfahrtScanner /></Guard>
        } />

        {/* ── Ausschuss (Rollen + Zusatz-Berechtigung 'ausschuss') ── */}
        <Route path="/shop" element={<Shop />} />
        <Route path="/ausschuss" element={
          <Guard roles={ROLLEN_VORSTAND} zusatz={['ausschuss']}><Ausschuss /></Guard>
        } />
        <Route path="/ausschuss/sitzung/:id" element={
          <Guard roles={ROLLEN_VORSTAND} zusatz={['ausschuss']}><SitzungDetail /></Guard>
        } />

        {/* ── Todos: für alle angemeldeten Nutzer offen — die Seite selbst filtert
             nach Zugewiesenen/Erstellern; Verwalten (Anlegen/Bearbeiten für alle)
             bleibt Führung + Zusatz-Berechtigung 'todos' vorbehalten ── */}
        <Route path="/todos" element={<Todos />} />

        {/* ── Nur Vorstand + Admin ── */}
        <Route path="/ehrungen" element={
          <Guard roles={ROLLEN_VORSTAND}><Ehrungen /></Guard>
        } />
        <Route path="/vereine" element={
          <Guard roles={ROLLEN_VORSTAND}><Vereine /></Guard>
        } />
        <Route path="/datenqualitaet" element={
          <Guard roles={ROLLEN_VORSTAND}><Datenqualitaet /></Guard>
        } />
        <Route path="/berechtigungen" element={
          <Guard roles={ROLLEN_VORSTAND}><Berechtigungen /></Guard>
        } />
        <Route path="/reibung" element={
          <Guard roles={ROLLEN_VORSTAND}><Reibung /></Guard>
        } />
        <Route path="/haes-abgleich" element={
          <Guard roles={ROLLEN_VORSTAND}><HaesAbgleich /></Guard>
        } />
        <Route path="/mitgliedsantraege" element={
          <Guard roles={ROLLEN_VORSTAND}><Mitgliedsantraege /></Guard>
        } />

        {/* ── Finanzen (Vorstand + Kassierer + Admin) ── */}
        <Route path="/beitraege" element={
          <Guard roles={ROLLEN_FINANZEN}><Beitraege /></Guard>
        } />

        <Route path="/finanzen" element={
          <Guard roles={ROLLEN_KASSE}><Finanzen /></Guard>
        } />

        {/* Selbstauskunft: eigenes Bankkonto + SEPA-Mandat (auch für Eltern) */}
        <Route path="/meine-bankdaten" element={<MeineBankdaten />} />

        {/* ── Inventar (Rollen + Zusatz-Berechtigung 'inventar') ── */}
        <Route path="/inventar" element={
          <Guard roles={ROLLEN_VORSTAND} zusatz={['inventar']}><Inventar /></Guard>
        } />

        {/* ── Elternkonto ── */}
        <Route path="/familie" element={
          <FamilienDashboard />
        } />

      </Route>
      <Route path="/mitgliedsantrag" element={<MitgliedsantragFormular />} />
      <Route path="/verleih" element={<VerleihUebersicht />} />
      <Route path="/verleih/:id" element={<VerleihAnfrage />} />
      <Route path="/busfahrer/:token" element={<BusfahrerInfo />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
    </div>
  );
};

/** Push-Klick -> SPA-Navigation. Route kommt im data-Objekt des Pushs. */
function PushNavigator() {
  const navigate = useNavigate();
  useEffect(() => {
    const geheZu = (route) => {
      const ziel = String(route || '/');
      try { navigate(ziel.startsWith('/') ? ziel : '/' + ziel); }
      catch (e) { window.location.assign(ziel); }
    };
    const onCustomEvent = (e) => geheZu(e?.detail);
    const onSwMessage = (e) => { if (e?.data?.nzPushRoute) geheZu(e.data.nzPushRoute); };
    window.addEventListener('nz-push-navigate', onCustomEvent);
    navigator.serviceWorker?.addEventListener?.('message', onSwMessage);
    return () => {
      window.removeEventListener('nz-push-navigate', onCustomEvent);
      navigator.serviceWorker?.removeEventListener?.('message', onSwMessage);
    };
  }, [navigate]);
  return null;
}

function App() {
  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <ConfirmProvider>
          <Router>
            <PushNavigator />
            <AuthenticatedApp />
          </Router>
        </ConfirmProvider>
        <Toaster />
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App
import { Component, lazy, Suspense, useEffect, type ErrorInfo, type ReactNode } from "react";
import { HashRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { ConfirmHost, PageLoader, Toaster, toast } from "./components/ui";
import { startSync } from "./lib/cloud/sync";
import { useSettings } from "./lib/settings";
import { ProjectsPage } from "./pages/ProjectsPage";
import { WelcomePage } from "./pages/WelcomePage";

const ProjectPage = lazy(() => import("./pages/ProjectPage"));
const CapturePage = lazy(() => import("./pages/CapturePage"));
const MediaPage = lazy(() => import("./pages/MediaPage"));
const MapPage = lazy(() => import("./pages/MapPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));

class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-xl">Cette page n'a pas pu s'afficher</h1>
        <p className="my-4 text-muted">Vos photos sont toujours enregistrées. Rechargez l'application pour continuer.</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>Recharger</button>
      </div>
    );
  }
}

function PageFrame() {
  const { pathname } = useLocation();
  // Accolades nécessaires : scrollTo renvoie une promesse dans les navigateurs récents,
  // que React prendrait pour une fonction de nettoyage.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<PageLoader />}>
        <Outlet />
      </Suspense>
    </ErrorBoundary>
  );
}

function Home() {
  return useSettings().welcomed ? <Navigate to="/projets" replace /> : <WelcomePage />;
}

let started = false;

export function App() {
  useEffect(() => {
    if (started) return; // le mode strict de React exécute les effets deux fois
    started = true;
    void startSync().then(({ connected, error }) => {
      if (connected) toast(`${connected} est connecté.`);
      if (error) toast(error, "error");
    });
  }, []);

  return (
    <HashRouter>
      <Routes>
        <Route index element={<Home />} />
        <Route element={<AppShell />}>
          <Route element={<PageFrame />}>
            <Route path="projets" element={<ProjectsPage />} />
            <Route path="projet/:id" element={<ProjectPage />} />
            <Route path="capture/:id?" element={<CapturePage />} />
            <Route path="media/:id" element={<MediaPage />} />
            <Route path="carte" element={<MapPage />} />
            <Route path="reglages" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/projets" replace />} />
          </Route>
        </Route>
      </Routes>
      <Toaster />
      <ConfirmHost />
    </HashRouter>
  );
}

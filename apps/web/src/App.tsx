import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ChatPage } from './pages/ChatPage';
import { DemoPage } from './pages/DemoPage';
import { DevPage } from './pages/DevPage';
import { EncuestaPage } from './pages/EncuestaPage';
import { LandingPage } from './pages/LandingPage';
import { ModelosPage } from './pages/ModelosPage';
import { PartidoPage } from './pages/PartidoPage';
import { PoliticoPage } from './pages/PoliticoPage';
import { PoliticosPage } from './pages/PoliticosPage';
import { ProjectPage, ProjectsPage } from './pages/ProjectsPage';
import { RedesPage } from './pages/RedesPage';
import { SanityCheckPage } from './pages/SanityCheckPage';
import { VozPage } from './pages/VozPage';

function PoliticoRedirect() {
  const { id } = useParams();
  return <Navigate to={`/politicos/${id ?? ''}`} replace />;
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<LandingPage />} />
        <Route path="demo" element={<DemoPage />} />
        <Route path="dev" element={<DevPage />} />
        <Route path="partidos/:code" element={<PartidoPage />} />
        <Route path="politicos" element={<PoliticosPage />} />
        <Route path="politicos/:id" element={<PoliticoPage />} />
        <Route path="politico/:id" element={<PoliticoRedirect />} />
        <Route path="proyectos" element={<ProjectsPage />} />
        <Route path="proyectos/:bulletin" element={<ProjectPage />} />
        <Route path="chat" element={<ChatPage />} />
        <Route path="voz" element={<VozPage />} />
        <Route path="modelos" element={<ModelosPage />} />
        <Route path="redes" element={<RedesPage />} />
        <Route path="encuesta" element={<EncuestaPage />} />
        <Route path="sanity-check" element={<SanityCheckPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

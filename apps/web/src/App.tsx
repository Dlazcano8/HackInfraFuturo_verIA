import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ChatPage } from './pages/ChatPage';
import { DemoPage } from './pages/DemoPage';
import { DevPage } from './pages/DevPage';
import { EncuestaPage } from './pages/EncuestaPage';
import { LandingPage } from './pages/LandingPage';
import { PoliticoPage } from './pages/PoliticoPage';
import { RedesPage } from './pages/RedesPage';
import { SanityCheckPage } from './pages/SanityCheckPage';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<LandingPage />} />
        <Route path="demo" element={<DemoPage />} />
        <Route path="dev" element={<DevPage />} />
        <Route path="politico/:id" element={<PoliticoPage />} />
        <Route path="chat" element={<ChatPage />} />
        <Route path="redes" element={<RedesPage />} />
        <Route path="encuesta" element={<EncuestaPage />} />
        <Route path="sanity-check" element={<SanityCheckPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

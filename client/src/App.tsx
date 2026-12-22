import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { HomePage } from '@/pages/HomePage';
import { HostPage } from '@/pages/HostPage';
import { MonitorPage } from '@/pages/MonitorPage';
import { PlayPage } from '@/pages/PlayPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/host/:roomId" element={<HostPage />} />
        <Route path="/monitor/:roomId" element={<MonitorPage />} />
        <Route path="/play/:roomId" element={<PlayPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { EventShieldProvider } from './hooks/useEventShield';
import { TopBar } from './components/TopBar';
import { RegisterPage } from './pages/RegisterPage';
import { SosFormPage } from './pages/SosFormPage';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ResponderTasksPage } from './pages/ResponderTasksPage';
import { QrPostersPage } from './pages/QrPostersPage';
import { TrackTicketPage } from './pages/TrackTicketPage';

export function App() {
  return (
    <EventShieldProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-slate-50 text-slate-900">
          <TopBar />
          <Routes>
            <Route path="/" element={<Navigate to="/sos?zone=GATE_1" replace />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/sos" element={<SosFormPage />} />
            <Route path="/track" element={<TrackTicketPage />} />
            <Route path="/track/:ticketId" element={<TrackTicketPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/responder" element={<ResponderTasksPage />} />
            <Route path="/posters" element={<QrPostersPage />} />
            <Route path="*" element={<Navigate to="/sos?zone=GATE_1" replace />} />
          </Routes>
        </div>
      </BrowserRouter>
    </EventShieldProvider>
  );
}

export default App;

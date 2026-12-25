import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Header } from './components/layout/Header';
import { TokenModal } from './components/modal/TokenModal';
import { AuthProvider } from './hooks/useAuth';
import { AuthPage } from './pages/AuthPage';
import { CanvasPage } from './pages/CanvasPage';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { canvasApi } from './services/api';
import type { CanvasStatsResponse } from './types/api';

export function AppShell() {
  const [stats, setStats] = useState<CanvasStatsResponse | null>(null);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);

  const refreshStats = useCallback(async () => {
    try {
      const res = await canvasApi.getStats();
      setStats(res);
    } catch {
      // Keep UI functional even if stats briefly fail
    }
  }, []);

  useEffect(() => {
    refreshStats();
  }, [refreshStats]);

  return (
    <div className="min-h-screen notebook-bg flex flex-col">
      <Header stats={stats} onOpenTokenModal={() => setTokenModalOpen(true)} />

      <div className="flex-1">
        <Routes>
          <Route path="/" element={<HomePage stats={stats} />} />
          <Route
            path="/tuval"
            element={
              <CanvasPage
                onStatsRefresh={refreshStats}
                onOpenTokenModal={() => setTokenModalOpen(true)}
              />
            }
          />
          <Route path="/giris" element={<AuthPage mode="login" />} />
          <Route path="/kayit" element={<AuthPage mode="register" />} />
          <Route
            path="/panel"
            element={<DashboardPage onOpenTokenModal={() => setTokenModalOpen(true)} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>

      <TokenModal open={tokenModalOpen} onClose={() => setTokenModalOpen(false)} />
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </AuthProvider>
  );
}

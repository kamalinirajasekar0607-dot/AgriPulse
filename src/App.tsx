import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/ui/AppLayout';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { AgriBotProvider } from './context/AgriBotContext';
import { AppProvider, useApp } from './context/AppContext';
import { LanguageProvider } from './context/LanguageContext';
import { VoiceProvider } from './context/VoiceContext';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AuthPage } from './pages/AuthPage';
import { BuyerDashboardPage } from './pages/BuyerDashboardPage';
import { FarmerDashboardPage } from './pages/FarmerDashboardPage';
import { HomePage } from './pages/HomePage';

const ProtectedAdminRoute: React.FC = () => {
  const { currentUser, isAuthorizedAdmin, isLoading } = useApp();

  if (isLoading) return null;

  if (!currentUser) {
    return <Navigate to="/auth?mode=login" replace />;
  }

  if (!isAuthorizedAdmin) {
    if (currentUser.role === 'buyer') return <Navigate to="/buyer" replace />;
    if (currentUser.role === 'farmer') return <Navigate to="/farmer" replace />;
    return <Navigate to="/" replace />;
  }

  return <AdminDashboardPage />;
};

export const App: React.FC = () => {
  return (
    <LanguageProvider>
      <VoiceProvider>
        <AppProvider>
          <AgriBotProvider>
            <BrowserRouter>
              <AppLayout>
                <ErrorBoundary>
                  <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/auth" element={<AuthPage />} />
                    <Route path="/farmer" element={<FarmerDashboardPage />} />
                    <Route path="/buyer" element={<BuyerDashboardPage />} />
                    <Route path="/admin" element={<ProtectedAdminRoute />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </ErrorBoundary>
              </AppLayout>
            </BrowserRouter>
          </AgriBotProvider>
        </AppProvider>
      </VoiceProvider>
    </LanguageProvider>
  );
};

export default App;

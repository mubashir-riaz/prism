import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { WorkspaceProvider } from './context/WorkspaceContext';
import { ApiKeysPage } from './pages/ApiKeysPage';
import { ComparePage } from './pages/ComparePage';
import { DatasetsPage } from './pages/DatasetsPage';
import { EvalConfigsPage } from './pages/EvalConfigsPage';
import { EvalRunDetailPage } from './pages/EvalRunDetailPage';
import { EvalRunsPage } from './pages/EvalRunsPage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { PricingPage } from './pages/PricingPage';
import { TracesPage } from './pages/TracesPage';

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <ToastProvider>
        <WorkspaceProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/traces" element={<TracesPage />} />
                <Route path="/datasets" element={<DatasetsPage />} />
                <Route path="/eval-configs" element={<EvalConfigsPage />} />
                <Route path="/eval-runs" element={<EvalRunsPage />} />
                <Route path="/eval-runs/:runId" element={<EvalRunDetailPage />} />
                <Route path="/compare" element={<ComparePage />} />
                <Route path="/keys" element={<ApiKeysPage />} />
                <Route path="/pricing" element={<PricingPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </WorkspaceProvider>
      </ToastProvider>
    </ThemeProvider>
  );
};

export default App;

import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ProtectedRoute, RequireManager } from './components/ProtectedRoute';
import { AppLayout } from './components/layout/AppLayout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Inventory } from './pages/Inventory';
import { Orders } from './pages/Orders';
import { Appointments } from './pages/Appointments';
import { Settings } from './pages/Settings';
import { Customers } from './pages/Customers';
import { Team } from './pages/Team';
import { Invoices } from './pages/Invoices';
import { Activity } from './pages/Activity';
// Lazy: pulls in recharts, which would push the main bundle past the PWA precache limit (2 MiB).
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Route */}
          <Route path="/login" element={<Login />} />
          
          {/* Protected Routes */}
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="inventory" element={<Inventory />} />
            <Route path="orders" element={<Orders />} />
            <Route path="invoices" element={<Invoices />} />
            <Route path="appointments" element={<Appointments />} />
            <Route path="customers" element={<Customers />} />
            <Route path="reports" element={<RequireManager><Suspense fallback={null}><Reports /></Suspense></RequireManager>} />
            <Route path="team" element={<RequireManager><Team /></RequireManager>} />
            <Route path="activity" element={<RequireManager><Activity /></RequireManager>} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

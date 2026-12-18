import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { ProtectedRoute } from './components/ProtectedRoute'
import { RootRedirect } from './components/RootRedirect'
import { LoginPage } from './pages/LoginPage'
import { EmployeeHomePage } from './pages/EmployeeHomePage'
import { EmployeeSchedulePage } from './pages/EmployeeSchedulePage'
import { EmployeeHistoryPage } from './pages/EmployeeHistoryPage'
import { AdminHomePage } from './pages/AdminHomePage'
import { AdminSchedulePage } from './pages/AdminSchedulePage'
import { AdminLivePage } from './pages/AdminLivePage'
import { AdminHistoryPage } from './pages/AdminHistoryPage'
import { AdminExportPage } from './pages/AdminExportPage'
import { AdminSettlementPage } from './pages/AdminSettlementPage'
import { AdminRecordsPage } from './pages/AdminRecordsPage'
import { AdminCrewsPage } from './pages/AdminCrewsPage'
import { AdminEmployeesPage } from './pages/AdminEmployeesPage'
import { QrKioskPage } from './pages/QrKioskPage'
import { ADMIN_DESK_ROLES, QR_KIOSK_ROLES } from './lib/roles'
import type { UserRole } from './types/database'

/** Accounts + raw History — Master only (admin must not open). */
const MASTER_ONLY: UserRole[] = ['master']

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/app"
            element={
              <ProtectedRoute role="employee">
                <EmployeeHomePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/schedule"
            element={
              <ProtectedRoute role="employee">
                <EmployeeSchedulePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/history"
            element={
              <ProtectedRoute role="employee">
                <EmployeeHistoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute role={ADMIN_DESK_ROLES}>
                <AdminHomePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/qr"
            element={
              <ProtectedRoute role={QR_KIOSK_ROLES}>
                <QrKioskPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/schedule"
            element={
              <ProtectedRoute role={ADMIN_DESK_ROLES}>
                <AdminSchedulePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/live"
            element={
              <ProtectedRoute role={ADMIN_DESK_ROLES}>
                <AdminLivePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/history"
            element={
              <ProtectedRoute role={MASTER_ONLY}>
                <AdminHistoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/export"
            element={
              <ProtectedRoute role={ADMIN_DESK_ROLES}>
                <AdminExportPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/settlement"
            element={
              <ProtectedRoute role={ADMIN_DESK_ROLES}>
                <AdminSettlementPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/records"
            element={
              <ProtectedRoute role={MASTER_ONLY}>
                <AdminRecordsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/crews"
            element={
              <ProtectedRoute role={ADMIN_DESK_ROLES}>
                <AdminCrewsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/employees"
            element={
              <ProtectedRoute role={MASTER_ONLY}>
                <AdminEmployeesPage />
              </ProtectedRoute>
            }
          />
          <Route path="/" element={<RootRedirect />} />
          <Route path="*" element={<RootRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

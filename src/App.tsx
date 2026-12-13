import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { ProtectedRoute } from './components/ProtectedRoute'
import { RootRedirect } from './components/RootRedirect'
import { LoginPage } from './pages/LoginPage'
import { EmployeeHomePage } from './pages/EmployeeHomePage'
import { EmployeeSchedulePage } from './pages/EmployeeSchedulePage'
import { AdminHomePage } from './pages/AdminHomePage'
import { AdminSchedulePage } from './pages/AdminSchedulePage'
import { AdminLivePage } from './pages/AdminLivePage'
import { AdminHistoryPage } from './pages/AdminHistoryPage'
import { AdminExportPage } from './pages/AdminExportPage'
import { AdminCrewsPage } from './pages/AdminCrewsPage'
import { AdminEmployeesPage } from './pages/AdminEmployeesPage'
import { QrKioskPage } from './pages/QrKioskPage'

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
            path="/admin"
            element={
              <ProtectedRoute role="admin">
                <AdminHomePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/qr"
            element={
              <ProtectedRoute role={['admin', 'kiosk']}>
                <QrKioskPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/schedule"
            element={
              <ProtectedRoute role="admin">
                <AdminSchedulePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/live"
            element={
              <ProtectedRoute role="admin">
                <AdminLivePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/history"
            element={
              <ProtectedRoute role="admin">
                <AdminHistoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/export"
            element={
              <ProtectedRoute role="admin">
                <AdminExportPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/crews"
            element={
              <ProtectedRoute role="admin">
                <AdminCrewsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/employees"
            element={
              <ProtectedRoute role="admin">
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

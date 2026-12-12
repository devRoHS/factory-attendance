import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { ProtectedRoute } from './components/ProtectedRoute'
import { LoginPage } from './pages/LoginPage'
import { EmployeeHomePage } from './pages/EmployeeHomePage'
import { EmployeeSchedulePage } from './pages/EmployeeSchedulePage'
import { AdminHomePage } from './pages/AdminHomePage'
import { AdminSchedulePage } from './pages/AdminSchedulePage'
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
              <ProtectedRoute role="admin">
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
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

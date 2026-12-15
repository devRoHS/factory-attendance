import { Navigate } from 'react-router-dom'

/** Legacy `/admin` link-list home — always land on live status first. */
export function AdminHomePage() {
  return <Navigate to="/admin/live" replace />
}

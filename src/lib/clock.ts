import { supabase } from './supabase'
import type {
  AttendanceEvent,
  AttendanceEventType,
  ClockResult,
  MintQrResult,
  Site,
} from '../types/database'

function rpcErrorMessage(error: { message: string; code?: string }): string {
  const msg = error.message || 'Request failed'
  // Surface Postgres RAISE messages cleanly from PostgREST.
  if (/invalid or expired token/i.test(msg)) return 'Invalid or expired QR token.'
  if (/already clocked/i.test(msg)) return 'You already clocked that action recently. Wait a moment and try again.'
  if (/not authorized/i.test(msg)) return 'Not authorized.'
  if (/site not found/i.test(msg)) return 'Site not found or inactive.'
  if (/ttl must be/i.test(msg)) return 'TTL must be between 30 and 3600 seconds.'
  return msg
}

export async function listActiveSites(): Promise<{ data: Site[]; error: string | null }> {
  const { data, error } = await supabase
    .from('sites')
    .select('id, name, latitude, longitude, radius_m, is_active')
    .eq('is_active', true)
    .order('name')

  if (error) return { data: [], error: error.message }
  return { data: (data ?? []) as Site[], error: null }
}

export async function mintQrToken(
  siteId: string,
  ttlSeconds = 180,
): Promise<{ data: MintQrResult | null; error: string | null }> {
  const { data, error } = await supabase.rpc('mint_qr_token', {
    p_site_id: siteId,
    p_ttl_seconds: ttlSeconds,
  })

  if (error) return { data: null, error: rpcErrorMessage(error) }
  return { data: data as MintQrResult, error: null }
}

export async function clockWithQr(
  rawToken: string,
  eventType: AttendanceEventType,
): Promise<{ data: ClockResult | null; error: string | null }> {
  const { data, error } = await supabase.rpc('clock_with_qr', {
    p_raw_token: rawToken.trim(),
    p_event_type: eventType,
  })

  if (error) return { data: null, error: rpcErrorMessage(error) }
  return { data: data as ClockResult, error: null }
}

export async function listMyRecentEvents(
  limit = 10,
): Promise<{ data: AttendanceEvent[]; error: string | null }> {
  const { data, error } = await supabase
    .from('attendance_events')
    .select(
      'id, employee_id, site_id, event_type, recorded_at, method, qr_token_id, user_agent, admin_note, created_at, sites(name)',
    )
    .order('recorded_at', { ascending: false })
    .limit(limit)

  if (error) return { data: [], error: error.message }

  type EventRow = {
    id: string
    employee_id: string
    site_id: string
    event_type: AttendanceEvent['event_type']
    recorded_at: string
    method: AttendanceEvent['method']
    qr_token_id: string | null
    user_agent: string | null
    admin_note: string | null
    created_at: string
    sites: { name: string } | { name: string }[] | null
  }

  const rows = ((data ?? []) as unknown as EventRow[]).map((r) => {
    const siteEmbed = Array.isArray(r.sites) ? r.sites[0] : r.sites
    return {
      id: r.id,
      employee_id: r.employee_id,
      site_id: r.site_id,
      event_type: r.event_type,
      recorded_at: r.recorded_at,
      method: r.method,
      qr_token_id: r.qr_token_id,
      user_agent: r.user_agent,
      admin_note: r.admin_note,
      created_at: r.created_at,
      site_name: siteEmbed?.name,
    } satisfies AttendanceEvent
  })

  return { data: rows, error: null }
}

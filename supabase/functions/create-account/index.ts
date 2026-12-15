/**
 * Account provisioning (employee | admin). Caller must be an active **master**
 * (UI Accounts tab is Master-only). Admin JWT is also accepted at the API
 * layer for compatibility with older desk builds.
 *
 * IMPORTANT: After changing this file you MUST redeploy — Cloudflare Pages
 * does NOT ship Edge Functions. A stale deploy still checks role === 'admin'
 * and returns "Admin only", which rejects Master.
 *
 *   supabase functions deploy create-account --project-ref <YOUR_REF>
 *
 * Browser calls this with the signed-in JWT (supabase.functions.invoke).
 * Service role stays on the Edge Function — never shipped to Vite.
 *
 * Does not create `master` or `kiosk` from the UI (promote master via SQL;
 * kiosk stays Dashboard-only). Accepts locale KR | EN on profiles.
 *
 * Secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const APP_TIMEZONE = 'America/Chicago'
const ALLOWED_ROLES = new Set(['employee', 'admin'])
const ALLOWED_LOCALES = new Set(['KR', 'EN'])
/** Loose email shape for Auth; admin chooses the full value. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
}

type CreateBody = {
  full_name?: unknown
  email?: unknown
  password?: unknown
  role?: unknown
  locale?: unknown
  crew_id?: unknown
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function chicagoTodayYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function asNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`${label} is required.`)
  const trimmed = value.trim()
  if (!trimmed) throw new Error(`${label} is required.`)
  return trimmed
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      console.error('[create-account] missing SUPABASE_* env secrets')
      return jsonResponse(
        {
          error:
            'Edge Function misconfigured: set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY secrets.',
        },
        500,
      )
    }

    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Missing authorization' }, 401)
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const {
      data: { user: caller },
      error: callerError,
    } = await callerClient.auth.getUser()
    if (callerError || !caller) {
      return jsonResponse({ error: 'Unauthorized' }, 401)
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: callerProfile, error: profileError } = await adminClient
      .from('profiles')
      .select('role, is_active')
      .eq('id', caller.id)
      .maybeSingle()

    if (profileError) {
      console.error('[create-account] caller profile', profileError.message)
      return jsonResponse({ error: 'Failed to verify caller' }, 500)
    }

    // Master is required for product (Accounts UI). Also allow admin so a
    // stale "Admin only" deploy is replaced by a build that never rejects Master.
    const callerRole =
      typeof callerProfile?.role === 'string' ? callerProfile.role : ''
    const canCreate =
      callerProfile?.is_active === true &&
      (callerRole === 'master' || callerRole === 'admin')
    if (!canCreate) {
      return jsonResponse(
        {
          error:
            'Master (or admin) only. If you are Master and still see "Admin only", redeploy this Edge Function.',
        },
        403,
      )
    }

    let body: CreateBody
    try {
      body = (await req.json()) as CreateBody
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400)
    }

    const fullName = asNonEmptyString(body.full_name, 'Display name')
    const emailRaw = asNonEmptyString(body.email, 'Email')
    const password = asNonEmptyString(body.password, 'Temporary password')
    const roleRaw =
      typeof body.role === 'string' ? body.role.trim().toLowerCase() : ''

    if (!ALLOWED_ROLES.has(roleRaw)) {
      return jsonResponse(
        {
          error:
            'Role must be employee or admin. Kiosk accounts are created in the Supabase Dashboard.',
        },
        400,
      )
    }
    const role = roleRaw as 'employee' | 'admin'

    const localeRaw =
      typeof body.locale === 'string' ? body.locale.trim().toUpperCase() : 'KR'
    if (!ALLOWED_LOCALES.has(localeRaw)) {
      return jsonResponse(
        { error: 'Locale must be KR or EN.' },
        400,
      )
    }
    const locale = localeRaw as 'KR' | 'EN'

    const email = emailRaw.toLowerCase()
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      return jsonResponse(
        {
          error:
            'Enter a full email address (must include @), e.g. name@example.com.',
        },
        400,
      )
    }
    if (password.length < 6) {
      return jsonResponse(
        { error: 'Temporary password must be at least 6 characters.' },
        400,
      )
    }

    let crewId: string | null = null
    if (role === 'employee' && body.crew_id != null && body.crew_id !== '') {
      if (typeof body.crew_id !== 'string') {
        return jsonResponse({ error: 'Invalid crew_id' }, 400)
      }
      crewId = body.crew_id.trim()
      const { data: crew, error: crewError } = await adminClient
        .from('crews')
        .select('id, is_active')
        .eq('id', crewId)
        .maybeSingle()
      if (crewError) {
        return jsonResponse({ error: crewError.message }, 500)
      }
      if (!crew || crew.is_active !== true) {
        return jsonResponse({ error: 'Crew not found or inactive' }, 400)
      }
    }

    if (role === 'admin' && body.crew_id != null && body.crew_id !== '') {
      return jsonResponse(
        { error: 'Crew assignment is only for employee accounts.' },
        400,
      )
    }

    const { data: created, error: createError } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          role,
          locale,
        },
      })

    if (createError || !created.user) {
      const message = createError?.message ?? 'Failed to create auth user'
      const status = /already|registered|exists/i.test(message) ? 409 : 400
      return jsonResponse({ error: message }, status)
    }

    const userId = created.user.id

    const { error: upsertError } = await adminClient.from('profiles').upsert(
      {
        id: userId,
        full_name: fullName,
        role,
        locale,
        is_active: true,
      },
      { onConflict: 'id' },
    )
    if (upsertError) {
      console.error('[create-account] profile upsert', upsertError.message)
      return jsonResponse(
        {
          error: `Auth user created but profile failed: ${upsertError.message}`,
          user_id: userId,
          email,
        },
        500,
      )
    }

    const { error: forceRoleError } = await adminClient
      .from('profiles')
      .update({
        full_name: fullName,
        role,
        locale,
        is_active: true,
      })
      .eq('id', userId)
    if (forceRoleError) {
      console.error('[create-account] force role', forceRoleError.message)
    }

    let crewName: string | null = null
    if (role === 'employee' && crewId) {
      const asOf = chicagoTodayYmd()
      const { error: membershipError } = await adminClient
        .from('crew_memberships')
        .insert({
          crew_id: crewId,
          employee_id: userId,
          valid_from: asOf,
          valid_to: null,
        })
      if (membershipError) {
        console.error('[create-account] membership', membershipError.message)
        return jsonResponse(
          {
            error: `Account created but crew assign failed: ${membershipError.message}. Assign on /admin/crews.`,
            user_id: userId,
            email,
            temporary_password: password,
            role,
            locale,
          },
          500,
        )
      }
      const { data: crewRow } = await adminClient
        .from('crews')
        .select('name')
        .eq('id', crewId)
        .maybeSingle()
      crewName = crewRow?.name ?? null
    }

    return jsonResponse({
      user_id: userId,
      full_name: fullName,
      email,
      temporary_password: password,
      crew_id: crewId,
      crew_name: crewName,
      role,
      locale,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected error'
    console.error('[create-account]', message)
    return jsonResponse({ error: message }, 400)
  }
})

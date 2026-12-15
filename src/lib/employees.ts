import { supabase } from './supabase'
import { listActiveCrews } from './schedule'
import type { ProfileLocale, UserRole } from '../types/database'

export type ProvisionableRole = Extract<UserRole, 'employee' | 'admin'>
/** Directory may include master (promoted via SQL); UI create is employee|admin only. */
export type DirectoryRole = Extract<UserRole, 'employee' | 'admin' | 'master'>

export interface StaffDirectoryRow {
  id: string
  full_name: string
  email: string
  role: DirectoryRole
  is_active: boolean
  locale: ProfileLocale
  crew_id: string | null
  crew_name: string | null
}

export interface CreateAccountInput {
  fullName: string
  email: string
  password: string
  role: ProvisionableRole
  /** KR or EN — persisted on profiles.locale. */
  locale: ProfileLocale
  crewId?: string | null
}

export interface CreateAccountResult {
  user_id: string
  full_name: string
  email: string
  temporary_password: string
  crew_id: string | null
  crew_name: string | null
  role: ProvisionableRole
  locale: ProfileLocale
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Stale hosted `create-account` (pre-master) returns "Admin only" and rejects
 * Master. Point operators at a redeploy instead of a silent role mismatch.
 */
function explainCreateAccountError(message: string): string {
  if (/admin only/i.test(message)) {
    return (
      'Stale create-account Edge Function (still Admin-only). ' +
      'Redeploy from the latest repo: ' +
      'supabase functions deploy create-account --project-ref <YOUR_REF>. ' +
      'Master is allowed after that deploy.'
    )
  }
  return message
}

export function validateAccountEmail(raw: string): string | null {
  const email = raw.trim()
  if (!email) return 'Email is required.'
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return 'Enter a full email address (must include @).'
  }
  return null
}

export async function listStaffDirectory(): Promise<{
  data: StaffDirectoryRow[]
  error: string | null
}> {
  const { data, error } = await supabase.rpc('list_staff_directory')
  if (error) return { data: [], error: error.message }

  const rows = (data ?? []) as Array<StaffDirectoryRow & { locale?: string | null }>
  return {
    data: rows.map((row) => ({
      ...row,
      locale: row.locale === 'EN' ? 'EN' : 'KR',
    })),
    error: null,
  }
}

export async function listCrewOptions(): Promise<{
  data: { id: string; name: string }[]
  error: string | null
}> {
  const { data, error } = await listActiveCrews()
  if (error) return { data: [], error }
  return {
    data: data.map((c) => ({ id: c.id, name: c.name })),
    error: null,
  }
}

/**
 * Calls the create-account Edge Function with the signed-in master JWT.
 * Service role never leaves the function.
 */
export async function createStaffAccount(
  input: CreateAccountInput,
): Promise<{ data: CreateAccountResult | null; error: string | null }> {
  const fullName = input.fullName.trim()
  if (!fullName) return { data: null, error: 'Display name is required.' }

  if (input.role !== 'employee' && input.role !== 'admin') {
    return { data: null, error: 'Role must be employee or admin.' }
  }

  if (input.locale !== 'KR' && input.locale !== 'EN') {
    return { data: null, error: 'Locale must be KR or EN.' }
  }

  const emailError = validateAccountEmail(input.email)
  if (emailError) return { data: null, error: emailError }

  const password = input.password
  if (!password || password.length < 6) {
    return {
      data: null,
      error: 'Temporary password must be at least 6 characters.',
    }
  }

  const body: Record<string, string> = {
    full_name: fullName,
    email: input.email.trim(),
    password,
    role: input.role,
    locale: input.locale,
  }
  if (input.role === 'employee' && input.crewId) {
    body.crew_id = input.crewId
  }

  const { data, error } = await supabase.functions.invoke('create-account', {
    body,
  })

  if (error) {
    const ctx = error as { context?: Response; message?: string }
    if (ctx.context) {
      try {
        const payload = (await ctx.context.json()) as { error?: string }
        if (payload?.error) {
          return { data: null, error: explainCreateAccountError(payload.error) }
        }
      } catch {
        // fall through
      }
    }
    return {
      data: null,
      error: explainCreateAccountError(
        error.message ||
          'Edge Function create-account failed. Deploy it and set secrets (see README).',
      ),
    }
  }

  const payload = data as CreateAccountResult & { error?: string }
  if (payload?.error) {
    return { data: null, error: explainCreateAccountError(payload.error) }
  }
  if (!payload?.user_id || !payload.email || !payload.role) {
    return { data: null, error: 'Unexpected response from create-account.' }
  }

  return {
    data: {
      ...payload,
      locale: payload.locale === 'EN' ? 'EN' : 'KR',
    },
    error: null,
  }
}

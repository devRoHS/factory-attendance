-- Factory Attendance — kiosk-only role
-- Entrance phone account: mint/rotate QR only; no attendance history, schedule,
-- export, or user management.
-- Paste into Supabase SQL Editor after Phase 1–3 migrations (idempotent-ish).

-- ---------------------------------------------------------------------------
-- 1. Extend user_role enum with 'kiosk'
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname = 'user_role'
      and e.enumlabel = 'kiosk'
  ) then
    alter type public.user_role add value 'kiosk';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 2. Role helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_kiosk()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'kiosk'
      and p.is_active = true
  );
$$;

create or replace function public.is_admin_or_kiosk()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role in ('admin', 'kiosk')
      and p.is_active = true
  );
$$;

revoke all on function public.is_kiosk() from public;
revoke all on function public.is_admin_or_kiosk() from public;
grant execute on function public.is_kiosk() to authenticated;
grant execute on function public.is_admin_or_kiosk() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. RLS — kiosk may read active sites (for mint picker); not crews / etc.
-- ---------------------------------------------------------------------------
drop policy if exists "crews_select_active_users" on public.crews;
create policy "crews_select_employee_or_admin"
  on public.crews for select
  to authenticated
  using (public.is_active_user() and not public.is_kiosk());

-- Sites: keep active-user read of active sites (kiosk needs this for mint).
-- Write remains admin-only via sites_write_admin.

-- qr_tokens: remain admin-only for direct table access.
-- Mint goes through SECURITY DEFINER mint_qr_token (updated below).

-- Tighten attendance insert so a kiosk account cannot invent own QR punches.
drop policy if exists "attendance_events_insert_own_or_admin"
  on public.attendance_events;
create policy "attendance_events_insert_own_or_admin"
  on public.attendance_events for insert
  to authenticated
  with check (
    public.is_admin()
    or (
      employee_id = auth.uid()
      and method = 'qr'
      and public.is_active_user()
      and not public.is_kiosk()
    )
  );

-- ---------------------------------------------------------------------------
-- 4. mint_qr_token — allow admin OR kiosk
-- ---------------------------------------------------------------------------
create or replace function public.mint_qr_token(
  p_site_id uuid,
  p_ttl_seconds integer default 180
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ttl integer;
  v_raw text;
  v_hash text;
  v_from timestamptz;
  v_to timestamptz;
  v_id uuid;
  v_site_name text;
begin
  if auth.uid() is null or not public.is_admin_or_kiosk() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_ttl_seconds is null or p_ttl_seconds < 30 or p_ttl_seconds > 3600 then
    raise exception 'ttl must be between 30 and 3600 seconds' using errcode = '22023';
  end if;
  v_ttl := p_ttl_seconds;

  select s.name into v_site_name
  from public.sites s
  where s.id = p_site_id and s.is_active = true;

  if v_site_name is null then
    raise exception 'site not found or inactive' using errcode = 'P0002';
  end if;

  -- Rotate: expire any tokens still valid for this site.
  update public.qr_tokens
  set valid_to = now()
  where site_id = p_site_id
    and valid_to > now();

  v_raw := encode(gen_random_bytes(24), 'hex');
  v_hash := public.hash_qr_token(v_raw);
  v_from := now();
  v_to := v_from + make_interval(secs => v_ttl);

  insert into public.qr_tokens (site_id, token_hash, valid_from, valid_to, created_by)
  values (p_site_id, v_hash, v_from, v_to, auth.uid())
  returning id into v_id;

  return jsonb_build_object(
    'token_id', v_id,
    'site_id', p_site_id,
    'site_name', v_site_name,
    'raw_token', v_raw,
    'valid_from', v_from,
    'valid_to', v_to,
    'ttl_seconds', v_ttl
  );
end;
$$;

revoke all on function public.mint_qr_token(uuid, integer) from public;
grant execute on function public.mint_qr_token(uuid, integer) to authenticated;

comment on function public.mint_qr_token(uuid, integer) is
  'Admin or kiosk: rotate short-TTL QR token for a site; returns raw_token once.';

-- ---------------------------------------------------------------------------
-- 5. clock_with_qr — block kiosk accounts (display device must not punch)
-- ---------------------------------------------------------------------------
create or replace function public.clock_with_qr(
  p_raw_token text,
  p_event_type public.attendance_event_type
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_token public.qr_tokens%rowtype;
  v_site_name text;
  v_last public.attendance_events%rowtype;
  v_event public.attendance_events%rowtype;
  v_ua text;
begin
  if auth.uid() is null or not public.is_active_user() or public.is_kiosk() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_raw_token is null or length(trim(p_raw_token)) < 16 then
    raise exception 'invalid or expired token' using errcode = 'P0001';
  end if;

  if p_event_type is null then
    raise exception 'event_type required' using errcode = '22023';
  end if;

  v_hash := public.hash_qr_token(p_raw_token);

  select t.* into v_token
  from public.qr_tokens t
  where t.token_hash = v_hash
    and t.valid_from <= now()
    and t.valid_to > now()
  limit 1;

  if v_token.id is null then
    raise exception 'invalid or expired token' using errcode = 'P0001';
  end if;

  select s.name into v_site_name
  from public.sites s
  where s.id = v_token.site_id and s.is_active = true;

  if v_site_name is null then
    raise exception 'site not found or inactive' using errcode = 'P0002';
  end if;

  select e.* into v_last
  from public.attendance_events e
  where e.employee_id = auth.uid()
    and e.event_type = p_event_type
    and e.recorded_at > now() - interval '2 minutes'
  order by e.recorded_at desc
  limit 1;

  if v_last.id is not null then
    raise exception 'already clocked % recently', p_event_type using errcode = 'P0003';
  end if;

  begin
    v_ua := current_setting('request.headers', true)::json->>'user-agent';
  exception when others then
    v_ua := null;
  end;

  insert into public.attendance_events (
    employee_id,
    site_id,
    event_type,
    recorded_at,
    method,
    qr_token_id,
    user_agent
  )
  values (
    auth.uid(),
    v_token.site_id,
    p_event_type,
    now(),
    'qr',
    v_token.id,
    left(v_ua, 512)
  )
  returning * into v_event;

  return jsonb_build_object(
    'event_id', v_event.id,
    'employee_id', v_event.employee_id,
    'site_id', v_event.site_id,
    'site_name', v_site_name,
    'event_type', v_event.event_type,
    'recorded_at', v_event.recorded_at,
    'method', v_event.method,
    'qr_token_id', v_event.qr_token_id
  );
end;
$$;

revoke all on function public.clock_with_qr(text, public.attendance_event_type) from public;
grant execute on function public.clock_with_qr(text, public.attendance_event_type) to authenticated;

comment on function public.clock_with_qr(text, public.attendance_event_type) is
  'Active employee/admin: validate raw QR via hash compare and insert attendance_events. Kiosk role denied.';

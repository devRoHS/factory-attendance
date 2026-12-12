-- Factory Attendance Phase 2 — QR mint + clock RPCs
-- Raw token secrets never leave SECURITY DEFINER functions except once at mint.
-- Employees never SELECT qr_tokens (RLS admin-only); validation is hash-compare only.

-- ---------------------------------------------------------------------------
-- Hash helper (sha256 hex). Used only inside definer functions.
-- ---------------------------------------------------------------------------
create or replace function public.hash_qr_token(p_raw_token text)
returns text
language sql
immutable
strict
set search_path = public, extensions
as $$
  select encode(digest(convert_to(trim(p_raw_token), 'UTF8'), 'sha256'), 'hex');
$$;

revoke all on function public.hash_qr_token(text) from public;
-- Not granted to authenticated/anon — internal only.

-- ---------------------------------------------------------------------------
-- mint_qr_token — admin rotates a short-TTL token for a site.
-- Returns the plaintext token ONCE for kiosk/display/testing.
-- Prior still-valid tokens for that site are expired (rotation).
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
  if auth.uid() is null or not public.is_admin() then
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

  -- URL-safe-ish raw secret (48 hex chars). Never stored in plaintext.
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

-- ---------------------------------------------------------------------------
-- clock_with_qr — employee (or admin) clocks in/out with a raw QR token.
-- Hash-compares against qr_tokens; inserts attendance_events.
-- Dedup: same event_type within 2 minutes is rejected.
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
  if auth.uid() is null or not public.is_active_user() then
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

  -- Dedup same event_type within 2 minutes for this employee.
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

comment on function public.mint_qr_token(uuid, integer) is
  'Admin-only: rotate short-TTL QR token for a site; returns raw_token once.';
comment on function public.clock_with_qr(text, public.attendance_event_type) is
  'Authenticated active user: validate raw QR via hash compare and insert attendance_events.';

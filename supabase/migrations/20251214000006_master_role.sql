-- Factory Attendance — master role (full write) vs admin (read-only desk)
-- master: schedule/crew/account/QR mint writes (everything former admin write)
-- admin: view schedule, crews, directory, live/history/export; no writes
-- employee / kiosk: unchanged intent
-- Paste into Supabase SQL Editor after prior migrations (idempotent-ish).

-- ---------------------------------------------------------------------------
-- 1. Extend user_role enum with 'master'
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
      and e.enumlabel = 'master'
  ) then
    alter type public.user_role add value 'master';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 2. Role helpers
--    is_admin()  → desk access (admin OR master) — used for SELECT / read RPCs
--    is_master() → write privilege (master only)
--    is_master_or_kiosk() → QR mint
--    is_admin_or_kiosk()  → includes master (legacy name; mint uses master|kiosk)
-- ---------------------------------------------------------------------------
create or replace function public.is_master()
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
      and p.role = 'master'
      and p.is_active = true
  );
$$;

create or replace function public.is_admin()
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
      and p.role in ('admin', 'master')
      and p.is_active = true
  );
$$;

create or replace function public.is_master_or_kiosk()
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
      and p.role in ('master', 'kiosk')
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
      and p.role in ('admin', 'master', 'kiosk')
      and p.is_active = true
  );
$$;

revoke all on function public.is_master() from public;
revoke all on function public.is_master_or_kiosk() from public;
revoke all on function public.is_admin() from public;
revoke all on function public.is_admin_or_kiosk() from public;
grant execute on function public.is_master() to authenticated;
grant execute on function public.is_master_or_kiosk() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_admin_or_kiosk() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. RLS — writes require master; reads keep is_admin() (admin + master)
-- ---------------------------------------------------------------------------

-- profiles
drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_master"
  on public.profiles for update
  to authenticated
  using (public.is_master())
  with check (public.is_master());

drop policy if exists "profiles_insert_admin" on public.profiles;
create policy "profiles_insert_master"
  on public.profiles for insert
  to authenticated
  with check (public.is_master());

drop policy if exists "profiles_delete_admin" on public.profiles;
create policy "profiles_delete_master"
  on public.profiles for delete
  to authenticated
  using (public.is_master());

-- crews
drop policy if exists "crews_write_admin" on public.crews;
create policy "crews_write_master"
  on public.crews for all
  to authenticated
  using (public.is_master())
  with check (public.is_master());

-- crew_memberships
drop policy if exists "crew_memberships_write_admin" on public.crew_memberships;
create policy "crew_memberships_write_master"
  on public.crew_memberships for all
  to authenticated
  using (public.is_master())
  with check (public.is_master());

-- sites
drop policy if exists "sites_write_admin" on public.sites;
create policy "sites_write_master"
  on public.sites for all
  to authenticated
  using (public.is_master())
  with check (public.is_master());

-- qr_tokens — direct table access master-only (mint RPC allows master|kiosk)
drop policy if exists "qr_tokens_admin_only" on public.qr_tokens;
create policy "qr_tokens_master_only"
  on public.qr_tokens for all
  to authenticated
  using (public.is_master())
  with check (public.is_master());

-- shift_assignments
drop policy if exists "shift_assignments_write_admin" on public.shift_assignments;
create policy "shift_assignments_write_master"
  on public.shift_assignments for all
  to authenticated
  using (public.is_master())
  with check (public.is_master());

-- attendance_events
drop policy if exists "attendance_events_insert_own_or_admin"
  on public.attendance_events;
create policy "attendance_events_insert_own_or_master"
  on public.attendance_events for insert
  to authenticated
  with check (
    public.is_master()
    or (
      employee_id = auth.uid()
      and method = 'qr'
      and public.is_active_user()
      and not public.is_kiosk()
    )
  );

drop policy if exists "attendance_events_update_admin" on public.attendance_events;
create policy "attendance_events_update_master"
  on public.attendance_events for update
  to authenticated
  using (public.is_master())
  with check (public.is_master());

drop policy if exists "attendance_events_delete_admin" on public.attendance_events;
create policy "attendance_events_delete_master"
  on public.attendance_events for delete
  to authenticated
  using (public.is_master());

-- ---------------------------------------------------------------------------
-- 4. mint_qr_token — master OR kiosk (admin view-only; cannot mint)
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
  if auth.uid() is null or not public.is_master_or_kiosk() then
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
  'Master or kiosk: rotate short-TTL QR token for a site; returns raw_token once. Admin cannot mint.';

-- ---------------------------------------------------------------------------
-- 5. list_staff_directory — admin + master may view; include master rows
-- ---------------------------------------------------------------------------
create or replace function public.list_staff_directory()
returns table (
  id uuid,
  full_name text,
  email text,
  role public.user_role,
  is_active boolean,
  crew_id uuid,
  crew_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  today_ct date := (timezone('America/Chicago', now()))::date;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.full_name,
    coalesce(u.email, '') as email,
    p.role,
    p.is_active,
    case when p.role = 'employee'::public.user_role then cm.crew_id else null end as crew_id,
    case when p.role = 'employee'::public.user_role then c.name else null end as crew_name
  from public.profiles p
  join auth.users u on u.id = p.id
  left join lateral (
    select m.crew_id
    from public.crew_memberships m
    where m.employee_id = p.id
      and m.valid_from <= today_ct
      and (m.valid_to is null or m.valid_to >= today_ct)
    order by m.valid_from desc
    limit 1
  ) cm on true
  left join public.crews c on c.id = cm.crew_id
  where p.role in (
    'employee'::public.user_role,
    'admin'::public.user_role,
    'master'::public.user_role
  )
  order by
    case p.role
      when 'master' then 0
      when 'admin' then 1
      else 2
    end,
    p.full_name;
end;
$$;

comment on function public.list_staff_directory() is
  'Admin/master staff list (employee + admin + master) with Auth email and today’s crew for employees.';

revoke all on function public.list_staff_directory() from public;
grant execute on function public.list_staff_directory() to authenticated;

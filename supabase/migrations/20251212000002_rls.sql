-- Factory Attendance Phase 1 — Row Level Security
-- Employees: own profile / attendance / own crew schedule.
-- Admins: full manage. Employees never read raw QR token hashes.

-- ---------------------------------------------------------------------------
-- Role helpers (security definer to avoid recursive RLS on profiles)
-- ---------------------------------------------------------------------------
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
      and p.role = 'admin'
      and p.is_active = true
  );
$$;

create or replace function public.is_active_user()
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
      and p.is_active = true
  );
$$;

create or replace function public.current_crew_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select cm.crew_id
  from public.crew_memberships cm
  where cm.employee_id = auth.uid()
    and cm.valid_from <= (timezone('America/Chicago', now()))::date
    and (cm.valid_to is null or cm.valid_to >= (timezone('America/Chicago', now()))::date);
$$;

revoke all on function public.is_admin() from public;
revoke all on function public.is_active_user() from public;
revoke all on function public.current_crew_ids() from public;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.current_crew_ids() to authenticated;

-- ---------------------------------------------------------------------------
-- Enable RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.crews enable row level security;
alter table public.crew_memberships enable row level security;
alter table public.sites enable row level security;
alter table public.qr_tokens enable row level security;
alter table public.shift_assignments enable row level security;
alter table public.attendance_events enable row level security;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

-- Employees read-only on profiles in Phase 1; admins manage all fields.
create policy "profiles_update_admin"
  on public.profiles for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "profiles_insert_admin"
  on public.profiles for insert
  to authenticated
  with check (public.is_admin());

create policy "profiles_delete_admin"
  on public.profiles for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- crews
-- ---------------------------------------------------------------------------
create policy "crews_select_active_users"
  on public.crews for select
  to authenticated
  using (public.is_active_user());

create policy "crews_write_admin"
  on public.crews for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- crew_memberships
-- ---------------------------------------------------------------------------
create policy "crew_memberships_select_own_or_admin"
  on public.crew_memberships for select
  to authenticated
  using (employee_id = auth.uid() or public.is_admin());

create policy "crew_memberships_write_admin"
  on public.crew_memberships for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- sites (active users can read active sites; admin manages)
-- ---------------------------------------------------------------------------
create policy "sites_select_active_users"
  on public.sites for select
  to authenticated
  using (public.is_active_user() and (is_active = true or public.is_admin()));

create policy "sites_write_admin"
  on public.sites for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- qr_tokens — admin only (employees never read token hashes)
-- ---------------------------------------------------------------------------
create policy "qr_tokens_admin_only"
  on public.qr_tokens for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- shift_assignments — own crew(s) or admin
-- ---------------------------------------------------------------------------
create policy "shift_assignments_select_own_crew_or_admin"
  on public.shift_assignments for select
  to authenticated
  using (
    public.is_admin()
    or crew_id in (select public.current_crew_ids())
  );

create policy "shift_assignments_write_admin"
  on public.shift_assignments for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- attendance_events — own rows or admin
-- ---------------------------------------------------------------------------
create policy "attendance_events_select_own_or_admin"
  on public.attendance_events for select
  to authenticated
  using (employee_id = auth.uid() or public.is_admin());

-- Employees may insert their own QR clock events (scan flow Phase 2).
create policy "attendance_events_insert_own_or_admin"
  on public.attendance_events for insert
  to authenticated
  with check (
    public.is_admin()
    or (
      employee_id = auth.uid()
      and method = 'qr'
      and public.is_active_user()
    )
  );

create policy "attendance_events_update_admin"
  on public.attendance_events for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "attendance_events_delete_admin"
  on public.attendance_events for delete
  to authenticated
  using (public.is_admin());

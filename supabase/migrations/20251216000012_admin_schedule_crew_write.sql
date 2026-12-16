-- Factory Attendance — admin may write schedule + crew memberships
-- Master keeps the same write access. Accounts, sites, and QR stay master-only.
-- Paste into Supabase SQL Editor after prior migrations.

-- shift_assignments: master and admin
drop policy if exists "shift_assignments_write_master" on public.shift_assignments;
drop policy if exists "shift_assignments_write_admin" on public.shift_assignments;
create policy "shift_assignments_write_admin"
  on public.shift_assignments for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

comment on policy "shift_assignments_write_admin" on public.shift_assignments is
  'Admin/master: insert, update, delete crew shift assignments.';

-- crew_memberships: master and admin
drop policy if exists "crew_memberships_write_master" on public.crew_memberships;
drop policy if exists "crew_memberships_write_admin" on public.crew_memberships;
create policy "crew_memberships_write_admin"
  on public.crew_memberships for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

comment on policy "crew_memberships_write_admin" on public.crew_memberships is
  'Admin/master: assign, move, and unassign crew memberships.';

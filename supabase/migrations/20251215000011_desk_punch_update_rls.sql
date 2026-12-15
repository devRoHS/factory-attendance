-- Factory Attendance — admin/master desk time corrections
-- Desk punch already allows admin+master to INSERT method=manual.
-- Re-clock-in while already clocked in UPDATEs the open punch (and may
-- DELETE superseded duplicate `in` rows). Admin needs the same write scope.

drop policy if exists "attendance_events_update_master" on public.attendance_events;
drop policy if exists "attendance_events_update_admin" on public.attendance_events;
drop policy if exists "attendance_events_update_desk" on public.attendance_events;

create policy "attendance_events_update_desk"
  on public.attendance_events for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

comment on policy "attendance_events_update_desk" on public.attendance_events is
  'Admin/master: update attendance_events for desk time corrections.';

drop policy if exists "attendance_events_delete_master" on public.attendance_events;
drop policy if exists "attendance_events_delete_admin" on public.attendance_events;
drop policy if exists "attendance_events_delete_desk" on public.attendance_events;

create policy "attendance_events_delete_desk"
  on public.attendance_events for delete
  to authenticated
  using (public.is_admin());

comment on policy "attendance_events_delete_desk" on public.attendance_events is
  'Admin/master: delete superseded duplicate punches during desk corrections.';

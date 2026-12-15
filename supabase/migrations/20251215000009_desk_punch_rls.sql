-- Factory Attendance — admin/master desk punches (method = manual)
-- Prior policy: only master could insert any attendance_events; admin could not.
-- Desk feature needs Admin + Master to insert manual in/out for any employee.
-- Employee QR self-insert unchanged. clock_with_qr remains SECURITY DEFINER.

drop policy if exists "attendance_events_insert_own_or_master" on public.attendance_events;
drop policy if exists "attendance_events_insert_own_or_admin" on public.attendance_events;
drop policy if exists "attendance_events_insert_own_qr_or_desk_manual" on public.attendance_events;

create policy "attendance_events_insert_own_qr_or_desk_manual"
  on public.attendance_events for insert
  to authenticated
  with check (
    (
      public.is_admin()
      and method = 'manual'
    )
    or (
      employee_id = auth.uid()
      and method = 'qr'
      and public.is_active_user()
      and not public.is_kiosk()
    )
  );

comment on policy "attendance_events_insert_own_qr_or_desk_manual" on public.attendance_events is
  'Admin/master: insert method=manual desk punches. Active non-kiosk users: own method=qr.';

-- Seed data for local / staging — NO real PII.
-- Run after migrations in the Supabase SQL Editor (or `supabase db reset` with CLI).
--
-- Notes for HakSeung:
-- 1. Create auth users in Dashboard → Authentication → Users (or Admin API).
--    Do NOT enable public signup. Accounts are admin-provisioned only.
-- 2. After creating an auth user, `handle_new_user` inserts a profiles row.
-- 3. Promote yourself to admin (replace the UUID):
--      update public.profiles set role = 'admin', full_name = 'Admin User'
--      where id = '<your-auth-user-uuid>';
-- 4. Create a dedicated entrance kiosk Auth user, then:
--      update public.profiles set role = 'kiosk', full_name = 'Entrance Kiosk'
--      where id = '<kiosk-auth-user-uuid>';
--    (Requires migration 20251212000004_kiosk_role.sql.)
-- 5. This seed creates site + 4 crews only. Attach fake employees after you
--    create placeholder auth users (e.g. employee-a1@example.com).

-- Default site
insert into public.sites (id, name, latitude, longitude, radius_m, is_active)
values (
  '00000000-0000-4000-8000-000000000001',
  'HK TP2',
  null, -- lat/lng unused until location soft
  null,
  null,
  true
)
on conflict (id) do update set name = excluded.name;

-- 4 crews × ~4 people (memberships added after placeholder auth users exist)
insert into public.crews (id, name, sort_order, is_active) values
  ('10000000-0000-4000-8000-000000000001', 'Crew A', 1, true),
  ('10000000-0000-4000-8000-000000000002', 'Crew B', 2, true),
  ('10000000-0000-4000-8000-000000000003', 'Crew C', 3, true),
  ('10000000-0000-4000-8000-000000000004', 'Crew D', 4, true)
on conflict (id) do nothing;

-- Example shift week (optional sample — CT calendar dates; adjust as needed).
-- Day 06:00–18:00 / Night 18:00–06:00 / Off. Pattern is illustrative only.
-- Uncomment and set work_date values when you want sample schedule rows:
--
-- insert into public.shift_assignments (crew_id, work_date, slot) values
--   ('10000000-0000-4000-8000-000000000001', '2026-03-16', 'day'),
--   ('10000000-0000-4000-8000-000000000002', '2026-03-16', 'night'),
--   ('10000000-0000-4000-8000-000000000003', '2026-03-16', 'off'),
--   ('10000000-0000-4000-8000-000000000004', '2026-03-16', 'off')
-- on conflict (crew_id, work_date) do nothing;

-- ---------------------------------------------------------------------------
-- Placeholder employee wiring (run AFTER creating fake auth users)
-- ---------------------------------------------------------------------------
-- Example: create users employee-a1@example.com … in Auth, then:
--
-- insert into public.crew_memberships (crew_id, employee_id, valid_from)
-- select '10000000-0000-4000-8000-000000000001', id, current_date
-- from public.profiles where full_name like 'Employee A%'
-- on conflict do nothing;
--
-- Prefer updating full_name when creating users via raw_user_meta_data:
--   { "full_name": "Employee A1" }

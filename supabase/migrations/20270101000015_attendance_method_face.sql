-- Add attendance method `face` for kiosk camera punches.
-- Run this file first and wait until it commits. PostgreSQL cannot use a new
-- enum value in the same transaction that adds it (same pattern as 공장휴무).

do $$
begin
  if not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname = 'attendance_method'
      and e.enumlabel = 'face'
  ) then
    alter type public.attendance_method add value 'face';
  end if;
end
$$;

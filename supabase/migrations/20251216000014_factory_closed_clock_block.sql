-- Factory Attendance — block clock-in on a factory-closed CT date
-- Run after 20251216000013_factory_closed_slot.sql (enum value must be committed).
-- No new table policy: this only rejects attendance_events clock-in rows.

create or replace function public.chicago_work_date(p_at timestamptz)
returns date
language sql
immutable
as $$
  select (timezone('America/Chicago', p_at))::date;
$$;

comment on function public.chicago_work_date(timestamptz) is
  'America/Chicago calendar date for a timestamptz.';

create or replace function public.is_factory_closed(p_work_date date)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.shift_assignments a
    where a.work_date = p_work_date
      and a.slot = 'closed'
  );
$$;

revoke all on function public.is_factory_closed(date) from public;
grant execute on function public.is_factory_closed(date) to authenticated;

comment on function public.is_factory_closed(date) is
  'True when any crew is marked 공장휴무 (slot=closed) on that CT date.';

create or replace function public.reject_clock_in_on_factory_closed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.event_type = 'in'
     and public.is_factory_closed(public.chicago_work_date(new.recorded_at)) then
    raise exception 'factory closed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists attendance_events_reject_clock_in_factory_closed
  on public.attendance_events;

create trigger attendance_events_reject_clock_in_factory_closed
  before insert or update of event_type, recorded_at
  on public.attendance_events
  for each row
  execute procedure public.reject_clock_in_on_factory_closed();

comment on trigger attendance_events_reject_clock_in_factory_closed
  on public.attendance_events is
  'Block clock-in punches on a factory-closed CT date. Clock-out stays allowed.';

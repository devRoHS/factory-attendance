-- Fix list_staff_directory() so Master 계정 can load staff and show 얼굴 등록.
-- Hosted Supabase auth.users.email is varchar(255). The function declares
-- email as text. plpgsql RETURN QUERY requires exact types, so
-- coalesce(u.email, '') raises:
--   structure of query does not match function result type
-- The Accounts page then clears the directory, and the enroll buttons
-- (rendered only on directory rows) never appear.
-- Return columns are unchanged, so CREATE OR REPLACE is enough.
-- Paste in the Supabase SQL Editor if not using `supabase db push`.

create or replace function public.list_staff_directory()
returns table (
  id uuid,
  full_name text,
  email text,
  role public.user_role,
  is_active boolean,
  locale text,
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
  if not public.is_master() then
    raise exception 'master only' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.full_name,
    coalesce(u.email, '')::text as email,
    p.role,
    p.is_active,
    p.locale,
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
  'Master-only staff list (employee + admin + master) with Auth email, locale, and today’s crew for employees.';

revoke all on function public.list_staff_directory() from public;
grant execute on function public.list_staff_directory() to authenticated;

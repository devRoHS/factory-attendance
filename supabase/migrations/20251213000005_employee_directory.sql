-- Staff directory for admin account provisioning UI (employees + admins; not kiosk).
-- Joins auth.users so emails are visible without the service role in the browser.
-- Paste in Supabase SQL Editor if not using `supabase db push`.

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
  where p.role in ('employee'::public.user_role, 'admin'::public.user_role)
  order by
    case p.role when 'admin' then 0 else 1 end,
    p.full_name;
end;
$$;

comment on function public.list_staff_directory() is
  'Admin-only staff list (employee + admin) with Auth email and today’s crew for employees.';

revoke all on function public.list_staff_directory() from public;
grant execute on function public.list_staff_directory() to authenticated;

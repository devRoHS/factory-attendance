-- Profile UI locale / nationality: KR (Korean) or EN (English).
-- Default KR for existing rows and new Auth users without metadata.
-- Paste in Supabase SQL Editor if not using `supabase db push`.

alter table public.profiles
  add column if not exists locale text not null default 'KR';

alter table public.profiles
  drop constraint if exists profiles_locale_check;

alter table public.profiles
  add constraint profiles_locale_check
  check (locale in ('KR', 'EN'));

comment on column public.profiles.locale is
  'UI language for the signed-in user: KR (Korean) or EN (English). Default KR.';

-- Prefer locale from Auth user_metadata when a profile stub is auto-created.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_locale text;
  resolved_locale text;
begin
  meta_locale := upper(trim(coalesce(new.raw_user_meta_data->>'locale', '')));
  if meta_locale = 'EN' then
    resolved_locale := 'EN';
  else
    resolved_locale := 'KR';
  end if;

  insert into public.profiles (id, full_name, role, locale)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data->>'role')::public.user_role, 'employee'),
    resolved_locale
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Master-only staff directory (Accounts tab); include locale.
-- Must DROP first: CREATE OR REPLACE cannot change OUT/return row type (42P13).
drop function if exists public.list_staff_directory();

create function public.list_staff_directory()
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

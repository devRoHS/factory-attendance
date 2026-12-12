-- Factory Attendance Phase 1 — schema
-- Business calendar / shift boundaries: America/Chicago (DST). Store timestamptz.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('employee', 'admin');
create type public.shift_slot as enum ('day', 'night', 'off');
create type public.attendance_event_type as enum ('in', 'out');
create type public.attendance_method as enum ('qr', 'manual');

-- ---------------------------------------------------------------------------
-- sites
-- ---------------------------------------------------------------------------
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  latitude double precision,
  longitude double precision,
  radius_m integer, -- unused until location soft (later)
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.sites.radius_m is 'Reserved for later soft geocheck; unused in MVP';

-- ---------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  role public.user_role not null default 'employee',
  is_active boolean not null default true,
  default_site_id uuid references public.sites (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_role_idx on public.profiles (role);
create index profiles_default_site_id_idx on public.profiles (default_site_id);

-- ---------------------------------------------------------------------------
-- crews + memberships
-- ---------------------------------------------------------------------------
create table public.crews (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.crew_memberships (
  id uuid primary key default gen_random_uuid(),
  crew_id uuid not null references public.crews (id) on delete cascade,
  employee_id uuid not null references public.profiles (id) on delete cascade,
  valid_from date not null default (timezone('America/Chicago', now()))::date,
  valid_to date, -- null = open-ended
  created_at timestamptz not null default now(),
  constraint crew_memberships_valid_range check (
    valid_to is null or valid_to >= valid_from
  )
);

create index crew_memberships_crew_id_idx on public.crew_memberships (crew_id);
create index crew_memberships_employee_id_idx on public.crew_memberships (employee_id);

-- At most one open-ended (active) membership per employee
create unique index crew_memberships_one_open_per_employee
  on public.crew_memberships (employee_id)
  where valid_to is null;

-- ---------------------------------------------------------------------------
-- qr_tokens (hashed; short TTL rotating — Phase 2+ uses these)
-- ---------------------------------------------------------------------------
create table public.qr_tokens (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  token_hash text not null,
  valid_from timestamptz not null default now(),
  valid_to timestamptz not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint qr_tokens_valid_range check (valid_to > valid_from)
);

create unique index qr_tokens_token_hash_idx on public.qr_tokens (token_hash);
create index qr_tokens_site_valid_idx on public.qr_tokens (site_id, valid_to);

-- ---------------------------------------------------------------------------
-- shift_assignments (crew × CT work_date × day|night|off)
-- ---------------------------------------------------------------------------
create table public.shift_assignments (
  id uuid primary key default gen_random_uuid(),
  crew_id uuid not null references public.crews (id) on delete cascade,
  work_date date not null, -- America/Chicago calendar day
  slot public.shift_slot not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (crew_id, work_date)
);

create index shift_assignments_crew_date_idx
  on public.shift_assignments (crew_id, work_date);

comment on column public.shift_assignments.work_date is
  'Business calendar date in America/Chicago. Night slot starts this date 18:00 CT and ends next day 06:00 CT.';

-- ---------------------------------------------------------------------------
-- attendance_events
-- ---------------------------------------------------------------------------
create table public.attendance_events (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete restrict,
  event_type public.attendance_event_type not null,
  recorded_at timestamptz not null default now(),
  method public.attendance_method not null default 'qr',
  qr_token_id uuid references public.qr_tokens (id) on delete set null,
  user_agent text,
  admin_note text,
  created_at timestamptz not null default now()
  -- geo_ok / client lat-lng omitted in MVP; add if soft location later
);

create index attendance_events_employee_recorded_idx
  on public.attendance_events (employee_id, recorded_at desc);
create index attendance_events_site_recorded_idx
  on public.attendance_events (site_id, recorded_at desc);

-- ---------------------------------------------------------------------------
-- updated_at helper
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger sites_set_updated_at
  before update on public.sites
  for each row execute function public.set_updated_at();

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger crews_set_updated_at
  before update on public.crews
  for each row execute function public.set_updated_at();

create trigger shift_assignments_set_updated_at
  before update on public.shift_assignments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Auto-create profile stub when auth user is created (admin provisions users).
-- Role defaults to employee; promote via SQL or admin tooling.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data->>'role')::public.user_role, 'employee')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

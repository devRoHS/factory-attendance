-- Kiosk face attendance: store embeddings only (no punch photos).
-- Master enrolls / re-enrolls. Kiosk and employees cannot read templates.
-- clock_with_face matches on the server and inserts attendance for the
-- matched employee. The kiosk account still cannot punch as itself.
-- Requires 20270101000015_attendance_method_face.sql to be committed first.

-- ---------------------------------------------------------------------------
-- face_templates — 128-d embeddings, one row per employee
-- ---------------------------------------------------------------------------
create table if not exists public.face_templates (
  employee_id uuid primary key references public.profiles (id) on delete cascade,
  embedding real[] not null,
  model_id text not null default 'face-api-128',
  enrolled_at timestamptz not null default now(),
  enrolled_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint face_templates_embedding_len check (
    coalesce(array_length(embedding, 1), 0) = 128
  ),
  constraint face_templates_model_id check (model_id = 'face-api-128')
);

comment on table public.face_templates is
  'Face embeddings for kiosk match. No raw photos. Direct SELECT is master-only.';

drop trigger if exists face_templates_set_updated_at on public.face_templates;
create trigger face_templates_set_updated_at
  before update on public.face_templates
  for each row execute function public.set_updated_at();

alter table public.face_templates enable row level security;

drop policy if exists "face_templates_master_only" on public.face_templates;
create policy "face_templates_master_only"
  on public.face_templates for all
  to authenticated
  using (public.is_master())
  with check (public.is_master());

revoke all on table public.face_templates from public, anon, authenticated;
grant select, insert, update, delete on table public.face_templates to authenticated;

-- ---------------------------------------------------------------------------
-- Embedding helpers (internal)
-- ---------------------------------------------------------------------------
create or replace function public.face_embedding_is_valid(p_embedding real[])
returns boolean
language plpgsql
immutable
as $$
declare
  v_len integer;
  v_i integer;
  v_sum double precision := 0;
  v_val real;
begin
  v_len := coalesce(array_length(p_embedding, 1), 0);
  if v_len <> 128 then
    return false;
  end if;
  for v_i in 1..128 loop
    v_val := p_embedding[v_i];
    if v_val is null or v_val <> v_val then
      return false;
    end if;
    if v_val < -8 or v_val > 8 then
      return false;
    end if;
    v_sum := v_sum + (v_val::double precision * v_val::double precision);
  end loop;
  -- face-api descriptors are L2-normalized; reject empty / garbage vectors.
  if v_sum < 0.25 or v_sum > 2.25 then
    return false;
  end if;
  return true;
end;
$$;

revoke all on function public.face_embedding_is_valid(real[]) from public;

create or replace function public.face_euclidean_distance(p_a real[], p_b real[])
returns double precision
language plpgsql
immutable
as $$
declare
  v_i integer;
  v_sum double precision := 0;
  v_d double precision;
begin
  if not public.face_embedding_is_valid(p_a)
     or not public.face_embedding_is_valid(p_b) then
    return null;
  end if;
  for v_i in 1..128 loop
    v_d := p_a[v_i]::double precision - p_b[v_i]::double precision;
    v_sum := v_sum + (v_d * v_d);
  end loop;
  return sqrt(v_sum);
end;
$$;

revoke all on function public.face_euclidean_distance(real[], real[]) from public;

-- ---------------------------------------------------------------------------
-- enroll_face_template — master only; upsert embedding, never a photo
-- ---------------------------------------------------------------------------
create or replace function public.enroll_face_template(
  p_employee_id uuid,
  p_embedding real[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role public.user_role;
  v_active boolean;
  v_name text;
begin
  if auth.uid() is null or not public.is_master() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_employee_id is null then
    raise exception 'employee required' using errcode = '22023';
  end if;

  if not public.face_embedding_is_valid(p_embedding) then
    raise exception 'invalid face embedding' using errcode = '22023';
  end if;

  select p.role, p.is_active, p.full_name
    into v_role, v_active, v_name
  from public.profiles p
  where p.id = p_employee_id;

  if v_name is null then
    raise exception 'employee not found' using errcode = 'P0002';
  end if;
  if v_role <> 'employee' then
    raise exception 'face enrollment is for employees only' using errcode = '22023';
  end if;
  if not v_active then
    raise exception 'employee is inactive' using errcode = '22023';
  end if;

  insert into public.face_templates (
    employee_id, embedding, model_id, enrolled_at, enrolled_by
  )
  values (
    p_employee_id, p_embedding, 'face-api-128', now(), auth.uid()
  )
  on conflict (employee_id) do update
    set embedding = excluded.embedding,
        model_id = excluded.model_id,
        enrolled_at = now(),
        enrolled_by = auth.uid(),
        updated_at = now();

  return jsonb_build_object(
    'employee_id', p_employee_id,
    'full_name', v_name,
    'enrolled_at', now(),
    'model_id', 'face-api-128'
  );
end;
$$;

revoke all on function public.enroll_face_template(uuid, real[]) from public;
grant execute on function public.enroll_face_template(uuid, real[]) to authenticated;

comment on function public.enroll_face_template(uuid, real[]) is
  'Master-only: store or replace an employee face embedding. No photo is saved.';

-- ---------------------------------------------------------------------------
-- clear_face_template — master only
-- ---------------------------------------------------------------------------
create or replace function public.clear_face_template(p_employee_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_master() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_employee_id is null then
    raise exception 'employee required' using errcode = '22023';
  end if;

  delete from public.face_templates where employee_id = p_employee_id;

  return jsonb_build_object('employee_id', p_employee_id, 'cleared', true);
end;
$$;

revoke all on function public.clear_face_template(uuid) from public;
grant execute on function public.clear_face_template(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- list_face_enrollment — master only; enrolled_at, never the embedding
-- ---------------------------------------------------------------------------
create or replace function public.list_face_enrollment()
returns table (
  employee_id uuid,
  enrolled_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_master() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return query
  select t.employee_id, t.enrolled_at
  from public.face_templates t
  join public.profiles p on p.id = t.employee_id
  where p.role = 'employee';
end;
$$;

revoke all on function public.list_face_enrollment() from public;
grant execute on function public.list_face_enrollment() to authenticated;

comment on function public.list_face_enrollment() is
  'Master-only enrollment status. Does not return embeddings.';

-- ---------------------------------------------------------------------------
-- clock_with_face — kiosk or master; records punch for the matched employee
-- Threshold 0.50 Euclidean; reject if a second employee is also close.
-- ---------------------------------------------------------------------------
create or replace function public.clock_with_face(
  p_embedding real[],
  p_event_type public.attendance_event_type,
  p_site_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_site_name text;
  v_best_id uuid;
  v_best_name text;
  v_best_dist double precision;
  v_second_dist double precision;
  v_dist double precision;
  v_row record;
  v_last public.attendance_events%rowtype;
  v_event public.attendance_events%rowtype;
  v_ua text;
  v_match_max constant double precision := 0.50;
  v_ambiguity_margin constant double precision := 0.08;
begin
  if auth.uid() is null or not public.is_master_or_kiosk() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_event_type is null then
    raise exception 'event_type required' using errcode = '22023';
  end if;

  if not public.face_embedding_is_valid(p_embedding) then
    raise exception 'invalid face embedding' using errcode = '22023';
  end if;

  select s.name into v_site_name
  from public.sites s
  where s.id = p_site_id and s.is_active = true;

  if v_site_name is null then
    raise exception 'site not found or inactive' using errcode = 'P0002';
  end if;

  v_best_dist := null;
  v_second_dist := null;

  for v_row in
    select t.employee_id, t.embedding, p.full_name
    from public.face_templates t
    join public.profiles p on p.id = t.employee_id
    where p.role = 'employee'
      and p.is_active = true
  loop
    v_dist := public.face_euclidean_distance(p_embedding, v_row.embedding);
    if v_dist is null then
      continue;
    end if;
    if v_best_dist is null or v_dist < v_best_dist then
      v_second_dist := v_best_dist;
      v_best_dist := v_dist;
      v_best_id := v_row.employee_id;
      v_best_name := v_row.full_name;
    elsif v_second_dist is null or v_dist < v_second_dist then
      v_second_dist := v_dist;
    end if;
  end loop;

  if v_best_id is null or v_best_dist is null or v_best_dist > v_match_max then
    raise exception 'face not recognized' using errcode = 'P0001';
  end if;

  if v_second_dist is not null
     and v_second_dist <= v_match_max
     and (v_second_dist - v_best_dist) < v_ambiguity_margin then
    raise exception 'ambiguous face match' using errcode = 'P0001';
  end if;

  -- Same 2-minute duplicate rule as clock_with_qr, keyed to the matched employee.
  select e.* into v_last
  from public.attendance_events e
  where e.employee_id = v_best_id
    and e.event_type = p_event_type
    and e.recorded_at > now() - interval '2 minutes'
  order by e.recorded_at desc
  limit 1;

  if v_last.id is not null then
    raise exception 'already clocked % recently', p_event_type using errcode = 'P0003';
  end if;

  begin
    v_ua := current_setting('request.headers', true)::json->>'user-agent';
  exception when others then
    v_ua := null;
  end;

  insert into public.attendance_events (
    employee_id,
    site_id,
    event_type,
    recorded_at,
    method,
    qr_token_id,
    user_agent
  )
  values (
    v_best_id,
    p_site_id,
    p_event_type,
    now(),
    'face',
    null,
    left(v_ua, 512)
  )
  returning * into v_event;

  return jsonb_build_object(
    'event_id', v_event.id,
    'employee_id', v_event.employee_id,
    'full_name', v_best_name,
    'site_id', v_event.site_id,
    'site_name', v_site_name,
    'event_type', v_event.event_type,
    'recorded_at', v_event.recorded_at,
    'method', v_event.method,
    'qr_token_id', v_event.qr_token_id
  );
end;
$$;

revoke all on function public.clock_with_face(real[], public.attendance_event_type, uuid) from public;
grant execute on function public.clock_with_face(real[], public.attendance_event_type, uuid) to authenticated;

comment on function public.clock_with_face(real[], public.attendance_event_type, uuid) is
  'Master or kiosk: match embedding to an enrolled employee and insert attendance_events (method=face). Kiosk still cannot punch as itself.';

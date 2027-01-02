-- Kiosk face punch: identify first, then require an explicit in/out choice.
-- Pages deploy does not apply this file — run it in the SQL Editor after 19.
--
-- identify_face matches an enrolled active employee and returns name + locale.
-- It does not insert attendance. clock_with_face now requires event_type
-- (in or out); a null type no longer auto-selects from the last punch.
-- Match threshold 0.50, ambiguity margin 0.08, factory-closed clock-in block,
-- 2-minute duplicate reject, America/Chicago recorded_at, and "kiosk cannot
-- punch as itself" stay in place. Enrollment RPCs are unchanged.

create or replace function public.identify_face(
  p_embedding real[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_best_id uuid;
  v_best_name text;
  v_best_locale text;
  v_best_dist double precision;
  v_second_dist double precision;
  v_dist double precision;
  v_row record;
  v_match_max constant double precision := 0.50;
  v_ambiguity_margin constant double precision := 0.08;
begin
  if auth.uid() is null or not public.is_master_or_kiosk() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if not public.face_embedding_is_valid(p_embedding) then
    raise exception 'invalid face embedding' using errcode = '22023';
  end if;

  v_best_dist := null;
  v_second_dist := null;

  for v_row in
    select t.employee_id, t.embedding, p.full_name, p.locale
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
      v_best_locale := v_row.locale;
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

  if v_best_locale is distinct from 'EN' then
    v_best_locale := 'KR';
  end if;

  return jsonb_build_object(
    'employee_id', v_best_id,
    'full_name', v_best_name,
    'locale', v_best_locale
  );
end;
$$;

revoke all on function public.identify_face(real[]) from public;
grant execute on function public.identify_face(real[]) to authenticated;

comment on function public.identify_face(real[]) is
  'Master or kiosk: match embedding to an enrolled active employee and return identity. Does not insert attendance.';

create or replace function public.clock_with_face(
  p_embedding real[],
  p_event_type public.attendance_event_type default null,
  p_site_id uuid default null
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
  v_best_locale text;
  v_best_dist double precision;
  v_second_dist double precision;
  v_dist double precision;
  v_row record;
  v_dup public.attendance_events%rowtype;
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

  if p_site_id is null then
    raise exception 'site not found or inactive' using errcode = 'P0002';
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
    select t.employee_id, t.embedding, p.full_name, p.locale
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
      v_best_locale := v_row.locale;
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

  if v_best_locale is distinct from 'EN' then
    v_best_locale := 'KR';
  end if;

  if p_event_type = 'in'
     and public.is_factory_closed(public.chicago_work_date(now())) then
    raise exception 'factory closed'
      using errcode = 'P0001', detail = 'locale=' || v_best_locale;
  end if;

  -- Same 2-minute duplicate rule as clock_with_qr, keyed to the matched employee.
  select e.* into v_dup
  from public.attendance_events e
  where e.employee_id = v_best_id
    and e.event_type = p_event_type
    and e.recorded_at > now() - interval '2 minutes'
  order by e.recorded_at desc
  limit 1;

  if v_dup.id is not null then
    raise exception 'already clocked % recently', p_event_type
      using errcode = 'P0003', detail = 'locale=' || v_best_locale;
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
    'locale', v_best_locale,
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
  'Master or kiosk: match embedding to an enrolled employee and insert attendance_events (method=face). event_type is required. Returns matched locale. Kiosk still cannot punch as itself.';

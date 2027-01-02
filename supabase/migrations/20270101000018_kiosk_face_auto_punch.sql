-- Kiosk face punch: when event_type is omitted, choose in/out from the
-- matched employee's last attendance row. Open clock-in younger than
-- 18 hours → clock out; otherwise clock in.
-- Match still requires an active employee. Factory-closed clock-in block,
-- 2-minute duplicate reject, America/Chicago recorded_at, and "kiosk cannot
-- punch as itself" stay in place. QR mint/clock RPCs are unchanged.
-- Pages deploy does not apply this file — run it in the SQL Editor.
-- Postgres requires every argument after one with a default to also have a
-- default. p_site_id therefore defaults to null and is still required below.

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
  v_best_dist double precision;
  v_second_dist double precision;
  v_dist double precision;
  v_row record;
  v_prior public.attendance_events%rowtype;
  v_dup public.attendance_events%rowtype;
  v_event public.attendance_events%rowtype;
  v_event_type public.attendance_event_type;
  v_ua text;
  v_match_max constant double precision := 0.50;
  v_ambiguity_margin constant double precision := 0.08;
  v_open_shift constant interval := interval '18 hours';
begin
  if auth.uid() is null or not public.is_master_or_kiosk() then
    raise exception 'not authorized' using errcode = '42501';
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

  v_event_type := p_event_type;
  if v_event_type is null then
    select e.* into v_prior
    from public.attendance_events e
    where e.employee_id = v_best_id
    order by e.recorded_at desc
    limit 1;

    if v_prior.id is not null
       and v_prior.event_type = 'in'
       and v_prior.recorded_at > now() - v_open_shift then
      v_event_type := 'out';
    else
      v_event_type := 'in';
    end if;
  end if;

  -- Same 2-minute duplicate rule as clock_with_qr, keyed to the matched employee.
  select e.* into v_dup
  from public.attendance_events e
  where e.employee_id = v_best_id
    and e.event_type = v_event_type
    and e.recorded_at > now() - interval '2 minutes'
  order by e.recorded_at desc
  limit 1;

  if v_dup.id is not null then
    raise exception 'already clocked % recently', v_event_type using errcode = 'P0003';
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
    v_event_type,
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
  'Master or kiosk: match embedding to an enrolled employee and insert attendance_events (method=face). Null event_type auto-selects in/out. Kiosk still cannot punch as itself.';

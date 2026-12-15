-- Align mint_qr_token SQL default with UI DEFAULT_QR_TTL_SECONDS (120).
-- Historical migrations keep default 180; this replaces the live function signature default.

create or replace function public.mint_qr_token(
  p_site_id uuid,
  p_ttl_seconds integer default 120
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ttl integer;
  v_raw text;
  v_hash text;
  v_from timestamptz;
  v_to timestamptz;
  v_id uuid;
  v_site_name text;
begin
  if auth.uid() is null or not public.is_master_or_kiosk() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_ttl_seconds is null or p_ttl_seconds < 30 or p_ttl_seconds > 3600 then
    raise exception 'ttl must be between 30 and 3600 seconds' using errcode = '22023';
  end if;
  v_ttl := p_ttl_seconds;

  select s.name into v_site_name
  from public.sites s
  where s.id = p_site_id and s.is_active = true;

  if v_site_name is null then
    raise exception 'site not found or inactive' using errcode = 'P0002';
  end if;

  update public.qr_tokens
  set valid_to = now()
  where site_id = p_site_id
    and valid_to > now();

  v_raw := encode(gen_random_bytes(24), 'hex');
  v_hash := public.hash_qr_token(v_raw);
  v_from := now();
  v_to := v_from + make_interval(secs => v_ttl);

  insert into public.qr_tokens (site_id, token_hash, valid_from, valid_to, created_by)
  values (p_site_id, v_hash, v_from, v_to, auth.uid())
  returning id into v_id;

  return jsonb_build_object(
    'token_id', v_id,
    'site_id', p_site_id,
    'site_name', v_site_name,
    'raw_token', v_raw,
    'valid_from', v_from,
    'valid_to', v_to,
    'ttl_seconds', v_ttl
  );
end;
$$;

revoke all on function public.mint_qr_token(uuid, integer) from public;
grant execute on function public.mint_qr_token(uuid, integer) to authenticated;

comment on function public.mint_qr_token(uuid, integer) is
  'Master or kiosk: rotate short-TTL QR token for a site; returns raw_token once. Admin cannot mint. Default TTL 120s.';

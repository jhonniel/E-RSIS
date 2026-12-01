-- Phase 8 adds read-only operational reports. Audit rows gain a public code
-- so the dashboard can list activity without exposing the primary key.

alter table public.audit_logs
  add column code uuid not null unique default gen_random_uuid();

create index audit_logs_created_idx on public.audit_logs (created_at desc);

create or replace function public.assert_report_access()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() or not public.has_permission('reports.read') then
    raise exception 'Not allowed.';
  end if;
end;
$$;

create or replace function public.report_range_start(raw text)
returns timestamptz
language plpgsql
stable
set search_path = public
as $$
begin
  if raw is null or btrim(raw) = '' then
    return null;
  end if;
  if btrim(raw) !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Choose a valid report date.';
  end if;
  return btrim(raw)::date::timestamptz;
exception
  when datetime_field_overflow or invalid_datetime_format then
    raise exception 'Choose a valid report date.';
end;
$$;

create or replace function public.report_range_end(raw text)
returns timestamptz
language plpgsql
stable
set search_path = public
as $$
begin
  if raw is null or btrim(raw) = '' then
    return null;
  end if;
  return public.report_range_start(raw) + interval '1 day';
end;
$$;

create or replace function public.profile_name(target uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select trim(both ' ' from concat_ws(
    ' ',
    first_name,
    nullif(middle_name, ''),
    last_name,
    nullif(suffix, '')
  ))
  from public.user_profiles
  where user_id = target;
$$;

create or replace function public.report_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  applications jsonb;
  individuals bigint;
  serials jsonb;
  signatures jsonb;
  accounts jsonb;
  activities jsonb;
begin
  perform public.assert_report_access();

  select coalesce(jsonb_object_agg(status, total_count), '{}'::jsonb)
  into applications
  from (
    select status, count(*) as total_count
    from public.applications
    where deleted_at is null
    group by status
  ) as counted;

  select count(*) into individuals
  from public.application_persons
  where deleted_at is null;

  select jsonb_build_object(
    'available', (select count(*) from public.serial_number_inventory where state = 'available'),
    'assigned', (select count(*) from public.serial_number_inventory where state = 'assigned'),
    'voided', (select count(*) from public.serial_number_inventory where state = 'voided')
  ) into serials;

  select jsonb_build_object(
    'total', count(*),
    'untrusted', count(*) filter (where validation_result = 'UNTRUSTED'),
    'invalid', count(*) filter (where validation_result = 'INVALID'),
    'expired', count(*) filter (where validation_result = 'EXPIRED'),
    'revoked', count(*) filter (where validation_result = 'REVOKED')
  ) into signatures
  from public.digital_signatures;

  select jsonb_build_object(
    'total', count(*) filter (where users.deleted_at is null),
    'active', count(*) filter (where users.deleted_at is null and users.status = 'active'),
    'admin', count(*) filter (where users.deleted_at is null and roles.code = 'admin'),
    'client', count(*) filter (where users.deleted_at is null and roles.code = 'client'),
    'verifier', count(*) filter (where users.deleted_at is null and roles.code = 'verifier'),
    'finalVerifier', count(*) filter (where users.deleted_at is null and roles.code = 'final_verifier')
  ) into accounts
  from public.users
  join public.user_roles on user_roles.user_id = users.id
  join public.roles on roles.id = user_roles.role_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'code', recent.code,
    'action', recent.action,
    'resourceId', coalesce(recent.resource_id, ''),
    'at', recent.created_at
  ) order by recent.created_at desc), '[]'::jsonb)
  into activities
  from (
    select code, action, resource_id, created_at
    from public.audit_logs
    order by created_at desc
    limit 8
  ) as recent;

  return jsonb_build_object(
    'applications', coalesce(applications, '{}'::jsonb),
    'individuals', coalesce(individuals, 0),
    'serials', serials,
    'signatures', signatures,
    'accounts', accounts,
    'activities', activities
  );
end;
$$;

create or replace function public.report_applications(
  search text,
  status_filter text,
  from_date text,
  to_date text,
  page_number integer,
  page_size integer,
  for_export boolean
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  safe_page integer := greatest(coalesce(page_number, 1), 1);
  safe_size integer := least(greatest(coalesce(page_size, 20), 1), 50);
  term text := replace(replace(btrim(coalesce(search, '')), '%', ''), '_', '');
  start_at timestamptz := public.report_range_start(from_date);
  end_at timestamptz := public.report_range_end(to_date);
  matched bigint;
  items jsonb;
begin
  perform public.assert_report_access();
  if coalesce(status_filter, '') <> '' and status_filter not in (
    'draft', 'submitted', 'under_verification', 'returned_for_correction',
    'awaiting_final_verification', 'under_final_review', 'approved',
    'awaiting_signature', 'signature_completed', 'awaiting_serial_issuance', 'completed'
  ) then
    raise exception 'Choose a valid report status.';
  end if;
  if term = '' then
    term := null;
  end if;

  select count(*) into matched
  from public.applications
  where deleted_at is null
    and (coalesce(status_filter, '') = '' or status = status_filter)
    and (start_at is null or coalesce(submitted_at, created_at) >= start_at)
    and (end_at is null or coalesce(submitted_at, created_at) < end_at)
    and (
      term is null
      or coalesce(reference, '') ilike '%' || term || '%'
      or coalesce(public.profile_name(client_user_id), '') ilike '%' || term || '%'
      or exists (
        select 1 from public.application_persons
        where application_id = applications.id
          and deleted_at is null
          and (first_name ilike '%' || term || '%' or last_name ilike '%' || term || '%')
      )
    );
  if for_export and matched > 5000 then
    raise exception 'Narrow the report. Exports include 5000 rows or fewer.';
  end if;

  select coalesce(jsonb_agg(page_rows.item order by page_rows.ordinality), '[]'::jsonb)
  into items
  from (
    select jsonb_build_object(
      'code', applications.code,
      'reference', applications.reference,
      'status', applications.status,
      'clientName', coalesce(public.profile_name(applications.client_user_id), ''),
      'personCount', (
        select count(*) from public.application_persons
        where application_id = applications.id and deleted_at is null
      ),
      'submittedAt', applications.submitted_at,
      'updatedAt', applications.updated_at
    ) as item,
    row_number() over (order by applications.updated_at desc) as ordinality
    from public.applications
    where deleted_at is null
      and (coalesce(status_filter, '') = '' or status = status_filter)
      and (start_at is null or coalesce(submitted_at, created_at) >= start_at)
      and (end_at is null or coalesce(submitted_at, created_at) < end_at)
      and (
        term is null
        or coalesce(reference, '') ilike '%' || term || '%'
        or coalesce(public.profile_name(client_user_id), '') ilike '%' || term || '%'
        or exists (
          select 1 from public.application_persons
          where application_id = applications.id
            and deleted_at is null
            and (first_name ilike '%' || term || '%' or last_name ilike '%' || term || '%')
        )
      )
    order by applications.updated_at desc
    offset case when for_export then 0 else (safe_page - 1) * safe_size end
    limit case when for_export then 5000 else safe_size end
  ) as page_rows;

  return jsonb_build_object(
    'items', coalesce(items, '[]'::jsonb),
    'page', case when for_export then 1 else safe_page end,
    'pageSize', case when for_export then greatest(matched, 1) else safe_size end,
    'total', matched
  );
end;
$$;

create or replace function public.report_serial_numbers(
  search text,
  state_filter text,
  source_filter text,
  from_date text,
  to_date text,
  page_number integer,
  page_size integer,
  for_export boolean
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  safe_page integer := greatest(coalesce(page_number, 1), 1);
  safe_size integer := least(greatest(coalesce(page_size, 20), 1), 50);
  term text := replace(replace(btrim(coalesce(search, '')), '%', ''), '_', '');
  start_at timestamptz := public.report_range_start(from_date);
  end_at timestamptz := public.report_range_end(to_date);
  matched bigint;
  items jsonb;
begin
  perform public.assert_report_access();
  if coalesce(state_filter, '') not in ('', 'available', 'assigned', 'voided')
    or coalesce(source_filter, '') not in ('', 'generated', 'uploaded') then
    raise exception 'Choose a valid report filter.';
  end if;
  if term = '' then
    term := null;
  end if;

  select count(*) into matched
  from public.serial_number_inventory inventory
  left join public.serial_number_assignments assignments on assignments.inventory_id = inventory.id
  left join public.applications on applications.id = assignments.application_id
  left join public.application_persons persons on persons.id = assignments.person_id
  where (coalesce(state_filter, '') = '' or inventory.state = state_filter)
    and (coalesce(source_filter, '') = '' or inventory.source = source_filter)
    and (start_at is null or inventory.created_at >= start_at)
    and (end_at is null or inventory.created_at < end_at)
    and (
      term is null
      or inventory.serial ilike '%' || term || '%'
      or coalesce(applications.reference, '') ilike '%' || term || '%'
      or coalesce(persons.first_name, '') ilike '%' || term || '%'
      or coalesce(persons.last_name, '') ilike '%' || term || '%'
    );
  if for_export and matched > 5000 then
    raise exception 'Narrow the report. Exports include 5000 rows or fewer.';
  end if;

  select coalesce(jsonb_agg(page_rows.item order by page_rows.ordinality), '[]'::jsonb)
  into items
  from (
    select jsonb_build_object(
      'serial', inventory.serial,
      'source', inventory.source,
      'state', inventory.state,
      'personName', trim(both ' ' from concat_ws(' ', persons.first_name, nullif(persons.middle_name, ''), persons.last_name, nullif(persons.suffix, ''))),
      'applicationCode', applications.code,
      'reference', applications.reference,
      'assignedAt', assignments.assigned_at,
      'createdAt', inventory.created_at
    ) as item,
    row_number() over (order by inventory.created_at desc, inventory.serial) as ordinality
    from public.serial_number_inventory inventory
    left join public.serial_number_assignments assignments on assignments.inventory_id = inventory.id
    left join public.applications on applications.id = assignments.application_id
    left join public.application_persons persons on persons.id = assignments.person_id
    where (coalesce(state_filter, '') = '' or inventory.state = state_filter)
      and (coalesce(source_filter, '') = '' or inventory.source = source_filter)
      and (start_at is null or inventory.created_at >= start_at)
      and (end_at is null or inventory.created_at < end_at)
      and (
        term is null
        or inventory.serial ilike '%' || term || '%'
        or coalesce(applications.reference, '') ilike '%' || term || '%'
        or coalesce(persons.first_name, '') ilike '%' || term || '%'
        or coalesce(persons.last_name, '') ilike '%' || term || '%'
      )
    order by inventory.created_at desc, inventory.serial
    offset case when for_export then 0 else (safe_page - 1) * safe_size end
    limit case when for_export then 5000 else safe_size end
  ) as page_rows;

  return jsonb_build_object(
    'items', coalesce(items, '[]'::jsonb),
    'page', case when for_export then 1 else safe_page end,
    'pageSize', case when for_export then greatest(matched, 1) else safe_size end,
    'total', matched
  );
end;
$$;

create or replace function public.report_signatures(
  search text,
  result_filter text,
  from_date text,
  to_date text,
  page_number integer,
  page_size integer,
  for_export boolean
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  safe_page integer := greatest(coalesce(page_number, 1), 1);
  safe_size integer := least(greatest(coalesce(page_size, 20), 1), 50);
  term text := replace(replace(btrim(coalesce(search, '')), '%', ''), '_', '');
  start_at timestamptz := public.report_range_start(from_date);
  end_at timestamptz := public.report_range_end(to_date);
  matched bigint;
  items jsonb;
begin
  perform public.assert_report_access();
  if coalesce(result_filter, '') <> '' and result_filter not in (
    'VALID', 'INVALID', 'EXPIRED', 'UNTRUSTED', 'REVOKED', 'VALIDATION_PENDING'
  ) then
    raise exception 'Choose a valid report filter.';
  end if;
  if term = '' then
    term := null;
  end if;

  select count(*) into matched
  from public.digital_signatures signatures
  join public.applications on applications.id = signatures.application_id
  where (coalesce(result_filter, '') = '' or signatures.validation_result = result_filter)
    and (start_at is null or signatures.signed_at >= start_at)
    and (end_at is null or signatures.signed_at < end_at)
    and (
      term is null
      or coalesce(applications.reference, '') ilike '%' || term || '%'
      or signatures.certificate_serial ilike '%' || term || '%'
      or coalesce(public.profile_name(signatures.signer_user_id), '') ilike '%' || term || '%'
    );
  if for_export and matched > 5000 then
    raise exception 'Narrow the report. Exports include 5000 rows or fewer.';
  end if;

  select coalesce(jsonb_agg(page_rows.item order by page_rows.ordinality), '[]'::jsonb)
  into items
  from (
    select jsonb_build_object(
      'code', signatures.code,
      'applicationCode', applications.code,
      'reference', applications.reference,
      'signerName', coalesce(public.profile_name(signatures.signer_user_id), ''),
      'certificateSerial', signatures.certificate_serial,
      'validationResult', signatures.validation_result,
      'integrity', signatures.integrity,
      'trust', signatures.trust,
      'signedAt', signatures.signed_at
    ) as item,
    row_number() over (order by signatures.signed_at desc) as ordinality
    from public.digital_signatures signatures
    join public.applications on applications.id = signatures.application_id
    where (coalesce(result_filter, '') = '' or signatures.validation_result = result_filter)
      and (start_at is null or signatures.signed_at >= start_at)
      and (end_at is null or signatures.signed_at < end_at)
      and (
        term is null
        or coalesce(applications.reference, '') ilike '%' || term || '%'
        or signatures.certificate_serial ilike '%' || term || '%'
        or coalesce(public.profile_name(signatures.signer_user_id), '') ilike '%' || term || '%'
      )
    order by signatures.signed_at desc
    offset case when for_export then 0 else (safe_page - 1) * safe_size end
    limit case when for_export then 5000 else safe_size end
  ) as page_rows;

  return jsonb_build_object(
    'items', coalesce(items, '[]'::jsonb),
    'page', case when for_export then 1 else safe_page end,
    'pageSize', case when for_export then greatest(matched, 1) else safe_size end,
    'total', matched
  );
end;
$$;

revoke all on function public.assert_report_access() from public, anon, authenticated;
revoke all on function public.report_range_start(text) from public, anon, authenticated;
revoke all on function public.report_range_end(text) from public, anon, authenticated;
revoke all on function public.profile_name(uuid) from public, anon, authenticated;
revoke all on function public.report_dashboard() from public, anon;
revoke all on function public.report_applications(text, text, text, text, integer, integer, boolean) from public, anon;
revoke all on function public.report_serial_numbers(text, text, text, text, text, integer, integer, boolean) from public, anon;
revoke all on function public.report_signatures(text, text, text, text, integer, integer, boolean) from public, anon;

grant execute on function public.report_dashboard() to authenticated;
grant execute on function public.report_applications(text, text, text, text, integer, integer, boolean) to authenticated;
grant execute on function public.report_serial_numbers(text, text, text, text, text, integer, integer, boolean) to authenticated;
grant execute on function public.report_signatures(text, text, text, text, integer, integer, boolean) to authenticated;

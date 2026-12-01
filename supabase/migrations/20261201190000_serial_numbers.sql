-- Phase 7 assigns one permanent serial number to each individual.
-- Assigned and voided numbers stay in the inventory and are never reused.

create sequence public.serial_inventory_sort_seq;

alter table public.serial_number_inventory
  add column sort_key bigint not null default nextval('public.serial_inventory_sort_seq');

alter sequence public.serial_inventory_sort_seq owned by public.serial_number_inventory.sort_key;

create index serial_number_inventory_available_sort_idx
  on public.serial_number_inventory (sort_key)
  where state = 'available';

revoke all on sequence public.serial_inventory_sort_seq from public, anon, authenticated;

create or replace function public.serial_settings_document()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'prefix', prefix,
    'yearFormat', year_format,
    'startingSequence', starting_sequence,
    'digitLength', digit_length,
    'formatTemplate', format_template,
    'active', is_active
  )
  from public.serial_number_settings
  order by is_active desc, created_at desc
  limit 1;
$$;

create or replace function public.application_serial_rows(target uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'serial', serial_number_inventory.serial,
    'personCode', application_persons.code,
    'personName', trim(both ' ' from concat_ws(
      ' ',
      application_persons.first_name,
      nullif(application_persons.middle_name, ''),
      application_persons.last_name,
      nullif(application_persons.suffix, '')
    )),
    'applicationCode', applications.code,
    'reference', applications.reference,
    'assignedAt', serial_number_assignments.assigned_at
  ) order by application_persons.sequence), '[]'::jsonb)
  from public.serial_number_assignments
  join public.serial_number_inventory on serial_number_inventory.id = serial_number_assignments.inventory_id
  join public.application_persons on application_persons.id = serial_number_assignments.person_id
  join public.applications on applications.id = serial_number_assignments.application_id
  where serial_number_assignments.application_id = target
    and application_persons.deleted_at is null;
$$;

create or replace function public.save_serial_settings(
  prefix_value text,
  year_format_value text,
  starting_sequence_value bigint,
  digit_length_value integer,
  format_template_value text,
  active_value boolean,
  request_address text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() or not public.has_permission('serials.manage') then
    raise exception 'Not allowed.';
  end if;
  if prefix_value !~ '^[A-Za-z][A-Za-z0-9]{0,11}$' or year_format_value <> 'YYYY' then
    raise exception 'The numbering format is not valid.';
  end if;
  if digit_length_value < 1 or digit_length_value > 12 or starting_sequence_value < 1
    or char_length(starting_sequence_value::text) > digit_length_value then
    raise exception 'The numbering format is not valid.';
  end if;
  if format_template_value !~ '^(\{prefix\}|\{year\}|\{sequence\}|-)+$'
    or length(format_template_value) - length(replace(format_template_value, '{prefix}', '')) <> 8
    or length(format_template_value) - length(replace(format_template_value, '{year}', '')) <> 6
    or length(format_template_value) - length(replace(format_template_value, '{sequence}', '')) <> 10 then
    raise exception 'The numbering format is not valid.';
  end if;

  update public.serial_number_settings set is_active = false where is_active;
  insert into public.serial_number_settings (prefix, year_format, starting_sequence, digit_length, format_template, is_active)
  values (prefix_value, year_format_value, starting_sequence_value, digit_length_value, format_template_value, coalesce(active_value, false));

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'serial.settings',
    'serial_settings',
    prefix_value,
    jsonb_build_object('prefix', prefix_value, 'startingSequence', starting_sequence_value, 'digitLength', digit_length_value, 'active', coalesce(active_value, false)),
    public.request_ip(request_address)
  );

  return public.serial_settings_document();
end;
$$;

create or replace function public.generate_serial_numbers(
  quantity integer,
  request_address text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  settings_row public.serial_number_settings;
  target_year integer;
  current_value bigint;
  final_value bigint;
  index integer;
  formatted text;
  generated jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() or not public.has_permission('serials.manage') then
    raise exception 'Not allowed.';
  end if;
  if quantity is null or quantity < 1 or quantity > 500 then
    raise exception 'Generate between 1 and 500 serial numbers.';
  end if;

  select * into settings_row from public.serial_number_settings where is_active order by created_at desc limit 1;
  if not found then
    raise exception 'Activate a numbering format before generating serial numbers.';
  end if;

  target_year := extract(year from timezone('UTC', now()))::integer;
  insert into public.serial_number_sequences (year, next_value)
  values (target_year, settings_row.starting_sequence)
  on conflict (year) do nothing;

  select next_value into current_value
  from public.serial_number_sequences
  where year = target_year
  for update;

  if current_value < settings_row.starting_sequence then
    current_value := settings_row.starting_sequence;
  end if;
  final_value := current_value + quantity - 1;
  if char_length(final_value::text) > settings_row.digit_length then
    raise exception 'The sequence has outgrown the digit length.';
  end if;

  for index in 0..quantity - 1 loop
    formatted := replace(replace(replace(
      settings_row.format_template,
      '{prefix}', settings_row.prefix),
      '{year}', target_year::text),
      '{sequence}', lpad((current_value + index)::text, settings_row.digit_length, '0'));
    insert into public.serial_number_inventory (serial, source, state)
    values (formatted, 'generated', 'available');
    generated := generated || jsonb_build_array(formatted);
  end loop;

  update public.serial_number_sequences
  set next_value = current_value + quantity
  where year = target_year;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'serial.generate',
    'serial_inventory',
    target_year::text,
    jsonb_build_object('count', quantity, 'first', generated ->> 0, 'last', generated ->> (quantity - 1)),
    public.request_ip(request_address)
  );

  return jsonb_build_object('serials', generated, 'count', quantity);
exception
  when unique_violation then
    raise exception 'A generated serial number is already in the inventory.';
end;
$$;

create or replace function public.preview_serial_numbers(candidates text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() or not public.has_permission('serials.manage') then
    raise exception 'Not allowed.';
  end if;
  if candidates is null or cardinality(candidates) < 1 then
    raise exception 'Add at least one serial number.';
  end if;
  if cardinality(candidates) > 5000 then
    raise exception 'Import 5000 serial numbers or fewer.';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('serial', rows.serial, 'result', rows.result) order by rows.position)
    from (
      select
        entry.serial,
        entry.position,
        case
          when entry.serial !~ '^[A-Za-z0-9][A-Za-z0-9-]{2,39}$' then 'invalid'
          when count(*) over (partition by entry.serial) > 1 then 'duplicate'
          when exists (select 1 from public.serial_number_inventory where serial = entry.serial) then 'already_used'
          else 'ready'
        end as result
      from unnest(candidates) with ordinality as entry(serial, position)
    ) as rows
  ), '[]'::jsonb);
end;
$$;

create or replace function public.import_serial_numbers(
  file_name text,
  candidates text[],
  request_address text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  batch_code uuid;
  imported_count integer;
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() or not public.has_permission('serials.manage') then
    raise exception 'Not allowed.';
  end if;
  if file_name is null or char_length(btrim(file_name)) < 1 or char_length(file_name) > 180 then
    raise exception 'Choose a valid serial number file.';
  end if;
  if candidates is null or cardinality(candidates) < 1 then
    raise exception 'Add at least one serial number.';
  end if;
  if cardinality(candidates) > 5000 then
    raise exception 'Import 5000 serial numbers or fewer.';
  end if;
  if exists (
    select 1 from unnest(candidates) as entry(serial)
    where serial !~ '^[A-Za-z0-9][A-Za-z0-9-]{2,39}$'
  ) then
    raise exception 'Choose a valid serial number.';
  end if;
  if (select count(*) from unnest(candidates) as entry(serial))
    <> (select count(distinct serial) from unnest(candidates) as entry(serial)) then
    raise exception 'This file contains duplicate serial numbers.';
  end if;
  if exists (
    select 1 from public.serial_number_inventory
    where serial in (select entry.serial from unnest(candidates) as entry(serial))
  ) then
    raise exception 'This serial number is already in the inventory.';
  end if;

  insert into public.serial_number_batches (file_name, uploaded_by, status)
  values (btrim(file_name), auth.uid(), 'imported')
  returning code into batch_code;

  insert into public.serial_number_inventory (serial, source, batch_id, state)
  select entry.serial, 'uploaded', batches.id, 'available'
  from unnest(candidates) with ordinality as entry(serial, position)
  join public.serial_number_batches batches on batches.code = batch_code
  order by entry.position;

  imported_count := cardinality(candidates);
  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'serial.import',
    'serial_batch',
    batch_code::text,
    jsonb_build_object('count', imported_count, 'fileName', btrim(file_name)),
    public.request_ip(request_address)
  );

  return jsonb_build_object('batchCode', batch_code, 'imported', imported_count);
exception
  when unique_violation then
    raise exception 'This serial number is already in the inventory.';
end;
$$;

create or replace function public.list_serial_inventory(
  state_filter text,
  search text,
  page_number integer,
  page_size integer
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
  items jsonb;
  total bigint;
  counts jsonb;
begin
  if auth.uid() is null or not public.is_active_user() or not (public.is_admin() or public.has_role('final_verifier')) then
    raise exception 'Not allowed.';
  end if;
  if coalesce(state_filter, '') not in ('', 'available', 'assigned', 'voided') then
    raise exception 'Choose a valid serial state.';
  end if;
  if term = '' then
    term := null;
  end if;

  select jsonb_build_object(
    'available', (select count(*) from public.serial_number_inventory where state = 'available'),
    'assigned', (select count(*) from public.serial_number_inventory where state = 'assigned'),
    'voided', (select count(*) from public.serial_number_inventory where state = 'voided')
  ) into counts;

  with visible as (
    select inventory.serial, inventory.source, inventory.state, inventory.sort_key,
           batches.code as batch_code,
           persons.code as person_code,
           trim(both ' ' from concat_ws(' ', persons.first_name, nullif(persons.middle_name, ''), persons.last_name, nullif(persons.suffix, ''))) as person_name,
           applications.code as application_code,
           applications.reference,
           assignments.assigned_at
    from public.serial_number_inventory inventory
    left join public.serial_number_batches batches on batches.id = inventory.batch_id
    left join public.serial_number_assignments assignments on assignments.inventory_id = inventory.id
    left join public.application_persons persons on persons.id = assignments.person_id
    left join public.applications on applications.id = assignments.application_id
    where (coalesce(state_filter, '') = '' or inventory.state = state_filter)
      and (term is null or inventory.serial ilike '%' || term || '%')
  )
  select coalesce(jsonb_agg(page_rows.item), '[]'::jsonb), coalesce(max(page_rows.total_count), 0)
  into items, total
  from (
    select jsonb_build_object(
      'serial', visible.serial,
      'source', visible.source,
      'state', visible.state,
      'batchCode', visible.batch_code,
      'personCode', visible.person_code,
      'personName', visible.person_name,
      'applicationCode', visible.application_code,
      'reference', visible.reference,
      'assignedAt', visible.assigned_at
    ) as item,
    count(*) over () as total_count
    from visible
    order by visible.sort_key desc
    offset (safe_page - 1) * safe_size
    limit safe_size
  ) as page_rows;

  return jsonb_build_object(
    'items', coalesce(items, '[]'::jsonb),
    'page', safe_page,
    'pageSize', safe_size,
    'total', coalesce(total, 0),
    'counts', counts,
    'settings', public.serial_settings_document()
  );
end;
$$;

create or replace function public.list_issued_serials(
  search text,
  page_number integer,
  page_size integer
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
  items jsonb;
  total bigint;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('client') then
    raise exception 'Not allowed.';
  end if;
  if term = '' then
    term := null;
  end if;

  with visible as (
    select inventory.serial, persons.code as person_code,
           trim(both ' ' from concat_ws(' ', persons.first_name, nullif(persons.middle_name, ''), persons.last_name, nullif(persons.suffix, ''))) as person_name,
           applications.code as application_code, applications.reference, assignments.assigned_at
    from public.serial_number_assignments assignments
    join public.serial_number_inventory inventory on inventory.id = assignments.inventory_id
    join public.application_persons persons on persons.id = assignments.person_id
    join public.applications on applications.id = assignments.application_id
    where applications.client_user_id = auth.uid()
      and applications.deleted_at is null
      and persons.deleted_at is null
      and (
        term is null
        or inventory.serial ilike '%' || term || '%'
        or persons.first_name ilike '%' || term || '%'
        or persons.last_name ilike '%' || term || '%'
        or coalesce(applications.reference, '') ilike '%' || term || '%'
      )
  )
  select coalesce(jsonb_agg(page_rows.item), '[]'::jsonb), coalesce(max(page_rows.total_count), 0)
  into items, total
  from (
    select jsonb_build_object(
      'serial', visible.serial,
      'personCode', visible.person_code,
      'personName', visible.person_name,
      'applicationCode', visible.application_code,
      'reference', visible.reference,
      'assignedAt', visible.assigned_at
    ) as item,
    count(*) over () as total_count
    from visible
    order by visible.assigned_at desc
    offset (safe_page - 1) * safe_size
    limit safe_size
  ) as page_rows;

  return jsonb_build_object(
    'items', coalesce(items, '[]'::jsonb),
    'page', safe_page,
    'pageSize', safe_size,
    'total', coalesce(total, 0)
  );
end;
$$;

create or replace function public.application_serials(application_code uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;
  select id into target from public.applications where code = application_code and deleted_at is null;
  if target is null or not public.can_read_application(target) then
    raise exception 'Application not found.';
  end if;
  return public.application_serial_rows(target);
end;
$$;

create or replace function public.issue_application_serials(
  application_code uuid,
  request_address text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  person_count integer;
  assigned_count integer;
  person_row record;
  inventory_id uuid;
  next_status text;
  history_comment text;
  issuance_order text;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('final_verifier') or not public.has_permission('serials.issue') then
    raise exception 'Not allowed.';
  end if;

  select * into application_row
  from public.applications
  where code = application_code and deleted_at is null
  for update;
  if not found then
    raise exception 'Application not found.';
  end if;
  if not public.final_verifier_can_read(application_row.id) then
    raise exception 'Application not found.';
  end if;

  select count(*) into person_count
  from public.application_persons
  where application_id = application_row.id and deleted_at is null;
  if person_count = 0 then
    raise exception 'Add at least one individual before issuing serial numbers.';
  end if;

  select count(*) into assigned_count
  from public.serial_number_assignments assignments
  join public.application_persons persons on persons.id = assignments.person_id
  where assignments.application_id = application_row.id and persons.deleted_at is null;

  if application_row.status <> 'awaiting_serial_issuance' then
    if assigned_count = person_count then
      return public.application_serial_rows(application_row.id);
    end if;
    raise exception 'This application is not waiting for serial issuance.';
  end if;

  for person_row in
    select persons.id
    from public.application_persons persons
    where persons.application_id = application_row.id and persons.deleted_at is null
      and not exists (
        select 1 from public.serial_number_assignments
        where person_id = persons.id
      )
    order by persons.sequence
  loop
    inventory_id := null;
    select inventory.id into inventory_id
    from public.serial_number_inventory inventory
    where inventory.state = 'available'
    order by inventory.sort_key
    limit 1
    for update;
    if not found or inventory_id is null then
      raise exception 'Not enough serial numbers are available.';
    end if;
    update public.serial_number_inventory set state = 'assigned' where id = inventory_id;
    insert into public.serial_number_assignments (inventory_id, application_id, person_id, assigned_by)
    values (inventory_id, application_row.id, person_row.id, auth.uid());
  end loop;

  select coalesce(value #>> '{}', 'sign_then_issue') into issuance_order
  from public.system_settings where key = 'issuance_order';
  if issuance_order = 'issue_then_sign' then
    next_status := 'awaiting_signature';
    history_comment := 'Serial numbers issued. Waiting for signature.';
  else
    next_status := 'completed';
    history_comment := 'Serial numbers issued. The application is complete.';
  end if;

  update public.applications set status = next_status where id = application_row.id;
  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (application_row.id, 'awaiting_serial_issuance', next_status, auth.uid(), history_comment);
  insert into public.notifications (user_id, title, body)
  values (
    application_row.client_user_id,
    'Serial numbers issued',
    'Application ' || coalesce(application_row.reference, 'your application') || ' now has a serial number for each individual.'
  );
  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'application.issue_serials',
    'application',
    application_code::text,
    jsonb_build_object('status', 'awaiting_serial_issuance'),
    jsonb_build_object('status', next_status, 'count', person_count),
    public.request_ip(request_address)
  );

  return public.application_serial_rows(application_row.id);
end;
$$;

create or replace function public.void_serial_number(
  serial_value text,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_state text;
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() or not public.has_permission('serials.manage') then
    raise exception 'Not allowed.';
  end if;
  if serial_value !~ '^[A-Za-z0-9][A-Za-z0-9-]{2,39}$' then
    raise exception 'Choose a valid serial number.';
  end if;

  select state into current_state
  from public.serial_number_inventory
  where serial = serial_value
  for update;
  if not found then
    raise exception 'Serial number not found.';
  end if;
  if current_state <> 'available' then
    raise exception 'Only an available serial number can be voided.';
  end if;

  update public.serial_number_inventory set state = 'voided' where serial = serial_value;
  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'serial.void',
    'serial_inventory',
    serial_value,
    jsonb_build_object('state', 'available'),
    jsonb_build_object('state', 'voided'),
    public.request_ip(request_address)
  );
end;
$$;

revoke all on function public.serial_settings_document() from public, anon, authenticated;
revoke all on function public.application_serial_rows(uuid) from public, anon, authenticated;
revoke all on function public.save_serial_settings(text, text, bigint, integer, text, boolean, text) from public, anon;
revoke all on function public.generate_serial_numbers(integer, text) from public, anon;
revoke all on function public.preview_serial_numbers(text[]) from public, anon;
revoke all on function public.import_serial_numbers(text, text[], text) from public, anon;
revoke all on function public.list_serial_inventory(text, text, integer, integer) from public, anon;
revoke all on function public.list_issued_serials(text, integer, integer) from public, anon;
revoke all on function public.application_serials(uuid) from public, anon;
revoke all on function public.issue_application_serials(uuid, text) from public, anon;
revoke all on function public.void_serial_number(text, text) from public, anon;

grant execute on function public.save_serial_settings(text, text, bigint, integer, text, boolean, text) to authenticated;
grant execute on function public.generate_serial_numbers(integer, text) to authenticated;
grant execute on function public.preview_serial_numbers(text[]) to authenticated;
grant execute on function public.import_serial_numbers(text, text[], text) to authenticated;
grant execute on function public.list_serial_inventory(text, text, integer, integer) to authenticated;
grant execute on function public.list_issued_serials(text, integer, integer) to authenticated;
grant execute on function public.application_serials(uuid) to authenticated;
grant execute on function public.issue_application_serials(uuid, text) to authenticated;
grant execute on function public.void_serial_number(text, text) to authenticated;

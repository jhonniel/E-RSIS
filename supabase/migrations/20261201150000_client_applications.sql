-- Client application workflow.
-- Verifier decisions, signing, and serial issuance are not part of this migration.

create table public.application_reference_counters (
  year integer primary key check (year between 2000 and 9999),
  next_value bigint not null check (next_value > 0)
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'application-documents',
  'application-documents',
  false,
  52428800,
  array['application/pdf', 'image/png', 'image/jpeg']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.assert_application_editor(target uuid)
returns public.applications
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('client') then
    raise exception 'Not allowed.';
  end if;

  select * into application_row
  from public.applications
  where id = target
    and deleted_at is null
  for update;

  if application_row.id is null then
    raise exception 'Application not found.';
  end if;

  if application_row.client_user_id <> auth.uid() then
    raise exception 'Not allowed.';
  end if;

  if application_row.status not in ('draft', 'returned_for_correction') then
    raise exception 'Application is not editable.';
  end if;

  return application_row;
end;
$$;

create or replace function public.create_application(request_address text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  application_id uuid;
  application_code uuid;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('client') then
    raise exception 'Not allowed.';
  end if;

  insert into public.applications (client_user_id, status)
  values (auth.uid(), 'draft')
  returning id, code into application_id, application_code;

  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (application_id, null, 'draft', auth.uid(), 'Draft created');

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'application.create',
    'application',
    application_code::text,
    jsonb_build_object('status', 'draft'),
    public.request_ip(request_address)
  );

  return application_code;
end;
$$;

create or replace function public.save_application_person(
  application_code uuid,
  person_code uuid,
  first_name text,
  middle_name text,
  last_name text,
  suffix text,
  date_of_birth date,
  place_of_birth text,
  sex text,
  civil_status text,
  nationality text,
  address text,
  contact_number text,
  email text,
  field_values jsonb,
  request_address text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  person_id uuid;
  result_code uuid;
  next_sequence integer;
  entry jsonb;
  field_row public.application_fields;
begin
  select id into person_id
  from public.applications
  where code = application_code
    and deleted_at is null;

  if person_id is null then
    raise exception 'Application not found.';
  end if;

  application_row := public.assert_application_editor(person_id);
  person_id := null;

  if char_length(btrim(first_name)) = 0 or char_length(btrim(last_name)) = 0 then
    raise exception 'A first and last name are required.';
  end if;
  if char_length(btrim(first_name)) > 80 or char_length(btrim(last_name)) > 80 then
    raise exception 'Use 80 characters or fewer.';
  end if;
  if date_of_birth is not null and date_of_birth > current_date then
    raise exception 'Date of birth cannot be in the future.';
  end if;
  if sex is not null and btrim(sex) <> '' and sex not in ('Female', 'Male', 'Intersex') then
    raise exception 'Choose a valid sex.';
  end if;
  if civil_status is not null and btrim(civil_status) <> '' and civil_status not in ('Single', 'Married', 'Widowed', 'Separated', 'Divorced') then
    raise exception 'Choose a valid civil status.';
  end if;
  if email is not null and btrim(email) <> '' and btrim(email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email address.';
  end if;

  if person_code is null then
    select count(*) into next_sequence
    from public.application_persons
    where application_id = application_row.id
      and deleted_at is null;
    if next_sequence >= 100 then
      raise exception 'This application already has the maximum number of individuals.';
    end if;

    select coalesce(max(sequence), 0) + 1 into next_sequence
    from public.application_persons
    where application_id = application_row.id;

    insert into public.application_persons (
      application_id, sequence, first_name, middle_name, last_name, suffix,
      date_of_birth, place_of_birth, sex, civil_status, nationality, address, contact_number, email
    )
    values (
      application_row.id,
      next_sequence,
      btrim(first_name),
      nullif(btrim(coalesce(middle_name, '')), ''),
      btrim(last_name),
      nullif(btrim(coalesce(suffix, '')), ''),
      date_of_birth,
      nullif(btrim(coalesce(place_of_birth, '')), ''),
      nullif(btrim(coalesce(sex, '')), ''),
      nullif(btrim(coalesce(civil_status, '')), ''),
      nullif(btrim(coalesce(nationality, '')), ''),
      nullif(btrim(coalesce(address, '')), ''),
      nullif(btrim(coalesce(contact_number, '')), ''),
      nullif(btrim(coalesce(email, '')), '')
    )
    returning id, code into person_id, result_code;
  else
    update public.application_persons
    set first_name = btrim(first_name),
        middle_name = nullif(btrim(coalesce(middle_name, '')), ''),
        last_name = btrim(last_name),
        suffix = nullif(btrim(coalesce(suffix, '')), ''),
        date_of_birth = date_of_birth,
        place_of_birth = nullif(btrim(coalesce(place_of_birth, '')), ''),
        sex = nullif(btrim(coalesce(sex, '')), ''),
        civil_status = nullif(btrim(coalesce(civil_status, '')), ''),
        nationality = nullif(btrim(coalesce(nationality, '')), ''),
        address = nullif(btrim(coalesce(address, '')), ''),
        contact_number = nullif(btrim(coalesce(contact_number, '')), ''),
        email = nullif(btrim(coalesce(email, '')), '')
    where code = person_code
      and application_id = application_row.id
      and deleted_at is null
    returning id, code into person_id, result_code;

    if person_id is null then
      raise exception 'Individual not found.';
    end if;
  end if;

  delete from public.application_field_values
  where application_person_id = person_id
    and field_id in (select id from public.application_fields where active);

  for entry in select value from jsonb_array_elements(coalesce(field_values, '[]'::jsonb))
  loop
    select * into field_row
    from public.application_fields
    where code = (entry->>'fieldCode')::uuid
      and active;

    if not found then
      raise exception 'Field not found.';
    end if;

    if nullif(btrim(coalesce(entry->>'value', '')), '') is not null then
      insert into public.application_field_values (application_person_id, field_id, value)
      values (person_id, field_row.id, btrim(entry->>'value'));
    end if;
  end loop;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'application.person_save',
    'application',
    application_code::text,
    jsonb_build_object('person', result_code, 'lastName', btrim(last_name)),
    public.request_ip(request_address)
  );

  return result_code;
end;
$$;

create or replace function public.remove_application_person(
  application_code uuid,
  person_code uuid,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  person_id uuid;
begin
  select id into person_id from public.applications where code = application_code and deleted_at is null;
  if person_id is null then
    raise exception 'Application not found.';
  end if;
  application_row := public.assert_application_editor(person_id);

  update public.application_persons
  set deleted_at = now()
  where code = person_code
    and application_id = application_row.id
    and deleted_at is null
  returning id into person_id;

  if person_id is null then
    raise exception 'Individual not found.';
  end if;

  update public.application_documents
  set deleted_at = now()
  where person_id = person_id
    and deleted_at is null;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'application.person_remove',
    'application',
    application_code::text,
    jsonb_build_object('person', person_code),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.submit_application(
  application_code uuid,
  request_address text
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  target uuid;
  reference_text text;
  sequence_value bigint;
  reference_year integer;
  missing_required boolean;
begin
  select id into target from public.applications where code = application_code and deleted_at is null;
  if target is null then
    raise exception 'Application not found.';
  end if;
  application_row := public.assert_application_editor(target);

  if not exists (
    select 1 from public.application_persons
    where application_id = application_row.id
      and deleted_at is null
  ) then
    raise exception 'Add at least one individual before submitting.';
  end if;

  select exists (
    select 1
    from public.application_persons
    join public.application_fields on application_fields.active and application_fields.required
    left join public.application_field_values
      on application_field_values.application_person_id = application_persons.id
     and application_field_values.field_id = application_fields.id
    where application_persons.application_id = application_row.id
      and application_persons.deleted_at is null
      and nullif(btrim(coalesce(application_field_values.value, '')), '') is null
  ) into missing_required;

  if missing_required then
    raise exception 'Complete the required fields.';
  end if;

  if application_row.reference is null then
    reference_year := extract(year from now())::integer;
    insert into public.application_reference_counters (year, next_value)
    values (reference_year, 1)
    on conflict (year) do update
      set next_value = public.application_reference_counters.next_value + 1
    returning next_value into sequence_value;

    reference_text := 'E-RSIS-' || reference_year::text || '-' || lpad(sequence_value::text, 6, '0');
  else
    reference_text := application_row.reference;
  end if;

  update public.applications
  set status = 'submitted',
      reference = reference_text,
      submitted_at = coalesce(submitted_at, now())
  where id = application_row.id;

  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (
    application_row.id,
    application_row.status,
    'submitted',
    auth.uid(),
    case when application_row.status = 'returned_for_correction' then 'Resubmitted' else 'Submitted' end
  );

  insert into public.notifications (user_id, title, body)
  values (
    auth.uid(),
    'Application submitted',
    'Application ' || reference_text || ' was submitted and is waiting for verification.'
  );

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'application.submit',
    'application',
    application_code::text,
    jsonb_build_object('status', application_row.status),
    jsonb_build_object('status', 'submitted', 'reference', reference_text),
    public.request_ip(request_address)
  );

  return reference_text;
end;
$$;

create or replace function public.record_application_document(
  application_code uuid,
  document_code uuid,
  person_code uuid,
  storage_path text,
  file_name text,
  mime_type text,
  size_bytes bigint,
  sha256 text,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  target uuid;
  linked_person uuid;
  document_count integer;
begin
  select id into target from public.applications where code = application_code and deleted_at is null;
  if target is null then
    raise exception 'Application not found.';
  end if;
  application_row := public.assert_application_editor(target);

  if storage_path <> application_code::text || '/' || document_code::text || '/' || file_name then
    raise exception 'Invalid document path.';
  end if;
  if file_name !~ '^[A-Za-z0-9._-]{1,120}$' or position('..' in file_name) > 0 then
    raise exception 'Invalid document path.';
  end if;
  if mime_type not in ('application/pdf', 'image/png', 'image/jpeg') then
    raise exception 'Invalid document path.';
  end if;
  if size_bytes < 1 or size_bytes > 52428800 then
    raise exception 'Invalid document path.';
  end if;
  if sha256 is null or sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid document path.';
  end if;

  if person_code is not null then
    select id into linked_person
    from public.application_persons
    where code = person_code
      and application_id = application_row.id
      and deleted_at is null;
    if linked_person is null then
      raise exception 'Individual not found.';
    end if;
  end if;

  select count(*) into document_count
  from public.application_documents
  where application_id = application_row.id
    and deleted_at is null;
  if document_count >= 30 then
    raise exception 'This application already has the maximum number of documents.';
  end if;

  insert into public.application_documents (
    code, application_id, person_id, storage_path, file_name, mime_type, size_bytes, sha256, uploaded_by
  )
  values (
    document_code, application_row.id, linked_person, storage_path, file_name, mime_type, size_bytes, lower(sha256), auth.uid()
  );

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'application.document_add',
    'application',
    application_code::text,
    jsonb_build_object('document', document_code, 'fileName', file_name, 'sizeBytes', size_bytes),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.remove_application_document(
  application_code uuid,
  document_code uuid,
  request_address text
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  target uuid;
  storage_path text;
begin
  select id into target from public.applications where code = application_code and deleted_at is null;
  if target is null then
    raise exception 'Application not found.';
  end if;
  application_row := public.assert_application_editor(target);

  update public.application_documents
  set deleted_at = now()
  where code = document_code
    and application_id = application_row.id
    and deleted_at is null
  returning application_documents.storage_path into storage_path;

  if storage_path is null then
    raise exception 'Document not found.';
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'application.document_remove',
    'application',
    application_code::text,
    jsonb_build_object('document', document_code),
    public.request_ip(request_address)
  );

  return storage_path;
end;
$$;

create or replace function public.application_document_path(
  application_code uuid,
  document_code uuid
) returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result text;
  visible boolean;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;

  select application_documents.storage_path,
         public.is_admin() or applications.client_user_id = auth.uid()
  into result, visible
  from public.application_documents
  join public.applications on applications.id = application_documents.application_id
  where application_documents.code = document_code
    and applications.code = application_code
    and application_documents.deleted_at is null
    and applications.deleted_at is null;

  if result is null or not visible then
    raise exception 'Document not found.';
  end if;

  return result;
end;
$$;

create or replace function public.list_applications(
  search text,
  status_filter text,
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
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;
  if not public.is_admin() and not public.has_role('client') then
    raise exception 'Not allowed.';
  end if;
  if term = '' then
    term := null;
  end if;

  with visible as (
    select applications.*
    from public.applications
    where applications.deleted_at is null
      and (public.is_admin() or applications.client_user_id = auth.uid())
  ),
  counted as (
    select status, count(*) as total_count
    from visible
    group by status
  )
  select coalesce(jsonb_object_agg(status, total_count), '{}'::jsonb)
  into counts
  from counted;

  with visible as (
    select applications.*
    from public.applications
    where applications.deleted_at is null
      and (public.is_admin() or applications.client_user_id = auth.uid())
      and (status_filter is null or status_filter = '' or applications.status = status_filter)
      and (
        term is null
        or coalesce(applications.reference, '') ilike '%' || term || '%'
        or exists (
          select 1 from public.application_persons
          where application_persons.application_id = applications.id
            and application_persons.deleted_at is null
            and (
              application_persons.first_name ilike '%' || term || '%'
              or application_persons.last_name ilike '%' || term || '%'
            )
        )
      )
  )
  select coalesce(jsonb_agg(page_rows.item), '[]'::jsonb), coalesce(max(page_rows.total_count), 0)
  into items, total
  from (
    select
      jsonb_build_object(
        'code', visible.code,
        'reference', visible.reference,
        'status', visible.status,
        'submittedAt', visible.submitted_at,
        'updatedAt', visible.updated_at,
        'personCount', (
          select count(*) from public.application_persons
          where application_id = visible.id and deleted_at is null
        ),
        'documentCount', (
          select count(*) from public.application_documents
          where application_id = visible.id and deleted_at is null
        ),
        'lastEvent', (
          select jsonb_build_object('label', coalesce(comment, to_status), 'at', created_at)
          from public.application_status_histories
          where application_id = visible.id
          order by created_at desc
          limit 1
        )
      ) as item,
      count(*) over () as total_count
    from visible
    order by visible.updated_at desc
    offset (safe_page - 1) * safe_size
    limit safe_size
  ) as page_rows;

  return jsonb_build_object(
    'items', coalesce(items, '[]'::jsonb),
    'page', safe_page,
    'pageSize', safe_size,
    'total', coalesce(total, 0),
    'counts', coalesce(counts, '{}'::jsonb)
  );
end;
$$;

create or replace function public.get_application(application_code uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  application_id uuid;
  owner uuid;
  payload jsonb;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;

  select id, client_user_id into application_id, owner
  from public.applications
  where code = application_code
    and deleted_at is null;

  if application_id is null then
    return null;
  end if;
  if not public.is_admin() and owner <> auth.uid() then
    raise exception 'Not allowed.';
  end if;

  select jsonb_build_object(
    'code', applications.code,
    'reference', applications.reference,
    'status', applications.status,
    'editable', applications.status in ('draft', 'returned_for_correction') and owner = auth.uid(),
    'submittedAt', applications.submitted_at,
    'updatedAt', applications.updated_at,
    'persons', coalesce((
      select jsonb_agg(person_row.item order by person_row.sequence)
      from (
        select
          application_persons.sequence,
          jsonb_build_object(
            'code', application_persons.code,
            'sequence', application_persons.sequence,
            'firstName', application_persons.first_name,
            'middleName', coalesce(application_persons.middle_name, ''),
            'lastName', application_persons.last_name,
            'suffix', coalesce(application_persons.suffix, ''),
            'dateOfBirth', coalesce(application_persons.date_of_birth::text, ''),
            'placeOfBirth', coalesce(application_persons.place_of_birth, ''),
            'sex', coalesce(application_persons.sex, ''),
            'civilStatus', coalesce(application_persons.civil_status, ''),
            'nationality', coalesce(application_persons.nationality, ''),
            'address', coalesce(application_persons.address, ''),
            'contactNumber', coalesce(application_persons.contact_number, ''),
            'email', coalesce(application_persons.email, ''),
            'fieldValues', coalesce((
              select jsonb_agg(jsonb_build_object(
                'fieldCode', application_fields.code,
                'key', application_fields.key,
                'label', application_fields.label,
                'value', application_field_values.value
              ))
              from public.application_field_values
              join public.application_fields on application_fields.id = application_field_values.field_id
              where application_field_values.application_person_id = application_persons.id
            ), '[]'::jsonb)
          ) as item
        from public.application_persons
        where application_id = applications.id
          and deleted_at is null
      ) as person_row
    ), '[]'::jsonb),
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', application_documents.code,
        'fileName', application_documents.file_name,
        'mimeType', application_documents.mime_type,
        'sizeBytes', application_documents.size_bytes,
        'personCode', persons.code,
        'createdAt', application_documents.created_at
      ) order by application_documents.created_at)
      from public.application_documents
      left join public.application_persons as persons on persons.id = application_documents.person_id
      where application_documents.application_id = applications.id
        and application_documents.deleted_at is null
    ), '[]'::jsonb),
    'fields', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', application_fields.code,
        'key', application_fields.key,
        'label', application_fields.label,
        'dataType', application_fields.data_type,
        'required', application_fields.required,
        'position', application_fields.position,
        'active', application_fields.active,
        'options', coalesce(application_fields.config->'options', '[]'::jsonb)
      ) order by application_fields.position, application_fields.label)
      from public.application_fields
      where application_fields.active
         or exists (
           select 1
           from public.application_field_values
           join public.application_persons on application_persons.id = application_field_values.application_person_id
           where application_field_values.field_id = application_fields.id
             and application_persons.application_id = applications.id
             and application_persons.deleted_at is null
         )
    ), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fromStatus', application_status_histories.from_status,
        'toStatus', application_status_histories.to_status,
        'comment', coalesce(application_status_histories.comment, ''),
        'actor', coalesce(actors.email, 'System'),
        'at', application_status_histories.created_at
      ) order by application_status_histories.created_at)
      from public.application_status_histories
      left join public.users as actors on actors.id = application_status_histories.actor_id
      where application_status_histories.application_id = applications.id
    ), '[]'::jsonb)
  )
  into payload
  from public.applications
  where applications.id = application_id;

  return payload;
end;
$$;

create or replace function public.list_application_documents()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  items jsonb;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('client') then
    raise exception 'Not allowed.';
  end if;

  select coalesce(jsonb_agg(item order by created_at desc), '[]'::jsonb)
  into items
  from (
    select
      application_documents.created_at,
      jsonb_build_object(
        'code', application_documents.code,
        'fileName', application_documents.file_name,
        'mimeType', application_documents.mime_type,
        'sizeBytes', application_documents.size_bytes,
        'personCode', persons.code,
        'createdAt', application_documents.created_at,
        'applicationCode', applications.code,
        'applicationReference', applications.reference
      ) as item
    from public.application_documents
    join public.applications on applications.id = application_documents.application_id
    left join public.application_persons as persons on persons.id = application_documents.person_id
    where applications.client_user_id = auth.uid()
      and applications.deleted_at is null
      and application_documents.deleted_at is null
  ) as rows;

  return coalesce(items, '[]'::jsonb);
end;
$$;

create or replace function public.list_application_fields()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;
  if not public.is_admin() and not public.has_role('client') then
    raise exception 'Not allowed.';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'code', code,
      'key', key,
      'label', label,
      'dataType', data_type,
      'required', required,
      'position', position,
      'active', active,
      'options', coalesce(config->'options', '[]'::jsonb)
    ) order by position, label)
    from public.application_fields
    where public.is_admin() or active
  ), '[]'::jsonb);
end;
$$;

create or replace function public.save_application_field(
  field_code uuid,
  field_key text,
  field_label text,
  data_type text,
  is_required boolean,
  field_position integer,
  is_active boolean,
  options jsonb,
  request_address text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  result_code uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;
  if data_type not in ('text', 'date', 'number', 'boolean', 'select') then
    raise exception 'Choose a valid field type.';
  end if;
  if char_length(btrim(field_label)) = 0 then
    raise exception 'Enter a label.';
  end if;

  if field_code is null then
    insert into public.application_fields (key, label, data_type, required, position, active, config)
    values (
      btrim(field_key),
      btrim(field_label),
      data_type,
      is_required,
      coalesce(field_position, 0),
      true,
      jsonb_build_object('options', coalesce(options, '[]'::jsonb))
    )
    returning code into result_code;
  else
    update public.application_fields
    set label = btrim(field_label),
        data_type = data_type,
        required = is_required,
        position = coalesce(field_position, 0),
        active = is_active,
        config = jsonb_build_object('options', coalesce(options, '[]'::jsonb))
    where code = field_code
    returning code into result_code;
    if result_code is null then
      raise exception 'Field not found.';
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'application.field_save',
    'application_field',
    result_code::text,
    jsonb_build_object('label', btrim(field_label), 'dataType', data_type, 'active', coalesce(is_active, true)),
    public.request_ip(request_address)
  );

  return result_code;
exception
  when unique_violation then
    raise exception 'A field with this key already exists.';
end;
$$;

create or replace function public.list_notifications()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'code', code,
      'title', title,
      'body', body,
      'readAt', read_at,
      'createdAt', created_at
    ) order by created_at desc)
    from public.notifications
    where user_id = auth.uid()
  ), '[]'::jsonb);
end;
$$;

create or replace function public.mark_notification_read(notification_code uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;

  update public.notifications
  set read_at = coalesce(read_at, now())
  where code = notification_code
    and user_id = auth.uid();

  if not found then
    raise exception 'Notification not found.';
  end if;
end;
$$;

revoke all on function public.assert_application_editor(uuid) from public, anon, authenticated;
revoke all on function public.create_application(text) from public, anon;
revoke all on function public.save_application_person(uuid, uuid, text, text, text, text, date, text, text, text, text, text, text, text, jsonb, text) from public, anon;
revoke all on function public.remove_application_person(uuid, uuid, text) from public, anon;
revoke all on function public.submit_application(uuid, text) from public, anon;
revoke all on function public.record_application_document(uuid, uuid, uuid, text, text, text, bigint, text, text) from public, anon;
revoke all on function public.remove_application_document(uuid, uuid, text) from public, anon;
revoke all on function public.application_document_path(uuid, uuid) from public, anon;
revoke all on function public.list_applications(text, text, integer, integer) from public, anon;
revoke all on function public.get_application(uuid) from public, anon;
revoke all on function public.list_application_documents() from public, anon;
revoke all on function public.list_application_fields() from public, anon;
revoke all on function public.save_application_field(uuid, text, text, text, boolean, integer, boolean, jsonb, text) from public, anon;
revoke all on function public.list_notifications() from public, anon;
revoke all on function public.mark_notification_read(uuid) from public, anon;

grant execute on function public.create_application(text) to authenticated;
grant execute on function public.save_application_person(uuid, uuid, text, text, text, text, date, text, text, text, text, text, text, text, jsonb, text) to authenticated;
grant execute on function public.remove_application_person(uuid, uuid, text) to authenticated;
grant execute on function public.submit_application(uuid, text) to authenticated;
grant execute on function public.record_application_document(uuid, uuid, uuid, text, text, text, bigint, text, text) to authenticated;
grant execute on function public.remove_application_document(uuid, uuid, text) to authenticated;
grant execute on function public.application_document_path(uuid, uuid) to authenticated;
grant execute on function public.list_applications(text, text, integer, integer) to authenticated;
grant execute on function public.get_application(uuid) to authenticated;
grant execute on function public.list_application_documents() to authenticated;
grant execute on function public.list_application_fields() to authenticated;
grant execute on function public.save_application_field(uuid, text, text, text, boolean, integer, boolean, jsonb, text) to authenticated;
grant execute on function public.list_notifications() to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;

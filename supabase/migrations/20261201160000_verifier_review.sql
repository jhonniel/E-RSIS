-- Verifier review, assignment, comments, and forward or return.
-- Final approval, signing, and serial issuance are not part of this migration.

alter table public.application_comments
  add column code uuid not null unique default gen_random_uuid();

create table public.application_field_checks (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  review_id uuid not null references public.application_reviews (id) on delete restrict,
  person_id uuid not null references public.application_persons (id) on delete restrict,
  field_key text not null,
  result text not null check (result in ('verified', 'correction')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (review_id, person_id, field_key)
);

create index application_field_checks_review_idx on public.application_field_checks (review_id);

create trigger application_field_checks_set_updated_at
  before update on public.application_field_checks
  for each row execute function public.set_updated_at();

create unique index application_assignments_active_verifier_uidx
  on public.application_assignments (application_id)
  where assignment_role = 'verifier' and released_at is null;

create or replace function public.verifier_can_read(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.applications
    where applications.id = target
      and applications.deleted_at is null
      and public.is_active_user()
      and public.has_role('verifier')
      and (
        applications.status = 'submitted'
        or exists (
          select 1
          from public.application_assignments
          where application_assignments.application_id = applications.id
            and application_assignments.assignee_id = auth.uid()
            and application_assignments.assignment_role = 'verifier'
        )
      )
  );
$$;

create or replace function public.can_read_application(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.applications
    where applications.id = target
      and applications.deleted_at is null
      and public.is_active_user()
      and (
        public.is_admin()
        or applications.client_user_id = auth.uid()
        or public.verifier_can_read(applications.id)
        or (
          public.has_role('final_verifier')
          and applications.status in (
            'awaiting_final_verification',
            'under_final_review',
            'approved',
            'awaiting_signature',
            'signature_completed',
            'awaiting_serial_issuance',
            'completed'
          )
        )
      )
  );
$$;

create or replace function public.begin_verification(
  target uuid,
  verifier_id uuid,
  actor_id uuid,
  history_comment text,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  review_id uuid;
begin
  select * into application_row
  from public.applications
  where id = target
    and deleted_at is null
  for update;

  if application_row.id is null then
    raise exception 'Application not found.';
  end if;
  if application_row.status not in ('submitted', 'under_verification') then
    raise exception 'Application is not waiting for verification.';
  end if;

  update public.application_assignments
  set released_at = now()
  where application_id = application_row.id
    and assignment_role = 'verifier'
    and released_at is null
    and assignee_id <> verifier_id;

  if not exists (
    select 1
    from public.application_assignments
    where application_id = application_row.id
      and assignee_id = verifier_id
      and assignment_role = 'verifier'
      and released_at is null
  ) then
    insert into public.application_assignments (application_id, assignee_id, assignment_role, assigned_by)
    values (application_row.id, verifier_id, 'verifier', actor_id);
  end if;

  select id into review_id
  from public.application_reviews
  where application_id = application_row.id
    and stage = 'verification'
    and decision = 'pending'
  order by created_at desc
  limit 1;

  if review_id is null then
    insert into public.application_reviews (application_id, reviewer_id, stage, decision)
    values (application_row.id, verifier_id, 'verification', 'pending');
  else
    update public.application_reviews
    set reviewer_id = verifier_id
    where id = review_id;
  end if;

  if application_row.status = 'submitted' then
    update public.applications
    set status = 'under_verification'
    where id = application_row.id;

    insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
    values (application_row.id, 'submitted', 'under_verification', actor_id, history_comment);

    insert into public.notifications (user_id, title, body)
    values (
      application_row.client_user_id,
      'Verification started',
      'Application ' || coalesce(application_row.reference, 'draft') || ' is under verification.'
    );
  else
    insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
    values (application_row.id, 'under_verification', 'under_verification', actor_id, history_comment);
  end if;

  if verifier_id <> actor_id then
    insert into public.notifications (user_id, title, body)
    values (
      verifier_id,
      'Application assigned',
      'Application ' || coalesce(application_row.reference, 'draft') || ' was assigned to you for verification.'
    );
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    actor_id,
    'application.verification_start',
    'application',
    application_row.code::text,
    jsonb_build_object('comment', history_comment),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.lock_verification_review(target uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  review_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('verifier') then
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
  if application_row.status <> 'under_verification' then
    raise exception 'Start the review before changing it.';
  end if;
  if not exists (
    select 1
    from public.application_assignments
    where application_id = application_row.id
      and assignee_id = auth.uid()
      and assignment_role = 'verifier'
      and released_at is null
  ) then
    raise exception 'Not allowed.';
  end if;

  select id into review_id
  from public.application_reviews
  where application_id = application_row.id
    and reviewer_id = auth.uid()
    and stage = 'verification'
    and decision = 'pending'
  order by created_at desc
  limit 1;

  if review_id is null then
    raise exception 'Start the review before changing it.';
  end if;

  return review_id;
end;
$$;

create or replace function public.claim_application(
  application_code uuid,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('verifier') then
    raise exception 'Not allowed.';
  end if;

  select id into target
  from public.applications
  where code = application_code
    and deleted_at is null
  for update;

  if target is null then
    raise exception 'Application not found.';
  end if;
  if exists (
    select 1
    from public.application_assignments
    where application_id = target
      and assignment_role = 'verifier'
      and released_at is null
  ) then
    raise exception 'This application is already under review.';
  end if;

  perform public.begin_verification(target, auth.uid(), auth.uid(), 'Verification started', request_address);
end;
$$;

create or replace function public.assign_application(
  application_code uuid,
  verifier_code uuid,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
  verifier_id uuid;
  active_assignee uuid;
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  select users.id into verifier_id
  from public.users
  join public.user_roles on user_roles.user_id = users.id
  join public.roles on roles.id = user_roles.role_id
  where users.code = verifier_code
    and users.status = 'active'
    and users.deleted_at is null
    and roles.code = 'verifier';

  if verifier_id is null then
    raise exception 'Choose an active verifier.';
  end if;

  select id into target
  from public.applications
  where code = application_code
    and deleted_at is null
  for update;

  if target is null then
    raise exception 'Application not found.';
  end if;

  select assignee_id into active_assignee
  from public.application_assignments
  where application_id = target
    and assignment_role = 'verifier'
    and released_at is null;

  if active_assignee = verifier_id then
    raise exception 'This verifier is already assigned.';
  end if;

  perform public.begin_verification(
    target,
    verifier_id,
    auth.uid(),
    case when active_assignee is null then 'Assigned for verification' else 'Reassigned for verification' end,
    request_address
  );
end;
$$;

create or replace function public.application_person_id(target uuid, person_code uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  person_id uuid;
begin
  if person_code is null then
    return null;
  end if;

  select id into person_id
  from public.application_persons
  where code = person_code
    and application_id = target
    and deleted_at is null;

  if person_id is null then
    raise exception 'Individual not found.';
  end if;
  return person_id;
end;
$$;

create or replace function public.field_key_allowed(target uuid, field_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select btrim(coalesce(field_key, '')) = ''
    or btrim(field_key) in (
      'first_name', 'middle_name', 'last_name', 'suffix', 'date_of_birth', 'place_of_birth',
      'sex', 'civil_status', 'nationality', 'address', 'contact_number', 'email'
    )
    or exists (
      select 1
      from public.application_fields
      where application_fields.key = btrim(field_key)
        and (
          application_fields.active
          or exists (
            select 1
            from public.application_field_values
            join public.application_persons on application_persons.id = application_field_values.application_person_id
            where application_field_values.field_id = application_fields.id
              and application_persons.application_id = target
              and application_persons.deleted_at is null
          )
        )
    );
$$;

create or replace function public.save_field_checks(
  application_code uuid,
  checks jsonb,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
  review_id uuid;
  entry jsonb;
  linked_person uuid;
  check_count integer := 0;
begin
  select id into target from public.applications where code = application_code and deleted_at is null;
  if target is null then
    raise exception 'Application not found.';
  end if;
  review_id := public.lock_verification_review(target);

  if jsonb_typeof(coalesce(checks, 'null'::jsonb)) <> 'array' or jsonb_array_length(checks) < 1 or jsonb_array_length(checks) > 100 then
    raise exception 'Choose a field result.';
  end if;

  for entry in select value from jsonb_array_elements(checks)
  loop
    check_count := check_count + 1;
    if coalesce(entry->>'result', '') not in ('verified', 'correction') then
      raise exception 'Choose a field result.';
    end if;
    if not public.field_key_allowed(target, entry->>'fieldKey') or btrim(coalesce(entry->>'fieldKey', '')) = '' then
      raise exception 'Choose a valid field.';
    end if;
    if char_length(btrim(coalesce(entry->>'note', ''))) > 500 then
      raise exception 'Use 500 characters or fewer.';
    end if;
    linked_person := public.application_person_id(target, nullif(entry->>'personCode', '')::uuid);
    if linked_person is null then
      raise exception 'Choose the individual for that field.';
    end if;

    insert into public.application_field_checks (review_id, person_id, field_key, result, note)
    values (
      review_id,
      linked_person,
      btrim(entry->>'fieldKey'),
      entry->>'result',
      nullif(btrim(coalesce(entry->>'note', '')), '')
    )
    on conflict (review_id, person_id, field_key)
    do update set result = excluded.result, note = excluded.note;
  end loop;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'application.field_check',
    'application',
    application_code::text,
    jsonb_build_object('count', check_count),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.add_application_comment(
  application_code uuid,
  person_code uuid,
  field_key text,
  comment_kind text,
  comment_body text,
  request_address text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
  review_id uuid;
  linked_person uuid;
  comment_code uuid;
begin
  if comment_kind not in ('comment', 'correction', 'document_request') then
    raise exception 'Choose a valid comment.';
  end if;
  if char_length(btrim(coalesce(comment_body, ''))) < 1 or char_length(btrim(comment_body)) > 2000 then
    raise exception 'Enter a comment.';
  end if;

  select id into target from public.applications where code = application_code and deleted_at is null;
  if target is null then
    raise exception 'Application not found.';
  end if;
  review_id := public.lock_verification_review(target);
  if not public.field_key_allowed(target, field_key) then
    raise exception 'Choose a valid field.';
  end if;
  if btrim(coalesce(field_key, '')) <> '' and person_code is null then
    raise exception 'Choose the individual for that field.';
  end if;
  linked_person := public.application_person_id(target, person_code);

  insert into public.application_comments (application_id, person_id, field_key, author_id, body, kind)
  values (
    target,
    linked_person,
    nullif(btrim(coalesce(field_key, '')), ''),
    auth.uid(),
    btrim(comment_body),
    comment_kind
  )
  returning code into comment_code;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'application.comment',
    'application',
    application_code::text,
    jsonb_build_object('comment', comment_code, 'kind', comment_kind),
    public.request_ip(request_address)
  );

  return comment_code;
end;
$$;

create or replace function public.return_application(
  application_code uuid,
  instructions text,
  person_code uuid,
  field_key text,
  request_documents boolean,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  target uuid;
  review_id uuid;
  history_comment text;
begin
  if char_length(btrim(coalesce(instructions, ''))) < 1 or char_length(btrim(instructions)) > 2000 then
    raise exception 'Enter correction instructions.';
  end if;

  select * into application_row
  from public.applications
  where code = application_code
    and deleted_at is null;
  if application_row.id is null then
    raise exception 'Application not found.';
  end if;
  target := application_row.id;
  review_id := public.lock_verification_review(target);

  perform public.add_application_comment(
    application_code,
    person_code,
    field_key,
    case when coalesce(request_documents, false) then 'document_request' else 'correction' end,
    instructions,
    request_address
  );

  update public.application_reviews
  set decision = 'correction'
  where id = review_id;

  update public.application_assignments
  set released_at = now()
  where application_id = target
    and assignee_id = auth.uid()
    and assignment_role = 'verifier'
    and released_at is null;

  update public.applications
  set status = 'returned_for_correction'
  where id = target;

  history_comment := case
    when coalesce(request_documents, false) then 'Additional documents requested'
    else 'Returned for correction'
  end;

  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (target, 'under_verification', 'returned_for_correction', auth.uid(), history_comment);

  insert into public.notifications (user_id, title, body)
  values (
    application_row.client_user_id,
    history_comment,
    left(btrim(instructions), 500)
  );

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'application.return',
    'application',
    application_code::text,
    jsonb_build_object('status', 'under_verification'),
    jsonb_build_object('status', 'returned_for_correction', 'documents', coalesce(request_documents, false)),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.forward_application(
  application_code uuid,
  review_comment text,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  target uuid;
  review_id uuid;
  review_started timestamptz;
begin
  if char_length(btrim(coalesce(review_comment, ''))) > 2000 then
    raise exception 'Use 2000 characters or fewer.';
  end if;

  select * into application_row
  from public.applications
  where code = application_code
    and deleted_at is null;
  if application_row.id is null then
    raise exception 'Application not found.';
  end if;
  target := application_row.id;
  review_id := public.lock_verification_review(target);

  select created_at into review_started
  from public.application_reviews
  where id = review_id;

  if exists (
    select 1
    from public.application_field_checks
    where review_id = review_id
      and result = 'correction'
  ) or exists (
    select 1
    from public.application_comments
    where application_id = target
      and kind in ('correction', 'document_request')
      and created_at >= review_started
  ) then
    raise exception 'Resolve the corrections before forwarding.';
  end if;

  if btrim(coalesce(review_comment, '')) <> '' then
    perform public.add_application_comment(application_code, null::uuid, null::text, 'comment', review_comment, request_address);
  end if;

  update public.application_reviews
  set decision = 'forward'
  where id = review_id;

  update public.application_assignments
  set released_at = now()
  where application_id = target
    and assignee_id = auth.uid()
    and assignment_role = 'verifier'
    and released_at is null;

  update public.applications
  set status = 'awaiting_final_verification'
  where id = target;

  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (target, 'under_verification', 'awaiting_final_verification', auth.uid(), 'Forwarded for final verification');

  insert into public.notifications (user_id, title, body)
  values (
    application_row.client_user_id,
    'Forwarded for final verification',
    'Application ' || coalesce(application_row.reference, 'your application') || ' was forwarded for final verification.'
  );

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'application.forward',
    'application',
    application_code::text,
    jsonb_build_object('status', 'under_verification'),
    jsonb_build_object('status', 'awaiting_final_verification'),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.list_verifier_applications(
  queue_name text,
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
  if auth.uid() is null or not public.is_active_user() or not public.has_role('verifier') then
    raise exception 'Not allowed.';
  end if;
  if queue_name not in ('queue', 'review', 'returned', 'forwarded', 'history') then
    raise exception 'Choose a valid queue.';
  end if;
  if term = '' then
    term := null;
  end if;

  select jsonb_build_object(
    'queue', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'submitted'
        and not exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignment_role = 'verifier'
            and released_at is null
        )
    ),
    'review', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'under_verification'
        and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'verifier'
            and released_at is null
        )
    ),
    'returned', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'returned_for_correction'
        and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'verifier'
        )
    ),
    'forwarded', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'awaiting_final_verification'
        and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'verifier'
        )
    ),
    'history', (
      select count(*) from public.applications
      where deleted_at is null
        and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'verifier'
        )
    )
  ) into counts;

  with visible as (
    select applications.*
    from public.applications
    where applications.deleted_at is null
      and public.verifier_can_read(applications.id)
      and (
        (queue_name = 'queue' and applications.status = 'submitted' and not exists (
          select 1 from public.application_assignments
          where application_id = applications.id and assignment_role = 'verifier' and released_at is null
        ))
        or (queue_name = 'review' and applications.status = 'under_verification' and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'verifier'
            and released_at is null
        ))
        or (queue_name = 'returned' and applications.status = 'returned_for_correction' and exists (
          select 1 from public.application_assignments
          where application_id = applications.id and assignee_id = auth.uid() and assignment_role = 'verifier'
        ))
        or (queue_name = 'forwarded' and applications.status = 'awaiting_final_verification' and exists (
          select 1 from public.application_assignments
          where application_id = applications.id and assignee_id = auth.uid() and assignment_role = 'verifier'
        ))
        or (queue_name = 'history' and exists (
          select 1 from public.application_assignments
          where application_id = applications.id and assignee_id = auth.uid() and assignment_role = 'verifier'
        ))
      )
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
    'counts', counts
  );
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
         public.is_admin()
           or applications.client_user_id = auth.uid()
           or public.verifier_can_read(applications.id)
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
  if public.is_admin() then
    null;
  elsif public.has_role('client') and owner = auth.uid() then
    null;
  elsif public.verifier_can_read(application_id) then
    null;
  else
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
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', application_comments.code,
        'body', application_comments.body,
        'kind', application_comments.kind,
        'fieldKey', coalesce(application_comments.field_key, ''),
        'personCode', persons.code,
        'author', coalesce(authors.email, 'Verifier'),
        'at', application_comments.created_at
      ) order by application_comments.created_at)
      from public.application_comments
      left join public.application_persons as persons on persons.id = application_comments.person_id
      left join public.users as authors on authors.id = application_comments.author_id
      where application_comments.application_id = applications.id
    ), '[]'::jsonb),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', application_field_checks.code,
        'personCode', persons.code,
        'fieldKey', application_field_checks.field_key,
        'result', application_field_checks.result,
        'note', coalesce(application_field_checks.note, ''),
        'reviewer', coalesce(reviewers.email, 'Verifier'),
        'current', application_reviews.decision = 'pending' and application_reviews.stage = 'verification',
        'at', application_field_checks.updated_at
      ) order by application_field_checks.updated_at)
      from public.application_field_checks
      join public.application_reviews on application_reviews.id = application_field_checks.review_id
      join public.application_persons as persons on persons.id = application_field_checks.person_id
      left join public.users as reviewers on reviewers.id = application_reviews.reviewer_id
      where application_reviews.application_id = applications.id
    ), '[]'::jsonb),
    'review', jsonb_build_object(
      'canClaim',
        public.has_role('verifier')
        and applications.status = 'submitted'
        and not exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignment_role = 'verifier'
            and released_at is null
        ),
      'canReview',
        applications.status = 'under_verification'
        and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'verifier'
            and released_at is null
        ),
      'assignee', (
        select users.email
        from public.application_assignments
        join public.users on users.id = application_assignments.assignee_id
        where application_assignments.application_id = applications.id
          and application_assignments.assignment_role = 'verifier'
          and application_assignments.released_at is null
        limit 1
      ),
      'blocksForward', exists (
        select 1
        from public.application_field_checks
        join public.application_reviews on application_reviews.id = application_field_checks.review_id
        where application_reviews.application_id = applications.id
          and application_reviews.stage = 'verification'
          and application_reviews.decision = 'pending'
          and application_field_checks.result = 'correction'
      ) or exists (
        select 1
        from public.application_comments
        where application_comments.application_id = applications.id
          and application_comments.kind in ('correction', 'document_request')
          and application_comments.created_at >= coalesce((
            select created_at
            from public.application_reviews
            where application_id = applications.id
              and stage = 'verification'
              and decision = 'pending'
            order by created_at desc
            limit 1
          ), application_comments.created_at)
      )
    )
  )
  into payload
  from public.applications
  where applications.id = application_id;

  return payload;
end;
$$;

alter table public.application_field_checks enable row level security;
alter table public.application_field_checks force row level security;

create policy field_checks_select on public.application_field_checks
for select to authenticated
using (
  exists (
    select 1
    from public.application_reviews
    where application_reviews.id = application_field_checks.review_id
      and public.can_read_application(application_reviews.application_id)
  )
);

grant select on public.application_field_checks to authenticated;

revoke all on function public.verifier_can_read(uuid) from public, anon, authenticated;
revoke all on function public.begin_verification(uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.lock_verification_review(uuid) from public, anon, authenticated;
revoke all on function public.application_person_id(uuid, uuid) from public, anon, authenticated;
revoke all on function public.field_key_allowed(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_application(uuid, text) from public, anon;
revoke all on function public.assign_application(uuid, uuid, text) from public, anon;
revoke all on function public.save_field_checks(uuid, jsonb, text) from public, anon;
revoke all on function public.add_application_comment(uuid, uuid, text, text, text, text) from public, anon;
revoke all on function public.return_application(uuid, text, uuid, text, boolean, text) from public, anon;
revoke all on function public.forward_application(uuid, text, text) from public, anon;
revoke all on function public.list_verifier_applications(text, text, integer, integer) from public, anon;

grant execute on function public.claim_application(uuid, text) to authenticated;
grant execute on function public.assign_application(uuid, uuid, text) to authenticated;
grant execute on function public.save_field_checks(uuid, jsonb, text) to authenticated;
grant execute on function public.add_application_comment(uuid, uuid, text, text, text, text) to authenticated;
grant execute on function public.return_application(uuid, text, uuid, text, boolean, text) to authenticated;
grant execute on function public.forward_application(uuid, text, text) to authenticated;
grant execute on function public.list_verifier_applications(text, text, integer, integer) to authenticated;

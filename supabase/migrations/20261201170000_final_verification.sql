-- Final verification decisions.
-- Cryptographic signing and serial issuance are not part of this migration.

create unique index application_assignments_active_final_verifier_uidx
  on public.application_assignments (application_id)
  where assignment_role = 'final_verifier' and released_at is null;

create or replace function public.final_verifier_can_read(target uuid)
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
      and public.has_role('final_verifier')
      and (
        applications.status in (
          'awaiting_final_verification',
          'under_final_review',
          'approved',
          'awaiting_signature',
          'signature_completed',
          'awaiting_serial_issuance',
          'completed'
        )
        or exists (
          select 1
          from public.application_assignments
          where application_assignments.application_id = applications.id
            and application_assignments.assignee_id = auth.uid()
            and application_assignments.assignment_role = 'final_verifier'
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
        or public.final_verifier_can_read(applications.id)
      )
  );
$$;

create or replace function public.latest_final_decision(target uuid, reviewer uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select decision
  from public.application_reviews
  where application_id = target
    and stage = 'final'
    and reviewer_id = reviewer
  order by created_at desc
  limit 1;
$$;

create or replace function public.begin_final_review(
  target uuid,
  final_verifier_id uuid,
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
  if application_row.status not in ('awaiting_final_verification', 'under_final_review') then
    raise exception 'Application is not waiting for final review.';
  end if;

  update public.application_assignments
  set released_at = now()
  where application_id = application_row.id
    and assignment_role = 'final_verifier'
    and released_at is null
    and assignee_id <> final_verifier_id;

  if not exists (
    select 1
    from public.application_assignments
    where application_id = application_row.id
      and assignee_id = final_verifier_id
      and assignment_role = 'final_verifier'
      and released_at is null
  ) then
    insert into public.application_assignments (application_id, assignee_id, assignment_role, assigned_by)
    values (application_row.id, final_verifier_id, 'final_verifier', actor_id);
  end if;

  select id into review_id
  from public.application_reviews
  where application_id = application_row.id
    and stage = 'final'
    and decision = 'pending'
  order by created_at desc
  limit 1;

  if review_id is null then
    insert into public.application_reviews (application_id, reviewer_id, stage, decision)
    values (application_row.id, final_verifier_id, 'final', 'pending');
  else
    update public.application_reviews
    set reviewer_id = final_verifier_id
    where id = review_id;
  end if;

  if application_row.status = 'awaiting_final_verification' then
    update public.applications
    set status = 'under_final_review'
    where id = application_row.id;

    insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
    values (application_row.id, 'awaiting_final_verification', 'under_final_review', actor_id, history_comment);

    insert into public.notifications (user_id, title, body)
    values (
      application_row.client_user_id,
      'Final review started',
      'Application ' || coalesce(application_row.reference, 'your application') || ' is under final review.'
    );
  else
    insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
    values (application_row.id, 'under_final_review', 'under_final_review', actor_id, history_comment);
  end if;

  if final_verifier_id <> actor_id then
    insert into public.notifications (user_id, title, body)
    values (
      final_verifier_id,
      'Application assigned',
      'Application ' || coalesce(application_row.reference, 'your application') || ' was assigned to you for final review.'
    );
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    actor_id,
    'application.final_review_start',
    'application',
    application_row.code::text,
    jsonb_build_object('comment', history_comment),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.lock_final_review(target uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  review_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('final_verifier') then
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
  if application_row.status <> 'under_final_review' then
    raise exception 'Start the final review before deciding.';
  end if;
  if not exists (
    select 1
    from public.application_assignments
    where application_id = application_row.id
      and assignee_id = auth.uid()
      and assignment_role = 'final_verifier'
      and released_at is null
  ) then
    raise exception 'Not allowed.';
  end if;

  select id into review_id
  from public.application_reviews
  where application_id = application_row.id
    and reviewer_id = auth.uid()
    and stage = 'final'
    and decision = 'pending'
  order by created_at desc
  limit 1;

  if review_id is null then
    raise exception 'Start the final review before deciding.';
  end if;

  return review_id;
end;
$$;

create or replace function public.claim_final_application(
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
  if auth.uid() is null or not public.is_active_user() or not public.has_role('final_verifier') then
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
      and assignment_role = 'final_verifier'
      and released_at is null
  ) then
    raise exception 'This application is already under final review.';
  end if;

  perform public.begin_final_review(target, auth.uid(), auth.uid(), 'Final review started', request_address);
end;
$$;

create or replace function public.assign_final_application(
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
  final_verifier_id uuid;
  active_assignee uuid;
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  select users.id into final_verifier_id
  from public.users
  join public.user_roles on user_roles.user_id = users.id
  join public.roles on roles.id = user_roles.role_id
  where users.code = verifier_code
    and users.status = 'active'
    and users.deleted_at is null
    and roles.code = 'final_verifier';

  if final_verifier_id is null then
    raise exception 'Choose an active final verifier.';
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
    and assignment_role = 'final_verifier'
    and released_at is null;

  if active_assignee = final_verifier_id then
    raise exception 'This final verifier is already assigned.';
  end if;

  perform public.begin_final_review(
    target,
    final_verifier_id,
    auth.uid(),
    case when active_assignee is null then 'Assigned for final review' else 'Reassigned for final review' end,
    request_address
  );
end;
$$;

create or replace function public.final_approve_application(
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
  next_status text;
  history_comment text;
  issuance_order text;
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
  review_id := public.lock_final_review(target);

  select coalesce(value #>> '{}', 'sign_then_issue') into issuance_order
  from public.system_settings
  where key = 'issuance_order';

  if issuance_order = 'issue_then_sign' then
    next_status := 'awaiting_serial_issuance';
    history_comment := 'Final approval recorded. Waiting for a serial number.';
  else
    next_status := 'awaiting_signature';
    history_comment := 'Final approval recorded. Waiting for signature.';
  end if;

  if btrim(coalesce(review_comment, '')) <> '' then
    insert into public.application_comments (application_id, author_id, body, kind)
    values (target, auth.uid(), btrim(review_comment), 'comment');
  end if;

  update public.application_reviews
  set decision = 'approve'
  where id = review_id;

  update public.application_assignments
  set released_at = now()
  where application_id = target
    and assignee_id = auth.uid()
    and assignment_role = 'final_verifier'
    and released_at is null;

  update public.applications
  set status = next_status
  where id = target;

  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (target, 'under_final_review', next_status, auth.uid(), history_comment);

  insert into public.notifications (user_id, title, body)
  values (
    application_row.client_user_id,
    'Application approved',
    'Application ' || coalesce(application_row.reference, 'your application') || ' was approved. ' || history_comment
  );

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'application.final_approve',
    'application',
    application_code::text,
    jsonb_build_object('status', 'under_final_review'),
    jsonb_build_object('status', next_status),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.return_to_verifier(
  application_code uuid,
  instructions text,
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
  previous_verifier uuid;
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
  review_id := public.lock_final_review(target);

  insert into public.application_comments (application_id, author_id, body, kind)
  values (target, auth.uid(), btrim(instructions), 'correction');

  update public.application_reviews set decision = 'return_to_verifier' where id = review_id;

  update public.application_assignments
  set released_at = now()
  where application_id = target
    and assignee_id = auth.uid()
    and assignment_role = 'final_verifier'
    and released_at is null;

  update public.applications set status = 'submitted' where id = target;

  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (target, 'under_final_review', 'submitted', auth.uid(), 'Returned to verifier');

  insert into public.notifications (user_id, title, body)
  values (application_row.client_user_id, 'Returned to verifier', left(btrim(instructions), 500));

  select assignee_id into previous_verifier
  from public.application_assignments
  where application_id = target
    and assignment_role = 'verifier'
  order by assigned_at desc
  limit 1;

  if previous_verifier is not null then
    insert into public.notifications (user_id, title, body)
    values (
      previous_verifier,
      'Returned for verification',
      'Application ' || coalesce(application_row.reference, 'an application') || ' was returned for another verification.'
    );
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'application.return_to_verifier',
    'application',
    application_code::text,
    jsonb_build_object('status', 'under_final_review'),
    jsonb_build_object('status', 'submitted'),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.return_to_client(
  application_code uuid,
  instructions text,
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
  review_id := public.lock_final_review(target);

  insert into public.application_comments (application_id, author_id, body, kind)
  values (
    target,
    auth.uid(),
    btrim(instructions),
    case when coalesce(request_documents, false) then 'document_request' else 'correction' end
  );

  update public.application_reviews set decision = 'return_to_client' where id = review_id;

  update public.application_assignments
  set released_at = now()
  where application_id = target
    and assignee_id = auth.uid()
    and assignment_role = 'final_verifier'
    and released_at is null;

  update public.applications set status = 'returned_for_correction' where id = target;

  history_comment := case
    when coalesce(request_documents, false) then 'Additional documents requested'
    else 'Returned to client'
  end;

  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (target, 'under_final_review', 'returned_for_correction', auth.uid(), history_comment);

  insert into public.notifications (user_id, title, body)
  values (application_row.client_user_id, history_comment, left(btrim(instructions), 500));

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'application.return_to_client',
    'application',
    application_code::text,
    jsonb_build_object('status', 'under_final_review'),
    jsonb_build_object('status', 'returned_for_correction', 'documents', coalesce(request_documents, false)),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.list_final_applications(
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
  if auth.uid() is null or not public.is_active_user() or not public.has_role('final_verifier') then
    raise exception 'Not allowed.';
  end if;
  if queue_name not in ('queue', 'review', 'returned', 'approved', 'signature') then
    raise exception 'Choose a valid queue.';
  end if;
  if term = '' then
    term := null;
  end if;

  select jsonb_build_object(
    'queue', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'awaiting_final_verification'
        and not exists (
          select 1 from public.application_assignments
          where application_id = applications.id and assignment_role = 'final_verifier' and released_at is null
        )
    ),
    'review', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'under_final_review'
        and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'final_verifier'
            and released_at is null
        )
    ),
    'returned', (
      select count(*) from public.applications
      where deleted_at is null
        and (
          (status = 'returned_for_correction' and public.latest_final_decision(id, auth.uid()) = 'return_to_client')
          or (status = 'submitted' and public.latest_final_decision(id, auth.uid()) = 'return_to_verifier')
        )
    ),
    'approved', (
      select count(*) from public.applications
      where deleted_at is null
        and public.latest_final_decision(id, auth.uid()) = 'approve'
        and status in ('approved', 'awaiting_signature', 'signature_completed', 'awaiting_serial_issuance', 'completed')
    ),
    'signature', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'awaiting_signature'
        and public.latest_final_decision(id, auth.uid()) = 'approve'
    ),
    'signed', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'signature_completed'
        and public.latest_final_decision(id, auth.uid()) = 'approve'
    ),
    'serial', (
      select count(*) from public.applications
      where deleted_at is null
        and status = 'awaiting_serial_issuance'
        and public.latest_final_decision(id, auth.uid()) = 'approve'
    )
  ) into counts;

  with visible as (
    select applications.*
    from public.applications
    where applications.deleted_at is null
      and public.final_verifier_can_read(applications.id)
      and (
        (queue_name = 'queue' and applications.status = 'awaiting_final_verification' and not exists (
          select 1 from public.application_assignments
          where application_id = applications.id and assignment_role = 'final_verifier' and released_at is null
        ))
        or (queue_name = 'review' and applications.status = 'under_final_review' and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'final_verifier'
            and released_at is null
        ))
        or (queue_name = 'returned' and (
          (applications.status = 'returned_for_correction' and public.latest_final_decision(applications.id, auth.uid()) = 'return_to_client')
          or (applications.status = 'submitted' and public.latest_final_decision(applications.id, auth.uid()) = 'return_to_verifier')
        ))
        or (queue_name = 'approved' and public.latest_final_decision(applications.id, auth.uid()) = 'approve')
        or (queue_name = 'signature' and applications.status = 'awaiting_signature' and public.latest_final_decision(applications.id, auth.uid()) = 'approve')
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
           or public.final_verifier_can_read(applications.id)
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

revoke all on function public.final_verifier_can_read(uuid) from public, anon, authenticated;
revoke all on function public.latest_final_decision(uuid, uuid) from public, anon, authenticated;
revoke all on function public.begin_final_review(uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.lock_final_review(uuid) from public, anon, authenticated;
revoke all on function public.claim_final_application(uuid, text) from public, anon;
revoke all on function public.assign_final_application(uuid, uuid, text) from public, anon;
revoke all on function public.final_approve_application(uuid, text, text) from public, anon;
revoke all on function public.return_to_verifier(uuid, text, text) from public, anon;
revoke all on function public.return_to_client(uuid, text, boolean, text) from public, anon;
revoke all on function public.list_final_applications(text, text, integer, integer) from public, anon;

grant execute on function public.claim_final_application(uuid, text) to authenticated;
grant execute on function public.assign_final_application(uuid, uuid, text) to authenticated;
grant execute on function public.final_approve_application(uuid, text, text) to authenticated;
grant execute on function public.return_to_verifier(uuid, text, text) to authenticated;
grant execute on function public.return_to_client(uuid, text, boolean, text) to authenticated;
grant execute on function public.list_final_applications(text, text, integer, integer) to authenticated;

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
  elsif public.final_verifier_can_read(application_id) then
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
    'decisions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'stage', application_reviews.stage,
        'decision', application_reviews.decision,
        'reviewer', coalesce(decision_reviewers.email, 'Reviewer'),
        'at', application_reviews.created_at
      ) order by application_reviews.created_at)
      from public.application_reviews
      left join public.users as decision_reviewers on decision_reviewers.id = application_reviews.reviewer_id
      where application_reviews.application_id = applications.id
    ), '[]'::jsonb),
    'finalReview', jsonb_build_object(
      'canClaim',
        public.has_role('final_verifier')
        and applications.status = 'awaiting_final_verification'
        and not exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignment_role = 'final_verifier'
            and released_at is null
        ),
      'canReview',
        applications.status = 'under_final_review'
        and exists (
          select 1 from public.application_assignments
          where application_id = applications.id
            and assignee_id = auth.uid()
            and assignment_role = 'final_verifier'
            and released_at is null
        ),
      'assignee', (
        select users.email
        from public.application_assignments
        join public.users on users.id = application_assignments.assignee_id
        where application_assignments.application_id = applications.id
          and application_assignments.assignment_role = 'final_verifier'
          and application_assignments.released_at is null
        limit 1
      )
    ),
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


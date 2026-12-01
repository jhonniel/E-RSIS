-- Row level security and account administration functions.
-- Authenticated clients can read what their role allows. Workflow writes stay closed
-- until the server-side workflow for that module is introduced.
-- Account changes go through security-definer functions so the audit row is written
-- in the same database transaction.

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users
    where id = auth.uid()
      and status = 'active'
      and deleted_at is null
  );
$$;

create or replace function public.has_role(role_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles
    join public.roles on roles.id = user_roles.role_id
    join public.users on users.id = user_roles.user_id
    where users.id = auth.uid()
      and users.status = 'active'
      and users.deleted_at is null
      and roles.code = role_code
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role('admin');
$$;

create or replace function public.has_permission(permission_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles
    join public.role_permissions on role_permissions.role_id = user_roles.role_id
    join public.permissions on permissions.id = role_permissions.permission_id
    join public.users on users.id = user_roles.user_id
    where users.id = auth.uid()
      and users.status = 'active'
      and users.deleted_at is null
      and permissions.code = permission_code
  );
$$;

create or replace function public.assert_admin_remains(target uuid, next_role text, next_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  currently_admin boolean;
  active_admins integer;
begin
  select exists (
    select 1
    from public.user_roles
    join public.roles on roles.id = user_roles.role_id
    join public.users on users.id = user_roles.user_id
    where user_roles.user_id = target
      and roles.code = 'admin'
      and users.status = 'active'
      and users.deleted_at is null
  ) into currently_admin;

  if not currently_admin then
    return;
  end if;

  if next_role = 'admin' and next_status = 'active' then
    return;
  end if;

  select count(*) into active_admins
  from public.user_roles
  join public.roles on roles.id = user_roles.role_id
  join public.users on users.id = user_roles.user_id
  where roles.code = 'admin'
    and users.status = 'active'
    and users.deleted_at is null;

  if active_admins <= 1 then
    raise exception 'The last active admin cannot be removed.';
  end if;
end;
$$;

create or replace function public.request_ip(value text)
returns inet
language plpgsql
immutable
as $$
begin
  if value is null or btrim(value) = '' then
    return null;
  end if;
  return btrim(value)::inet;
exception
  when others then
    return null;
end;
$$;

create or replace function public.provision_account(
  target_id uuid,
  first_name text,
  middle_name text,
  last_name text,
  suffix text,
  phone text,
  role_code text,
  request_address text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  account_code uuid;
  role_uuid uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  if char_length(btrim(first_name)) = 0 or char_length(btrim(last_name)) = 0 then
    raise exception 'A first and last name are required.';
  end if;

  select id into role_uuid from public.roles where code = role_code;
  if role_uuid is null then
    raise exception 'Unknown role.';
  end if;

  update public.users
  set created_by = auth.uid()
  where id = target_id
    and deleted_at is null
  returning code into account_code;

  if account_code is null then
    raise exception 'Account record was not created.';
  end if;

  insert into public.user_profiles (user_id, first_name, middle_name, last_name, suffix, phone)
  values (
    target_id,
    btrim(first_name),
    nullif(btrim(coalesce(middle_name, '')), ''),
    btrim(last_name),
    nullif(btrim(coalesce(suffix, '')), ''),
    nullif(btrim(coalesce(phone, '')), '')
  )
  on conflict (user_id) do update set
    first_name = excluded.first_name,
    middle_name = excluded.middle_name,
    last_name = excluded.last_name,
    suffix = excluded.suffix,
    phone = excluded.phone;

  insert into public.user_roles (user_id, role_id, assigned_by)
  values (target_id, role_uuid, auth.uid())
  on conflict (user_id) do update set
    role_id = excluded.role_id,
    assigned_by = excluded.assigned_by,
    assigned_at = now();

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'user.provision',
    'user',
    account_code::text,
    jsonb_build_object('role', role_code, 'firstName', btrim(first_name), 'lastName', btrim(last_name)),
    public.request_ip(request_address)
  );

  return account_code;
end;
$$;

create or replace function public.update_account(
  target_code uuid,
  first_name text,
  middle_name text,
  last_name text,
  suffix text,
  phone text,
  role_code text,
  next_status text,
  next_email text,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
  old_email text;
  old_status text;
  old_role text;
  role_uuid uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  if next_status not in ('active', 'inactive') then
    raise exception 'Unknown account status.';
  end if;

  if char_length(btrim(first_name)) = 0 or char_length(btrim(last_name)) = 0 then
    raise exception 'A first and last name are required.';
  end if;

  select id into role_uuid from public.roles where code = role_code;
  if role_uuid is null then
    raise exception 'Unknown role.';
  end if;

  select users.id, users.email, users.status, roles.code
  into target, old_email, old_status, old_role
  from public.users
  left join public.user_roles on user_roles.user_id = users.id
  left join public.roles on roles.id = user_roles.role_id
  where users.code = target_code
    and users.deleted_at is null;

  if target is null then
    raise exception 'Account not found.';
  end if;

  if target = auth.uid() and (role_code <> 'admin' or next_status <> 'active') then
    raise exception 'You cannot remove your own admin access.';
  end if;

  perform public.assert_admin_remains(target, role_code, next_status);

  update public.users
  set email = btrim(next_email),
      status = next_status
  where id = target;

  insert into public.user_profiles (user_id, first_name, middle_name, last_name, suffix, phone)
  values (
    target,
    btrim(first_name),
    nullif(btrim(coalesce(middle_name, '')), ''),
    btrim(last_name),
    nullif(btrim(coalesce(suffix, '')), ''),
    nullif(btrim(coalesce(phone, '')), '')
  )
  on conflict (user_id) do update set
    first_name = excluded.first_name,
    middle_name = excluded.middle_name,
    last_name = excluded.last_name,
    suffix = excluded.suffix,
    phone = excluded.phone;

  insert into public.user_roles (user_id, role_id, assigned_by)
  values (target, role_uuid, auth.uid())
  on conflict (user_id) do update set
    role_id = excluded.role_id,
    assigned_by = excluded.assigned_by,
    assigned_at = now();

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    auth.uid(),
    'user.update',
    'user',
    target_code::text,
    jsonb_build_object('email', old_email, 'role', old_role, 'status', old_status),
    jsonb_build_object(
      'email', btrim(next_email),
      'role', role_code,
      'status', next_status,
      'firstName', btrim(first_name),
      'lastName', btrim(last_name)
    ),
    public.request_ip(request_address)
  );
end;
$$;

create or replace function public.record_account_event(
  target_code uuid,
  event_action text,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  if event_action not in ('user.password_reset') then
    raise exception 'Unknown account event.';
  end if;

  if not exists (select 1 from public.users where code = target_code and deleted_at is null) then
    raise exception 'Account not found.';
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, ip_address)
  values (auth.uid(), event_action, 'user', target_code::text, public.request_ip(request_address));
end;
$$;

create or replace function public.mark_password_changed(target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  account_code uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Not allowed.';
  end if;

  update public.users
  set must_change_password = false
  where id = target_id
    and deleted_at is null
  returning code into account_code;

  if account_code is null then
    raise exception 'Account not found.';
  end if;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value)
  values (target_id, 'user.password_changed', 'user', account_code::text, jsonb_build_object('mustChangePassword', false));
end;
$$;

create or replace function public.current_account()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  account_row jsonb;
begin
  if auth.uid() is null then
    return null;
  end if;

  select jsonb_build_object(
    'code', users.code,
    'email', users.email,
    'role', roles.code,
    'status', users.status,
    'firstName', coalesce(user_profiles.first_name, ''),
    'middleName', coalesce(user_profiles.middle_name, ''),
    'lastName', coalesce(user_profiles.last_name, ''),
    'suffix', coalesce(user_profiles.suffix, ''),
    'phone', coalesce(user_profiles.phone, ''),
    'mustChangePassword', users.must_change_password,
    'createdAt', users.created_at
  )
  into account_row
  from public.users
  left join public.user_profiles on user_profiles.user_id = users.id
  left join public.user_roles on user_roles.user_id = users.id
  left join public.roles on roles.id = user_roles.role_id
  where users.id = auth.uid()
    and users.deleted_at is null;

  return account_row;
end;
$$;

create or replace function public.account_auth_id(target_code uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  select id into result
  from public.users
  where code = target_code
    and deleted_at is null;

  return result;
end;
$$;

create or replace function public.list_accounts(
  search text,
  role_filter text,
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
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  if term = '' then
    term := null;
  end if;

  with filtered as (
    select
      users.code,
      users.email,
      users.status,
      users.must_change_password,
      users.created_at,
      coalesce(user_profiles.first_name, '') as first_name,
      coalesce(user_profiles.middle_name, '') as middle_name,
      coalesce(user_profiles.last_name, '') as last_name,
      coalesce(user_profiles.suffix, '') as suffix,
      coalesce(user_profiles.phone, '') as phone,
      roles.code as role
    from public.users
    left join public.user_profiles on user_profiles.user_id = users.id
    left join public.user_roles on user_roles.user_id = users.id
    left join public.roles on roles.id = user_roles.role_id
    where users.deleted_at is null
      and roles.code is not null
      and (status_filter is null or status_filter = '' or users.status = status_filter)
      and (role_filter is null or role_filter = '' or roles.code = role_filter)
      and (
        term is null
        or users.email ilike '%' || term || '%'
        or coalesce(user_profiles.first_name, '') ilike '%' || term || '%'
        or coalesce(user_profiles.last_name, '') ilike '%' || term || '%'
      )
  )
  select
    coalesce(jsonb_agg(page_rows.item), '[]'::jsonb),
    coalesce(max(page_rows.total_count), 0)
  into items, total
  from (
    select
      jsonb_build_object(
        'code', filtered.code,
        'email', filtered.email,
        'role', filtered.role,
        'status', filtered.status,
        'firstName', filtered.first_name,
        'middleName', filtered.middle_name,
        'lastName', filtered.last_name,
        'suffix', filtered.suffix,
        'phone', filtered.phone,
        'mustChangePassword', filtered.must_change_password,
        'createdAt', filtered.created_at
      ) as item,
      count(*) over () as total_count
    from filtered
    order by filtered.created_at desc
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

create or replace function public.get_account(target_code uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  account_row jsonb;
  activity jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  select jsonb_build_object(
    'code', users.code,
    'email', users.email,
    'role', roles.code,
    'status', users.status,
    'firstName', coalesce(user_profiles.first_name, ''),
    'middleName', coalesce(user_profiles.middle_name, ''),
    'lastName', coalesce(user_profiles.last_name, ''),
    'suffix', coalesce(user_profiles.suffix, ''),
    'phone', coalesce(user_profiles.phone, ''),
    'mustChangePassword', users.must_change_password,
    'createdAt', users.created_at
  )
  into account_row
  from public.users
  left join public.user_profiles on user_profiles.user_id = users.id
  left join public.user_roles on user_roles.user_id = users.id
  left join public.roles on roles.id = user_roles.role_id
  where users.code = target_code
    and users.deleted_at is null;

  if account_row is null then
    return null;
  end if;

  select coalesce(jsonb_agg(events.item order by events.created_at desc), '[]'::jsonb)
  into activity
  from (
    select
      audit_logs.created_at,
      jsonb_build_object(
        'action', audit_logs.action,
        'actor', coalesce(actors.email, 'System'),
        'at', audit_logs.created_at
      ) as item
    from public.audit_logs
    left join public.users as actors on actors.id = audit_logs.actor_id
    where audit_logs.resource_type = 'user'
      and audit_logs.resource_id = target_code::text
    order by audit_logs.created_at desc
    limit 20
  ) as events;

  return jsonb_build_object('account', account_row, 'activity', activity);
end;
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
        or (
          public.has_role('verifier')
          and exists (
            select 1
            from public.application_assignments
            where application_assignments.application_id = applications.id
              and application_assignments.assignee_id = auth.uid()
              and application_assignments.assignment_role = 'verifier'
              and application_assignments.released_at is null
          )
        )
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

create or replace function public.can_read_person(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.application_persons
    where application_persons.id = target
      and application_persons.deleted_at is null
      and public.can_read_application(application_persons.application_id)
  );
$$;

alter table public.users enable row level security;
alter table public.user_profiles enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles enable row level security;
alter table public.applications enable row level security;
alter table public.application_persons enable row level security;
alter table public.application_fields enable row level security;
alter table public.application_field_values enable row level security;
alter table public.application_documents enable row level security;
alter table public.application_reviews enable row level security;
alter table public.application_comments enable row level security;
alter table public.application_status_histories enable row level security;
alter table public.application_assignments enable row level security;
alter table public.serial_number_settings enable row level security;
alter table public.serial_number_sequences enable row level security;
alter table public.serial_number_batches enable row level security;
alter table public.serial_number_inventory enable row level security;
alter table public.serial_number_assignments enable row level security;
alter table public.digital_certificates enable row level security;
alter table public.certificate_authorizations enable row level security;
alter table public.signed_documents enable row level security;
alter table public.digital_signatures enable row level security;
alter table public.signature_audit_logs enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.system_settings enable row level security;

alter table public.users force row level security;
alter table public.user_profiles force row level security;
alter table public.roles force row level security;
alter table public.permissions force row level security;
alter table public.role_permissions force row level security;
alter table public.user_roles force row level security;
alter table public.applications force row level security;
alter table public.application_persons force row level security;
alter table public.application_fields force row level security;
alter table public.application_field_values force row level security;
alter table public.application_documents force row level security;
alter table public.application_reviews force row level security;
alter table public.application_comments force row level security;
alter table public.application_status_histories force row level security;
alter table public.application_assignments force row level security;
alter table public.serial_number_settings force row level security;
alter table public.serial_number_sequences force row level security;
alter table public.serial_number_batches force row level security;
alter table public.serial_number_inventory force row level security;
alter table public.serial_number_assignments force row level security;
alter table public.digital_certificates force row level security;
alter table public.certificate_authorizations force row level security;
alter table public.signed_documents force row level security;
alter table public.digital_signatures force row level security;
alter table public.signature_audit_logs force row level security;
alter table public.notifications force row level security;
alter table public.audit_logs force row level security;
alter table public.system_settings force row level security;

create policy users_select on public.users
for select to authenticated
using (public.is_active_user() and (id = auth.uid() or public.is_admin()));

create policy profiles_select on public.user_profiles
for select to authenticated
using (
  public.is_active_user()
  and (user_id = auth.uid() or public.is_admin())
);

create policy roles_select on public.roles
for select to authenticated
using (public.is_active_user());

create policy permissions_select on public.permissions
for select to authenticated
using (public.is_active_user());

create policy role_permissions_select on public.role_permissions
for select to authenticated
using (public.is_active_user());

create policy user_roles_select on public.user_roles
for select to authenticated
using (public.is_active_user() and (user_id = auth.uid() or public.is_admin()));

create policy applications_select on public.applications
for select to authenticated
using (public.can_read_application(id));

create policy persons_select on public.application_persons
for select to authenticated
using (public.can_read_person(id));

create policy fields_select on public.application_fields
for select to authenticated
using (public.is_active_user());

create policy field_values_select on public.application_field_values
for select to authenticated
using (public.can_read_person(application_person_id));

create policy documents_select on public.application_documents
for select to authenticated
using (deleted_at is null and public.can_read_application(application_id));

create policy reviews_select on public.application_reviews
for select to authenticated
using (public.can_read_application(application_id));

create policy comments_select on public.application_comments
for select to authenticated
using (public.can_read_application(application_id));

create policy histories_select on public.application_status_histories
for select to authenticated
using (public.can_read_application(application_id));

create policy assignments_select on public.application_assignments
for select to authenticated
using (
  public.is_active_user()
  and (
    public.is_admin()
    or assignee_id = auth.uid()
    or public.can_read_application(application_id)
  )
);

create policy serial_settings_select on public.serial_number_settings
for select to authenticated
using (public.is_admin() or public.has_permission('serials.read') or public.has_permission('serials.manage'));

create policy serial_sequences_select on public.serial_number_sequences
for select to authenticated
using (public.is_admin());

create policy serial_batches_select on public.serial_number_batches
for select to authenticated
using (public.is_admin());

create policy serial_inventory_select on public.serial_number_inventory
for select to authenticated
using (public.is_admin() or public.has_permission('serials.issue'));

create policy serial_assignments_select on public.serial_number_assignments
for select to authenticated
using (
  public.is_admin()
  or public.has_permission('serials.issue')
  or public.can_read_person(person_id)
);

create policy certificates_select on public.digital_certificates
for select to authenticated
using (public.is_active_user() and (public.is_admin() or owner_user_id = auth.uid()));

create policy certificate_authorizations_select on public.certificate_authorizations
for select to authenticated
using (
  public.is_active_user()
  and (public.is_admin() or user_id = auth.uid())
);

create policy signed_documents_select on public.signed_documents
for select to authenticated
using (public.can_read_application(application_id));

create policy signatures_select on public.digital_signatures
for select to authenticated
using (public.can_read_application(application_id));

create policy signature_audit_select on public.signature_audit_logs
for select to authenticated
using (public.is_admin() or public.has_role('final_verifier'));

create policy notifications_select on public.notifications
for select to authenticated
using (public.is_active_user() and user_id = auth.uid());

create policy audit_select on public.audit_logs
for select to authenticated
using (public.is_admin());

create policy settings_select on public.system_settings
for select to authenticated
using (public.is_active_user());

revoke all on all tables in schema public from public, anon, authenticated;
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.reject_mutation() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.handle_auth_user_email_change() from public, anon, authenticated;
revoke all on function public.assert_admin_remains(uuid, text, text) from public, anon, authenticated;
revoke all on function public.request_ip(text) from public, anon, authenticated;
revoke all on function public.mark_password_changed(uuid) from public, anon, authenticated;
revoke all on function public.can_read_application(uuid) from public, anon;
revoke all on function public.can_read_person(uuid) from public, anon;
grant execute on function public.can_read_application(uuid) to authenticated;
grant execute on function public.can_read_person(uuid) to authenticated;

revoke all on function public.is_active_user() from public, anon;
revoke all on function public.has_role(text) from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.has_permission(text) from public, anon;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.has_role(text) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.has_permission(text) to authenticated;

revoke all on function public.provision_account(uuid, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.update_account(uuid, text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.record_account_event(uuid, text, text) from public, anon;
grant execute on function public.provision_account(uuid, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.update_account(uuid, text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.record_account_event(uuid, text, text) to authenticated;
revoke all on function public.current_account() from public, anon;
grant execute on function public.current_account() to authenticated;
revoke all on function public.account_auth_id(uuid) from public, anon;
revoke all on function public.list_accounts(text, text, text, integer, integer) from public, anon;
revoke all on function public.get_account(uuid) from public, anon;
grant execute on function public.account_auth_id(uuid) to authenticated;
grant execute on function public.list_accounts(text, text, text, integer, integer) to authenticated;
grant execute on function public.get_account(uuid) to authenticated;
grant execute on function public.mark_password_changed(uuid) to service_role;

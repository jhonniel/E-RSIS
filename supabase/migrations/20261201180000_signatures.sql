-- Phase 6 stores certificate metadata and PAdES signature evidence.
-- PKCS#12 files and passphrases are never written to these tables.

alter table public.signed_documents
  add column kind text not null default 'signed' check (kind in ('unsigned', 'signed'));

alter table public.digital_signatures
  add column integrity text not null default 'INVALID' check (integrity in ('VALID', 'INVALID')),
  add column trust text not null default 'UNTRUSTED' check (trust in ('UNTRUSTED', 'EXPIRED', 'INVALID'));

comment on column public.digital_signatures.validation_result is
  'Headline result. A matching signature is UNTRUSTED until a trust list is configured. VALID is not assigned by the signer.';

create or replace function public.certificate_metadata(target uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'code', digital_certificates.code,
    'fingerprint', digital_certificates.fingerprint_sha256,
    'serialNumber', digital_certificates.serial_number,
    'commonName', coalesce(digital_certificates.subject_common_name, ''),
    'organization', coalesce(digital_certificates.organization, ''),
    'issuer', coalesce(digital_certificates.issuer, ''),
    'validFrom', digital_certificates.valid_from,
    'validUntil', digital_certificates.valid_until,
    'publicKeyAlgorithm', coalesce(digital_certificates.public_key_algorithm, ''),
    'signatureAlgorithm', coalesce(digital_certificates.signature_algorithm, ''),
    'keyUsage', to_jsonb(digital_certificates.key_usage),
    'extendedKeyUsage', to_jsonb(digital_certificates.extended_key_usage),
    'status', digital_certificates.status,
    'authorized', (
      digital_certificates.status = 'active'
      and digital_certificates.valid_from <= now()
      and digital_certificates.valid_until >= now()
      and exists (
        select 1 from public.certificate_authorizations
        where certificate_authorizations.certificate_id = digital_certificates.id
          and certificate_authorizations.user_id = digital_certificates.owner_user_id
          and certificate_authorizations.revoked_at is null
      )
    ),
    'ownerEmail', users.email,
    'createdAt', digital_certificates.created_at
  )
  from public.digital_certificates
  join public.users on users.id = digital_certificates.owner_user_id
  where digital_certificates.id = target;
$$;

create or replace function public.signature_metadata(target uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'code', digital_signatures.code,
    'applicationCode', applications.code,
    'reference', applications.reference,
    'signatureType', digital_signatures.signature_type,
    'validationResult', digital_signatures.validation_result,
    'integrity', digital_signatures.integrity,
    'trust', digital_signatures.trust,
    'signedAt', digital_signatures.signed_at,
    'transactionId', digital_signatures.transaction_id,
    'certificateFingerprint', digital_signatures.certificate_fingerprint,
    'certificateSerial', digital_signatures.certificate_serial,
    'signer', coalesce(users.email, ''),
    'documentSha256', signed_documents.sha256,
    'documentCode', signed_documents.code
  )
  from public.digital_signatures
  join public.applications on applications.id = digital_signatures.application_id
  join public.signed_documents on signed_documents.id = digital_signatures.signed_document_id
  left join public.users on users.id = digital_signatures.signer_user_id
  where digital_signatures.id = target;
$$;

create or replace function public.register_certificate(
  fingerprint_value text,
  serial_value text,
  common_name_value text,
  organization_value text,
  issuer_value text,
  valid_from_value timestamptz,
  valid_until_value timestamptz,
  public_key_algorithm_value text,
  signature_algorithm_value text,
  key_usage_value text[],
  extended_key_usage_value text[],
  request_address text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  existing public.digital_certificates;
  cert_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('final_verifier') or not public.has_permission('certificates.register') then
    raise exception 'Not allowed.';
  end if;
  if fingerprint_value !~ '^[a-f0-9]{64}$' or char_length(coalesce(serial_value, '')) < 1 or char_length(serial_value) > 128 then
    raise exception 'Choose a valid certificate.';
  end if;
  if valid_from_value is null or valid_until_value is null or valid_from_value > now() or valid_until_value < now() or valid_from_value >= valid_until_value then
    raise exception 'This certificate is outside its validity period.';
  end if;
  if not (coalesce(key_usage_value, '{}') && array['digitalSignature', 'nonRepudiation']::text[]) then
    raise exception 'This certificate is not marked for digital signing.';
  end if;

  select * into existing from public.digital_certificates where fingerprint_sha256 = fingerprint_value;
  if found then
    if existing.owner_user_id <> auth.uid() then
      raise exception 'This certificate is already registered.';
    end if;
    if existing.status = 'revoked' then
      raise exception 'This certificate is not authorized.';
    end if;
    update public.digital_certificates
    set serial_number = serial_value,
        subject_common_name = nullif(btrim(common_name_value), ''),
        organization = nullif(btrim(organization_value), ''),
        issuer = nullif(btrim(issuer_value), ''),
        valid_from = valid_from_value,
        valid_until = valid_until_value,
        public_key_algorithm = nullif(btrim(public_key_algorithm_value), ''),
        signature_algorithm = nullif(btrim(signature_algorithm_value), ''),
        key_usage = coalesce(key_usage_value, '{}'),
        extended_key_usage = coalesce(extended_key_usage_value, '{}'),
        status = 'active'
    where id = existing.id
    returning id into cert_id;
  else
    insert into public.digital_certificates (
      owner_user_id, fingerprint_sha256, serial_number, subject_common_name, organization, issuer,
      valid_from, valid_until, public_key_algorithm, signature_algorithm, key_usage, extended_key_usage, status
    ) values (
      auth.uid(), fingerprint_value, serial_value, nullif(btrim(common_name_value), ''), nullif(btrim(organization_value), ''),
      nullif(btrim(issuer_value), ''), valid_from_value, valid_until_value, nullif(btrim(public_key_algorithm_value), ''),
      nullif(btrim(signature_algorithm_value), ''), coalesce(key_usage_value, '{}'), coalesce(extended_key_usage_value, '{}'), 'active'
    )
    returning id into cert_id;
  end if;

  insert into public.certificate_authorizations (certificate_id, user_id, authorized_by)
  select cert_id, auth.uid(), auth.uid()
  where not exists (
    select 1 from public.certificate_authorizations
    where certificate_id = cert_id and user_id = auth.uid() and revoked_at is null
  );

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'certificate.register',
    'certificate',
    (select code::text from public.digital_certificates where id = cert_id),
    jsonb_build_object('fingerprint', fingerprint_value, 'serialNumber', serial_value),
    public.request_ip(request_address)
  );

  return public.certificate_metadata(cert_id);
exception
  when unique_violation then
    raise exception 'This certificate is already registered.';
end;
$$;

create or replace function public.revoke_certificate(
  certificate_code uuid,
  request_address text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cert_id uuid;
begin
  if auth.uid() is null or not public.is_active_user() or not public.is_admin() or not public.has_permission('certificates.authorize') then
    raise exception 'Not allowed.';
  end if;

  select id into cert_id from public.digital_certificates where code = certificate_code;
  if cert_id is null then
    raise exception 'Certificate not found.';
  end if;

  update public.certificate_authorizations
  set revoked_at = now()
  where certificate_id = cert_id and revoked_at is null;

  update public.digital_certificates
  set status = 'revoked'
  where id = cert_id;

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'certificate.revoke',
    'certificate',
    certificate_code::text,
    jsonb_build_object('status', 'revoked'),
    public.request_ip(request_address)
  );

  return public.certificate_metadata(cert_id);
end;
$$;

create or replace function public.list_certificates()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  items jsonb;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;
  if public.is_admin() then
    select coalesce(jsonb_agg(public.certificate_metadata(id) order by created_at desc), '[]'::jsonb)
    into items
    from public.digital_certificates;
  elsif public.has_role('final_verifier') and public.has_permission('certificates.register') then
    select coalesce(jsonb_agg(public.certificate_metadata(id) order by created_at desc), '[]'::jsonb)
    into items
    from public.digital_certificates
    where owner_user_id = auth.uid();
  else
    raise exception 'Not allowed.';
  end if;
  return items;
end;
$$;

create or replace function public.prepare_signature(
  application_code uuid,
  certificate_code uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  certificate_row public.digital_certificates;
  approved_at timestamptz;
  approver text;
  organization_name text;
begin
  if auth.uid() is null or not public.is_active_user() or not public.has_role('final_verifier') or not public.has_permission('signatures.sign') then
    raise exception 'Not allowed.';
  end if;

  select * into application_row
  from public.applications
  where code = application_code and deleted_at is null;
  if application_row.id is null or not public.final_verifier_can_read(application_row.id) then
    raise exception 'Application not found.';
  end if;
  if application_row.status <> 'awaiting_signature' then
    raise exception 'This application is not waiting for a signature.';
  end if;
  if exists (select 1 from public.digital_signatures where application_id = application_row.id) then
    raise exception 'This application already has a signature.';
  end if;

  select * into certificate_row
  from public.digital_certificates
  where code = certificate_code and owner_user_id = auth.uid();
  if certificate_row.id is null then
    raise exception 'Certificate not found.';
  end if;
  if certificate_row.status <> 'active' or not exists (
    select 1 from public.certificate_authorizations
    where certificate_id = certificate_row.id and user_id = auth.uid() and revoked_at is null
  ) then
    raise exception 'This certificate is not authorized.';
  end if;
  if certificate_row.valid_from > now() or certificate_row.valid_until < now() then
    raise exception 'This certificate is outside its validity period.';
  end if;

  select coalesce(value #>> '{}', 'E-RSIS') into organization_name
  from public.system_settings where key = 'organization_name';

  select reviews.updated_at, users.email
  into approved_at, approver
  from public.application_reviews reviews
  join public.users on users.id = reviews.reviewer_id
  where reviews.application_id = application_row.id
    and reviews.stage = 'final'
    and reviews.decision = 'approve'
  order by reviews.updated_at desc
  limit 1;

  return jsonb_build_object(
    'organizationName', coalesce(organization_name, 'E-RSIS'),
    'reference', application_row.reference,
    'approvedAt', approved_at,
    'approver', approver,
    'certificate', public.certificate_metadata(certificate_row.id)
  );
end;
$$;

create or replace function public.record_signed_document(
  actor_id uuid,
  application_code uuid,
  certificate_code uuid,
  unsigned_code uuid,
  signed_code uuid,
  signature_code uuid,
  signature_transaction uuid,
  unsigned_storage_path text,
  signed_storage_path text,
  unsigned_digest text,
  signed_digest text,
  live_fingerprint text,
  live_serial text,
  live_common_name text,
  request_address text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  application_row public.applications;
  certificate_row public.digital_certificates;
  latest_version integer;
  signed_id uuid;
  signature_id uuid;
  next_status text;
  history_comment text;
  issuance_order text;
  allowed jsonb;
begin
  if not exists (
    select 1
    from public.users
    join public.user_roles on user_roles.user_id = users.id
    join public.roles on roles.id = user_roles.role_id
    where users.id = actor_id
      and users.status = 'active'
      and users.deleted_at is null
      and roles.code = 'final_verifier'
  ) then
    raise exception 'Not allowed.';
  end if;

  select * into application_row
  from public.applications
  where code = application_code and deleted_at is null
  for update;
  if application_row.id is null then
    raise exception 'Application not found.';
  end if;
  if application_row.status <> 'awaiting_signature' then
    raise exception 'This application is not waiting for a signature.';
  end if;
  if exists (select 1 from public.digital_signatures where application_id = application_row.id) then
    raise exception 'This application already has a signature.';
  end if;

  select * into certificate_row
  from public.digital_certificates
  where code = certificate_code and owner_user_id = actor_id;
  if certificate_row.id is null then
    raise exception 'Certificate not found.';
  end if;
  if certificate_row.status <> 'active'
    or certificate_row.fingerprint_sha256 <> live_fingerprint
    or certificate_row.serial_number <> live_serial
    or coalesce(certificate_row.subject_common_name, '') <> coalesce(live_common_name, '')
    or not exists (
      select 1 from public.certificate_authorizations
      where certificate_id = certificate_row.id and user_id = actor_id and revoked_at is null
    ) then
    raise exception 'This file does not match the selected certificate.';
  end if;
  if certificate_row.valid_from > now() or certificate_row.valid_until < now() then
    raise exception 'This certificate is outside its validity period.';
  end if;

  select value into allowed from public.system_settings where key = 'allowed_signature_types';
  if allowed is null or not (allowed ? 'pades') then
    raise exception 'This signature type is not allowed.';
  end if;
  if unsigned_digest !~ '^[a-f0-9]{64}$' or signed_digest !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid document.';
  end if;
  if unsigned_storage_path <> application_code::text || '/' || unsigned_code::text || '.pdf'
    or signed_storage_path <> application_code::text || '/' || signed_code::text || '.pdf' then
    raise exception 'Invalid document.';
  end if;

  select coalesce(max(version), 0) into latest_version
  from public.signed_documents
  where application_id = application_row.id;

  insert into public.signed_documents (code, application_id, storage_path, sha256, version, kind)
  values (unsigned_code, application_row.id, unsigned_storage_path, unsigned_digest, latest_version + 1, 'unsigned');

  insert into public.signed_documents (code, application_id, storage_path, sha256, version, kind)
  values (signed_code, application_row.id, signed_storage_path, signed_digest, latest_version + 2, 'signed')
  returning id into signed_id;

  insert into public.digital_signatures (
    code, signed_document_id, application_id, signer_user_id, certificate_fingerprint, certificate_serial,
    signature_type, validation_result, integrity, trust, signed_at, transaction_id
  ) values (
    signature_code, signed_id, application_row.id, actor_id, certificate_row.fingerprint_sha256, certificate_row.serial_number,
    'pades', 'UNTRUSTED', 'VALID', 'UNTRUSTED', now(), signature_transaction
  )
  returning id into signature_id;

  insert into public.signature_audit_logs (signature_id, event, result, actor_id)
  values (signature_id, 'signed', 'UNTRUSTED', actor_id);

  select coalesce(value #>> '{}', 'sign_then_issue') into issuance_order
  from public.system_settings where key = 'issuance_order';
  if issuance_order = 'issue_then_sign' then
    next_status := 'completed';
    history_comment := 'Signature recorded after serial issuance was required. The certificate is not in a configured trust list.';
  else
    next_status := 'awaiting_serial_issuance';
    history_comment := 'Signature recorded. Waiting for serial issuance. The certificate is not in a configured trust list.';
  end if;

  update public.applications set status = next_status where id = application_row.id;

  insert into public.application_status_histories (application_id, from_status, to_status, actor_id, comment)
  values (application_row.id, 'awaiting_signature', next_status, actor_id, history_comment);

  insert into public.notifications (user_id, title, body)
  values (
    application_row.client_user_id,
    'Document signed',
    'Application ' || coalesce(application_row.reference, 'your application') || ' has a cryptographic signature. ' || history_comment
  );

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value, ip_address)
  values (
    actor_id,
    'application.sign',
    'application',
    application_code::text,
    jsonb_build_object('status', 'awaiting_signature'),
    jsonb_build_object(
      'status', next_status,
      'signature', signature_code,
      'fingerprint', certificate_row.fingerprint_sha256,
      'documentSha256', signed_digest,
      'validationResult', 'UNTRUSTED'
    ),
    public.request_ip(request_address)
  );

  return public.signature_metadata(signature_id);
end;
$$;

create or replace function public.list_application_signatures(application_code uuid)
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
  return coalesce((
    select jsonb_agg(public.signature_metadata(digital_signatures.id) order by digital_signatures.signed_at)
    from public.digital_signatures
    where application_id = target
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_signature_history()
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
  if public.is_admin() then
    return coalesce((
      select jsonb_agg(page_rows.item)
      from (
        select public.signature_metadata(id) as item
        from public.digital_signatures
        order by signed_at desc
        limit 100
      ) as page_rows
    ), '[]'::jsonb);
  end if;
  if public.has_role('final_verifier') then
    return coalesce((
      select jsonb_agg(page_rows.item)
      from (
        select public.signature_metadata(id) as item
        from public.digital_signatures
        where signer_user_id = auth.uid()
        order by signed_at desc
        limit 100
      ) as page_rows
    ), '[]'::jsonb);
  end if;
  raise exception 'Not allowed.';
end;
$$;

create or replace function public.signature_storage_path(signature_code uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result text;
  target uuid;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;
  select signed_documents.storage_path, digital_signatures.application_id
  into result, target
  from public.digital_signatures
  join public.signed_documents on signed_documents.id = digital_signatures.signed_document_id
  where digital_signatures.code = signature_code;
  if result is null or not public.can_read_application(target) then
    raise exception 'Signature not found.';
  end if;
  return result;
end;
$$;

create or replace function public.signed_document_path(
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
  target uuid;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;
  select signed_documents.storage_path, signed_documents.application_id
  into result, target
  from public.signed_documents
  join public.applications on applications.id = signed_documents.application_id
  where signed_documents.code = document_code
    and applications.code = application_code
    and applications.deleted_at is null;
  if result is null or not public.can_read_application(target) then
    raise exception 'Document not found.';
  end if;
  return result;
end;
$$;

create or replace function public.note_signature_verification(
  signature_code uuid,
  verification_result text,
  request_address text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  signature_row public.digital_signatures;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Not allowed.';
  end if;
  if verification_result not in ('UNTRUSTED', 'EXPIRED', 'INVALID') then
    raise exception 'The signature could not be verified.';
  end if;
  select * into signature_row from public.digital_signatures where code = signature_code;
  if signature_row.id is null or not public.can_read_application(signature_row.application_id) then
    raise exception 'Signature not found.';
  end if;

  insert into public.signature_audit_logs (signature_id, event, result, actor_id)
  values (signature_row.id, 'verified', verification_result, auth.uid());

  insert into public.audit_logs (actor_id, action, resource_type, resource_id, new_value, ip_address)
  values (
    auth.uid(),
    'signature.verify',
    'signature',
    signature_code::text,
    jsonb_build_object('validationResult', verification_result),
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
  if queue_name not in ('queue', 'review', 'returned', 'approved', 'signature', 'serial') then
    raise exception 'Choose a valid queue.';
  end if;
  if term = '' then
    term := null;
  end if;

  select jsonb_build_object(
    'queue', (
      select count(*) from public.applications
      where deleted_at is null and status = 'awaiting_final_verification'
        and not exists (
          select 1 from public.application_assignments
          where application_id = applications.id and assignment_role = 'final_verifier' and released_at is null
        )
    ),
    'review', (
      select count(*) from public.applications
      where deleted_at is null and status = 'under_final_review'
        and exists (
          select 1 from public.application_assignments
          where application_id = applications.id and assignee_id = auth.uid()
            and assignment_role = 'final_verifier' and released_at is null
        )
    ),
    'returned', (
      select count(*) from public.applications
      where deleted_at is null and (
        (status = 'returned_for_correction' and public.latest_final_decision(id, auth.uid()) = 'return_to_client')
        or (status = 'submitted' and public.latest_final_decision(id, auth.uid()) = 'return_to_verifier')
      )
    ),
    'approved', (
      select count(*) from public.applications
      where deleted_at is null and public.latest_final_decision(id, auth.uid()) = 'approve'
        and status in ('approved', 'awaiting_signature', 'signature_completed', 'awaiting_serial_issuance', 'completed')
    ),
    'signature', (
      select count(*) from public.applications
      where deleted_at is null and status = 'awaiting_signature'
        and public.latest_final_decision(id, auth.uid()) = 'approve'
    ),
    'signed', (
      select count(*) from public.digital_signatures
      where signer_user_id = auth.uid() and integrity = 'VALID'
        and validation_result in ('UNTRUSTED', 'EXPIRED', 'VALID')
    ),
    'serial', (
      select count(*) from public.applications
      where deleted_at is null and status = 'awaiting_serial_issuance'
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
          where application_id = applications.id and assignee_id = auth.uid()
            and assignment_role = 'final_verifier' and released_at is null
        ))
        or (queue_name = 'returned' and (
          (applications.status = 'returned_for_correction' and public.latest_final_decision(applications.id, auth.uid()) = 'return_to_client')
          or (applications.status = 'submitted' and public.latest_final_decision(applications.id, auth.uid()) = 'return_to_verifier')
        ))
        or (queue_name = 'approved' and public.latest_final_decision(applications.id, auth.uid()) = 'approve')
        or (queue_name = 'signature' and applications.status = 'awaiting_signature' and public.latest_final_decision(applications.id, auth.uid()) = 'approve')
        or (queue_name = 'serial' and applications.status = 'awaiting_serial_issuance' and public.latest_final_decision(applications.id, auth.uid()) = 'approve')
      )
      and (
        term is null
        or coalesce(applications.reference, '') ilike '%' || term || '%'
        or exists (
          select 1 from public.application_persons
          where application_persons.application_id = applications.id and application_persons.deleted_at is null
            and (application_persons.first_name ilike '%' || term || '%' or application_persons.last_name ilike '%' || term || '%')
        )
      )
  )
  select coalesce(jsonb_agg(page_rows.item), '[]'::jsonb), coalesce(max(page_rows.total_count), 0)
  into items, total
  from (
    select jsonb_build_object(
      'code', visible.code,
      'reference', visible.reference,
      'status', visible.status,
      'submittedAt', visible.submitted_at,
      'updatedAt', visible.updated_at,
      'personCount', (select count(*) from public.application_persons where application_id = visible.id and deleted_at is null),
      'documentCount', (select count(*) from public.application_documents where application_id = visible.id and deleted_at is null),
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

revoke all on function public.certificate_metadata(uuid) from public, anon, authenticated;
revoke all on function public.signature_metadata(uuid) from public, anon, authenticated;
revoke all on function public.register_certificate(text, text, text, text, text, timestamptz, timestamptz, text, text, text[], text[], text) from public, anon;
revoke all on function public.revoke_certificate(uuid, text) from public, anon;
revoke all on function public.list_certificates() from public, anon;
revoke all on function public.prepare_signature(uuid, uuid) from public, anon;
revoke all on function public.record_signed_document(uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.list_application_signatures(uuid) from public, anon;
revoke all on function public.list_signature_history() from public, anon;
revoke all on function public.signature_storage_path(uuid) from public, anon;
revoke all on function public.signed_document_path(uuid, uuid) from public, anon;
revoke all on function public.note_signature_verification(uuid, text, text) from public, anon;

grant execute on function public.register_certificate(text, text, text, text, text, timestamptz, timestamptz, text, text, text[], text[], text) to authenticated;
grant execute on function public.revoke_certificate(uuid, text) to authenticated;
grant execute on function public.list_certificates() to authenticated;
grant execute on function public.prepare_signature(uuid, uuid) to authenticated;
grant execute on function public.record_signed_document(uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, text, text, text) to service_role;
grant execute on function public.list_application_signatures(uuid) to authenticated;
grant execute on function public.list_signature_history() to authenticated;
grant execute on function public.signature_storage_path(uuid) to authenticated;
grant execute on function public.signed_document_path(uuid, uuid) to authenticated;
grant execute on function public.note_signature_verification(uuid, text, text) to authenticated;
grant execute on function public.list_final_applications(text, text, integer, integer) to authenticated;

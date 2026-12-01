-- E-RSIS core schema.
-- Passwords and private keys are intentionally absent.
-- auth.users owns credentials. public.users stores the application account.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.reject_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'This record is permanent and cannot be changed.';
end;
$$;

create table public.users (
  id uuid primary key references auth.users (id) on delete restrict,
  code uuid not null unique default gen_random_uuid(),
  email text not null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  must_change_password boolean not null default true,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index users_email_lower_idx on public.users (lower(email));
create index users_status_idx on public.users (status);

comment on table public.users is
  'Application account linked to auth.users. Passwords remain in Supabase Auth and are never copied here.';

create table public.user_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users (id) on delete restrict,
  first_name text not null,
  middle_name text,
  last_name text not null,
  suffix text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('admin', 'client', 'verifier', 'final_verifier')),
  name text not null,
  description text not null,
  created_at timestamptz not null default now()
);

create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text not null,
  created_at timestamptz not null default now()
);

create table public.role_permissions (
  role_id uuid not null references public.roles (id) on delete restrict,
  permission_id uuid not null references public.permissions (id) on delete restrict,
  primary key (role_id, permission_id)
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users (id) on delete restrict,
  role_id uuid not null references public.roles (id) on delete restrict,
  assigned_by uuid references public.users (id) on delete set null,
  assigned_at timestamptz not null default now()
);

create index user_roles_role_idx on public.user_roles (role_id);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  reference text unique,
  client_user_id uuid not null references public.users (id) on delete restrict,
  status text not null default 'draft' check (status in (
    'draft',
    'submitted',
    'under_verification',
    'returned_for_correction',
    'awaiting_final_verification',
    'under_final_review',
    'approved',
    'awaiting_signature',
    'signature_completed',
    'awaiting_serial_issuance',
    'completed'
  )),
  submitted_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index applications_client_idx on public.applications (client_user_id);
create index applications_status_idx on public.applications (status);
create index applications_created_idx on public.applications (created_at desc);

create table public.application_persons (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete restrict,
  sequence integer not null check (sequence > 0),
  first_name text not null,
  middle_name text,
  last_name text not null,
  suffix text,
  date_of_birth date,
  place_of_birth text,
  sex text,
  civil_status text,
  nationality text,
  address text,
  contact_number text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (application_id, sequence)
);

create index application_persons_application_idx on public.application_persons (application_id);

create table public.application_fields (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  key text not null unique,
  label text not null,
  data_type text not null check (data_type in ('text', 'date', 'number', 'boolean', 'select')),
  required boolean not null default false,
  position integer not null default 0,
  active boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.application_field_values (
  id uuid primary key default gen_random_uuid(),
  application_person_id uuid not null references public.application_persons (id) on delete restrict,
  field_id uuid not null references public.application_fields (id) on delete restrict,
  value text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (application_person_id, field_id)
);

create table public.application_documents (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete restrict,
  person_id uuid references public.application_persons (id) on delete restrict,
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  sha256 text,
  uploaded_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index application_documents_application_idx on public.application_documents (application_id);

create table public.application_reviews (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete restrict,
  reviewer_id uuid not null references public.users (id) on delete restrict,
  stage text not null check (stage in ('verification', 'final')),
  decision text not null check (decision in (
    'pending',
    'verified',
    'correction',
    'forward',
    'approve',
    'return_to_verifier',
    'return_to_client'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index application_reviews_application_idx on public.application_reviews (application_id);

create table public.application_comments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete restrict,
  person_id uuid references public.application_persons (id) on delete restrict,
  field_key text,
  author_id uuid references public.users (id) on delete set null,
  body text not null,
  kind text not null check (kind in ('comment', 'correction', 'document_request')),
  created_at timestamptz not null default now()
);

create index application_comments_application_idx on public.application_comments (application_id);

create table public.application_status_histories (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete restrict,
  from_status text,
  to_status text not null,
  actor_id uuid references public.users (id) on delete set null,
  comment text,
  created_at timestamptz not null default now()
);

create index application_status_histories_application_idx
  on public.application_status_histories (application_id, created_at);

create table public.application_assignments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete restrict,
  assignee_id uuid not null references public.users (id) on delete restrict,
  assignment_role text not null check (assignment_role in ('verifier', 'final_verifier')),
  assigned_by uuid references public.users (id) on delete set null,
  assigned_at timestamptz not null default now(),
  released_at timestamptz
);

create index application_assignments_assignee_idx on public.application_assignments (assignee_id);
create index application_assignments_application_idx on public.application_assignments (application_id);

create table public.serial_number_settings (
  id uuid primary key default gen_random_uuid(),
  prefix text not null,
  year_format text not null default 'YYYY',
  starting_sequence bigint not null check (starting_sequence > 0),
  digit_length integer not null check (digit_length between 1 and 12),
  format_template text not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index serial_number_settings_one_active_idx
  on public.serial_number_settings (is_active)
  where is_active;

create table public.serial_number_sequences (
  id uuid primary key default gen_random_uuid(),
  year integer not null unique check (year between 2000 and 9999),
  next_value bigint not null check (next_value > 0),
  updated_at timestamptz not null default now()
);

create table public.serial_number_batches (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  file_name text not null,
  uploaded_by uuid references public.users (id) on delete set null,
  status text not null check (status in ('previewed', 'imported', 'rejected')),
  created_at timestamptz not null default now()
);

create table public.serial_number_inventory (
  id uuid primary key default gen_random_uuid(),
  serial text not null unique,
  source text not null check (source in ('generated', 'uploaded')),
  batch_id uuid references public.serial_number_batches (id) on delete restrict,
  state text not null check (state in ('available', 'assigned', 'voided')),
  created_at timestamptz not null default now()
);

create index serial_number_inventory_state_idx on public.serial_number_inventory (state);

create table public.serial_number_assignments (
  id uuid primary key default gen_random_uuid(),
  inventory_id uuid not null unique references public.serial_number_inventory (id) on delete restrict,
  application_id uuid not null references public.applications (id) on delete restrict,
  person_id uuid not null unique references public.application_persons (id) on delete restrict,
  assigned_by uuid references public.users (id) on delete set null,
  assigned_at timestamptz not null default now()
);

create table public.digital_certificates (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  owner_user_id uuid not null references public.users (id) on delete restrict,
  fingerprint_sha256 text not null unique,
  serial_number text not null,
  subject_common_name text,
  organization text,
  issuer text,
  valid_from timestamptz,
  valid_until timestamptz,
  public_key_algorithm text,
  signature_algorithm text,
  key_usage text[] not null default '{}',
  extended_key_usage text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'revoked', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.digital_certificates is
  'Certificate metadata only. PKCS#12 files, private keys, and passwords are never stored.';

create index digital_certificates_owner_idx on public.digital_certificates (owner_user_id);

create table public.certificate_authorizations (
  id uuid primary key default gen_random_uuid(),
  certificate_id uuid not null references public.digital_certificates (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  authorized_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index certificate_authorizations_user_idx on public.certificate_authorizations (user_id);

create table public.signed_documents (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete restrict,
  storage_path text not null,
  sha256 text not null,
  version integer not null check (version > 0),
  created_at timestamptz not null default now(),
  unique (application_id, version)
);

create table public.digital_signatures (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  signed_document_id uuid not null references public.signed_documents (id) on delete restrict,
  application_id uuid not null references public.applications (id) on delete restrict,
  person_id uuid references public.application_persons (id) on delete restrict,
  signer_user_id uuid references public.users (id) on delete set null,
  certificate_fingerprint text not null,
  certificate_serial text not null,
  signature_type text not null,
  validation_result text not null check (validation_result in (
    'VALID',
    'INVALID',
    'EXPIRED',
    'UNTRUSTED',
    'REVOKED',
    'VALIDATION_PENDING'
  )),
  signed_at timestamptz not null,
  transaction_id uuid not null unique,
  created_at timestamptz not null default now()
);

create index digital_signatures_application_idx on public.digital_signatures (application_id);

create table public.signature_audit_logs (
  id uuid primary key default gen_random_uuid(),
  signature_id uuid references public.digital_signatures (id) on delete restrict,
  event text not null,
  result text not null,
  actor_id uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  code uuid not null unique default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete restrict,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.users (id) on delete set null,
  action text not null,
  resource_type text not null,
  resource_id text,
  previous_value jsonb,
  new_value jsonb,
  ip_address inet,
  created_at timestamptz not null default now()
);

create index audit_logs_resource_idx on public.audit_logs (resource_type, resource_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

comment on table public.audit_logs is
  'Permanent record of important actions. Passwords and private keys must never be written here.';

create table public.system_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create trigger users_set_updated_at before update on public.users
  for each row execute function public.set_updated_at();
create trigger user_profiles_set_updated_at before update on public.user_profiles
  for each row execute function public.set_updated_at();
create trigger applications_set_updated_at before update on public.applications
  for each row execute function public.set_updated_at();
create trigger application_persons_set_updated_at before update on public.application_persons
  for each row execute function public.set_updated_at();
create trigger application_fields_set_updated_at before update on public.application_fields
  for each row execute function public.set_updated_at();
create trigger application_field_values_set_updated_at before update on public.application_field_values
  for each row execute function public.set_updated_at();
create trigger application_reviews_set_updated_at before update on public.application_reviews
  for each row execute function public.set_updated_at();
create trigger serial_number_settings_set_updated_at before update on public.serial_number_settings
  for each row execute function public.set_updated_at();
create trigger serial_number_sequences_set_updated_at before update on public.serial_number_sequences
  for each row execute function public.set_updated_at();
create trigger digital_certificates_set_updated_at before update on public.digital_certificates
  for each row execute function public.set_updated_at();
create trigger system_settings_set_updated_at before update on public.system_settings
  for each row execute function public.set_updated_at();

create trigger application_comments_immutable
  before update or delete on public.application_comments
  for each row execute function public.reject_mutation();
create trigger application_status_histories_immutable
  before update or delete on public.application_status_histories
  for each row execute function public.reject_mutation();
create trigger serial_number_assignments_immutable
  before update or delete on public.serial_number_assignments
  for each row execute function public.reject_mutation();
create trigger signed_documents_immutable
  before update or delete on public.signed_documents
  for each row execute function public.reject_mutation();
create trigger digital_signatures_immutable
  before update or delete on public.digital_signatures
  for each row execute function public.reject_mutation();
create trigger signature_audit_logs_immutable
  before update or delete on public.signature_audit_logs
  for each row execute function public.reject_mutation();
create trigger audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function public.reject_mutation();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is null or length(btrim(new.email)) = 0 then
    raise exception 'An email address is required.';
  end if;

  insert into public.users (id, email)
  values (new.id, btrim(new.email))
  on conflict (id) do update set email = excluded.email;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.handle_auth_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.users set email = btrim(new.email) where id = new.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_auth_user_email_change();

insert into public.roles (code, name, description) values
  ('admin', 'Admin', 'Manages accounts, records, serial inventory, and certificate authorization.'),
  ('client', 'Client', 'Prepares and tracks applications.'),
  ('verifier', 'Verifier', 'Reviews submitted applications.'),
  ('final_verifier', 'Final Verifier', 'Completes final review, signing, and serial issuance.');

insert into public.permissions (code, description) values
  ('users.manage', 'Create and maintain user accounts.'),
  ('users.read', 'View user accounts.'),
  ('applications.read', 'View applications allowed for the role.'),
  ('applications.create', 'Create and submit client applications.'),
  ('applications.review', 'Review applications as a verifier.'),
  ('applications.final_review', 'Perform final verification.'),
  ('documents.read', 'View supporting documents.'),
  ('documents.upload', 'Upload supporting documents.'),
  ('serials.read', 'View serial number records allowed for the role.'),
  ('serials.manage', 'Configure and import serial numbers.'),
  ('serials.issue', 'Issue serial numbers.'),
  ('certificates.read', 'View certificate metadata and authorizations.'),
  ('certificates.authorize', 'Grant or revoke certificate authorization.'),
  ('certificates.register', 'Register a signing certificate for the signed-in final verifier.'),
  ('signatures.read', 'View signature status and history.'),
  ('signatures.sign', 'Cryptographically sign an approved document.'),
  ('reports.read', 'View operational reports.'),
  ('settings.manage', 'Maintain organizational settings.'),
  ('audit.read', 'View the permanent audit trail.');

insert into public.role_permissions (role_id, permission_id)
select roles.id, permissions.id
from public.roles
join public.permissions on (
  (roles.code = 'admin' and permissions.code in (
    'users.manage', 'users.read', 'applications.read', 'documents.read',
    'serials.read', 'serials.manage', 'certificates.read', 'certificates.authorize',
    'signatures.read', 'reports.read', 'settings.manage', 'audit.read'
  ))
  or (roles.code = 'client' and permissions.code in (
    'applications.read', 'applications.create', 'documents.upload', 'serials.read', 'signatures.read'
  ))
  or (roles.code = 'verifier' and permissions.code in (
    'applications.read', 'applications.review', 'documents.read'
  ))
  or (roles.code = 'final_verifier' and permissions.code in (
    'applications.read', 'applications.final_review', 'documents.read',
    'certificates.register', 'signatures.read', 'signatures.sign', 'serials.read', 'serials.issue'
  ))
);

insert into public.serial_number_settings (prefix, year_format, starting_sequence, digit_length, format_template, is_active)
values ('ERS', 'YYYY', 1, 6, '{prefix}-{year}-{sequence}', false);

insert into public.system_settings (key, value) values
  ('organization_name', '"E-RSIS"'::jsonb),
  ('issuance_order', '"sign_then_issue"'::jsonb),
  ('allowed_signature_types', '["pades"]'::jsonb);

-- Production storage for signed PDFs. Local config already declares this bucket.
-- A remote migration must create it too, and it must stay private.
-- The reference counter is also locked down. It was created after the first RLS pass.

alter table public.application_reference_counters enable row level security;
alter table public.application_reference_counters force row level security;
revoke all on table public.application_reference_counters from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'signed-documents',
  'signed-documents',
  false,
  20971520,
  array['application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

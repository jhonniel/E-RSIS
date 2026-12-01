# Backup and recovery

Supabase holds the system of record. Vercel holds the application build, which can be deployed again from this repository. Do not treat a Vercel deployment as a data backup.

## What must be recoverable

- Postgres tables, including applications, serial inventory, assignments, certificates metadata, signature rows, and audit logs
- Private Storage objects in `application-documents` and `signed-documents`
- Auth users, because `public.users.id` matches `auth.users.id`

Signed documents, signature rows, serial assignments, status history, comments, and audit logs are historical records. Recovery restores them. It does not edit or delete them to make a current state look cleaner.

Passwords stay in Supabase Auth. PKCS#12 files and passphrases are not in the database or in Storage, so a backup cannot contain them. A signer still has to present the certificate file at signing time.

## Backups

Use the Supabase project backups for the database. For a government system, enable point-in-time recovery on the production plan so a restore can return to a chosen time rather than only the latest daily backup.

Storage is not covered by a database snapshot. Schedule a copy of both private buckets to a second private location in the same provider region. Keep the copy private, and do not publish the signed PDFs.

Record the Vercel environment variable names, not their values, in the team password store. The service-role key must be recoverable by the operators who are allowed to administer production, and by nobody else.

Test a restore on a separate Supabase project before relying on the procedure. Do not restore production data over the development project.

## Restore

1. Choose the recovery time and restore the database into a new Supabase project, or into the current project only when the operator has approved replacing it.
2. Restore the two Storage buckets into that same project. Paths stored in `application_documents` and `signed_documents` must match the restored objects.
3. Confirm Auth users exist for the restored `public.users` rows. A database restore that omits Auth leaves accounts that cannot sign in.
4. Point the Vercel environment at the restored project URL and keys. Set the Auth site URL and redirect URLs to the production origin before users sign in.
5. Check one application from each stage, one signed PDF download, and one issued serial. Confirm the audit log still rejects updates and deletes.

## What not to do

- Do not run a manual `update` or `delete` against signature, assignment, history, or audit tables to repair a record.
- Do not make either document bucket public during a restore.
- Do not copy production rows into a developer database. Use a masked sample when a developer needs data.

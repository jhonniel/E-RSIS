# E-RSIS data model

The schema stores accounts, client applications, serial inventory, and signature evidence. Passwords stay in Supabase Auth. Private keys, P12 files, and certificate passwords are not columns in this schema. Application file bytes stay in the private `application-documents` bucket; the database stores the path and checksum only.

Public APIs and URLs use `code` (uuid). `id` is the internal primary key and is not returned to the browser.

```mermaid
erDiagram
  users ||--o| user_profiles : has
  users ||--o| user_roles : assigned
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : includes
  permissions ||--o{ role_permissions : included

  users ||--o{ applications : submits
  applications ||--o{ application_persons : includes
  application_fields ||--o{ application_field_values : defines
  application_persons ||--o{ application_field_values : answers
  applications ||--o{ application_documents : attaches
  applications ||--o{ application_reviews : reviews
  application_reviews ||--o{ application_field_checks : checks
  applications ||--o{ application_comments : notes
  applications ||--o{ application_status_histories : records
  applications ||--o{ application_assignments : assigns
  users ||--o{ application_assignments : receives

  serial_number_settings ||--o{ serial_sequences : numbers
  serial_sequences ||--o{ serial_batches : contains
  serial_batches ||--o{ serial_inventory : holds
  serial_inventory ||--o| serial_assignments : issues
  application_persons ||--o| serial_assignments : receives

  users ||--o{ digital_certificates : registers
  digital_certificates ||--o{ certificate_authorizations : authorizes
  users ||--o{ certificate_authorizations : granted
  applications ||--o{ signed_documents : produces
  signed_documents ||--|| digital_signatures : proves
  digital_signatures ||--o{ signature_audit_logs : audits

  users ||--o{ notifications : receives
  users ||--o{ audit_logs : performs
```

## Account rules

- `users.id` matches `auth.users.id`. A trigger creates the public row when Auth creates a user.
- One role per user. The last active admin cannot be removed or demoted, and an admin cannot remove their own admin access.
- New accounts start with `must_change_password`. Only the service role can clear that flag, after a real password change.
- Account changes are written to `audit_logs`. Comments, status history, serial assignments, signed documents, signatures, and audit rows reject updates and deletes. `audit_logs.code` is the public activity identifier.

## Visibility

Row level security is enabled and forced. Authenticated users can select rows they are allowed to see. They cannot insert, update, or delete workflow tables directly. Account changes go through security-definer functions that check the admin role and write the audit row in the same transaction.

Verifier reads follow assignment. The final verifier can read applications once they have been forwarded. Clients can read their own applications.

## Client applications

- A client can change an application only while it is `draft` or `returned_for_correction`. Submission sets the status to `submitted`.
- The public application reference, `E-RSIS-{year}-{sequence}`, is assigned on the first submission from `application_reference_counters`. It is not a person serial number.
- Extra individual questions live in `application_fields`. Deactivating a field keeps its existing answers. Required extra fields are enforced on submission.
- Supporting documents are soft-deleted. The storage object is removed only while the application is still editable.

## Verification

- A submitted application is visible to every verifier until one claims it or an administrator assigns it.
- The active verifier can mark fields, add comments, return the application, or forward it. Comments are not edited or deleted.
- Field results belong to the open verification review. Returning sets the status to `returned_for_correction`. Forwarding sets it to `awaiting_final_verification` and does not approve the application.
- One active verifier assignment is allowed. Older assignments stay in place with `released_at` set.
- A final verifier claims an application in `awaiting_final_verification`. Approval moves it to `awaiting_signature` when issuance is configured as sign-then-issue. Returning to a verifier puts it back in the verifier queue. Returning to the client uses `returned_for_correction`.
- Approval does not create a signed document. Signing stores an unsigned PDF version and a signed PDF version in `signed_documents`, plus an immutable `digital_signatures` row. The headline result is `UNTRUSTED` because no trust anchor is configured. The seeded order then moves the application to `awaiting_serial_issuance`.
- Each individual receives at most one `serial_number_assignments` row. Inventory states are `available`, `assigned`, and `voided`. Rows are not deleted. `sort_key` preserves generation and upload order. Issuance locks the next available row and does not reuse a voided or previously assigned serial.
- `digital_certificates` stores metadata and a fingerprint only. Certificate files and passphrases are not columns. Revocation sets `revoked_at` on the authorization and does not delete the certificate row.

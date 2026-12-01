# E-RSIS architecture

Phase 2 adds the database, authentication, and user management behind the same deployment shape. Application workflow, signing, and serial issuance come later.

## Runtime

```mermaid
flowchart LR
  Browser["React SPA"]
  Vercel["Vercel Functions /api/v1"]
  Edge["Supabase Edge Functions"]
  Data["Supabase Postgres, Auth, Storage, Realtime"]

  Browser -->|"anon key, RLS"| Data
  Browser -->|"privileged operations"| Vercel
  Vercel -->|"service role, server only"| Data
  Edge -->|"notifications and integrations"| Data
  Vercel -.->|"later: invoke notifications"| Edge
```

The browser uses three channels:

1. **Supabase anon client.** Auth, row-level-security queries, realtime, and storage URLs that the signed-in user is allowed to see. The anon key is public. The service-role key is never shipped to the browser and is never given a `VITE_` prefix.
2. **`/api/v1` on Vercel.** Node.js work that must stay server-side: PDF generation, P12 parsing, signing, privileged writes, and anything that needs the service role.
3. **Supabase Edge Functions.** Notifications and other integrations that fit the Deno runtime. PKCS#12 and PDF signing do not run here. Those libraries are Node.js packages and will be verified on Vercel Functions before they are installed.

Vite serves the SPA locally and forwards `/api/v1` to the same router the Vercel functions use. `GET /api/v1/health` stays in `api/v1/health.ts`. Every other `/api/v1` route is handled by `api/v1/[...path].ts`.

## Authorization boundary

Public registration is closed. An administrator creates each account. Sign-in, session refresh, sign-out, password changes, and user management go through `/api/v1`.

- The refresh token is an httpOnly cookie scoped to `/api/v1/auth`.
- The access token stays in memory and is sent as a bearer token. It is not written to `localStorage`.
- The service-role key stays on the server. It creates Auth users, sends recovery mail, and clears the temporary-password flag. Profile, role, status, and audit writes use the admin's own token so the database can reject a non-admin.
- PostgreSQL row level security is enabled and forced. The browser cannot write workflow tables directly.
- The sidebar preference is the only local preference, and it is not sensitive.

The data model is in [erd.md](erd.md). Clients create and submit applications through `/api/v1`. Supporting files go to the private `application-documents` bucket through a short-lived upload URL, and downloads use a short-lived signed URL. A verifier can claim a submitted application, record field checks and comments, return it, or forward it. A final verifier can claim that application, approve it, or send it back. Approval follows the configured issuance order. With the seeded sign-then-issue order, approval waits for a signature, a successful signature waits for serial issuance, and issuance completes the application. Production settings are in [production.md](production.md). Backups are in [backup.md](backup.md).

## P12 signing

Signing runs in the Node API. The final verifier registers certificate metadata, then uploads the PKCS#12 file again at signing time. The file and passphrase stay in memory for that request and are not written to Postgres, logs, or the response.

```mermaid
sequenceDiagram
  participant FinalVerifier
  participant API as Vercel Function
  participant Memory as In-memory PKCS#12
  participant Store as Private Storage
  participant Audit as Postgres audit

  FinalVerifier->>API: Approved application, certificate file, and passphrase
  API->>API: Match the certificate fingerprint to an authorized registration
  API->>Memory: Parse the file and validate key usage
  Memory->>API: Sign a new PDF, then verify the byte range
  API->>Store: Save the unsigned PDF and the signed PDF
  API->>Audit: Store metadata, fingerprint, hash, and UNTRUSTED
  API->>Memory: Discard the passphrase and key material
  API-->>FinalVerifier: Verification status and document reference
```

- A correct passphrase only opens the file. It does not prove the certificate is trusted.
- No trust list, OCSP, or CRL is configured. A signature that matches is stored as `UNTRUSTED`. An expired certificate is `EXPIRED`. A broken signature is `INVALID`. The signer does not store `VALID` or `REVOKED`.
- The unsigned PDF is kept as an earlier immutable version. The signed PDF is a new version and is not modified afterward.
- An administrator can see certificate metadata and revoke authorization. That does not reveal another person's private key or passphrase.
- The database function that records a signature is executable by the service role. The API calls it only after the byte-range check succeeds.
- With the seeded `sign_then_issue` setting, a recorded signature moves the application to `awaiting_serial_issuance`. The final verifier then issues one serial number per individual.
- If issuance is configured as `issue_then_sign`, approval waits for serial numbers first. Numbers that already exist are written into the PDF when it is signed. A signed PDF is never edited to add a serial number.

## Serial numbers

Serial issuance runs in one Postgres transaction. The application row and the next available inventory rows are locked with `FOR UPDATE`. The inventory serial is unique, an assignment cannot be updated or deleted, and a voided number is never returned to the available pool. Issuing the same application again returns the serials already stored and does not consume another number.

An administrator configures the format, generates numbers, or imports a `.csv` or `.xlsx` column. Import is all or nothing after a preview. Uploaded order is kept with a sort key.

## Reports

The admin dashboard and the reports page read through `reports.read`. Counts come from the live tables. Recent activity uses the audit log and its public code. CSV export repeats the same filters, stops at 5000 rows, and leaves formulas in spreadsheet cells inert. Report queries do not update or delete historical rows.

## Application flow

The business flow below is the target. Phase 1 does not persist applications or change statuses.

```mermaid
flowchart TD
  Client["Client drafts and submits"] --> Verifier["Verifier reviews"]
  Verifier -->|"corrections"| Client
  Verifier --> Final["Final verifier"]
  Final -->|"corrections"| Verifier
  Final -->|"corrections"| Client
  Final --> Pdf["Generate official PDF"]
  Pdf --> Sign["P12 signature and verification"]
  Sign --> Serial["Serial issuance"]
  Serial --> Done["Completed"]
```

Status changes will be server-validated. The interface will not update application status directly.

## Design system

The interface is a light neutral workspace.

- Background `#f3f5f7`, cards `#ffffff`, ink `#142033`, primary `#17324d`, ring `#1f6f8b`
- Plus Jakarta Sans, set locally through Fontsource
- 8px spacing, 14px card radius, hairline borders, and a soft card shadow
- Lucide icons only
- Desktop sidebar, collapsible to an icon rail
- Tablet and mobile use a dialog drawer, single-column cards, and horizontally scrollable tables
- Every dashboard starts from an empty registry: zero counts, empty tables, and explicit empty copy

Status color is reserved for API and database state in Phase 1. Application status badges arrive with the workflow.

## Deployment

Vercel builds the Vite app from `dist` and deploys `api/` as serverless functions. Supabase hosts Postgres, Auth, Storage, Realtime, and Edge Functions. Phase 1 does not require a separate application server. A signing service can be introduced later behind the same API prefix.

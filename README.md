# E-RSIS

Electronic Records and Serial Issuance System. Phase 9 prepares production deployment and the checks that guard it.

Laravel and PHP are not part of this project.

## Phase 9 scope

Included:

- API, role, workflow, signature, and row-level-security checks
- Node.js function settings for PDF signing
- Private signed-document storage in the migrations
- Production and backup procedures

The hosted project is not created from this workspace. Follow [docs/production.md](docs/production.md) and [docs/backup.md](docs/backup.md).

The data model is in [docs/erd.md](docs/erd.md). The signing design is in [docs/architecture.md](docs/architecture.md). A matching signature is recorded as untrusted until a trust list, OCSP, or CRL is configured.

## Requirements

- Node.js 22 or newer
- npm
- Docker, only when you want the local Supabase stack

## Install

```bash
npm install
cp .env.example .env
```

Leave the keys empty until local Supabase is running. Never put the service-role key in a `VITE_` variable, and do not commit a real bootstrap password.

## Local development

```bash
npm run dev
```

Open http://localhost:5173. The home screen asks you to sign in. The dev server answers `/api/v1`, including `GET /api/v1/health`. Vercel serves the same routes from `api/v1`.

```bash
npm test
npm run lint
npm run build
npm run preview
```

## Local Supabase

Docker is required. The CLI is installed as a dev dependency.

```bash
npm run supabase:start
npm run supabase:status
npm run supabase:stop
```

After startup, copy the local API URL, anon key, and service-role key into `.env`. Set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`, then create the first admin:

```bash
npm run admin:bootstrap
```

Restart `npm run dev` after changing `.env`. Studio runs at http://127.0.0.1:54323. Recovery mail appears in the local mailbox at http://127.0.0.1:54324. Auth redirects include the sign-in origin and `/reset-password`.

Migrations run when the local stack starts. Docker was not available in this workspace, so the migrations have not been applied here.

## Project structure

```text
api/v1/                   Vercel functions
server/                   API router, auth, applications, signing, and serials
shared/                   Contracts used by the browser and the API
src/                      React application
supabase/migrations/      Schema and row level security
supabase/config.jsonc     Local Supabase configuration
scripts/bootstrap-admin.mjs
docs/architecture.md
docs/erd.md
docs/production.md
docs/backup.md
```

## Phase 9 checklist

- [x] Reject unsigned API calls when the server is configured
- [x] Check role permissions, workflow transitions, serial locks, and forced row level security
- [x] Keep PDF signing on a Node.js function with time for the signature
- [x] Document production deployment, backups, and restore
- [ ] Vercel project created and deployed
- [ ] Hosted Supabase project linked and migrations applied
- [ ] Live two-session serial issuance test against Postgres

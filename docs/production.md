# Production

E-RSIS is hosted as a Vite site and Node.js functions on Vercel, with Supabase for Postgres, Auth, and private Storage. Do not deploy the API to Vercel Edge. PKCS#12 parsing and PDF signing need Node.js.

This workspace has not been linked to a Vercel project or a hosted Supabase project. The steps below are the deployment procedure. They do not create those projects by themselves.

## Vercel

1. Create a Vercel project from this repository. The framework is Vite. `vercel.json` builds with `npm run build` and publishes `dist`.
2. Routes under `/api/` stay on functions. Every other path rewrites to `index.html`.
3. `api/v1/[...path].ts` sets `runtime` to `nodejs` and `maxDuration` to 60. The Vercel plan must allow a 60-second function. A 10-second limit can cut off PDF signing.
4. Set these environment variables on the server. Do not mark the service-role key as exposed to the browser.

| Name | Where it is used |
| --- | --- |
| `VITE_SUPABASE_URL` | Browser, anon client only |
| `VITE_SUPABASE_ANON_KEY` | Browser, anon key only |
| `SUPABASE_URL` | API |
| `SUPABASE_ANON_KEY` | API, user JWT calls |
| `SUPABASE_SERVICE_ROLE_KEY` | API only: Auth admin, signed upload URLs, and the signature record |
| `APP_ORIGIN` | Password-recovery links. The production origin, with no trailing slash |

`VITE_` values are public. Never put `SUPABASE_SERVICE_ROLE_KEY` in a `VITE_` name.

5. Deploy with the Vercel CLI or a Git integration after those variables exist. Confirm `GET /api/v1/health` returns `ok` and an unsigned visit to `/admin` opens the sign-in page.

## Supabase

1. Create a Postgres 17 project. Do not load a copy of another environment's data into it.
2. In Authentication, match `supabase/config.jsonc`:
   - Disable signups and anonymous sign-ins.
   - Set the minimum password length to 12 and require lower-case, upper-case, and digits.
   - Rotate refresh tokens.
   - Set the site URL to the production origin.
   - Allow only that origin and `{origin}/reset-password` as redirect URLs.
3. Apply the migrations with the Supabase CLI:

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push
```

`db push` creates the private `signed-documents` bucket as well as the application tables. Both document buckets stay private. The browser receives only short-lived signed URLs.

4. Copy the project URL, anon key, and service-role key into the Vercel environment. Then create the first admin from a trusted machine:

```bash
npm run admin:bootstrap
```

The bootstrap password is not stored in Postgres. Do not commit it.

5. Confirm row level security in the hosted database: every public table is enabled and forced, and authenticated users have `select` plus the granted functions, not direct insert, update, or delete.

## What was not run here

Docker is not available in this workspace, so the migrations were not applied to a database and the application was not deployed. A live two-session serial issuance test still needs Postgres. The automated contract checks that issuance locks the next inventory row with `FOR UPDATE`, that the serial and the person assignment are unique, and that an assignment cannot be updated or deleted.

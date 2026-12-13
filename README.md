# FaceWeb

FaceWeb Phase 1 establishes the secure, modular web foundation for the product.

## Stack

- Next.js App Router, React, TypeScript, and Tailwind CSS
- PostgreSQL with Prisma
- Auth.js credentials sign-in with hashed passwords and signed JWT sessions
- Redis-backed API rate limits
- Redis-backed BullMQ job queue and JSON cache utilities
- Zod request validation
- Provider-independent payment, AI-processing, and real-time adapter contracts

## Local setup

1. Install Node.js 22.12 or later and PostgreSQL. Redis is required for registration and
   privileged write APIs.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `REDIS_URL`, the
   canonical `APP_URL`, and a cryptographically random `AUTH_SECRET` (at least 32
   bytes). Do not commit `.env`. Configure the trusted reverse proxy to replace
   incoming `X-Forwarded-For` values before forwarding requests.
3. Run `npm install`, `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`.
4. To create an initial administrator during seeding, set either
   `SUPER_ADMIN_EMAIL`/`SUPER_ADMIN_PASSWORD` or `ADMIN_EMAIL`/`ADMIN_PASSWORD`.
   Passwords must be at least 12 characters and each pair must be set together.
   No default administrator credentials are created. Admins can read the admin
   console; only Super Admins can change platform billing and access settings.
   Bootstrap accounts are created only when the email is unused; rerunning the
   seed does not change an existing account's role, activation status, or password.
5. Run `npm run dev`.

On Windows, the local PostgreSQL and Redis-compatible development processes can be
started, checked, and stopped with
`powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\dev-infrastructure.ps1 start`
(replace `start` with `status` or `stop` as needed). This process-scoped policy
override does not change the machine's execution policy. If PowerShell blocks the
npm script shim, use `npm.cmd` in its place. The service binaries, database data,
Redis configuration, and logs live under the current user's local application data
folder; no Windows services or project-local credentials are required.

The initial migration and seed create a Free plan, starter feature catalog, and global
settings with Free Mode enabled. Free Mode bypasses paid subscription checks only for
features explicitly included in Free Mode; Super Admin can turn it off and manage
feature access, plans, subscriptions, and trials.
Rerunning the seed does not reset existing feature names, descriptions, availability,
or Free Mode inclusion settings.

Redis is also the boundary for background face-analysis jobs and short-lived cached
JSON. The job contract stores asset references, not raw face media. A worker processor
must be supplied by the deployment that installs the relevant model pipeline.

## Payment configuration

The platform always includes a provider-neutral gateway contract and registry. No
payment provider is bundled or activated. A provider adapter must be installed and
registered before a configured gateway can be activated. Checkout requests include
the plan amount and currency, and paid webhook events must report verified amounts
that match the selected plan before access is granted. Provider credentials are
encrypted with AES-256-GCM using `PAYMENT_ENCRYPTION_KEY` (base64-encoded 32-byte
key) and are never returned by API responses or written to audit logs. Do not
configure live credentials until a provider adapter and key-management process have
been reviewed. Generate the encryption key locally with
`node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`
and store it only in the deployment secret manager.

## Validation

- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`

### Isolated local integration verification

Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\test-integration.ps1`
from the repository root. The runner requires `.env` to point to the local `faceweb`
PostgreSQL database and authenticated loopback Redis. It verifies service ownership,
uses a fresh `faceweb_integration_*` database and atomically reserves an empty
non-default Redis logical database before running, and applies migrations only to
the new database. The reservation prevents concurrent integration runners from
sharing Redis state; it is released only by its owner. It does not seed, drop,
reset, flush, or modify the existing `faceweb` database. It generates temporary
integration identities and keys, runs unit and integration checks, builds and starts
the app on loopback, and checks Auth.js sessions, authorization, entitlements, and
audit logging over HTTP. Services started by the runner are stopped afterward; the
isolated test database is retained for inspection.

Tests that need PostgreSQL or Redis should use dedicated local instances; the unit
suite does not require either service.

## Phase 1 boundaries

Phase 1 includes the platform/auth/billing foundation and adapter boundaries. It does
not include a production payment provider, model weights, LiveKit deployment, or an
Electron client. The MediaPipe runtime is served locally; inference needs a model file
you supply through `NEXT_PUBLIC_FACE_LANDMARKER_MODEL_URL`. No model API, external
inference service, or usage tier is assumed.

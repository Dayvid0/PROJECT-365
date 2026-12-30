# ETHOS

ETHOS is a private-by-default habit tracker built as a standalone Next.js web/PWA app.

It uses the Next.js App Router, React Query, Drizzle + libSQL, Better Auth, Tailwind v4,
shadcn-style UI components, Recharts, Zod, and Vitest. This repo does **not** contain
Firebase, Expo, or native app code.

## Product boundaries

ETHOS is built around privacy and consent:

- Accounts use Better Auth email/password sessions. All workspace reads and writes are
  scoped to the signed-in user.
- Habit data is private by default. Nothing is shared through a circle invite, join, or
  partner connection by itself.
- Partner and circle invitations use exact email addresses and signed-in acceptance.
- Sharing requires an explicit preview and field-level grant. Revoking a grant removes
  access.
- Weekly journal answers stay in the current browser and are not synced or backed up.
  Previously synced weekly notes stay private and remain available separately.
- Block and mute boundaries are symmetric. Removed or departed members' support activity
  stays removed.
- Reminders are honest in-app nudges; snooze/dismiss are session-only.
- Public challenge discovery is signed-in only and closed unless both moderator
  environment values are configured. There are no public profiles, user search, DMs,
  leaderboards, participant names, progress feeds, or rankings.
- Moderator access is an environment allowlist, never a self-assigned role.
- Full JSON restore is transactional and clears stale offline logs. Account deletion is
  transactional and removes owned/social records.

Status meaning in the grid:

- `✔` complete
- `✗` missed
- `⚠` excused — outside your control and excluded from scoring; stored as a skip
  exception, not as partial progress
- `◐` partial, where partial tracking is explicitly supported

Open a cell to save a status, count, or timer and an optional note. For a habit
with several check-ins per day, choose which check-in to edit. A day is complete
only when all scheduled check-ins are complete.

## Quick start

```bash
corepack pnpm install
cp .env.example .env.local
corepack pnpm db:migrate
corepack pnpm dev
```

Then open <http://localhost:3000>, register, and choose either the starter set or an
empty grid during onboarding.

Generate a real auth secret with:

```bash
openssl rand -base64 32
```

`BETTER_AUTH_URL` must match the origin you actually browse. If Next.js moves from port
3000 to 3001, update that value before signing in.

Never commit `.env.local`, real secrets, local databases, or database backups.

## Environment

| Variable | Purpose |
| --- | --- |
| `TURSO_DATABASE_URL` | `file:local.db` for local development, or a hosted `libsql://...` URL |
| `TURSO_AUTH_TOKEN` | Auth token for hosted libSQL/Turso; leave empty for local files |
| `BETTER_AUTH_SECRET` | Required random secret for signing sessions |
| `BETTER_AUTH_URL` | Exact app origin, including scheme and port |
| `GOOGLE_CLIENT_ID` | Optional Google OAuth client ID; set together with `GOOGLE_CLIENT_SECRET` |
| `GOOGLE_CLIENT_SECRET` | Optional Google OAuth client secret; never commit it |
| `MODERATOR_EMAILS` | Comma-separated exact account emails allowed to moderate; leave empty to keep discovery closed |
| `MODERATOR_CONTACT_EMAIL` | Public contact address shown in community rules; leave empty to keep discovery closed |
| `DAYMARK_OWNER_ID` | Exact immutable `users.id` of the sole dashboard owner in this database (account directory and usage reports). No email, moderator or shared-workspace fallback. |
| `DAYMARK_USAGE_ENABLED` | Set to `true` to offer first-party measurement. Defaults off; also requires the owner ID and a random auth secret of at least 32 characters. |
| `DAYMARK_SERVER_TIMING` | Set to `true` to allow opt-in server timing (`X-Workbench-Timing`); still requires `?timing=true` on each request. Defaults off. |

### Google sign-in (optional)

Email and password sign-in always works. To also offer “Continue with Google”:

1. In Google Cloud, create an OAuth client ID of type **Web application**.
2. Add the exact redirect URI `${BETTER_AUTH_URL}/api/auth/callback/google` — for local QA on port 3105 that is `http://127.0.0.1:3105/api/auth/callback/google`; in production it is your Vercel origin plus the same path.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.local` (local) or as host environment variables (production), then rebuild/restart.

The Google button is hidden when either value is missing, so a local build without Google credentials is unaffected. If an existing email/password account uses the same verified Google email, Better Auth links the Google sign-in to that account rather than creating a duplicate.

Public discovery stays closed while either `MODERATOR_EMAILS` or
`MODERATOR_CONTACT_EMAIL` is empty. When both are set, only allowlisted accounts can
approve challenges or review reports. Moderator emails are read server-side only and
are never sent to the browser.

For production, set the exact public origin, use a hosted database with a real backup
procedure, run migrations, then build and start:

```bash
corepack pnpm db:migrate
corepack pnpm db:quotes
corepack pnpm build
corepack pnpm start
```

`db:quotes` seeds the curated QuoteSlate snapshot; the daily `/api/cron/quotes`
job refreshes it automatically once `CRON_SECRET` is configured. If a deployment
skipped migration `0016`, the quote repository creates the additive quote tables
on first use and seeds lazily, so the daily card recovers without a manual migration.

The included `db:backup` and `db:restore` scripts support local `file:` databases only.
Hosted databases need their provider's snapshot/backup tooling.

Use `corepack pnpm db:migrate` rather than calling `drizzle-kit migrate` directly.
If the app already added `user_preferences.week_starts_on`, the command verifies
that the column matches migration `0017` and records it without changing existing
Monday or Sunday preferences.

### Private platform usage

Run `corepack pnpm db:migrate` on the same database as the app (usage migrations `0010`–`0012`). Set the owner ID and usage flag **server-side** in the intended environment and redeploy. Neither variable is public. Use a different database for QA. `/usage-dashboard` and its aggregate CSV both resolve a fresh database session before reading anything. `/app/analytics` still describes only the signed-in user's habits.

On the dashboard, **Users** (`/usage-dashboard#users`) lists current Better Auth accounts by display name and UTC sign-up date, newest first. It reads the existing `users` table, including accounts that never opted in. Reporting dates and the usage flag do not filter the directory. Account records are never joined to browser events or included in `/api/platform/report`.

Measurement starts when a browser opts in at `/usage-privacy`, even before sign-in. A signed, HttpOnly first-party identifier lasts up to 90 days; only a keyed pseudonym is stored. Switching accounts in one browser does not multiply visitors. DNT/GPC suppress collection. Turning measurement off erases that identifier's observations and invalidates it for outstanding requests. Account export/restore never reads or writes platform observations. No third-party service, sampled demo data or historical backfill is involved.

| Report | Definition |
| --- | --- |
| Visitors and visits | Distinct consenting browsers, and visits with an event in range. Tabs share a visit until a 30-minute inactivity gap. A visit spanning UTC buckets counts in each active bucket but once in the period total. |
| DAU / WAU / MAU | Distinct observed browsers in the 1 / 7 / 30 UTC dates ending on the selected date, independent of the chart range. Today's data is incomplete. |
| Frequency and duration | Visits per browser and the share with at least two visits **in the selected period**. Duration is the mean first-to-last observed time in range over visits with two distinct timestamps, not time spent with the tab open. |
| Day 1 / 7 / 30 retention | Of browsers first observed in range, how many returned on that exact UTC day? Only fully elapsed target days enter the denominator. With a 30-day window, day-30 retention cannot mature; choose 90 days. |
| Features and drop-off | Count of qualifying actions and distinct browsers. Onboarding counts the first successful transition, habit creation excludes starter sets/imports, and check-ins count completed manual/timer saves. Weekly reviews count visible opens and non-empty synced note saves from the older flow, not device-only journal saves. The funnel requires landing → onboarding → completed check-in in order and in range. |
| Audience and coverage | Coarse first screen width per visit; no referrer, device fingerprint, raw path, account ID or personal content. Reports use at most 120 UTC days. Older rows are pruned on writes. Before the earliest retained event, traffic is unknown. Missing observations and zero denominators are shown as unavailable. |

## Scripts

| Script | Purpose |
| --- | --- |
| `corepack pnpm dev` | Development server |
| `corepack pnpm build` | Production build |
| `corepack pnpm start` | Production server |
| `corepack pnpm typecheck` | `tsc --noEmit` |
| `corepack pnpm lint` | ESLint |
| `corepack pnpm test` | Vitest suite |
| `corepack pnpm test:watch` | Vitest watch mode |
| `corepack pnpm db:generate` | Generate Drizzle migrations after schema changes |
| `corepack pnpm db:migrate` | Apply Drizzle migrations |
| `corepack pnpm db:quotes` | Seed/refresh the vendored QuoteSlate quotes in the database |
| `corepack pnpm db:studio` | Drizzle Studio |
| `corepack pnpm db:backup` | Copy the local SQLite database into `.backups/` |
| `corepack pnpm db:restore <file>` | Restore a local SQLite database backup |

## Main routes

- Public: `/`, `/login`, `/register`, `/offline`, `/usage-privacy`
- Owner-only: `/usage-dashboard`, `/api/platform/report`; `/api/platform/consent` and `/api/platform/events` are write-only.
- Onboarding: `/onboarding`
- Workspace: `/app`, `/app/today`, `/app/grid`, `/app/habits`, `/app/habits/[habitId]`,
  `/app/analytics`, `/app/privacy`, `/app/settings`
- Accountability: `/app/accountability` and invite acceptance routes
- Circles: `/app/circles` and circle/invite routes
- Discovery/moderation: `/app/discover`, `/app/moderation`
- APIs: `/api/auth/*`, `/api/workspace/*`, `/api/health`, `/api/account`
- Exports: `/api/workspace/export` for CSV and
  `/api/workspace/export?format=json` for full workspace JSON
- Import: `POST /api/workspace/import` for transactional JSON restore

## Architecture

- `src/domain` — framework-free types, calculations, schedule rules, backup parsing,
  defaults, and CSV generation.
- `src/server` — Better Auth config, Drizzle schema/client/DAL, auth guards, and HTTP
  error helpers. Route handlers call `requireSession()`; moderators are checked with
  `requireModerator()`.
- `src/app` — App Router pages and route handlers.
- `src/lib/hooks` — React Query hooks with user-scoped cache keys and optimistic writes.
- `src/stores` — persisted offline queue; it stores no credentials and is cleared on
  sign-out.
- `src/components` — app shell, grid, charts, forms, marketing page, and copied UI
  primitives.

Authentication is enforced by a fast cookie check in `proxy.ts`, live
`requireSession()` checks in server layouts and route handlers, and tenant-scoped DAL
queries. The proxy is never treated as sufficient on its own.

## Offline behavior

Grid taps update the UI immediately. If a write fails, the change is queued in
localStorage, a toast explains what happened, and the queue is flushed on the next
`online` event or page load. Signing out discards the queue and clears the query cache.
Web push notifications are intentionally unavailable.

## Reference docs

- [Folio reuse notes](docs/FOLIO-REUSE.md)
- [Test seams](docs/TEST-SEAMS.md)
- [ETHOS integration plan](docs/ETHOS-INTEGRATION-PLAN.md) — historical reskin/design
  plan, not a launch checklist

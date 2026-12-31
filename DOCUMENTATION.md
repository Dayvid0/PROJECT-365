# ETHOS Documentation

## What ETHOS is

ETHOS is a web application for personal planning, habit tracking, journaling, finance management, and reading. It is used by signed-in account holders who each have a private workspace. ETHOS is live at https://ethos-habits.vercel.app.

## Accounts and workspaces

Sign in uses email and password with a minimum of 8 characters. After 5 consecutive failures the account is locked for 15 minutes, tracked uniformly by email. Per-endpoint IP rate limits keyed on trusted platform headers protect the auth routes. Session handling and account settings are available in the app. Email verification codes (6-digit, 10-minute expiry) are sent on sign-up when email sending is configured via RESEND_API_KEY and AUTH_EMAIL_FROM. Until email sending is configured the plugin stays disabled and password auth behaves as before. Multi-tenant isolation scopes habits, logs, reminders, notes, and sharing records to the signed-in user. One user cannot see another user's data.

## Navigation map

The app shell is an expandable 220px workspace rail from 1024px. Below it floats a frosted-glass pill navigation bar with Overview / Plan / Habits / Finance / More. On screens narrower than 768px the shell uses a 360px-first mobile frame with a safe-area-aware compact top bar, abbreviated sync status, bottom-anchored action sheets, and hides the compact navigation while a book reader is open. Only the actual destination link is marked current.

Section sub-navigation appears for Habits (Today/Manage/History), Grow (Goals/Journal/Reading & library), and Review (Insights/Analytics). On narrow screens these render as horizontally scrollable 44px pill chips with a dark active pill instead of the desktop segmented bar. Finance keeps its existing subsection nav.

The More sheet, accessible from the pill bar, holds Grow, Review, Community and available utilities.

### Route table

| Group | Route / Area | Description |
|---|---|---|
| Overview | `/app` | Owner-designed 2026-12-12 page with greeting hero, habits-done summary, check-in pills, quick-add dialog, daily quote, needs-attention strip, habit check-in tiles, current streaks card, four stat tiles, today's schedule and deadlines card, focus-this-week chart, rail with Focus panel, continue reading and upcoming goals, next 7 days and recorded finance balances |
| Plan | `/app/tasks` | Task creation, edit, complete, reopen, cancel, archive with priority, energy, due date, scheduled date/time, tags, one-level subtasks; activity history shown on detail |
| Plan | `/app/planner` | Month/week/day calendar with URL state, overlap lanes, compact mobile week agenda; all-day commitments before grouped read-only habit projections |
| Plan | Focus sessions | Timer-habit chips, + Tag a habit picker, + Link a task picker, optional session name, ring timer with presets 10/15/25/50/Custom, session note, pause/resume/complete/cancel, daily/weekly summaries |
| Habits | `/app/habits` | Active habits grouped by category (Health, Mindset, Learning, Routine, Work, Other) in 3-column card grid; category dots; schedule-aware streak chips; Linked to Focus/Reading labels; toolbar with debounced name search; sort (Manual order, A to Z, Longest streak, Recently added); cards/list view toggle; select mode with bulk archive; archived view with restore |
| Habits | Today view | Focus tile pinned at top (active/paused session or Open Focus); giant commitments count with progress bar; longest-streak spotlight with Check in; streaks-first check-in list; Four Areas conquest columns; Daily reflection link to Journal; this week strip (rate vs prior week + weekday letters); daily quote |
| Habits | Grid view | Month progress ring header; daily completion spark-bars per column; per-habit completion progress bars; weekly performance footer; monthly cells drillable for per-check-in edit including partial progress, count or timer values, notes |
| Habits | Detail | Per-habit history/progress view with 12-month heatmap over real days |
| Grow | Goals | Personal goals with dates, progress history, milestones, status, review notes; lightweight record links picked by name from existing habits, tasks, journal entries, finance records; suggestions built from existing progress; inline "write your own" form below the list; create/edit dialog retains input on failed saves |
| Grow | Journal | Private journal with desktop two-column layout (header actions, year heatmap, composer, search/filters, On This Day, weekly mood, insights, archive, slide-over viewer) and mobile Home/Archive/Insights stack (heatmap/mood, archive filters sheet, composer sheet, full-screen viewer); server-enforced PIN lock gate with 423 handling; inactivity auto-lock; manual lock; URL filter sync; preserved unsaved-changes/leave guards; local drafts; weekly-review import; feelings/energy/tags/linked goal/habit; streaks and freezes; search; heatmap; archive pagination; export; PIN lock and blur previews |
| Grow | Reading | Reading hub at `/app/reading` with dark reading-room hero, pages/minutes this week, Currently reading card, Log today's reading card, shelf rail (search, All/Reading/Not started filters, Upload PDF book, manual add-book form); Daily reading rule and Finish-by pace cards; PDF reader that pauses active-time tracking when browser window loses focus, tab hides, or reader is idle >2 minutes; covers from PDF first content page, uploaded cover, or generated cloth-style cover; never stock imagery |
| Grow | Library | Separate Grow entry; library imagery used for book covers and habit-detail banners |
| Finance | `/app/finance` | Accounts, transactions (idempotent with per-submission Idempotency-Key); quick entry; budgets (carry-over vs. zero-based strategy view, KPI strip, top spending categories); debts (Snowball/Avalanche/due-date payoff simulator, balance projection chart to simulation only); goals, reports; finance preferences (currency/balance anchors/budget anchor day); payment methods; subscriptions & recurring income/bill rules with Mark paid/Mark received; Monday-first payment calendar; net-worth hero card (recorded cash and savings with loans subtracted) beside plan-used card; amber quick entry; income-vs-spending (green/amber) and spending-trend charts; spending-by-category beside "What changed"; this month's records table; collapsed month-opening and preferences sections |
| Review | Insights | Read-only indicators for productivity, habit consistency, finance and personal development; finance uses same ledger summary as Overview: reporting-currency all-account and liquid balances, and liquid after upcoming recurring obligations; no aggregate life score; other currencies not added or converted |
| Review | Analytics | Weekly/monthly/yearly habit-progress trends; daily-score line chart; top-habit performance bars; per-habit rate bars; monthly rhythm wheel; conquest history; weekly review; merged Year in Review section (full-year totals across habits, conquered days, best streak, focus time, reading pages/finished books, completed tasks/goals, private journal entry count, monthly consistency chart, top habits ranking, year switcher; downloadable PNG summary card at /api/share/year-card); /app/analytics?view=yearly shows yearly mode on top, weekly/monthly below; /app/review/year redirects to /app/analytics?view=yearly |
| Community | Circles | Private circles, invites, membership, support/challenges panels |
| Community | Accountability partners | Partner invites, sharing/reporting flows; Grid "Share week" publishing and downloadable weekly PNG cards rendered from consent-filtered snapshot |
| Community | Discover/moderation | Discovery and moderation surfaces |
| Community | Safety/privacy controls | Sharing/privacy/reporting-related controls and policies |
| Utilities | Settings | Profile/preferences/theme/notification settings; calendar week-start preference; data/export/import controls |
| Utilities | Privacy page | Privacy information |
| Utilities | Owner usage dashboard (`/usage-dashboard`) | Owner-only registered-account directory, account-level activity (sign-ups, active/activated accounts in selected period from workspace records, independent of browser opt-in), opt-in browser usage reports (visits, DAU/WAU/MAU, retention, features, funnel), first-visit opt-in prompt (once per browser, suppressed by privacy signals or stored decline), first-party error monitoring (sanitized API 500s and opted-in client errors, migration 0024) |
| Utilities | DB migrations | Run `corepack pnpm db:migrate` against target DB; verifies user_preferences.week_starts_on matches migration 0017 before recording, without changing saved preferences |
| Utilities | Cron | Vercel cron/schedules configured for push sweep, task-recurrence maintenance and the New Year campaign push (`vercel.json`; `/api/cron/recurrence` and `/api/cron/new-year` secured by `CRON_SECRET`; New Year runs every 15 minutes via Vercel Schedules) |
| Utilities | Preview routes | /app/preview is an intentional reversible concept surface; /app/preview/reading permanently redirects to /app/reading |

## Focus

Focus sessions feature selectable focus areas (Physical/Mental/Financial/Spiritual with weekly minutes and habit counts). Timer-habit chips and + Tag a habit picker for any active habit, + Link a task picker for the session target. Optional session name input stored as label, falling back to the tagged habit/task name. Ring timer with planned length presets 10/15/25/50/Custom, stored as target_minutes (migration 0027 with runtime self-heal). Session note, paused-session suggestion, short-break suggestion after completing. This week chart with daily-goal line. Device-local session settings: daily goal, short breaks, ambient rain sound via WebAudio, quiet mode suppressing Today nudges while running. Restyled history with Resume/Repeat showing tagged habit names. Start/pause/resume/complete/cancel, optional task/habit/goal links, notes. Away-time pause rules: timer and built-in PDF reader pause active-time tracking when the browser window loses focus, the tab hides, or the reader is idle >2 minutes without interaction, so away time is never logged.

## Habits

### Check-in rules

Habits are tracked per-occurrence. Scheduled opportunities appear based on recurrence rules (daily/weekly/monthly, idempotent, 12-month horizon). Rule updates preserve completed/user-modified occurrences; ending a rule stops future untouched occurrences. Check-ins can queue offline. Stale writes (based on an older version) return a `stale` outcome with the current row instead of overwriting newer data. Exact replays are idempotent. Check-ins dated beyond tomorrow in the user's timezone are rejected.

### Measured/timer/multi-occurrence habits

Habits may have timer values recorded per check-in. Multi-occurrence habits within a day are supported. Schedule-aware tracking enforces that each habit's scheduled opportunities are computed from its recurrence rule, exceptions (including excused/skip), and completion rules. Each log carries a server-incremented version; queued offline writes send the version they were based on. Stale writes return a `stale` outcome. Exact replays are idempotent.

### Streaks

Streak calculations count consecutive days with a completed habit. The longest-streak hero appears on Today and habit grids. Partial check-ins count as progress for conquest and streak display. Streak grace exists for unlogged-today. Streak chips display active/streak summary on habit lists.

### Planned breaks

Planned breaks are suggested after completing a Focus session. No other planned break mechanics are documented.

## Goals

Personal goals distinct from finance savings/debt. Each has dates, progress history, milestones, status, review notes. Record links picked by name from existing habits, tasks, journal entries, and finance records (accounts, subscriptions, payment methods, recurring rules, recent transactions). No raw entity IDs to type. Suggestions built from existing progress (book to finish, journal streak, weekly focus, monthly spending plan) create goals only on explicit confirmation and never duplicate an active title. Inline "write your own" form sits below the list. Create/edit dialog keeps its header and actions outside scrolling fields and retains input on failed saves.

## Journal

### Privacy

Journal is private by default. Entry content is never shared to circles or accountability partners. Server-enforced PIN lock gates access with 423 JOURNAL_LOCKED responses without rendering journal content. Inactivity auto-lock uses server timeout. Manual lock with PIN is available. Lock settings and PIN unlock/recovery use server endpoints. Locked journals are gated by server lock status.

### Leave guard

Unsaved edits prompt before switching entries, navigating away, or unloading. Local drafts are device-only.

### Feelings/energy/tags

Journal entries support feelings, energy, and tags fields. Filters (`q`, `feelings`, `tags`, `influences`, `from`, `to`, `starred`, `month`, `date`) sync to URL.

### Streaks and freezes

Year summary includes current/longest streaks and freezes left. A Show year toggle expands the heatmap inline, collapsed by default.

### Search

Filters `q` enables search across entries. URL sync.

### Heatmap

12-month heatmap over real days shows entry activity. Aligns to user's week-start preference (Monday or Sunday chosen in onboarding/settings).

### Archive pagination

Archive queries cap previews at 20 per page without full bodies.

### Export

Markdown export endpoint available. Journal content included in workspace backup/export.

### PIN lock and blur previews

PIN lock enforced with HttpOnly signed cookie (423 JOURNAL_LOCKED). Scrypt hashing, failure lockout, rolling unlock TTL, and account-password recovery. Blur previews available in PIN & privacy settings.

### Weekly-review import

Explicit weekly-review import flow preserves unsaved changes and leave guards.

## Reading

### Books

Books are added via Upload PDF form or manual add-book form. Each book has a cover from the PDF's first content page (blank/splash openers are skipped; stored blank covers regenerate), an uploaded cover, or a generated cloth-style cover. Never stock imagery. Covers sync to the same private bucket as the PDF (migration 0034) and are fetched on other devices (generating locally from the downloaded PDF as fallback). So covers show everywhere the PDF does.

### Daily rule

A daily reading rule configures pages/minutes amounts per book. Rule presets are compact. Minutes mode gains an on-page reading timer that auto-logs at the target. Pages mode auto-fills stopped-on from the reader.

### Sessions

Reading sessions are logged via Log today's reading card (timer strip in minutes mode, stopped-on-page/minutes/note fields, Log session). Sessions can be linked to a habit via dropdown at creation or on the book so qualifying sessions log check-ins.

### PDF reader states

Built-in PDF reader supports Fit width, Fit page, Actual size, zoom %. Reader pauses active-time tracking when browser window loses focus, tab hides, or reader is idle >2 minutes without interaction.

### Away-time pause

Same as other timers: loses focus, tab hide, or >2 min idle pauses tracking.

### Cover/PDF storage

Covers and PDFs are stored in a private bucket behind presigned URLs (env-gated on R2/S3 storage). Uploads also go to the private bucket. Other devices fetch-and-cache on open. Stale local copies refresh. Pre-sync on-device PDFs backfill to storage the first time their book is opened on the device holding them.

## Library

Library houses the book collection. Separate from Reading hub in Grow section navigation. Library imagery used for book covers and habit-detail banners. Visual library page (`/app/library`) shows the complete 50-image set grouped by category with creator, source, and license attribution.

## Finance

### Accounts

Accounts record opening balances editable manually; balances are rederived from the ledger. Ownership-validated on create/update/import. Every referenced account, category, debt, goal, recurring rule and payment method is ownership-validated; foreign and nonexistent references return a uniform error.

### Transactions

Transactions have a per-submission Idempotency-Key so retries/double-submits/replays return the original record instead of duplicating. Key reuse with a different payload is rejected with 409. From 6 Jan 2027 local time keys become required from config via env; owner dashboard shows keyless-create adoption. Transaction creation is idempotent. Non-blocking duplicate-entry heads-up in quick entry. Debt repayments above outstanding balance are rejected (form pre-fills remaining balance and validates inline). Savings allocations past a goal target are allowed with a warning.

### Budgets

Carry-over vs. zero-based strategy view. KPI strip. Top spending categories.

### Import/Export

Workbook import/preview/commit flows with duplicate protection. Each file's SHA-256 hash is stored per batch (migration 0035). Exact re-imports of the same file are blocked (409) unless explicitly confirmed via "Import anyway". Rows matching existing records by natural key (type + amount + date + description) are flagged for review before and after commit; never auto-rejected or deleted. Finance data included in workspace backup/export.

### H-03 rules exactly as sourced

Loans are not income. Principal repayment is not an expense. Interest is an expense. Balances derive from the ledger. No currency conversion.

### Known finance flow

Overview order: net-worth-on-the-1st hero card (recorded cash and savings with loans subtracted) beside aggregate plan-used card, amber-outlined quick entry, income-vs-spending (green/amber) and spending-trend charts, spending-by-category beside "What changed", this month's records table, then collapsed month-opening and preferences sections.

On narrow screens (<768px) Finance overview is a 360px-first single-column stack (serif Finance header with compact month stepper and horizontally scrollable section pills, dark net-worth hero card with cash/savings/loans, plan-usage card with w…).

## Review/Insights

Insights are read-only indicators for productivity, habit consistency, finance and personal development. Finance uses the same ledger summary as Overview: reporting-currency all-account and liquid balances, and liquid after upcoming recurring obligations. No aggregate life score. Other currencies are not added or converted. Missing or unverified amounts are withheld.

Analytics provides weekly/monthly/yearly habit-progress trends, daily-score line chart, top-habit performance bars, per-habit rate bars, monthly rhythm wheel, conquest history, weekly review, and merged Year in Review section.

## Community

### Accountability

Circles are private. Invites and membership flow exists. Support/challenges panels are available.

### Circles

Private circles with invite flow. Membership panels. Support/challenges panels.

### Rule: Journal content is never shared

Journal content is never shared to circles or accountability partners. This is a consent-based rule.

## Notifications

### In-app reminders

Reminder center/snooze flow while using the app.

### Push notifications

Web Push subscription management, test delivery, cron delivery endpoint (`/api/cron/push`) secured by `CRON_SECRET`. Live; operational setup required.

New Year 2027 campaign: in-app eligibility is evaluated on the user's saved timezone local date from December 31 2026 through January 7 2027 inclusive, with the December 31 approaching-year copy ("2027 is almost here.") and the approved January 1–7 welcome copy. Campaign push (`/api/cron/new-year`, `CRON_SECRET`-protected) dispatches to users whose local date is within January 1 – January 7 2027 (never before local January 1), using the approved copy, valid-subscription checks, and push-only delivery state in `new_year_push_deliveries` (migration 0042; existing completed deliveries preserved from legacy `push_delivered = 1` rows, and push never creates in-app campaign state or `firstImpressionAt`). Delivery is at-least-once with recoverable 5-minute leases: expired claims are reclaimed automatically on later runs, a crash after provider acceptance can produce a duplicate on reclaim, stale claim tokens cannot finalize/release newer claims, and completed deliveries are never reset. Failures release the claim with exponential backoff (5m/10m/20m/40m/80m, capped at 6h) and stop after 5 attempts. Each run processes a deterministic fair batch (fresh users before retries; invalid-key users skipped and never occupying the batch) under a 45-second budget that reserves a 10-second per-send timeout; multi-device sends use `Promise.allSettled` and finalize on at least one confirmed success even if other devices or 404/410 cleanup fail. Invalid saved timezones are skipped with an actionable warning and never evaluated as UTC. Scheduled every 15 minutes via Vercel Schedules (Hobby: 15-minute jitter; late/missed runs catch up).

### Notification settings

Reminder/push controls in settings.

## Settings

Profile/preferences/theme/notification settings. Calendar week-start preference (Monday or Sunday, chosen in onboarding). Data/export/import controls.

## Privacy

Privacy page available. Usage reports opt-in: `DAYMARK_OWNER_ID` and `DAYMARK_USAGE_ENABLED` env vars control collection. Telemetry writes are same-origin, payload-capped (512 bytes), schema-whitelisted, consent-gated, and rate-limited per IP/visitor. Status notice names exactly what is missing when collection is disabled (env var names only), when usage tables are unreadable (migration remedy), or when nobody has opted in yet. Accounts are not joined to browser observations.

## Environment variables

| Name | Purpose |
|---|---|
| TURSO_DATABASE_URL | Local SQLite by default; in production use libsql://<db>-<org>.turso.io |
| TURSO_AUTH_TOKEN | Authentication token for Turso cloud database |
| BETTER_AUTH_SECRET | Secret at least 32 characters generated with openssl rand -base64 32 |
| BETTER_AUTH_URL | Must match the browse origin; Next dev may move to :3001 if :3000 is busy |
| GOOGLE_CLIENT_ID | Optional Google sign-in; set both values to show "Continue with Google" |
| GOOGLE_CLIENT_SECRET | Optional Google sign-in secret |
| RESEND_API_KEY | Optional; enables email verification codes on sign-up when set |
| AUTH_EMAIL_FROM | Optional email sender address, format "NAME <email>" |
| R2_ACCOUNT_ID | Optional; Cloudflare R2 account ID for cross-device PDF sync |
| R2_BUCKET_NAME | Optional; R2 bucket name for PDF sync, default "ethos-reading-pdfs" |
| R2_ACCESS_KEY_ID | Optional; R2 access key ID |
| R2_SECRET_ACCESS_KEY | Optional; R2 secret access key |
| R2_ENDPOINT | Optional; custom S3 endpoint (defaults to R2) |
| MODERATOR_EMAILS | Optional; comma-separated exact account emails who can approve challenges/reports |
| MODERATOR_CONTACT_EMAIL | Optional; contact address shown in community rules |
| DAYMARK_OWNER_ID | Optional; first-party usage reports exact Better Auth users.id in THIS database |
| DAYMARK_USAGE_ENABLED | Optional; defaults "false", enables usage reports when set "true" |
| DAYMARK_SERVER_TIMING | Optional; defaults "false", allows opt-in server timing (`X-Workbench-Timing`) when set "true"; still requires `?timing=true` per request |
| VAPID_PUBLIC_KEY | Optional; Web Push VAPID public key for habit reminders |
| VAPID_PRIVATE_KEY | Optional; Web Push VAPID private key |
| VAPID_SUBJECT | Optional; Web Push VAPID subject mailto:ethos@ethos-habits.vercel.app |
| CRON_SECRET | Optional; cron secret for /api/cron/push and /api/cron/new-year (Vercel sends Authorization: Bearer <secret>) |
| ACHIEVEMENTS_LAUNCH_DATE | Local YYYY-MM-DD achievements launch date. Required for new achievement awards: when unset or invalid, no new achievement can be recorded (already-earned achievements remain). No default; no pre-launch backfill |
| RESOLVE_LAUNCH_DATE | Required for new Resolve awards; local YYYY-MM-DD launch date for the default rule version. When unset or invalid, no new Resolve can be issued (already-earned entries remain). No default; no pre-launch backfill |
| NEW_YEAR_2027_CAMPAIGN_ENABLED | Optional; defaults "false", gates the New Year 2027 campaign UI, state writes and push dispatch. Keep false until explicit activation approval |

## Known limits and follow-ups

- No currency conversion in finance; other currencies are not added or converted (per feature.md Finance and Insights sections).
- Idempotency keys become required from 6 Jan 2027 local time, configurable via env (per feature.md Finance).
- Exact replays of habit check-ins are idempotent; stale writes return a `stale` outcome (per feature.md Habits & tracking).
- Check-ins dated beyond tomorrow in the user's timezone are rejected (per feature.md Habits & tracking).
- Archive previews capped at 20 per page without full bodies (per feature.md Journal redesign backend).
- SHA-256 hash stored per batch for finance import dedupe (migration 0035, per feature.md Finance import/export).
- Exact re-imports of same finance file blocked with 409 unless "Import anyway" confirmed (per feature.md Finance import/export).
- Row matching by natural key (type + amount + date + description) flagged for review before/after commit, never auto-rejected or deleted (per feature.md Finance import/export).
- Workbook import duplicate-name normalization exists (per feature.md recently added items).
- New Year campaign in-app eligibility starts on the recipient's local date December 31 2026 and runs through January 7 2027 inclusive (December 31 uses the approaching-year copy; January 1–7 uses the full welcome copy), while push delivery starts on local January 1. Push delivery follows each recipient's local date; no scheduler guarantees exact local-midnight delivery (Vercel Schedules every 15 minutes with 15-minute jitter on Hobby; per-minute on Pro). There is no global UTC push-time variable.
- New Year push is at-least-once: a crash after provider acceptance but before finalization can duplicate on lease reclaim (5-minute lease, 5 attempts max, exponential backoff capped at 6h). Invalid saved timezones are skipped with a warning and never evaluated as UTC.
- Cron secret production hardening: /api/cron/push and /api/cron/new-year secured by CRON_SECRET (per feature.md Reminders & notifications).
- Email verification codes: 6-digit, 10-minute expiry; sent on sign-up when email sending configured (per core product Authentication & account).
- Email codes via Better Auth's emailOTP plugin (Resend sending, env-gated); existing accounts can sign in with emailed code (per recently added 2026-12-13 entries).
- No aggregate life score in insights (per feature.md Insights).
- Other currencies not added or converted in finance (per feature.md Insights and Finance).
- keys become required from 6 Jan 2027 local time, configurable via env; owner dashboard shows keyless-create adoption (per feature.md Finance).
- Journal content never shared to circles or accountability partners (per feature.md Social/accountability).
- PIN lock enforced with HttpOnly signed cookie, scrypt hashing, failure lockout, rolling unlock TTL, account-password recovery (per feature.md Journal redesign backend).
- Usage telemetry: same-origin, payload-capped (512 bytes), schema-whitelisted, consent-gated, rate-limited per IP/visitor (per feature.md Developer/ops notes).
- Accounts not joined to browser observations (per feature.md Developer/ops notes).

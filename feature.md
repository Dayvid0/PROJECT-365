# ETHOS Features

Living reference for what the product currently includes. Update this file when features are added, changed, or removed.

**Status labels**
- **Live**: available in the normal app flow.
- **Preview**: reversible front-end concept/demo; not the default production flow.
- **Backend-ready (partial)**: API/schema exists, but UI/product wiring is incomplete.
- **Local/demo only**: stored in browser/local state; not synced across devices.

## Core product

- **Authentication & account** — Email/password auth (8-character minimum for new/reset passwords), per-account sign-in lockout (5 consecutive failures lock the account for 15 minutes, tracked uniformly by email) layered under explicit per-endpoint IP rate limits keyed on trusted platform headers, session handling, account settings, delete-account flow. Email verification codes (6-digit, 10-minute expiry): sent on sign-up when email sending is configured (`RESEND_API_KEY` + `AUTH_EMAIL_FROM`), with a code-entry step in both forms and an optional passwordless email-code sign-in for existing accounts; until email sending is configured the plugin stays disabled and password auth behaves as before. (Live, code-gated on email configuration)
- **Onboarding** — Guided setup for starting habits/workspace. (Live)
- **PWA/offline support** — Installable web app, service worker, offline page/workspace caching behavior, workspace sync bridge. (Live)
- **Private-by-default workspace** — Habits, logs, reminders, notes, and sharing records are scoped to the signed-in user. (Live)

## Tasks & planner (Phase 1 MVP)

- **Tasks** — Create/edit/complete/reopen/cancel/archive tasks with priority, energy, due date, scheduled date/time, tags, and one-level subtasks. Task detail shows activity history. (Live)
- **Task recurrence** — Daily/weekly/monthly recurrence rules materialize real task occurrences (idempotent, 12-month horizon). Rule updates preserve completed/user-modified occurrences; ending a rule stops future untouched occurrences. (Live)
- **Planner** — Month/week/day calendar with URL state, overlap lanes and a compact mobile week agenda. All-day commitments come before grouped read-only habit projections. A labeled date list exposes all items and their details; task rescheduling and one-off event create/edit/archive use existing actions. (Live; drag/drop reschedule not yet implemented)
- **Overview (`/app`)** — Owner-redesigned 2026-12-12: greeting hero (date eyebrow, time-of-day greeting, habits-done summary, Check in habits/Open Tasks pills, daily quote, and a habits-today progress ring), a needs-attention strip for habits missed yesterday/overdue tasks, then Habit check-ins tiles (first 8 scheduled habits with complete/partial/missed marks, "+N more" → Today) beside a Current streaks card (longest streak hero + also-active bars proportional to the longest), four stat tiles (tasks today, focus today, habits this week vs prior week, reading this week), a combined Today's schedule + Deadlines card with the Focus-this-week chart in the main column, and a rail with the Focus panel, Continue reading and Upcoming goals; Next 7 days and recorded Finance balances follow below. All previews come from the existing Overview query plus the existing quotes endpoint; Journal content never appears here. (Live)

## Habits & tracking

- **Habit management** — Create/edit/archive habits with category/color/schedule-related settings. (Live)
- **Today view** — Owner redesigned 2026-12-12 (flat mock): Focus tile pinned at the top (active/paused session or Open Focus), giant commitments count with progress bar, longest-streak spotlight with Check in, a streaks-first check-in list (completed habits collapse under Done), flat Four Areas conquest columns with Add-a-habit for empty areas, a Daily reflection link row into the Journal, a This week strip (rate vs prior week + weekday letters), the daily quote, and quiet-when-nothing-due nudges. Each scheduled habit still opens the existing per-occurrence check-in dialog. (Live)
- **Grid view** — Open a monthly cell to edit an individual check-in, including partial progress, count or timer values, and notes. Check-ins can queue offline. Excusing a day or removing a saved check-in needs a connection. Weeks follow the user's Monday or Sunday start. (Live)
- **Habit detail** — Per-habit history/progress view, including a 12-month heatmap over real days. (Live)
- **Week start preference** — Onboarding and Settings let each user choose Monday or Sunday as the first day of the week; grids, Today week strip, and heatmaps align to it while months may start on any weekday. (Live)
- **Schedule-aware tracking** — Scheduled opportunities, exceptions (including excused/skip), completion rules, and streak calculations. (Live)
- **Daily Conquest** — Dashboard and Today show scheduled and fully completed habits in four areas, with a win for each area with a completed habit and a category-prefilled Add habit action when none are scheduled. Conquest history and streaks still count partial check-ins as progress. (Live)
- **Workbook import** — Import habits/check-ins from PROJECT 365 `.xlsx` workbook. (Live)

## Journal

- **Journal** — Private journal entries (date/title/body/feeling/tags) in a writing-first ruled-paper editor with a streak chip, optional Feeling row and writing prompt, search/filter, edit/delete, explicit import from weekly review reflection, and a "Mark Journal done when I save" switch for the linked habit: saving an entry auto-checks that habit in (complete) for the entry's date. Unsaved edits prompt before switching entries or leaving via workspace navigation; supported browsers warn before a document unload. Unsaved text is not stored or synced, and same-document recovery is limited to the current signed-in workspace in memory. (Live)

## Goals

- **Goals (personal)** — Personal goals (distinct from finance savings/debt) with dates, progress history, milestones, status, review notes and lightweight record links. Suggestions built from existing progress (book to finish, journal streak, weekly focus, monthly spending plan) create goals only on explicit confirmation and never duplicate an active title; an inline "write your own" form sits below the list. The create/edit dialog keeps its header and actions outside the scrolling fields and retains input on failed saves. (Live)

## Focus & insights

- **Focus sessions** — Owner redesigned 2026-12-12: selectable Focus areas (Physical/Mental/Financial/Spiritual with weekly minutes and habit counts), timer-habit chips + Link a task for the session target, ring timer with planned length presets (10/15/25/50/Custom, stored as `target_minutes`, migration 0027 with runtime self-heal), session note, paused-session suggestion, short-break suggestion after completing, a This week chart with daily-goal line, device-local Session settings (daily goal, short breaks, ambient rain sound via WebAudio, quiet mode suppressing Today nudges while running), and restyled history with Resume/Repeat. Start/pause/resume/complete/cancel, optional task/habit/goal links, notes, and daily/weekly summaries unchanged; timer-habit check-in logging on reaching target unchanged. (Live)
- **Insights** — Read-only indicators for productivity, habit consistency, finance and personal development. Finance uses the same ledger summary as Overview: reporting-currency all-account and liquid balances, and liquid after upcoming recurring obligations. Other currencies are not added or converted; missing or unverified amounts are withheld. No aggregate life score. (Live)

## Analytics & reflection

- **Dashboard (`/app`)** — Monthly completion summary, weekly averages, habit highlights, privacy note. (Live)
- **Analytics** — Weekly/monthly/yearly habit-progress trends, daily-score line chart, top-habit performance bars, per-habit rate bars, monthly rhythm wheel, conquest history, and weekly review. (Live)
- **Weekly review** — Private weekly metrics and a three-page journal in Analytics. Explicitly saved answers stay in the current browser, separated by account and week; they never sync. Previously synced notes remain available separately and in account backups. (Live; journal answers device-only)
- **Daily reflection (preview UI)** — First-open-per-local-day reflection card with deterministic item selection, save/continue/turn off, local persistence. (Preview)
- **Daily reflection backend** — `daily_reflections` table + GET/PUT API + preference flag (`dailyReflectionEnabled`); preview UI syncs when available. (Backend-ready/partial wiring)

## Reading & richer habit previews

- **Reading hub (`/app/reading`)** — Owner redesigned 2026-12-12: dark reading-room hero with pages/minutes this week, Currently reading card (big 3D cover, giant page count, % pill, Continue reading / Read PDF / More menu), Log today's reading card (timer strip in minutes mode, stopped-on-page/minutes/note fields, Log session), Reading log + Private notes, and a shelf rail (search, All/Reading/Not started filters, tap a book to open its reader at the current page, Upload PDF book, manual add-book form) with Daily reading rule and Finish-by pace cards. Covers come from the PDF's first *content* page (blank/splash openers are skipped; stored blank covers regenerate), an uploaded cover, or a generated cloth-style cover — never stock imagery. Logging behavior (timer auto-log, reader progress sync, rule check-ins) is unchanged by the redesign. Uploading a PDF creates a book from it (≤100 MB, stored on-device in IndexedDB, and — when R2 storage is configured via `R2_*` env vars — synced to a private bucket so the same book opens on other devices; local copies always work offline and sync failures are reported, never silent) and reads it in the built-in PDF.js reader (near-full-viewport dialog; Fit width / Fit page / Actual size views, zoom ± with percentage, and fullscreen) with automatic session/progress tracking. (Live)
- **Reading backend** — Tables/APIs/hooks for books, sessions, notes; idempotent session upsert can sync to a linked reading habit log (`source="reading"`) when a book is linked to a habit. (Backend-ready/partial wiring)
- **Reusable habit-module preview** — Front-end demo patterns for Movement, Learning, Meditation, Hydration with shared `habitId + date` completion contract. (Preview, demo only)

## Reminders & notifications

- **In-app reminders** — Reminder center/snooze flow while using the app. (Live)
- **Push notifications** — Web Push subscription management, test delivery, cron delivery endpoint (`/api/cron/push`) secured by `CRON_SECRET`. (Live; operational setup required)
- **Notification settings** — Reminder/push controls in settings. (Live)

## Social/accountability (consent-based)

- **Circles** — Private circles, invites, membership, support/challenges panels. (Live)
- **Accountability partners** — Partner invites, sharing/reporting flows, Grid “Share week” publishing and downloadable weekly PNG cards rendered from the same consent-filtered snapshot. (Live)
- **Discover/moderation** — Discovery and moderation surfaces (as implemented in app routes). (Live)
- **Safety/privacy controls** — Sharing/privacy/reporting-related controls and policies. (Live)

## Finance

- **Finance workspace** — Accounts, transactions, budgets, debts, goals, reports; finance preferences (currency/balance anchors/budget anchor day), payment methods, subscriptions/recurring obligations, and expense calendar summary. Overview order: net-worth-on-the-1st hero card (recorded cash + savings − loans) beside an aggregate plan-used card, amber-outlined quick entry, income-vs-spending (green/amber) and spending-trend charts, spending-by-category beside "What changed", this month's records table, then collapsed month-opening and preferences sections. (Live)
- **Manual opening balances** — Account opening balances editable; balances rederived from ledger. (Live)
- **Finance import/export** — Workbook import/preview/commit flows; finance data included in workspace backup/export. (Live)

## Data & settings

- **Settings** — Profile/preferences/theme/notification settings, calendar week-start preference, data/export/import controls. (Live)
- **Workspace backup/restore** — JSON export/import for workspace data (includes finance, tasks, task recurrence rules/events, calendar events; daily reflection/reading backup coverage may need expansion). (Live)
- **Privacy page** — Privacy information. (Live)

## Navigation (WP1 consolidation)

- **Grouped app shell** — Expandable 220px workspace rail from 1024px. Below it, a floating frosted-glass pill navigation bar (Overview / Plan / Habits / Finance / More; ~72% canvas fill, 24px blur, translucent amber selected pill, soft fade above the bar, solid fallbacks without blur support or under reduced transparency); Plan opens a named Tasks / Planner / Focus sheet, and More holds Grow, Review, Community and available utilities. Only the actual destination link is marked current. Existing routes and access rules are preserved. The PWA splash and route loading screen use a light cream background with the ETHOS mark and an "opening your workspace" message. (Live)
- **Section sub-navigation** — Shared section navs for Habits (Today/Manage/History), Grow (Goals/Journal/Reading & library), and Review (Insights/Habit analytics); Finance keeps its existing subsection nav. (Live)

## Developer/ops notes

- **Owner usage dashboard (`/usage-dashboard`)** — Owner-only registered-account directory, account-level activity (sign-ups, active/activated accounts in the selected period — from workspace records, independent of browser opt-in), opt-in browser usage reports (visits, DAU/WAU/MAU, retention, features, funnel), a first-visit opt-in prompt (once per browser, suppressed by privacy signals or a stored decline), and first-party error monitoring (sanitized API 500s and opted-in client errors, migration 0024). The status notice names exactly what is missing when collection is disabled (env var names only), when usage tables are unreadable (migration remedy), or when nobody has opted in yet. Accounts are not joined to browser observations. (Live, owner-gated; collection requires `DAYMARK_OWNER_ID` and `DAYMARK_USAGE_ENABLED`.)
- **DB migrations** — Run `corepack pnpm db:migrate` against the target DB. If the app already added `user_preferences.week_starts_on`, the command verifies that it matches migration `0017` before recording the migration, without changing saved preferences.
- **Cron** — Vercel cron configured for push sweep and task-recurrence maintenance (`vercel.json`; `/api/cron/recurrence` secured by `CRON_SECRET`).
- **Preview routes** — `/app/preview` is an intentional, reversible concept surface; `/app/preview/reading` permanently redirects to the confirmed Reading hub at `/app/reading`.

## Recently added (update this section as work lands)

- 2026-12-14: Cross-device Reading PDF sync (env-gated on R2/S3 storage): uploads also go to a private bucket behind presigned URLs, other devices fetch-and-cache on open, stale local copies refresh, and pre-sync on-device PDFs backfill to storage the first time their book is opened on the device holding them — local-device reading is unchanged when sync is unconfigured. Migrations 0029–0031 add the sync columns to reading_books.
- 2026-12-14: Share week/month PNG card now renders the app grid's exact signs (✔ done, ◐ partial, × missed, △ excused, – no log) with matching tones and tight 4px cell gaps, replacing the abstract shape codes; its performance percentage scores the displayed range (like the grid footer) and excused days take precedence over same-day logs, matching the grid exactly. Solo downloads hide zero-activity rows (all-dash habits with no mark that period, e.g. superseded duplicates) and score performance over the habits shown; partner cards still show every granted row.
- 2026-12-14: Schedule reads heal missing schedules for in-use habits only: a never-scheduled active habit with recent activity gets a daily schedule starting today (owner timezone, on its own target fields), and a schedule that ended last month resumes today at its own cadence/anchor without backfilling the gap. Schedules ended earlier are not revived, heal-written schedules on habits abandoned before they started are retracted, and the grid hides habits with no logs this or last month (unless created or newly scheduled this month) — abandoned duplicates stay off the grid without archiving. Archived habits and habits with a current or future-scheduled version are untouched.
- 2026-12-14: Workspace loading screen redesigned (owner mock): light cream panel with the transparent light-tiger mark (black keyed out, gold deepened — no black tile), logo + bundled daily quote rendered from first paint (visible immediately on SSR/mount, no network wait) → status/chevron loader (the logo's green/amber/red chevrons) from ~0.8s, and a slow-connection state after ~8s (“Taking longer than usual”, Keep trying / Open offline). Per-route content skeletons unchanged.

- 2026-12-13: Email verification codes via Better Auth's emailOTP plugin (Resend sending, env-gated): a code is sent on sign-up with an in-form verification step, and existing accounts can alternatively sign in with an emailed code. No schema change (uses the verification table); existing accounts are not locked out.

- 2026-12-13: Owner redesigns implemented — Finance overview reordered (net-worth hero + plan card, amber quick entry, green/amber charts, category/what-changed, records, collapsed opening/preferences; seeded category labels fixed); Goals gains progress-based suggestions and an inline create form; Journal gains an optional Feeling field (migration 0028), writing prompt, streak chip, save-switch and date-block history; compact nav becomes frosted glass with amber selected pill; streak card gains a milestone bar; PWA splash/loading screens move to a light cream branded treatment.

- 2026-12-13: Compact (below-1024px) workspace navigation is now a floating pill bar with translucent blurred surface, soft shadow, and a pill-shaped selected item, replacing the full-width bottom bar; destinations, sheets, badges, and focus behavior are unchanged.

- 2026-12-09: WP11.4 extends Overview with per-habit progress rings, upcoming-goals and seven-day focus previews, a continue-reading card, and the shared daily quote in the header — all additive sections on the existing Overview query, with Journal content kept off the page.
- 2026-12-09: WP11.3 fixes Habit-detail hydration on hard opens (a loading skeleton instead of a premature not-found render) and Planner day-view hour-guide drift (day columns now use the 3.5rem row height their CSS defines); the Planner dense-month test's wait budget was corrected for slow first paint, assertion unchanged.
- 2026-12-09: WP11.4 (Review) restores focus after failed Journal saves (dialog and editor paths), makes the journal history Delete button visible on touch devices instead of hover-only, and styles the journal body with ruled notebook lines.
- 2026-12-09: Grid gains “Share week”: publish the consent-filtered weekly partner report in ETHOS or download the same snapshot as a server-rendered PNG card for partners outside ETHOS.
- 2026-12-10: Reading books can attach a PDF (stored on-device, zero hosting cost) and read it in ETHOS with automatic furthest-page/session tracking through the existing completion-rule habit sync. Partner reports now carry per-day grid cells and render a mini-grid for the recipient.
- 2026-12-10: Reading hub promoted from preview to a confirmed feature at `/app/reading` (old preview URL redirects), with Reading and Library as separate Grow entries and library imagery used for book covers and habit-detail banners.
- 2026-12-10: Reading books get their own covers from the PDF first page (generated on upload, backfilled on-device for older PDFs) instead of stock imagery; new books always open the reader at page 1/server progress (no cross-book page leak) and any bookmark can be reset to page 1; books can link to a habit via dropdown at creation or on the book so qualifying sessions log check-ins.
- 2026-12-10: Reading completion rules are configurable (custom pages/minutes amounts, stored as page-<n>/minutes-<n>), the rule presets are compact, minutes mode gains an on-page reading timer that auto-logs at the target, pages mode auto-fills stopped-on from the reader, and books can be deleted from the detail view (including the on-device PDF).
- 2026-12-11: Overview gains a "Today at a glance" pulse section (additive on the existing Overview query): habits/tasks/focus today, habit completion rate this week vs prior week, reading this week, habits missed yesterday, overdue task count, and current habit streaks. The filler "Daily context" card is removed; its real metric (tasks completed today, by completion time in the profile timezone) now lives in the pulse.
- 2026-12-11: Owner dashboard (`/usage-dashboard`) gains account-level metrics (total accounts, sign-ups/active/activated in period) that do not depend on browser opt-in, and its status notice now names the exact missing env requirements, the migration remedy for unreadable usage tables, or the opt-in step when no browser has consented yet.
- 2026-12-11: Auth hardening (explicit per-endpoint rate limits with trusted IP headers; password minimum set to 8 per owner decision), first-party error monitoring (API 500s + consented client beacons into `platform_errors`, shown on the owner dashboard), and a first-visit usage-consent prompt.
- 2026-12-11: Per-account sign-in lockout added at the auth route (5 consecutive failures lock that email for 15 minutes, responses uniform for unknown addresses; migration 0025), layered under the IP rate limits.
- 2026-12-11: Reading hub visual refresh to the reading-room concept (hero, searchable 3D bookshelf with shelf plank, pointer-tilting 3D detail cover, rules/timer in a side column; all existing hub features preserved) and a larger PDF reader (near-full-viewport, Fit width/Fit page/Actual size, zoom %, fullscreen) addressing small desktop reading views.
- 2026-12-11: Reading hub restructured by priority after owner review: slim hero, compact 3D shelf rail (search + compact add-book form) beside the Currently-open book at the same level, timer/rules/linked habit under the detail, log/notes last.
- 2026-12-12: Reading hub rebuilt to the owner mock (dark hero with week totals, Currently reading + Log today cards, shelf rail with status filters, Daily rule and Finish-by pace cards) — presentation only, all logging/session/rule behavior preserved verbatim per owner instruction. PDF covers now pick the first content page instead of blindly page 1 (blank stored covers regenerate).
- 2026-12-11: "Continue reading" now opens the PDF reader when the open book has a PDF attached (paper books keep logging the session from the page/minutes fields, with explanatory feedback).
- 2026-12-12: Overview header consolidated into one greeting tile (greeting, title/date, daily quote right-aligned across from the greeting), the pulse's Needs-attention / Current-streaks lines promoted to proper tiles with icon headers and habit chips, and the card layout rearranged by priority: today execution in the main column (schedule → deadlines → habit check-ins), resume/context rail (Focus, Continue reading, Upcoming goals), full-width Next 7 days, then Focus-week + compact balances side by side.
- 2026-12-12: Overview rebuilt to the owner-supplied mock: greeting hero with habits-today ring, needs-attention strip, habit check-in tiles + Current streaks hero card, four stat tiles, combined schedule/deadlines card, Focus-week chart with per-day values, and restyled Focus/reading/goals rail. Same Overview query and data; presentation only (Next 7 days and balances retained below the fold).
- 2026-12-12: Platform-wide loader states: shared shaped skeletons (page-skeletons) mirror each page's layout (Overview hero/cards, Today rows, habit-grid table, planner calendar, task lists, finance KPIs/records, reading shelf/detail, journal entries, circles/discover lists), per-route `loading.tsx` on 17 routes, reduced-motion-safe pulse, and Today separates loading (skeleton) from unavailable (error + Retry). Presentation only; no data or query changes.
- 2026-12-12: Today and Focus rebuilt to owner mocks. Today: flat layout, Focus tile at top, streak spotlight + streaks-first check-in list with collapsed Done, flat Four Areas, reflection link row, This week strip. Focus: selectable focus areas, session target chips (+ Link a task), ring timer with length presets (new `target_minutes`, migration 0027 + self-heal + migrator reconciler), session note, paused/break suggestions, This week chart with daily-goal line, device-local session settings (daily goal, short breaks, ambient rain, quiet mode), restyled history with Resume/Repeat.
- 2026-12-11: Reading timer gives persistent completion signals: progress bar, "N min logged today — linked habit checked in" status from saved sessions, server-backed "rule met" badge that survives reloads, Log minutes disables when nothing new is banked (and explanatory feedback instead of a silent no-op).
- 2026-12-11: In-reader goal signals (live today-progress pill for minutes/pages rules and a "goal achieved / done reading for today" banner fired the moment the daily target is reached, with the linked habit auto-checked server-side as before), journal-to-habit linking (daily reflection habit auto-checked on journal save, migration 0026 with runtime self-heal), and completion rewards (emoji burst + gentle vibration on habit/task/reading/journal completions, reduced-motion safe).
- 2026-12-12: Full rebrand to ETHOS: supplied tiger wordmark/icon adopted across UI, titles, manifest/PWA icons (incl. maskable + notification glyph derived from the tiger), notifications and share assets; black/yellow/red theme tokens centralized in globals/workspace CSS with dark as the default theme and an adapted light mode; legacy technical identifiers (env names, storage keys, internal headers) retained invisibly — see audit notes in the commit/PR description. Not deployed.
- 2026-12-09: WP11.2 rebuilds Overview as a schedule-first page: stable H1, browser-local date without a greeting, one Focus panel, separated all-day commitments and habit rollup, and preserved finance/domain semantics.
- 2026-12-08: WP10.2 corrects unsaved Journal switches, dense Planner overflow, Overview/Insights finance reconciliation, and Goals dialog reachability. Broader release is subject to the WP10.2 browser gates.
- 2026-12-08: WP10 visual/UX redesign (no schema, API, or routing changes). Design system: larger control/type scale, unified `PageHeader`/`SectionNav`/`StatCard`, consistent card/dialog/badge/input/select. Screens: Overview anchored on today's schedule; Planner rebuilt as a real time-grid (week/day) with item detail dialog; Today gains a direct habit check-in list that opens the existing per-occurrence editor; Goals with progress bars and a next-milestone callout; Focus with a hero timer and clear states; Journal with an inline writing surface and history rail; Insights/Analytics flattened into editorial sections with real-data charts.
- 2026-12-07: Phase 1 MVP adds Tasks (`/app/tasks`), Planner (`/app/planner`), and a unified Overview (`/app`) with task/recurrence APIs, calendar events, habit-projection planner reads, recurrence cron, and backup v3 support for task/planner records.
- 2026-12-07: Weekly Review adds a parchment journal with one optional prompt per page, explicit local saves, and reduced-motion support.
- 2026-12-07: Today no longer duplicates the habit checklist. Grid cells open a per-occurrence editor, and Today links to the selected date. Excusing a day removes only plain misses; removing the excuse brings back any saved notes or progress.
- 2026-12-07: Owner usage dashboard adds a period summary, clear empty states, and section navigation. Usage still starts at opt-in and has no backfill.
- 2026-12-06: User-configurable week start: onboarding and Settings choose Monday or Sunday; habit grid, Today week strip, and habit heatmap align whole weeks to that start (months may begin mid-week with adjacent-month days rendered muted).
- 2026-12-03: Dashboard/reflection/reading front-end preview added (`/app/preview`).
- 2026-12-05: Backend plumbing added for daily reflections and reading hub (migration `0015`, APIs/hooks, preview sync). Reading habit-log sync requires linking a book to a real habit.
- 2026-12-03: Grid excused-cell UX fixed; finance opening balances editable; clipboard fallback; streak grace for unlogged-today; week-dot rest detection; workbook import duplicate-name normalization; cron secret production hardening.

## Daily Conquest (foundation, 2026-12-05)
- Derived domain model: `src/domain/conquest.ts` computes 4 daily pillars (Physical/Mental/Financial/Spiritual) from existing habits/logs/schedules/exceptions (no schema change).
- Default pillar mapping (customizable later): Physical=`health`+`routine`, Mental=`learning`, Financial=`work`, Spiritual=`mindset`+`other` — every category counts in exactly one pillar so area totals sum to the day's scheduled opportunities (QA D2, 2026-12-12).
- `DailyConquestPanel` (`src/components/conquest/daily-conquest.tsx`) shows wins out of four, rounded habit completion by area, and segmented progress bars that become continuous above 12 habits.
- Integrated into `/app/today` and `/app` dashboard (current month/day).
- Conquest streak helper (`getConquestStreak`) added with tests; UI streak display is deferred until full-history log loading is wired to avoid misleading numbers.
- Tests: `src/domain/conquest.test.ts` (pillar mapping, 2/4 win, conquered day, unscheduled day, streak grace).
- Analytics history: `src/components/conquest/conquest-history.tsx` adds 28-day conquest calendar (conquered/partial/missed/no-schedule/future), day drilldown, and 365-day streak summary computed from analytics range data (`/app/analytics`).
- Daily Reflection (main Today journal): `src/components/reflection/daily-reflection-journal.tsx` adds a private 6-prompt journal on `/app/today` (optional answers, save/edit per selected date, history list, read-only day context). Reuses existing `daily_reflections` table/API/hooks; no schema migration. `note` stores structured JSON (legacy plain notes still display). Preview route/component preserved.

## Visual system (2026-12-05)
- Curated image library: 50 Unsplash-licensed images across `movement`/`strength`/`nutrition`/`reading`/`reflection`/`recovery`, registered in `src/lib/image-library/manifest.ts` with per-image license/attribution metadata; local assets live under `public/images/library/`.
- App shell background: solid light/dark workspace canvas without an image. Workspace palette also applies to its dialogs, pickers and toast viewport; public and authentication pages keep their own appearance.
- Today quote card ("A thought to begin") uses a rotating landscape movement image from the library, with a dark gradient for quote contrast; the quote itself comes from the daily QuoteSlate selector below.
- The "New concept" dashboard (`/app/preview`) uses library images for its category cards via `pickImageForCategory`; cards now cover all six categories.
- Visual library page (`/app/library`, `src/app/app/library/page.tsx`) shows the complete 50-image set grouped by category with creator, source, and license attribution; linked from the app sidebar.
- Public landing page (`/`) adds a six-theme photographic band sourced from the library and an atmospheric closing call-to-action; existing hero/training photos and credits are unchanged.

## Daily quotes (2026-12-05)
- Vendored QuoteSlate snapshot (MIT): `src/lib/quotes/quotes.json` holds 2,254 curated quotes with author and tags; regenerate with `node scripts/import-quotes.mjs <QuoteSlate>/data/quotes.json` (30–160 chars, safety blocklist, unknown/fictional authors excluded, de-duplicated).
- Database-backed quotes: migration `0016` adds `quotes`, `daily_quotes`, and `quote_favorites`; quotes keep source URL, license, and the QuoteSlate attribution beside every row. Run `corepack pnpm db:migrate` then `corepack pnpm db:quotes` to seed a fresh database. If a deployment skipped that migration, the quote repository creates the three additive tables on first use and seeds lazily, so a missing table never leaves the card on the vendored fallback. Migration `0016` is idempotent (`IF NOT EXISTS`), so the same database can still run `corepack pnpm db:migrate` cleanly afterwards.
- Periodic sync: `/api/cron/quotes` upserts the vendored snapshot in idempotent batches and is scheduled daily in `vercel.json`; `getDailyQuote` also seeds lazily if the table is empty, so a new environment works before the first cron.
- Daily cache and rotation: one quote per subject + surface + local date is stored in `daily_quotes`. Today uses the account id (private) and excludes that account's quotes within 60 days either side of the selected date; landing uses a shared `landing` subject and the same no-repeat window. The vendored selector remains a no-database fallback.
- `GET /api/quotes/today` (`src/app/api/quotes/today/route.ts`) requires a session and returns `Cache-Control: private, no-store`; `GET /api/quotes/landing` serves the anonymous shared quote with public cache headers. The Today screen fetches through `useDailyQuote` (versioned query key), while landing resolves the shared quote server-side.
- Favourites: `GET/POST/DELETE /api/quotes/favorites` backed by `quote_favorites`; the Today thought card has a Save/Saved control, and `/app/library` lists saved quotes with author/source attribution and a remove action. Favourites are private and cascade-delete with the account.
- Both surfaces credit the QuoteSlate API and author; a bundled fallback (`src/lib/quotes/fallback.ts`) keeps the card populated while loading, offline, or if the database request fails.
- Tests: `src/lib/quotes/quotes.test.ts` (dataset hygiene, determinism, day/person variance, theme match, API auth/cache/fallback) and `src/server/dal/__tests__/quote-repository.test.ts` (sync idempotency, daily cache, no-repeat rotation, favourites).

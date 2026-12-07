# Daymark — Phase 1 Implementation Map

**Status:** Plan only. Do not begin Phase 1 until `PHASE_0_PRODUCT_DECISIONS.md` and `DATA_MODEL_PROPOSAL.md` are reviewed.
**Phase 1 scope:** task management, planner data model and usable calendar views, unified daily Overview, navigation improvements.
**Out of scope:** Journal, personal goals, finance preferences, Insights route, recurring independent events, offline task writes, AI/automatic scheduling.

**Related:** `PHASE_0_PRODUCT_DECISIONS.md`, `DATA_MODEL_PROPOSAL.md`, `PHASE_1_TEST_PLAN.md`.

---

## 0. Baseline and non-negotiables

Before changing code:

1. Confirm `main` is clean and matches the released commit.
2. Run the existing baseline: lint, typecheck, Vitest, production build.
3. Run `corepack pnpm db:backup` against the target database.
4. Confirm no uncommitted migration exists that would collide with `0018`.
5. Confirm the existing weekly-review local journal and habit/finance flows are working.

Non-negotiables for every work package:

- Do not modify existing habit/finance calculations unless a failing test proves a real bug.
- Do not add a new framework, state library, calendar framework, RRULE dependency or form library.
- Do not write another module's tables from the planner/Overview.
- Every new table has `user_id` and cascade delete.
- Every repository query filters by `userId`.
- Every new object schema is strict.
- New routes use the existing `requireSession()` guard and route error helpers.
- No fake/placeholder data in Overview for unimplemented modules.
- No production migration without a verified backup and a rollback statement.

---

## 1. Target file map

### 1.1 Create — schema, domain, DAL

| File | Purpose |
| --- | --- |
| `src/server/db/schema/tasks.ts` | `tasks`, `task_recurrence_rules`, `task_events` |
| `src/server/db/schema/planner.ts` | `calendar_events` |
| `src/domain/tasks.ts` | Task types, lifecycle transitions, bucket rules, subtask progress, recurrence expansion, date helpers |
| `src/domain/planner.ts` | Planner item union, projection, overlap detection, range validation helpers |
| `src/domain/overview.ts` | Overview response types and pure composition/empty-state rules |
| `src/server/dal/task-repository.ts` | Task and recurrence CRUD, occurrence materialisation, ownership checks |
| `src/server/dal/event-repository.ts` | Calendar event CRUD and range reads |
| `src/server/dal/planner-repository.ts` | Read-only range composition (tasks + events + habit projections) |
| `src/server/dal/overview-repository.ts` | Read-only overview composition |

### 1.2 Modify — schema, domain, DAL

| File | Change |
| --- | --- |
| `src/server/db/schema/index.ts` | Re-export `tasks.ts` and `planner.ts` |
| `src/domain/validation.ts` | Add strict task, recurrence, event and planner query schemas |
| `src/domain/backup.ts` | Backup version 3, optional task/recurrence/event sections, integrity checks |
| `src/server/dal/workspace-repository.ts` | Add log-range read helper; extend backup/restore for tasks, recurrence rules and events; preserve existing habit restore order |
| `src/server/dal/finance-repository.ts` | No Phase 1 change expected; verify untouched by Phase 1 |
| `src/lib/query/query-keys.ts` | Add task/event/planner/overview keys and invalidation helpers |
| `vercel.json` | Add a daily `/api/cron/recurrence` schedule next to the existing push/quotes crons |

### 1.3 Create — API routes

| File | Methods |
| --- | --- |
| `src/app/api/workspace/tasks/route.ts` | `GET` list, `POST` create |
| `src/app/api/workspace/tasks/[taskId]/route.ts` | `GET`, `PATCH`, `DELETE` (archive) |
| `src/app/api/workspace/task-recurrence-rules/route.ts` | `GET` list, `POST` create |
| `src/app/api/workspace/task-recurrence-rules/[ruleId]/route.ts` | `GET`, `PATCH`, `DELETE` (end/disable) |
| `src/app/api/workspace/events/route.ts` | `GET` range list, `POST` create |
| `src/app/api/workspace/events/[eventId]/route.ts` | `GET`, `PATCH`, `DELETE` (archive) |
| `src/app/api/workspace/planner/route.ts` | `GET` range projection |
| `src/app/api/workspace/overview/route.ts` | `GET` daily overview |
| `src/app/api/cron/recurrence/route.ts` | `GET` daily maintenance; extends active recurrence rules; secured by `CRON_SECRET` like the existing crons |

### 1.4 Create — hooks

| File | Contents |
| --- | --- |
| `src/lib/hooks/use-tasks.ts` | `useTasks`, `useTask`, create/update/complete/reopen/archive/reschedule mutations, recurrence mutations |
| `src/lib/hooks/use-planner.ts` | `usePlannerRange`, event mutations, task reschedule wrapper, invalidation |
| `src/lib/hooks/use-overview.ts` | `useOverview(date)` with refresh/error handling |

### 1.5 Create — UI

| File | Purpose |
| --- | --- |
| `src/app/app/tasks/page.tsx` | Server route shell for Tasks |
| `src/app/app/tasks/tasks-client.tsx` | Client list/board, filters, create/edit dialogs |
| `src/app/app/tasks/[taskId]/page.tsx` | Task detail route shell |
| `src/app/app/tasks/[taskId]/task-detail-client.tsx` | Detail, subtasks, recurrence, activity |
| `src/app/app/planner/page.tsx` | Server route shell for Planner |
| `src/app/app/planner/planner-client.tsx` | View/date state, data loading, dialogs |
| `src/components/tasks/task-list.tsx` | Grouped list (overdue, today, upcoming, unscheduled, done) |
| `src/components/tasks/task-row.tsx` | Checkbox/status, priority, due/schedule, tags, actions |
| `src/components/tasks/task-form.tsx` | Create/edit form with validation |
| `src/components/tasks/task-filters.tsx` | Status, priority, energy, tag, date filters |
| `src/components/tasks/recurrence-form.tsx` | Daily/weekly/monthly rule editor |
| `src/components/tasks/subtask-list.tsx` | One-level subtasks and progress |
| `src/components/tasks/task-activity.tsx` | Append-only status/reschedule history |
| `src/components/planner/planner-shell.tsx` | Month/week/day switcher + navigation |
| `src/components/planner/planner-month.tsx` | Month grid with chips/dots and day drilldown |
| `src/components/planner/planner-week.tsx` | Week time grid, all-day row, drag/drop |
| `src/components/planner/planner-day.tsx` | Day timeline and task/event list |
| `src/components/planner/planner-item.tsx` | Unified task/event/habit projection rendering |
| `src/components/planner/event-form.tsx` | Create/edit one-off event |
| `src/components/planner/overlap-warning.tsx` | Non-blocking overlap notice |
| `src/components/overview/overview-dashboard.tsx` | Overview layout and independent widget states |
| `src/components/overview/today-tasks-widget.tsx` | Today/overdue tasks |
| `src/components/overview/habit-progress-widget.tsx` | Habit counts + Daily Conquest |
| `src/components/overview/timeline-widget.tsx` | Next 7 days planner projection |
| `src/components/overview/month-summary-widget.tsx` | Existing monthly summary, link to Analytics |
| `src/components/overview/finance-widget.tsx` | Available balance/spend/upcoming subscriptions (read-only; can initially link to Finance if summary API is deferred) |
| `src/components/shell/nav-config.ts` | Grouped nav model + visibility predicates |
| `src/components/shell/mobile-more-sheet.tsx` | Mobile More sheet |

### 1.6 Modify — UI

| File | Change |
| --- | --- |
| `src/app/app/page.tsx` | Replace monthly dashboard with Overview composition; preserve month summary and links |
| `src/components/shell/app-shell.tsx` | Consume `nav-config.ts`; grouped desktop nav; mobile 5-tab + More |
| `src/components/shell/app-shell.module.css` | Group headings, scroll behaviour, More sheet trigger, responsive spacing |
| `src/app/app/tasks/loading.tsx` / `error.tsx` | Route-level loading/error states |
| `src/app/app/planner/loading.tsx` / `error.tsx` | Route-level loading/error states |
| `feature.md` | Update only when Phase 1 features ship; conservative status labels |

### 1.7 Tests and fixtures

| File | Purpose |
| --- | --- |
| `src/domain/__tests__/tasks.test.ts` | Lifecycle, buckets, recurrence, subtasks, tags |
| `src/domain/__tests__/planner.test.ts` | Projection, stable keys, rescheduling, overlap, timezone/date boundaries |
| `src/domain/__tests__/overview.test.ts` | Widget aggregation, missing data, no cross-module writes |
| `src/server/dal/__tests__/task-repository.test.ts` | CRUD, recurrence idempotency, ownership, archive, status history |
| `src/server/dal/__tests__/planner-repository.test.ts` | Range composition, no duplicate habit rows, archived exclusion |
| `src/server/dal/__tests__/overview-repository.test.ts` | Overview matches underlying data, tenant isolation |
| `src/server/dal/__tests__/backup-phase1.test.ts` | v1/v2/v3 restore compatibility, absent-section preservation, FK order |
| `src/domain/__tests__/backup.test.ts` | Extend existing tests rather than replace |
| `src/components/tasks/task-form.test.tsx` | Client validation and submit payload |
| `src/app/app/grid/grid.test.tsx` | Existing test must remain green as regression proof |
| `src/server/dal/__tests__/finance-repository.test.ts` | Existing test must remain green as regression proof |

No Playwright/Cypress configuration is currently present. Do not claim automated browser journeys; browser checks are manual unless a browser framework is deliberately added later.

---

## 2. Database migration plan

### 2.1 Migration `0018_phase1_tasks_planner`

Generate with `corepack pnpm db:generate` after adding the Drizzle tables. Do not hand-edit generated SQL unless fixing an order issue.

Order:

1. `task_recurrence_rules`
2. `tasks` (FK to rules and self-FK)
3. `task_events`
4. `calendar_events`

All are `CREATE TABLE` plus indexes/checks. No existing table is altered, no column is dropped, no data is backfilled.

### 2.2 Verification after migration

- `PRAGMA foreign_key_check` returns no rows.
- Table and index names match the generated snapshot.
- Insert/read/delete a task for two users and verify isolation.
- Insert a generated occurrence twice and verify the unique key prevents duplication.
- Confirm old code paths still start (migration is additive).

### 2.3 Deployment order

1. Freeze writes or accept a short maintenance window (recommended for the first migration).
2. `corepack pnpm db:backup`.
3. `corepack pnpm db:migrate`.
4. Verify `PRAGMA foreign_key_check` and a task insert/read.
5. Deploy the new application commit.
6. Smoke `/api/health`, `/app`, `/app/tasks`, `/app/planner` with a signed-in session.
7. Keep the pre-migration backup until the release is verified.

### 2.4 Rollback

- Application rollback: leave the additive tables in place; old code ignores them.
- Full rollback before user data exists: drop `task_events`, `tasks`, `task_recurrence_rules`, `calendar_events` (dependency order).
- Full rollback after user data exists: restore the pre-migration backup or a current export. Never drop populated tables silently.
- Because Phase 1 does not alter existing tables, habit/finance rollback does not require data repair.

### 2.5 Phase 2 migrations (not part of Phase 1)

`0019_journal_entries`, `0020_goals`, `0021_finance_preferences`. Keep the same additive/recovery rules.

---

## 3. API and DAL contracts

All routes are `dynamic = "force-dynamic"`, call `requireSession()`, parse input with Zod, and use `routeErrorResponse`. Route context params are awaited (`Promise<{ ... }>`) as in the existing Next 16 routes.

### 3.1 Tasks

`GET /api/workspace/tasks`

Query:

```text
status=pending|in_progress|completed|cancelled|all
from=YYYY-MM-DD
to=YYYY-MM-DD
due=overdue|today|upcoming
scheduled=yes|no
parentId=<id>
tag=<tag>
q=<search>
includeArchived=0|1
limit=1..200 (default 100)
cursor=<opaque>
```

Response: `{ tasks, nextCursor }`. Date range max 366 days. Search escaped.

`POST /api/workspace/tasks`

Body: title, notes, status?, priority?, energy?, dueOn?, scheduledOn?, startMinute?, endMinute?, timezone?, tags?, parentTaskId?, recurrenceRuleId? (only internal generation; public create uses a separate recurrence route).

`GET/PATCH/DELETE /api/workspace/tasks/[taskId]`

- `PATCH` accepts partial fields plus `action: "complete" | "reopen" | "cancel" | "restore" | "archive" | "unarchive"` for explicit transitions. Status changes and timestamps are applied by domain logic, never trusted from the client.
- `DELETE` archives. It never hard-deletes in Phase 1.

DAL responsibilities:

- `list(userId, filters)`, `get(userId, id)`, `create(userId, input)`, `update(userId, id, patch)`, `transition(userId, id, action)`, `archive`, `restore`.
- `ensureOccurrences(userId, ruleId, throughDate)` and `ensureAllOccurrences(userId, throughDate)`.
- `assertOwnedParent`, `assertOwnedRule`, `assertNoNestedSubtask`.
- Every mutation writes `task_events` in the same transaction.
- Returning `NotFoundError` for another user's id.

### 3.2 Recurrence rules

`GET/POST /api/workspace/task-recurrence-rules`
`GET/PATCH/DELETE /api/workspace/task-recurrence-rules/[ruleId]`

- `DELETE` ends the series (`isActive=false`, `endsOn=today-1`) and removes only future uncompleted, unedited occurrences. It does not delete completed/past history.
- Rule edits affect future generation. The response reports how many future occurrences were removed or created.

### 3.3 Events

`GET /api/workspace/events?from=&to=&includeArchived=`

`POST /api/workspace/events`
`GET/PATCH/DELETE /api/workspace/events/[eventId]`

- `DELETE` archives.
- Validation rejects multi-day timed events and all-day events with minutes.
- The DAL verifies ownership and returns not-found for other users.

### 3.4 Planner projection

`GET /api/workspace/planner?from=&to=&view=month|week|day&includeCancelled=&includeHabits=`

Response:

```ts
{
  from: string;
  to: string;
  timezone: string;
  items: PlannerItem[]; // sorted by date, all-day first, then start minute
  overlaps: PlannerOverlap[];
  counts: { tasks: number; events: number; habitProjections: number };
}
```

`PlannerItem` is a discriminated union:

```ts
type PlannerItem =
  | { kind: "task"; key: `task:${string}`; taskId: string; date: string; ... }
  | { kind: "event"; key: `event:${string}`; eventId: string; date: string; ... }
  | { kind: "habit"; key: `habit:${string}:${string}:${number}`; habitId: string; date: string; occurrence: number; status: ... }
```

The repository is read-only. It calls `taskRepository.listScheduled`, `eventRepository.listRange` and the existing habit schedule expansion. It never writes.

### 3.5 Overview

`GET /api/workspace/overview?date=YYYY-MM-DD`

Response includes independent sections with per-section status:

```ts
{
  date: string;
  timezone: string;
  tasks: { today: TaskSummary[]; overdue: TaskSummary[]; completedToday: number } | { unavailable: true };
  habits: { scheduled: number; completed: number; partial: number; conquest: ... } | { unavailable: true };
  planner: { today: PlannerItem[]; next7Days: PlannerItem[] } | { unavailable: true };
  finance: { currency: string; availableBalance: number; monthSpending: number; upcomingSubscriptions: number } | { unavailable: true };
  month: { completionRate: number; bestHabit: ...; worstHabit: ... } | { unavailable: true };
  notifications: { dueCount: number } | { unavailable: true };
  generatedAt: string;
}
```

The repository composes existing read methods. A failure in one section returns `unavailable` rather than failing the whole response. No writes, no cache table.

### 3.6 Existing routes

No signature changes. The export/import routes continue to call the workspace repository; they gain new optional backup sections without changing their contract. Finance routes are untouched in Phase 1.

### 3.7 Cron — recurrence maintenance

`GET /api/cron/recurrence`

- Mirrors the existing `src/app/api/cron/push/route.ts` auth: `CRON_SECRET`, `Authorization: Bearer <secret>`, 503 when production is misconfigured, 401 on a bad secret.
- Calls `taskRepository.ensureAllOccurrences(userId, throughDate)` for every active rule, extending materialised occurrences to 12 months ahead.
- Idempotent via the unique `(userId, recurrenceRuleId, occurrenceOn)` key and `ON CONFLICT DO NOTHING`; running it repeatedly never duplicates or rewrites existing occurrences.
- Returns `{ ok: true, rulesProcessed, tasksCreated }`.
- Scheduled daily in `vercel.json` (for example `"0 2 * * *"`), after the existing push (`0 0 * * *`) and quotes (`0 3 * * *`) entries.
- This is a task-module write and the only background writer introduced in Phase 1. Planner/Overview reads never generate occurrences.

---

## 4. Query keys and invalidation

Add to `src/lib/query/query-keys.ts`:

```ts
tasksRoot(userId)
tasks(userId, filterHash)
task(userId, taskId)
recurrenceRules(userId)
recurrenceRule(userId, ruleId)
eventsRoot(userId)
events(userId, from, to)
event(userId, eventId)
planner(userId, from, to, view)
overview(userId, date)
```

Rules:

- All keys are user-scoped.
- Task/event mutations invalidate their list, the affected detail, `planner`, `overview`, and `workspaceKeys.analytics`/`snapshot` only when their metrics actually change.
- Habit/log mutations continue to invalidate existing keys and additionally invalidate `planner`/`overview` (habit projections and habit widget).
- Finance mutations invalidate finance keys and `overview`.
- Use `queryClient.invalidateQueries({ queryKey })`, not a global `clear()`.
- `clearWorkspaceCache` remains the only sign-out/account-switch clear.

---

## 5. UI behaviour specification

### 5.1 Tasks

- Default list groups: **Overdue**, **Today**, **Upcoming**, **Unscheduled**, **Recently completed**. Archived is a filter, not a group.
- Quick add: title + optional due/schedule; full editor for the rest.
- Completing a task is optimistic, with rollback on error. Offline writes are not queued in Phase 1; show a clear “connection required” error and restore the prior state.
- Recurrence creation asks for frequency, interval, start/end, weekdays/day-of-month; previews the next three occurrences before saving.
- Editing a recurring occurrence offers “This task only”. Editing the series is done from the rule editor and warns that future occurrences change.
- Subtasks are one level; the parent shows `x of y` completed. No auto-complete.
- Task detail shows tags, notes, schedule/due, recurrence, subtasks and append-only activity.
- Empty states explain the difference between a task and a habit and link to both creation flows.

### 5.2 Planner

- Desktop defaults to Week; mobile defaults to Day; Month is always available.
- URL state: `?view=week&date=2026-12-07` so refresh/back/forward work.
- Month cells show up to three chips plus a count; clicking a cell opens Day for that date.
- Week/day show all-day row and a scrollable time grid. Drag/drop reschedules tasks/events; habit projections are not draggable.
- A non-drag edit form is always available for accessibility and mobile.
- Overlap warnings appear inline; they never block saving.
- Archived/cancelled items are hidden by default with an explicit toggle.
- Habit projection click opens the existing habit/Grid flow; no edit controls inside the planner.
- Empty state distinguishes “nothing scheduled” from “no items match filters”.

### 5.3 Overview

- One column on mobile, two/three columns on desktop.
- Each widget owns its loading skeleton, error retry and empty state.
- Today's tasks supports complete/reschedule; habit widget links to Today/Grid; timeline links to Planner; month summary links to Analytics; finance links to Finance.
- The page header shows the local date from the profile timezone and the existing sync/offline status.
- No global score, no fake streaks, no placeholder goals/journal modules.

### 5.4 Navigation

- Desktop groups and mobile tabs are defined in `nav-config.ts`, not duplicated in JSX.
- Visible items are derived from the same gates as today: discovery configured, moderator allowlist, platform owner.
- Goals/Journal/Insights are added to the config only when their routes exist.
- Preserve skip link, `aria-current`, focus-visible outlines, notification badge, offline/pending indicator, sign-out and owner link.
- Mobile More sheet traps focus, closes on Escape/backdrop, and returns focus to the trigger.

---

## 6. Implementation order (safest first)

### WP0 — Baseline and migration preparation

- Verify clean tree, baseline commands, backup procedure.
- Confirm no conflict with `0017`.
- **Exit:** baseline green and backup verified.

### WP1 — Task domain and validation

- `src/domain/tasks.ts`, validation schemas, unit tests.
- No schema, API or UI yet.
- **Exit:** lifecycle/recurrence/date tests pass; no imports from server code.

### WP2 — Task schema, migration, DAL

- `schema/tasks.ts`, export from index, generate `0018`, `task-repository.ts`.
- Add `src/app/api/cron/recurrence/route.ts` and the `vercel.json` schedule; reuse the existing cron auth pattern.
- Integration tests for CRUD, ownership, recurrence idempotency, archive, audit and repeated/concurrent cron generation.
- **Exit:** migration applies to a fresh DB; two-user isolation tests pass; running the cron twice creates no duplicates.

### WP3 — Task API and hooks

- Routes, query keys, `use-tasks.ts`.
- No UI yet; verify with route-level integration tests.
- **Exit:** create/edit/complete/archive/recurrence work through HTTP; invalid payloads rejected.

### WP4 — Task UI

- `/app/tasks`, detail, forms, filters, subtasks, recurrence preview.
- Manual browser QA desktop/mobile.
- **Exit:** all task journeys work; existing habit/finance tests still green.

### WP5 — Planner domain, schema, DAL

- `schema/planner.ts`, `calendar_events`, `domain/planner.ts`, repositories.
- Generate the remainder of `0018` (or a second migration if WP2 already shipped; prefer one migration before release).
- Tests for projection, overlaps, timezone/date boundaries, no duplication.
- **Exit:** planner range matches tasks/events/habit projections; no habit/task rows created by reads.

### WP6 — Planner API and UI

- `/api/workspace/events*`, `/api/workspace/planner`, hooks, month/week/day views, drag/drop.
- Manual browser QA desktop/mobile.
- **Exit:** create/edit/archive event, schedule task, drag/drop, habit projection links, overlap warning.

### WP7 — Overview read model and page

- `domain/overview.ts`, `overview-repository.ts`, `/api/workspace/overview`, `use-overview.ts`.
- Replace `/app` with Overview; move the month summary into a widget without losing existing metrics.
- **Exit:** every widget matches underlying data; per-widget failure isolation; no writes.

### WP8 — Navigation

- `nav-config.ts`, grouped desktop nav, mobile 5-tab + More sheet.
- Keep all existing gated links and badges.
- **Exit:** desktop/mobile member, moderator, owner and discovery-off states verified.

### WP9 — Backup, hardening and release

- Backup v3, restore compatibility, integrity checks.
- Full lint/typecheck/test/build; manual QA; `feature.md` update; migration + deploy.
- **Exit:** v1/v2/v3 restore tests pass; production smoke passes.

Why this order: domain before schema catches logic errors cheaply; schema/DAL before UI prevents UI-driven data model drift; tasks before planner because planner projects tasks; Overview after both because it composes them; navigation last so it links to real routes; backup/release last after the data model is stable.

---

## 7. Regression risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| `/app` replacement loses the existing monthly dashboard | Medium | Medium | Preserve month summary widget and Analytics links; compare screenshots/labels before/after; keep snapshot query |
| Recurring generation duplicates occurrences | Medium | High | Unique `(userId, ruleId, occurrenceOn)` + `ON CONFLICT DO NOTHING` + integration test with repeated generation |
| Editing a series rewrites history | Low | High | Generation never updates existing rows; `occurrenceOn` immutable; tests |
| Planner creates duplicate task/habit rows | Low | High | No planner table; projection-only repository; assert row counts before/after in tests |
| Timezone/date drift around midnight/DST | Medium | High | Date-key helpers; profile timezone; explicit wall-clock semantics; boundary tests |
| Nav overcrowding or inaccessible mobile tabs | Medium | Medium | Grouped config, More sheet, 44px targets, focus trap, manual QA at 320/768/1280 |
| Backup restore deletes new data from an old backup | Low | Critical | Optional sections without defaults; absent means untouched; v1/v2/v3 tests |
| Cross-tenant IDOR via task/event IDs | Low | Critical | Every DAL query includes `userId`; not-found for foreign IDs; two-user tests |
| Task writes silently lost offline | Medium | Medium | No offline task queue in Phase 1; explicit error and rollback; never show optimistic success after failure |
| Finance calculations changed accidentally | Low | High | No finance table/calculation changes in Phase 1; existing finance tests must pass unchanged |
| Habit projections disagree with Today/Grid | Medium | High | Reuse `scheduledOpportunitiesForRange` and existing status resolution; parity tests |
| Migration fails midway | Low | High | Additive statements, backup, `foreign_key_check`, deploy after migration, documented recovery |
| Feature doc drift | Medium | Low | Update `feature.md` only when features ship; run `feature:check` |

---

## 8. Validation and security checklist

- [ ] All new object schemas `.strict()`.
- [ ] `userId` comes only from `requireSession()`.
- [ ] Every DAL read/write includes `userId`.
- [ ] Parent task, recurrence rule, event and goal links are ownership-checked.
- [ ] Query ranges bounded (max 366 days); pagination bounded.
- [ ] Search input escaped for `LIKE`.
- [ ] No journal/finance content in logs or error messages.
- [ ] Archived items excluded by default but restorable.
- [ ] No hard delete of user history in Phase 1.
- [ ] No `dangerouslySetInnerHTML` for user text.
- [ ] Dates/minutes validated as real calendar values.
- [ ] Timezone validated with `Intl`.
- [ ] Foreign keys enabled in tests.
- [ ] Backup integrity rejects unknown references and duplicates.

---

## 9. Definition of done

Phase 1 is done when:

- Tasks can be created, edited, scheduled, completed, reopened, cancelled, archived, restored, tagged, subtasked and repeated (daily/weekly/monthly) with preserved history.
- The planner month/week/day views render tasks, independent events and habit projections without duplicating any task or habit.
- Rescheduling and archive behaviour match this map; overlaps warn but never block.
- `/app` is a unified Overview whose widgets match their underlying data and degrade independently.
- Desktop grouped navigation and mobile 5-tab + More navigation expose every existing surface with the same gates.
- v1/v2/v3 backups restore correctly and an absent section preserves existing data.
- Existing habit, finance, sharing, privacy and weekly-review behaviour is unchanged.
- `corepack pnpm lint`, `typecheck`, `test`, `build` and `feature:check` pass.
- The manual browser QA checklist in `PHASE_1_TEST_PLAN.md` is complete on desktop and mobile.
- Production migration, health smoke and signed-in smoke are complete.

---

## 10. Explicit Phase 1 exclusions

- Journal module, goals module, Insights route, finance preference UI, focus sessions.
- Recurring independent events.
- External calendar sync, `.ics` import/export.
- Task/event reminders or push notifications.
- Offline task/event mutation queue.
- AI summaries, auto-scheduling, automatic priority/energy inference.
- Any aggregate score.
- Automatic migration of the weekly-review local journal.
- Hard-delete UX for historical records.

Journal, goals, finance preferences and indicators each get their own implementation map after Phase 1 is stable.

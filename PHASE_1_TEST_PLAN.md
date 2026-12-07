# Daymark — Phase 1 Test Plan

**Status:** Plan only.
**Scope:** tasks, planner, Overview, navigation, backup compatibility, and regression protection for habits/finance.
**Related:** `PHASE_1_IMPLEMENTATION_MAP.md`, `DATA_MODEL_PROPOSAL.md`, `PHASE_0_PRODUCT_DECISIONS.md`.

---

## 1. Test tooling reality

| Layer | Tool | Current support |
| --- | --- | --- |
| Pure domain logic | Vitest (`node`) | Available; `src/**/*.test.ts` |
| DAL / API integration | Vitest + libSQL in-memory/file DB + `drizzle-orm/libsql/migrator` | Available; existing tests migrate the real `drizzle/` folder and mock `next/headers`/auth |
| React component behaviour | Vitest + Testing Library, per-file `// @vitest-environment jsdom` | Available; existing `grid.test.tsx` and reminder-flow tests use this pattern |
| Browser journeys | Manual QA | **No Playwright/Cypress configuration or scripts exist.** Do not claim automated browser journeys. Playwright appears only as an optional transitive lockfile dependency of Vitest's browser mode, not as a configured test framework. |

Commands:

```bash
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test -- --maxWorkers=1 --testTimeout=20000
corepack pnpm build
corepack pnpm feature:check
```

Integration tests must use a fresh temporary DB (or in-memory connection), run all migrations, and enable foreign keys. Existing repository tests already demonstrate this pattern.

---

## 2. Required coverage matrix (10 areas)

| # | Area | Unit | Integration | Manual browser QA |
| --- | --- | --- | --- | --- |
| 1 | Task creation, editing, completion | Yes | Yes | Yes |
| 2 | Task recurrence and historical completion | Yes | Yes | Yes |
| 3 | Planner synchronisation with tasks | Yes | Yes | Yes |
| 4 | Habit projections without duplicated records | Yes | Yes | Yes |
| 5 | Dashboard metrics matching underlying data | Yes | Yes | Yes |
| 6 | Tenant isolation and authorisation | No | Yes | Yes (two accounts) |
| 7 | Date and timezone boundaries | Yes | Yes | Yes |
| 8 | Existing habit functionality | Existing + new parity | Yes | Yes |
| 9 | Existing finance calculations | Existing suite | Yes | Yes |
| 10 | Backup and restore compatibility | Yes | Yes | Yes |

---

## 3. Area 1 — Task creation, editing and completion

### Vitest unit — `src/domain/__tests__/tasks.test.ts`

- Default status is `pending`; priority/energy defaults are valid enum values.
- Title trim, length bounds, notes/tags bounds.
- Lifecycle transitions:
  - pending → in_progress → completed;
  - pending → completed;
  - pending/in_progress → cancelled;
  - completed → pending on reopen clears `completedAt`;
  - cancelled → pending on restore clears `cancelledAt`;
  - completing a cancelled task is rejected without restore.
- `completedAt`/`cancelledAt` are set and cleared by the correct transitions only.
- Archiving does not change status; unarchiving restores visibility.
- Subtask depth limit: a subtask cannot have a subtask.
- Parent/subtask progress counts only applicable children; parent completion is not automatic.
- Bucket rules: overdue, today, upcoming, unscheduled, completed.
- Tag normalisation: trim, lower-case comparison, de-duplication, max 12.
- Schedule validation: end after start; both optional; all-day allowed.

### Integration — `src/server/dal/__tests__/task-repository.test.ts`

- Create/read/update/archive/restore via the repository and HTTP routes.
- `PATCH` cannot set arbitrary timestamps or `userId`; unknown fields rejected.
- Completion writes a `task_events` row with `status_changed` in the same transaction.
- Rescheduling writes a `rescheduled` event and preserves `occurrenceOn`.
- Archived tasks are excluded from default list/planner/Overview but included with `includeArchived=1`.
- Cancelled tasks are excluded from default planner/Overview and productivity denominators.
- Invalid parent/rule ids return a validation/not-found error.
- Foreign user's task id returns not-found (not another user's data).

### Manual browser QA

- Create a task from `/app/tasks` with title only.
- Create with priority, energy, tags, due date, scheduled date/time.
- Edit every field; refresh; verify persistence.
- Complete, reopen, cancel, restore, archive, unarchive.
- Add two subtasks, complete one, verify progress and independent parent completion.
- Verify offline attempt shows an explicit connection error and does not leave a false “completed” state.
- Verify keyboard-only creation, editing and completion; focus returns correctly.

---

## 4. Area 2 — Task recurrence and historical completion

### Vitest unit — `src/domain/__tests__/tasks.test.ts`

- Daily interval generation across month boundaries.
- Weekly generation with explicit weekdays and with fallback to the start date's weekday.
- Monthly generation clamps day 31 to the last day of February/April.
- `startsOn`, `endsOn` and `maxOccurrences` bounds.
- Interval skipping (every 2 days/weeks/months).
- `dueOffsetDays` produces the expected due date.
- Occurrence date calculation is stable across DST transitions because it uses calendar dates, not local `Date` arithmetic.
- Series edit affects future generation only.
- Ending a series removes future uncompleted occurrences and retains completed/past ones.

### Integration — `src/server/dal/__tests__/task-repository.test.ts`

- Calling generation twice creates no duplicates.
- Concurrent generation (two requests) still produces one row per `(userId, ruleId, occurrenceOn)`.
- Completing occurrence N does not change occurrence N+1.
- Rescheduling occurrence N keeps its `occurrenceOn` and does not create a new occurrence.
- Editing the rule does not rewrite occurrence N's title/notes/completion.
- Ending a series leaves completed history and past occurrences intact.
- Recurrence generation is scoped to the owner; a rule id from another user cannot generate tasks.
- Recurrence respects `endsOn` and `maxOccurrences` exactly.
- `GET /api/cron/recurrence` rejects a missing/bad secret, processes active rules, and repeated calls create no duplicates.

### Manual browser QA

- Create a weekly task for Monday/Wednesday; verify the next occurrences appear in Tasks and Planner.
- Preview the next three occurrences before saving.
- Complete one occurrence, reschedule another, edit the series; verify past/completed unchanged.
- End the series; verify future uncompleted occurrences disappear and history remains.
- Verify a monthly task on the 31st lands on the last day of a short month.

---

## 5. Area 3 — Planner synchronisation with tasks

### Vitest unit — `src/domain/__tests__/planner.test.ts`

- Projection includes scheduled tasks, events and habit projections in the requested range.
- Items are sorted by date, all-day first, then start minute, then title/id.
- Stable synthetic keys are correct and unique.
- A task appears exactly once per scheduled date, not once per source.
- Unscheduled and archived tasks are excluded by default.
- Cancelled tasks are excluded by default and included only with the toggle.
- Rescheduling a task changes its projected date.
- Overlap detection returns a warning for overlapping timed items; adjacent items do not overlap.
- All-day items do not trigger timed overlap warnings.
- Multi-day all-day events span each date correctly.
- Range validation rejects reversed or over-366-day ranges.

### Integration — `src/server/dal/__tests__/planner-repository.test.ts`

- Planner read creates no `tasks`, `calendar_events`, `habit_logs` or projection rows.
- Task update is reflected in the next planner read.
- Event update is reflected in the next planner read.
- Habit schedule/exception/log changes are reflected without writing task/event rows.
- Archived event/task disappears from the default range but remains with the toggle.
- Two users' planner ranges never mix.
- A task scheduled at 23:59 on the range end still appears; one at 00:00 the next day does not.

### Manual browser QA

- Desktop Week view: create an event, drag it, refresh, verify persistence.
- Drag a task to another day/time; verify Tasks and Overview update.
- Try to drag a habit projection; verify it is not draggable and links to the habit flow.
- Create overlapping events; verify the warning appears and saving is still allowed.
- Switch Month/Week/Day; verify the URL, back/forward and today button.
- Mobile Day view: create/edit without drag; verify 44px targets.
- Verify empty/loading/error states and a failed request retry.

---

## 6. Area 4 — Habit projections without duplicated records

### Vitest unit — `src/domain/__tests__/planner.test.ts`

- Habit projections use `scheduledOpportunitiesForRange` and match Today/Grid for the same date.
- Projection includes the correct `occurrence` and status from logs.
- Skips and planned breaks are excluded exactly as in the existing schedule logic.
- A habit with multiple daily occurrences produces multiple projections but no task records.
- No projection is produced outside the schedule version's effective range.
- Week start preference does not change the underlying opportunity expansion.

### Integration — `src/server/dal/__tests__/planner-repository.test.ts`

- Before/after planner reads: `tasks`, `calendar_events`, `habit_logs`, `habit_schedule_versions` row counts are unchanged.
- A projection's synthetic key maps back to an existing habit id.
- Deleting/archiving a habit removes future projections according to existing habit semantics.
- Cross-tenant habit projections never appear.
- The planner cannot mutate a habit or log through any planner route.

### Manual browser QA

- Create a daily habit, check in today, open Planner; verify today's projection shows the correct status.
- Add a planned break; verify the projection disappears only for the break window.
- Click a projection; verify it opens the habit/Grid flow and has no planner edit controls.
- Compare Today/Grid/Planner counts for the same date.

---

## 7. Area 5 — Overview metrics matching underlying data

### Vitest unit — `src/domain/__tests__/overview.test.ts`

- Today's tasks include due/scheduled today and overdue; exclude archived/cancelled.
- Completed-today count uses `completedAt` in the local day window.
- Habit counts match `summarizeOpportunities` for the same date.
- Daily Conquest matches the existing conquest function.
- Month summary matches the existing snapshot/calculations.
- Planner next-7-days window includes today and the following six dates.
- Finance summary uses the derived available balance, not a stored value.
- Missing module data returns `unavailable`/empty, never zero or a fabricated score.
- One section failing does not blank the whole overview response.
- No aggregate score field exists in the response.

### Integration — `src/server/dal/__tests__/overview-repository.test.ts`

- Overview task count equals `taskRepository.list` for the same filters.
- Overview habit count equals the existing Today calculation for the same date.
- Overview finance available balance equals `deriveLedgerState` liquid totals.
- Overview planner items equal the planner range for the same dates.
- Overview read performs no writes (row counts unchanged).
- Overview is user-scoped; a second user sees only their data.
- A finance-only user, a habit-only user and a tasks-only user each get correct partial data.

### Manual browser QA

- Compare each Overview widget with its source page using the same account/date.
- Complete a task and verify the widget, Tasks and Planner all update.
- Check in a habit and verify the habit widget and Today agree.
- Add a finance transaction and verify the finance widget updates.
- Disable a section (e.g. simulate a failed request) and verify the rest of the page still renders.
- Verify no “score” or composite number appears.
- Desktop and mobile layout, empty states and date rollover at local midnight.

---

## 8. Area 6 — Tenant isolation and authorisation

### Integration — task/event/planner/overview repositories and route tests

- User A cannot read, update, archive, complete, reschedule or delete User B's task/event/rule by id.
- User A cannot create a subtask under User B's task.
- User A cannot create an event or task with a foreign parent/rule id.
- User A cannot link a foreign task/habit (Phase 2 goal tests).
- List endpoints never include another user's rows.
- All unauthenticated requests return 401 via `requireSession`.
- All signed-in but unauthorised social/moderation routes keep their existing behaviour.
- Query/body payloads containing `userId` are rejected by strict validation.
- Export contains only the signed-in user's rows.
- Account deletion cascades all new user-owned rows.
- Workspace-scope header checks behave exactly as the existing finance/workspace routes.

### Manual browser QA

- Use two signed-in browser profiles/accounts.
- Attempt to open a copied task/event URL from the other account; verify not-found/redirect, no data leak.
- Verify the other account's data never appears in Tasks, Planner, Overview or search.
- Verify sign-out and account switch clear user-scoped React Query caches.
- Verify owner/moderator-only navigation remains gated.

---

## 9. Area 7 — Date and timezone boundaries

### Vitest unit

- `YYYY-MM-DD` helpers reject invalid dates (2026-02-30, 2026-13-01).
- Local day resolution for a user in UTC, Africa/Kampala (UTC+3), Europe/London (DST), America/Los_Angeles (DST) and Pacific/Kiritimati (UTC+14).
- A task scheduled at 00:00 and 23:59 appears on the correct local date.
- Month/week range boundaries: first/last day, leap year, week start Monday and Sunday.
- Planner range `from == to` and inclusive end behaviour.
- DST spring-forward/fall-back: a 09:00 event remains 09:00 wall-clock on both sides; no occurrence is dropped or duplicated.
- Monthly recurrence clamping on leap and short months.
- `completedAt`/`updatedAt` timestamps render on the correct local day.
- Event overlap uses same-day local minutes and does not use server timezone.
- All-day event spanning multiple dates appears on each date without timed overlap.

### Integration

- Create a task with a profile timezone different from the server's; read it back unchanged.
- Change the profile timezone and verify stored dates/minutes do not shift; display changes only.
- Query the planner around midnight in the user's timezone and verify the correct range.
- Verify database values remain date keys/minutes (no UTC instant rewriting).

### Manual browser QA

- Change the device/browser timezone and the profile timezone; verify scheduled items stay on the intended local date.
- Test around local midnight: today/overdue/Overview update correctly.
- Test a DST transition date in a DST timezone.
- Verify date pickers, week start preference and month boundaries.

---

## 10. Area 8 — Existing habit functionality

### Existing tests that must remain green

- `src/domain/__tests__/calculations.test.ts`
- `src/domain/__tests__/schedule.test.ts`
- `src/domain/__tests__/schedule-carryover.test.ts`
- `src/domain/__tests__/rhythm.test.ts`
- `src/domain/__tests__/conquest.test.ts`
- `src/app/app/grid/grid.test.tsx`
- `src/app/app/notifications/__tests__/reminder-flow.test.tsx`
- `src/server/dal/__tests__/workspace-check-ins.test.ts`
- `src/server/dal/__tests__/workspace-preferences-bootstrap.test.ts`
- `src/server/dal/__tests__/workspace-reminders.test.ts`
- `src/server/dal/__tests__/workspace-rollover.test.ts`
- `src/domain/__tests__/weekly-review.test.ts`
- `src/components/analytics/weekly-reflection-journal.test.tsx`

### New parity tests

- Planner habit projection count/status equals the existing Today/Grid calculation for the same date.
- Overview habit widget equals the existing Today/Daily Conquest calculation.
- Task mutations never create/modify `habit_logs`, `habits`, schedules or exceptions.
- Nav changes do not remove Today/Grid/Analytics/Weekly Review.
- Week-start preference still affects Today, Grid and heatmaps.

### Manual browser QA

- Full habit journey: create habit, schedule, check in full/partial, note, excuse a day, remove excuse, timer/count habit, streak display.
- Verify Daily Conquest and weekly review still work.
- Verify offline habit check-ins still queue and sync.
- Verify reminders and notification badge still work.
- Verify weekly journal answers still save locally and older synced notes still display.

---

## 11. Area 9 — Existing finance calculations

### Existing tests that must remain green

- `src/domain/__tests__/finance.test.ts`
- `src/domain/__tests__/finance-import.test.ts`
- `src/server/dal/__tests__/finance-repository.test.ts`

Phase 1 does not change finance tables or calculations. Add parity checks only:

- `buildFinanceOverview`, `buildFinanceMonthPage`, `deriveLedgerState`, `financeNetWorth`, transaction effects and reports produce identical values before/after Phase 1 code for the same fixture.
- Available balance (if surfaced in Overview) equals liquid accounts from `deriveLedgerState`.
- Savings allocations with and without a destination are treated as documented.
- Loan received/repayment/interest and transfers are treated as documented.
- No task/planner operation changes finance row counts or balances.

### Manual browser QA

- Open Finance; verify accounts, transactions, budgets, debts, savings goals and reports.
- Add income/expense/transfer/loan/savings allocation; verify balances and net worth.
- Import a workbook preview/commit; verify no regression.
- Export and inspect that finance data is unchanged.
- Compare the Overview finance widget with Finance.

---

## 12. Area 10 — Backup and restore compatibility

### Vitest unit — `src/domain/__tests__/backup.test.ts` (extend)

- v1/v2 backups still parse.
- v3 backups parse with tasks/recurrence/events.
- Optional sections are absent, not empty, in v1/v2.
- Integrity rejects duplicate task ids, duplicate `(ruleId, occurrenceOn)`, unknown parent/rule ids, invalid dates/minutes and cross-user links.
- Serialising a v3 backup and parsing it again is lossless.
- Unknown future fields do not break older parsing (Zod strips/normalises as configured).

### Integration — `src/server/dal/__tests__/backup-phase1.test.ts`

- Restore a v2 backup into a workspace that already has tasks/events; verify existing tasks/events are **not deleted**.
- Restore a v3 backup with tasks/events; verify transactional replacement and id remapping.
- Restore a v3 backup with parent tasks and recurrence rules; verify FK order and references.
- A failed restore rolls back completely; no partial rows.
- Restore does not touch `weekly_reviews` unless the backup includes the weekly notes section (existing behaviour).
- Restore does not migrate or delete the browser local journal (JS unit test around the import helper if it exists).
- Finance backup remains compatible; no ledger amounts changed.
- Cross-tenant rows cannot enter through a crafted backup with foreign ids; ownership is assigned to the restoring user or rejected.

### Manual browser QA

- Export current workspace; verify the file contains tasks/events and no journal local answers.
- Restore an older v2 fixture; verify habits/finance restore and new tasks/events remain.
- Restore a v3 fixture; verify tasks/events/recurrence/history.
- Restore a malformed fixture; verify a clear error and no partial data.
- Verify the existing weekly review notes still display after restore.
- Verify the device-only journal answers remain after restore and are not uploaded.

---

## 13. Cross-cutting test data and fixtures

Create small pure fixtures, not production dumps:

- `taskFixture(overrides)` — one-off task.
- `recurringRuleFixture(overrides)` — rule template.
- `eventFixture(overrides)` — one-off event.
- `habitFixture` + `scheduleFixture` + `logFixture` — reuse existing test helpers where possible.
- `financeFixture` — reuse existing finance test seed/workbook helpers.
- Two user ids (`user-a`, `user-b`) for isolation.

Rules:

- Never use real user data or production exports in tests.
- Freeze "now" via an injected `now` parameter in domain functions; do not depend on wall-clock time.
- Use `TZ`-independent date-key helpers; assert date strings, not local `Date` formatting.
- Integration tests use a temporary directory or in-memory DB and close the client in `afterAll`.
- Tests must pass with `--maxWorkers=1`.

---

## 14. Manual browser QA checklist

No automated browser framework is configured. The following is the required manual pass before release.

### Desktop (1280px+)

- [ ] Sign in; Overview loads with independent widget states.
- [ ] Create/edit/complete/reopen/cancel/archive/restore a task.
- [ ] Create a daily, weekly and monthly recurring task; verify occurrences and history.
- [ ] Create/edit/archive an event; overlap warning appears but does not block.
- [ ] Reschedule a task via Planner drag/drop; Tasks and Overview update.
- [ ] Habit projection appears, is read-only and links to the habit flow.
- [ ] Month/week/day switching, today, previous/next, URL refresh/back/forward.
- [ ] Month summary and Analytics link still show the existing data.
- [ ] Finance widget matches Finance (or links correctly if the summary is deferred).
- [ ] Desktop grouped nav shows all existing gated surfaces; owner/moderator states correct.
- [ ] Notifications badge, offline indicator and sign-out still work.
- [ ] Weekly review and local journal still work.

### Mobile (320px, 375px, 768px)

- [ ] Bottom tabs: Overview, Tasks, Habits, Planner, More; no overflow.
- [ ] More sheet lists Finance, Goals (when implemented), Journal (when implemented), Insights (when implemented), Today, Grid, Analytics, Notifications, Library, community items and Settings.
- [ ] More sheet focus trap, Escape/backdrop close and focus return.
- [ ] Planner defaults to Day; task/event create/edit without drag works.
- [ ] Touch targets at least 44px; text does not clip.
- [ ] Overview widgets stack and each has a usable empty/error state.
- [ ] Keyboard, screen-reader labels and `aria-current` are correct.

### States and errors

- [ ] Offline: habit check-ins queue; task/event writes show a clear error and roll back.
- [ ] Failed API request: retry works; one widget failure does not blank the page.
- [ ] Empty workspace: useful empty states, no fake data, no aggregate score.
- [ ] Archived/cancelled filters reveal the correct items.
- [ ] Two-account isolation: copied URLs do not leak data.

---

## 15. Release gates

Phase 1 may ship only when:

1. All existing tests pass unchanged.
2. New unit/integration tests pass with `--maxWorkers=1 --testTimeout=20000`.
3. `lint`, `typecheck`, `build` and `feature:check` pass.
4. The manual desktop and mobile checklist is complete.
5. The migration has been applied to a staging/temporary DB and verified with `PRAGMA foreign_key_check`.
6. A pre-migration production backup exists and has been test-restored.
7. v1/v2/v3 restore compatibility is proven.
8. A signed-in production smoke covers `/app`, `/app/tasks`, `/app/planner`, habit check-in, finance page and weekly review.
9. No aggregate score, no silent journal migration and no duplicated task/habit records are present.
10. `feature.md` reflects only what actually shipped, using conservative status labels.

---

## 16. Known limitations to state in the release note

- Browser journeys are manual; the repository has no configured Playwright/Cypress suite.
- Phase 1 task/event writes require a connection; only habit check-ins use the offline queue.
- Recurring independent events, reminders and external calendar sync are not included.
- Journal, personal goals, finance preferences, Insights and focus sessions are designed but not shipped in Phase 1.
- Available balance is available liquid balance, not “safe to spend”.
- No composite score is calculated.

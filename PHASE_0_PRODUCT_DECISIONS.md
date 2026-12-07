# Daymark — Phase 0 Product Decisions

**Status:** Design lock proposal. No application code, schema, migration, route or feature has been changed.
**Purpose:** Resolve the product and architecture decisions required before Phase 1 implementation.
**Data details:** `DATA_MODEL_PROPOSAL.md`.
**Delivery plan:** `PHASE_1_IMPLEMENTATION_MAP.md`.
**Verification:** `PHASE_1_TEST_PLAN.md`.

---

## 0. Scope and guardrails

Phase 0 is planning only. Phase 1 is limited to:

1. Task management.
2. Planner data model and usable calendar views.
3. A unified daily Overview.
4. Navigation improvements.

Journal, personal goals, finance preferences and cross-module indicators are designed here but implemented in later phases. No advanced intelligence, automatic scheduling, AI summaries or opaque scoring is part of Phase 1.

Rules that remain non-negotiable:

- Existing habits and check-ins remain authoritative. Tasks do not replace, mirror or rewrite habits.
- The finance ledger remains authoritative. Display preferences never rewrite historical amounts.
- The existing device-only weekly journal remains functional. No silent migration or deletion.
- Existing user data, routes and privacy/safety guarantees are preserved unless a change is explicitly justified here.
- No new framework, state library or unnecessary abstraction.
- Every new record is private to its owner and filtered by `userId` in the DAL.

---

## 1. Architecture validation

### 1.1 Verdict

The existing architecture is suitable. Phase 1 should extend it with **new vertical slices**, not restructure it.

Keep:

- Next.js 16 App Router / React 19 / TypeScript.
- Better Auth sessions and `requireSession()` / `requireModerator()` guards.
- Drizzle + libSQL schema and generated migrations.
- REST route handlers under `/api/workspace/*`.
- Domain-first pure logic (`src/domain/*`), Zod validation, DAL repositories, React Query hooks, existing UI primitives.
- The existing offline queue for habit check-ins only.
- React Query user-scoped keys and `clearWorkspaceCache`.

Do not add:

- tRPC, GraphQL, a new ORM, a calendar framework, an RRULE library, a form library, a new global state library, or a second data-fetching layer.
- A generic “workspace entity” abstraction. Each module keeps its own schema, domain, DAL, API and hooks.
- Cross-module writes from the planner or Overview. Those layers are read-only projections.

### 1.2 Module fit

| Module | Schema | Domain | DAL | API | Hooks | UI |
| --- | --- | --- | --- | --- | --- | --- |
| Tasks | `schema/tasks.ts` | `domain/tasks.ts` | `task-repository.ts` | `/api/workspace/tasks*` | `use-tasks.ts` | `/app/tasks`, task components |
| Planner events | `schema/planner.ts` | `domain/planner.ts` | `event-repository.ts` | `/api/workspace/events*` | `use-planner.ts` | `/app/planner`, planner components |
| Planner projection | none | `domain/planner.ts` | `planner-repository.ts` (read-only) | `/api/workspace/planner` | `use-planner.ts` | same |
| Overview | none | `domain/overview.ts` | `overview-repository.ts` (read-only composition) | `/api/workspace/overview` | `use-overview.ts` | `/app` |
| Journal | `schema/journal.ts` | `domain/journal.ts` | `journal-repository.ts` | `/api/workspace/journal*` | `use-journal.ts` | `/app/journal` |
| Focus sessions | `schema/focus.ts` | `domain/focus.ts` | `focus-repository.ts` | `/api/workspace/focus-sessions*` | `use-focus.ts` | `/app/focus`; launch actions from Tasks/Planner/Overview |
| Personal goals | `schema/goals.ts` | `domain/goals.ts` | `goal-repository.ts` | `/api/workspace/goals*` | `use-goals.ts` | `/app/goals` |
| Finance preferences | extended `schema/finance.ts` | `domain/finance/*` | extended `finance-repository.ts` | finance routes | extended `use-finance.ts` | finance settings/subscriptions/calendar |
| Indicators | none | `domain/insights.ts` | `insights-repository.ts` (read-only) | `/api/workspace/insights` | `use-insights.ts` | `/app/insights` |

Dependency direction: UI → hooks → API → DAL → schema/domain. Domain modules may import pure helpers from each other (for example `planner.ts` uses `schedule.ts`), but a repository must not write another module's tables.

### 1.3 Ownership and tenancy

- Every user-owned table has `user_id` with cascade delete.
- DAL methods take `userId` first and include it in every read, write and delete.
- Route handlers call `requireSession()` and pass only the session user id.
- Client payloads never contain `userId`.
- Cross-entity references (parent task, recurrence rule, event, goal links) are verified by the DAL to belong to the same user before use.
- Integration tests must attempt cross-tenant reads and writes and assert not-found/forbidden.

### 1.4 Focus sessions fit

Focus sessions are a distinct module: a recorded work block, optionally linked to a task, habit or personal goal. They are not habit timers. A habit timer (existing `habit_logs.startedAt/endedAt`) measures a habit target; a focus session measures deliberate work and never writes a habit log automatically.

- One active (`running`/`paused`) session per user, enforced transactionally.
- Completing a session does not complete its linked task or log its linked habit. The UI offers explicit follow-up actions.
- Focus is launched from Tasks, Planner and Overview and has a `/app/focus` history route. It is not a primary nav item in the requested nine-item IA.
- Focus minutes are optional Activity context, never a productivity formula input or an aggregate score.
- Design is included in `DATA_MODEL_PROPOSAL.md`; implementation is after Phase 1.

---

## 2. Decision A — Task domain

### 2.1 Lifecycle

Exactly four statuses:

- **Pending** — created, not started.
- **In progress** — explicitly started.
- **Completed** — done; `completedAt` set.
- **Cancelled** — intentionally abandoned; `cancelledAt` set.

Transitions:

- Pending → In progress → Completed.
- Pending → Completed directly (no forced start).
- Pending or In progress → Cancelled.
- Completed → Pending on reopen (clears `completedAt`).
- Cancelled → Pending on restore (clears `cancelledAt`).

Archiving is separate from status. Archiving hides an item from default lists while preserving its status and history. There is no automatic completion of a parent when all subtasks complete, and no automatic reopening.

### 2.2 Fields

- **Priority:** `low`, `medium`, `high`, `urgent`. A closed enum, not a free number. It affects default ordering and filters, never guilt copy.
- **Due date:** optional deadline (`dueOn`), independent of scheduling.
- **Scheduled date/time:** optional planner placement (`scheduledOn`, `startMinute`, `endMinute`, `timezone`). Null time means all-day.
- **Energy:** `low`, `medium`, `high`. Used for filtering and manual planning in Phase 1. No automatic energy-based scheduling.
- **Recurrence:** daily, weekly or monthly with interval, weekdays/day-of-month, start/end and maximum occurrences. Each occurrence is a real task row.
- **Subtasks:** self-referencing `parentTaskId`, one level only. Progress is shown as completed children / applicable children. Parent completion remains explicit.
- **Tags:** normalised `string[]`, max 12, used for filtering.
- **Completion history:** per-occurrence `completedAt` plus append-only `task_events`. Editing a series never rewrites past occurrences.
- **Archiving:** `archivedAt`; default lists and planner exclude archived tasks; a filter reveals them; unarchive restores them.

### 2.3 Recurrence behaviour

- A rule holds the template; occurrences are materialised as ordinary tasks up to 12 months ahead when the rule is created or edited. A daily maintenance job extends active rules. Planner and task reads never generate rows.
- The unique key is `(userId, recurrenceRuleId, occurrenceOn)`; generation is idempotent.
- `occurrenceOn` is immutable. Rescheduling changes `scheduledOn` only, so completion history and series identity stay intact.
- Editing a rule affects future ungenerated occurrences. Editing one occurrence affects only that row.
- Ending a series stops future generation and removes future uncompleted, unedited occurrences. Past and completed occurrences stay.
- Monthly dates clamp to the last day of shorter months. Yearly recurrence, custom RRULE and iCal are deferred.

### 2.4 Tasks versus habits

A **habit** is a recurring practice measured across scheduled opportunities with partial check-ins, skips, planned breaks and streaks. A **task** is one actionable unit with one lifecycle state. Repeating tasks create separate occurrences, but they never create habit logs. Habits never become tasks automatically. Daymark will explain the distinction at creation time (“track consistency” vs “get this done”) and will not duplicate a habit as a task or vice versa.

---

## 3. Decision B — Planner domain

### 3.1 Source of truth

The planner is a projection with three sources:

1. **Tasks** with a scheduled date, owned by the tasks module.
2. **Independent events/appointments**, owned by the planner events table.
3. **Habit schedules**, projected read-only from the habit module's schedules, exceptions and logs.

There is no `planner_items` table. No task or habit is copied into the planner. Synthetic keys are display-only.

### 3.2 Behaviour

- **Rescheduling a task** updates the task's scheduled date/time. Due date is unchanged unless explicitly edited. This automatically moves it in the planner.
- **Rescheduling an event** updates the event's own date/time.
- **Habit projections** are not editable from the planner. The planner links to the habit/Grid flow; excusing a date uses the existing exception flow with confirmation.
- **Deleting** from the planner archives tasks and events. History stays recoverable. Habit projections cannot be deleted; the underlying habit/schedule must be changed.
- **Recurring events** are deferred to Phase 2. Phase 1 supports one-off events. The Phase 2 design uses materialised occurrences with the same idempotency pattern as tasks.
- **Timezone:** store local date + minutes + IANA timezone. Render in the profile timezone and show a zone badge when it differs. DST is wall-clock: 09:00 stays 09:00. No server-local date parsing.
- **Overlaps:** allowed. The UI warns about overlapping timed items but never blocks, moves or deletes them. All-day items live in a separate row and do not trigger timed warnings.

### 3.3 Phase 1 calendar capabilities

**In:** month/week/day views, previous/next/today, deep links, event CRUD, task scheduling, drag/drop in week/day, overdue/unscheduled panels, habit projections, overlap warnings, responsive empty/loading/error states.

**Out:** recurring events, external calendar sync/import/export, shared calendars, task/event reminders, multi-day timed events, automatic time-blocking, AI scheduling, month-view drag/drop, cross-timezone conversion UI.

---

## 4. Decision C — Journal domain

### 4.1 Product shape

A persistent, private Journal with:

- dated entries (multiple per day allowed, backdating allowed);
- optional title, required body;
- optional five-value mood (`great`, `good`, `okay`, `low`, `hard`) — no numeric pseudo-score;
- tags;
- built-in optional reflection prompts with the prompt text snapshotted on the entry;
- reverse-chronological history, date filters and scoped search;
- soft archive, restore and explicit delete;
- explicit export/import through the existing workspace backup.

### 4.2 Search, tags, prompts

- Phase 1/2 search: escaped, user-scoped `LIKE` over title/body, bounded results. SQLite FTS5 is a later optimisation, not a Phase 1 dependency.
- Tags are normalised JSON arrays, filtered in SQL with `json_each` or in the repository for small result sets.
- Prompts are constants with stable keys; no prompt table. Historical entries keep their prompt snapshot.

### 4.3 Privacy and access

- Owner-only. No sharing, partner-report, circle, discovery or analytics inclusion.
- No journal content in logs, telemetry, usage reports or error messages.
- Account deletion cascades journal rows; the current browser's device journal is cleared by the existing account-deletion flow.
- No end-to-end encryption claim. Backups are user-initiated exports and should be treated as sensitive files.

### 4.4 Weekly-review compatibility and migration assessment

Existing behaviour:

- The Weekly Review journal writes three answers to `localStorage` under `daymark.weekly-reflections.v1:account:<userId>:<weekStart>:<promptId>`.
- Answers are device-only, account/week/prompt scoped, never uploaded, never backed up and never shared.
- Older synced `weekly_reviews.note` rows remain in the database and in backups.

Decision:

- **No automatic migration.** New Journal implementation does not read, upload, rewrite or delete local answers on first open.
- The existing Weekly Review UI remains unchanged and functional.
- An **optional, explicit, previewed import tool** may copy local answers into Journal entries later. It uses `origin="weekly_review_import"` and an idempotent `importKey` (`weekly:<weekStart>:<promptId>`), requires confirmation, and leaves the local answers in place.
- Older synced notes remain separate and readable. They are not converted automatically.
- Restoring a backup without a journal section must not delete journal entries created after that backup.
- Account deletion continues to clear the current browser's local journal.

### 4.5 Journal phase

Journal is **not** in the Phase 1 first release. Phase 1 establishes tasks, planner, Overview and navigation. Journal follows once those foundations are stable.

---

## 5. Decision D — Finance preferences

The existing finance module was inspected before proposing changes. It has integer money, account-level currency (UGX default), an authoritative ledger replay, categories, budgets, debts, savings goals and recurring rules. The following decisions preserve that model.

### 5.1 Preferred currency

- Add a user-level finance preference with a default of UGX; new accounts default to it.
- Existing account currencies and transaction amounts are **never rewritten**.
- Reporting aggregates only accounts matching the preferred/reporting currency. Other-currency accounts are shown separately with a warning.
- No implicit FX conversion in Phase 1. Multi-currency conversion is deferred.

### 5.2 Payment methods

- Add user-defined payment methods (cash, bank, mobile money, card, other) and a nullable `paymentMethodId` on transactions.
- Existing transactions stay “Unspecified”; no guessing or backfill.
- Payment method describes **how** money was paid; account describes **where** it was held.
- Referenced methods are deactivated, not deleted.

### 5.3 Custom categories

- The existing `finance_categories` table and finance resource API already support custom categories. No schema change.
- Add management UI. Renaming never rewrites transactions (they reference ids).
- Changing a category's kind is allowed only when unused; otherwise create a new category and archive the old one.
- Archive rather than delete when referenced.

### 5.4 Subscription tracking

- Reuse `finance_recurring_rules`; add `isSubscription`, `merchant` and `notes`.
- A subscription is an active recurring expense explicitly marked by the user.
- Show amount, cadence, next charge, account, category and a normalised monthly equivalent for information only.
- Do **not** auto-post ledger transactions. Recording remains explicit.
- Cancelling deactivates the rule; history remains.

### 5.5 Expense calendar

- Read-only projection from dated transactions plus upcoming recurring rules.
- Day-level income/expense totals; click-through to the existing transaction list.
- Undated records remain a separate count. No ledger calculation changes.

### 5.6 Available balance semantics

Define available balance as the sum of **liquid account balances** (cash, bank, mobile money) at the end of the as-of date, after replaying transactions through the existing ledger engine:

\[
\text{availableBalance} = \sum \text{currentBalance}(\text{liquid accounts})
\]

Explicit consequences:

- Transfers between liquid accounts do not change it; transfers to/from savings do.
- Savings allocations with a real destination move cash and reduce it if the source is liquid. Goal-only earmarks do not move cash and are shown separately as “earmarked in goals”, not subtracted again.
- Loans received raise it and the liability; repayments reduce it; interest reduces it; principal repayment is not spending.
- Savings/other accounts are excluded and reported separately.
- Net worth (all assets minus debts) is a separate figure.
- Undated transactions are excluded from dated balances.
- This is **available liquid balance**, not “safe to spend”. A future “after upcoming commitments” figure needs its own explicit rule and is deferred.

---

## 6. Decision E — Personal goals and milestones

### 6.1 Separation from finance goals

`finance_goals` remains finance-owned: integer money, contributions and ledger-derived savings. Personal goals are a separate domain with milestones, deadlines, optional numeric targets, linked tasks/habits and verifiable progress. There is no FK, automatic copy or shared progress between them. A finance savings goal can be mentioned in a personal goal's text, but the two never read or write each other.

### 6.2 Goal hierarchy and fields

- A goal has an area (`health`, `learning`, `career`, `relationships`, `personal`, `other`), status (`active`, `paused`, `completed`, `archived`), start date, optional target date and position.
- Milestones belong to one goal, with optional due date, status, completion timestamp and an evidence note.
- Measurable targets use manual numeric progress (`startValue`, `targetValue`, `unit`, `direction`) or one of the derived modes below.
- Linked tasks and habits are many-to-many via join tables. A task link may optionally point at a specific milestone.

### 6.3 Progress modes

- **Milestones:** completed / applicable milestones. Cancelled and archived milestones are excluded; no milestones means unavailable, not 0%.
- **Manual numeric:** linear, clamped progress from start to target; append-only progress entries with optional evidence/note. No progress entry means unavailable.
- **Linked tasks:** completed linked tasks / non-cancelled linked tasks; archived tasks excluded and shown separately; subtasks not double-counted.
- **Linked habits:** existing schedule expansion over the goal window, then `summarizeOpportunities`; skips/planned breaks excluded; no opportunities means unavailable.

Every progress result exposes its formula, numerator, denominator, window, source and computed time. Progress is independently verifiable because the user can open the linked tasks/habits/milestones that produced it.

### 6.4 Phase

Goals are **not** in the Phase 1 first release. They follow tasks/planner/Overview.

---

## 7. Decision F — Activity and progress indicators

### 7.1 No arbitrary overall score

Daymark will **not** implement a single “life score”, “productivity score” or weighted composite in Phase 1. Reasons:

- The denominators are incomparable (tasks vs scheduled habit opportunities vs money vs journal days).
- Missing data is common and would silently punish or reward users.
- A composite hides the evidence and invites optimisation of the number rather than the behaviour.
- Journal and finance data are especially sensitive; a composite would create pressure to enter or avoid data.

### 7.2 Independent indicators

| Indicator | Formula | Data source | Missing data | Limitation |
| --- | --- | --- | --- | --- |
| **Productivity** | `completed planned tasks / planned tasks`; also raw completed and overdue counts | Top-level tasks with `scheduledOn` or `dueOn` in the range | No planned tasks → “No planned tasks in this range” | Does not measure task importance or quality; subtasks roll into their parent |
| **Habit consistency** | Existing `summarizeOpportunities` completion rate (`1` full, `0.5` partial) | Schedules, exceptions, logs | No scheduled opportunities → unavailable | Reflects scheduling and logging, not life outcomes |
| **Financial management** | Separate: net cash flow (`income − expense − interest`), savings rate (`savings / income`), budget adherence (`budgets within limit / active budgets`), debt change (`closingDebt − openingDebt`), available liquid balance | Existing finance calculations | No income → savings rate unavailable; no budgets → adherence unavailable | Depends on complete manual/imported records; not financial advice |
| **Personal development** | Verified progress per goal, milestones completed/due, journal days | Goals/milestones/links, journal entries | No goals/journal → unavailable | Goal progress is only as meaningful as the user's chosen target |

Presentation rules:

- Show raw counts alongside every rate.
- State the window and the source.
- Never compare users.
- Never turn missing data into zero.
- Never include journal text in an indicator; only the count of entry days.

### 7.3 Aggregate score recommendation

**Not justified in Phase 1 or Phase 2.** If a composite is ever considered, it must be opt-in, use explicit user-visible weights, exclude journal content, state missing-data behaviour, and never be used for ranking or social comparison. The default remains independent indicators plus a chronological **Activity** feed (recent completions, check-ins, journal days, milestones, transactions) rather than a score.

---

## 8. Decision G — Navigation and dashboard

### 8.1 Information architecture

Primary navigation (requested):

1. Overview — `/app`
2. Tasks — `/app/tasks`
3. Habits — `/app/habits`
4. Planner — `/app/planner`
5. Finance — `/app/finance`
6. Goals — `/app/goals`
7. Journal — `/app/journal`
8. Insights — `/app/insights`
9. Settings — `/app/settings`

Existing surfaces remain reachable without becoming competing primaries:

| Existing surface | Placement | Route |
| --- | --- | --- |
| Today | Practice group | `/app/today` |
| Grid | Practice group | `/app/grid` |
| Analytics | Practice group | `/app/analytics` |
| Library | Practice group | `/app/library` |
| Notifications | Footer/utility with due badge | `/app/notifications` |
| Accountability | Community group | `/app/accountability` |
| Circles | Community group | `/app/circles` |
| Discover | Community group, only when discovery is configured | `/app/discover` |
| Moderation | Community/owner group, moderator-only | `/app/moderation` |
| Owner usage dashboard | Topbar, owner-only | `/usage-dashboard` |
| Preview concepts | Not in primary nav; linked from the relevant preview surfaces | `/app/preview`, `/app/preview/reading` |
| Weekly Review journal | Inside Analytics as today | `/app/analytics` |

### 8.2 Desktop navigation

- Scrollable left sidebar, grouped:
  - **Daily:** Overview, Tasks, Planner.
  - **Practice:** Habits, Today, Grid, Analytics, Library.
  - **Life:** Finance, Goals, Journal, Insights.
  - **Community:** Accountability, Circles, Discover (gated), Moderation (gated).
  - **Footer:** Notifications (badge), Settings, Sign out.
- Keep the existing brand block, user block, sync/offline status, skip link, `aria-current`, focus rings and owner link.
- Do not remove the offline/pending-count indicator.

### 8.3 Mobile navigation

- Bottom tab bar (five targets): **Overview, Tasks, Habits, Planner, More**.
- **More** opens a sheet containing Finance, Goals, Journal, Insights, Today, Grid, Analytics, Notifications, Library, Community items, Settings and Sign out.
- The More tab carries the due-notification badge when it is non-zero.
- Planner defaults to Day view on narrow screens, Week on wide screens, with Month available.
- Touch targets are at least 44px; drag/drop has a non-drag alternative (edit form).

### 8.4 Default Overview and widget sources

`/app` becomes the unified daily Overview. The existing monthly dashboard is not deleted: its month summary survives as a compact widget and its full detail remains available in Analytics. Every widget loads independently and shows its own empty/error state.

| Widget | Content | Source |
| --- | --- | --- |
| Header | Local date, greeting, sync/offline status | Profile, existing shell |
| Today's tasks | Due/scheduled today, overdue, complete/reschedule actions | `tasks` |
| Habit progress | Scheduled today, completed/partial, Daily Conquest | Existing habits/schedules/exceptions/logs + `conquest.ts` |
| Timeline | Today and next 7 days | Planner projection |
| Month summary | Compact completion rate, best/focus habit, link to Analytics | Existing monthly snapshot/calculations |
| Finance | Available liquid balance, month spending, upcoming subscriptions | Existing finance + new summary projection |
| Goals focus | Active goals and verified progress | `goals` (when implemented) |
| Journal | Today's prompt/entry | `journal_entries` (when implemented) |
| Activity | Recent completions/check-ins/milestones | Read-only activity projection |
| Notifications | Due reminder count | Existing reminder center |

Widgets for modules not yet implemented are **hidden**, not filled with fake data.

### 8.5 Navigation phasing

- Phase 1 adds Tasks and Planner as real routes and introduces the grouped shell/mobile More sheet.
- Goals, Journal and Insights appear only when their routes are implemented; until then they are not shown as dead links.
- Discover and Moderation keep their existing environment/moderator gating.
- No feature-flag framework is added.

---

## 9. Cross-module rules and anti-duplication checks

| Check | Decision |
| --- | --- |
| Does the planner own tasks? | No. Tasks own scheduling. |
| Does the planner own habit occurrences? | No. It projects them read-only. |
| Does Overview write anything? | No. It is a read-only composition. |
| Do tasks create habit logs? | No. |
| Do habits create tasks? | No. |
| Do recurring events copy tasks? | No. Separate entity; recurrence deferred. |
| Do personal goals reuse `finance_goals`? | No. Separate domain, no FK or shared progress. |
| Does a finance preference rewrite history? | No. Amounts and account currencies are unchanged. |
| Do focus sessions write habit logs or complete tasks automatically? | No. Follow-up actions are explicit. |
| Does Journal import the weekly local journal automatically? | No. Explicit preview/import only. |
| Does the weekly local journal disappear? | No. It remains functional and is not deleted by the new Journal. |
| Is there a global score? | No. Independent indicators only. |
| Do new modules bypass tenancy? | No. Every DAL call filters by session `userId`. |

---

## 10. Deliberately unresolved decisions

These are recorded rather than silently assumed. None blocks Phase 1.

1. **Journal at-rest encryption.** The platform DB is the security boundary. Client-side/E2E encryption would change search, backup and recovery. Decide before Journal implementation; recommend not claiming encryption.
2. **Journal FTS5.** Defer until entry volume or search latency justifies it. Phase 2 uses escaped `LIKE`.
3. **Explicit weekly-journal import tool.** Design is ready; decide whether it ships with Journal or later. The existing journal works either way.
4. **Multi-currency conversion.** Preferred currency is a reporting/display preference, not an FX system. Decide whether Daymark ever supports conversion; keep separate accounts until then.
5. **“Safe to spend” / “after upcoming bills” balance.** Available liquid balance is defined; a committed-spend figure needs its own rule and is deferred.
6. **Subscription auto-posting.** Current recurring rules do not post transactions. Keep explicit posting unless a separately approved automation with idempotency is designed.
7. **Goal numeric “maintain” tolerance.** Needs an explicit tolerance field before showing a percentage; do not fake it.
8. **Recurring independent events.** Deferred to Phase 2; materialised-occurrence design is documented.
9. **Task/event notifications.** Deferred. Existing habit reminders stay as they are.
10. **Offline task/planner writes.** Phase 1 requires a connection for tasks/events; only habit check-ins use the offline queue. Adding offline task writes later requires idempotency and conflict rules.
11. **Overview aggregate endpoint versus client composition.** Phase 1 proposes one read-only `/api/workspace/overview` endpoint; if widgets need independent caching, it can be split without changing the domain.
12. **Hard delete policy.** Phase 1 archives tasks/events/journal entries. A future permanent-delete flow needs an explicit confirmation and backup guidance.

---

## 11. Phase mapping

| Phase | Deliverables | Explicitly not included |
| --- | --- | --- |
| **Phase 1** | Task domain/schema/API/UI; planner schema/API/month-week-day views; habit projections; unified Overview; grouped desktop nav + mobile More; backup v3 for tasks/events; tests. Overview links to Finance for the finance widget until the Phase 2 summary exists. | Journal, goals, insights route, finance preferences, recurring events, offline task writes, AI |
| **Phase 2** | Persistent Journal + explicit weekly-journal import; personal goals/milestones/links; Insights/Activity indicators; finance preferences, payment methods, subscriptions, expense calendar, available balance summary; focus sessions | AI summaries, social comparison, composite score |
| **Phase 3+** | Recurring events/external calendar sync, advanced planning, optional deterministic insights refinement, any approved integration | Arbitrary scoring, auto-scheduling without consent, silent data migration |

---

## 12. Acceptance criteria for Phase 0

Phase 0 is complete when:

- Every module has a documented owner, table set, API surface, DAL responsibility, domain logic, hooks, UI route and validation rules.
- Task lifecycle, recurrence and completion history are unambiguous.
- Planner source of truth, rescheduling, deletion, recurrence, timezone and overlap behaviour are unambiguous.
- Journal persistence, privacy, backup and weekly-review compatibility are unambiguous.
- Finance preferences do not alter historical ledger amounts; available balance is explicitly derived.
- Personal goals are clearly separate from finance savings goals and their progress is independently verifiable.
- No aggregate score is proposed; independent indicators have formulas, sources, missing-data handling and limitations.
- Desktop/mobile navigation and every Overview widget have a defined source.
- Cross-module synchronisation rules and anti-duplication checks are documented.
- Migrations are additive with a rollback/recovery strategy.
- The Phase 1 implementation order and test plan are implementation-ready.

No Phase 1 code should start until this document and `DATA_MODEL_PROPOSAL.md` are reviewed and the unresolved decisions are either accepted as deferred or resolved.

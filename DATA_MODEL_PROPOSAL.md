# Daymark — Data Model Proposal (Phase 0 design lock)

**Status:** Proposed. Nothing in this document has been implemented.
**Scope:** Phase 1 (tasks, planner, overview, navigation) plus the forward design for journal, personal goals, focus sessions, finance preferences and indicators.
**Related documents:** `PHASE_0_PRODUCT_DECISIONS.md`, `PHASE_1_IMPLEMENTATION_MAP.md`, `PHASE_1_TEST_PLAN.md`.

---

## 1. Design constraints

The proposal follows the conventions already used by Daymark:

- Next.js 16 App Router, React 19, TypeScript, Drizzle + libSQL, Better Auth, React Query and the existing Zustand offline queue.
- One schema file per domain under `src/server/db/schema/`, re-exported from `src/server/db/schema/index.ts`.
- Every user-owned table carries `userId` with `references(() => users.id, { onDelete: "cascade" })`.
- All repository methods take `userId` as the first argument and filter by it. A client never supplies `userId`.
- IDs are ULIDs (`text` primary keys) except where an existing natural key is already used.
- Calendar dates are `YYYY-MM-DD` text keys, not timezone-shifted `Date` values.
- Local wall-clock times are integer minutes from local midnight (`0`–`1439`), matching habit schedules.
- Timestamps are `integer(..., { mode: "timestamp_ms" })`.
- Money stays integer currency units. Existing finance amounts are never converted or rewritten.
- Tags are a JSON `string[]` column, matching `finance_transactions.tags`.
- Soft delete/archiving is preferred for user-created historical records. Hard deletes are reserved for join rows and explicitly unused configuration.
- No new table may duplicate data already owned by another module. Planner items, overview widgets and indicators are **derived read models**, not tables.

### 1.1 Ownership map

| Data | Owner | Authoritative table(s) |
| --- | --- | --- |
| Habits, schedules, exceptions, check-ins, reminders | Habits module | `habits`, `habit_schedule_versions`, `habit_schedule_exceptions`, `habit_logs`, `habit_reminders` |
| Tasks, recurrence, task audit | Tasks module | `tasks`, `task_recurrence_rules`, `task_events` |
| Independent calendar events | Planner module | `calendar_events` |
| Journal entries | Journal module | `journal_entries` |
| Personal goals, milestones, links, progress | Goals module | `goals`, `goal_milestones`, `goal_tasks`, `goal_habits`, `goal_progress_entries` |
| Focus sessions | Focus module | `focus_sessions` |
| Ledger, accounts, budgets, debts, savings goals | Finance module | existing `finance_*` tables |
| Finance preferences and payment methods | Finance module | `finance_preferences`, `finance_payment_methods` |
| Weekly review journal | Reflection module | `weekly_reviews` + browser `localStorage` (device-only, unchanged) |
| Overview, activity feed, indicators | Read-model layer | none; computed from the tables above |

### 1.2 Cross-module synchronisation rules

| Event | Derived consequences | Persistence rule |
| --- | --- | --- |
| Task created/edited/rescheduled/completed/archived | Planner projection, Overview task widget, goal linked-task progress, productivity counters | Only `tasks` and `task_events` are written. No planner rows are created. |
| Recurrence rule created/edited/ended | Future task occurrences are materialised as ordinary task rows | Occurrences are real tasks with a unique `(userId, recurrenceRuleId, occurrenceOn)` key. Existing occurrences are never rewritten by generation. |
| Event created/edited/archived | Planner projection and Overview timeline | Only `calendar_events` is written. |
| Habit/schedule/exception/check-in changed | Planner habit projections, Overview habit widget, habit consistency indicator, linked-habit goal progress | Existing habit tables remain authoritative. The planner never writes a habit record. |
| Finance transaction/account/debt/goal changed | Finance summaries, expense calendar, available balance, Overview finance widget | Existing ledger remains authoritative. No task/goal/journal rows are written. |
| Journal entry created/edited/archived | Journal list/search, Overview journal prompt, personal-development indicator | Only `journal_entries` is written. Journal content never enters sharing or partner reports. |
| Goal/milestone/link changed | Goal progress, personal-development indicator | Derived progress is recomputed from links/milestones on read. Only explicit manual value updates are persisted. |
| Focus session completed/cancelled | Activity context only | Only `focus_sessions` is written. No automatic habit log, task completion or goal progress update. |
| Weekly review journal saved | Existing device-only behaviour only | No automatic migration into `journal_entries`. Any import is explicit, previewed and user-confirmed. |

---

## 2. Tasks

### 2.1 Enums and invariants

```text
TASK_STATUSES        pending | in_progress | completed | cancelled
TASK_PRIORITIES      low | medium | high | urgent
TASK_ENERGIES        low | medium | high
TASK_RECURRENCE      daily | weekly | monthly
TASK_EVENT_KINDS     created | status_changed | rescheduled | edited | archived | restored | recurrence_generated
```

Invariants:

1. A task has exactly one lifecycle status. `completedAt` is set only when status becomes `completed`; `cancelledAt` is set only when status becomes `cancelled`.
2. `archivedAt` is orthogonal to status. An archived completed task remains completed history.
3. `parentTaskId` creates at most one level of subtasks. A subtask cannot itself have a parent chain longer than one.
4. `occurrenceOn` is the immutable series key for a generated occurrence. `scheduledOn` is the current planned date and may be changed by rescheduling without changing the series key.
5. `dueOn` and `scheduledOn` are independent. `scheduledOn` places a task on the planner; `dueOn` is the deadline. Both are optional.
6. Recurring occurrences are real `tasks` rows. Completion history is therefore per occurrence and cannot be overwritten by editing the series.

### 2.2 `tasks`

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | text PK | no | ULID | |
| `user_id` | text FK `users.id` | no | | `onDelete: cascade` |
| `parent_task_id` | text FK `tasks.id` | yes | | `onDelete: set null`; max depth 1 enforced in domain/DAL |
| `title` | text | no | | trimmed, 1–160 chars |
| `notes` | text | yes | | max 4,000 chars |
| `status` | text enum | no | `pending` | |
| `priority` | text enum | no | `medium` | |
| `energy` | text enum | no | `medium` | planning filter only |
| `due_on` | text date | yes | | `YYYY-MM-DD` |
| `scheduled_on` | text date | yes | | `YYYY-MM-DD`; planner placement |
| `start_minute` | integer | yes | | `0`–`1439`; null means all-day |
| `end_minute` | integer | yes | | `0`–`1439`; must be after `start_minute` when both set |
| `timezone` | text | no | profile timezone/`UTC` | IANA identifier |
| `recurrence_rule_id` | text FK `task_recurrence_rules.id` | yes | | `onDelete: set null` |
| `occurrence_on` | text date | yes | | immutable series occurrence date |
| `tags` | text JSON `string[]` | no | `[]` | normalised, max 12 |
| `position` | integer | no | `0` | manual ordering within a list |
| `completed_at` | timestamp_ms | yes | | |
| `cancelled_at` | timestamp_ms | yes | | |
| `archived_at` | timestamp_ms | yes | | soft delete |
| `created_at` | timestamp_ms | no | now | |
| `updated_at` | timestamp_ms | no | now | |

Indexes and constraints:

- `index("tasks_user_status_due_idx").on(userId, status, dueOn)`
- `index("tasks_user_scheduled_idx").on(userId, scheduledOn)`
- `index("tasks_user_parent_idx").on(userId, parentTaskId)`
- `index("tasks_user_archived_idx").on(userId, archivedAt)`
- `uniqueIndex("tasks_user_rule_occurrence_uidx").on(userId, recurrenceRuleId, occurrenceOn)` — SQLite permits multiple NULLs, so one-off tasks are unaffected.
- `check(parent_task_id <> id)`
- `check(start_minute IS NULL OR start_minute BETWEEN 0 AND 1439)`
- `check(end_minute IS NULL OR end_minute BETWEEN 0 AND 1439)`
- `check(start_minute IS NULL OR end_minute IS NULL OR end_minute > start_minute)`

### 2.3 `task_recurrence_rules`

The rule holds the template. Occurrences are generated from it. The rule never stores completion state.

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | text PK | no | ULID | |
| `user_id` | text FK `users.id` | no | | cascade |
| `title` | text | no | | 1–160 |
| `notes` | text | yes | | max 4,000 |
| `priority` | text enum | no | `medium` | |
| `energy` | text enum | no | `medium` | |
| `start_minute` | integer | yes | | all-day when null |
| `end_minute` | integer | yes | | |
| `timezone` | text | no | profile timezone | |
| `due_offset_days` | integer | yes | | occurrence date + offset = due date |
| `frequency` | text enum | no | | `daily`, `weekly`, `monthly` |
| `interval` | integer | no | `1` | 1–365 |
| `weekdays` | text JSON `number[]` | no | `[]` | 0=Sun … 6=Sat; weekly |
| `day_of_month` | integer | yes | | 1–31; monthly, clamped to month end |
| `starts_on` | text date | no | | first eligible occurrence |
| `ends_on` | text date | yes | | inclusive |
| `max_occurrences` | integer | yes | | 1–365 |
| `tags` | text JSON `string[]` | no | `[]` | copied to occurrences |
| `is_active` | boolean | no | `true` | ending a series sets false |
| `created_at` | timestamp_ms | no | now | |
| `updated_at` | timestamp_ms | no | now | |

Indexes: `(userId, isActive)`, `(userId, startsOn)`.

### 2.4 `task_events` (append-only audit)

Small, internal, append-only record used to make status/reschedule history inspectable and to support later activity feeds. It is not a second source of truth for task state.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | text PK | no | ULID |
| `user_id` | text FK `users.id` | no | cascade |
| `task_id` | text FK `tasks.id` | no | cascade |
| `kind` | text enum | no | see `TASK_EVENT_KINDS` |
| `from_value` | text | yes | e.g. `pending` |
| `to_value` | text | yes | e.g. `completed` |
| `occurred_at` | timestamp_ms | no | when the change happened |
| `created_at` | timestamp_ms | no | server write time |

Indexes: `(userId, taskId, occurredAt)`, `(userId, occurredAt)`.

Audit rows are written in the same transaction as the task mutation. They are internal metadata; the user-facing completion history is the occurrence row's `completedAt`.

### 2.5 Task lifecycle

```text
pending ──start──▶ in_progress ──complete──▶ completed
   │                    │                        │
   ├──complete──────────┘                        │
   ├──cancel──▶ cancelled ◀──cancel──────────────┤
   └──archive──▶ archived (any status)           │
completed ──reopen──▶ pending ◀──restore──────────┘
cancelled ──restore──▶ pending
```

Rules:

- `complete` sets `status=completed`, `completedAt=now`, clears `cancelledAt`.
- `reopen` sets `status=pending`, clears `completedAt` and `cancelledAt`.
- `cancel` sets `status=cancelled`, `cancelledAt=now`, clears `completedAt`.
- `archive` sets `archivedAt=now` without changing status. Unarchive clears it.
- Completing a parent does not automatically complete subtasks or vice versa. The UI shows subtask progress, but no hidden state is invented.
- Cancelled tasks are excluded from productivity denominators and planner default views.
- Archived tasks are excluded from planner/overview/productivity by default but remain visible with an explicit filter and remain restorable.
- Hard delete is not exposed in Phase 1. It may be added later only with an explicit confirmation and no linked history.

### 2.6 Recurrence generation

1. A rule is created with `startsOn` and optional `endsOn`/`maxOccurrences`.
2. On rule creation or update, `ensureTaskOccurrences(userId, ruleId, throughDate)` materialises occurrences up to **12 months ahead** (or `endsOn`/`maxOccurrences`, whichever comes first). A lightweight daily maintenance job extends active rules. Planner and task reads never generate rows.
3. Generation is idempotent: `INSERT … ON CONFLICT DO NOTHING` against `(userId, recurrenceRuleId, occurrenceOn)`.
4. Existing occurrence rows are never updated by generation. This preserves completion, notes and rescheduling.
5. Occurrence generation computes dates in the rule's timezone using calendar-date arithmetic, then stores `scheduledOn = occurrenceOn`, `dueOn = occurrenceOn + dueOffsetDays`, `startMinute`/`endMinute`, `priority`, `energy`, `tags`, and the rule id.
6. Weekly recurrence uses `weekdays`; if empty, the weekday of `startsOn` is used. Monthly uses `dayOfMonth` (or the day of `startsOn`) and clamps to the last day of shorter months. `interval` skips whole periods.
7. Ending a series sets `isActive=false`, `endsOn=today-1`, and deletes only future, uncompleted, unedited generated occurrences. Past and completed occurrences remain.
8. Editing a rule affects future generation only. Editing one occurrence edits only that task row. If its `scheduledOn` changes, `occurrenceOn` stays unchanged so the series key remains stable.
9. Recurrence is limited to daily/weekly/monthly with a bounded interval. RFC 5545 strings, yearly recurrence, “last weekday of month” and iCal import are deferred.
10. Recurrence generation is a task-module write, invoked from rule create/update and the daily maintenance job. The planner and Overview remain strictly read-only.

### 2.7 Tasks versus habits

| | Habit | Task |
| --- | --- | --- |
| Purpose | Consistent practice over time | One actionable unit |
| Identity | One habit with immutable schedule versions | One task row per action or per occurrence |
| Completion | `habit_logs` statuses `0 / 0.5 / 1` per opportunity | One `status` per task |
| Repeats | Schedule expands opportunities | Recurrence materialises separate task rows |
| History | Logs, exceptions, streaks | Occurrence rows, `completedAt`, `task_events` |
| Planner | Read-only projection | Owned, schedulable item |

There is no automatic conversion between the two, no shared table, no trigger and no mirrored record. A user who wants consistency tracking creates a habit; a user who wants a one-off or discrete repeating action creates a task or a task series.

---

## 3. Planner

### 3.1 Source of truth

The planner owns **no table of planner items**. A planner range is a deterministic projection of:

1. `tasks` where `scheduledOn` falls in the range, `archivedAt IS NULL`, and status is not `cancelled` by default.
2. `calendar_events` where the event intersects the range and `archivedAt IS NULL`.
3. Habit projections computed from `habits`, `habit_schedule_versions`, `habit_schedule_exceptions` and `habit_logs` using the existing `scheduledOpportunitiesForRange` logic.

The projection uses stable synthetic keys:

```text
task:<taskId>
event:<eventId>
habit:<habitId>:<date>:<occurrence>
```

These keys are never persisted. The planner never creates a duplicate task or habit row.

### 3.2 `calendar_events`

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | text PK | no | ULID | |
| `user_id` | text FK `users.id` | no | | cascade |
| `title` | text | no | | 1–160 |
| `description` | text | yes | | max 2,000 |
| `location` | text | yes | | max 200 |
| `start_date` | text date | no | | local calendar date |
| `end_date` | text date | no | | inclusive; equal for single-day |
| `start_minute` | integer | yes | | null for all-day |
| `end_minute` | integer | yes | | null for all-day |
| `is_all_day` | boolean | no | `false` | |
| `timezone` | text | no | profile timezone | IANA |
| `color` | text | yes | | optional display colour |
| `archived_at` | timestamp_ms | yes | | soft delete |
| `created_at` | timestamp_ms | no | now | |
| `updated_at` | timestamp_ms | no | now | |

Indexes: `(userId, startDate, endDate)`, `(userId, archivedAt)`.

Checks:

- `end_date >= start_date`
- `start_minute IS NULL OR start_minute BETWEEN 0 AND 1439`
- `end_minute IS NULL OR end_minute BETWEEN 0 AND 1439`
- `start_minute IS NULL OR end_minute IS NULL OR end_minute > start_minute`
- `is_all_day = 0 OR (start_minute IS NULL AND end_minute IS NULL)`
- `start_date = end_date OR is_all_day = 1` (multi-day timed events deferred)

### 3.3 Rescheduling, deletion, recurrence, timezone, overlap

- **Reschedule a task:** update `tasks.scheduledOn` (and optionally `startMinute`/`endMinute`). `dueOn` is not changed unless the user explicitly changes it. The series key `occurrenceOn` is untouched.
- **Reschedule an event:** update `calendar_events.startDate`/`endDate`/minutes.
- **Reschedule a habit projection:** not allowed from the planner. The projection is read-only and links to the habit/Grid. Excusing a date uses the existing `habit_schedule_exceptions` flow with explicit confirmation.
- **Delete a task/event from the planner:** archive (`archivedAt`) in Phase 1. A confirmation explains that history remains recoverable. No hard delete.
- **Recurring events:** deferred. Phase 1 supports one-off events. Phase 2 may add `event_recurrence_rules` and materialised occurrences using the same pattern and unique key `(userId, eventRecurrenceRuleId, occurrenceOn)`. The planner will not store recurrence strings in `calendar_events`.
- **Timezone:** dates and minutes are interpreted in the record's timezone. The UI renders in the user's profile timezone; an event created in another timezone shows a zone badge. Phase 1 event creation uses the profile timezone and exposes cross-zone editing later. DST is handled as wall-clock time: a stored 09:00 remains 09:00 on that date. No server-local `Date` parsing is allowed.
- **Overlap:** overlapping timed items are allowed. The domain returns a non-blocking warning when two timed items on the same date overlap in their respective local minutes. All-day items are shown in an all-day row and do not trigger timed-overlap warnings. The app never silently moves or deletes an overlapping item.

### 3.4 Phase 1 versus deferred planner capabilities

**Phase 1**

- Month, week and day views.
- Previous/next/today navigation and deep-linkable `date`/`view` query state.
- Create/edit/archive independent events.
- Create/edit/complete/archive tasks and schedule them on a date/time.
- Drag/drop rescheduling in week and day views.
- Overdue and unscheduled task panels.
- Habit projections with links to the existing habit/Grid flow.
- Overlap warnings.
- Empty, loading and error states.

**Deferred**

- Recurring independent events.
- External calendar sync/import/export (`.ics`, Google, Outlook).
- Shared or invited calendars.
- Multi-day timed events.
- Reminders/notifications for tasks and events.
- Automatic time-blocking or AI scheduling.
- Month-view drag/drop.
- Cross-timezone conversion UI beyond a display badge.
- Travel time, focus-time protection and conflict resolution.

---

## 4. Journal

### 4.1 `journal_entries`

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | text PK | no | ULID | |
| `user_id` | text FK `users.id` | no | | cascade |
| `entry_date` | text date | no | | local calendar date; backdating allowed |
| `title` | text | yes | | max 160 |
| `body` | text | no | | 1–20,000 chars |
| `mood` | text enum | yes | | `great`, `good`, `okay`, `low`, `hard` |
| `tags` | text JSON `string[]` | no | `[]` | max 12 |
| `prompt_key` | text | yes | | stable key from the built-in prompt library |
| `prompt_text` | text | yes | | snapshot so old entries stay understandable |
| `origin` | text enum | no | `manual` | `manual` or `weekly_review_import` |
| `import_key` | text | yes | | idempotency key for explicit imports |
| `is_pinned` | boolean | no | `false` | |
| `archived_at` | timestamp_ms | yes | | soft delete |
| `created_at` | timestamp_ms | no | now | |
| `updated_at` | timestamp_ms | no | now | |

Indexes:

- `(userId, entryDate)` for history and date ranges.
- `(userId, updatedAt)` for recently edited.
- `(userId, archivedAt)` for default filtering.
- Partial unique index `(userId, importKey)` where `importKey IS NOT NULL` to prevent duplicate explicit imports.

Multiple entries per day are allowed. Search is scoped to `userId` and uses an escaped `LIKE` over `title`/`body` with a hard limit; SQLite FTS5 is deferred until volume justifies the migration.

### 4.2 Reflection prompts

Built-in prompts live in `src/domain/journal.ts` as constants with stable keys. The entry stores both `promptKey` and the prompt text snapshot. This means changing or removing a prompt later never changes historical entries and requires no prompt table. User-defined prompts are deferred.

### 4.3 Weekly-review compatibility

- The existing weekly review persists three prompt answers in `localStorage` under `daymark.weekly-reflections.v1:account:<userId>:<weekStart>:<promptId>`.
- It remains device-only and unchanged.
- No automatic migration, upload or deletion occurs.
- An explicit Settings tool (“Import this browser's weekly journal answers”) may copy answers into `journal_entries` with `origin="weekly_review_import"` and `importKey="weekly:<weekStart>:<promptId>"`. The tool must show a preview, require confirmation, be idempotent, and leave the local answers in place. It is not part of Phase 1 and is not required for the existing journal to keep working.
- Older synced `weekly_reviews.note` rows remain separate and readable. They are not converted into `journal_entries` automatically.

### 4.4 Privacy and access control

- Journal entries are visible only to their owner. Every DAL query filters by `userId`.
- Journal content is never included in `share_grants`, partner reports, circle projections, discovery, analytics aggregates, usage telemetry, logs or error messages.
- Backup/export includes entries only on explicit user action. Restore replaces entries only when the backup actually contains a journal section.
- Account deletion cascades journal rows and the existing account-deletion flow clears the browser weekly journal for the current browser.
- No end-to-end encryption is claimed. Encryption at rest is a platform property, not a Journal feature.

---

## 5. Personal goals and milestones

### 5.1 Separation from finance savings goals

`finance_goals` remains a finance-owned savings target. It has money amounts, contributions and a ledger-derived `currentSaved`. Personal goals are a separate domain with non-monetary and optionally numeric targets, milestones and linked tasks/habits. There is no foreign key between the two, no automatic copy and no shared progress value. A personal goal may contain a milestone such as “save the deposit”, but that milestone does not read or write `finance_goals`.

### 5.2 `goals`

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | text PK | no | ULID | |
| `user_id` | text FK `users.id` | no | | cascade |
| `title` | text | no | | 1–160 |
| `description` | text | yes | | max 4,000 |
| `area` | text enum | no | `personal` | `health`, `learning`, `career`, `relationships`, `personal`, `other` |
| `status` | text enum | no | `active` | `active`, `paused`, `completed`, `archived` |
| `start_date` | text date | no | today | |
| `target_date` | text date | yes | | |
| `progress_mode` | text enum | no | `milestones` | `milestones`, `manual`, `linked_tasks`, `linked_habits` |
| `start_value` | real | yes | | manual numeric |
| `target_value` | real | yes | | manual numeric |
| `current_value` | real | yes | | denormalised manual value, updated with a progress entry |
| `unit` | text | yes | | e.g. `km`, `books` |
| `direction` | text enum | no | `increase` | `increase`, `decrease`, `maintain` |
| `position` | integer | no | `0` | |
| `completed_at` | timestamp_ms | yes | | |
| `archived_at` | timestamp_ms | yes | | |
| `created_at` | timestamp_ms | no | now | |
| `updated_at` | timestamp_ms | no | now | |

Indexes: `(userId, status)`, `(userId, targetDate)`, `(userId, archivedAt)`.
Checks: `target_date IS NULL OR target_date >= start_date`; manual numeric mode requires `target_value`, and `start_value` defaults to 0.

### 5.3 `goal_milestones`

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | text PK | no | ULID | |
| `user_id` | text FK `users.id` | no | | cascade |
| `goal_id` | text FK `goals.id` | no | | cascade |
| `title` | text | no | | 1–160 |
| `description` | text | yes | | max 2,000 |
| `due_on` | text date | yes | | |
| `status` | text enum | no | `pending` | `pending`, `completed`, `cancelled` |
| `completed_at` | timestamp_ms | yes | | |
| `evidence_note` | text | yes | | max 2,000; user's verification note |
| `position` | integer | no | `0` | |
| `created_at` | timestamp_ms | no | now | |
| `updated_at` | timestamp_ms | no | now | |

Indexes: `(userId, goalId, position)`, `(userId, dueOn)`.

### 5.4 Link tables

`goal_tasks`:

| Column | Type | Notes |
| --- | --- | --- |
| `goal_id` | text FK `goals.id` cascade | part of PK |
| `task_id` | text FK `tasks.id` cascade | part of PK |
| `user_id` | text FK `users.id` cascade | tenant filter |
| `milestone_id` | text FK `goal_milestones.id` `set null` | optional finer link |
| `created_at` | timestamp_ms | |

`goal_habits`:

| Column | Type | Notes |
| --- | --- | --- |
| `goal_id` | text FK `goals.id` cascade | part of PK |
| `habit_id` | text FK `habits.id` cascade | part of PK |
| `user_id` | text FK `users.id` cascade | tenant filter |
| `created_at` | timestamp_ms | |

Indexes: `goal_tasks(userId, taskId)`, `goal_habits(userId, habitId)`. The DAL verifies that the linked task/habit belongs to the same user before inserting; SQLite cannot express a composite cross-table ownership constraint.

### 5.5 `goal_progress_entries` (manual goals)

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | text PK | no | ULID |
| `user_id` | text FK `users.id` | no | cascade |
| `goal_id` | text FK `goals.id` | no | cascade |
| `value` | real | no | |
| `note` | text | yes | evidence/context, max 2,000 |
| `recorded_at` | timestamp_ms | no | user-declared or now |
| `created_at` | timestamp_ms | no | |

Index: `(userId, goalId, recordedAt)`. This table is append-only for manual numeric goals. It is the authoritative history for manual progress; `goals.current_value` is a denormalised cache updated in the same transaction. Derived modes do **not** write progress rows; they recompute from milestones or links.

### 5.6 Progress rules

- **Milestones:** `completed milestones / (pending + completed milestones)`. Cancelled milestones are excluded from both numerator and denominator. If there are no applicable milestones, progress is unavailable (`null`), not 0%.
- **Manual numeric:** linear fraction from `startValue` towards `targetValue` in the declared direction, clamped to 0–100%. `maintain` mode shows “within range” only if a tolerance is explicitly configured later; Phase 2 should not fake it. Progress is unavailable until at least one progress entry exists.
- **Linked tasks:** completed linked tasks / linked tasks that are not cancelled. Archived tasks are excluded from the denominator and shown as archived. Completed tasks count. Subtasks are not double-counted; link the parent.
- **Linked habits:** use the existing schedule expansion over the goal window (`startDate` to `min(today, targetDate)`), then `summarizeOpportunities`. Show scheduled opportunities, completed, partial and rate. Skips/planned breaks are excluded by the existing logic. If no opportunities exist, progress is unavailable.
- Every derived result includes `formula`, `numerator`, `denominator`, `windowStart`, `windowEnd`, `source` and `computedAt` so the UI can expose how it was calculated. No opaque percentage is stored.

---

## 6. Focus sessions

Focus sessions record deliberate work time. They are a separate module from habit timers. A habit timer measures a habit's duration target and writes a habit log; a focus session records a work block and may optionally reference a task, habit or personal goal for context.

### 6.1 `focus_sessions`

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | text PK | no | ULID | |
| `user_id` | text FK `users.id` | no | | cascade |
| `task_id` | text FK `tasks.id` | yes | | `onDelete: set null`; optional context |
| `habit_id` | text FK `habits.id` | yes | | `onDelete: set null`; optional context |
| `goal_id` | text FK `goals.id` | yes | | `onDelete: set null`; optional context |
| `status` | text enum | no | `running` | `running`, `paused`, `completed`, `cancelled` |
| `started_at` | timestamp_ms | no | now | |
| `ended_at` | timestamp_ms | yes | | set on complete/cancel |
| `planned_minutes` | integer | yes | | 1–480; user intention |
| `duration_seconds` | integer | yes | | frozen actual duration on completion |
| `interruptions` | integer | no | `0` | explicit pause count |
| `note` | text | yes | | max 2,000 |
| `source` | text enum | no | `manual` | `manual` or `timer` |
| `archived_at` | timestamp_ms | yes | | soft delete |
| `created_at` | timestamp_ms | no | now | |
| `updated_at` | timestamp_ms | no | now | |

Indexes: `(userId, startedAt)`, `(userId, status)`, `(userId, taskId)`, `(userId, archivedAt)`.

Checks: `ended_at IS NULL OR ended_at >= started_at`; `planned_minutes IS NULL OR planned_minutes BETWEEN 1 AND 480`; `duration_seconds IS NULL OR duration_seconds >= 0`; `interruptions >= 0`.

### 6.2 Focus rules

- At most one `running` or `paused` session per user. The DAL enforces this in a transaction and returns a conflict error; sessions never stack silently.
- `start` creates a running session; `pause` increments `interruptions`; `resume` returns to running; `complete` freezes `endedAt` and `durationSeconds`; `cancel` ends the session without counting it as completed work.
- Completing a focus session does **not** automatically write a habit log, even when `habitId` is set. The UI may offer an explicit “Also record this habit check-in” action, which uses the existing logs API and its own idempotency. This prevents duplicated timer/habit history.
- A focus session linked to a task does not complete the task automatically. The UI may offer “Complete task” after the session.
- Focus is reachable from Tasks, Planner and Overview (“Start focus”), plus the `/app/focus` route. It is not a primary nav item in the requested nine-item IA; it can join the Practice group later.
- Focus minutes are optional context for Activity, not a productivity formula input and never an aggregate score.

### 6.3 Focus interface

- **API:** `GET/POST /api/workspace/focus-sessions`, `PATCH /api/workspace/focus-sessions/[sessionId]` (`start`, `pause`, `resume`, `complete`, `cancel`), `DELETE` (archive).
- **DAL:** `focus-repository.ts` — list, get, start, transition, archive; ownership checks; one-active-session transaction.
- **Domain:** `domain/focus.ts` — timer transitions, duration calculation from timestamps, planned/actual comparison, validation.
- **Hooks:** `use-focus.ts` — active session, list, start/pause/resume/complete/cancel.
- **UI:** `src/app/app/focus/page.tsx`, `src/components/focus/focus-timer.tsx`, `focus-history.tsx`, `focus-start-dialog.tsx`.
- **Validation:** started/ended ordering, planned minutes bounds, one active session, linked ids owned by the user, note length.
- **Backup:** include focus sessions in the workspace backup as an optional section; no habit logs are synthesised on restore.
- **Phase:** design now, implement in Phase 2. Phase 1 only reserves the route/association points where needed.

---

## 7. Finance preferences

### 7.1 Preferred currency

New table `finance_preferences`:

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `user_id` | text PK FK `users.id` | no | | cascade |
| `currency` | text | no | `UGX` | ISO-4217-like 3–8 chars |
| `updated_at` | timestamp_ms | no | now | |

Rules:

- Existing `finance_accounts.currency` values are **never rewritten**.
- New accounts default to the preferred currency. Existing accounts keep their own currency.
- Reports aggregate only accounts whose currency equals the preferred/reporting currency. Accounts in other currencies are listed separately with an explicit warning; no implicit FX conversion occurs.
- Transaction amounts remain integer units in their account's currency. Historical accuracy is preserved.
- Multi-currency conversion, FX rates and a reporting-currency conversion ledger are deferred.

### 7.2 Payment methods

New table `finance_payment_methods`:

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `id` | text PK | no | ULID | |
| `user_id` | text FK `users.id` | no | | cascade |
| `name` | text | no | | 1–80, unique per user after trim |
| `kind` | text enum | no | | `cash`, `bank`, `mobile_money`, `card`, `other` |
| `position` | integer | no | `0` | |
| `is_active` | boolean | no | `true` | archive instead of delete when referenced |
| `created_at` | timestamp_ms | no | now | |
| `updated_at` | timestamp_ms | no | now | |

Add nullable `payment_method_id` to `finance_transactions` with `onDelete: "set null"` and an index `(userId, paymentMethodId)`.

Rules:

- Payment method (how money was paid) is distinct from account (where money was held).
- Existing transactions keep `payment_method_id = NULL` and display “Unspecified”. No backfill guesses a method.
- Import may map a recognised column; unrecognised values remain null and are reported in import issues.
- A method referenced by any transaction or recurring rule is deactivated, not deleted.

### 7.3 Custom categories

The existing `finance_categories` table already supports custom income/expense/savings categories and the finance resource API already supports CRUD. No schema change is required.

Decisions:

- Add management UI for add/rename/archive/reorder.
- Renaming a category does not touch transactions; they reference the id.
- Changing a category's `kind` is allowed only when it has no transactions, budgets or recurring rules. Otherwise the user creates a new category and archives the old one.
- Archive (`isActive=false`) is preferred when referenced. Hard delete only when unused.
- Do not replace the existing category labels with hardcoded constants in new UI; use the stored name first, then the legacy label fallback.

### 7.4 Subscription tracking

Reuse `finance_recurring_rules` as the source of truth. Add:

| Column | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| `is_subscription` | boolean | no | `false` | explicit user toggle |
| `merchant` | text | yes | | max 120; display name |
| `notes` | text | yes | | max 2,000 |

Index: `(userId, isSubscription, nextRunDate)`.

Rules:

- A subscription is an active recurring **expense** rule with `isSubscription=true`. Rent can be marked as a subscription if the user wants it in that view.
- The subscription view shows amount, cadence, next charge, account, category, merchant and active state.
- A normalised monthly equivalent (weekly × 52/12, monthly × 1, quarterly ÷ 3, yearly ÷ 12) is informational, not a ledger amount and not included in reports.
- Subscription tracking does **not** auto-post transactions. Existing recurring rules already surface upcoming items without posting; that behaviour continues. Recording a transaction remains an explicit user action.
- Cancelling a subscription deactivates the rule (`isActive=false`); it does not delete history.

### 7.5 Expense calendar

No new table. A read-only projection groups dated transactions by `occurredOn` for a month and adds active recurring rules whose `nextRunDate` falls in the month. Unknown-date transactions are reported separately as a count, matching the existing `undatedCount` convention. Day cells show income/expense totals; clicking a day opens the existing transaction list filtered to that date. No finance calculation is changed.

### 7.6 Available balance

Available balance is a derived finance read model, not a stored balance.

```text
availableBalance(asOfDate)
  = Σ currentBalance(account)
    where account.type ∈ {cash, bank, mobile_money}
    and the account belongs to the user
    after replaying every transaction with occurredOn <= asOfDate
```

Explicit treatment:

- **Transfers:** if both accounts are liquid, available balance is unchanged. A transfer to a savings/other account reduces available balance; a transfer from savings increases it.
- **Savings allocations:** an allocation with a destination account moves cash out of the source account (and therefore reduces available balance if the source is liquid). An allocation with only a goal id is an earmark and does not change any account balance, so it does not reduce available balance; the UI shows it separately as “earmarked in goals”. This prevents double subtraction.
- **Loans:** `loan_received` increases the liquid account and the liability; available balance rises while net worth is unchanged. `loan_repayment` reduces the liquid account and the liability. `interest` reduces the liquid account as a true expense. Principal repayment is not spending.
- **Account balances:** derived by replaying the ledger from opening balances, using the existing `deriveLedgerState`; no stored “available” field.
- **Savings/other accounts:** excluded from available balance; reported separately.
- **Net worth:** separately reported as all accounts minus outstanding debts. Available balance is not net worth.
- **Currency:** only accounts matching the reporting currency are summed. Others are listed separately.
- **Undated transactions:** excluded from dated balances and reported separately, matching existing finance semantics.
- **Safe-to-spend:** not claimed. Available liquid balance is not a promise that the money is uncommitted. A future “after upcoming bills” figure would need a separate derived rule and is deferred.

---

## 8. Module interface matrix (all modules)

This matrix is the implementation contract. Phase 1 modules are expanded in `PHASE_1_IMPLEMENTATION_MAP.md`; later modules use the same layering.

| Module | API | DAL | Domain | Hooks | UI / route |
| --- | --- | --- | --- | --- | --- |
| Tasks | `GET/POST /api/workspace/tasks`; `GET/PATCH/DELETE /api/workspace/tasks/[taskId]`; `GET/POST /api/workspace/task-recurrence-rules`; `GET/PATCH/DELETE /api/workspace/task-recurrence-rules/[ruleId]` | `task-repository.ts` | `domain/tasks.ts` | `use-tasks.ts` | `/app/tasks`, `/app/tasks/[taskId]`, `components/tasks/*` |
| Planner events | `GET/POST /api/workspace/events`; `GET/PATCH/DELETE /api/workspace/events/[eventId]` | `event-repository.ts` | `domain/planner.ts` | `use-planner.ts` | `/app/planner`, `components/planner/*` |
| Planner projection | `GET /api/workspace/planner` | `planner-repository.ts` (read-only) | `domain/planner.ts` | `use-planner.ts` | same |
| Overview | `GET /api/workspace/overview` | `overview-repository.ts` (read-only) | `domain/overview.ts` | `use-overview.ts` | `/app` |
| Journal | `GET/POST /api/workspace/journal`; `GET/PATCH/DELETE /api/workspace/journal/[entryId]`; `POST /api/workspace/journal/import-weekly-review` (preview/commit, later) | `journal-repository.ts` | `domain/journal.ts` | `use-journal.ts` | `/app/journal`, `/app/journal/[entryId]`, `components/journal/*` |
| Personal goals | `GET/POST /api/workspace/goals`; `GET/PATCH/DELETE /api/workspace/goals/[goalId]`; `POST/PATCH/DELETE /api/workspace/goals/[goalId]/milestones`; `POST/DELETE /api/workspace/goals/[goalId]/links`; `POST /api/workspace/goals/[goalId]/progress` | `goal-repository.ts` | `domain/goals.ts` | `use-goals.ts` | `/app/goals`, `/app/goals/[goalId]`, `components/goals/*` |
| Focus sessions | `GET/POST /api/workspace/focus-sessions`; `PATCH/DELETE /api/workspace/focus-sessions/[sessionId]` | `focus-repository.ts` | `domain/focus.ts` | `use-focus.ts` | `/app/focus`, `components/focus/*`; launch actions in Tasks/Planner/Overview |
| Insights / Activity | `GET /api/workspace/insights`; `GET /api/workspace/activity` | `insights-repository.ts` (read-only) | `domain/insights.ts` | `use-insights.ts` | `/app/insights`, `components/insights/*` |
| Finance preferences | `PATCH /api/workspace/finance/preferences`; `GET/POST/PATCH/DELETE /api/workspace/finance/payment-methods`; `GET /api/workspace/finance/summary`; `GET /api/workspace/finance/calendar` | extended `finance-repository.ts` | existing finance calculations + `domain/finance/calendar.ts` | extended `use-finance.ts` | `/app/finance/settings`, `/app/finance/subscriptions`, `/app/finance/calendar`, `/app/finance/transactions` |

Cross-module read models (`planner`, `overview`, `insights`) never write. Mutations always go through the owning module's repository/API.

### 8.1 Phase 2 API details

**Journal**

- `GET /api/workspace/journal?from=&to=&q=&tag=&mood=&pinned=&limit=&cursor=`
- `POST /api/workspace/journal` — create; `entryDate`, title?, body, mood?, tags?, promptKey?, promptText?, isPinned?
- `GET/PATCH/DELETE /api/workspace/journal/[entryId]` — `DELETE` archives by default; an explicit purge is a later decision.
- `POST /api/workspace/journal/import-weekly-review` — `{ preview: true }` returns candidates; commit requires `{ preview: false, selectedKeys }`; idempotent via `importKey`; never deletes local answers.

**Goals**

- `GET/POST /api/workspace/goals`
- `GET/PATCH/DELETE /api/workspace/goals/[goalId]` — `DELETE` archives; explicit purge later.
- `GET/POST /api/workspace/goals/[goalId]/milestones`; `PATCH/DELETE /api/workspace/goals/[goalId]/milestones/[milestoneId]`
- `POST/DELETE /api/workspace/goals/[goalId]/links` — body `{ kind: "task" | "habit", id, milestoneId? }`
- `POST /api/workspace/goals/[goalId]/progress` — manual numeric entry `{ value, note?, recordedAt? }`

**Focus**

- `GET /api/workspace/focus-sessions?from=&to=&status=`
- `POST /api/workspace/focus-sessions` — `{ taskId?, habitId?, goalId?, plannedMinutes?, source? }` starts a session
- `PATCH /api/workspace/focus-sessions/[sessionId]` — `{ action: "pause" | "resume" | "complete" | "cancel", note? }`
- `DELETE /api/workspace/focus-sessions/[sessionId]` — archive

**Insights / Activity**

- `GET /api/workspace/insights?from=&to=` — independent indicators with formula/source/missing-data metadata; no aggregate score.
- `GET /api/workspace/activity?limit=&cursor=` — chronological private activity (task completions, habit check-ins, journal days, milestones, transactions); no ranking.

**Finance preferences**

- `PATCH /api/workspace/finance/preferences` — `{ currency }`
- `GET/POST /api/workspace/finance/payment-methods`; `PATCH/DELETE /api/workspace/finance/payment-methods/[methodId]` — delete only if unused, otherwise deactivate.
- `GET /api/workspace/finance/summary?date=YYYY-MM-DD` — available liquid balance, month spending, upcoming subscriptions, currency; read-only.
- `GET /api/workspace/finance/calendar?month=YYYY-MM` — per-day income/expense totals, recurring due items, undated count; read-only.

### 8.2 Validation and ownership for every module

- Session-derived `userId`; strict schemas; ownership checks on every referenced id.
- All list queries are bounded and user-scoped.
- Read models return per-section `unavailable` rather than leaking or fabricating data.
- Soft delete is the default for user-created history; join rows may hard-delete.
- New modules never write habit logs, finance ledger rows or another module's records implicitly.

---

## 9. Derived read models (no tables)

### 9.1 Overview

`GET /api/workspace/overview?date=YYYY-MM-DD` composes, read-only:

- tasks due/scheduled today and overdue;
- habit scheduled/completed/partial counts and Daily Conquest from existing domain logic;
- planner items for today and the next 7 days;
- finance summary (available balance, spending, subscriptions) once the Phase 2 summary exists; until then the Overview links to Finance;
- active goals and verified progress (when implemented);
- today's journal entry/prompt (when implemented);
- due notification count.

It never writes. Each widget returns its own loading/empty/error state; one unavailable module must not break the whole page. Overview results are not persisted.

### 9.2 Activity and indicators

`src/domain/insights.ts` computes independently understandable indicators. There is no aggregate score and no score table.

| Indicator | Formula | Source | Missing data |
| --- | --- | --- | --- |
| Productivity | `completedPlanned / planned`, plus raw completed and overdue counts | top-level tasks with `scheduledOn` or `dueOn` in range | no planned tasks → unavailable |
| Habit consistency | `summarizeOpportunities` completion rate | existing schedules, exceptions, logs | no scheduled opportunities → unavailable |
| Financial management | net cash flow, savings rate, budget adherence, debt change, available balance as separate values | existing finance calculations | no income/budgets → per-metric unavailable |
| Personal development | verified goal progress, milestones completed/due, journal days | goals/milestones/journal | no goals/journal → unavailable |

No weighting, no overall score, no cross-domain ranking. See Decision F in `PHASE_0_PRODUCT_DECISIONS.md` for the recommendation.

---

## 10. Validation requirements

Centralise workspace-domain schemas in `src/domain/validation.ts` (the existing pattern) and finance schemas in `src/domain/finance/validation.ts`.

- Every object schema is `.strict()`; unknown keys are rejected.
- IDs: non-empty strings, max 128; ownership is checked in the DAL, not inferred from the payload.
- Titles: trim, 1–160. Notes/body: trim where appropriate, max lengths above. Journal body max 20,000.
- Dates: existing real-calendar-date refinement (`YYYY-MM-DD`).
- Minutes: integer 0–1439; end after start when both present.
- Timezones: existing `timezoneSchema` (`Intl.DateTimeFormat` validation).
- Tags: array max 12, each trimmed 1–32, lower-cased for comparison, de-duplicated.
- Status/priority/energy/mood/frequency: closed enums.
- Parent tasks: must belong to the user, must be top-level, cannot be self, max one level.
- Recurrence: `interval` 1–365; weekly requires at least one valid weekday or falls back to the start date's weekday; monthly day 1–31; `endsOn >= startsOn`; `maxOccurrences` 1–365.
- Events: `endDate >= startDate`; all-day means no minutes; timed single-day events only in Phase 1.
- Goals: target date not before start; manual numeric mode requires target; `direction` required only for numeric mode; linked tasks/habits must belong to the user.
- Journal: `entryDate` required; body required; mood optional; import key only accepted by the internal import path.
- Finance: existing integer-money, date-precision and transfer/savings refinements remain unchanged. Payment-method names unique per user after trim; currency 3–8 chars.
- Query params: bounded date ranges (max 366 days per planner/task range request), bounded pagination, escaped search input.

---

## 11. Migrations

### 11.1 Phase 1 (tasks + planner)

`drizzle/0018_phase1_tasks_planner.sql` (generated by `drizzle-kit generate`):

1. Create `task_recurrence_rules` (parent table).
2. Create `tasks` with self-FK and recurrence FK.
3. Create `task_events`.
4. Create `calendar_events`.
5. Add indexes and checks.

All statements are additive. No existing table is altered. No backfill is required or permitted.

### 11.2 Phase 2 (journal + goals + finance preferences)

- `0019_journal_entries.sql`
- `0020_goals.sql` (goals, milestones, link tables, progress entries)
- `0021_finance_preferences.sql` (preferences, payment methods, `finance_transactions.payment_method_id`, recurring subscription columns)

SQLite `ALTER TABLE … ADD COLUMN` is used for the finance additions; no table rebuild is required. Nullable columns and defaults preserve existing rows.

### 11.3 Rollback and recovery

Drizzle does not generate down migrations. The recovery strategy is:

1. Before any production migration, run the existing `corepack pnpm db:backup`.
2. Because all changes are additive, an application rollback can leave the new tables/columns in place; old code ignores them.
3. To fully undo before new data exists, drop the new tables/columns in dependency order. Because they contain only new data, this is safe only before users create records.
4. After users create records, restore from the pre-migration backup or a current logical export; never drop a populated table silently.
5. Migrations run as one deploy step before the new code. The new code must not be deployed if the migration fails.

### 11.4 Journal continue-path

The existing `weekly_reviews` table and `localStorage` journal are untouched by every migration above. No migration reads, rewrites or deletes browser data. The optional import tool writes new `journal_entries` rows and leaves the source answers in place.

---

## 12. Backup and restore compatibility

### 12.1 Workspace backup

Current format: `project365-workspace`, version `2`. Phase 1 adds a version `3` while accepting versions `1`, `2` and `3`.

New optional sections:

```ts
tasks?: WorkspaceTask[]
taskRecurrenceRules?: WorkspaceTaskRecurrenceRule[]
calendarEvents?: WorkspaceCalendarEvent[]
journalEntries?: WorkspaceJournalEntry[]   // later phase
goals?: WorkspaceGoal[]                    // later phase
```

Rules:

- New exports always include the implemented arrays. Older exports omit them.
- The schema uses `.optional()` without a default, so “absent” is distinguishable from “empty”.
- On restore, a section that is absent is **not touched**. This is the critical compatibility rule: restoring a v2 backup must not delete tasks/journal/goals created after that backup.
- A section that is present and valid replaces that module's rows transactionally.
- Restore order respects foreign keys: goals → milestones → task links; recurrence rules → tasks; events; journal.
- `tasks.parentTaskId` and `taskRecurrenceRules` references are remapped through id maps, matching the existing habit/schedule restore pattern.
- Backup integrity validates duplicate ids, unknown parent/rule ids, date order, minute ranges and link ownership.
- Journal entries are private and never part of a share grant or partner report.
- The device-only weekly journal is not included in the workspace backup. It remains browser-local. A separate explicit import is the only bridge.

### 12.2 Finance backup

Extend the existing finance backup with optional `preferences`, `paymentMethods` and the new recurring-rule fields. Existing backups without them restore with defaults (`UGX`, no payment methods, subscriptions off). No ledger amount or date is rewritten.

---

## 13. Explicit non-changes

- No changes to `habits`, `habit_schedule_versions`, `habit_schedule_exceptions`, `habit_logs` or reminder semantics.
- No changes to `weekly_reviews` or the device-only local journal.
- No changes to `finance_transactions.amount`, `finance_accounts.openingBalance/currentBalance`, `finance_goals`, `finance_debts` or any finance calculation.
- No planner item table, no habit projection table, no task-habit mirror table, no score table.
- No new state-management library, no new UI framework, no calendar framework, no iCal/RRULE dependency in Phase 1.
- No automatic migration of browser journal data, no automatic conversion of habits to tasks, and no automatic creation of tasks from finance recurring rules.

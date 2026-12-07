# Phase 1 Browser QA Report (Daymark)

**Date:** 2026-12-07  
**Scope:** Phase 1 final browser QA (Tasks, Recurrence, Planner, Overview, Navigation/Responsive, Backup/Restore, Auth/Security)  
**Mode:** Read-only QA pass (no application code modified during QA).  
**Environment:** Local dev server (`next dev`) on `http://localhost:3110` using a disposable temp DB (`/tmp/daymark-qa.db`, migrated with current drizzle migrations). No production DB migration/backfill/deploy performed. No production user data used.

## Evidence / artifacts
- Screenshots (full set): `/tmp/daymark-qa-shots/` (key files referenced per finding below)
- Issue/key screenshots copied into repo for handoff: `PHASE_1_BROWSER_QA_SCREENSHOTS/`
- Automated/assisted QA scripts (disposable): `/tmp/daymark_qa.py` (partial, timed out), `/tmp/daymark_qa2.py`
- Exported backup sample (disposable): `/tmp/daymark-qa-backup-v3.json`
- Legacy backup sample (disposable): `/tmp/daymark-qa-backup-legacy.json`
- Dev server log: `/tmp/daymark-qa-dev.log`

## Summary
- **Overall:** Core Phase 1 MVP flows work in browser/API smoke QA on a disposable workspace (task CRUD + subtasks + activity, recurrence generation, planner views/event creation/reschedule, overview, nav, backup/restore, auth/cross-user isolation).
- **Blocking/Critical issues:** None found in tested flows.
- **Issues found:** 2 Medium, 2 Low (plus known MVP limitations observed).

## Severity legend
- **Critical:** data loss/security break/blocker with no workaround.
- **High:** major broken flow or security/ownership failure.
- **Medium:** incorrect/unsafe behavior or broken sub-flow with workaround.
- **Low:** minor UX/quality issue or environment/config caveat.

## Findings (reproducible)

### F1 — Weekly recurrence rule accepts empty weekdays (validation gap)
- **Severity:** Medium
- **Area:** Recurring tasks / API validation
- **Repro steps:**
  1. Authenticate as a normal user.
  2. `POST /api/workspace/task-recurrence-rules` with JSON: `{"title":"Bad rule","frequency":"weekly","interval":1,"weekdays":[],"startsOn":"2026-12-07"}`.
  3. List tasks for the rule / list all tasks.
- **Expected:** Request rejected with 400 validation error (weekly recurrence should require at least one weekday) or a clearly defined safe default.
- **Actual:** API returned **201** and created the rule (`weekdays=[]`, active). The system generated **53** weekly occurrences (2026-12-07 through 2027-12-06, 7-day spacing based on start date). This creates nonsensical bulk data from invalid input.
- **Evidence:** API response captured during QA (`CREATE bad weekly => 201`), DB/API inspection showed `count 53`, first/last occurrences `2026-12-07 ... 2027-12-06`.
- **Notes:** Monthly and daily creation worked as expected in QA; weekly with explicit weekdays also worked (8 occurrences for Mon/Thu 2026-12-07..2026-12-31).

### F2 — Calendar event has no visible edit/delete affordance in Planner UI
- **Severity:** Medium
- **Area:** Planner / calendar events UI
- **Repro steps:**
  1. Open Planner day view (`/app/planner?view=day&date=2026-12-07`).
  2. Click “Add event”, create an event (e.g. “QA Meeting”, 09:00–10:00). Event appears.
  3. Look for an Edit/Delete control on the event card; click the event title.
- **Expected:** User can edit (and/or archive/delete) an existing calendar event from the planner UI.
- **Actual:** No visible Edit/Delete button for the event card; clicking the event title did not open an edit dialog. DOM inspection showed only nav/move/add-event buttons. Event could only be managed via API.
- **Evidence:** Screenshots `52b-planner-day.png`, `53-event-form.png`, `54-event-created.png`, `79-planner-day-with-event.png`, `79b-event-click.png`.
- **Impact:** Event editing is not usable from UI (create works; API PATCH exists).

### F3 — Task create dialog allows empty-title submit (client-side validation missing)
- **Severity:** Low
- **Area:** Tasks UI validation
- **Repro steps:**
  1. Open `/app/tasks` and click “Add task”.
  2. Leave title empty and click “Create task”.
- **Expected:** Client-side required validation blocks submit with clear inline message (or disabled submit).
- **Actual:** Form submitted; browser did not block (`title` input not marked required/invalid by DOM check: `required=false, valid=true, value=''`). Server correctly rejected with 400 `Title is required.` (API validation works). UI relies on server/error handling rather than preventing bad submit.
- **Evidence:** Screenshots `77-invalid-empty-title.png`; DOM validity check during QA; API validation check returned `400 {"error":{"code":"VALIDATION_ERROR","message":"Title is required."}}`.

### F4 — Cron auth not enforced in local QA run because `CRON_SECRET` was not loaded into server env (config caveat)
- **Severity:** Low
- **Area:** Cron/security config (environment)
- **Repro steps (local QA env):**
  1. Start dev server with env overrides (as used for disposable DB QA) where `CRON_SECRET` was not present in the running process.
  2. Call `GET /api/cron/recurrence` with no Authorization header and with a wrong bearer token.
- **Expected (per code/spec):** With secret configured, missing/wrong bearer should return 401; in production missing secret should return 503.
- **Actual (local QA env):** Endpoint returned 200 (`{"ok":true,...}`) for no-auth and wrong-auth requests because no secret was active in the running server process. When tested against the code logic, this matches the non-production “no secret set => allow” path; however it is easy to misconfigure.
- **Evidence:** `/api/cron/recurrence` returned 200 with no/wrong auth in local QA run; code review confirms enforcement when `CRON_SECRET` is present and production misconfig returns 503.
- **Deployment prerequisite:** Ensure `CRON_SECRET` is set in production/preview runtime env and verify 401/503 behavior.

## Passed / failed scenarios

### 1. Task management
| Scenario | Result | Notes / evidence |
|---|---|---|
| Create task (title/notes/due/scheduled/tags) | PASS | `31-task-dialog.png`, `32-task-created.png` |
| Edit task | PASS | `33-task-edited.png` (“Buy groceries and fruit”) |
| Complete task | PASS | `34-task-completed.png` |
| Reopen task | PASS | Reopen action executed in QA flow (post-complete) |
| Archive task | PASS (API/state verified) | Archive action executed; task not shown in default active list flow; task remained accessible by status filter/API |
| Subtasks create | PASS | `37-task-detail.png`, `38-subtasks.png` |
| Subtask progress/completion | PASS | `39-subtask-progress.png`; API shows 1 completed / 1 pending |
| Task activity history | PASS | API events for task: created, edited, status_changed, rescheduled (`79d` attempt timed out on dev compile; API evidence captured) |
| Invalid input (empty title) | PASS (server) / FAIL (client UX) | Server 400; no client-side required block (F3) |
| Invalid input (end before start) | PASS | UI showed validation/error state (`78-invalid-time-range.png`) and API rejects bad time range |
| Empty/no-match state | PASS | `76-empty-search.png` (“No tasks match” observed) |

### 2. Recurring tasks
| Scenario | Result | Notes / evidence |
|---|---|---|
| Create daily recurrence rule | PASS | 4 occurrences created for 2026-12-07..2026-12-10 (`40-recurrence-form.png`, `41-recurrence-created.png`) |
| Create weekly recurrence rule (explicit weekdays) | PASS | Mon/Thu rule created 8 occurrences in range |
| Create monthly recurrence rule | PASS | 3 occurrences created (2026-12-15, 2027-01-15, 2027-02-15) |
| Generated dates/occurrence visibility | PASS | Visible in planner/tasks and confirmed via API |
| Recurring tasks do not duplicate (idempotent) | PASS | `/api/cron/recurrence` run returned `tasksCreated:0` on repeat; rule creation produced expected counts |
| Rule management endpoints (separately from UI) | PASS (PATCH/DELETE) / NOTE | PATCH updated rule; DELETE ended rule (inactive, `endsOn=2026-12-06`). No `/end` subroute; end is via DELETE on rule resource (test script initially used wrong path). |
| Completed/edited occurrences preserved on rule changes | PASS (code+prior WP9 tests) / NOT FULLY REPRODUCED IN BROWSER | Existing WP9 repo tests cover preservation; browser QA did not execute a full rule-edit mutation scenario against completed/edited generated occurrences (only end/update smoke). |
| Weekly empty-weekdays validation | FAIL | Accepted invalid rule and generated 53 tasks (F1) |

### 3. Planner
| Scenario | Result | Notes / evidence |
|---|---|---|
| Month/week/day views | PASS | `50-planner-week.png`, `51-planner-month.png`, `52-planner-day.png`, `79h-month-populated.png`, `79g-week-overlap.png` |
| Navigate between dates/views via controls | PASS | URL/state changed (`view=month/day/week` observed) |
| Task placement on planner | PASS | Daily standup / Parent task visible on planner views |
| Create calendar event | PASS | `53-event-form.png`, `54-event-created.png` |
| Edit calendar event (UI) | FAIL | No visible edit affordance; click did not open editor (F2) |
| Edit calendar event (API capability) | PASS (API exists) | PATCH endpoint present; not used to mutate UI beyond create in QA |
| Reschedule task via planner | PASS (prompt-based) | Move prompt accepted `2026-12-08`; task rescheduled (`57-task-rescheduled.png`, API event shows rescheduled) |
| Habit projections read-only | PASS (observed) | No habit-completion controls in planner; habit items shown as projections/read-only UI |
| Overlapping events | PASS | Overlapping event created and both visible (`79c-overlap-events.png`) |
| Different screen sizes | PASS (smoke) | Mobile viewport screenshots captured (see Navigation section) |

### 4. Overview
| Scenario | Result | Notes / evidence |
|---|---|---|
| Overview loads | PASS | `20-overview-empty.png`, `60-overview-populated.png` |
| Today/overdue/task sections visible | PASS | “Today”, “Tasks” sections visible |
| Habit progress visible | PASS | Habits widget visible |
| Timeline ordering/section visible | PASS | Timeline widget visible (populated state) |
| Empty states | PASS | Empty overview captured (`20-overview-empty.png`) |
| Loading/unavailable states | NOT FORCED | Not reproduced in browser (would require fault injection); code paths exist |
| Navigation links to Analytics/Finance | PASS | Links present on overview (`60-overview-populated.png`) |

### 5. Navigation and responsive design
| Scenario | Result | Notes / evidence |
|---|---|---|
| Desktop nav (Overview/Tasks/Planner/Habits etc.) | PASS | `75-nav-desktop-tasks-active.png` |
| Mobile Overview | PASS | `71-mobile-overview.png` |
| Mobile Tasks | PASS | `72-mobile-tasks.png` |
| Mobile Planner day/week | PASS | `73-mobile-planner-day.png`, `73b-mobile-planner-week.png` |
| Mobile nav/bottom layout | PASS (with crowding caveat) | `74-mobile-nav-bottom.png` (flat nav; no “More” sheet) |
| Clipping/scrolling/touch targets sanity | PASS (smoke) | No obvious blocking clipping in captured views; no full accessibility audit |

### 6. Backup and restore (disposable workspace only)
| Scenario | Result | Notes / evidence |
|---|---|---|
| Export v3 backup | PASS | `GET /api/workspace/export?format=json` returned v3 backup (`format=project365-workspace`, `version=3`) |
| Inspect backup structure | PASS | Contains `taskRecurrenceRules`, `tasks`, `taskEvents`, `calendarEvents` with expected keys; sample saved to `/tmp/daymark-qa-backup-v3.json` |
| Restore into clean test workspace | PASS | Restored into new user; tasks/rules/events restored (77 tasks, 6 rules, 1 calendar event) |
| Relationships/IDs/ownership/history preserved | PASS | IDs remapped (0 overlap), parent/child relationship preserved, task event history preserved (`Buy groceries and fruit` had 4 events incl. reschedule) |
| Older backup missing task sections does not delete existing task data | PASS | v2-style backup without task sections restored into user with preexisting task; preexisting task remained |
| Malformed/incomplete backup rejected; no partial restore | PASS | Bad recurrence reference rejected with 400; existing data survived |
| Destructive restore on production data | NOT PERFORMED (intentional) | Disposable temp DB/users only |

### 7. Authentication and security
| Scenario | Result | Notes / evidence |
|---|---|---|
| Unauthenticated API access blocked | PASS | `/api/workspace/tasks`, `/overview`, `/planner`, `/events` (GET) and task create POST returned 401 unauthenticated |
| Unauthenticated page access redirects | PASS | `/app/tasks` redirected unauthenticated (`307` to login flow; `79f` capture attempt recorded redirect URL) |
| Cross-user task/event/rule access blocked | PASS | Other user GET/PATCH/DELETE task, PATCH event, PATCH/DELETE rule returned 404 (no cross-user access) |
| API validation/error responses | PASS (most cases) | Empty title 400; invalid time range 400; invalid backup rejected 400; oversized planner/event range rejected 400 |
| Cron auth enforcement in production config | NOT FULLY VERIFIED IN LOCAL RUN | Code enforces secret when configured / 503 in prod when missing; local run had no active secret in server env (F4) |

## Known UI limitations observed (not regressions introduced by QA)
- Planner task reschedule uses `window.prompt` (no drag/drop reschedule). (`57-task-rescheduled.png`)
- Mobile nav is flat/crowded (no “More” sheet).
- Overview month summary is link-based (not embedded compact chart).
- No recurrence-rule management UI (API only; tested separately).
- No task “start”/status picker beyond available actions.
- No offline task writes / task reminders.

## QA constraints / notes
- No application code was modified during this QA pass.
- No production data was used for destructive restore testing; all backup/restore tests used disposable local users/workspaces in `/tmp/daymark-qa.db`.
- Some browser captures for task-detail/settings were affected by dev-server compile latency; where UI capture timed out, API evidence was used and noted.
- I did not push, deploy, migrate production, or begin Phase 2.

## Recommendation before production approval
1. Fix F1 (reject weekly rules with empty weekdays) and add/confirm validation tests.
2. Fix F2 (add planner event edit/archive affordance) or explicitly defer with product sign-off.
3. Consider F3 (client-side required validation/disabled submit for empty task title).
4. Verify `CRON_SECRET` is configured in real deployment env and cron auth returns 401/503 as expected.
5. Run a quick browser sanity pass after any fixes.

# Phase 1 QA Remediation Report (Daymark)

**Date:** 2026-12-07  
**Scope:** Focused remediation for Phase 1 QA findings F1–F4 (no Phase 2 work).  
**Guardrails respected:** No production DB migration/backfill/deploy. No push. No unrelated refactoring. Existing habit/finance functionality preserved.

## Files changed (this remediation)

Code/test fixes:
- `src/domain/validation.ts` — F1: weekly recurrence create schema now requires at least one weekday; update schema rejects weekly frequency with empty weekdays.
- `src/domain/tasks.ts` — F1: weekly occurrence generation now returns `[]` when weekdays are empty (defense-in-depth; prevents invalid generation).
- `src/server/dal/task-repository.ts` — F1: repo create/update rejects weekly rules with empty weekdays (defense-in-depth).
- `src/app/app/tasks/tasks-client.tsx` — F1/F3: weekly recurrence submit blocked unless a valid weekday is selected; empty/blank weekday tokens no longer parsed as Sunday (`0`); task title marked required (`required`/`aria-required`) and submit disabled when title is empty.
- `src/app/app/planner/planner-client.tsx` — F2: planner event cards now open an edit dialog (click title or Edit). Supports editing title, start/end date, all-day toggle, start/end time, location, description. Delete action added with explicit confirmation. Planner queries refresh after create/update/archive via existing hooks.
- `src/domain/planner.ts` — F2 support: planner event projection includes `startDate`, `description`, `location` so edit dialog prefill is accurate for real event data.
- `src/domain/__tests__/tasks.test.ts` — F1 regression tests (schema rejects empty weekdays; weekly accepts valid weekdays; generation returns no occurrences for empty weekdays).
- `src/server/dal/__tests__/task-repository.test.ts` — F1 regression test (repo rejects weekly rule creation with empty weekdays).

QA/report artifacts:
- `PHASE_1_QA_REMEDIATION_REPORT.md` (this report)
- `PHASE_1_QA_REMEDIATION_SCREENSHOTS/` (remediation evidence screenshots)

*Note:* Working tree also contains prior uncommitted WP9 hardening files from earlier phase (`feature.md`, `src/domain/backup.ts`, `src/domain/__tests__/backup.test.ts`, `src/server/dal/workspace-repository.ts`, `src/server/dal/__tests__/backup-phase1.test.ts`, plus `PHASE_1_BROWSER_QA_REPORT.md`/screenshots). No push/commit was made.

## Findings fixed

### F1 — Weekly recurrence validation (Medium) — FIXED
- **Root cause:** Schema allowed weekly rules with `weekdays=[]` (comment said “allowed”), domain generation fell back to start-date weekday, and UI parsed blank weekday input as `0` (Sunday) due to `Number('') === 0`.
- **Fix:** Enforced in API schema (`createTaskRecurrenceRuleSchema` / `updateTaskRecurrenceRuleSchema`), domain generation (returns `[]` for weekly+empty weekdays), and repository create/update (throws `ValidationError`). UI now requires at least one valid weekday, ignores blank tokens, and disables recurring submit until valid.
- **Regression tests added:** domain schema + generation tests; repository create-rule rejection test.
- **Invalid existing records inspection (no user data modified):** Inspected disposable QA DB (`/tmp/daymark-qa.db`, local temp only). Found 1 invalid weekly rule created during QA: `"Bad rule"` (`weekdays=[]`, active, 53 generated occurrences). No production DB was inspected/modified. **No automatic data modification performed.** If production contains similar legacy records, handle via a reviewed manual/admin cleanup script after approval (not executed).

### F2 — Calendar event management (Medium) — FIXED
- **Fix:** Added planner event edit interaction (event title click + explicit Edit button). Edit dialog prefilled with event fields (title, start/end date, all-day, start/end time, location, description). Save updates via existing PATCH API; delete archives via existing DELETE API with explicit `window.confirm` confirmation. Existing ownership/auth checks remain in API/repo. Planner/overview/events queries invalidated after mutations.
- **Note:** Calendar events have no `kind` field in the current data model/schema; editable fields implemented are the real event fields (title, dates, times, all-day, location, description). 
- **Desktop/mobile QA:** Verified on desktop and mobile viewport (screenshots included).

### F3 — Empty task title validation (Low) — FIXED
- **Fix:** Task title input marked `required`/`aria-required`; Create/Save submit disabled when title is empty/whitespace. Existing server-side validation preserved.

### F4 — Cron authentication verification — VERIFIED (no app-code bug found)
- **Code behavior (verified by review + existing tests):**
  - If `CRON_SECRET` is configured: request must include `Authorization: Bearer <CRON_SECRET>`; wrong/missing secret returns 401.
  - If `CRON_SECRET` is missing and `NODE_ENV=production`: returns 503 (`MISCONFIGURED`).
  - If `CRON_SECRET` is missing and not production: route allows execution (local/dev convenience path) — this explains the QA local observation when secret was not loaded into the running server process.
- **Existing automated coverage:** `src/server/dal/__tests__/task-repository.test.ts` includes cron route auth/idempotency tests (bad secret rejected when configured; authorized succeeds; retry-safe/idempotent).
- **Deployment config to verify (no secrets exposed):**
  - Vercel cron schedule: `vercel.json` includes `/api/cron/recurrence` at `0 2 * * *` (and existing push sweep).
  - Ensure `CRON_SECRET` is set in production/preview environment variables.
  - Ensure Vercel Cron invokes with matching `Authorization: Bearer <CRON_SECRET>`.
  - Post-deploy smoke: wrong secret => 401; missing secret in prod config => 503; correct secret => 200 JSON `{ok:true,...}`.

## Verification

### Tests / checks run
- `corepack pnpm exec vitest run src/domain/__tests__/tasks.test.ts src/server/dal/__tests__/task-repository.test.ts --maxWorkers=1 --testTimeout=20000` — PASS (2 files, 34 tests)
- `corepack pnpm typecheck` — PASS
- `corepack pnpm feature:check` — PASS
- `corepack pnpm test -- --maxWorkers=1 --testTimeout=20000` — PASS (41 files, 273 tests)
- `corepack pnpm build` — PASS

### Browser QA rerun (F1–F3, disposable temp DB)
Environment: local dev server on `http://localhost:3111`, disposable DB `/tmp/daymark-qa-remediation.db` (migrated), no production data.

| Finding | QA result | Evidence |
|---|---|---|
| F1 weekly empty weekdays blocked | PASS | `F1b-weekly-empty-disabled.png`, `F1c-weekly-blank-tokens-disabled.png` (submit disabled for empty/blank tokens), `F1-weekly-with-weekdays-enabled.png`, `F1-weekly-created.png` |
| F2 event create/edit/delete | PASS | `F2-event-create-form.png`, `F2-event-created.png`, `F2-event-edit-dialog.png` (prefilled), `F2-event-edit-changed.png`, `F2c-updated.png`, `F2e-edit-v2.png`, `F2d-deleted.png` (confirm dialog accepted, event removed) |
| F2 mobile interaction | PASS (smoke) | `F2-mobile-event-created.png`, `F2-mobile-event-edit-dialog.png` |
| F3 empty title blocked | PASS | `F3-empty-title-blocked.png`, `F3-mobile-empty-title-blocked.png` (required + submit disabled) |

API/log evidence (disposable run): event PATCH returned 200 and updated record confirmed via API (`Remediation Event Updated`, time/location/description updated); DELETE returned 200 and event archived.

## Remaining limitations / notes
- Calendar event model has no `kind` field (prompt mentioned “kind”; no such field exists). Edit supports actual event fields.
- Planner reschedule remains prompt-based (known MVP limitation; not in scope).
- Mobile nav remains flat/crowded (known limitation).
- No automated browser E2E added; QA was manual/scripted via Playwright against disposable local DB.
- During remediation QA, an extra parse-edge case was found and fixed: blank weekday tokens were parsed as Sunday (`0`) by the old parser; fixed and re-tested.
- Invalid QA-created weekly rule exists only in disposable `/tmp/daymark-qa.db`; no production data changed.

## Stop point
Remediation complete. No push, no deploy, no production migration/backfill, no Phase 2 work started. Awaiting approval.

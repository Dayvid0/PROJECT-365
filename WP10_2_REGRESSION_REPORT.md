# WP10.2 — Regression report

**Release disposition: FAIL — hold broader release.** The measured production behavior passed H-01 through H-03; H-04 still needs the physical soft-keyboard run described in [Browser QA](WP10_2_BROWSER_QA_REPORT.md#real-device-replay-required). A passing suite cannot substitute for that run.

## Checks against the baseline

The baseline is the WP10 working tree at `b4edcfc`, not a reset to bare `HEAD`. Vitest counts use the exact settings from [WP10's recorded run](WP10_IMPLEMENTATION_REPORT.md#5-verification); the lint comparison uses the wider WP10.2 intake scope, not the narrower lint run in that report.

| Check | WP10 baseline | WP10.2 result |
| --- | --- | --- |
| `corepack pnpm typecheck` | Pass | **Pass** (`tsc --noEmit`). |
| `corepack pnpm exec vitest run --maxWorkers=1 --testTimeout=20000` | 43 files / 284 tests passed | **Pass** — 47 files / 293 tests. |
| `corepack pnpm exec vitest run` | Not recorded at these settings | **Pass on isolated rerun** — 47 files / 293 tests. Earlier runs hit default timeouts; see below. |
| `corepack pnpm build` | Pass | **Pass** — fresh production build `F8KTSdjTJkw4MKBLFcdGJ` in a separate directory. All 153 route manifest entries matched the baseline. |
| `corepack pnpm feature:check` | Pass | **Pass** — `feature.md` reflects the four changes and the release gate. |
| Targeted `corepack pnpm exec eslint` | 6 errors, 2 warnings at WP10.2 intake | **Existing findings only** — same 6 errors and 2 warnings in the final 46-file scope. Nonzero exit. |
| `git diff --check` | — | **Pass** — no whitespace errors in the tracked patch. |

### Defect coverage

| Gate | Added or updated regression |
| --- | --- |
| H-01 | [Journal interaction tests](src/app/app/journal/journal.test.tsx) cover clean saved entries, four independent dirty fields, New/Close, cancelled transitions, a failed save with retained editor and history filters, and retry/save-and-switch. Production replay separately covers browser traversal, reload, service-worker privacy, explicit deletion, and mobile History. |
| H-02 | [Dense Planner component test](src/app/app/planner/planner.test.tsx) checks a visible commitment and an uncapped, date-specific list, including focus return. Production replay covers desktop and phone-size layouts, the later covered date, edit persistence, keyboard and touch, and timed overlap/short-event behavior. |
| H-03 | [Money format](src/domain/finance/format.test.ts) checks whole reporting-currency units. [Repository integration](src/server/dal/__tests__/finance-repository.test.ts) compares a ledger-derived lifetime balance to both consumers, with obligation exclusions, no accounts, foreign-only accounts, true zero, and unsafe cross-currency withholding. [Insights coverage](src/server/dal/__tests__/focus-insights.test.ts) still checks independent indicators and empty/partial data. |
| H-04 | [Goals interaction test](src/app/app/goals/goals.test.tsx) covers invalid input, asynchronous failure, retention, and focus return. The [loopback Playwright resize regression](scripts/qa/wp10-2-goals-viewport.py) failed against the previous candidate and passed at both phone widths on the final build. It does not open a real keyboard. |

The unchanged production build reproduced all four original defects before edits: Journal replaced draft text, Planner hid **Launch week** behind inert overflow, Finance showed UGX 7,000 / USD $7,000.00, and the 320px Goals submit failed hit testing. Targeted regressions also caught the old Journal/Planner/Goals behavior and the prior Finance summary semantics. The final matched suite passed all nine added cases.

## Workflow preservation

These are sampled browser outcomes on the final build with isolated fixtures, not exhaustive re-certification of all WP10 features.

| Workflow | Reverified |
| --- | --- |
| Overview, Tasks, Focus | Timed work and the collapsed habit summary remained. **Add task** still routes to Tasks; creating a task and completing/reopening it from Overview worked. Desktop Plan exposed Tasks/Planner/Focus. Planner's task details kept Open task, completion/reopen and Move; changing a date preserved 08:00–08:30. The named Focus handoff ran through start, pause, resume and complete, and the task stayed pending. The existing weekly input created exactly Wednesday and Friday occurrences with the specified times. |
| Planner | Calendar create, rejected end-time edit, corrected save and cancel/confirm archive of a fresh fixture event. A touch drag on the short event dialog exposed Save and the PATCH succeeded. Existing overlap lanes, date URL state and compact mobile agenda remained. |
| Today and Habits | Mobile emulated touch **Brush twice** check-in updated the same dialog and row; readback confirmed **Done** and the note. Focus returned. Previous day/Today date controls worked. A daily reflection was saved, reloaded and found in history. Habits create, name search, category no-match, rename, archive and restore passed. |
| Goals | **Mark done** advanced the next milestone and persisted. Progress and its history note updated to 72%; adding a relation to an existing owned habit persisted by ID. The non-clickable link label remains WP10.3 scope. See [H-04](WP10_2_BROWSER_QA_REPORT.md#h-04--goals) for form writes and dismissals. |
| Journal, Analytics, Insights | Journal filtering, saved work and explicit delete preserved. The weekly Analytics note announced that it was saved on-device and did not upload. Journal rejected import for that week, while two imports of the older synced fixture produced one entry. Insights kept four independent sections and no aggregate score. |
| Cold Overview load | Held the GET on both empty and dense fixtures. Two visual placeholders and **Add task** remained visible; no stale finance number appeared. Releasing the request showed the correct Finance state for each fixture. Loading had no busy or live marker in `main`, still part of M-10. |
| Layout and navigation | Eight core routes displayed their first actions in a dense desktop and empty 390px workspace, with empty prompts where appropriate and no document horizontal overflow. **More** opened with focus on Close, trapped focus and made the background inert; Escape restored focus and a touch-emulated Journal selection closed the sheet. |
| Auth, privacy and ownership | Logged-out private reads returned 401 and Journal redirected to login. A second tenant saw its own empty lists and could not read the other fixture's Journal, Goals, event or task IDs (404); an old workspace scope on check-ins returned 403. Journal draft runtime storage, offline failure and cross-account checks are in [H-01](WP10_2_BROWSER_QA_REPORT.md#h-01--journal). No auth rules or routes were changed. |

## Remaining diagnostics

- **Vitest default timeout:** an initial default run hit a 5-second timeout in the unchanged habit workbook import case; an earlier run with two workers hit the same timeout in an unchanged Grid occurrence-edit case. Neither showed an assertion mismatch. Both passed under the WP10 settings and on a default-settings rerun with a disposable database. The initial timeouts are not erased by the passing runs.
- **Targeted ESLint:** four `react-hooks/set-state-in-effect` errors (two each in Focus and `app-shell.tsx`), two `@typescript-eslint/no-explicit-any` errors in the Finance repository, and two unused-symbol warnings (`Images` in the shell and `summarizeOpportunities` in the Planner domain). Same path/rule diagnostics as intake; kept out of scope.
- **Overview hydration:** the first render smoke pass at 390px logged one `Minified React error #418` on `/app`; the page rendered and later actions worked. The matched replay at 390px reproduced the same text hydration error on **both** production builds with browser timezone `Pacific/Honolulu`: initial HTML used **Good afternoon**, the client **Good morning**. The UTC and server-timezone replays that stayed in the same greeting window showed no error. The original UTC run's specific mismatch was not isolated. The controlled reproduction establishes a pre-existing greeting mismatch, not a Finance regression or a clean-console result. No unrelated edit was made.
- **Known limits:** existing M/L findings remain covered by the [WP10.3 plan](WP10_3_SECONDARY_REMEDIATION_PLAN.md), including the Planner hour-guide drift, current Plan navigation, and wider nonvisual loading/action feedback. Browser sampling did not cover every habit type, recurrence pattern, Finance workflow, device, or accessibility setting.

## Retained evidence

- [Before/after screenshots and observations](WP10_2_BROWSER_QA_REPORT.md#before-and-after-evidence). The 20 candidate captures are in `WP10_2_QA_SCREENSHOTS/`; the baseline originals remain in `WP10_1_QA_SCREENSHOTS/`.
- Local evidence under `/tmp/opencode/daymark-wp102/` includes `baseline-replay.log`, `final-build.log`, both passing Vitest runs, the baseline/final ESLint results, `overview-hydration.log`, the final browser replays, and `final-preservation.log`. Only the two QA listeners were stopped. Scratch builds, credentials, sessions, and working databases were removed after evidence was retained.
- `local.db` matched its intake SHA-256 (`80f0ca7a79fcf6735ed7d47db5ef5d485d90220f3517049f24dcff045b939868`). The Git index still matched `HEAD` with no staged changes, as at intake. The prior WP10 patch paths were all retained. All 132 fingerprinted earlier reports and screenshot files were unchanged; the only intake files with content changes were the eight touched for WP10.2. No commit, push, deployment, production migration, or change to a real user's records.

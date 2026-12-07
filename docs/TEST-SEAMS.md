# Test seams

These are the public boundaries this repo tests. Tests observe behaviour at these seams and never reach into implementation details.

| Seam | Public interface | What it specifies |
| --- | --- | --- |
| Calculation seam | `src/domain/calculations.ts` exports | Completion/daily/weekly/monthly rates, streaks, monthly snapshot construction, month grid, log de-duplication. |
| Habit rollover seam | `planScheduleCarryover` and workspace repository reads | Only active habits whose latest schedule ended in the preceding account-local month continue. Continuations begin on the first eligible visit, preserve the cadence anchor, and refresh affected snapshots without changing past schedules. |
| Finance calculation seam | `src/domain/finance/calculations.ts` exports | Month pages distinguish replayed liquid cash, savings, all-account assets, loans, and net worth from declared account opening balances; declared values are never derived from records. Verified by `corepack pnpm exec vitest run src/domain/__tests__/finance.test.ts`. |
| Finance workbook seam | Workbook preview, import commit, and private export | Complete dates stay exact; missing or invalid dates stay unknown. Commit skips preview errors without dropping valid or undated rows. Verified through the parser and repository tests and a browser walkthrough. |
| Input-validation seam | `src/domain/validation.ts` Zod schemas | Only well-formed months, dates, statuses, categories, colours, and profile patches cross the HTTP boundary. |
| Export seam | `src/domain/csv.ts` | CSV output is deterministic, sorted, and safely quoted. |
| HTTP seam | `/api/workspace/*` route handlers | Every read/write resolves a session, scopes data to that session's user, and returns structured errors. Verified by `pnpm typecheck`, `pnpm build`, and manual browser walkthrough. |
| Circle support seam | `src/domain/circles.ts` exports | Only active members can react, comment, or join a private challenge; content deletion stays with the author or a manager; block/mute boundaries hide interactions in both directions. |
| Moderation gate seam | `src/domain/moderation.ts` exports | Moderator allowlist parsing, public-discovery configuration, forward-only report/challenge status transitions, and active-only joins. Verified by `pnpm test`. |
| Public discovery seam | `/api/workspace/discovery/*` and `/api/workspace/moderation/*` | Signed-in discovery exposes only title/summary/dates/aggregate count; proposals stay hidden until an allowlisted moderator approves; only moderators can change report/challenge status. Verified by `pnpm typecheck`, `pnpm build`, and manual browser walkthrough. |
| Grid check-in seam | Grid cell editor and `/api/workspace/logs` | Saving updates only the edited fields of the selected occurrence. Counts and timers use the saved schedule, and one-day excuses preserve notes and measured progress. |
| Optimistic-write seam | React Query cache + local pending queue | A saved check-in updates the UI immediately. The device queues edits on transport failure and replays only edited fields on reconnect. The queue is cleared on sign-out. |
| Weekly journal seam | Analytics journal controls and browser storage | Only Save & turn page writes the current nonblank answer, scoped to the account and selected week. Navigation never saves. Account removal clears that account's local answers in the current browser. |
| Reminder evaluation seam | `src/domain/reminders.ts` exports | Quiet hours, the due window, weekday and completion gates, and snooze/dismiss scope behave as specified; a snoozed nudge re-fires in a new window when the hold expires. |
| Reminder save seam | `workspaceRepository.upsertReminder` | Saving an enabled habit reminder turns the account reminder switch on; per-habit disables stay local to that habit. |
| Push delivery seam | `src/server/push.ts` exports | Optional Web Push delivery is gated by the pure `shouldSendPush` policy (reminder enabled, quiet hours, completion) plus stored, valid subscriptions and VAPID configuration; stale (404/410) subscriptions are cleaned up. |

Deliberately not tested at the DOM implementation level: individual Tailwind class strings and third-party Radix/shadcn internals.

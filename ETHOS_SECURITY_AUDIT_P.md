# ETHOS Security Audit — Section P (P1 Multi-Tenant Isolation · P2 Financial Integrity · P3 Offline Sync)

**Date:** 2026-12-15 · **Type:** Read-only assessment (no code was modified) · **Status:** Awaiting owner approval before any remediation

**Method:** Static code audit of auth/DAL/API/finance/offline layers (3 parallel traces) + live runtime probes on the **local candidate fixture database only** (port 3232, disposable copies of test accounts `dense@example.test` = user A and `new@example.test` = user B, victim records created fresh by B at probe time). Production was never touched; no real user records were accessed. Probe outputs: `/tmp/opencode/probe-output.txt`, `probe-output-2.txt`, `probe-output-3.txt`. Fixture DB restored byte-identical after probing (md5 `8e8dcfc417039e8954fe96f949933d03`).

**Severity scale:** High = cross-user data access/modification possible · Medium = financial/record integrity loss within own account or conditional cross-user effect · Low = self-harm/confusion limited impact · Info = hardening/defense-in-depth.

---

## P1. Multi-Tenant Isolation and Cross-User Data Access — **PASS (core), with 2 NOT VERIFIED items**

### Implementation
- Identity is always derived from the Better Auth session cookie server-side (`src/server/dal/auth-guard.ts` `requireSession`/`requireLiveSession` → `user.id`). The client-sent `X-Daymark-Workspace` header is **never** used as identity; it is only checked for equality with the session user in `assertExpectedWorkspace` (`src/server/http/workspace-scope.ts`) as a stale-tab defense.
- Every DAL query in `src/server/dal/` (workspace, goal, finance, task, journal, reading repositories) filters `WHERE userId = <session user>` on SELECT, UPDATE and DELETE — including by-id access and nested resources (schedules, milestones, links, sessions/notes under books, goal progress). No route accepts a userId from body/query/header.
- DB layer reinforces this: every tenant table carries `user_id` with FK to `users.id`, plus unique indexes scoped by user (e.g. `habit_logs(user_id, habit_id, date, occurrence)`).
- Cron routes authenticate with `CRON_SECRET` bearer; moderation routes require the configured moderator allowlist (`requireModerator`).

### Runtime evidence (user A = dense session attacking user B = new records, knowing exact IDs)
| Probe | Result |
|---|---|
| PATCH/DELETE B's habit, task, journal entry, goal, finance account | **404** in all cases; B's records verified intact afterwards |
| GET B's journal entry (single) | 404 |
| Goal-link creation: A goal → B habit id / B finance account id / nonexistent id | **400 identical message** ("Linked entity was not found in your workspace.") — ownership enforced in `goal-repository.ts:126-143`, no existence oracle |
| Header spoof: A session + `X-Daymark-Workspace: <B id>` on bootstrap | **403**, response contained none of B's data |
| Unauthenticated bootstrap | 401 |
| Error oracle: PATCH random ULID vs PATCH B's real habit id | **Byte-identical 404** `Habit not found.` — no enumeration oracle |
| Cross-user habit-log PUT (B session, A's habitId) | 400 (see P3) |

### Findings
- **F-P1-1 (Info, NOT VERIFIED at runtime):** Some platform-analytics endpoints (`/api/platform/events`, `/errors`, `/consent`) accept partially unauthenticated writes by design (consent-based telemetry). Static trace only; runtime abuse potential (event spoofing/pollution) not exercised. Source: `src/app/api/platform/*/route.ts`.
- **F-P1-2 (Info, NOT VERIFIED):** Circle invite viewer endpoint reads invite by token before membership check (`circle-repository.ts` `getInviteForViewer`) — may disclose circle/invite existence to a token holder. Static trace only.
- **Database-level RLS:** **NOT APPLICABLE** — libsql/SQLite has no row-level-security policies; isolation is application-level (userId filters) + FK constraints, which runtime probes confirm are effective for all tested resources.
- Background jobs preserve isolation ✓; admin surface is moderator-gated ✓; no cross-tenant data found in any tested response ✓.

### Remediation (P1)
1. (Low) Require a session for platform event writes that record user-linked events, or explicitly document/accept the telemetry risk.
2. (Low) Review `getInviteForViewer` disclosure; return minimal data pre-membership.
3. Add regression tests: cross-user CRUD matrix (habit/task/journal/goal/finance/reading) asserting uniform 404s — extends the probes in this audit permanently.

---

## P2. Financial Data Integrity and Transaction Security — **CONDITIONAL FAIL (integrity gaps within own account; no cross-user balance access)**

### Implementation
- Amounts are integer minor units validated server-side with Zod (`src/domain/finance/validation.ts`): `positiveMoney` (int > 0) for transactions/budgets/goals/subscriptions/recurring; `money` (int ≥ 0) for openings. **Negative, zero, fractional and huge amounts are rejected** (runtime-verified, below).
- Balances are **derived server-side**: `rederiveBalances` (`finance-repository.ts:192`) replays opening balance + full ledger (`deriveLedgerState`, `calculations.ts`) inside the same `db.transaction()` as every create/update/delete/import.stored `currentBalance`/`outstandingBalance` are recomputed outputs, never client-settable (PATCH schema has no balance field; runtime PATCH attempt was inert).
- Transfers are a single ledger row (`type=transfer`, `relatedAccountId`) applied atomically in one DB transaction.

### Confirmed weaknesses (runtime evidence)
| # | Sev | Finding | Evidence |
|---|---|---|---|
| F-P2-1 | **Medium** | **No idempotency on transaction creation.** Identical POST → duplicate rows; 5 concurrent identical POSTs → 5 rows, all 201. Server generates `ulid()` per request; no client idempotency key (import path has batch-scoped dedupe, interactive path does not). | Sequential duplicate probe: 2 rows; concurrent probe: 5/5 × 201, 5 rows |
| F-P2-2 | **Medium** | **Transfer destination ownership not validated.** Transfer to another user's *existing* account id → 201; sender debited, credit silently vanishes from sender's derived ledger (destination not in sender's accounts), recipient unaffected. Also creates a **cross-tenant existence oracle**: existent foreign account → 201, nonexistent → 500 (FK). | A→B-account transfer 201, B balances unchanged; B→A account 201, B source 1000→877; B→nonexistent 500 `SQLITE_CONSTRAINT_FOREIGNKEY` |
| F-P2-3 | Low–Med | **Debt overpayment uncapped.** Repaying 10,000 against a 300 debt: outstanding caps at 0 and status settles, but the full 10,000 is debited from the account and recorded as `totalPrincipalPaid=10000`. Combined with F-P2-1 (no idempotency), a double-submitted repayment can overpay repeatedly. | Probe: `outstandingBalance: 0, totalPrincipalPaid: 10000, status: settled` |
| F-P2-4 | Low | **Foreign references accepted generally.** Expense with another user's `accountId`, savings allocation patterns — creation validates shape, not ownership of referenced ids (`finance-repository.ts` create path; `validation.ts:83-99` checks presence/format only). Foreign rows store under the caller's `userId` and are inert in derivation, but pollute history and can confuse exports (JSON export would contain foreign account IDs the user typed). | "cross write probe" tx stored under A with B's accountId (201) |
| F-P2-5 | Low | **FK failures surface as 500** instead of 400 (transfer to nonexistent account; savings allocation to nonexistent *or foreign* goal → `SQLITE_CONSTRAINT_FOREIGNKEY`, verified in server log; balances correctly unchanged — writes are atomic). | 500 responses; server `[api] Unhandled error` log; balances unchanged after |
| F-P2-6 | Info | No audit trail: transaction edit/delete is a hard delete + rederive (history-consistent, but no record of what was removed/changed). Currency is a free 3–8 char string (no enum/FX) — acceptable for the reporting-currency-only design, noted for completeness. Savings contributions have no cap at `targetAmount` in derivation (goal can exceed target; UI treats ≥100% as complete). | `finance-repository.ts` remove/update; `calculations.ts` goal deltas |

### Verified-safe (P2)
- Amount manipulation: −5, 0, 10.5, 10¹⁸, 10¹⁹−1 all → **400**; direct `currentBalance` PATCH → inert (balance unchanged, rederived from ledger).
- Atomicity: failed transfer/savings writes leave **no partial debit** (balances identical before/after 500s).
- Cross-user finance CRUD: PATCH/DELETE of B's account as A → 404; B's balances never changed by A's probes except the F-P2-2 sender-side effect on A's own books.
- Concurrent creates: all succeed and final balances remain ledger-consistent (rederive-from-scratch design prevents lost updates).

### NOT VERIFIED (P2)
- Workbook import re-submitted under a *new* batch id (same file twice → duplicates across batches?) — code shows dedupe only within `(userId, importBatchId, importRowKey)`.
- `openingBalance` PATCH rederivation magnitude (code-traced; not probed live).

### Remediation (prioritised)
1. **Idempotency keys for finance mutations** — client-generated UUID per *submission intent* (stable across retries of the same intent), unique index `(userId, idempotencyKey)`, return the existing row on conflict. Covers double-click, retry-after-timeout, and concurrent duplicates (F-P2-1, aggravates F-P2-3).
2. **Ownership-validate every referenced id** on finance create/update (`accountId`, `relatedAccountId`, `debtId`, `goalId`, `categoryId`, `recurringRuleId`, subscription `accountId`/`paymentMethodId`) against the caller's rows → uniform 400. Map FK constraint errors to 400 as defense-in-depth (F-P2-2, F-P2-4, F-P2-5).
3. **Cap debt repayment** at outstanding balance (reject overpayment with a clear error, or clamp + surface). Consider the same guard for savings contributions > remaining target (warn vs reject — product decision) (F-P2-3).
4. Regression tests: duplicate/concurrent POST, foreign-reference matrix, overpayment, FK-error mapping, import re-commit.

---

## P3. Offline Queue, Synchronisation and Replay Security — **PASS with findings (queue isolation verified; conflict semantics weak)**

### Implementation
- Client queue: zustand store persisted to `localStorage` under `daymark-offline-check-ins-v2` as `{userId, entries[]}` (`src/stores/workspace-ui-store.ts`). One workspace at a time: `setWorkspace` discards a foreign-user queue, `enqueueLogs` refuses cross-user writes, sign-out calls `clearPending(userId, true)` before ending the session.
- Server sync: `PUT /api/workspace/logs` → `upsertLogs` (`workspace-repository.ts:883`) inside `db.transaction` (all-or-nothing), batch ≤ 50, upsert on unique `(userId, habitId, date, occurrence)` with `userId` in both the lookup WHERE and the ON CONFLICT target. Server validates the habit belongs to the caller.
- Service worker caches per-user (`daymark-private-v9-<userId>`) and scope-checks cached reads; cache cleared on account change.
- Recurring-task materialization runs server-side in cron (authenticated by `CRON_SECRET`), not from client queues. Only check-ins are queued offline; other mutations require connectivity.

### Runtime evidence
| Probe | Result |
|---|---|
| Replay identical PUT payload ×2 | **200/200, exactly 1 row** — idempotent ✓ |
| PUT log with another user's habitId under B's session | **400**, nothing written to either account ✓ |
| Seeded queue (user A) → reload → same-user flush | Flushed once, queue cleared ✓ |
| Seeded queue (user A) → sign out → log in as B | Queue **discarded at sign-out**; after B login queue is empty and **0 PUTs** submitted under B's session ✓ (P3.13/P3.14 pass) |
| Stale-write conflict: status=1 @12:00, then status=0 @09:00 (older `updatedAt`) | **Older write wins** (final status 0) — pure last-write-wins, `updatedAt` stored but ignored for conflict resolution ✗ |
| Future-dated log `2099-01-01` | **200 accepted** — no server-side date-window validation ✗ |
| Concurrent duplicate finance POSTs (P2 crossover) | 5 rows (see F-P2-1) |

### Confirmed weaknesses
| # | Sev | Finding | Evidence |
|---|---|---|---|
| F-P3-1 | **Medium-Low** | **Last-write-wins ignores `updatedAt`.** A stale queued operation (e.g. from a second device, or replayed after edits elsewhere) silently overwrites newer authoritative data — the exact P3.10 hazard. Impact is own-account only (server ownership checks hold). | Conflict probe above; `workspace-repository.ts` upsert has no timestamp comparison |
| F-P3-2 | Low | **Future dates accepted.** Any valid calendar date passes (`validation.ts` date schema checks format only). A 2099 log pollutes streaks/analytics until manually removed. | PUT 2099-01-01 → 200 |
| F-P3-3 | Info | Client dedup key `logKey(date, habitId, occurrence)` omits userId (`calculations.ts:411`). Harmless while the single-workspace guards hold (runtime-verified), but fragile if guards are bypassed. Server side is safe regardless. | Code trace + queue probes |
| F-P3-4 | Info | 401 mid-flush retention behaviour is code-traced only (ops retained, retried next session; sign-out discards). Auth-expiry path **NOT VERIFIED** at runtime. | `use-workspace.ts` flush catch handles OFFLINE, not generic 401 |

### NOT VERIFIED (P3)
- Service-worker cross-user cache serving on a shared device (code shows per-user cache names + scope checks; not exercised with a real SW lifecycle).
- Workspace lease behaviour across two devices / forced sign-out elsewhere.
- Out-of-order batch arrival beyond the two-write conflict probe.

### Remediation (prioritised)
1. **Timestamp-aware conflict resolution** in `upsertLogs`: apply incoming edit only when its `updatedAt` ≥ stored `updatedAt` (still idempotent for exact replays); return per-row outcomes so the client can drop stale entries (F-P3-1).
2. **Reject future-dated logs** beyond a small tolerance (e.g. > tomorrow) server-side (F-P3-2).
3. Include `userId` in `logKey` for defense-in-depth (F-P3-3).
4. Regression tests: replay idempotency (exists), stale-timestamp overwrite, future-date rejection, queue switch/sign-out discard (extend probes above into the test suite), cross-user habitId PUT.

---

## Summary of verdicts

| Domain | Verdict |
|---|---|
| P1 Multi-tenant isolation | **PASS** — all runtime cross-access probes blocked with uniform 404/400, no oracle, header spoofing rejected (403), unauthenticated 401. Two static-only items NOT VERIFIED (platform telemetry auth, circle-invite viewer disclosure). |
| P2 Financial integrity | **CONDITIONAL FAIL** — amounts/balances/atomicity are sound, but: no transaction idempotency (Medium), transfer destinations not ownership-validated (Medium), debt overpayment uncapped (Low–Med), foreign references accepted (Low), FK failures as 500 (Low). No cross-user balance manipulation was possible. |
| P3 Offline sync & replay | **PASS with findings** — replay idempotent, queue cannot cross accounts (runtime-verified incl. sign-out), cross-user writes rejected; but stale writes overwrite newer data (Medium–Low) and future dates are accepted (Low). |

**No Critical or High vulnerabilities found.** The multi-tenant boundary held under every live probe. All confirmed issues are integrity/robustness gaps largely affecting the caller's own account — the classic profile of a single-user-first app whose server-side validation of *references* and *replay semantics* lags its ownership checks.

## Recommended remediation order (for approval)
1. P2: idempotency keys on finance mutations.
2. P2: ownership validation of all referenced finance ids + FK-error → 400 mapping.
3. P3: `updatedAt`-aware conflict resolution + future-date rejection for habit logs.
4. P2: cap debt repayment at outstanding balance.
5. P1/P3 hardening: platform-event auth review, circle-invite viewer review, `logKey` userId inclusion.
6. Encode this audit's probes as permanent regression tests (cross-user matrix, duplicates, foreign references, replay, stale overwrite, queue switch).

*No application code was changed during this assessment. Awaiting owner approval to implement remediations.*

---

## Remediation applied (2026-12-16, branch `security-p-remediation`)

Items 1–5 implemented test-first, one commit each (see branch history). Accepted risks / decisions:

- **Telemetry rate limiting is per-instance memory** (fixed windows keyed by trusted platform IP headers and consent-visitor pseudonym: events 120/min, errors 30/min, consent 10/min per IP). This mirrors the existing auth limiter caveat: it blunts naive flooding and consent-cookie minting from one source but is not a distributed limiter. Payloads remain capped at 512 bytes with strict whitelisted schemas; no client-supplied user id is ever trusted (visitor identity is the HMAC-signed consent pseudonym; user-linked events additionally require a live session).
- **Circle invite previews** now return the identical 404 for unknown, expired, and already-handled tokens, and lookups are rate-limited (30/min per IP+user). A pending-token holder still sees invitee email/inviter/circle name — required for the wrong-account warning UX; tokens are unguessable bearer secrets and guessing is rate-limited.
- **Idempotency grace period:** transaction creates without `Idempotency-Key` still succeed; occurrences are counted server-side (logged every 100). Cutoff date for requiring keys: **owner to set**.
- Debt overpayment is **rejected** (not clamped); savings past target is **allowed with warning**, per owner defaults.

---

## Item 6 — second verification pass (2026-12-16, local fixture only)

- **Workbook re-import duplicates: CONFIRMED.** Re-committing the same file mints a new batch id, so the `(userId, importBatchId, importRowKey)` unique index does not dedupe across batches — the same rows land twice (characterization test: `src/server/dal/__tests__/finance-import-duplicates.test.ts`). *Proposal for owner decision:* dedupe on a file-content hash scoped per user — e.g. store `sha256(file)` per batch with a unique index `(userId, fileHash)` for completed imports, warning/blocking an identical re-import while still allowing legitimately identical rows from different files. A pure natural key (date+amount+description+account) is riskier: real ledgers contain genuine same-day duplicates.
- **Service worker on a shared device: PASS.** Caches are named per user (`daymark-private-v9-<userId>`); after dense sign-out and login as `new`, bootstrap returned only the new user's data (no dense habit names, no stale reads).
- **401 mid-flush: PASS.** With sessions force-deleted server-side, the flush PUT returns 401, the queue is **retained** in localStorage, and after re-login as the same user it flushes and clears. Sign-out (any path) discards the queue, so a different user never inherits pending writes (also re-verified).
- **Two devices with versioning: PASS.** Device 2 based on v1 applies → v2; device 1's late write with baseVersion 1 returns `stale` with the current row; old-client writes with older timestamps are likewise `stale`; a based-on-current late writer applies cleanly (v3). Forced sign-out elsewhere: PUT and GET both 401 after session deletion.
- **Out-of-order batch arrival: PASS** per the same probes (stale rows are per-row outcomes; batches never fail wholesale).

Fixture integrity: probes ran only against the local candidate fixture. The `/tmp` backup copy was lost to a restart cleanup mid-pass; the fixture was restored from `run/fixture.db`, whose logical contents were verified byte-for-byte at the row level against the pristine snapshot (7 users, 72 habits, 0 probe rows), then migrations 0032/0033 re-applied. Final checksums: pristine source `4327c851…`, migrated candidate/backups `ffaf0841…`. Production was not touched at any point.

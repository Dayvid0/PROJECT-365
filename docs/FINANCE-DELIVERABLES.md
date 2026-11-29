# Finance module deliverables

## Scope

Daymark now has a private Personal Finance Management area at `/app/finance`. It is one signed-in navigation item with seven Finance-local sections: Overview, Transactions, Budgets, Savings Goals, Debts & Loans, Accounts, and Reports.

The module records the user's own workbook history and manual entries. It does not connect to banks or mobile money providers, does not import live balances, does not publish any finance data, and does not score or rank the user.

## What was built

- Explicit ledger semantics for income, expense, interest, borrowing, principal repayment, transfers, and savings allocations.
- Chronological balance derivation for accounts, loan liabilities, and savings goals; all create, update, delete, import, restore, and seed operations rederive balances in one transaction.
- Workbook seed from `Monthly_Budget_Tracker (2).xlsx`, preserving the undated 3,800 UGX food entry as `datePrecision: "unknown"` and keeping the single import warning visible.
- Period controls for 1W, 1M, 3M, and 1Y with separate Income, Spending, Borrowed, and Net worth metrics.
- Monthly fresh pages: the month picker opens a selected month as its own page. Opening cash and loans still unpaid are derived from real records dated before the 1st; no balances are reset, deleted, or invented. Overview and Transactions show that month's records by default, and Transactions can switch to "All history". The selected month also anchors the period controls and reports.
- Transaction filtering, workbook preview/import, budget warnings, savings goals, debt records, account records, and reports.
- Quick entry at the top of Overview and Transactions: choose income or expense, amount, date, account, and active category in one short form. Complex kinds (loans, transfers, savings allocations, notes) remain in the full “Detailed entry” form on Transactions so invalid rows cannot be submitted accidentally.
- Configurable categories: add, rename, archive/restore, and delete-only-when-unused. Archived categories stay on existing records but disappear from new entry forms. Deleting is withheld for categories referenced by transactions, budgets, or recurring rules.
- Color-graded transaction kinds: each kind has a consistent dot and badge color across entry forms, category manager, and transaction tables.
- Finance-aware workspace backup/export and restore. Workspace backup format is now version 2 with optional `finance`; version 1 backups remain restorable with `finance: null`.
- Responsive desktop and mobile layouts, including fixed-width tables with internal horizontal scrolling instead of page-level overflow.

Detailed rules are in [FINANCE-CALCULATIONS.md](./FINANCE-CALCULATIONS.md); storage and API boundaries are in [FINANCE-DATA-MODEL.md](./FINANCE-DATA-MODEL.md).

## Screenshots

Screenshots were recaptured after the month-page change at 1440×900 and 390×844. They include the month picker and the December opening page.

- `docs/finance-screenshots/desktop-overview.png`
- `docs/finance-screenshots/desktop-transactions.png`
- `docs/finance-screenshots/desktop-budgets.png`
- `docs/finance-screenshots/desktop-goals.png`
- `docs/finance-screenshots/desktop-debts.png`
- `docs/finance-screenshots/desktop-accounts.png`
- `docs/finance-screenshots/desktop-reports.png`
- `docs/finance-screenshots/desktop-december-overview.png`
- `docs/finance-screenshots/desktop-december-transactions.png`
- `docs/finance-screenshots/mobile-overview.png`
- `docs/finance-screenshots/mobile-transactions.png`
- `docs/finance-screenshots/mobile-budgets.png`
- `docs/finance-screenshots/mobile-goals.png`
- `docs/finance-screenshots/mobile-debts.png`
- `docs/finance-screenshots/mobile-accounts.png`
- `docs/finance-screenshots/mobile-reports.png`
- `docs/finance-screenshots/mobile-december-overview.png`
- `docs/finance-screenshots/mobile-december-transactions.png`

Readable copies are also at `/home/dayvid/Desktop/finance-screenshots/`.

## Files created

### Product and UI

- `src/app/app/finance/layout.tsx`
- `src/app/app/finance/page.tsx`
- `src/app/app/finance/transactions/page.tsx`
- `src/app/app/finance/budgets/page.tsx`
- `src/app/app/finance/goals/page.tsx`
- `src/app/app/finance/debts/page.tsx`
- `src/app/app/finance/accounts/page.tsx`
- `src/app/app/finance/reports/page.tsx`
- `src/components/finance/finance-shell.tsx`
- `src/components/finance/finance-panels.tsx`
- `src/components/finance/finance-forms.tsx`
- `src/components/finance/finance-period-context.tsx`
- `src/components/finance/finance.module.css`
- `src/lib/hooks/use-finance.ts`

### API and server

- `src/app/api/workspace/finance/bootstrap/route.ts`
- `src/app/api/workspace/finance/[resource]/route.ts`
- `src/app/api/workspace/finance/import/preview/route.ts`
- `src/app/api/workspace/finance/import/commit/route.ts`
- `src/app/api/workspace/finance/export/route.ts`
- `src/app/api/workspace/finance/seed/route.ts`
- `src/server/dal/finance-repository.ts`
- `src/server/db/schema/finance.ts`
- `drizzle/0009_pale_donald_blake.sql`
- `drizzle/meta/0009_snapshot.json`

### Domain, tests, and documentation

- `src/domain/finance/types.ts`
- `src/domain/finance/constants.ts`
- `src/domain/finance/format.ts`
- `src/domain/finance/calculations.ts`
- `src/domain/finance/validation.ts`
- `src/domain/finance/import.ts`
- `src/domain/finance/seed.ts`
- `src/domain/finance/backup.ts`
- `src/domain/finance/workbook-sample.json`
- `src/domain/__tests__/finance.test.ts`
- `src/server/dal/__tests__/finance-repository.test.ts`
- `docs/FINANCE-CALCULATIONS.md`
- `docs/FINANCE-DATA-MODEL.md`
- `docs/FINANCE-DELIVERABLES.md`
- `docs/finance-screenshots/*.png`

## Files modified

- `package.json` — added `xlsx`.
- `pnpm-lock.yaml` — lockfile update for `xlsx`.
- `drizzle/meta/_journal.json` — registered migration 0009.
- `src/server/db/schema/index.ts` — exports the finance schema.
- `src/domain/backup.ts` — workspace backup version 2 with optional finance payload.
- `src/server/dal/workspace-repository.ts` — finance export, restore, and account-deletion cleanup.
- `src/lib/query/query-keys.ts` — finance query keys.
- `src/components/shell/app-shell.tsx` — single Finance navigation item.
- `src/components/shell/app-shell.module.css` — constrained mobile navigation to the viewport.

## Verification

The final state passed all four required checks after the last edits:

| Command | Result |
| --- | --- |
| `corepack pnpm typecheck` | Passed |
| `corepack pnpm lint` | Passed |
| `corepack pnpm test` | Passed — 13 files, 105 tests |
| `corepack pnpm build` | Passed — all seven Finance pages and six Finance API routes present |

The repository-level regression test builds an isolated in-memory SQLite database from the project migrations, seeds the workbook, and verifies borrowing and principal repayment through `financeRepository.create()` and `financeRepository.getBootstrap()`. The two libSQL `ALTER COLUMN` statements are skipped because SQLite cannot execute them and they do not touch finance tables.

## Browser and API QA

All QA records were deleted. The final live baseline (including the user's manual "football match" expense) is:

- 585 transactions, 0 QA-labelled transactions
- Cash 542,266 UGX; savings 197,500 UGX; loan balance 280,000 UGX; net worth 459,766 UGX
- Principal paid 2,429,940 UGX across all history; interest 0 UGX
- 2 goals, 1 seeded budget, 1 undated 3,800 UGX entry, 1 seeded import batch with 1 warning
- December 2026 page: opening cash 743,566 UGX (546,066 cash + 197,500 savings), loans still unpaid 280,000 UGX, 0 records, 1 undated row excluded; closing cash and debt unchanged

Verified behaviors:

| Check | Result |
| --- | --- |
| Expense | Reduced cash and net worth by the amount; no income recorded |
| Income | Increased the Income metric only; loans excluded |
| Transfer | Moved cash to savings with no spending or net-worth change |
| Borrowing | Current-dated loan increased the linked debt 280,000 → 283,000 with neutral net worth and no income |
| Principal repayment | Reduced the linked debt 283,000 → 282,000 with neutral net worth and no spending |
| Interest | Counted as an expense without reducing principal |
| Savings goal | Goal progress increased by the recorded allocation |
| Overspend warning | Showed “784150 beyond the plan for this period. Nothing has been changed automatically.” |
| Period recalculation | 1W, 1M, 3M, and 1Y metrics recalculated independently |
| Workbook preview | 107 rows, 42 issues; warnings preserved; undated row shown as Needs date; first 30 rows displayed; nothing committed |
| Quick entry at top | Appears as the first panel on Overview and Transactions; only income/expense offered, so invalid transfer/savings rows cannot be submitted; renders before any transactions exist |
| Category configuration | Add, rename, archive/restore work; delete is hidden for in-use categories; 11 baseline categories unchanged after QA |
| Kind colors | Dots and badges are color-graded consistently in forms, category manager, and tables |
| Refresh persistence | Derived values and records survived reload |
| Responsive layouts | All seven pages: no page-level overflow at 390×844 or 1440×900 |
| Month picker | Set to `2026-12` before the calendar month; "December 2026 opening" rendered and "This month" shortcut appeared |
| Month isolation | A 1,000 UGX QA expense dated 2026-12-01 produced 1 December row and 0 November rows; closing cash moved 743,566 → 742,566; reopening the 1st kept opening cash at 743,566 |
| QA cleanup | The QA expense was deleted; 0 QA-labelled rows remain, December rows returned to 0, closing cash returned to 743,566 |
| Month-scoped tables | Overview and Transactions default to the selected month; Transactions offers an explicit "All history" selector |
| Month-page responsiveness | At 390×844 and 1440×900, `scrollWidth === innerWidth` on the month pages |

Observed period metrics with the month selector on November 2026 (the real current month during QA). The selector anchors 1W/1M/3M/1Y to the selected month:

| Period | Income | Spending | Borrowed |
| --- | ---: | ---: | ---: |
| 1W | 190,000 | 141,900 | 161,000 |
| 1M | 893,500 | 785,900 | 870,100 |
| 3M | 2,171,500 | 1,771,100 | 1,346,100 |
| 1Y | 6,191,614 | 5,361,506 | 2,343,398 |

## Known limitations

- The workbook does not record lenders, loan terms, or a date for one 3,800 UGX food entry. Those fields remain `needs_details` / `Needs date`; Daymark does not invent them.
- Because balances are a running derivation, a loan entered with a backdated day can be absorbed by repayments already recorded later in the history. Record a loan on the day it was received so the linked debt reflects it. This is documented in `FINANCE-CALCULATIONS.md`.
- Long tables scroll horizontally inside their panel at narrow widths. The page itself no longer overflows.
- There are no bank, mobile-money, or provider integrations, by design. All records are manual or from the supplied workbook.
- Finance data is never shared through Circles, discovery, moderation, or partner features.
- Month pages are derived views, not stored snapshots. Editing or deleting an older record changes the opening balance of every later month. This keeps one source of truth but means a past month is not frozen as a signed-off statement.
- Undated records belong to no month. They are counted in lifetime balances but excluded from month pages and period metrics until a date is added, which is why the December opening cash (743,566 UGX) differs from current all-history cash (542,266 UGX + 197,500 UGX savings = 739,766 UGX).
- The selected month lives in the Finance client context. It persists while navigating inside Finance, but a full browser reload returns to the real current month. There is no URL query for a month yet.

## Outstanding issues

No functional issues remain from the acceptance checklist. The limitations above are deliberate data-quality and derivation choices, not implementation defects.

## Related deliverables from earlier work

- Solo tutorial video: `/home/dayvid/Desktop/daymark-tutorial.mp4` with separate English SRT at `/home/dayvid/Desktop/daymark-tutorial.srt`.
- Feature-focused launch video: `/home/dayvid/Desktop/daymark-launch-cinematic.mp4` (45.00s, 1920×1080, 30fps, H.264/AAC, no burned-in subtitles) and a separate English SRT at `/home/dayvid/Desktop/daymark-launch-cinematic.srt`. Voiceover is Emma (`en-US-EmmaNeural`, `--rate=-17%`) over a generated ambient bed; the cut uses xfade and slow zoom across real product screens and calls out quick entry, configurable categories, kind colors, distinct finance semantics, and privacy. The earlier captioned version is preserved at `/home/dayvid/Desktop/daymark-launch-cinematic-v1-captions.mp4` and `.srt`.
- Agency-preserving habit improvements are already committed in `c053160`.

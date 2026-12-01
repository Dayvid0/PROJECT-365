# Finance calculations

All amounts are integer units of the account currency (UGX by default). No rounding is applied to fractions because the source workbook records whole UGX values. Dates imported at day precision never gain a clock time. Rows without a date stay `datePrecision: "unknown"` and are excluded from period totals until a date is added.

## Ledger effects

| Transaction kind | Cash/account effect | Liability effect | Income | Spending | Savings | Net worth |
| --- | --- | --- | --- | --- | --- | --- |
| `income` | Source account `+amount` | — | `+amount` | — | — | `+amount` |
| `expense` | Source account `−amount` | — | — | `+amount` | — | `−amount` |
| `interest` | Source account `−amount` | No principal change | — | `+amount` | — | `−amount` |
| `loan_received` | Source account `+amount` | Linked debt `+amount` | — | — | — | `0` |
| `loan_repayment` | Source account `−amount` | Linked debt `−amount` | — | — | — | `0` |
| `transfer` | Source `−amount`, destination `+amount` | — | — | — | — | `0` |
| `savings_allocation` | Source `−amount`, destination `+amount` when a real account is named | — | — | — | `+amount` | `0` |

A savings allocation always increments the linked goal's `currentSaved`. If no destination account is named, no cash moves and the allocation is an earmark only; it is still not spending.

`netWorth = sum(account.currentBalance) − sum(debt.outstandingBalance)`. Goal progress is not added to net worth when the goal is backed by a savings account, because that would count the same money twice.

## Derived state

Balances are never trusted as handwritten counters. `deriveLedgerState()` starts from each account's `openingBalance`, each debt's `originalAmount`, and each goal's `openingSaved`, then replays transactions in chronological order. Ties are ordered by kind so borrowing is applied before repayment or interest on the same day. Every create, update, delete, import, and restore calls this derivation inside one database transaction.

Because the result is a running balance, a loan entered with a backdated day can be absorbed by repayments already recorded later in the history; the current liability only changes when the new borrowing is still outstanding at the end of the replay. Record a loan on the day it was received so the linked debt reflects it.

## Period metrics

- **Income** — only `income` transactions. Loans received are excluded.
- **Spending** — `expense` plus `interest`. Principal repayment and transfers are excluded.
- **Net cash flow** — income minus spending.
- **Recorded cash** — balances of `cash` accounts through the selected period end, not a live wallet count.
- **Bank & mobile money** — recorded balances of `bank` and `mobile_money` accounts through that same date; excludes cash and savings.
- **Savings balance** — balances of `savings` accounts through that date, excluding goal earmarks.
- **Net worth** — all account balances, including savings and other holdings, minus outstanding debt through that date. It is not money in pocket.
- **Allocated to savings** — the period’s `savings_allocation` total, not an account balance. Savings rate is `allocated / income` and is `null` when no earned income exists in the period.
- **Borrowed** — `loan_received` total, shown separately so borrowing cannot be mistaken for income.
- **Principal paid** — `loan_repayment` total, shown separately so debt reduction cannot be mistaken for spending.

Changing the period selector recomputes all metrics and charts server-side; the client cache is partitioned by period and selected month.

## Monthly fresh pages

`buildFinanceMonthPage()` creates a fresh page for one `YYYY-MM` month without writing to the database:

- **Carried-forward cash** (`openingLiquidCash`) = balances of `cash`, `bank`, and `mobile_money` accounts after replaying every dated record with `occurredOn` before the first of the month. `openingCash` is kept as a compatibility alias and now carries this liquid value instead of every account's balance.
- **Recorded cash vs. bank and mobile money** — `openingCashOnHand` and `closingCashOnHand` count only `cash` accounts. Subtract these from the corresponding liquid balances to get the bank and mobile money subtotal.
- **Carried-forward savings** (`openingSavings`) = balances of `savings` accounts after that same replay. `other` accounts are in neither bucket.
- **Declared starting balances** (`declaredOpeningLiquidCash` and `declaredOpeningSavings`) = the sum of the user-entered `account.openingBalance` values, split by account type. These are read from the account records, never derived from transactions, and can differ from carried-forward values.
- **Assets** (`openingAssets`) = every account after the replay, including savings and `other` holdings.
- **Loans still unpaid** (`openingDebt`) = sum of debt outstanding balances after that replay. Principal already repaid before the month is not carried forward.
- **Net worth** (`openingNetWorth`) = `openingAssets − openingDebt`. It includes savings and other holdings; it is not money in pocket.
- **Month-end equivalents** (`closingLiquidCash`, `closingSavings`, `closingAssets`, `closingDebt`, `closingNetWorth`, and the `closingCash` alias) use the same replay with the selected month's dated records added.
- **Records on the page** = dated records inside the month, newest first. Undated and later-dated records are excluded; the count of undated records is reported separately.
- **Sample flag** (`hasSampleAccounts`) tells the UI to note that sample workbook records are included.
- No balance is reset, archived, or invented. "Fresh page" means a clean view of one month, not a new ledger.

The selected month also anchors `financeMonthNow()` (mid-month) for overview and report period ranges, so 1W/1M/3M/1Y follow the month being viewed. Query: `GET /api/workspace/finance/bootstrap?period=monthly&month=2026-12`.

**December 2026 bundled workbook fixture** (not a reconciliation of a live workspace): there are no dated December rows, so opening and closing are the same. Both show 548,066 UGX liquid, 197,500 UGX in savings, 280,000 UGX in unpaid loans, and 465,566 UGX net worth. The overview and month-end report agree at 465,566 UGX. The entered opening balances in the fixture are zero; the carried-forward balances come from dated records. A separate lifetime replay includes the undated 3,800 UGX expense and yields 461,766 UGX net worth. No date or balancing transaction is inferred.

## Budgets

A budget has an overall or category scope and a weekly or monthly period. Actual spending is the sum of `expense` and `interest` transactions in the current period. A budget warns when `actual > planned`; it never edits transactions. Rollover only carries surplus from earlier periods that actually contain records, and is capped at one planned amount, so an empty history cannot manufacture credit.

## Charts and reports

- Weekly periods bucket by day; monthly periods bucket by week; quarterly and yearly periods bucket by month.
- The spending trend uses the same source rows as the KPI totals.
- Six-month reports use calendar months and exclude undated records.
- Net worth history replays only transactions up to each month end.

## Import rules

Files are parsed locally on the server with SheetJS and returned as a preview before anything is written. Sheet and row numbers are retained. Rows with error-level issues are skipped at commit. A row with a missing, incomplete, or invalid date can still be imported as "Needs date", with the warning preserved in its notes. The workbook title and sheet names never supply missing date parts.

The supplied workbook's September sheet contains an undated `3,800` food value at row 34. The seed fixture preserves it as `occurredOn: null`, `datePrecision: "unknown"` rather than assigning an invented day.

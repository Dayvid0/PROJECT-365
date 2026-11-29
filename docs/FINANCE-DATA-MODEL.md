# Finance data model

Finance records are private to one authenticated user. Every table has a `user_id` foreign key to `users` with `ON DELETE CASCADE`; account deletion also removes finance rows explicitly in the same transaction as the rest of the workspace.

## Tables

### `finance_accounts`
User-created labels for cash, bank, mobile money, savings, or other holdings. No provider connection or automatic balance fetch exists. `opening_balance` is the replay baseline; `current_balance` is derived.

### `finance_categories`
Income, expense, or savings categories with an active flag and display order. The workbook seed creates the categories found in the source tracker plus an interest category for manual records.

### `finance_import_batches`
Records the filename, row count, issue count, and status of a preview or commit. The workbook seed uses batch id `seed-workbook-v1`.

### `finance_transactions`
The ledger. Important fields:

- `type` — one of `income`, `expense`, `transfer`, `loan_received`, `loan_repayment`, `interest`, `savings_allocation`.
- `account_id` / `related_account_id` — source and optional destination account.
- `category_id`, `subcategory`, `description`, `merchant`, `notes`, `tags` — user-facing context.
- `occurred_on`, `occurred_at`, `date_precision` — day-level imported dates never gain a clock time; `unknown` means "Needs date".
- `debt_id`, `goal_id`, `recurring_rule_id` — optional links that explain why a record exists.
- `source` — `manual`, `import`, or `recurring`.
- `import_batch_id` + `import_row_key` — unique per user so replaying the same preview does not duplicate rows.

### `finance_budgets`
Overall or category plans with weekly/monthly period, amount, optional recorded-surplus rollover, start date, and active flag.

### `finance_goals`
Savings targets. `opening_saved` is the user-entered baseline; `currentSaved` is derived from savings allocations linked by `goal_id`.

### `finance_debts`
Loans. `original_amount` is the replay baseline; `outstanding_balance`, `total_principal_paid`, `total_interest_paid`, and `status` are derived. The workbook does not name lenders, so its seeded loan is explicitly labelled "Workbook loans (lender not recorded)" and marked `needs_details`.

### `finance_recurring_rules`
Reminder-style rules with cadence and next expected date. Nothing is posted automatically.

## API contract

- `GET /api/workspace/finance/bootstrap?period=weekly|monthly|quarterly|yearly&month=YYYY-MM` — all lists plus overview, reports, and the derived `monthPage`. `month` is optional and defaults to the real current month. Seeds the workbook once if the workspace is empty.
- `POST /api/workspace/finance/seed` — explicitly load the supplied workbook history.
- `POST|PATCH|DELETE /api/workspace/finance/{resource}` — CRUD for `accounts`, `categories`, `transactions`, `budgets`, `goals`, `debts`, `recurring`.
- `POST /api/workspace/finance/import/preview` — multipart file upload, returns rows and issues without writing.
- `POST /api/workspace/finance/import/commit` — validates and writes previewed rows atomically.
- `GET /api/workspace/finance/export` — private JSON download.

## Monthly pages

There is no month table, snapshot table, or stored opening-balance row. `monthPage` is derived on read from the same `finance_transactions`, `finance_accounts`, `finance_debts`, and `finance_goals` rows used by the lifetime ledger. The API accepts a validated `YYYY-MM` value; the client keeps it in Finance context and includes it in the React Query cache key so switching months fetches a distinct derived page. Editing history therefore changes later months' opening values instead of leaving stale snapshots behind.

## Backup and restore

Workspace JSON backups are version 2 and include an optional `finance` object. Version 1 backups remain restorable with `finance: null`. Restore deletes and recreates finance tables inside the same database transaction used for habits, reflections, and preferences. Account deletion removes finance rows in that same transaction as well.

## Privacy boundaries

Finance data is never included in Circles, share grants, public challenges, moderation views, or analytics projections. There are no participant names, rankings, progress feeds, or connected-account integrations.

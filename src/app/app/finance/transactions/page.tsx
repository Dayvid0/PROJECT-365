"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { FINANCE_TRANSACTION_LABELS } from "@/domain/finance/constants";
import { formatFinanceMoney } from "@/domain/finance/format";
import { FINANCE_TRANSACTION_TYPES, type FinanceImportPreview, type FinanceTransactionType } from "@/domain/finance/types";
import { isFinanceImportRowReady } from "@/domain/finance/validation";
import { FinanceCategoryManager, FinanceQuickEntry, TransactionForm } from "@/components/finance/finance-forms";
import { FinanceMonthOpening, FinanceStatus, FinanceTransactionTable } from "@/components/finance/finance-panels";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useFinance, useFinanceDelete, useFinanceImport } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import styles from "@/components/finance/finance.module.css";

export default function FinanceTransactionsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const remove = useFinanceDelete();
  const importer = useFinanceImport();
  const online = useOnlineStatus();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<FinanceImportPreview | null>(null);
  const [filter, setFilter] = useState<FinanceTransactionType | "all">("all");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<"month" | "all">("month");
  const readyCount = preview?.rows.filter(isFinanceImportRowReady).length ?? 0;
  // Natural-key suspects against records already in the ledger (display only;
  // the server re-checks at commit and reports back in its response).
  const suspected = preview && data
    ? preview.rows.filter((row) => {
        if (!isFinanceImportRowReady(row)) return false;
        return data.transactions.some((tx) =>
          tx.type === row.type
          && tx.amount === row.amount
          && (tx.occurredOn ?? "") === (row.occurredOn ?? "")
          && tx.description.trim().toLowerCase() === row.description.trim().toLowerCase()
        );
      })
    : [];

  async function handleFile(file: File | undefined) {
    if (!file) return;
    const result = await importer.preview.mutateAsync(file).catch(() => null);
    if (result) setPreview(result);
  }

  const visibleSource = scope === "month"
    ? (data?.monthPage.transactions ?? [])
    : (data?.transactions ?? []);
  const transactions = visibleSource
    .filter((transaction) => filter === "all" || transaction.type === filter)
    .filter((transaction) => transaction.description.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (b.occurredOn ?? "9999").localeCompare(a.occurredOn ?? "9999"));

  async function removeTransaction(id: string) {
    try {
      await remove.mutateAsync({ userId, resource: "transactions", id });
      toast.success("Transaction removed.");
    } catch { /* the hook shows the error */ }
  }

  return (
    <div className={styles.stack}>
      <FinanceStatus isLoading={isLoading} isError={isError} hasData={Boolean(data)}>
        {data ? (
          <>
            <FinanceQuickEntry
              userId={userId}
              accounts={data.accounts}
              categories={data.categories}
              existingTransactions={data.transactions}
              showMoreLink={false}
            />
            <FinanceMonthOpening
              page={data.monthPage}
              currency={data.accounts[0]?.currency ?? "UGX"}
            />
            <FinanceCategoryManager
              userId={userId}
              categories={data.categories}
              transactions={data.transactions}
              budgets={data.budgets}
              recurring={data.recurring}
            />
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>
                    {scope === "month" ? `${data.monthPage.label} records` : "All transactions"}
                  </h2>
                  <p className={styles.panelDescription}>
                    {visibleSource.length} private records in this view. Delete removes a single row.
                  </p>
                </div>
                <div className={styles.actions}>
                  <label className={styles.field}>
                    <span className={styles.label}>Records</span>
                    <select
                      className={styles.select}
                      value={scope}
                      onChange={(event) => setScope(event.target.value as typeof scope)}
                    >
                      <option value="month">{data.monthPage.label} only</option>
                      <option value="all">All history</option>
                    </select>
                  </label>
                  <label className={styles.field}>
                    <span className={styles.label}>Find</span>
                    <input className={styles.input} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search descriptions" />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.label}>Kind</span>
                    <select className={styles.select} value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
                      <option value="all">All kinds</option>
                      {FINANCE_TRANSACTION_TYPES.map((type) => (
                        <option key={type} value={type}>{FINANCE_TRANSACTION_LABELS[type]}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
              <div className={styles.panelBody}>
                <FinanceTransactionTable
                  transactions={transactions}
                  categories={data.categories}
                  accounts={data.accounts}
                  currency={data.accounts[0]?.currency ?? "UGX"}
                  onDelete={removeTransaction}
                  deleteDisabled={!online || remove.isPending}
                />
              </div>
            </section>

            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Detailed entry</h2>
                  <p className={styles.panelDescription}>Use this for loans, transfers, savings goals, notes, and other linked records.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                <TransactionForm
                  userId={userId}
                  accounts={data.accounts}
                  categories={data.categories}
                  debts={data.debts}
                  goals={data.goals}
                />
              </div>
            </section>
          </>
        ) : null}
      </FinanceStatus>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Workbook import</h2>
            <p className={styles.panelDescription}>Preview first. Rows with errors are skipped; warnings stay visible and importable.</p>
          </div>
          {online ? (
            <a className={styles.button} href="/api/workspace/finance/export" download>Export finance JSON</a>
          ) : <button type="button" className={styles.button} disabled>Export finance JSON</button>}
        </div>
        <div className={styles.panelBody}>
          <div className={styles.actions}>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv"
              onChange={(event) => handleFile(event.target.files?.[0])}
              aria-label="Choose workbook"
              disabled={!online || importer.preview.isPending}
            />
            <button type="button" className={styles.button} disabled={!online || importer.preview.isPending} onClick={() => fileRef.current?.click()}>
              {importer.preview.isPending ? "Reading…" : "Preview workbook"}
            </button>
          </div>
          {preview ? (
            <div className={styles.stack}>
              <p className={styles.meta}>
                {preview.rows.length} rows · {preview.issues.length} issue(s) · {preview.fileName}
              </p>
              <p className={styles.meta}>{readyCount} ready to import · {preview.rows.length - readyCount} will be skipped</p>
              {preview.issues.length > 0 ? (
                <div className={styles.warning}>
                  {preview.issues.slice(0, 8).map((issue, index) => (
                    <div key={`${issue.row}-${issue.field}-${index}`}>
                      Row {issue.row}: {issue.message}
                    </div>
                  ))}
                </div>
              ) : null}
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Row</th><th scope="col">Date</th><th scope="col">Kind</th>
                      <th scope="col">Description</th><th scope="col">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, 30).map((row) => (
                      <tr key={`${row.row}-${row.description}-${row.type}`}>
                        <td>{row.row}</td>
                        <td>{row.occurredOn ?? "Needs date"}</td>
                        <td>{FINANCE_TRANSACTION_LABELS[row.type]}</td>
                        <td>{row.description}{row.issues.length ? <span className={styles.errorText}> · review</span> : null}</td>
                        <td className={styles.money}>{formatFinanceMoney(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.button}
                  disabled={!online || importer.commit.isPending || readyCount === 0}
                  onClick={() => importer.commit.mutate(
                    { userId, input: { fileName: preview.fileName, fileHash: preview.fileHash, rows: preview.rows } },
                    { onSuccess: () => setPreview(null) }
                  )}
                >
                  {importer.commit.isPending ? "Importing…" : "Commit import"}
                </button>
                <span className={styles.meta}>Showing the first 30 rows. Import includes eligible rows beyond this preview.</span>
              </div>
              {suspected.length ? (
                <p className={styles.errorText} role="status">
                  {suspected.length} row(s) look identical to records you already have (same kind, amount, date and description). They will still import — review after committing if that might be a mistake.
                </p>
              ) : null}
              <button
                type="button"
                className={styles.textLink}
                disabled={!online || importer.commit.isPending || readyCount === 0}
                onClick={() => importer.commit.mutate(
                  { userId, input: { fileName: preview.fileName, fileHash: preview.fileHash, confirmExactDuplicate: true, rows: preview.rows } },
                  { onSuccess: () => setPreview(null) }
                )}
              >
                Import anyway (re-import this exact file)
              </button>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

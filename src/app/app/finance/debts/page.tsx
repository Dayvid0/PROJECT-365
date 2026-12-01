"use client";

import { toast } from "sonner";
import { FinanceRecordForm, TransactionForm } from "@/components/finance/finance-forms";
import { FinanceStatus } from "@/components/finance/finance-panels";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { formatFinanceDate, formatFinanceMoney } from "@/domain/finance/format";
import { useFinance, useFinanceDelete } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import styles from "@/components/finance/finance.module.css";

export default function FinanceDebtsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const remove = useFinanceDelete();
  const online = useOnlineStatus();
  const currency = data?.accounts[0]?.currency ?? "UGX";

  const fields = [
    { name: "lender", label: "Lender or loan name", type: "text" as const, required: true },
    { name: "originalAmount", label: "Starting principal", type: "number" as const, defaultValue: 0 },
    { name: "interestRateBps", label: "Interest rate (basis points)", type: "number" as const, defaultValue: 0 },
    { name: "loanDate", label: "Loan date", type: "date" as const, nullable: true },
    { name: "dueDate", label: "Due date", type: "date" as const, nullable: true },
    { name: "status", label: "Status", type: "select" as const, options: [
      { value: "needs_details", label: "Needs details" },
      { value: "open", label: "Open" },
      { value: "settled", label: "Settled" },
    ], defaultValue: "needs_details" },
    { name: "notes", label: "Notes", type: "text" as const, nullable: true },
  ];

  const totalOutstanding = data?.debts.reduce((sum, debt) => sum + debt.outstandingBalance, 0) ?? 0;

  return (
    <div className={styles.stack}>
      <FinanceStatus isLoading={isLoading} isError={isError} hasData={Boolean(data)}>
        {data ? (
          <>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Debts & loans</h2>
                  <p className={styles.panelDescription}>Outstanding {formatFinanceMoney(totalOutstanding, currency)}. Borrowing raises cash and liability together — never income.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                {data.debts.length === 0 ? (
                  <p className={styles.meta}>No loans recorded.</p>
                ) : (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr><th scope="col">Loan</th><th scope="col">Outstanding</th><th scope="col">Principal paid</th><th scope="col">Interest paid</th><th scope="col">Status</th><th scope="col">Dates</th></tr>
                      </thead>
                      <tbody>
                        {data.debts.map((debt) => (
                          <tr key={debt.id}>
                            <td>{debt.lender}</td>
                            <td className={styles.money}>{formatFinanceMoney(debt.outstandingBalance, currency)}</td>
                            <td>{formatFinanceMoney(debt.totalPrincipalPaid, currency)}</td>
                            <td>{formatFinanceMoney(debt.totalInterestPaid, currency)}</td>
                            <td><span className={styles.badge}>{debt.status.replaceAll("_", " ")}</span></td>
                            <td className={styles.meta}>
                              {debt.loanDate ? formatFinanceDate(debt.loanDate) : "Loan date unknown"}
                              {debt.dueDate ? ` · due ${formatFinanceDate(debt.dueDate)}` : ""}
                            </td>
                            <td>
                              <button
                                type="button"
                                className={`${styles.button} ${styles.ghostButton}`}
                                disabled={!online || remove.isPending}
                                onClick={() => remove.mutateAsync({ userId, resource: "debts", id: debt.id }).then(() => toast.success("Loan removed.")).catch(() => undefined)}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
            <div className={styles.gridTwo}>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div>
                    <h2 className={styles.panelTitle}>Add a loan</h2>
                    <p className={styles.panelDescription}>Add lender and terms only when you actually know them.</p>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  <FinanceRecordForm userId={userId} resource="debts" fields={fields} submitLabel="Add loan" />
                </div>
              </section>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div>
                    <h2 className={styles.panelTitle}>Record loan movement</h2>
                    <p className={styles.panelDescription}>Principal repayment lowers debt; interest is spending.</p>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  <TransactionForm userId={userId} accounts={data.accounts} categories={data.categories} debts={data.debts} goals={data.goals} />
                </div>
              </section>
            </div>
          </>
        ) : null}
      </FinanceStatus>
    </div>
  );
}

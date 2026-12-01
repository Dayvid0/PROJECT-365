"use client";

import { toast } from "sonner";
import { FinanceRecordForm } from "@/components/finance/finance-forms";
import { FinanceStatus } from "@/components/finance/finance-panels";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { formatFinanceMoney } from "@/domain/finance/format";
import { useFinance, useFinanceDelete } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import styles from "@/components/finance/finance.module.css";

export default function FinanceBudgetsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const remove = useFinanceDelete();
  const online = useOnlineStatus();
  const currency = data?.accounts[0]?.currency ?? "UGX";

  const fields = [
    { name: "scope", label: "Scope", type: "select" as const, options: [{ value: "overall", label: "Overall" }, { value: "category", label: "Category" }], defaultValue: "overall" },
    { name: "categoryId", label: "Category", type: "select" as const, nullable: true, options: (data?.categories ?? []).map((category) => ({ value: category.id, label: category.name })) },
    { name: "period", label: "Period", type: "select" as const, options: [{ value: "monthly", label: "Monthly" }, { value: "weekly", label: "Weekly" }], defaultValue: "monthly" },
    { name: "amount", label: "Plan amount", type: "number" as const, required: true, defaultValue: 0 },
    { name: "startDate", label: "Start date", type: "date" as const, nullable: false, required: true, defaultValue: new Date().toISOString().slice(0, 10) },
    { name: "rollover", label: "Carry recorded surplus", type: "checkbox" as const, defaultValue: false },
    { name: "isActive", label: "Active", type: "checkbox" as const, defaultValue: true },
  ];

  return (
    <div className={styles.stack}>
      <FinanceStatus isLoading={isLoading} isError={isError} hasData={Boolean(data)}>
        {data ? (
          <>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Budgets</h2>
                  <p className={styles.panelDescription}>Plans describe your intention. Going over only produces a warning.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                {data.overview.budgetStatuses.length === 0 ? (
                  <p className={styles.meta}>No budgets yet.</p>
                ) : (
                  <div className={styles.stack}>
                    {data.overview.budgetStatuses.map((status) => (
                      <div key={status.budget.id}>
                        <div className={styles.meta}>
                          {status.label} · {formatFinanceMoney(status.actual, currency)} of {formatFinanceMoney(status.planned, currency)}
                          {status.rolloverCredit > 0 ? ` · ${formatFinanceMoney(status.rolloverCredit, currency)} carried` : ""}
                          {status.isOver ? <strong className={styles.errorText}> · over plan</strong> : null}
                        </div>
                        <div className={styles.progressTrack}>
                          <div className={`${styles.progressFill} ${status.isOver ? styles.progressOver : ""}`} style={{ width: `${Math.min(100, status.utilisation * 100)}%` }} />
                        </div>
                        <div className={styles.actions}>
                          <button
                            type="button"
                            className={`${styles.button} ${styles.ghostButton}`}
                            disabled={!online || remove.isPending}
                            onClick={() => remove.mutateAsync({ userId, resource: "budgets", id: status.budget.id }).then(() => toast.success("Budget removed.")).catch(() => undefined)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Add a budget</h2>
                  <p className={styles.panelDescription}>Rollover carries only surplus from periods that actually have records.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                <FinanceRecordForm userId={userId} resource="budgets" fields={fields} submitLabel="Add budget" />
              </div>
            </section>
          </>
        ) : null}
      </FinanceStatus>
    </div>
  );
}

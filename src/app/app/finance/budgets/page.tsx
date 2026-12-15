"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FinanceRecordForm } from "@/components/finance/finance-forms";
import { FinanceStatus } from "@/components/finance/finance-panels";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { formatFinanceMoney } from "@/domain/finance/format";
import { useFinance, useFinanceDelete } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import styles from "@/components/finance/finance.module.css";

type BudgetStrategyMode = "rollover" | "zero_based";

export default function FinanceBudgetsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const remove = useFinanceDelete();
  const online = useOnlineStatus();
  const currency = data?.accounts[0]?.currency ?? "UGX";
  const [strategy, setStrategy] = useState<BudgetStrategyMode>("rollover");

  const fields = [
    { name: "scope", label: "Scope", type: "select" as const, options: [{ value: "overall", label: "Overall" }, { value: "category", label: "Category" }], defaultValue: "overall" },
    { name: "categoryId", label: "Category", type: "select" as const, nullable: true, options: (data?.categories ?? []).map((category) => ({ value: category.id, label: category.name })) },
    { name: "period", label: "Period", type: "select" as const, options: [{ value: "monthly", label: "Monthly" }, { value: "weekly", label: "Weekly" }], defaultValue: "monthly" },
    { name: "amount", label: "Plan amount", type: "number" as const, required: true, defaultValue: 0 },
    { name: "startDate", label: "Start date", type: "date" as const, nullable: false, required: true, defaultValue: new Date().toISOString().slice(0, 10) },
    { name: "rollover", label: "Carry recorded surplus", type: "checkbox" as const, defaultValue: strategy === "rollover" },
    { name: "isActive", label: "Active", type: "checkbox" as const, defaultValue: true },
  ];

  const statuses = data?.overview.budgetStatuses ?? [];
  const categoryStatuses = statuses.filter((s) => s.budget.scope === "category");
  const totalPlanned = (categoryStatuses.length > 0 ? categoryStatuses : statuses).reduce((sum, s) => sum + s.planned, 0);
  const totalActual = (categoryStatuses.length > 0 ? categoryStatuses : statuses).reduce((sum, s) => sum + s.actual, 0);
  const totalRemaining = totalPlanned - totalActual;
  const monthIncome = (data?.monthPage.transactions ?? [])
    .filter((tx) => tx.type === "income")
    .reduce((sum, tx) => sum + tx.amount, 0);
  const unassignedIncome = monthIncome - totalPlanned;

  const categoryNameById = new Map((data?.categories ?? []).map((c) => [c.id, c.name]));
  const topCategories = [...(data?.overview.categoryBreakdown ?? [])]
    .sort((a, b) => b.value - a.value)
    .slice(0, 6)
    .map((cat) => ({
      ...cat,
      displayLabel: categoryNameById.get(cat.label) ?? cat.label,
    }));
  const maxCategoryAmount = topCategories[0]?.value ?? 0;

  return (
    <div className={styles.stack}>
      <FinanceStatus isLoading={isLoading} isError={isError} hasData={Boolean(data)}>
        {data ? (
          <>
            <div className={styles.openingGrid} aria-label="Budget summary">
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>Total planned</span>
                <span className={styles.openingValue}>{formatFinanceMoney(totalPlanned, currency)}</span>
              </div>
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>Recorded spend</span>
                <span className={styles.openingValue}>{formatFinanceMoney(totalActual, currency)}</span>
              </div>
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>{totalRemaining >= 0 ? "Remaining" : "Over plan"}</span>
                <span className={styles.openingValue}>{formatFinanceMoney(Math.abs(totalRemaining), currency)}</span>
              </div>
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>
                  {strategy === "zero_based" ? "Unassigned income" : "Month income"}
                </span>
                <span className={styles.openingValue}>
                  {formatFinanceMoney(strategy === "zero_based" ? unassignedIncome : monthIncome, currency)}
                </span>
              </div>
            </div>

            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Budget strategy</h2>
                  <p className={styles.panelDescription}>
                    {strategy === "zero_based"
                      ? "Zero-based view: compare your recorded income against total planned allocations so every unit has a job."
                      : "Carry-over view: budgets with rollover checked carry forward unused surplus from periods that had records."}
                  </p>
                </div>
                <div className={styles.actions}>
                  <button
                    type="button"
                    aria-pressed={strategy === "rollover"}
                    className={`${styles.button} ${strategy === "rollover" ? "" : styles.ghostButton}`}
                    onClick={() => setStrategy("rollover")}
                  >
                    Carry-over
                  </button>
                  <button
                    type="button"
                    aria-pressed={strategy === "zero_based"}
                    className={`${styles.button} ${strategy === "zero_based" ? "" : styles.ghostButton}`}
                    onClick={() => setStrategy("zero_based")}
                  >
                    Zero-based
                  </button>
                </div>
              </div>
              {strategy === "zero_based" ? (
                <div className={styles.panelBody}>
                  <p className={styles.meta}>
                    Recorded income this month: <strong>{formatFinanceMoney(monthIncome, currency)}</strong>
                    {" · "}Planned across budgets: <strong>{formatFinanceMoney(totalPlanned, currency)}</strong>
                    {" · "}
                    {unassignedIncome > 0 ? (
                      <span>{formatFinanceMoney(unassignedIncome, currency)} still unassigned.</span>
                    ) : unassignedIncome < 0 ? (
                      <strong className={styles.errorText}>{formatFinanceMoney(Math.abs(unassignedIncome), currency)} over recorded income.</strong>
                    ) : (
                      <strong>Balanced to zero.</strong>
                    )}
                  </p>
                </div>
              ) : null}
            </section>

            <div className={styles.gridTwo}>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div>
                    <h2 className={styles.panelTitle}>Planned vs. actual</h2>
                    <p className={styles.panelDescription}>Plans describe your intention. Going over only produces a warning.</p>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  {statuses.length === 0 ? (
                    <p className={styles.meta}>No budgets yet.</p>
                  ) : (
                    <div className={styles.stack}>
                      {statuses.map((status) => (
                        <div key={status.budget.id}>
                          <div className={styles.meta} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                            <span>
                              <strong>{status.label}</strong>
                              {status.rolloverCredit > 0 ? ` · +${formatFinanceMoney(status.rolloverCredit, currency)} carried` : ""}
                              {status.isOver ? <strong className={styles.errorText}> · over plan</strong> : null}
                            </span>
                            <span className={styles.money}>
                              {formatFinanceMoney(status.actual, currency)} / {formatFinanceMoney(status.planned, currency)}
                            </span>
                          </div>
                          <div className={styles.progressTrack}>
                            <div className={`${styles.progressFill} ${status.isOver ? styles.progressOver : ""}`} style={{ width: `${Math.min(100, status.utilisation * 100)}%` }} />
                          </div>
                          <div className={styles.actions} style={{ marginTop: 6 }}>
                            <span className={styles.meta}>
                              {status.remaining >= 0
                                ? `${formatFinanceMoney(status.remaining, currency)} left`
                                : `${formatFinanceMoney(Math.abs(status.remaining), currency)} over`}
                              {" · "}{Math.round(status.utilisation * 100)}%
                            </span>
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
                    <h2 className={styles.panelTitle}>Top spending categories</h2>
                    <p className={styles.panelDescription}>Largest to smallest recorded spending for this period.</p>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  {topCategories.length === 0 ? (
                    <p className={styles.meta}>No categorised spending recorded in this period.</p>
                  ) : (
                    <div className={styles.stack}>
                      {topCategories.map((cat) => {
                        const pct = maxCategoryAmount > 0 ? Math.round((cat.value / maxCategoryAmount) * 100) : 0;
                        return (
                          <div key={cat.label}>
                            <div className={styles.meta} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                              <strong>{cat.displayLabel}</strong>
                              <span className={styles.money}>{formatFinanceMoney(cat.value, currency)}</span>
                            </div>
                            <div className={styles.progressTrack}>
                              <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>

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

"use client";

import { toast } from "sonner";
import {
  FINANCE_CADENCE_OPTIONS,
  FinanceRecordForm,
  TransactionForm,
} from "@/components/finance/finance-forms";
import { FinanceStatus } from "@/components/finance/finance-panels";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { financeProgress, formatFinanceDate, formatFinanceMoney } from "@/domain/finance/format";
import { useFinance, useFinanceDelete } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import styles from "@/components/finance/finance.module.css";

export default function FinanceGoalsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const remove = useFinanceDelete();
  const online = useOnlineStatus();
  const currency = data?.accounts[0]?.currency ?? "UGX";

  const fields = [
    { name: "name", label: "Goal", type: "text" as const, required: true },
    { name: "targetAmount", label: "Target", type: "number" as const, required: true },
    { name: "openingSaved", label: "Already saved", type: "number" as const, defaultValue: 0 },
    { name: "targetDate", label: "Target date", type: "date" as const, nullable: true },
    { name: "contributionFrequency", label: "Contribution rhythm", type: "select" as const, options: FINANCE_CADENCE_OPTIONS, defaultValue: "monthly" },
    { name: "contributionAmount", label: "Planned contribution", type: "number" as const, defaultValue: 0 },
    { name: "position", label: "Order", type: "number" as const, defaultValue: 0 },
  ];

  return (
    <div className={styles.stack}>
      <FinanceStatus isLoading={isLoading} isError={isError} hasData={Boolean(data)}>
        {data ? (
          <>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Savings goals</h2>
                  <p className={styles.panelDescription}>Progress comes from recorded allocations, not from an estimate.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                {data.goals.length === 0 ? (
                  <p className={styles.meta}>No goals yet. Add one, then record a savings allocation.</p>
                ) : (
                  <div className={styles.stack}>
                    {data.goals.map((goal) => {
                      const progress = financeProgress(goal.currentSaved, goal.targetAmount);
                      return (
                        <div key={goal.id}>
                          <div className={styles.meta}>
                            <strong>{goal.name}</strong> · {formatFinanceMoney(goal.currentSaved, currency)} of {formatFinanceMoney(goal.targetAmount, currency)} · {Math.round(progress * 100)}%
                            {goal.targetDate ? ` · by ${formatFinanceDate(goal.targetDate)}` : ""}
                          </div>
                          <div className={styles.progressTrack}>
                            <div className={styles.progressFill} style={{ width: `${progress * 100}%` }} />
                          </div>
                          <div className={styles.actions}>
                            <button
                              type="button"
                              className={`${styles.button} ${styles.ghostButton}`}
                              disabled={!online || remove.isPending}
                              onClick={() => remove.mutateAsync({ userId, resource: "goals", id: goal.id }).then(() => toast.success("Goal removed.")).catch(() => undefined)}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Add a goal</h2>
                  <p className={styles.panelDescription}>Targets are yours; Daymark does not suggest amounts or push you.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                <FinanceRecordForm userId={userId} resource="goals" fields={fields} submitLabel="Add goal" />
              </div>
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Record a savings allocation</h2>
                  <p className={styles.panelDescription}>Choose “Savings allocation”, a goal, and a destination account.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                <TransactionForm userId={userId} accounts={data.accounts} categories={data.categories} debts={data.debts} goals={data.goals} />
              </div>
            </section>
          </>
        ) : null}
      </FinanceStatus>
    </div>
  );
}

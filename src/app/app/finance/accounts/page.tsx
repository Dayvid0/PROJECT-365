"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  FINANCE_ACCOUNT_TYPE_OPTIONS,
  FINANCE_CADENCE_OPTIONS,
  FinanceRecordForm,
} from "@/components/finance/finance-forms";
import { FinanceStatus } from "@/components/finance/finance-panels";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { FINANCE_TRANSACTION_LABELS } from "@/domain/finance/constants";
import { formatFinanceMoney } from "@/domain/finance/format";
import type { FinanceAccount } from "@/domain/finance/types";
import { useFinance, useFinanceDelete, useFinanceWrite } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import styles from "@/components/finance/finance.module.css";

export default function FinanceAccountsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const remove = useFinanceDelete();
  const write = useFinanceWrite();
  const online = useOnlineStatus();
  const currency = data?.accounts[0]?.currency ?? "UGX";
  const [editingOpening, setEditingOpening] = useState<{ id: string; value: string } | null>(null);

  async function saveOpening(account: FinanceAccount) {
    const parsed = Math.round(Number(editingOpening?.value));
    if (!Number.isFinite(parsed) || parsed < 0) {
      toast.error("Opening balance must be a whole number of zero or more.");
      return;
    }
    try {
      await write.mutateAsync({
        userId,
        resource: "accounts",
        id: account.id,
        data: { openingBalance: parsed },
      });
      toast.success("Opening balance updated.");
      setEditingOpening(null);
    } catch {
      // The mutation hook surfaces the error.
    }
  }

  const accountFields = [
    { name: "name", label: "Account name", type: "text" as const, required: true },
    { name: "type", label: "Type", type: "select" as const, options: FINANCE_ACCOUNT_TYPE_OPTIONS, defaultValue: "cash" },
    { name: "currency", label: "Currency", type: "text" as const, defaultValue: currency },
    { name: "openingBalance", label: "Opening balance", type: "number" as const, defaultValue: 0 },
  ];

  const recurringFields = [
    { name: "name", label: "Rule name", type: "text" as const, required: true },
    { name: "type", label: "Kind", type: "select" as const, options: Object.entries(FINANCE_TRANSACTION_LABELS).map(([value, label]) => ({ value, label })), defaultValue: "expense" },
    { name: "accountId", label: "Account", type: "select" as const, required: true, options: (data?.accounts ?? []).map((account) => ({ value: account.id, label: account.name })) },
    { name: "amount", label: "Amount", type: "number" as const, required: true },
    { name: "cadence", label: "Cadence", type: "select" as const, options: FINANCE_CADENCE_OPTIONS, defaultValue: "monthly" },
    { name: "nextRunDate", label: "Next expected date", type: "date" as const, required: true, defaultValue: new Date().toISOString().slice(0, 10) },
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
                  <h2 className={styles.panelTitle}>Accounts</h2>
                  <p className={styles.panelDescription}>These are recorded balances, not live bank or mobile money balances. Tap an opening balance to edit it; lifetime balances rederive from the ledger.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Opening</th><th scope="col">Lifetime</th><th scope="col" /></tr>
                    </thead>
                    <tbody>
                      {data.accounts.map((account) => (
                        <tr key={account.id}>
                          <td>{account.name}{account.isSample ? <span className={styles.badge}>workbook</span> : null}</td>
                          <td>{account.type.replaceAll("_", " ")}</td>
                          <td>
                            {editingOpening?.id === account.id ? (
                              <form
                                className={styles.categoryEdit}
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  void saveOpening(account);
                                }}
                              >
                                <input
                                  className={styles.input}
                                  type="number"
                                  min="0"
                                  step="1"
                                  autoFocus
                                  disabled={!online}
                                  value={editingOpening.value}
                                  onChange={(event) =>
                                    setEditingOpening({ id: account.id, value: event.target.value })
                                  }
                                  aria-label={`Opening balance for ${account.name}`}
                                />
                                <button type="submit" className={styles.button} disabled={!online || write.isPending}>
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className={cn(styles.button, styles.ghostButton)}
                                  onClick={() => setEditingOpening(null)}
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                className={styles.textLink}
                                disabled={!online}
                                title="Edit opening balance"
                                onClick={() =>
                                  setEditingOpening({ id: account.id, value: String(account.openingBalance) })
                                }
                              >
                                {formatFinanceMoney(account.openingBalance, account.currency)}
                              </button>
                            )}
                          </td>
                          <td className={styles.money}>{formatFinanceMoney(account.currentBalance, account.currency)}</td>
                          <td>
                            <button
                              type="button"
                              className={`${styles.button} ${styles.ghostButton}`}
                              disabled={!online || remove.isPending}
                              onClick={() => remove.mutateAsync({ userId, resource: "accounts", id: account.id }).then(() => toast.success("Account removed.")).catch(() => undefined)}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
            <div className={styles.gridTwo}>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div><h2 className={styles.panelTitle}>Add an account</h2><p className={styles.panelDescription}>Start from a balance you know; nothing is fetched automatically.</p></div>
                </div>
                <div className={styles.panelBody}>
                  <FinanceRecordForm userId={userId} resource="accounts" fields={accountFields} submitLabel="Add account" />
                </div>
              </section>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div><h2 className={styles.panelTitle}>Recurring records</h2><p className={styles.panelDescription}>Reminders only. Nothing is posted automatically.</p></div>
                </div>
                <div className={styles.panelBody}>
                  {data.recurring.length === 0 ? <p className={styles.meta}>No recurring rules.</p> : (
                    <div className={styles.stack}>
                      {data.recurring.map((rule) => {
                        const account = data.accounts.find(({ id }) => id === rule.accountId);
                        return (
                          <div key={rule.id} className={styles.meta}>
                            {rule.name} · {FINANCE_TRANSACTION_LABELS[rule.type]} · {account ? formatFinanceMoney(rule.amount, account.currency, "code") : "Amount unavailable"} · {rule.cadence} · next {rule.nextRunDate}
                            <button
                              type="button"
                              className={`${styles.button} ${styles.ghostButton}`}
                              disabled={!online || remove.isPending}
                              onClick={() => remove.mutateAsync({ userId, resource: "recurring", id: rule.id }).then(() => toast.success("Rule removed.")).catch(() => undefined)}
                            >
                              Delete
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className={styles.stack}>
                    <FinanceRecordForm userId={userId} resource="recurring" fields={recurringFields} submitLabel="Add rule" />
                  </div>
                </div>
              </section>
            </div>
          </>
        ) : null}
      </FinanceStatus>
    </div>
  );
}

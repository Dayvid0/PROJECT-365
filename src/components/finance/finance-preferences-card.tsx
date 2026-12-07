"use client";

import { useEffect, useState } from "react";
import { useFinancePreferences, useUpdateFinancePreferences } from "@/lib/hooks/use-finance";
import styles from "@/components/finance/finance.module.css";

export function FinancePreferencesCard({ userId }: { userId: string }) {
  const { data, isLoading, isError } = useFinancePreferences(userId);
  const update = useUpdateFinancePreferences(userId);
  const [currency, setCurrency] = useState("UGX");
  const [startingBalance, setStartingBalance] = useState("0");
  const [currentBalanceAnchor, setCurrentBalanceAnchor] = useState("0");
  const [budgetAnchorDay, setBudgetAnchorDay] = useState("");

  useEffect(() => {
    if (!data?.preferences) return;
    setCurrency(data.preferences.currency);
    setStartingBalance(String(data.preferences.startingBalance));
    setCurrentBalanceAnchor(String(data.preferences.currentBalanceAnchor));
    setBudgetAnchorDay(data.preferences.budgetAnchorDay == null ? "" : String(data.preferences.budgetAnchorDay));
  }, [data?.preferences]);

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Finance preferences</h2>
          <p className={styles.panelDescription}>Currency and balance anchors used by summaries. No automatic scheduling.</p>
        </div>
      </div>
      <div className={styles.panelBody}>
        {isLoading ? <p className={styles.meta}>Loading preferences…</p> : isError ? <p className={styles.errorText}>Could not load preferences.</p> : (
          <form className={styles.stack} onSubmit={(e) => {
            e.preventDefault();
            update.mutate({
              currency: currency.trim() || "UGX",
              startingBalance: Number(startingBalance || 0),
              currentBalanceAnchor: Number(currentBalanceAnchor || 0),
              budgetAnchorDay: budgetAnchorDay.trim() === "" ? null : Number(budgetAnchorDay),
            });
          }}>
            <label className={styles.field}>
              <span className={styles.label}>Currency</span>
              <input className={styles.input} value={currency} onChange={(e) => setCurrency(e.target.value)} maxLength={8} />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Starting balance (integer units)</span>
              <input className={styles.input} type="number" value={startingBalance} onChange={(e) => setStartingBalance(e.target.value)} />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Current balance anchor (integer units)</span>
              <input className={styles.input} type="number" value={currentBalanceAnchor} onChange={(e) => setCurrentBalanceAnchor(e.target.value)} />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Budget anchor day (1-31, optional)</span>
              <input className={styles.input} type="number" min={1} max={31} value={budgetAnchorDay} onChange={(e) => setBudgetAnchorDay(e.target.value)} />
            </label>
            <div>
              <button type="submit" className={styles.button} disabled={update.isPending}>Save preferences</button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

import Link from "next/link";
import { formatFinanceMoney } from "@/domain/finance/format";
import type { FinanceSummary } from "@/domain/finance/types";
import { cn } from "@/lib/utils";

export function FinanceAccountsLink() {
  return <Link className="rounded-sm text-sm font-medium text-[var(--label-accent)] underline underline-offset-4" href="/app/finance/accounts">Finance Accounts</Link>;
}

export function FinanceSummaryContent({ summary, compact = false }: { summary?: FinanceSummary; compact?: boolean }) {
  const balances = summary?.state === "available" ? [
    ["All-account balance", summary.allAccountBalance],
    ["Liquid balance", summary.liquidBalance],
    ["Upcoming obligations · 30 days", summary.upcomingObligations30d],
    ["Liquid after obligations", summary.liquidAfterObligations],
  ] as const : null;

  return (
    <div className="space-y-3">
      {balances && summary?.state === "available" ? (
        <>
          <dl className={compact ? "space-y-2" : "grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4"}>
            {balances.map(([label, amount]) => (
              <div key={label} className={compact ? "flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5" : "min-w-0 space-y-1.5"}>
                <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                <dd className={cn("wrap-anywhere tabular-nums", compact ? "text-sm font-medium" : "font-serif text-2xl font-medium")}>
                  {formatFinanceMoney(amount, summary.currency, "code")}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Recorded in {summary.currency}. Liquid includes cash, bank and mobile money, not savings or other holdings.
            Obligations use the next recorded payment on each recurring expense or debt payment rule ({summary.upcomingCount} upcoming). This is not a safe-to-spend estimate.
          </p>
          {summary.excludedCurrencies.length > 0 ? <p className="text-xs text-muted-foreground">Other currencies excluded ({summary.excludedCurrencies.join(", ")}). No conversion applied.</p> : null}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {summary?.state === "no-accounts" ? "No finance accounts yet. Add an account to see recorded balances."
            : summary?.state === "no-reporting-accounts" ? `No accounts in the reporting currency (${summary.currency}). Accounts in ${summary.excludedCurrencies.join(", ")} are listed separately; no conversion applied.`
            : "Finance summary unavailable. Check your recorded accounts in Finance."}
        </p>
      )}
      <FinanceAccountsLink />
    </div>
  );
}

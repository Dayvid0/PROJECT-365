import type { Metadata } from "next";
import { FinancePeriodProvider } from "@/components/finance/finance-period-context";
import { FinanceShell } from "@/components/finance/finance-shell";

export const metadata: Metadata = {
  title: "Private finance · ETHOS",
  robots: { index: false, follow: false, nocache: true },
};

export default function FinanceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <FinancePeriodProvider>
      <FinanceShell>{children}</FinanceShell>
    </FinancePeriodProvider>
  );
}

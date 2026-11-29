"use client";

import { createContext, useContext, useState } from "react";
import { FINANCE_PERIODS, type FinancePeriod } from "@/domain/finance/types";

interface FinancePeriodValue {
  period: FinancePeriod;
  setPeriod: (period: FinancePeriod) => void;
}

const FinancePeriodContext = createContext<FinancePeriodValue | null>(null);

export function FinancePeriodProvider({ children }: { children: React.ReactNode }) {
  const [period, setPeriodState] = useState<FinancePeriod>("monthly");
  const setPeriod = (next: FinancePeriod) => {
    if (FINANCE_PERIODS.includes(next)) setPeriodState(next);
  };
  return (
    <FinancePeriodContext.Provider value={{ period, setPeriod }}>
      {children}
    </FinancePeriodContext.Provider>
  );
}

export function useFinancePeriod(): FinancePeriodValue {
  const value = useContext(FinancePeriodContext);
  if (!value) throw new Error("useFinancePeriod must be used inside FinancePeriodProvider.");
  return value;
}

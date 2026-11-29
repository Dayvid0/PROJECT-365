"use client";

import { createContext, useContext, useState } from "react";
import { currentFinanceMonth } from "@/domain/finance/calculations";
import { FINANCE_PERIODS, type FinancePeriod } from "@/domain/finance/types";

interface FinancePeriodValue {
  period: FinancePeriod;
  setPeriod: (period: FinancePeriod) => void;
  month: string;
  setMonth: (month: string) => void;
}

const FinancePeriodContext = createContext<FinancePeriodValue | null>(null);

export function FinancePeriodProvider({ children }: { children: React.ReactNode }) {
  const [period, setPeriodState] = useState<FinancePeriod>("monthly");
  const [month, setMonthState] = useState<string>(() => currentFinanceMonth());

  const setPeriod = (next: FinancePeriod) => {
    if (FINANCE_PERIODS.includes(next)) setPeriodState(next);
  };
  const setMonth = (next: string) => {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(next)) setMonthState(next);
  };

  return (
    <FinancePeriodContext.Provider value={{ period, setPeriod, month, setMonth }}>
      {children}
    </FinancePeriodContext.Provider>
  );
}

export function useFinancePeriod(): FinancePeriodValue {
  const value = useContext(FinancePeriodContext);
  if (!value) throw new Error("useFinancePeriod must be used inside FinancePeriodProvider.");
  return value;
}

import { expect, it } from "vitest";
import { formatFinanceMoney } from "./format";

it("shows the ledger's whole-unit amount and the configured currency code", () => {
  expect(formatFinanceMoney(700_000, "UGX", "code").replace(/\s/gu, " ")).toBe("UGX 700,000");
  expect(formatFinanceMoney(450_000, "UGX", "code").replace(/\s/gu, " ")).toBe("UGX 450,000");
  expect(formatFinanceMoney(425_000, "UGX", "code").replace(/\s/gu, " ")).toBe("UGX 425,000");
  expect(formatFinanceMoney(50, "EUR", "code").replace(/\s/gu, " ")).toBe("EUR 50");
  expect(formatFinanceMoney(0, "USD", "code").replace(/\s/gu, " ")).toBe("USD 0");
  expect(formatFinanceMoney(-20, "UGX", "code").replace(/\s/gu, " ")).toBe("-UGX 20");
  expect(formatFinanceMoney(12, "LOCAL", "code")).toBe("LOCAL 12");
});

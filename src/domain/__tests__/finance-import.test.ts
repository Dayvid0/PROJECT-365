import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseFinanceWorkbook } from "../finance/import";

describe("finance workbook preview", () => {
  it("preserves complete CSV dates and leaves missing, incomplete, or invalid dates unknown", () => {
    const data = Buffer.from([
      "Finance tracker 2027,",
      "Date,Income",
      "2026-12-01,10",
      "1-Dec-2024,20",
      "01-Dec,30",
      "2026-12,40",
      "2026-02-30,50",
      ",60",
    ].join("\n"));

    const { rows } = parseFinanceWorkbook(data, "finance.csv");

    expect(rows.map(({ occurredOn, occurredAt, datePrecision }) => [occurredOn, occurredAt, datePrecision])).toEqual([
      ["2026-12-01", null, "day"],
      ["2024-12-01", null, "day"],
      [null, null, "unknown"],
      [null, null, "unknown"],
      [null, null, "unknown"],
      [null, null, "unknown"],
    ]);
    expect(rows.slice(2).every(({ issues }) =>
      issues.some((issue) => issue.field === "occurredOn" && issue.level === "warning")
    )).toBe(true);
  });

  it.each([
    { date1904: false, serial: 46_357 },
    { date1904: true, serial: 44_895 },
  ])("preserves a workbook's calendar date with date1904=$date1904", ({ date1904, serial }) => {
    const workbook = XLSX.utils.book_new();
    workbook.Workbook = { WBProps: { date1904 } };
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Date", "Income"],
      [{ t: "n", v: serial + 0.75, z: "d-mmm" }, 10],
      [{ t: "n", v: 0.75, z: "hh:mm" }, 20],
      [serial, 30],
      ["29-Feb-2024", 40],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "Records");
    const bytes: Buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

    const { rows } = parseFinanceWorkbook(bytes, "finance.xlsx");
    expect(rows.map(({ occurredOn, occurredAt }) => [occurredOn, occurredAt])).toEqual([
      ["2026-12-01", null],
      [null, null],
      [null, null],
      ["2024-02-29", null],
    ]);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseProject365Workbook } from "../habit-import";

const WORKBOOK_PATH = "/home/dayvid/Documents/revies/PROJECT 365 (3).xlsx";

function readWorkbookBuffer(): ArrayBuffer {
  const file = readFileSync(WORKBOOK_PATH);
  const copy = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  return copy;
}

describe("PROJECT 365 habit workbook import", () => {
  it("parses the provided workbook without throwing", () => {
    const result = parseProject365Workbook(readWorkbookBuffer());
    expect(result.year).toBe(2026);
    expect(Array.isArray(result.habits)).toBe(true);
    expect(Array.isArray(result.checkIns)).toBe(true);
  });

  it("collects habits from month sheets", () => {
    const result = parseProject365Workbook(readWorkbookBuffer());
    const names = result.habits.map((habit) => habit.name);
    expect(names.length).toBeGreaterThan(0);
    expect(names).toContain("Wake up at 4:30");
    expect(names).toContain("Hydrate (Hot spices glass plus 2 full water bottle)");
  });

  it("collects check-ins dated inside month sheets", () => {
    const result = parseProject365Workbook(readWorkbookBuffer());
    for (const checkIn of result.checkIns) {
      expect(checkIn.date).toMatch(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
      expect([0, 0.5, 1]).toContain(checkIn.status);
      expect(checkIn.value == null || checkIn.value > 0).toBe(true);
      expect(checkIn.excused === undefined || typeof checkIn.excused === "boolean").toBe(true);
    }
    expect(result.checkIns.length).toBeGreaterThan(0);
  });

  it("maps completed and missed check-ins to valid statuses", () => {
    const result = parseProject365Workbook(readWorkbookBuffer());
    const completed = result.checkIns.filter((checkIn) => checkIn.status === 1);
    const missed = result.checkIns.filter((checkIn) => checkIn.status === 0);
    const excused = result.checkIns.filter((checkIn) => checkIn.excused);
    expect(completed.length).toBeGreaterThan(0);
    expect(missed.length).toBeGreaterThan(0);
    expect(excused.length).toBeGreaterThan(0);
  });
});

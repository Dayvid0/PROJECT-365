import * as XLSX from "xlsx";
import type { HabitCategory, HabitStatus } from "./types";

export interface ImportedCheckIn {
  habitName: string;
  date: string;
  status: HabitStatus;
  value?: number | null;
}

export interface ImportedHabit {
  name: string;
  category: HabitCategory;
  checkIns: ImportedCheckIn[];
}

export interface HabitWorkbookImport {
  year: number;
  habits: ImportedHabit[];
  checkIns: ImportedCheckIn[];
}

const MONTH_NAMES = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

function monthFromSheetName(name: string): { year: number; month: number } | null {
  const index = MONTH_NAMES.indexOf(name.trim().toUpperCase());
  if (index < 0) return null;
  return { year: 2026, month: index + 1 };
}

function categorize(habitName: string): HabitCategory {
  const lower = habitName.toLowerCase();
  if (/(hydrat|sleep|workout|run|exercise|fitness|diet|sober|weight|health|gym)/.test(lower)) {
    return "health";
  }
  if (/(read|study|learn|language|course|ai|python|meditat|prayer|gratitude|focus)/.test(lower)) {
    return "learning";
  }
  if (/(mind|journal|gratitude|reflection|pray|meditat)/.test(lower)) {
    return "mindset";
  }
  if (/(work|project|client|meeting|report|code|client)/.test(lower)) {
    return "work";
  }
  if (/(chore|clean|organis|organize|space|house|laundry)/.test(lower)) {
    return "routine";
  }
  return "other";
}

/**
 * Parses the PROJECT 365 habit workbook. Month sheets are named JAN..DEC and
 * carry a `Habit` header row followed by day columns; each habit row records a
 * check-in (or progress) per day. Habits and check-ins are returned together so
 * the importer can create schedules and history in one pass.
 */
export function parseProject365Workbook(buffer: ArrayBuffer, year: number = 2026): HabitWorkbookImport {
  const workbook = XLSX.read(buffer, { type: "array" });
  const habitsByName = new Map<string, ImportedHabit>();

  for (const sheetName of workbook.SheetNames) {
    const month = monthFromSheetName(sheetName);
    if (!month) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null, raw: true });
    let headerIndex: number | null = null;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i] as unknown[];
      const first = row?.[0];
      if (typeof first === "string" && first.trim().toLowerCase() === "habit" && row?.[1] != null) {
        headerIndex = i;
        break;
      }
    }
    if (headerIndex == null) continue;

    const headerRow = (rows[headerIndex] ?? []) as unknown[];
    const dayColumns: Array<{ index: number; day: number }> = [];
    for (let i = 1; i < headerRow.length; i += 1) {
      const cell = headerRow[i];
      const day = typeof cell === "number" ? cell : parseInt(String(cell ?? "").replace(/\D/g, ""), 10);
      if (Number.isFinite(day) && day >= 1 && day <= 31) dayColumns.push({ index: i, day });
    }

    for (let i = headerIndex + 1; i < rows.length; i += 1) {
      const row = rows[i] as unknown[];
      const rawName = row?.[0];
      if (typeof rawName !== "string") continue;
      const habitName = rawName.trim();
      if (!habitName) continue;
      if (/^(completion rate|failure rate)$/i.test(habitName)) continue;

      let habit = habitsByName.get(habitName);
      if (!habit) {
        habit = { name: habitName, category: categorize(habitName), checkIns: [] };
        habitsByName.set(habitName, habit);
      }

      for (const { index, day } of dayColumns) {
        const cell = row?.[index];
        const value = typeof cell === "number" ? cell : Number(cell);
        if (!Number.isFinite(value) || value <= 0) continue;
        const date = `${month.year}-${String(month.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        habit.checkIns.push({ habitName, date, status: value >= 1 ? 1 : 0.5, value });
      }
    }
  }

  const habits = [...habitsByName.values()];
  const allCheckIns = habits.flatMap((habit) => habit.checkIns);
  const seen = new Set<string>();
  const checkIns = allCheckIns.filter((checkIn) => {
    const key = `${checkIn.habitName}:${checkIn.date}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { year, habits, checkIns };
}

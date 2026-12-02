import * as XLSX from "xlsx";
import { daysInMonth, formatDateKey } from "./schedule";
import type { HabitCategory, HabitStatus } from "./types";

export interface ImportedCheckIn {
  habitName: string;
  date: string;
  status: HabitStatus;
  value: number | null;
  excused: boolean;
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

const MONTH_ALIASES: Record<string, number> = {
  JAN: 1,
  JANUARY: 1,
  FEB: 2,
  FEBRUARY: 2,
  MAR: 3,
  MARCH: 3,
  APR: 4,
  APRIL: 4,
  MAY: 5,
  JUN: 6,
  JUNE: 6,
  JUL: 7,
  JULY: 7,
  AUG: 8,
  AUGUST: 8,
  SEP: 9,
  SEPT: 9,
  SEPTEMBER: 9,
  OCT: 10,
  OCTOBER: 10,
  NOV: 11,
  NOVEMBER: 11,
  DEC: 12,
  DECEMBER: 12,
};

function monthFromSheetName(name: string): number | null {
  const key = name.trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (!key) return null;
  const mapped = MONTH_ALIASES[key] ?? MONTH_ALIASES[key.slice(0, 3)];
  return mapped ?? null;
}

function categorize(habitName: string): HabitCategory {
  const lower = habitName.toLowerCase();
  if (/(hydrat|sleep|workout|run|exercise|fitness|diet|sober|weight|health|gym|shower|brush)/.test(lower)) {
    return "health";
  }
  if (/(read|study|learn|language|course|ai|python|meditat|prayer|gratitude|focus|podcast|edu)/.test(lower)) {
    return "learning";
  }
  if (/(mind|journal|gratitude|reflection|pray|meditat)/.test(lower)) {
    return "mindset";
  }
  if (/(work|project|client|meeting|report|code|fyp|intern)/.test(lower)) {
    return "work";
  }
  if (/(chore|clean|organis|organize|space|house|laundry)/.test(lower)) {
    return "routine";
  }
  return "other";
}

function isSummaryHabitName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (/^(core day\?|logged\?|progress|category|core\?)$/i.test(trimmed)) return true;
  if (/^week \d+$/i.test(trimmed)) return true;
  if (/^(completion|failure) rate$/i.test(trimmed)) return true;
  if (/^(best|worst) habit$/i.test(trimmed)) return true;
  if (/^monthly progress$/i.test(trimmed)) return true;
  return false;
}

function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell) return "";
  return String(cell.v ?? "").trim();
}

function findHabitHeaderRow(sheet: XLSX.WorkSheet, lastRow: number): number | null {
  for (let r = 0; r <= lastRow; r += 1) {
    const habitCell = sheet[XLSX.utils.encode_cell({ r, c: 0 })];
    const dayCell = sheet[XLSX.utils.encode_cell({ r, c: 1 })];
    const habitText = cellText(habitCell).toLowerCase();
    const dayText = cellText(dayCell);
    if (habitText === "habit" && dayText) return r;
  }
  return null;
}

interface DayColumn {
  column: number;
  day: number;
}

function collectDayColumns(
  sheet: XLSX.WorkSheet,
  headerIndex: number,
  lastColumn: number,
  year: number,
  month: number
): DayColumn[] {
  const monthDays = daysInMonth(year, month);
  const columns: DayColumn[] = [];
  for (let c = 1; c <= lastColumn; c += 1) {
    const cell = sheet[XLSX.utils.encode_cell({ r: headerIndex, c })];
    const text = cellText(cell);
    let day: number | null = null;
    const numeric = /^(\d{1,2})/.exec(text);
    if (numeric) {
      day = Number.parseInt(numeric[1] ?? "", 10);
    } else if (/^[A-Za-z]$/.test(text)) {
      // Week-grid headers only carry a weekday initial; column position stands in
      // for the day-of-month for those sheets.
      day = c;
    }
    if (day === null || day < 1 || day > monthDays) continue;
    columns.push({ column: c, day });
  }
  return columns;
}

function cellStatus(cell: XLSX.CellObject | undefined): { status: HabitStatus; value: number | null; excused: boolean } | null {
  if (!cell) return null;
  if (cell.t === "n") {
    const value = Number(cell.v);
    if (!Number.isFinite(value) || value <= 0) return null;
    return { status: 1, value: Math.round(value), excused: false };
  }
  if (cell.t !== "s") return null;
  const text = cellText(cell);
  if (text === "✔") return { status: 1, value: null, excused: false };
  if (text === "✗") return { status: 0, value: null, excused: false };
  if (text === "⚠") return { status: 0, value: null, excused: true };
  return null;
}

/**
 * Parses the PROJECT 365 habit workbook. Month sheets are named JAN..DEC (with
 * long-name variants such as JUNE / JULY / AUG / SEPT) and carry a `Habit` header
 * row followed by day columns; each habit row records a check-in (or progress)
 * per day. Habits and check-ins are returned together so the importer can create
 * schedules and history in one pass.
 */
export function parseProject365Workbook(buffer: ArrayBuffer, year: number = 2026): HabitWorkbookImport {
  const workbook = XLSX.read(buffer, { type: "array", raw: true, cellDates: false, cellNF: true });
  const habitsByKey = new Map<string, ImportedHabit>();
  const habitOrder: string[] = [];
  const checkIns: ImportedCheckIn[] = [];
  const seenCheckInKeys = new Set<string>();

  for (const sheetName of workbook.SheetNames) {
    const month = monthFromSheetName(sheetName);
    if (month === null) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const range = XLSX.utils.decode_range(sheet["!ref"] ?? "A1:A1");
    const headerIndex = findHabitHeaderRow(sheet, range.e.r);
    if (headerIndex === null) continue;
    const dayColumns = collectDayColumns(sheet, headerIndex, range.e.c, year, month);

    for (let r = headerIndex + 1; r <= range.e.r; r += 1) {
      const name = cellText(sheet[XLSX.utils.encode_cell({ r, c: 0 })]).trim();
      if (!name || isSummaryHabitName(name)) continue;

      const key = name.replace(/\s+/g, " ").trim().toLowerCase();
      let habit = habitsByKey.get(key);
      if (!habit) {
        habit = { name, category: categorize(name), checkIns: [] };
        habitsByKey.set(key, habit);
        habitOrder.push(key);
      }

      for (const { column, day } of dayColumns) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c: column })];
        const parsed = cellStatus(cell);
        if (!parsed) continue;
        const date = formatDateKey(year, month, day);
        const checkInKey = `${key}:${date}`;
        if (seenCheckInKeys.has(checkInKey)) continue;
        seenCheckInKeys.add(checkInKey);
        checkIns.push({
          habitName: name,
          date,
          status: parsed.status,
          value: parsed.value,
          excused: parsed.excused,
        });
        habit.checkIns.push({
          habitName: name,
          date,
          status: parsed.status,
          value: parsed.value,
          excused: parsed.excused,
        });
      }
    }
  }

  const habits: ImportedHabit[] = habitOrder.map((key) => habitsByKey.get(key) as ImportedHabit);

  return { year, habits, checkIns };
}

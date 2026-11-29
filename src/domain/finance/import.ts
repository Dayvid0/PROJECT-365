/**
 * Local-first workbook parsing. Files are read in memory, never uploaded to a
 * third party, and every row keeps its sheet and row number for review.
 */
import * as XLSX from "xlsx";
import type {
  FinanceImportIssue,
  FinanceImportPreview,
  FinanceImportRow,
  FinanceTransactionType,
} from "./types";

const COLUMN_LIMIT = 5000;

const EXPENSE_HEADER_KEYS = [
  ["transport", "transport"],
  ["food", "food"],
  ["health", "health"],
  ["airtime_data", "airtime data"],
  ["entertainment", "entertainment"],
  ["personal_care", "personal care"],
  ["misc", "misc"],
] as const;

interface ColumnMap {
  date: number | null;
  income: number | null;
  loan: number | null;
  savings: number | null;
  debt: number | null;
  expenses: Array<{ key: string; column: number }>;
  detected: Record<string, string | null>;
}

function normalise(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function headerFor(sheet: XLSX.WorkSheet, column: number, row: number): string {
  const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })];
  return cell ? String(cell.v ?? "") : "";
}

function findHeaderRow(sheet: XLSX.WorkSheet, maxRows: number): number {
  for (let row = 0; row < Math.min(maxRows, 12); row += 1) {
    const headers = Array.from({ length: 26 }, (_, column) => normalise(headerFor(sheet, column, row)));
    if (headers.includes("date") && headers.some((header) => header.includes("income"))) return row;
  }
  return -1;
}

function mapColumns(sheet: XLSX.WorkSheet, headerRow: number, maxColumns: number): ColumnMap {
  const result: ColumnMap = {
    date: null,
    income: null,
    loan: null,
    savings: null,
    debt: null,
    expenses: [],
    detected: {},
  };
  for (let column = 0; column < Math.min(maxColumns, 26); column += 1) {
    const header = headerFor(sheet, column, headerRow);
    const key = normalise(header);
    if (!key) continue;
    if (key === "date" && result.date === null) { result.date = column; result.detected.date = header; }
    else if (key.includes("income") && result.income === null) { result.income = column; result.detected.income = header; }
    else if (key.includes("loan") && result.loan === null) { result.loan = column; result.detected.loanReceived = header; }
    else if (key.includes("saving") && result.savings === null) { result.savings = column; result.detected.savings = header; }
    else if (key.includes("debt") && result.debt === null) { result.debt = column; result.detected.debtRepayment = header; }
    else {
      for (const [expenseKey, phrase] of EXPENSE_HEADER_KEYS) {
        if (key.includes(phrase)) {
          result.expenses.push({ key: expenseKey, column });
          result.detected[expenseKey] = header;
          break;
        }
      }
    }
  }
  return result;
}

function parseDate(value: unknown, referenceYear: number | null): { occurredOn: string | null; occurredAt: number | null; precision: "day" | "unknown"; warning: string | null } {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return {
      occurredOn: value.toISOString().slice(0, 10),
      occurredAt: null,
      precision: "day",
      warning: null,
    };
  }
  if (typeof value === "number") {
    const converted = XLSX.SSF.parse_date_code(value);
    if (converted?.y && converted.m && converted.d) {
      const occurredOn = `${converted.y}-${String(converted.m).padStart(2, "0")}-${String(converted.d).padStart(2, "0")}`;
      return { occurredOn, occurredAt: null, precision: "day", warning: null };
    }
  }
  if (typeof value === "string" && value.trim()) {
    const text = value.trim();
    let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (match) return { occurredOn: text, occurredAt: null, precision: "day", warning: null };
    match = /^(\d{1,2})[-/]([A-Za-z]{3})/.exec(text);
    if (match) {
      const months: Record<string, string> = {
        jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
        jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
      };
      const month = months[match[2]!.toLowerCase()];
      if (month && referenceYear) {
        const year = String(referenceYear);
        return {
          occurredOn: `${year}-${month}-${match[1]!.padStart(2, "0")}`,
          occurredAt: null,
          precision: "day",
          warning: /20\d{2}/.test(text)
            ? null
            : `Year taken from the workbook title (${year}); the row itself had no year.`,
        };
      }
    }
    return { occurredOn: null, occurredAt: null, precision: "unknown", warning: "Date could not be read; record stays marked Needs date." };
  }
  return { occurredOn: null, occurredAt: null, precision: "unknown", warning: "No date in this row; record stays marked Needs date." };
}

function findReferenceYear(workbook: XLSX.WorkBook): number | null {
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        const match = /(20\d{2})/.exec(String(sheet[XLSX.utils.encode_cell({ r: row, c: column })]?.v ?? ""));
        if (match) return Number(match[1]);
      }
    }
  }
  return null;
}

function numericValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value) : null;
  if (typeof value === "string" && value.trim()) {
    const cleaned = value.replace(/[,\s]/g, "");
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }
  return null;
}

function typeAndCategory(key: string): { type: FinanceTransactionType; category: string | null; description: string } {
  switch (key) {
    case "income": return { type: "income", category: "earned_income", description: "Income" };
    case "loan": return { type: "loan_received", category: "loans_received", description: "Loan received" };
    case "savings": return { type: "savings_allocation", category: "savings", description: "Savings allocation" };
    case "debt": return { type: "loan_repayment", category: null, description: "Debt principal repayment" };
    default: {
      const label = EXPENSE_HEADER_KEYS.find(([expenseKey]) => expenseKey === key)?.[1] ?? key;
      return { type: "expense", category: key, description: label.replace(/\b\w/g, (letter) => letter.toUpperCase()) };
    }
  }
}

export function parseFinanceWorkbook(
  data: ArrayBuffer | Uint8Array | Buffer,
  fileName: string
): FinanceImportPreview {
  const workbook = XLSX.read(data, { type: "array", cellDates: true });
  const rows: FinanceImportRow[] = [];
  const issues: FinanceImportIssue[] = [];
  const referenceYear = findReferenceYear(workbook);
  let detectedColumns: Record<string, string | null> = {};

  for (const sheetName of workbook.SheetNames) {
    if (normalise(sheetName).includes("summary")) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const range = XLSX.utils.decode_range(sheet["!ref"] ?? "A1:A1");
    const headerRow = findHeaderRow(sheet, range.e.r + 1);
    if (headerRow < 0) continue;
    const columns = mapColumns(sheet, headerRow, range.e.c + 1);
    if (!columns.income && !columns.loan && columns.expenses.length === 0) continue;
    if (Object.keys(detectedColumns).length === 0) detectedColumns = columns.detected;

    for (let rowIndex = headerRow + 1; rowIndex <= range.e.r; rowIndex += 1) {
      if (rows.length >= COLUMN_LIMIT) break;
      const dateCell = columns.date === null ? undefined : sheet[XLSX.utils.encode_cell({ r: rowIndex, c: columns.date })];
      const date = parseDate(dateCell?.v, referenceYear);
      const candidates: Array<{ key: string; column: number | null }> = [
        ...columns.expenses.map((entry) => ({ key: entry.key, column: entry.column })),
        { key: "income", column: columns.income },
        { key: "loan", column: columns.loan },
        { key: "savings", column: columns.savings },
        { key: "debt", column: columns.debt },
      ];
      for (const candidate of candidates) {
        if (candidate.column === null) continue;
        const raw = sheet[XLSX.utils.encode_cell({ r: rowIndex, c: candidate.column })]?.v;
        if (raw === undefined || raw === null || raw === "") continue;
        const amount = numericValue(raw);
        if (amount === null || amount === 0) continue;
        const rowNumber = rowIndex + 1;
        const details = typeAndCategory(candidate.key);
        const rowIssues: FinanceImportIssue[] = [];
        if (date.warning) {
          rowIssues.push({ row: rowNumber, field: "occurredOn", level: "warning", message: date.warning });
        }
        if (amount < 0) {
          rowIssues.push({ row: rowNumber, field: "amount", level: "error", message: "Negative values need manual review before import." });
        }
        rows.push({
          row: rowNumber,
          occurredOn: date.occurredOn,
          occurredAt: date.occurredAt,
          datePrecision: date.precision,
          type: details.type,
          amount: Math.abs(amount),
          category: details.category,
          account: "Cash",
          description: `${details.description} · ${sheetName.trim()}`,
          merchant: null,
          sourceSheet: sheetName.trim(),
          issues: rowIssues,
        });
        issues.push(...rowIssues);
      }
    }
  }

  return { fileName, rows, issues, detectedColumns };
}

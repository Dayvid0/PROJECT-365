import { CATEGORY_COLORS } from "@/lib/constants";
import { parseProject365Workbook } from "@/domain/habit-import";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import type { ScheduleExceptionInput, UpsertLogsInput } from "@/domain/validation";

export interface HabitImportResult {
  habits: number;
  checkIns: number;
  schedules: number;
  excused: number;
}

const EXCUSED_REASON = "Excused — outside my control (PROJECT 365 ⚠)";

interface PendingException {
  habitId: string;
  startDate: string;
  endDate: string;
  kind: "skip" | "planned_break";
  reason: string | null;
}

/**
 * Imports habits, schedules and check-ins from a parsed PROJECT 365 workbook.
 * Existing habits are reused by normalised name; new habits get a daily schedule
 * seeded from their first imported check-in. Excused days (⚠) become schedule
 * exceptions so they are never scored as missed check-ins.
 */
export async function importHabitsFromWorkbook(
  userId: string,
  buffer: ArrayBuffer
): Promise<HabitImportResult> {
  const parsed = parseProject365Workbook(buffer, 2026);
  const habits = await workspaceRepository.listHabits(userId);
  const habitIds = new Map<string, string>();
  let createdHabits = 0;

  for (const imported of parsed.habits) {
    const key = imported.name.replace(/\s+/g, " ").trim().toLowerCase();
    const existing = habits.find(
      (habit) => habit.name.replace(/\s+/g, " ").trim().toLowerCase() === key
    );
    if (existing) {
      habitIds.set(key, existing.id);
      continue;
    }
    const firstCheckIn = imported.checkIns[0]?.date ?? `${parsed.year}-01-01`;
    const created = await workspaceRepository.createHabit(userId, {
      name: imported.name,
      description: null,
      category: imported.category,
      color: CATEGORY_COLORS[imported.category] ?? "#6B7280",
      order: habits.length,
      isActive: true,
      kind: "check_in",
      targetValue: null,
      unit: null,
      targetDurationSeconds: null,
      schedule: {
        cadence: "daily",
        weekdays: [],
        timesPerWeek: null,
        intervalDays: null,
        monthDay: null,
        timesPerDay: 1,
        targetValue: null,
        unit: null,
        targetDurationSeconds: null,
        dayStartMinute: 0,
        timezone: (await workspaceRepository.getProfile(userId)).timezone,
        effectiveFrom: firstCheckIn,
        anchorDate: firstCheckIn,
      },
    });
    createdHabits += 1;
    habitIds.set(key, created.id);
  }

  const logs: UpsertLogsInput = [];
  const exceptions: PendingException[] = [];
  let excusedCount = 0;
  for (const imported of parsed.habits) {
    const key = imported.name.replace(/\s+/g, " ").trim().toLowerCase();
    const habitId = habitIds.get(key);
    if (!habitId) continue;
    for (const checkIn of imported.checkIns) {
      if (checkIn.excused) {
        exceptions.push({
          habitId,
          startDate: checkIn.date,
          endDate: checkIn.date,
          kind: "skip",
          reason: EXCUSED_REASON,
        });
        excusedCount += 1;
        continue;
      }
      logs.push({
        habitId,
        date: checkIn.date,
        status: checkIn.status,
        value: checkIn.value,
        source: "import",
        updatedAt: `${checkIn.date}T23:59:59.000Z`,
        occurrence: 1,
      });
    }
  }

  for (const exception of exceptions) {
    const input: ScheduleExceptionInput = {
      startDate: exception.startDate,
      endDate: exception.endDate,
      kind: exception.kind,
      reason: exception.reason,
    };
    await workspaceRepository.createException(userId, exception.habitId, input);
  }

  let importedCheckIns = 0;
  for (let i = 0; i < logs.length; i += 1000) {
    const batch = logs.slice(i, i + 1000);
    await workspaceRepository.upsertLogs(userId, batch);
    importedCheckIns += batch.length;
  }

  return {
    habits: createdHabits,
    checkIns: importedCheckIns,
    schedules: createdHabits,
    excused: excusedCount,
  };
}

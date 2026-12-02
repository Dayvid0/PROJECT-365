import { CATEGORY_COLORS } from "@/lib/constants";
import { parseProject365Workbook } from "@/domain/habit-import";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import type { UpsertLogsInput } from "@/domain/validation";
export interface HabitImportResult {
  habits: number;
  checkIns: number;
  schedules: number;
}

/**
 * Imports habits, schedules and check-ins from a parsed PROJECT 365 workbook.
 * Existing habits are reused by name; new habits get a daily schedule seeded from
 * their first imported check-in. Check-ins are upserted with source "import".
 */
export async function importHabitsFromWorkbook(
  userId: string,
  buffer: ArrayBuffer
): Promise<HabitImportResult> {
  const parsed = parseProject365Workbook(buffer);
  const habits = await workspaceRepository.listHabits(userId);
  const habitIdByName = new Map<string, string>();
  for (const habit of habits) habitIdByName.set(habit.name, habit.id);

  const timezone = (await workspaceRepository.getProfile(userId)).timezone;
  const fallbackDate = `${parsed.year}-01-01`;

  let createdHabits = 0;
  let createdSchedules = 0;
  for (const imported of parsed.habits) {
    const existingId = habitIdByName.get(imported.name) ?? null;
    if (existingId) {
      habitIdByName.set(imported.name, existingId);
      continue;
    }
    const created = await workspaceRepository.createHabit(userId, {
      name: imported.name,
      description: null,
      category: imported.category,
      color: CATEGORY_COLORS[imported.category] ?? "#6B7280",
      order: habits.filter((habit) => habit.name !== imported.name).length,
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
        timezone,
        effectiveFrom: imported.checkIns[0]?.date ?? fallbackDate,
        anchorDate: imported.checkIns[0]?.date ?? fallbackDate,
      },
    });
    createdHabits += 1;
    habitIdByName.set(imported.name, created.id);
    await workspaceRepository.createScheduleVersion(userId, created.id, {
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
      timezone,
      effectiveFrom: imported.checkIns[0]?.date ?? fallbackDate,
      anchorDate: imported.checkIns[0]?.date ?? fallbackDate,
    });
    createdSchedules += 1;
  }

  const logs: UpsertLogsInput = parsed.checkIns.map((checkIn) => ({
    habitId: habitIdByName.get(checkIn.habitName) ?? "",
    date: checkIn.date,
    status: checkIn.status,
    value: checkIn.value ?? null,
    source: "import",
    updatedAt: `${checkIn.date}T23:59:59.000Z`,
    occurrence: 1,
  }));

  let importedCheckIns = 0;
  for (let i = 0; i < logs.length; i += 1000) {
    const batch = logs.slice(i, i + 1000);
    const count = await workspaceRepository.upsertLogs(userId, batch);
    importedCheckIns += count;
  }

  return { habits: createdHabits, checkIns: importedCheckIns, schedules: createdSchedules };
}

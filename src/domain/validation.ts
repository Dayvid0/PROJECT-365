import { z } from "zod";
import {
  CADENCE_KINDS,
  CHECKIN_SOURCES,
  CIRCLE_ASSIGNABLE_ROLES,
  CIRCLE_REACTION_KINDS,
  HABIT_CATEGORIES,
  HABIT_KINDS,
  PUBLIC_CHALLENGE_STATUSES,
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  SAFETY_CONTROL_KINDS,
  SCHEDULE_EXCEPTION_KINDS,
  SHARE_AUDIENCES,
  SHARE_FIELDS,
  SHARE_FREQUENCIES,
  STREAK_POLICIES,
  TASK_ENERGIES,
  TASK_PRIORITIES,
  TASK_RECURRENCE_FREQUENCIES,
  TASK_STATUSES,
  TASK_TRANSITION_ACTIONS,
} from "@/lib/constants";
import { JOURNAL_INFLUENCES } from "@/domain/journal";
import { weekStartFor } from "@/domain/weekly-review";

export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be YYYY-MM.");

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, "Date must be a real calendar date.");

export const weeklyReviewQuerySchema = z.object({
  week: dateSchema.optional(),
  list: z.literal("weeks").optional(),
});

export const weeklyNoteSchema = z.object({
  week: dateSchema,
  note: z.string().trim().max(2000, "Keep your reflection under 2000 characters."),
});

export type WeeklyNoteInput = z.infer<typeof weeklyNoteSchema>;

export const statusSchema = z.union([
  z.literal(0),
  z.literal(0.5),
  z.literal(1),
]);

export const categorySchema = z.enum(HABIT_CATEGORIES);
export const habitKindSchema = z.enum(HABIT_KINDS);
export const cadenceSchema = z.enum(CADENCE_KINDS);
export const checkInSourceSchema = z.enum(CHECKIN_SOURCES);
export const scheduleExceptionKindSchema = z.enum(SCHEDULE_EXCEPTION_KINDS);

export const hexColorSchema = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Colour must be a hex value.");

export const timezoneSchema = z.string().min(1).max(120).refine((value) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, "Timezone must be a valid IANA identifier.");

export const weekdaysSchema = z
  .array(z.number().int().min(0).max(6))
  .max(7)
  .refine((value) => new Set(value).size === value.length, "Weekdays must be unique.");

const scheduleInputObject = z.object({
  cadence: cadenceSchema.default("daily"),
  weekdays: weekdaysSchema.default([]),
  timesPerWeek: z.number().int().min(1).max(7).nullable().optional(),
  intervalDays: z.number().int().min(1).max(3650).nullable().optional(),
  monthDay: z.number().int().min(1).max(31).nullable().optional(),
  timesPerDay: z.number().int().min(1).max(12).default(1),
  targetValue: z.number().positive().nullable().optional(),
  unit: z.string().trim().min(1).max(32).nullable().optional(),
  targetDurationSeconds: z.number().int().positive().nullable().optional(),
  dayStartMinute: z.number().int().min(0).max(1439).default(0),
  timezone: timezoneSchema.optional(),
  effectiveFrom: dateSchema.optional(),
  anchorDate: dateSchema.optional(),
});

function refineSchedule(
  value: z.infer<typeof scheduleInputObject>,
  context: z.RefinementCtx
): void {
  if (value.cadence === "weekly" && value.weekdays.length === 0 && value.timesPerWeek == null) {
    context.addIssue({
      code: "custom",
      message: "Weekly schedules need weekdays or a times-per-week target.",
    });
  }
  if (value.cadence === "interval" && value.intervalDays == null) {
    context.addIssue({
      code: "custom",
      message: "Interval schedules need an interval in days.",
    });
  }
  if (value.cadence === "monthly" && value.monthDay == null) {
    context.addIssue({
      code: "custom",
      message: "Monthly schedules need a day of the month.",
    });
  }
}

export const scheduleInputSchema = scheduleInputObject.superRefine(refineSchedule);

export const createScheduleVersionSchema = scheduleInputObject
  .extend({ effectiveFrom: dateSchema })
  .superRefine(refineSchedule);

export const scheduleExceptionSchema = z
  .object({
    startDate: dateSchema,
    endDate: dateSchema,
    kind: scheduleExceptionKindSchema,
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .refine((value) => value.endDate >= value.startDate, {
    message: "End date cannot be before the start date.",
  });

export const createHabitSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  description: z.string().trim().max(500).nullable().optional(),
  category: categorySchema,
  color: hexColorSchema,
  order: z.number().int().min(0).max(100_000),
  isActive: z.boolean().default(true),
  kind: habitKindSchema.default("check_in"),
  targetValue: z.number().positive().nullable().optional(),
  unit: z.string().trim().min(1).max(32).nullable().optional(),
  targetDurationSeconds: z.number().int().positive().nullable().optional(),
  schedule: scheduleInputSchema.optional(),
});

export const updateHabitSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    category: categorySchema.optional(),
    color: hexColorSchema.optional(),
    order: z.number().int().min(0).max(100_000).optional(),
    isActive: z.boolean().optional(),
    kind: habitKindSchema.optional(),
    targetValue: z.number().positive().nullable().optional(),
    unit: z.string().trim().min(1).max(32).nullable().optional(),
    targetDurationSeconds: z.number().int().positive().nullable().optional(),
    schedule: scheduleInputSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.");

export const habitLogSchema = z.object({
  habitId: z.string().min(1),
  date: dateSchema,
  status: statusSchema.optional(),
  updatedAt: z.string().datetime({ offset: true }),
  occurrence: z.number().int().min(1).max(100).default(1),
  value: z.number().min(0).nullable().optional(),
  unit: z.string().trim().min(1).max(32).nullable().optional(),
  note: z.string().trim().max(12000).nullable().optional(),
  source: checkInSourceSchema.optional(),
  startedAt: z.string().datetime({ offset: true }).nullable().optional(),
  endedAt: z.string().datetime({ offset: true }).nullable().optional(),
  createdAt: z.string().datetime({ offset: true }).optional(),
  editedAt: z.string().datetime({ offset: true }).nullable().optional(),
  baseVersion: z.number().int().min(0).optional(),
});

export const upsertLogsSchema = z
  .array(habitLogSchema)
  .min(1, "At least one log is required.")
  .max(10_000, "Too many logs in one request.");

export const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:mm.");

export const deleteLogSchema = z.object({
  habitId: z.string().min(1),
  date: dateSchema,
  occurrence: z.coerce.number().int().min(1).max(100).default(1),
});

export const habitReminderSchema = z.object({
  enabled: z.boolean().default(true),
  time: timeSchema.default("08:00"),
  weekdays: weekdaysSchema.default([]),
  snoozeMinutes: z.number().int().min(0).max(240).default(10),
  stopAfterCompletion: z.boolean().default(true),
});

export const pushKeysSchema = z.object({
  p256dh: z.string().min(1),
  auth: z.string().min(1),
});

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url("Endpoint must be a valid URL."),
  keys: pushKeysSchema,
});

export const pushSendSchema = z.object({
  habitId: z.string().min(1),
});

export const profilePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    timezone: timezoneSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.");

export const preferencesPatchSchema = z
  .object({
    theme: z.enum(["light", "dark"]).optional(),
    notificationTime: timeSchema.optional(),
    onboardingCompleted: z.boolean().optional(),
    streakPolicy: z.enum(STREAK_POLICIES).optional(),
    remindersEnabled: z.boolean().optional(),
    quietHoursStart: timeSchema.optional(),
    quietHoursEnd: timeSchema.optional(),
    dailyReflectionEnabled: z.boolean().optional(),
    weekStartsOn: z.union([z.literal(0), z.literal(1)]).optional(),
    journalHabitId: z.string().trim().min(1).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.");

export const onboardingModeSchema = z.object({
  mode: z.enum(["defaults", "scratch"]),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]).optional(),
});

export const partnerInviteSchema = z.object({
  email: z.email("Enter a valid email address.").max(320),
});

const shareFieldsSchema = z
  .array(z.enum(SHARE_FIELDS))
  .min(1, "Choose at least one field to share.")
  .max(SHARE_FIELDS.length)
  .refine((value) => new Set(value).size === value.length, "Fields must be unique.");

export const shareGrantSchema = z
  .object({
    audience: z.enum(SHARE_AUDIENCES),
    recipientId: z.string().trim().min(1).max(128).nullable().optional(),
    circleId: z.string().trim().min(1).max(128).nullable().optional(),
    habitId: z.string().min(1).max(128),
    alias: z.string().trim().min(1).max(80).nullable().optional(),
    fields: shareFieldsSchema,
    frequency: z.enum(SHARE_FREQUENCIES),
    consentVersion: z.number().int().min(1).max(100).default(1),
    startsAt: z.string().datetime({ offset: true }).optional(),
    endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .refine(
    (value) =>
      value.audience === "partner"
        ? Boolean(value.recipientId) && !value.circleId
        : Boolean(value.circleId) && !value.recipientId,
    "Partner grants need a recipient; circle grants need a circle."
  )
  .refine(
    (value) => !value.fields.includes("alias") || Boolean(value.alias),
    "An alias is required when the alias field is shared."
  )
  .refine((value) => {
    if (!value.endsAt) return true;
    const start = value.startsAt ? new Date(value.startsAt) : new Date();
    return new Date(value.endsAt) > start;
  }, "The end time must be after the start time.");

export const safetyControlSchema = z
  .object({
    kind: z.enum(SAFETY_CONTROL_KINDS),
    targetUserId: z.string().trim().min(1).max(128).nullable().optional(),
    circleId: z.string().trim().min(1).max(128).nullable().optional(),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .refine(
    (value) =>
      value.kind === "leave"
        ? Boolean(value.circleId) && !value.targetUserId
        : Boolean(value.targetUserId) && !value.circleId,
    "Blocking and muting need a user; leaving needs a circle."
  );

export const safetyReportSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: z.string().trim().min(1).max(128),
  targetUserId: z.string().trim().min(1).max(128).nullable().optional(),
  category: z.enum(REPORT_CATEGORIES),
  detail: z.string().trim().min(1).max(2000),
});

export const safetyReportReviewSchema = z.object({
  status: z.enum(REPORT_STATUSES),
  note: z.string().trim().max(500).nullable().optional(),
});

/**
 * A proposal describes only the public intention. It never carries a habit ID,
 * progress, participant list, or a request to publish someone else's data.
 */
export const publicChallengeProposalSchema = z
  .object({
    title: z.string().trim().min(1, "Give the challenge a name.").max(80),
    summary: z.string().trim().min(1, "Describe the shared intention.").max(500),
    category: z.enum(HABIT_CATEGORIES),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    policyAccepted: z
      .boolean()
      .refine((value) => value === true, "You must accept the community policy."),
  })
  .strict()
  .refine(
    (value) => new Date(value.endsAt) > new Date(value.startsAt),
    "The challenge must end after it starts."
  )
  .refine(
    (value) => new Date(value.endsAt) > new Date(),
    "Choose an end time in the future."
  );

export const publicChallengeDecisionSchema = z.object({
  status: z.enum(PUBLIC_CHALLENGE_STATUSES),
  note: z.string().trim().max(500).nullable().optional(),
});

export const circleCreateSchema = z.object({
  name: z.string().trim().min(1, "Give the circle a name.").max(80),
  description: z.string().trim().max(500).nullable().optional(),
});

export const circlePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.");

export const circleInviteSchema = z.object({
  email: z.email("Enter a valid email address.").max(320),
});

export const circleRoleSchema = z.object({
  role: z.enum(CIRCLE_ASSIGNABLE_ROLES),
});

export const circleReactionSchema = z.object({
  kind: z.enum(CIRCLE_REACTION_KINDS),
});

export const circleCommentSchema = z.object({
  body: z.string().trim().min(1, "Write a supportive comment.").max(1000),
});

export const circleChallengeSchema = z
  .object({
    title: z.string().trim().min(1, "Give the challenge a name.").max(80),
    description: z.string().trim().max(500).nullable().optional(),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
  })
  .refine(
    (value) => new Date(value.endsAt) > new Date(value.startsAt),
    "The challenge must end after it starts."
  );

export const circleChallengeParticipationSchema = z.object({
  joined: z.boolean(),
  /** Optional opt-in alias for the participation-only board. */
  displayAlias: z.string().trim().min(1).max(80).nullable().optional(),
});

export const partnerReportPublishSchema = z.object({
  recipientId: z.string().trim().min(1).max(128),
  weekStart: dateSchema,
});

export const partnerReportQuerySchema = z.object({
  partnerId: z.string().trim().min(1).max(128),
  week: dateSchema.optional(),
});

export const deleteAccountSchema = z.object({
  confirmation: z.string().trim().min(1, "Type your email to confirm.").max(320),
});

export const dailyReflectionUpsertSchema = z.object({
  date: dateSchema,
  itemId: z.string().trim().min(1).max(120),
  phase: z.enum(["open", "saved", "closed"]),
  note: z.string().trim().max(2000).nullable().optional(),
});

const completionRuleSchema = z
  .string()
  .regex(/^(?:page|minutes)-[1-9]\d{0,5}$/, "Completion rule must look like page-10 or minutes-15");

export const readingBookSchema = z.object({
  habitId: z.string().trim().min(1).nullable().optional(),
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().min(1).max(200),
  totalPages: z.number().int().min(1).max(100000),
  currentPage: z.number().int().min(0).max(100000).optional(),
  completionRule: completionRuleSchema.optional(),
  coverImageUrl: z.string().trim().max(2048).nullable().optional(),
});

export const readingBookPatchSchema = readingBookSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "No changes supplied."
);

export const readingSessionUpsertSchema = z.object({
  bookId: z.string().trim().min(1),
  date: dateSchema,
  startPage: z.number().int().min(0).max(100000),
  endPage: z.number().int().min(0).max(100000),
  pagesRead: z.number().int().min(0).max(100000),
  minutes: z.number().int().min(0).max(1440).optional().default(0),
  note: z.string().trim().max(2000).nullable().optional(),
  completionRule: completionRuleSchema.optional(),
});

export const readingNoteSchema = z.object({
  bookId: z.string().trim().min(1),
  date: dateSchema,
  page: z.number().int().min(0).max(100000).nullable().optional(),
  body: z.string().trim().min(1).max(2000),
});

export const quoteFavoriteSchema = z.object({
  quoteId: z.number().int().positive(),
});

export type CreateHabitInput = z.infer<typeof createHabitSchema>;
export type UpdateHabitInput = z.infer<typeof updateHabitSchema>;
export type UpsertLogsInput = z.infer<typeof upsertLogsSchema>;
export type CreateScheduleVersionInput = z.infer<typeof createScheduleVersionSchema>;
export type ScheduleExceptionInput = z.infer<typeof scheduleExceptionSchema>;
export type ProfilePatchInput = z.infer<typeof profilePatchSchema>;
export type PreferencesPatchSchemaType = z.infer<typeof preferencesPatchSchema>;
export type DeleteLogInput = z.infer<typeof deleteLogSchema>;
export type HabitReminderInput = z.infer<typeof habitReminderSchema>;
export type ShareGrantInput = z.infer<typeof shareGrantSchema>;
export type PartnerInviteInput = z.infer<typeof partnerInviteSchema>;
export type CircleCreateInput = z.infer<typeof circleCreateSchema>;
export type CirclePatchInput = z.infer<typeof circlePatchSchema>;
export type CircleInviteInput = z.infer<typeof circleInviteSchema>;
export type CircleRoleInput = z.infer<typeof circleRoleSchema>;
export type CircleReactionInput = z.infer<typeof circleReactionSchema>;
export type CircleCommentInput = z.infer<typeof circleCommentSchema>;
export type CircleChallengeInput = z.infer<typeof circleChallengeSchema>;
export type CircleChallengeParticipationInput = z.infer<
  typeof circleChallengeParticipationSchema
>;
export type SafetyControlInput = z.infer<typeof safetyControlSchema>;
export type SafetyReportInput = z.infer<typeof safetyReportSchema>;
export type SafetyReportReviewInput = z.infer<typeof safetyReportReviewSchema>;
export type PublicChallengeProposalInput = z.infer<typeof publicChallengeProposalSchema>;
export type PublicChallengeDecisionInput = z.infer<typeof publicChallengeDecisionSchema>;
export type DailyReflectionUpsertInput = z.infer<typeof dailyReflectionUpsertSchema>;
export type ReadingBookInput = z.infer<typeof readingBookSchema>;
export type ReadingBookPatchInput = z.infer<typeof readingBookPatchSchema>;
export type ReadingSessionUpsertInput = z.infer<typeof readingSessionUpsertSchema>;
export type ReadingNoteInput = z.infer<typeof readingNoteSchema>;
export type QuoteFavoriteInput = z.infer<typeof quoteFavoriteSchema>;

// --- Tasks -----------------------------------------------------------------

export const taskStatusSchema = z.enum(TASK_STATUSES);
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export const taskEnergySchema = z.enum(TASK_ENERGIES);
export const taskRecurrenceFrequencySchema = z.enum(TASK_RECURRENCE_FREQUENCIES);
export const taskTransitionActionSchema = z.enum(TASK_TRANSITION_ACTIONS);

const taskTitleSchema = z.string().trim().min(1, "Title is required.").max(160);
const taskNotesSchema = z.string().trim().max(4000);
const taskTagSchema = z.string().trim().min(1).max(40);
const taskTagsArraySchema = z.array(taskTagSchema).max(12);
export const taskTagsSchema = taskTagsArraySchema.default([]);

const minuteSchema = z.number().int().min(0).max(1439);
const dueOffsetDaysSchema = z.number().int().min(-3650).max(3650);

const taskScheduleFields = {
  scheduledOn: dateSchema.nullable().optional(),
  startMinute: minuteSchema.nullable().optional(),
  endMinute: minuteSchema.nullable().optional(),
  timezone: timezoneSchema.optional(),
};

function refineTaskSchedule(
  value: { startMinute?: number | null; endMinute?: number | null },
  context: z.RefinementCtx
): void {
  if (
    value.startMinute != null &&
    value.endMinute != null &&
    value.endMinute <= value.startMinute
  ) {
    context.addIssue({
      code: "custom",
      message: "End time must be after the start time.",
      path: ["endMinute"],
    });
  }
}

export const createTaskSchema = z
  .object({
    title: taskTitleSchema,
    notes: taskNotesSchema.nullable().optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    energy: taskEnergySchema.optional(),
    dueOn: dateSchema.nullable().optional(),
    ...taskScheduleFields,
    tags: taskTagsArraySchema.optional(),
    parentTaskId: z.string().min(1).max(128).nullable().optional(),
  })
  .strict()
  .superRefine(refineTaskSchedule);

export const updateTaskSchema = z
  .object({
    title: taskTitleSchema.optional(),
    notes: taskNotesSchema.nullable().optional(),
    priority: taskPrioritySchema.optional(),
    energy: taskEnergySchema.optional(),
    dueOn: dateSchema.nullable().optional(),
    ...taskScheduleFields,
    tags: taskTagsArraySchema.optional(),
    parentTaskId: z.string().min(1).max(128).nullable().optional(),
    action: taskTransitionActionSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.")
  .superRefine(refineTaskSchedule);

export const taskQuerySchema = z
  .object({
    status: z.enum(["pending", "in_progress", "completed", "cancelled", "all"]).optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    due: z.enum(["overdue", "today", "upcoming"]).optional(),
    scheduled: z.enum(["yes", "no"]).optional(),
    parentId: z.string().min(1).max(128).optional(),
    tag: z.string().trim().min(1).max(40).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    includeArchived: z.enum(["0", "1"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
    cursor: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((value) => !(value.from && value.to) || value.to >= value.from, {
    message: "Range end cannot be before the start.",
  });

export const createTaskRecurrenceRuleSchema = z
  .object({
    title: taskTitleSchema,
    notes: taskNotesSchema.nullable().optional(),
    priority: taskPrioritySchema.optional(),
    energy: taskEnergySchema.optional(),
    startMinute: minuteSchema.nullable().optional(),
    endMinute: minuteSchema.nullable().optional(),
    timezone: timezoneSchema.optional(),
    dueOffsetDays: dueOffsetDaysSchema.nullable().optional(),
    frequency: taskRecurrenceFrequencySchema,
    interval: z.number().int().min(1).max(365).default(1),
    weekdays: weekdaysSchema.default([]),
    dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
    startsOn: dateSchema,
    endsOn: dateSchema.nullable().optional(),
    maxOccurrences: z.number().int().min(1).max(365).nullable().optional(),
    tags: taskTagsArraySchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    refineTaskSchedule(value, context);
    if (value.endsOn && value.endsOn < value.startsOn) {
      context.addIssue({
        code: "custom",
        message: "End date cannot be before the start date.",
        path: ["endsOn"],
      });
    }
    if (value.frequency === "weekly" && value.weekdays.length === 0) {
      context.addIssue({
        code: "custom",
        message: "Weekly recurrence requires at least one weekday.",
        path: ["weekdays"],
      });
    }
  });

export const updateTaskRecurrenceRuleSchema = z
  .object({
    title: taskTitleSchema.optional(),
    notes: taskNotesSchema.nullable().optional(),
    priority: taskPrioritySchema.optional(),
    energy: taskEnergySchema.optional(),
    startMinute: minuteSchema.nullable().optional(),
    endMinute: minuteSchema.nullable().optional(),
    timezone: timezoneSchema.optional(),
    dueOffsetDays: dueOffsetDaysSchema.nullable().optional(),
    frequency: taskRecurrenceFrequencySchema.optional(),
    interval: z.number().int().min(1).max(365).optional(),
    weekdays: weekdaysSchema.optional(),
    dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
    startsOn: dateSchema.optional(),
    endsOn: dateSchema.nullable().optional(),
    maxOccurrences: z.number().int().min(1).max(365).nullable().optional(),
    tags: taskTagsArraySchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.")
  .superRefine((value, context) => {
    refineTaskSchedule(value, context);
    if (value.endsOn && value.startsOn && value.endsOn < value.startsOn) {
      context.addIssue({
        code: "custom",
        message: "End date cannot be before the start date.",
        path: ["endsOn"],
      });
    }
    if (value.frequency === "weekly" && (!value.weekdays || value.weekdays.length === 0)) {
      context.addIssue({
        code: "custom",
        message: "Weekly recurrence requires at least one weekday.",
        path: ["weekdays"],
      });
    }
    if (value.weekdays && value.weekdays.length === 0 && value.frequency === undefined) {
      // Empty weekdays are only meaningful as invalid for weekly rules; block explicit empty array.
      // The repository/domain will also enforce when the existing rule is weekly.
    }
  });

export const createCalendarEventSchema = z
  .object({
    title: taskTitleSchema,
    description: z.string().trim().max(2000).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    startDate: dateSchema,
    endDate: dateSchema,
    startMinute: minuteSchema.nullable().optional(),
    endMinute: minuteSchema.nullable().optional(),
    isAllDay: z.boolean().default(false),
    timezone: timezoneSchema.optional(),
    color: hexColorSchema.nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.endDate < value.startDate) {
      context.addIssue({ code: "custom", message: "End date cannot be before the start date.", path: ["endDate"] });
    }
    if (value.isAllDay) {
      if (value.startMinute != null || value.endMinute != null) {
        context.addIssue({
          code: "custom",
          message: "All-day events cannot have start or end times.",
          path: ["startMinute"],
        });
      }
    } else {
      if (value.startMinute != null && value.endMinute != null && value.endMinute <= value.startMinute) {
        context.addIssue({
          code: "custom",
          message: "End time must be after the start time.",
          path: ["endMinute"],
        });
      }
    }
    if (value.startDate !== value.endDate && !value.isAllDay) {
      context.addIssue({
        code: "custom",
        message: "Multi-day timed events are not supported yet.",
        path: ["endDate"],
      });
    }
  });

export const updateCalendarEventSchema = z
  .object({
    title: taskTitleSchema.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    startDate: dateSchema.optional(),
    endDate: dateSchema.optional(),
    startMinute: minuteSchema.nullable().optional(),
    endMinute: minuteSchema.nullable().optional(),
    isAllDay: z.boolean().optional(),
    timezone: timezoneSchema.optional(),
    color: hexColorSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "No changes supplied.");

export const plannerQuerySchema = z
  .object({
    from: dateSchema,
    to: dateSchema,
    view: z.enum(["month", "week", "day"]).default("week"),
    includeCancelled: z.enum(["0", "1"]).optional(),
    includeHabits: z.enum(["0", "1"]).optional(),
  })
  .strict()
  .refine((value) => value.to >= value.from, {
    message: "Range end cannot be before the start.",
  });

export const overviewQuerySchema = z
  .object({
    date: dateSchema.optional(),
  })
  .strict();

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type TaskQueryInput = z.infer<typeof taskQuerySchema>;
export type CreateTaskRecurrenceRuleInput = z.infer<typeof createTaskRecurrenceRuleSchema>;
export type UpdateTaskRecurrenceRuleInput = z.infer<typeof updateTaskRecurrenceRuleSchema>;
export type CreateCalendarEventInput = z.infer<typeof createCalendarEventSchema>;
export type UpdateCalendarEventInput = z.infer<typeof updateCalendarEventSchema>;
export type PlannerQueryInput = z.infer<typeof plannerQuerySchema>;
export type OverviewQueryInput = z.infer<typeof overviewQuerySchema>;

// --- Journal ----------------------------------------------------------------

const journalTitleSchema = z.string().trim().max(160);
const journalBodySchema = z.string().trim().min(1, "Journal entry cannot be empty.").max(12000);
const journalTagSchema = z.string().trim().min(1).max(40);
const journalFeelingSchema = z.enum(["calm", "grateful", "tired", "anxious", "hopeful"]);
const mondayDateSchema = dateSchema.refine(
  (value) => weekStartFor(value) === value,
  "Week start must be a Monday.",
);
const weeklyReviewSnapshotSchema = z
  .string()
  .min(1, "Weekly review snapshot cannot be empty.")
  .max(50000, "Weekly review snapshot is too long.")
  .refine((value) => value.trim().length > 0, "Weekly review snapshot cannot be empty.");

export const createJournalEntrySchema = z.object({
  entryDate: dateSchema,
  title: journalTitleSchema.nullable().optional(),
  body: journalBodySchema,
  feeling: journalFeelingSchema.nullable().optional(),
  tags: z.array(journalTagSchema).max(12).optional(),
  feelings: z.array(journalFeelingSchema).max(5).optional(),
  feelingIntensity: z.number().int().min(1).max(5).nullable().optional(),
  energy: z.number().int().min(1).max(5).nullable().optional(),
  influences: z.array(z.enum(JOURNAL_INFLUENCES)).max(5).optional(),
  linkedGoalId: z.string().trim().min(1).max(128).nullable().optional(),
  linkedHabitId: z.string().trim().min(1).max(128).nullable().optional(),
  isStarred: z.boolean().optional(),
  isOneLine: z.boolean().optional(),
  isDraft: z.boolean().optional(),
  unlockAt: z.string().datetime({ offset: true }).nullable().optional(),
  version: z.number().int().min(1).optional(),
  markJournalDone: z.boolean().optional(),
}).strict();

export const updateJournalEntrySchema = z.object({
  entryDate: dateSchema.optional(),
  title: journalTitleSchema.nullable().optional(),
  body: journalBodySchema.optional(),
  feeling: journalFeelingSchema.nullable().optional(),
  tags: z.array(journalTagSchema).max(12).optional(),
  feelings: z.array(journalFeelingSchema).max(5).optional(),
  feelingIntensity: z.number().int().min(1).max(5).nullable().optional(),
  energy: z.number().int().min(1).max(5).nullable().optional(),
  influences: z.array(z.enum(JOURNAL_INFLUENCES)).max(5).optional(),
  linkedGoalId: z.string().trim().min(1).max(128).nullable().optional(),
  linkedHabitId: z.string().trim().min(1).max(128).nullable().optional(),
  isStarred: z.boolean().optional(),
  isOneLine: z.boolean().optional(),
  isDraft: z.boolean().optional(),
  unlockAt: z.string().datetime({ offset: true }).nullable().optional(),
  version: z.number().int().min(1).optional(),
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
  markJournalDone: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "No changes supplied.");

export const importWeeklyJournalSchema = z.object({
  weekStart: mondayDateSchema,
  snapshot: weeklyReviewSnapshotSchema.optional(),
}).strict();

export const rescheduleJournalLetterSchema = z.object({
  unlockAt: z.string().datetime({ offset: true }),
}).strict();

export type CreateJournalEntryInput = z.infer<typeof createJournalEntrySchema>;
export type UpdateJournalEntryInput = z.infer<typeof updateJournalEntrySchema>;
export type RescheduleJournalLetterInput = z.infer<typeof rescheduleJournalLetterSchema>;

// --- Reading PDF sync ---------------------------------------------------------

export const MAX_READING_PDF_BYTES = 100 * 1024 * 1024;

export const signReadingPdfUploadSchema = z.object({
  sizeBytes: z.number().int().min(1).max(MAX_READING_PDF_BYTES, `PDF is larger than ${MAX_READING_PDF_BYTES / (1024 * 1024)}MB.`),
}).strict();

export const completeReadingPdfUploadSchema = z.object({
  sizeBytes: z.number().int().min(1).max(MAX_READING_PDF_BYTES, `PDF is larger than ${MAX_READING_PDF_BYTES / (1024 * 1024)}MB.`),
}).strict();

/** Synced cover thumbnails are small JPEG/PNG/WebP images (generated locally or uploaded). */
export const MAX_READING_COVER_BYTES = 2 * 1024 * 1024;
export const READING_COVER_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const signReadingCoverUploadSchema = z.object({
  sizeBytes: z.number().int().min(1).max(MAX_READING_COVER_BYTES, `Cover is larger than ${MAX_READING_COVER_BYTES / (1024 * 1024)}MB.`),
  contentType: z.enum(READING_COVER_CONTENT_TYPES),
}).strict();

export const completeReadingCoverUploadSchema = signReadingCoverUploadSchema;

// --- Goals ------------------------------------------------------------------

export const createGoalSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  targetValue: z.number().int().min(0).max(100000000).nullable().optional(),
  currentValue: z.number().int().min(0).max(100000000).optional(),
  unit: z.string().trim().max(40).nullable().optional(),
  startDate: dateSchema.nullable().optional(),
  targetDate: dateSchema.nullable().optional(),
  reviewNote: z.string().trim().max(2000).nullable().optional(),
}).strict();

export const updateGoalSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  targetValue: z.number().int().min(0).max(100000000).nullable().optional(),
  currentValue: z.number().int().min(0).max(100000000).optional(),
  unit: z.string().trim().max(40).nullable().optional(),
  status: z.enum(["active","completed","archived"]).optional(),
  startDate: dateSchema.nullable().optional(),
  targetDate: dateSchema.nullable().optional(),
  reviewNote: z.string().trim().max(2000).nullable().optional(),
}).strict().refine((v)=>Object.keys(v).length>0,"No changes supplied.");

export const createGoalProgressSchema = z.object({
  value: z.number().int().min(0).max(100000000),
  note: z.string().trim().max(500).nullable().optional(),
  recordedOn: dateSchema,
}).strict();

export const createGoalMilestoneSchema = z.object({
  title: z.string().trim().min(1).max(160),
  dueDate: dateSchema.nullable().optional(),
}).strict();

export const updateGoalMilestoneSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  dueDate: dateSchema.nullable().optional(),
  completed: z.boolean().optional(),
}).strict().refine((v)=>Object.keys(v).length>0,"No changes supplied.");

export const createGoalLinkSchema = z.object({
  entityType: z.enum(["habit","task","finance","journal"]),
  entityId: z.string().trim().min(1).max(128),
  label: z.string().trim().max(160).nullable().optional(),
}).strict();


// --- Focus sessions ---------------------------------------------------------

export const createFocusSessionSchema = z.object({
  kind: z.enum(["focus","break"]).default("focus"),
  label: z.string().trim().max(160).nullable().optional(),
  linkedEntityType: z.enum(["task","habit","goal"]).nullable().optional(),
  linkedEntityId: z.string().trim().min(1).max(128).nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  targetMinutes: z.number().int().min(1).max(1440).nullable().optional(),
}).strict().refine((v) => !(v.linkedEntityType && !v.linkedEntityId) && !(!v.linkedEntityType && v.linkedEntityId), {
  message: "Linked entity type and id must be provided together.",
});

export const focusSessionActionSchema = z.object({
  action: z.enum(["pause","resume","complete","cancel"]),
  note: z.string().trim().max(2000).nullable().optional(),
}).strict();

export type CreateFocusSessionInput = z.infer<typeof createFocusSessionSchema>;
export type FocusSessionActionInput = z.infer<typeof focusSessionActionSchema>;

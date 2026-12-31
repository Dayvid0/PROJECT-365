// PROJECT-365 web — domain types. Kept framework-agnostic on purpose.

export type HabitStatus = 0 | 0.5 | 1;

export type HabitCategory =
  | "health"
  | "learning"
  | "mindset"
  | "work"
  | "routine"
  | "other";

export type HabitKind = "check_in" | "count" | "timer";

export type CadenceKind = "daily" | "weekly" | "interval" | "monthly";

export type CheckInSource = "manual" | "import" | "timer" | "system" | "reading" | "journal" | "focus";

export type ScheduleExceptionKind = "skip" | "planned_break";

/** First day of the week used by calendars and the weekly strip. */
export type WeekStart = 0 | 1;

/**
 * strict  — consecutive scheduled days, broken by a lapse
 * target  — consistency across the most recent scheduled opportunities
 * off     — streaks hidden entirely; completion history still kept
 */
export type StreakPolicy = "strict" | "target" | "off";

/** Web Push keys for one device subscription (public p256dh + auth secret). */
export interface PushKeys {
  p256dh: string;
  auth: string;
}

export interface StreakSummary {
  current: number;
  best: number;
  visible: boolean;
  label: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  timezone: string;
  theme: "light" | "dark";
  notificationTime: string;
  onboardingCompleted: boolean;
  streakPolicy: StreakPolicy;
  remindersEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  dailyReflectionEnabled: boolean;
  weekStartsOn: WeekStart;
  /** Habit auto-checked-in when a journal entry is saved (null = none). */
  journalHabitId: string | null;
  createdAt: string;
}

/** Local reminder preferences. Web reminders only fire while the app is open. */
export interface HabitReminder {
  id: string;
  habitId: string;
  enabled: boolean;
  time: string;
  weekdays: number[];
  snoozeMinutes: number;
  stopAfterCompletion: boolean;
  createdAt: string;
}

export interface Habit {
  id: string;
  name: string;
  description: string | null;
  category: HabitCategory;
  order: number;
  isActive: boolean;
  createdAt: string;
  color: string;
  kind: HabitKind;
  targetValue: number | null;
  unit: string | null;
  targetDurationSeconds: number | null;
}

/** An immutable cadence version. Prior versions stay attached to historical dates. */
export interface HabitSchedule {
  id: string;
  habitId: string;
  version: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  cadence: CadenceKind;
  /** 0 = Sunday … 6 = Saturday. Used by weekly schedules with explicit days. */
  weekdays: number[];
  /** Used when a weekly schedule has no explicit weekdays. */
  timesPerWeek: number | null;
  intervalDays: number | null;
  monthDay: number | null;
  timesPerDay: number;
  targetValue: number | null;
  unit: string | null;
  targetDurationSeconds: number | null;
  dayStartMinute: number;
  timezone: string;
  anchorDate: string;
  createdAt: string;
}

/** A skipped opportunity or planned break is not the same as a missed check-in. */
export interface ScheduleException {
  id: string;
  habitId: string;
  startDate: string;
  endDate: string;
  kind: ScheduleExceptionKind;
  reason: string | null;
  createdAt: string;
}

export interface HabitLog {
  habitId: string;
  date: string;
  status: HabitStatus;
  updatedAt: string;
  /** Server-incremented optimistic-concurrency version (absent on very old rows/clients). */
  version?: number;
  occurrence?: number;
  value?: number | null;
  unit?: string | null;
  note?: string | null;
  source?: CheckInSource;
  startedAt?: string | null;
  endedAt?: string | null;
  createdAt?: string;
  editedAt?: string | null;
}

/** A check-in edit changes only the supplied fields; null explicitly clears a field. */
export type HabitLogEdit = Pick<HabitLog, "habitId" | "date" | "occurrence" | "updatedAt"> &
  Partial<Pick<HabitLog, "status" | "value" | "unit" | "note" | "source" | "startedAt" | "endedAt">> & {
    /** Version the client based this edit on; stale writes are rejected as outcomes, not errors. */
    baseVersion?: number;
  };

export interface UpsertLogResult {
  key: string;
  habitId: string;
  date: string;
  occurrence: number;
  outcome: "applied" | "unchanged" | "stale";
  log: HabitLog | null;
}

export type ResolveIneligibleReason =
  | "partial"
  | "excluded_source"
  | "before_launch"
  | "inactive";

/**
 * Server-computed RESOLVE feedback for one affected habit-day. The client never
 * supplies or trusts amounts; it only renders what the server reports.
 */
export interface ResolveSummaryEntry {
  outcome: "awarded" | "already_rewarded" | "reversed" | "ineligible";
  habitId: string;
  habitDate: string;
  habitName: string;
  /** Positive RESOLVE magnitude for `awarded`/`reversed`; 0 otherwise. */
  amount: number;
  reason?: ResolveIneligibleReason;
}

export interface ScheduledOpportunity {
  habitId: string;
  date: string;
  occurrence: number;
  scheduleId: string;
}

export interface ProgressSummary {
  scheduled: number;
  completed: number;
  partial: number;
  missed: number;
  completionRate: number;
}

export interface WeeklyHabitReview {
  habitId: string;
  name: string;
  color: string;
  current: ProgressSummary;
  previous: ProgressSummary;
  /** Percentage-point change against the user's own prior week; null when no prior schedule existed. */
  delta: number | null;
}

export interface WeeklyContextNote {
  habitId: string | null;
  habitName: string | null;
  date: string;
  note: string;
}

/** Private, self-referential review. No other user appears in this projection. */
export interface WeeklyReview {
  weekStart: string;
  weekEnd: string;
  previousWeekStart: string;
  previousWeekEnd: string;
  current: ProgressSummary;
  previous: ProgressSummary;
  /** Percentage-point change against the user's own prior week; null when no prior schedule existed. */
  delta: number | null;
  habits: WeeklyHabitReview[];
  /** Context notes attached to check-ins in the reviewed week. */
  contextNotes: WeeklyContextNote[];
  /** Optional private reflection for this week. */
  note: string | null;
  generatedAt: string;
}

export interface MonthlySnapshot {
  month: string;
  completionRate: number;
  failureRate: number;
  bestHabit: { id: string; name: string; score: number } | null;
  worstHabit: { id: string; name: string; score: number } | null;
  habitScores: Record<string, number>;
  dailyScores: Record<string, number>;
  weeklyAverages: {
    week1: number;
    week2: number;
    week3: number;
    week4: number;
  };
  /** Scheduled opportunities per habit, after skips and planned breaks. */
  scheduledOpportunities?: Record<string, number>;
  calculationVersion?: number;
  generatedAt: string;
}

export interface StreakData {
  habitId: string;
  currentStreak: number;
  longestStreak: number;
}

export interface BootstrapData {
  user: UserProfile;
  habits: Habit[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  reminders: HabitReminder[];
  pendingLogCount: number;
}

export interface AnalyticsRangeData {
  habits: Habit[];
  logs: HabitLog[];
  schedules: HabitSchedule[];
  exceptions: ScheduleException[];
  months: string[];
}

// --- Consent-based accountability primitives -------------------------------
// Nothing here creates public discovery. Every projection must derive from an
// active ShareGrant; solo tracking remains complete without any of these.

export type ShareAudience = "partner" | "circle";

export type ShareField =
  | "name"
  | "alias"
  | "status"
  | "quantity"
  | "note"
  | "history";

export type ShareFrequency =
  | "every_check_in"
  | "weekly_summary"
  | "milestone_only"
  | "none";

export interface ShareGrant {
  id: string;
  ownerId: string;
  audience: ShareAudience;
  recipientId: string | null;
  circleId: string | null;
  habitId: string;
  alias: string | null;
  fields: ShareField[];
  frequency: ShareFrequency;
  consentVersion: number;
  startsAt: string;
  endsAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PartnerInviteStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "cancelled"
  | "expired";

export interface PartnerInvite {
  id: string;
  inviterId: string;
  inviterName: string;
  inviteeEmail: string;
  inviteeId: string | null;
  token: string;
  status: PartnerInviteStatus;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export interface PartnerSummary {
  userId: string;
  name: string;
  email: string;
  direction: "invited" | "invited_by";
  connectedAt: string;
}

// --- Invite-only circles ----------------------------------------------------
// A circle is a private container for people you invited by exact email.
// Joining a circle never grants access to anyone's habits; only a reviewed
// ShareGrant scoped to that circle does.

export type CircleRole = "owner" | "admin" | "member";
export type CircleInviteStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "cancelled"
  | "expired";

export interface Circle {
  id: string;
  ownerId: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CircleSummary {
  id: string;
  name: string;
  description: string | null;
  role: CircleRole;
  memberCount: number;
  createdAt: string;
}

export interface CircleMember {
  circleId: string;
  userId: string;
  role: CircleRole;
  joinedAt: string;
  name: string;
}

export interface CircleInvite {
  id: string;
  circleId: string;
  circleName: string;
  inviterId: string;
  inviterName: string;
  inviteeEmail: string;
  inviteeId: string | null;
  token: string;
  status: CircleInviteStatus;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export type CircleReactionKind = "cheer" | "support" | "respect";

export interface CircleReactionSummary {
  grantId: string;
  counts: Record<CircleReactionKind, number>;
  viewerReaction: CircleReactionKind | null;
}

export interface CircleComment {
  id: string;
  circleId: string;
  grantId: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
  canDelete: boolean;
}

export interface CircleUpdateInteraction {
  grantId: string;
  reactions: CircleReactionSummary;
  comments: CircleComment[];
}

/** Support on the viewer's own grants; never includes other members' habit data. */
export interface CircleReceivedSupport {
  grantId: string;
  label: string;
  interactions: CircleUpdateInteraction;
}

export interface CircleSharedUpdate {
  ownerId: string;
  ownerName: string;
  preview: SharePreview;
  interactions: CircleUpdateInteraction;
}

export interface CircleChallenge {
  id: string;
  circleId: string;
  creatorId: string;
  creatorName: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  participantCount: number;
  viewerJoined: boolean;
  viewerDisplayAlias: string | null;
  canDelete: boolean;
  createdAt: string;
}

export type PublicChallengeStatus =
  | "proposed"
  | "active"
  | "rejected"
  | "retired";

/**
 * Signed-in discovery DTO. A proposer, participant identities, private habit
 * records, progress, and ranking are deliberately absent.
 */
export interface PublicChallenge {
  id: string;
  title: string;
  summary: string;
  category: HabitCategory;
  startsAt: string;
  endsAt: string;
  participantCount: number;
  viewerJoined: boolean;
  status: PublicChallengeStatus;
  createdAt: string;
}

/** The proposer's own view, including moderation outcome. */
export interface PublicChallengeProposal extends PublicChallenge {
  policyVersion: string;
  reviewNote: string | null;
  reviewedAt: string | null;
  canWithdraw: boolean;
}

/** Moderator-only audit view; proposer identity is never in discovery. */
export interface ModeratorPublicChallenge extends Omit<PublicChallenge, "viewerJoined"> {
  proposerId: string | null;
  proposerEmail: string | null;
  policyVersion: string;
  reviewNote: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
}

export interface SharePreviewField {
  field: ShareField;
  label: string;
  value: string;
}

export interface SharePreview {
  grantId: string;
  audience: ShareAudience;
  audienceLabel: string;
  frequency: ShareFrequency;
  frequencyLabel: string;
  fields: SharePreviewField[];
  revocationNotice: string;
}

export type SafetyControlKind = "block" | "mute" | "leave";

export interface SafetyControl {
  id: string;
  userId: string;
  kind: SafetyControlKind;
  targetUserId: string | null;
  circleId: string | null;
  createdAt: string;
  expiresAt: string | null;
}

export type SafetyReportTargetType = "user" | "content" | "circle" | "public_challenge";
export type SafetyReportCategory =
  | "harassment"
  | "shame_pressure"
  | "privacy"
  | "spam"
  | "other";
export type SafetyReportStatus =
  | "open"
  | "reviewing"
  | "resolved"
  | "dismissed";

export interface SafetyReport {
  id: string;
  reporterId: string;
  targetType: SafetyReportTargetType;
  targetId: string;
  targetUserId: string | null;
  category: SafetyReportCategory;
  detail: string;
  status: SafetyReportStatus;
  reviewedByUserId: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Moderator-only view; reporter identity stays out of discovery and public DTOs. */
export interface ModeratorSafetyReport extends SafetyReport {
  reporterEmail: string | null;
  reviewedByEmail: string | null;
  targetSummary: string | null;
}

export type DailyReflectionPhase = "open" | "saved" | "closed";

export interface DailyReflectionState {
  date: string; // YYYY-MM-DD local day
  itemId: string;
  phase: DailyReflectionPhase;
  note: string | null;
  updatedAt: string;
}

/** Configurable daily reading rule, e.g. "page-10" or "minutes-20". Stored in the completion_rule text column. */
export type ReadingCompletionRule = `page-${number}` | `minutes-${number}`;

export interface ReadingBook {
  id: string;
  habitId: string | null;
  title: string;
  author: string;
  totalPages: number;
  currentPage: number;
  completionRule: ReadingCompletionRule;
  coverImageUrl: string | null;
  /** Private object-storage key for the source PDF, once synced across devices. */
  pdfKey: string | null;
  pdfSizeBytes: number | null;
  pdfUploadedAt: string | null;
  /** Private object-storage key for the synced first-page cover, once synced. */
  coverKey: string | null;
  coverUploadedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReadingSession {
  id: string;
  bookId: string;
  date: string;
  startPage: number;
  endPage: number;
  pagesRead: number;
  minutes: number;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReadingNote {
  id: string;
  bookId: string;
  date: string;
  page: number | null;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReadingBookDetail extends ReadingBook {
  sessions: ReadingSession[];
  notes: ReadingNote[];
  linkedCheckIn: HabitLog | null;
}

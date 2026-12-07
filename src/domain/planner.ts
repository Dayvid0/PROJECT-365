export interface PlannerDateRange {
  from: string;
  to: string;
}

export interface CalendarEvent {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  location: string | null;
  startDate: string;
  endDate: string;
  startMinute: number | null;
  endMinute: number | null;
  isAllDay: boolean;
  timezone: string;
  color: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { EVENT_NAMES, SCREENS, VIEWPORTS } from "@/domain/platform-analytics";

// A live opt-in is checked in the same transaction as every event insert. Removing
// it prevents a delayed request (e.g. an offline save) from undoing browser erasure.
export const platformBrowserConsents = sqliteTable(
  "platform_browser_consents",
  {
    visitor: text("visitor").primaryKey(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("platform_consents_expiry_idx").on(t.expiresAt)]
);

// There is deliberately no account foreign key, free-text payload or authentication session ID.
/**
 * First-party error monitoring (owner dashboard). Deliberately minimal:
 * no user/visitor identifier, no stack traces, no request payloads — just a
 * sanitized name/message, the fixed screen vocabulary, and the HTTP status
 * for server errors. Client beacons require the same browser consent as
 * usage events; server errors are recorded from the API error boundary.
 */
export const platformErrors = sqliteTable(
  "platform_errors",
  {
    id: text("id").primaryKey(),
    occurredAt: integer("occurred_at").notNull(),
    source: text("source", { enum: ["client", "server"] }).notNull(),
    name: text("name").notNull(),
    message: text("message").notNull(),
    screen: text("screen", { enum: SCREENS }),
    status: integer("status"),
  },
  (t) => [index("platform_errors_time_idx").on(t.occurredAt)]
);

export const platformEvents = sqliteTable(
  "platform_events",
  {
    id: text("id").primaryKey(),
    visitor: text("visitor").notNull(),
    visit: text("visit").notNull(),
    occurredAt: integer("occurred_at").notNull(),
    name: text("name", { enum: EVENT_NAMES }).notNull(),
    units: integer("units").notNull().default(1),
    screen: text("screen", { enum: SCREENS }),
    viewport: text("viewport", { enum: VIEWPORTS }),
  },
  (t) => [
    index("platform_events_time_idx").on(t.occurredAt),
    index("platform_events_visitor_time_idx").on(t.visitor, t.occurredAt),
    index("platform_events_visit_time_idx").on(t.visit, t.occurredAt),
    check(
      "platform_events_shape",
      sql`(${t.name} = 'screen_viewed' and ${t.screen} is not null and ${t.viewport} is not null) or (${t.name} in ('onboarding_completed','habit_created','check_in_completed','weekly_review_opened','weekly_review_completed') and ${t.screen} is null and ${t.viewport} is null)`
    ),
  ]
);

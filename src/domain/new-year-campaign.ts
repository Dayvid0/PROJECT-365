/**
 * ETHOS 2027 New Year campaign (`new-year-2027`).
 *
 * All campaign behaviour is gated by NEW_YEAR_2027_CAMPAIGN_ENABLED (default
 * false). In-app eligibility runs on the user's local calendar dates,
 * December 31 2026 through January 7 2027 inclusive, with date-sensitive copy
 * (December 31 uses the approaching-year copy; January 1–7 uses the welcome
 * copy). Push delivery starts January 1 local; there is no global UTC push
 * time.
 */

export const NEW_YEAR_CAMPAIGN_ID = "new-year-2027";
export const NEW_YEAR_CAMPAIGN_START = "2026-12-31";
export const NEW_YEAR_CAMPAIGN_END = "2027-01-07";

export type NewYearCampaignVariant = "december" | "january";

export interface NewYearCampaignCopy {
  heading: string;
  sub: string;
  main: string;
  variant: NewYearCampaignVariant;
}

export interface NewYearCampaignResponse {
  eligible: boolean;
  acknowledged: boolean;
  deferred: boolean;
  firstImpressionAt: string | null;
  copy: NewYearCampaignCopy;
}

export type NewYearCampaignChoice = "primary" | "later";

export const NEW_YEAR_CAMPAIGN_HEADING = "365 NEW OPPORTUNITIES.";
export const NEW_YEAR_CAMPAIGN_PRIMARY_CTA = "Let's make 2027 intentional";
export const NEW_YEAR_CAMPAIGN_SECONDARY_CTA = "Maybe later";
export const NEW_YEAR_CAMPAIGN_BANNER_COPY =
  "365 days. Your direction. Your journey. Make today count.";

export const NEW_YEAR_CAMPAIGN_DECEMBER_SUB = "2027 is almost here.";
export const NEW_YEAR_CAMPAIGN_DECEMBER_MAIN = [
  "Tomorrow, a new year begins.",
  "A new year brings new possibilities. New things to learn, habits to build, goals to pursue and moments worth remembering.",
  "You don't have to transform your entire life overnight. You don't need to have everything figured out today.",
  "You just need to be intentional about the day in front of you.",
  "Make time for what matters. Keep showing up. Give yourself room to grow.",
  "One day at a time. One decision at a time.",
  "One life to make yours.",
  "ETHOS — Own your days.",
].join("\n\n");

export const NEW_YEAR_CAMPAIGN_JANUARY_SUB = "One life to make yours.";
export const NEW_YEAR_CAMPAIGN_JANUARY_MAIN = [
  "Welcome to 2027.",
  "A new year brings new possibilities. New things to learn, habits to build, goals to pursue and moments worth remembering.",
  "You don't have to transform your entire life overnight. You don't need to have everything figured out today.",
  "You just need to be intentional about the day in front of you.",
  "Make time for what matters. Keep showing up. Give yourself room to grow.",
  "One day at a time. One decision at a time.",
  "One life to make yours.",
  "ETHOS — Own your days.",
].join("\n\n");

export const NEW_YEAR_PUSH_TITLE = "365 new opportunities. ✨";
export const NEW_YEAR_PUSH_BODY =
  "A fresh year is here. Your next chapter starts with the days ahead. Let's make them count.";
export const NEW_YEAR_PUSH_URL = "/app";

export const NEW_YEAR_PUSH_START = "2027-01-01"; // live push delivery may only start on/after January 1 in the recipient's local timezone

/**
 * Push delivery lease duration. Must exceed the 60-second route `maxDuration`
 * (and the 45-second dispatcher time budget) so a running dispatcher never
 * loses its claim mid-send, and must be shorter than the 15-minute schedule
 * interval so a claim left behind by a crashed run is reclaimable on a later
 * run without manual maintenance.
 */
export const NEW_YEAR_PUSH_LEASE_MS = 5 * 60_000;
/** Maximum send attempts per user/campaign before delivery stops retrying. */
export const NEW_YEAR_PUSH_MAX_ATTEMPTS = 5;
export const NEW_YEAR_PUSH_RETRY_BASE_MS = 5 * 60_000;
export const NEW_YEAR_PUSH_RETRY_MAX_MS = 6 * 60 * 60_000;

/**
 * Exponential retry backoff after a failed attempt: min(6h, 5m * 2^(attempt-1))
 * -> 5m, 10m, 20m, 40m, 80m for attempts 1..5.
 */
export function newYearPushBackoffMs(attempt: number): number {
  const exponent = Math.max(0, Math.floor(attempt) - 1);
  return Math.min(NEW_YEAR_PUSH_RETRY_MAX_MS, NEW_YEAR_PUSH_RETRY_BASE_MS * 2 ** exponent);
}

/** True when a string is a usable IANA timezone identifier accepted by Intl. */
export function isValidTimezone(timezone: string | null | undefined): timezone is string {
  if (typeof timezone !== "string" || timezone.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * True when a local YYYY-MM-DD date falls inside the inclusive campaign window
 * and is on/after the push start date. December 31 is in-app eligible but never
 * push eligible (the push start is local January 1).
 */
export function isNewYearPushDateEligible(dateKey: string): boolean {
  return isWithinNewYearCampaignWindow(dateKey) && dateKey >= NEW_YEAR_PUSH_START;
}

/** The flag is off unless explicitly enabled. */
export function isNewYearCampaignEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.NEW_YEAR_2027_CAMPAIGN_ENABLED === "true";
}

/** True when a local YYYY-MM-DD date falls inside the inclusive campaign window. */
export function isWithinNewYearCampaignWindow(dateKey: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(dateKey) &&
    dateKey >= NEW_YEAR_CAMPAIGN_START &&
    dateKey <= NEW_YEAR_CAMPAIGN_END
  );
}

/** December 31 uses the approaching-year copy; every other in-window day uses the January welcome copy. */
export function campaignCopyVariant(today: string): NewYearCampaignVariant {
  return today === NEW_YEAR_CAMPAIGN_START ? "december" : "january";
}

export function newYearCampaignCopy(today: string): NewYearCampaignCopy {
  const variant = campaignCopyVariant(today);
  const december = variant === "december";
  return {
    heading: NEW_YEAR_CAMPAIGN_HEADING,
    sub: december ? NEW_YEAR_CAMPAIGN_DECEMBER_SUB : NEW_YEAR_CAMPAIGN_JANUARY_SUB,
    main: december ? NEW_YEAR_CAMPAIGN_DECEMBER_MAIN : NEW_YEAR_CAMPAIGN_JANUARY_MAIN,
    variant,
  };
}

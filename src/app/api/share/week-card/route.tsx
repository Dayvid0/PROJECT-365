import { ImageResponse } from "next/og";
import { z } from "zod";
import { dateSchema } from "@/domain/validation";
import { requireLiveSession } from "@/server/dal/auth-guard";
import { partnerReportRepository } from "@/server/dal/partner-report-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { assertExpectedWorkspace } from "@/server/http/workspace-scope";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type GridCell = 1 | 0.5 | 0 | "excused" | null;

interface WeekCardData {
  weekStart: string;
  weekEnd: string;
  firstName: string;
  days: string[];
  rows: { label: string; color: string; cells: GridCell[] }[];
  performancePercent: number | null;
  solo: boolean;
  period: "week" | "month";
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function cellStyle(cell: GridCell): Record<string, string | number> {
  switch (cell) {
    case 1:
      return { backgroundColor: "#dfe9d2", color: "#2e5b34" };
    case 0:
      return { backgroundColor: "#f4dcd4", color: "#a03a2c" };
    case 0.5:
      return { backgroundColor: "#f1e7cc", color: "#7a5c14" };
    case "excused":
      return { backgroundColor: "#ffffff", color: "#8a927f", borderWidth: 2, borderStyle: "dashed", borderColor: "#c3c9b8" };
    default:
      return { backgroundColor: "#f4f2ea", color: "#9aa08f", borderWidth: 1, borderColor: "#e7e2d4" };
  }
}

const LABEL_WIDTH = 480;

/**
 * Single-line labels: font size steps down for longer names so nothing ever
 * wraps onto a second line (wrapped orphans read as overlapping the next row).
 */
function labelFontSize(label: string): number {
  if (label.length <= 36) return 20;
  if (label.length <= 46) return 18;
  return 15;
}

function fitLabel(label: string): string {
  return label.length > 56 ? `${label.slice(0, 55)}…` : label;
}

/** Inline SVG marks (font-independent: Satori's default font lacks ✓/✗). */
function CellMark({ cell }: { cell: GridCell }) {
  if (cell === 1) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24">
        <path d="M4 12.5 L10 18.5 L20 6.5" stroke="#2e5b34" strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (cell === 0) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24">
        <path d="M6 6 L18 18" stroke="#a03a2c" strokeWidth={3} fill="none" strokeLinecap="round" />
        <path d="M18 6 L6 18" stroke="#a03a2c" strokeWidth={3} fill="none" strokeLinecap="round" />
      </svg>
    );
  }
  if (cell === 0.5) {
    return (
      <svg width="19" height="19" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="8" stroke="#7a5c14" strokeWidth={2.5} fill="none" />
        <path d="M12 4 A8 8 0 0 1 12 20 Z" fill="#7a5c14" />
      </svg>
    );
  }
  if (cell === "excused") {
    return (
      <svg width="19" height="19" viewBox="0 0 24 24">
        <path d="M12 5 L20 19 L4 19 Z" stroke="#8a927f" strokeWidth={2} fill="none" strokeDasharray="3.5 3" strokeLinejoin="round" />
      </svg>
    );
  }
  // No-log / not-scheduled: muted dash, matching the app grid's "–" mark
  // for undefined status instead of a blank cell.
  return (
    <svg width="18" height="18" viewBox="0 0 24 24">
      <path d="M5 12 H19" stroke="#9aa08f" strokeWidth={3} fill="none" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Downloadable weekly grid card (PNG), rendered server-side from the same
 * consent-filtered grants as the in-Daymark partner report: one row per
 * granted habit (alias when granted, else name when granted), one column
 * per day Mon–Sun with Done/Partial/Missed/Excused marks, and the week's
 * earned/scheduled performance in the footer. Requires the owner's
 * session; partner relationship and safety boundaries are enforced by
 * partnerReportRepository.getWeekGrid.
 */
export async function GET(request: Request) {
  let data: WeekCardData;
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const { partnerId, week, month } = z
      .object({
        partnerId: z.string().trim().min(1).max(128).optional(),
        week: dateSchema.optional(),
        month: z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be YYYY-MM.")
          .optional(),
      })
      .strict()
      .parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    const profile = await workspaceRepository.getProfile(user.id).catch(() => null);
    const timezone = user.timezone ?? profile?.timezone ?? "UTC";
    // No partner tagged: the owner's own full grid (solo download).
    const grid = month
      ? partnerId
        ? await partnerReportRepository.getMonthGrid(user.id, partnerId, timezone, month)
        : await partnerReportRepository.getOwnMonthGrid(user.id, timezone, month)
      : partnerId
        ? await partnerReportRepository.getWeekGrid(user.id, partnerId, timezone, week)
        : await partnerReportRepository.getOwnWeekGrid(user.id, timezone, week);
    data = {
      weekStart: grid.weekStart,
      weekEnd: grid.weekEnd,
      firstName: (profile?.name ?? "Daymark").trim().split(/\s+/)[0] || "Daymark",
      days: grid.days,
      rows: grid.rows,
      performancePercent: grid.performancePercent,
      solo: !partnerId,
      period: month ? "month" : "week",
    };
  } catch (error) {
    return routeErrorResponse(error);
  }

  const shown = data.rows;
  const cardHeight = Math.max(690, 300 + shown.length * 50);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#f7f5ef",
          padding: "36px 48px",
          fontFamily: "sans-serif",
          color: "#23291f",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 700 }}>{data.period === "month" ? `${data.firstName}’s month` : `${data.firstName}’s week`}</div>
            <div style={{ display: "flex", fontSize: 20, color: "#6b7563", marginTop: 6 }}>
              {`${data.weekStart} → ${data.weekEnd}`}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ display: "flex", fontSize: 17, fontWeight: 600, letterSpacing: 1, color: "#6b7563" }}>{data.period === "month" ? "MONTHLY PERFORMANCE" : "WEEKLY PERFORMANCE"}</div>
            <div
              style={{
                display: "flex",
                backgroundColor: "#efe3c2",
                color: "#6b5410",
                fontSize: 44,
                fontWeight: 800,
                borderRadius: 999,
                padding: "8px 26px",
                marginTop: 8,
              }}
            >
              {data.performancePercent === null ? "—" : `${data.performancePercent}%`}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 26 }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 6, paddingBottom: 8 }}>
            <div style={{ width: LABEL_WIDTH, display: "flex", fontSize: 17, fontWeight: 700, letterSpacing: 1, color: "#6b7563" }}>HABIT</div>
            {data.days.map((day, index) => (
              <div
                key={day}
                style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}
              >
                <div style={{ display: "flex", fontSize: 21, fontWeight: 700 }}>{Number(day.slice(8, 10))}</div>
                <div style={{ display: "flex", fontSize: 15, color: "#6b7563" }}>{WEEKDAYS[index]}</div>
              </div>
            ))}
          </div>

          {shown.length === 0 ? (
            <div style={{ display: "flex", fontSize: 24, color: "#6b7563", paddingTop: 8 }}>
              {data.solo ? "No habits scheduled or logged this week." : "Nothing shared for this week yet."}
            </div>
          ) : (
            shown.map((row, rowIndex) => (
              <div
                key={`${row.label}-${rowIndex}`}
                style={{ display: "flex", alignItems: "center", gap: 6, height: 44 }}
              >
                <div style={{ width: LABEL_WIDTH, display: "flex", alignItems: "center", gap: 10 }}>
                  <div
                    style={{
                      width: 13,
                      height: 13,
                      borderRadius: 7,
                      backgroundColor: row.color,
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ display: "flex", fontSize: labelFontSize(row.label), fontWeight: 600, whiteSpace: "nowrap" }}>{fitLabel(row.label)}</div>
                </div>
                {row.cells.map((cell, cellIndex) => (
                  <div
                    key={`${row.label}-${cellIndex}`}
                    style={{
                      flex: 1,
                      height: 36,
                      borderRadius: 8,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 19,
                      fontWeight: 700,
                      ...cellStyle(cell),
                    }}
                  >
                    <CellMark cell={cell} />
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        <div style={{ marginTop: "auto", display: "flex", justifyContent: "flex-end" }}>
          <div style={{ fontSize: 18, color: "#8a927f", display: "flex" }}>Shared from Daymark</div>
        </div>
      </div>
    ),
    {
      width: data.days.length > 7 ? 96 + LABEL_WIDTH + data.days.length * 36 + (data.days.length - 1) * 6 : 1200,
      height: cardHeight,
      headers: {
        "Content-Disposition": `attachment; filename="daymark-${data.period}-${data.weekStart.slice(0, data.period === "month" ? 7 : 10)}.png"`,
        "Cache-Control": "private, no-store",
      },
    },
  );
}

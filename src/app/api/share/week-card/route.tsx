import { createHash } from "node:crypto";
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

/**
 * Bounded in-memory render cache (QA D1, owner-approved): Satori layout over
 * a full habit grid is by far the slowest part of this route, while the grid
 * fetch itself is cheap. Cards are keyed by a fingerprint of the rendered
 * data, so edits/grants changes always miss. Hard caps keep memory bounded
 * regardless of traffic: at most 24 cards and 8 MB total, LRU eviction.
 * Process-local by design — on multi-instance hosting each instance simply
 * renders once per card; no shared store or extra infrastructure.
 */
const CACHE_MAX_ENTRIES = 24;
const CACHE_MAX_BYTES = 8 * 1024 * 1024;
const cardCache = new Map<string, { png: Buffer; etag: string }>();
let cardCacheBytes = 0;

function cardEtag(fingerprint: string): string {
  return `"ethos-card-${fingerprint}"`;
}

function cacheGet(key: string): { png: Buffer; etag: string } | undefined {
  const hit = cardCache.get(key);
  if (!hit) return undefined;
  // Refresh LRU position.
  cardCache.delete(key);
  cardCache.set(key, hit);
  return hit;
}

function cacheSet(key: string, png: Buffer, etag: string) {
  const prior = cardCache.get(key);
  if (prior) {
    cardCacheBytes -= prior.png.length;
    cardCache.delete(key);
  }
  if (png.length > CACHE_MAX_BYTES) return; // Never cache an oversized card.
  while (
    cardCache.size >= CACHE_MAX_ENTRIES ||
    cardCacheBytes + png.length > CACHE_MAX_BYTES
  ) {
    const oldest = cardCache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    cardCacheBytes -= (cardCache.get(oldest)?.png.length ?? 0);
    cardCache.delete(oldest);
  }
  cardCache.set(key, { png, etag });
  cardCacheBytes += png.length;
}

function cellStyle(cell: GridCell): Record<string, string | number> {
  // Mirrors the app grid tones (tracking.module.css): done green wash + deep
  // green glyph, partial amber wash, missed rose wash, excused subdued beige.
  switch (cell) {
    case 1:
      return { backgroundColor: "#dbefe3", color: "#166534", borderWidth: 1, borderColor: "#83a384" };
    case 0:
      return { backgroundColor: "#f6e4e3", color: "#b42318", borderWidth: 1, borderColor: "#cb8678" };
    case 0.5:
      return { backgroundColor: "#f7ebe4", color: "#b85c1e", borderWidth: 1, borderColor: "#cc9f7a" };
    case "excused":
      return { backgroundColor: "#efe9dc", color: "#625e55", borderWidth: 1.5, borderStyle: "dashed", borderColor: "#a89f8d" };
    default:
      return { backgroundColor: "#ffffff", color: "#625e55", borderWidth: 1, borderColor: "#ddd6c6" };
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

/**
 * Cell marks identical to the app grid (habit-grid-table statusIcon):
 * ✔ done, ◐ partial (half-filled disc), × missed, △ excused (CSS triangle),
 * – no log. Text glyphs keep Satori fast (QA D1: per-cell SVGs made
 * rasterization ~57s locally); the half-disc and triangle are CSS shapes
 * because ◐/△/✗ fall outside the card font's coverage (verified by rendering).
 */
function CellMark({ cell }: { cell: GridCell }) {
  switch (cell) {
    case 1:
      return <div style={{ display: "flex", fontSize: 21, fontWeight: 800, color: "#166534" }}>✔</div>;
    case 0.5:
      return (
        <div
          style={{
            width: 17,
            height: 17,
            borderRadius: 999,
            borderWidth: 2.5,
            borderStyle: "solid",
            borderColor: "#b85c1e",
            background: "linear-gradient(90deg, #b85c1e 50%, transparent 50%)",
          }}
        />
      );
    case 0:
      // "×" (not "✗"): the ✗ glyph is missing from the card font and tofu-boxes.
      return <div style={{ display: "flex", fontSize: 23, fontWeight: 800, color: "#b42318" }}>×</div>;
    case "excused":
      // Outline warning triangle drawn with clip-path triangles (the △ glyph
      // is missing from the card font, and Satori mishandles transparent
      // borders): fg triangle, cell-bg inner triangle, "!" centred — reads
      // as the app's TriangleAlert icon at card scale.
      return (
        <div style={{ display: "flex", position: "relative", width: 20, height: 18 }}>
          <div style={{ width: 20, height: 18, backgroundColor: "#625e55", clipPath: "polygon(50% 0%, 100% 100%, 0% 100%)" }} />
          <div style={{ position: "absolute", top: 5, left: 4, width: 12, height: 11, backgroundColor: "#efe9dc", clipPath: "polygon(50% 0%, 100% 100%, 0% 100%)" }} />
          <div style={{ position: "absolute", top: 8, left: 0, width: "100%", display: "flex", justifyContent: "center", fontSize: 9, fontWeight: 800, color: "#625e55" }}>!</div>
        </div>
      );
    default:
      return <div style={{ display: "flex", fontSize: 18, fontWeight: 700, color: "#625e55" }}>–</div>;
  }
}

/**
 * Downloadable weekly grid card (PNG), rendered server-side from the same
 * consent-filtered grants as the in-ETHOS partner report: one row per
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
      firstName: (profile?.name ?? "ETHOS").trim().split(/\s+/)[0] || "ETHOS",
      days: grid.days,
      rows: grid.rows,
      performancePercent: grid.performancePercent,
      solo: !partnerId,
      period: month ? "month" : "week",
    };
  } catch (error) {
    return routeErrorResponse(error);
  }

  // Fingerprint the rendered content so any data/grant change misses the cache.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([data.weekStart, data.weekEnd, data.firstName, data.days, data.rows, data.performancePercent, data.solo, data.period]))
    .digest("hex")
    .slice(0, 32);
  const etag = cardEtag(fingerprint);
  const cacheKey = `${fingerprint}`;
  const disposition = `attachment; filename="ethos-${data.period}-${data.weekStart.slice(0, data.period === "month" ? 7 : 10)}.png"`;
  const responseHeaders = {
    "Content-Disposition": disposition,
    "Cache-Control": "private, max-age=60, must-revalidate",
    ETag: etag,
  };
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: responseHeaders });
  }
  const cached = cacheGet(cacheKey);
  if (cached) {
    return new Response(new Uint8Array(cached.png), {
      headers: { ...responseHeaders, "Content-Type": "image/png" },
    });
  }

  const shown = data.rows;
  const cardHeight = Math.max(690, 300 + shown.length * 50);
  const rendered = new ImageResponse(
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
          <div style={{ display: "flex", alignItems: "flex-end", gap: 4, paddingBottom: 8 }}>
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
                style={{ display: "flex", alignItems: "center", gap: 4, height: 44 }}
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
                      height: 40,
                      borderRadius: 4,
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
          <div style={{ fontSize: 18, color: "#8b8880", display: "flex" }}>Shared from ETHOS</div>
        </div>
      </div>
    ),
    {
      width: data.days.length > 7 ? 96 + LABEL_WIDTH + data.days.length * 40 + (data.days.length - 1) * 4 : 1200,
      height: cardHeight,
    },
  );
  const png = Buffer.from(await rendered.arrayBuffer());
  cacheSet(cacheKey, png, etag);
  return new Response(new Uint8Array(png), {
    headers: { ...responseHeaders, "Content-Type": "image/png" },
  });
}

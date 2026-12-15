import { createHash } from "node:crypto";
import { ImageResponse } from "next/og";
import { z } from "zod";
import { requireLiveSession } from "@/server/dal/auth-guard";
import { getYearInReview, type YearReviewPayload } from "@/server/dal/year-review-repository";
import { assertExpectedWorkspace } from "@/server/http/workspace-scope";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CACHE_MAX_ENTRIES = 24;
const CACHE_MAX_BYTES = 8 * 1024 * 1024;
const cardCache = new Map<string, { png: Buffer; etag: string }>();
let cardCacheBytes = 0;

function cacheGet(key: string): { png: Buffer; etag: string } | undefined {
  const hit = cardCache.get(key);
  if (!hit) return undefined;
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
  if (png.length > CACHE_MAX_BYTES) return;
  while (
    cardCache.size >= CACHE_MAX_ENTRIES ||
    cardCacheBytes + png.length > CACHE_MAX_BYTES
  ) {
    const oldest = cardCache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    cardCacheBytes -= cardCache.get(oldest)?.png.length ?? 0;
    cardCache.delete(oldest);
  }
  cardCache.set(key, { png, etag });
  cardCacheBytes += png.length;
}

function fmtHours(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function cardHeaders(year: number, etag: string, cacheStatus: "HIT" | "MISS"): HeadersInit {
  return {
    "Content-Type": "image/png",
    "Content-Disposition": `attachment; filename="ethos-year-${year}.png"`,
    "Cache-Control": "private, no-cache",
    ETag: etag,
    "X-Card-Cache": cacheStatus,
  };
}

export async function GET(request: Request) {
  let review: YearReviewPayload;
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const { year } = z
      .object({ year: z.coerce.number().int().min(2020).max(2100).optional() })
      .parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    const resolvedYear = year ?? new Date().getUTCFullYear();
    review = await getYearInReview(user.id, resolvedYear);
  } catch (error) {
    return routeErrorResponse(error);
  }

  const fingerprint = createHash("sha256").update(JSON.stringify(review)).digest("hex").slice(0, 24);
  const etag = `"ethos-year-card-${fingerprint}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, no-cache" } });
  }
  const cached = cacheGet(fingerprint);
  if (cached) {
    return new Response(new Uint8Array(cached.png), {
      status: 200,
      headers: cardHeaders(review.year, cached.etag, "HIT"),
    });
  }

  const width = 1200;
  const height = 820;
  const stats = [
    {
      label: "HABIT COMPLETION",
      value: review.habits.overallRate !== null ? `${review.habits.overallRate}%` : "--",
      sub: `${review.habits.completedCheckIns} of ${review.habits.scheduledOpportunities} check-ins`,
    },
    {
      label: "DAYS CONQUERED",
      value: String(review.habits.conqueredDays),
      sub: `Best streak: ${review.habits.bestConquestStreak}d`,
    },
    {
      label: "FOCUS TIME",
      value: fmtHours(review.focus.totalSeconds),
      sub: `${review.focus.sessionsCount} sessions`,
    },
    {
      label: "READING",
      value: `${review.reading.pagesRead} pp`,
      sub: `${review.reading.booksFinished} finished`,
    },
    {
      label: "TASKS DONE",
      value: String(review.tasks.completedCount),
      sub: `${review.goals.completedCount} goals completed`,
    },
    {
      label: "JOURNAL",
      value: String(review.journal.entriesCount),
      sub: "private entries",
    },
  ];

  const image = new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#0B0B0D",
          color: "#F5F1E8",
          padding: "56px 64px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", fontSize: 16, fontWeight: 700, letterSpacing: 4, color: "#F2C744" }}>
              ETHOS · YEAR IN REVIEW
            </div>
            <div style={{ display: "flex", fontSize: 56, fontWeight: 700, letterSpacing: -1.5, color: "#F5F1E8" }}>
              {review.firstName}&apos;s {review.year}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              padding: "10px 18px",
              borderRadius: 999,
              border: "1px solid #2b2926",
              backgroundColor: "#161513",
              color: "#B5B0A7",
              fontSize: 16,
              fontWeight: 600,
            }}
          >
            {review.range.from} to {review.range.to}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 20 }}>
          {stats.map((item) => (
            <div
              key={item.label}
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                width: 344,
                height: 148,
                padding: "22px 24px",
                borderRadius: 16,
                backgroundColor: "#161513",
                border: "1px solid #2b2926",
              }}
            >
              <div style={{ display: "flex", fontSize: 13, fontWeight: 700, letterSpacing: 2, color: "#B5B0A7" }}>
                {item.label}
              </div>
              <div style={{ display: "flex", fontSize: 40, fontWeight: 700, color: "#F2C744" }}>
                {item.value}
              </div>
              <div style={{ display: "flex", fontSize: 15, color: "#B5B0A7" }}>{item.sub}</div>
            </div>
          ))}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10,
            padding: "20px 24px",
            borderRadius: 16,
            backgroundColor: "#161513",
            border: "1px solid #2b2926",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", fontSize: 13, fontWeight: 700, letterSpacing: 2, color: "#B5B0A7" }}>
              MONTHLY CONSISTENCY
            </div>
            <div style={{ display: "flex", fontSize: 14, color: "#B5B0A7" }}>
              {review.habits.bestMonth
                ? `Best month: ${review.habits.bestMonth.label} (${review.habits.bestMonth.completionRate}%)`
                : "No scheduled months yet"}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", height: 92, gap: 12 }}>
            {review.habits.monthly.map((m) => {
              const pct = m.completionRate ?? 0;
              const barHeight = m.completionRate === null ? 6 : Math.max(10, Math.round((pct / 100) * 68));
              const barColor =
                m.completionRate === null
                  ? "#2b2926"
                  : pct >= 70
                    ? "#4ade80"
                    : pct >= 40
                      ? "#F2C744"
                      : "#D33D34";
              return (
                <div key={m.month} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, flex: 1 }}>
                  <div style={{ display: "flex", width: "100%", height: barHeight, borderRadius: 6, backgroundColor: barColor }} />
                  <div style={{ display: "flex", fontSize: 13, color: "#B5B0A7" }}>{m.label}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 15, color: "#B5B0A7" }}>
          <div style={{ display: "flex" }}>
            {review.habits.bestHabit
              ? `Top habit: ${review.habits.bestHabit.name} (${review.habits.bestHabit.completionRate}%)`
              : "Built with kept promises."}
          </div>
          <div style={{ display: "flex", color: "#F2C744", fontWeight: 700 }}>ethos-habits.vercel.app</div>
        </div>
      </div>
    ),
    { width, height }
  );

  const png = Buffer.from(await image.arrayBuffer());
  cacheSet(fingerprint, png, etag);
  return new Response(new Uint8Array(png), {
    status: 200,
    headers: cardHeaders(review.year, etag, "MISS"),
  });
}

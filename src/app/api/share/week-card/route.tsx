import { ImageResponse } from "next/og";
import { partnerReportQuerySchema } from "@/domain/validation";
import { weekEndFor } from "@/domain/weekly-review";
import type { PartnerReportEntry } from "@/domain/partner-reports";
import { requireLiveSession } from "@/server/dal/auth-guard";
import { partnerReportRepository } from "@/server/dal/partner-report-repository";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { assertExpectedWorkspace } from "@/server/http/workspace-scope";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface WeekCardData {
  weekStart: string;
  weekEnd: string;
  firstName: string;
  entries: PartnerReportEntry[];
  published: boolean;
}

/**
 * Downloadable weekly partner-report card (PNG).
 *
 * Server-rendered from the same consent-filtered snapshot the partner sees
 * in Daymark (published copy when present, otherwise the live draft), so
 * the image can never contain fields the owner has not granted for weekly
 * summaries. Requires the owner's session; the partner relationship and
 * safety boundaries are enforced by partnerReportRepository.getWeek.
 */
export async function GET(request: Request) {
  let data: WeekCardData;
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const { partnerId, week } = partnerReportQuerySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    const profile = await workspaceRepository.getProfile(user.id).catch(() => null);
    const report = await partnerReportRepository.getWeek(
      user.id,
      partnerId,
      user.timezone ?? profile?.timezone ?? "UTC",
      week,
    );
    data = {
      weekStart: report.weekStart,
      weekEnd: weekEndFor(report.weekStart),
      firstName: (profile?.name ?? "Daymark").trim().split(/\s+/)[0] || "Daymark",
      entries: report.published?.entries ?? report.draft,
      published: Boolean(report.published),
    };
  } catch (error) {
    return routeErrorResponse(error);
  }

  const shown = data.entries.slice(0, 8);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#f6f3ec",
          padding: "56px 64px",
          fontFamily: "sans-serif",
          color: "#1b211b",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: -0.5 }}>Daymark week</div>
          <div style={{ fontSize: 24, color: "#5b6659", display: "flex" }}>
            {`${data.weekStart} → ${data.weekEnd}`}
          </div>
        </div>
        <div style={{ fontSize: 26, color: "#3d4a3d", marginTop: 10 }}>
          {`${data.firstName}’s shared habits this week`}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, marginTop: 36 }}>
          {shown.length === 0 ? (
            <div style={{ fontSize: 26, color: "#5b6659" }}>Nothing shared for this week yet.</div>
          ) : (
            shown.map((entry, index) => (
              <div key={`${entry.label}-${index}`} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ fontSize: 27, fontWeight: 600 }}>{entry.label}</div>
                <div style={{ fontSize: 22, color: "#3d4a3d" }}>
                  {entry.fields.map((field) => `${field.label}: ${field.value}`).join(" · ").slice(0, 140)}
                </div>
              </div>
            ))
          )}
          {data.entries.length > shown.length ? (
            <div style={{ fontSize: 22, color: "#5b6659", display: "flex" }}>{`+${data.entries.length - shown.length} more shared habits`}</div>
          ) : null}
        </div>
        <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", fontSize: 20, color: "#7a8478" }}>
          <span>Shared from Daymark</span>
          <span>{data.published ? "Published snapshot" : "Preview snapshot"}</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Content-Disposition": `attachment; filename="daymark-week-${data.weekStart}.png"`,
        "Cache-Control": "private, no-store",
      },
    },
  );
}

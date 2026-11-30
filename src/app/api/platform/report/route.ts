import { ACTION_LABELS, FREQUENCY_LABELS, FUNNEL_STEPS, utcDay } from "@/domain/platform-analytics";
import { routeErrorResponse } from "@/server/http/responses";
import { loadOwnerReport } from "@/server/platform-usage/report";

/** Same live owner check as the page. Only aggregates can be downloaded. */
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  try {
    const { report, window } = await loadOwnerReport(
      p.get("range") ?? undefined,
      p.get("through") ?? undefined
    );
    if (report.state === "unavailable")
      return new Response("Reporting is unavailable.", { status: 503 });
    if (report.state !== "ready")
      return new Response("Tracking is not configured.", { status: 409 });
    if (report.data.oldest === null)
      return new Response("No observations through this date.", { status: 409 });
    const r = report.data;
    const rows = [
      ["Metric", "Value"],
      ["From (UTC)", utcDay(window.start)],
      ["Through (UTC)", utcDay(window.lastDay)],
      ["Earliest retained observation (UTC)", new Date(report.data.oldest).toISOString()],
      ["Population", "Opted-in browsers only; earlier history is unknown"],
      ["Unique browsers", r.visitors],
      ["Visits", r.visits],
      ["Browsers with two or more visits", r.returning],
      ["Visits per visitor", r.visitors ? r.visits / r.visitors : ""],
      ["Returning visitor fraction", r.visitors ? r.returning / r.visitors : ""],
      ["DAU", r.dau],
      ["WAU", r.wau],
      ["MAU", r.mau],
      ["Mean observed visit seconds", r.duration === null ? "" : r.duration / 1000],
      [],
      ["Bucket start (UTC)", "Bucket end (UTC)", "Visits", "Unique browsers"],
      ...r.trend.map((b) => [b.from, b.through, b.visits ?? "", b.visitors ?? ""]),
      [],
      ["Action", "Events", "Unique browsers"],
      ...r.actions.map((a) => [ACTION_LABELS[a.name][0], a.count, a.reach]),
      [],
      ["Retention day", "Returned", "Eligible", "Returned fraction"],
      ...r.retention.map((d) => [
        d.day,
        d.eligible ? d.returned : "",
        d.eligible,
        d.eligible ? d.returned / d.eligible : "",
      ]),
      [],
      ["Visits per browser", "Browsers"],
      ...FREQUENCY_LABELS.map((label, i) => [label, r.frequency[i]]),
      [],
      ["First screen width in visit", "Visits"],
      ...r.devices.map((v) => [v.label, v.count]),
      [],
      ["Ordered funnel step", "Browsers", "Drop-off from previous step"],
      ...FUNNEL_STEPS.map((label, i) => {
        const previous = r.funnel[i - 1];
        return [label, r.funnel[i], previous ? previous - r.funnel[i]! : ""];
      }),
    ];
    return new Response(
      rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\r\n"),
      {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="daymark-usage-${window.days}d-${utcDay(window.lastDay)}.csv"`,
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    return routeErrorResponse(error);
  }
}

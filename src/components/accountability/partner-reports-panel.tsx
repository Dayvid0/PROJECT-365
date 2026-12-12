"use client";

import { useState } from "react";
import { FileText, TriangleAlert } from "lucide-react";
import styles from "@/components/trust/trust.module.css";
import trackingStyles from "@/components/tracking/tracking.module.css";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PartnerReportEntry } from "@/domain/partner-reports";
import type { PartnerSummary } from "@/domain/types";
import { shiftWeekStart, weekEndFor } from "@/domain/weekly-review";
import { usePartnerReportWeek, usePublishPartnerReport } from "@/lib/hooks/use-accountability";
import { errorMessage } from "@/lib/api";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";

const WEEKDAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];

type ReportDay = NonNullable<PartnerReportEntry["days"]>[number];

function dayTone(day: ReportDay): string | undefined {
  switch (day) {
    case 1:
      return trackingStyles.gridDone;
    case 0.5:
      return trackingStyles.gridPartial;
    case 0:
      return trackingStyles.gridMissed;
    case "excused":
      return trackingStyles.gridExcused;
    default:
      return trackingStyles.gridNone;
  }
}

function DayMark({ day }: { day: ReportDay }) {
  switch (day) {
    case 1:
      return <>✔</>;
    case 0.5:
      return <>◐</>;
    case 0:
      return <>✗</>;
    case "excused":
      return <TriangleAlert className="size-3" aria-hidden="true" />;
    default:
      return <>–</>;
  }
}

/**
 * Partner report entries render exactly like the owner's habit grid
 * (owner, 2026-12-12): one Mon–Sun header row, then each habit as a row
 * with the grid's own cell tones and icons (✔ green done, ◐ partial,
 * ✗ missed, excused, – no log). No text-field breakdowns.
 */
export function ReportEntries({ entries, weekStart }: { entries: PartnerReportEntry[]; weekStart?: string }) {
  const hasDays = entries.some((entry) => entry.days && entry.days.length === 7);
  const dayNumber = (dayIndex: number) =>
    weekStart
      ? Number(new Date(Date.UTC(Number(weekStart.slice(0, 4)), Number(weekStart.slice(5, 7)) - 1, Number(weekStart.slice(8, 10)) + dayIndex)).toISOString().slice(8, 10))
      : "";
  return (
    <div role="img" aria-label={`Shared habits week grid${weekStart ? `, week of ${weekStart}` : ""}`}>
      <div className="flex gap-1" aria-hidden="true">
        <span className="w-[36%] shrink-0 self-end pb-1 text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase">Habit</span>
        {Array.from({ length: 7 }, (_, dayIndex) => (
          <div key={dayIndex} className="flex flex-1 flex-col items-center">
            <span className="text-[11px] font-semibold tabular-nums">{dayNumber(dayIndex)}</span>
            <span className="text-[10px] text-muted-foreground">{WEEKDAY_INITIALS[dayIndex]}</span>
          </div>
        ))}
      </div>
      <ul className="mt-1 space-y-1" aria-hidden="true">
        {entries.map((entry, index) => (
          <li key={`${entry.label}-${index}`} className="flex items-center gap-1">
            <span className="flex w-[36%] shrink-0 items-center gap-1.5 pr-1" title={entry.label}>
              {entry.color ? (
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
              ) : null}
              <span className="truncate text-sm font-medium">{entry.label}</span>
            </span>
            {hasDays && entry.days && entry.days.length === 7 ? (
              entry.days.map((day, dayIndex) => (
                <span
                  key={dayIndex}
                  className={cn(trackingStyles.gridCell, dayTone(day), "flex h-8 flex-1 items-center justify-center")}
                >
                  <DayMark day={day} />
                </span>
              ))
            ) : (
              <span className="flex-1 text-sm text-muted-foreground">–</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PartnerReportsPanel({ userId, partners }: { userId: string; partners: PartnerSummary[] }) {
  const [selected, setSelected] = useState("");
  const [week, setWeek] = useState<string>();
  const online = useOnlineStatus();
  const choices = [...new Map(partners.map((partner) => [partner.userId, partner])).values()];
  const partnerId = choices.some((partner) => partner.userId === selected) ? selected : choices[0]?.userId ?? "";
  const report = usePartnerReportWeek(userId, partnerId, week, online);
  const publish = usePublishPartnerReport(userId);
  const data = online && !report.isError ? report.data : undefined;

  return (
    <Card className={styles.panel}>
      <CardHeader>
        <CardTitle className={styles.panelTitle}>
          <span className="flex items-center gap-2"><FileText className="size-4 text-primary" /> Partner reports</span>
        </CardTitle>
        <CardDescription className={styles.panelDescription}>
          Preview and publish a report to one accepted partner. It stays in ETHOS and only uses fields you granted for weekly summaries. Your private weekly reflection is never included.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!online ? <p className={styles.empty}>Reconnect to open partner reports.</p> : !partnerId ? (
          <p className={styles.empty}>Connect with a partner before sharing a report.</p>
        ) : (
          <>
            <div className="max-w-sm space-y-2">
              <Label htmlFor="report-partner">Report partner</Label>
              <Select value={partnerId} onValueChange={(id) => { setSelected(id); setWeek(undefined); }}>
                <SelectTrigger id="report-partner" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{choices.map(({ userId: id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {report.isError ? <p className={styles.empty} role="alert">Partner reports are unavailable: {errorMessage(report.error)}</p> : null}
            {report.isPending ? <p role="status" className={styles.rowMeta}>Loading this week…</p> : null}
            {data ? (
              <>
                <div className="flex flex-wrap items-center gap-2" aria-label="Report week">
                  <Button variant="outline" size="sm" onClick={() => setWeek(shiftWeekStart(data.weekStart, -1))}>Previous week</Button>
                  <span className={styles.rowMeta}>{data.weekStart} to {weekEndFor(data.weekStart)}</span>
                  {week ? <Button variant="outline" size="sm" onClick={() => setWeek(undefined)}>Current week</Button> : null}
                </div>
                <section className="space-y-2" aria-label="Outgoing partner report">
                  <h3 className={styles.subsectionTitle}>Report preview</h3>
                  {data.draft.length ? (
                    <>
                      <ReportEntries entries={data.draft} weekStart={data.weekStart} />
                      <Button disabled={publish.isPending || report.isFetching} onClick={() => publish.mutate({ recipientId: partnerId, weekStart: data.weekStart })}>
                        {data.published ? "Update published report" : "Publish in ETHOS"}
                      </Button>
                    </>
                  ) : <p className={styles.empty}>Choose Weekly summary when granting fields to this partner to start a report.</p>}
                  {data.published ? <p className={styles.rowMeta}>Published {new Date(data.published.updatedAt).toLocaleString()}. A new preview does not change the published copy until you update it.</p> : null}
                </section>
                <section className="space-y-2 border-t border-border pt-4" aria-label="Received partner report">
                  <h3 className={styles.subsectionTitle}>From your partner</h3>
                  {data.received ? <ReportEntries entries={data.received.entries} weekStart={data.received.weekStart} /> : <p className={styles.empty}>No shared report for this week.</p>}
                </section>
              </>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

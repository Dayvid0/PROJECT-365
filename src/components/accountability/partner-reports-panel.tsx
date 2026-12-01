"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import styles from "@/components/trust/trust.module.css";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PartnerReportEntry } from "@/domain/partner-reports";
import type { PartnerSummary } from "@/domain/types";
import { shiftWeekStart, weekEndFor } from "@/domain/weekly-review";
import { usePartnerReportWeek, usePublishPartnerReport } from "@/lib/hooks/use-accountability";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";

function ReportEntries({ entries }: { entries: PartnerReportEntry[] }) {
  return (
    <ul className={styles.rowList}>
      {entries.map(({ label, fields }, index) => (
        <li key={`${label}-${index}`} className={`${styles.row} flex-col items-stretch`}>
          <p className={`${styles.rowTitle} break-words`}>{label}</p>
          <dl className="space-y-1 text-sm">
            {fields.map(({ field, label, value }) => (
              <div key={field}>
                <dt className="inline font-medium">{label}: </dt>
                <dd className="inline whitespace-pre-wrap break-words text-muted-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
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
          Preview and publish a report to one accepted partner. It stays in Daymark and only uses fields you granted for weekly summaries. Your private weekly reflection is never included.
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
            {report.isError ? <p className={styles.empty} role="status">Partner reports are unavailable.</p> : null}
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
                      <ReportEntries entries={data.draft} />
                      <Button disabled={publish.isPending || report.isFetching} onClick={() => publish.mutate({ recipientId: partnerId, weekStart: data.weekStart })}>
                        {data.published ? "Update published report" : "Publish in Daymark"}
                      </Button>
                    </>
                  ) : <p className={styles.empty}>Choose Weekly summary when granting fields to this partner to start a report.</p>}
                  {data.published ? <p className={styles.rowMeta}>Published {new Date(data.published.updatedAt).toLocaleString()}. A new preview does not change the published copy until you update it.</p> : null}
                </section>
                <section className="space-y-2 border-t border-border pt-4" aria-label="Received partner report">
                  <h3 className={styles.subsectionTitle}>From your partner</h3>
                  {data.received ? <ReportEntries entries={data.received.entries} /> : <p className={styles.empty}>No shared report for this week.</p>}
                </section>
              </>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

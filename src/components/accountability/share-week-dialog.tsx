"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { shiftWeekStart, weekEndFor, weekStartFor } from "@/domain/weekly-review";
import { usePartners, usePartnerReportWeek, usePublishPartnerReport } from "@/lib/hooks/use-accountability";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";

/**
 * "Share week" for the habit Grid: publishes the existing consent-scoped
 * partner report for one accepted partner, or downloads the same snapshot
 * as a server-rendered image card for partners outside Daymark. The
 * preview below is exactly what will be sent — only fields granted for
 * weekly summaries are included, and the private weekly reflection is
 * never part of a partner report.
 */
export function ShareWeekDialog({ userId }: { userId: string }) {
  const online = useOnlineStatus();
  const partnersQuery = usePartners(userId);
  const partners = [...new Map((partnersQuery.data?.partners ?? []).map((partner) => [partner.userId, partner])).values()];
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const [week, setWeek] = useState<string>();
  const partnerId = partners.some((partner) => partner.userId === selected) ? selected : partners[0]?.userId ?? "";
  const report = usePartnerReportWeek(userId, partnerId, week, online);
  const publish = usePublishPartnerReport(userId);
  const data = online && !report.isError ? report.data : undefined;
  // Download works with no partner tagged: solo mode renders the owner's
  // own full week grid. Partner mode is used only when a granted preview exists.
  const currentWeekStart = weekStartFor(
    `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-${String(new Date().getDate()).padStart(2, "0")}`,
  );
  const downloadWeek = data?.weekStart ?? currentWeekStart;
  const downloadHref = partnerId && data?.draft.length
    ? `/api/share/week-card?partnerId=${encodeURIComponent(partnerId)}&week=${encodeURIComponent(downloadWeek)}`
    : `/api/share/week-card?week=${encodeURIComponent(downloadWeek)}`;
  const soloDownload = !(partnerId && data?.draft.length);

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Share2 className="size-4" aria-hidden="true" /> Share week
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share this week</DialogTitle>
            <DialogDescription>
              Send your partner a snapshot of this week using only the fields you granted for weekly
              summaries. Your private weekly reflection is never included.
            </DialogDescription>
          </DialogHeader>
          {!online ? (
            <p className="text-sm text-muted-foreground" role="status">Reconnect to share a week.</p>
          ) : partnersQuery.isPending ? (
            <p className="text-sm text-muted-foreground" role="status">Loading partners…</p>
          ) : !partnerId ? (
            <p className="text-sm text-muted-foreground">
              No partner connected yet — you can still download your own week card below.{" "}
              <Link href="/app/accountability" className="font-medium underline underline-offset-4">Open Accountability</Link>
            </p>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="share-week-partner">Partner</Label>
                <Select value={partnerId} onValueChange={(id) => { setSelected(id); setWeek(undefined); }}>
                  <SelectTrigger id="share-week-partner" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {partners.map((partner) => (
                      <SelectItem key={partner.userId} value={partner.userId}>{partner.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {report.isError ? (
                <p className="text-sm text-destructive" role="alert">Partner reports are unavailable right now.</p>
              ) : report.isPending || !data ? (
                <p className="text-sm text-muted-foreground" role="status">Loading this week…</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2" aria-label="Report week">
                    <Button variant="outline" size="sm" onClick={() => setWeek(shiftWeekStart(data.weekStart, -1))}>Previous week</Button>
                    <span className="text-sm tabular-nums">{data.weekStart} to {weekEndFor(data.weekStart)}</span>
                    {week ? <Button variant="outline" size="sm" onClick={() => setWeek(undefined)}>Current week</Button> : null}
                  </div>
                  {data.draft.length ? (
                    <ul className="space-y-3" aria-label="Week preview">
                      {data.draft.map((entry) => (
                        <li key={entry.label} className="min-w-0">
                          <p className="truncate text-sm font-medium">{entry.label}</p>
                          {entry.fields.map((field) => (
                            <p key={field.field} className="truncate text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">{field.label}:</span> {field.value}
                            </p>
                          ))}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Nothing to share yet. Choose “Weekly summary” when granting fields to this partner in{" "}
                      <Link href="/app/accountability" className="font-medium underline underline-offset-4">Accountability</Link>.
                    </p>
                  )}
                  {data.published ? (
                    <p className="text-xs text-muted-foreground">
                      Published {new Date(data.published.updatedAt).toLocaleString()}. Publishing again replaces that snapshot.
                    </p>
                  ) : null}
                </>
              )}
            </div>
          )}
          {soloDownload ? (
            <p className="text-xs text-muted-foreground">Downloading your own week card — no partner fields.</p>
          ) : null}
          <DialogFooter className="sm:justify-between">
            <Button variant="outline" asChild>
              <a href={downloadHref} download={`daymark-week-${downloadWeek}.png`}>
                <Download className="size-4" aria-hidden="true" /> Download image
              </a>
            </Button>
            <Button
              disabled={!data?.draft.length || publish.isPending}
              onClick={() => partnerId && data && publish.mutate({ recipientId: partnerId, weekStart: data.weekStart })}
            >
              {publish.isPending ? "Publishing…" : data?.published ? "Update published report" : "Publish in Daymark"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

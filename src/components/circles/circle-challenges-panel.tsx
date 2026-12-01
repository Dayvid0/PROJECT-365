"use client";

import { useState } from "react";
import { Flag, Sparkles, Trash2 } from "lucide-react";
import styles from "@/components/trust/trust.module.css";
import {
  useCircleChallenges,
  useCreateCircleChallenge,
  useDeleteCircleChallenge,
  useSetCircleChallengeParticipation,
} from "@/lib/hooks/use-circles";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useExternalClock } from "@/lib/hooks/use-external-clock";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";

interface ReportRequest {
  targetId: string;
  targetUserId: string;
  detail: string;
}

interface CircleChallengesPanelProps {
  userId: string;
  circleId: string;
  onReport: (request: ReportRequest) => void;
}

export function CircleChallengesPanel({
  userId,
  circleId,
  onReport,
}: CircleChallengesPanelProps) {
  const online = useOnlineStatus();
  const now = useExternalClock(60_000);
  const challenges = useCircleChallenges(userId, circleId, online);
  const create = useCreateCircleChallenge(userId, circleId);
  const participation = useSetCircleChallengeParticipation(userId, circleId);
  const remove = useDeleteCircleChallenge(userId, circleId);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [standing, setStanding] = useState<{ challengeId: string; alias: string } | null>(null);
  const data = online && !challenges.isError ? challenges.data : undefined;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim() || !startDate || !endDate) return;
    try {
      await create.mutateAsync({
        title: title.trim(),
        description: description.trim() || null,
        startsAt: new Date(`${startDate}T00:00:00`).toISOString(),
        endsAt: new Date(`${endDate}T23:59:59`).toISOString(),
      });
      setTitle("");
      setDescription("");
      setStartDate("");
      setEndDate("");
    } catch {
      // Toast handled by the mutation hook.
    }
  };

  return (
    <Card className={styles.panel}>
      <CardHeader>
        <CardTitle className={styles.panelTitle}>
          <span className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" /> Private challenges
          </span>
        </CardTitle>
        <CardDescription className={styles.panelDescription}>
           Joining shows up in the total count only. An alias is optional for each challenge. Standings count opted-in joins, never habits, check-ins, or completion.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!online ? <p className={styles.empty}>Reconnect to open these private challenges.</p> : (
        <form className={styles.formGrid} onSubmit={(event) => void submit(event)}>
          <div className="space-y-2">
            <Label htmlFor="challenge-title">Challenge</Label>
            <Input
              id="challenge-title"
              maxLength={80}
              required
              value={title}
              placeholder="Ten quiet minutes each day"
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="challenge-description">Why it matters (optional)</Label>
            <Input
              id="challenge-description"
              maxLength={500}
              value={description}
              placeholder="A kind intention, not a score"
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="challenge-start">Starts</Label>
            <Input
              id="challenge-start"
              type="date"
              required
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="challenge-end">Ends</Label>
            <Input
              id="challenge-end"
              type="date"
              required
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={create.isPending}>
              Create private challenge
            </Button>
          </div>
        </form>)}

        {data?.challenges.length ? (
          <ul className={styles.rowList}>
            {data.challenges.map((challenge) => (
              <li key={challenge.id} className={`${styles.row} flex-col items-stretch text-sm`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className={styles.rowTitle}>{challenge.title}</p>
                    <p className={styles.rowMeta}>
                      {challenge.creatorName} ·{" "}
                      {new Date(challenge.startsAt).toLocaleDateString()} –{" "}
                      {new Date(challenge.endsAt).toLocaleDateString()}
                    </p>
                    {challenge.description ? (
                      <p className={`${styles.rowMeta} mt-1`}>{challenge.description}</p>
                    ) : null}
                    <p className={`${styles.rowMeta} mt-1`}>
                      {challenge.participantCount} joined · no progress shared
                    </p>
                  </div>
                  <div className={styles.rowActions}>
                    <Button
                      size="sm"
                      variant={challenge.viewerJoined ? "secondary" : "outline"}
                      aria-pressed={challenge.viewerJoined}
                      disabled={participation.isPending || (!challenge.viewerJoined && (now === null || Date.parse(challenge.endsAt) <= now))}
                      onClick={() =>
                        participation.mutate({
                          challengeId: challenge.id,
                          joined: !challenge.viewerJoined,
                        })
                      }
                    >
                      {challenge.viewerJoined ? "Leave challenge" : "Join challenge"}
                    </Button>
                    {challenge.viewerJoined && now !== null && Date.parse(challenge.endsAt) > now ? (
                      <Button variant="outline" size="sm" disabled={participation.isPending} onClick={() =>
                        setStanding({ challengeId: challenge.id, alias: challenge.viewerDisplayAlias ?? "" })
                      }>{challenge.viewerDisplayAlias ? "Edit standings alias" : "Appear in standings"}</Button>
                    ) : null}
                    {challenge.viewerDisplayAlias ? (
                      <Button variant="ghost" size="sm" disabled={participation.isPending} onClick={() =>
                        participation.mutate({ challengeId: challenge.id, joined: true, displayAlias: null })
                      }>Hide from standings</Button>
                    ) : null}
                    {challenge.canDelete ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={remove.isPending}
                        aria-label={`Delete challenge ${challenge.title}`}
                        onClick={() => remove.mutate(challenge.id)}
                      >
                        <Trash2 className="size-3.5" /> Delete
                      </Button>
                    ) : null}
                    {challenge.creatorId === userId ? null : (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Report challenge ${challenge.title}`}
                        onClick={() =>
                          onReport({
                            targetId: challenge.id,
                            targetUserId: challenge.creatorId,
                            detail: `Challenge: ${challenge.title}`,
                          })
                        }
                      >
                        <Flag className="size-3.5" /> Report
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : data ? (
          <p className={styles.empty}>No private challenges yet.</p>
        ) : challenges.isError && online ? <p role="status" className={styles.empty}>Private challenges are unavailable.</p> : null}
        {data ? (
          <section className="space-y-2 border-t border-border pt-4" aria-label="Participation standings">
            <h3 className={styles.subsectionTitle}>Participation standings</h3>
            <p className={styles.rowMeta}>Only current circle members can see this list. A private join never counts here.</p>
            {data.standings.length ? (
              <ol className={styles.rowList}>
                {data.standings.map(({ alias, joinedChallenges }, index) => (
                  <li key={index} className={styles.row}>
                    <span className={`${styles.rowTitle} break-all`}>{alias}</span>
                    <span className={styles.rowMeta}>{joinedChallenges} {joinedChallenges === 1 ? "challenge" : "challenges"} joined</span>
                  </li>
                ))}
              </ol>
            ) : <p className={styles.empty}>No one has opted in yet.</p>}
          </section>
        ) : null}
      </CardContent>
      <Dialog open={Boolean(standing) && online} onOpenChange={(open) => { if (!open) setStanding(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Appear in participation standings</DialogTitle>
            <DialogDescription>Choose an alias for this join. Members will see it and your opted-in challenge count, not your real name or private habit data.</DialogDescription>
          </DialogHeader>
          {standing ? (
            <form className="space-y-4" onSubmit={async (event) => {
              event.preventDefault();
              const alias = standing.alias.trim();
              if (!alias) return;
              try {
                await participation.mutateAsync({ challengeId: standing.challengeId, joined: true, displayAlias: alias });
                setStanding(null);
              } catch { /* The mutation explains the error. */ }
            }}>
              <div className="space-y-2">
                <Label htmlFor="standing-alias">Standings alias</Label>
                <Input id="standing-alias" required maxLength={80} value={standing.alias} onChange={(event) => setStanding({ ...standing, alias: event.target.value })} />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={!standing.alias.trim() || participation.isPending}>Show in standings</Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

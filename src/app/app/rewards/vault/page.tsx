"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Gift,
  Palette,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Trophy,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import type { VaultAvailability, VaultCategory, VaultReward } from "@/domain/vault";
import { useResolveWallet } from "@/lib/hooks/use-resolve-wallet";
import { useVaultRewards } from "@/lib/hooks/use-vault";
import { cn } from "@/lib/utils";
import styles from "@/components/tracking/tracking.module.css";

const CATEGORY_LABELS: Record<VaultCategory, string> = {
  insights: "Insights",
  ai: "AI",
  themes: "Themes",
  challenges: "Challenges",
};

const AVAILABILITY_LABELS: Record<VaultAvailability, string> = {
  draft: "Draft",
  coming_soon: "Coming soon",
  early_access: "Early access",
  available: "Available",
  sold_out: "Sold out",
  retired: "Retired",
};

const REWARD_ICONS: Record<string, LucideIcon> = {
  "advanced-insights": TrendingUp,
  "ethos-ai": Sparkles,
  "exclusive-themes": Palette,
  "exclusive-challenges": Trophy,
};

function iconFor(key: string): LucideIcon {
  return REWARD_ICONS[key] ?? Gift;
}

export default function VaultPage() {
  const userId = useWorkspaceUserId();
  // Remount per account so catalogue and wallet queries never leak across users.
  return <VaultContent key={userId} userId={userId} />;
}

function VaultContent({ userId }: { userId: string }) {
  const walletQuery = useResolveWallet(userId);
  const vaultQuery = useVaultRewards(userId);
  const rewards = vaultQuery.data?.rewards ?? [];

  return (
    <div className={cn("space-y-6", styles.page)}>
      <GrowSectionNav />

      <Link
        href="/app/rewards"
        className="inline-flex w-fit items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to Rewards
      </Link>

      <PageHeader
        eyebrow="Grow"
        title="ETHOS VAULT"
        description="Your consistency opens doors."
      />
      <p className="-mt-2 max-w-[65ch] text-sm text-muted-foreground">
        Explore exclusive experiences you can unlock with RESOLVE as they become available.
      </p>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4 text-[#F2C744]" aria-hidden="true" />
            Available RESOLVE
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {walletQuery.isLoading && !walletQuery.data ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading your RESOLVE balance…
            </p>
          ) : walletQuery.isError && !walletQuery.data ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="alert" className="text-sm text-destructive">
                Could not load your RESOLVE balance.
              </p>
              <Button variant="outline" size="sm" onClick={() => void walletQuery.refetch()}>
                <RefreshCw className="size-4" /> Retry
              </Button>
            </div>
          ) : (
            <p className="rounded-xl bg-[#1C1B18] px-4 py-3 font-serif text-4xl font-semibold text-[#F2C744] tabular-nums">
              {walletQuery.data?.summary.availableBalance ?? 0}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            Keep showing up to grow your RESOLVE. Rewards in the Vault are not redeemable yet.
          </p>
        </CardContent>
      </Card>

      <section className="space-y-3" aria-label="Vault rewards">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-xl font-medium">Upcoming experiences</h2>
          {rewards.length > 0 ? (
            <span className="text-sm text-muted-foreground tabular-nums">
              {rewards.length} {rewards.length === 1 ? "reward" : "rewards"}
            </span>
          ) : null}
        </div>

        {vaultQuery.isLoading && !vaultQuery.data ? (
          <div role="status" aria-label="Loading vault" className="space-y-4">
            <RowsSkeleton rows={4} />
          </div>
        ) : vaultQuery.isError && !vaultQuery.data ? (
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 py-5">
              <p role="alert" className="text-sm text-destructive">
                Could not load the ETHOS Vault.
              </p>
              <Button variant="outline" onClick={() => void vaultQuery.refetch()}>
                <RefreshCw className="size-4" /> Retry
              </Button>
            </CardContent>
          </Card>
        ) : rewards.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No rewards are listed in the Vault yet.
          </p>
        ) : (
          <ul className="grid min-w-0 gap-4 md:grid-cols-2">
            {rewards.map((reward) => (
              <li key={reward.id} className="min-w-0">
                <VaultRewardCard reward={reward} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function VaultRewardCard({ reward }: { reward: VaultReward }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = iconFor(reward.icon);
  const detailsId = `vault-details-${reward.slug}`;
  const availability = AVAILABILITY_LABELS[reward.availability] ?? reward.availability;
  const category = CATEGORY_LABELS[reward.category] ?? reward.category;

  return (
    <Card className="h-full">
      <CardContent className="flex h-full flex-col gap-3 py-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#1C1B18] text-[#F2C744]">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-[.06em] text-muted-foreground uppercase">
                {category}
              </p>
              <h3 className="font-serif text-lg font-medium break-words text-foreground">
                {reward.name}
              </h3>
            </div>
          </div>
          <Badge variant="secondary" className="shrink-0">
            {availability}
          </Badge>
        </div>

        <p className="text-sm text-muted-foreground">{reward.description}</p>

        <p className="text-xs font-medium text-muted-foreground">Not available yet</p>

        <div className="mt-auto pt-1">
          <Button
            variant="outline"
            size="sm"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? (
              <>
                Hide details <ChevronUp className="size-4" aria-hidden="true" />
              </>
            ) : (
              <>
                View details <ChevronDown className="size-4" aria-hidden="true" />
              </>
            )}
          </Button>
        </div>

        {expanded ? (
          <div
            id={detailsId}
            className="space-y-2 rounded-lg border border-border/80 bg-muted/30 px-3 py-3"
          >
            <p className="text-sm text-foreground">{reward.details}</p>
            <p className="text-xs text-muted-foreground">
              This experience is coming soon and cannot be redeemed yet.
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

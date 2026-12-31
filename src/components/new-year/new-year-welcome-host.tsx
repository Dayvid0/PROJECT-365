"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { Button } from "@/components/ui/button";
import {
  NEW_YEAR_CAMPAIGN_BANNER_COPY,
  NEW_YEAR_CAMPAIGN_PRIMARY_CTA,
  NEW_YEAR_CAMPAIGN_SECONDARY_CTA,
} from "@/domain/new-year-campaign";
import {
  useNewYearCampaign,
  useRespondToNewYearCampaign,
} from "@/lib/hooks/use-new-year-campaign";
import { cn } from "@/lib/utils";
import styles from "./new-year-campaign.module.css";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * ETHOS 2027 New Year campaign host.
 *
 * Shows the approved welcome experience when the campaign is eligible and the
 * user has not acknowledged or deferred it, then keeps a subtle dismissible
 * banner for the rest of the window. Purely client-rendered from the
 * session-scoped campaign endpoint; the feature flag gates all behaviour
 * server-side.
 */
export function NewYearWelcomeHost() {
  const userId = useWorkspaceUserId();
  const router = useRouter();
  const query = useNewYearCampaign(userId);
  const respond = useRespondToNewYearCampaign(userId);
  const [dismissed, setDismissed] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);

  const data = query.data;
  const eligible = Boolean(data?.eligible);
  const showModal = Boolean(
    eligible && data && !data.acknowledged && !data.deferred && !dismissed
  );
  const showBanner = Boolean(
    eligible &&
      data &&
      (data.acknowledged || data.deferred) &&
      !bannerDismissed &&
      !showModal
  );

  useEffect(() => {
    if (!showModal) return;
    const previous =
      typeof document !== "undefined"
        ? (document.activeElement as HTMLElement | null)
        : null;
    primaryRef.current?.focus();
    return () => {
      previous?.focus?.();
    };
  }, [showModal]);

  const handlePrimary = () => {
    setDismissed(true);
    respond.mutate("primary", {
      onSuccess: () => {
        router.push("/app/today");
      },
      onError: () => {
        setDismissed(false);
      },
    });
  };

  const handleLater = () => {
    setDismissed(true);
    respond.mutate("later");
  };

  const onPanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      handleLater();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      {showModal && data ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center overflow-y-auto bg-black/75 p-3 sm:items-center sm:p-6"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) handleLater();
          }}
        >
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-year-welcome-heading"
            aria-describedby="new-year-welcome-copy"
            onKeyDown={onPanelKeyDown}
            className={cn(
              "relative w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-[#1C1B18] px-5 py-6 text-[#F5F1E8] shadow-2xl sm:px-8 sm:py-8",
              "max-h-[min(88vh,44rem)]",
              styles.panel
            )}
          >
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
              <span className={styles.particle} style={{ animationDelay: "120ms" }} />
              <span className={styles.particle} style={{ animationDelay: "260ms" }} />
              <span className={styles.particle} style={{ animationDelay: "400ms" }} />
              <span className={styles.particle} style={{ animationDelay: "540ms" }} />
              <span className={styles.particle} style={{ animationDelay: "680ms" }} />
            </div>

            <div className="relative space-y-5">
              <span aria-hidden="true" className={styles.line} />

              <div className="space-y-2">
                <h2
                  id="new-year-welcome-heading"
                  className={cn(
                    "font-serif text-3xl leading-tight font-semibold tracking-[-0.02em] text-[#F5F1E8] sm:text-4xl",
                    styles.heading
                  )}
                >
                  {data.copy.heading.startsWith("365") ? (
                    <>
                      <span className={styles.year}>365</span>
                      {data.copy.heading.slice(3)}
                    </>
                  ) : (
                    data.copy.heading
                  )}
                </h2>
                <p className="font-serif text-lg leading-snug text-[#F2C744] sm:text-xl">
                  {data.copy.sub}
                </p>
              </div>

              <div
                id="new-year-welcome-copy"
                className="space-y-3 text-sm leading-relaxed text-[#D8D2C6] sm:text-[0.9375rem]"
              >
                <p className="whitespace-pre-line">{data.copy.main}</p>
              </div>

              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                <Button
                  ref={primaryRef}
                  type="button"
                  onClick={handlePrimary}
                  className="h-11 w-full rounded-xl bg-[#F2C744] px-4 font-semibold text-[#171719] hover:bg-[#FFD34D] focus-visible:ring-[#F2C744]/50 focus-visible:ring-offset-[#1C1B18] sm:w-auto"
                >
                  {NEW_YEAR_CAMPAIGN_PRIMARY_CTA}
                </Button>
                <button
                  type="button"
                  onClick={handleLater}
                  className="h-11 rounded-xl px-3 text-sm font-medium text-[#B5B0A7] transition-colors hover:text-[#F5F1E8] focus-visible:ring-2 focus-visible:ring-[#F2C744]/50 focus-visible:outline-none"
                >
                  {NEW_YEAR_CAMPAIGN_SECONDARY_CTA}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {showBanner ? (
        <aside
          aria-label="ETHOS 2027 campaign"
          className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 items-center gap-3 rounded-xl border border-[#F2C744]/25 bg-[#1C1B18] px-4 py-3 text-[#F5F1E8] shadow-lg sm:bottom-6"
        >
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[#F2C744]" />
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-[#D8D2C6] sm:text-sm">
            {NEW_YEAR_CAMPAIGN_BANNER_COPY}
          </p>
          <button
            type="button"
            aria-label="Dismiss campaign banner"
            onClick={() => setBannerDismissed(true)}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-[#B5B0A7] transition-colors hover:bg-white/10 hover:text-[#F5F1E8] focus-visible:ring-2 focus-visible:ring-[#F2C744]/50 focus-visible:outline-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </aside>
      ) : null}
    </>
  );
}

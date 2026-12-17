"use client";

import { useEffect, useId, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { Ellipsis, LogOut } from "lucide-react";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { compactNavigation, destinationState, ownerDashboard, type NavLeaf, type NavSection } from "./app-navigation";
import styles from "./app-shell.module.css";

type PrepareNavigation = ComponentProps<typeof WorkspaceLink>["prepareNavigation"];

export function ShellDestination({ item, pathname, dueCount = 0, compact = false, tile = false, sectionActive, prefetch, prepareNavigation }: {
  item: NavLeaf;
  pathname: string;
  dueCount?: number;
  compact?: boolean;
  tile?: boolean;
  sectionActive?: boolean;
  prefetch?: boolean;
  prepareNavigation?: PrepareNavigation;
}) {
  const { href, label, icon: Icon, badgeKey } = item;
  const active = destinationState(pathname, href);
  const badge = badgeKey === "notifications" ? dueCount : 0;
  return (
    <WorkspaceLink href={href} prefetch={prefetch} prepareNavigation={prepareNavigation}
      aria-current={active === "page" ? "page" : undefined}
      aria-label={badge > 0 ? `${label}, ${badge} due` : undefined}
      data-active={active ?? (sectionActive ? "section" : undefined)}
      className={compact ? styles.compactItem : tile ? styles.moreTile : styles.destination}>
      <Icon aria-hidden="true" />
      <span>{label}</span>
      {badge > 0 && <span className={tile ? cn(styles.badge, styles.moreTileBadge) : styles.badge} aria-hidden="true">{badge}</span>}
    </WorkspaceLink>
  );
}

type SheetName = "Plan" | "More";
const railBreakpoint = "(min-width: 64rem)";

function CompactSheet({ name, pathname, open, active, dueCount = 0, setOpen, onProceed, headerContent, footerContent, children }: {
  name: SheetName;
  pathname: string;
  open: boolean;
  active: boolean;
  dueCount?: number;
  setOpen: (open: boolean) => void;
  onProceed: (href: string) => void;
  headerContent?: ReactNode;
  footerContent?: ReactNode;
  children: (prepare: (href: string) => PrepareNavigation) => ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const dueId = useId();
  const Icon = name === "Plan" ? compactNavigation.plan.icon : Ellipsis;
  const prepare = (href: string) => () => {
    setOpen(false);
    return { opener: trigger.current, onProceed: () => { if (href !== pathname) onProceed(href); } };
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button ref={trigger} type="button" data-active={active ? "section" : undefined}
          aria-describedby={dueCount > 0 ? dueId : undefined} className={styles.compactItem}>
          <Icon aria-hidden="true" />
          <span>{name}</span>
          {dueCount > 0 && <>
            <span aria-hidden="true" className={cn(styles.badge, styles.compactBadge)}>{dueCount}</span>
            <span id={dueId} hidden>{dueCount} due {dueCount === 1 ? "notification" : "notifications"}</span>
          </>}
        </button>
      </DialogTrigger>
      <DialogContent className={cn("!top-auto !right-0 !bottom-0 !left-0 !translate-x-0 !translate-y-0 !animate-none !max-w-none md:!max-w-[30rem] md:!mx-auto", styles.sheet)} aria-modal="true"
        onOpenAutoFocus={(event) => { event.preventDefault(); title.current?.focus({ preventScroll: true }); }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // The Journal guard can take focus as the sheet closes. Don't take it back.
          if (document.activeElement !== document.body) return;
          const opener = trigger.current;
          if (opener?.getClientRects().length) opener.focus({ preventScroll: true });
          else document.getElementById("main-content")?.focus({ preventScroll: true });
        }}>
        <div className={styles.sheetHandle} aria-hidden="true" />
        <DialogHeader className={styles.sheetHeader}>
          <DialogTitle ref={title} tabIndex={-1} className={headerContent ? "sr-only" : undefined}>{name}</DialogTitle>
          {headerContent}
          <DialogDescription className="sr-only">{name === "Plan"
            ? "Go to Tasks, Planner or Focus."
            : "Find more workspace destinations and settings."}</DialogDescription>
        </DialogHeader>
        <div className={styles.sheetBody} onFocusCapture={(event) => {
          // Radix wraps focus without scrolling. Keep the focused row in view
          // when Tab returns from Close to the start of a long sheet.
          event.target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        }}>{children(prepare)}</div>
        {footerContent && <div className={styles.sheetFooter}>{footerContent}</div>}
      </DialogContent>
    </Dialog>
  );
}

export function CompactNavigation({ pathname, dueCount, moreSections, ownerAvailable, userName, userInitial, onSignOut }: {
  pathname: string;
  dueCount: number;
  moreSections: readonly NavSection[];
  ownerAvailable: boolean;
  userName?: string;
  userInitial?: string;
  onSignOut?: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const nextFocusPath = useRef<string | null>(null);
  const [selection, setSelection] = useState<{ name: SheetName; pathname: string } | null>(null);
  if (selection && selection.pathname !== pathname) setSelection(null);

  useEffect(() => {
    if (pathname === nextFocusPath.current) {
      nextFocusPath.current = null;
      document.getElementById("main-content")?.focus({ preventScroll: true });
    }
  }, [pathname]);

  useEffect(() => {
    const wide = window.matchMedia(railBreakpoint);
    function closeOnWiden(event: MediaQueryListEvent) { if (event.matches) setSelection(null); }
    wide.addEventListener("change", closeOnWiden);
    return () => wide.removeEventListener("change", closeOnWiden);
  }, []);

  useEffect(() => {
    const bar = nav.current;
    if (!bar) return;
    const hosts = [bar.closest<HTMLElement>("[data-ethos-workspace]"), document.querySelector<HTMLElement>("[data-ethos-toast-host]")];
    const property = "--ethos-compact-bar-size";
    const update = () => {
      const rect = bar.getBoundingClientRect();
      // The bar floats above the viewport edge, so clearance is measured
      // from its top edge to the bottom of the viewport (bar + gap + inset).
      const height = window.innerHeight - rect.top;
      for (const host of hosts) {
        if (rect.height && height > 0) host?.style.setProperty(property, `${height}px`);
        else host?.style.removeProperty(property);
      }
    };
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    update();
    return () => {
      observer.disconnect();
      for (const host of hosts) host?.style.removeProperty(property);
    };
  }, []);

  const { overview, plan, habits, habitDestinations, finance } = compactNavigation;
  const planActive = plan.items.some(({ href }) => destinationState(pathname, href));
  const habitsActive = habitDestinations.some(({ href }) => destinationState(pathname, href));
  const moreActive = pathname !== overview.href && !planActive && !habitsActive && !destinationState(pathname, finance.href);
  const select = (name: SheetName) => (open: boolean) => setSelection(open ? { name, pathname } : null);
  const focusDestination = (href: string) => { nextFocusPath.current = href; };

  return (
    <nav ref={nav} className={styles.compactNav} aria-label="Workspace navigation">
      <ShellDestination item={overview} pathname={pathname} compact />
      <CompactSheet name="Plan" pathname={pathname} open={selection?.name === "Plan"} active={planActive}
        setOpen={select("Plan")} onProceed={focusDestination}>
        {(prepare) => <ul className={styles.destinationList}>
          {plan.items.map((item) => <li key={item.href}>
            <ShellDestination item={item} pathname={pathname} prepareNavigation={prepare(item.href)} />
          </li>)}
        </ul>}
      </CompactSheet>
      <ShellDestination item={habits} pathname={pathname} compact sectionActive={habitsActive} />
      <ShellDestination item={finance} pathname={pathname} compact />
      <CompactSheet name="More" pathname={pathname} open={selection?.name === "More"} active={moreActive}
        setOpen={select("More")} onProceed={focusDestination} dueCount={dueCount}
        headerContent={userName ? (
          <div className={styles.moreIdentity}>
            <span className={styles.moreAvatar} aria-hidden="true">{userInitial ?? (userName.trim()[0] ?? "D").toUpperCase()}</span>
            <div className={styles.moreIdentityCopy}>
              <strong>{userName}</strong>
              <span className="text-xs text-muted-foreground">Your workspace</span>
            </div>
          </div>
        ) : undefined}
        footerContent={onSignOut ? (
          <>
            <Button
              type="button"
              variant="ghost"
              className={styles.sheetSignOut}
              onClick={(event) => {
                setSelection(null);
                onSignOut(event);
              }}
            >
              <LogOut aria-hidden="true" />
              <span>Sign out</span>
            </Button>
            <div className={styles.sheetThemeToggle}>
              <ThemeToggle />
            </div>
          </>
        ) : undefined}>
        {(prepare) => moreSections.map((section) => (
          <div className={cn(styles.sheetGroup, styles.moreSection)} key={section.id}>
            <h3 className={styles.sectionLabel}>{section.label}</h3>
            <ul className={styles.moreGrid}>
              {section.items.map((item) => <li key={item.href}>
                <ShellDestination item={item} pathname={pathname} dueCount={dueCount} tile prepareNavigation={prepare(item.href)} />
              </li>)}
              {section.id === "utilities" && ownerAvailable && <li>
                <ShellDestination item={ownerDashboard} pathname={pathname} tile prefetch={false} prepareNavigation={prepare(ownerDashboard.href)} />
              </li>}
            </ul>
          </div>
        ))}
      </CompactSheet>
    </nav>
  );
}

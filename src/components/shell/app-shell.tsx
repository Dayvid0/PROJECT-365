"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CloudOff,
  Compass,
  Ellipsis,
  Grid3X3,
  HeartHandshake,
  Images,
  LayoutDashboard,
  ListChecks,
  ListTodo,
  LogOut,
  NotebookPen,
  Settings,
  ShieldCheck,
  Target,
  Timer,
  Users,
  WalletCards,
  X,
} from "lucide-react";
import { DaymarkMark } from "@/components/brand/daymark-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { DueNudgeToaster } from "@/components/today/due-nudge-toaster";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { useWorkspaceNavigation } from "@/components/providers/workspace-navigation";
import { Button } from "@/components/ui/button";
import { useSignOut } from "@/lib/hooks/use-sign-out";
import { useReminderCenter } from "@/lib/hooks/use-reminder-center";
import { useBootstrap, useOnlineStatus } from "@/lib/hooks/use-workspace";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { usePendingCheckIns } from "@/stores/workspace-ui-store";
import { APP_NAME } from "@/lib/constants";
import { cn } from "@/lib/utils";
import styles from "./app-shell.module.css";

type NavLeaf = { href: string; label: string; icon: typeof LayoutDashboard; badgeKey?: "notifications" };
type NavGroup = { id: string; label: string; icon: typeof LayoutDashboard; href?: string; items?: NavLeaf[] };

function buildGroups(discoveryEnabled: boolean, canModerate: boolean): { primary: NavGroup[]; secondary: NavGroup[]; utility: NavLeaf[] } {
  const utility: NavLeaf[] = [
    { href: "/app/notifications", label: "Notifications", icon: Bell, badgeKey: "notifications" },
    { href: "/app/settings", label: "Settings", icon: Settings },
    { href: "/app/privacy", label: "Privacy", icon: ShieldCheck },
  ];
  if (canModerate) utility.push({ href: "/app/moderation", label: "Moderation", icon: ShieldCheck });

  const primary: NavGroup[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard, href: "/app" },
    { id: "plan", label: "Plan", icon: ListTodo, items: [
      { href: "/app/tasks", label: "Tasks", icon: ListTodo },
      { href: "/app/planner", label: "Planner", icon: CalendarDays },
      { href: "/app/focus", label: "Focus", icon: Timer },
    ]},
    { id: "habits", label: "Habits", icon: ListChecks, items: [
      { href: "/app/today", label: "Today", icon: CalendarCheck2 },
      { href: "/app/habits", label: "Manage habits", icon: ListChecks },
      { href: "/app/grid", label: "Grid / History", icon: Grid3X3 },
    ]},
    { id: "grow", label: "Grow", icon: Target, items: [
      { href: "/app/goals", label: "Goals", icon: Target },
      { href: "/app/journal", label: "Journal", icon: NotebookPen },
      { href: "/app/library", label: "Reading / Library", icon: BookOpen },
    ]},
    { id: "finance", label: "Finance", icon: WalletCards, href: "/app/finance" },
    { id: "review", label: "Review", icon: BarChart3, items: [
      { href: "/app/insights", label: "Insights", icon: BarChart3 },
      { href: "/app/analytics", label: "Habit analytics", icon: BarChart3 },
    ]},
  ];

  // Social/discovery remain accessible as secondary (not primary top-level IA).
  const socialItems: NavLeaf[] = [
    { href: "/app/accountability", label: "Accountability", icon: HeartHandshake },
    { href: "/app/circles", label: "Circles", icon: Users },
  ];
  if (discoveryEnabled) socialItems.push({ href: "/app/discover", label: "Discover", icon: Compass });
  const secondary: NavGroup[] = [{ id: "community", label: "Community", icon: Users, items: socialItems }];

  return { primary, secondary, utility };
}

function isActivePath(pathname: string, href: string) {
  return href === "/app" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({
  displayName,
  isOwner,
  discoveryEnabled,
  canModerate,
  children,
}: {
  displayName: string;
  isOwner: boolean;
  discoveryEnabled: boolean;
  canModerate: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const userId = useWorkspaceUserId();
  const { data: bootstrap } = useBootstrap(userId);
  const { dueCount } = useReminderCenter();
  const signOut = useSignOut();
  const navigation = useWorkspaceNavigation();
  const isOnline = useOnlineStatus();
  const pendingCount = usePendingCheckIns(userId).length;
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const morePanelRef = useRef<HTMLDivElement | null>(null);

  const { primary, secondary, utility } = buildGroups(discoveryEnabled, canModerate);
  const allLeaves = [
    ...primary.flatMap((g) => g.items ?? (g.href ? [{ href: g.href, label: g.label, icon: g.icon }] : [])),
    ...secondary.flatMap((g) => g.items ?? []),
    ...utility,
  ];

  const activeGroupIds = [...primary, ...secondary].filter((g) =>
    g.href ? isActivePath(pathname, g.href) : (g.items ?? []).some((i) => isActivePath(pathname, i.href))
  ).map((g) => g.id);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setExpanded((prev) => {
      const next = { ...prev };
      for (const id of activeGroupIds) next[id] = true;
      return next;
    });
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setMoreOpen(false); }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const panel = morePanelRef.current;
    const focusables = () => Array.from(panel?.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),[tabindex]:not([tabindex='-1'])") ?? []).filter((el) => !el.hasAttribute("disabled"));
    focusables()[0]?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMoreOpen(false);
        moreButtonRef.current?.focus();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);

  const displayNameNow = bootstrap?.user?.name ?? displayName;
  const initial = (displayNameNow.trim()[0] ?? "D").toUpperCase();
  const checkInLabel = `${pendingCount} check-in${pendingCount === 1 ? "" : "s"}`;
  const syncStatus = !isOnline
    ? pendingCount > 0
      ? `Offline — ${checkInLabel} saved on this device. Other changes need a connection.`
      : "Offline — check-ins will save on this device. Other changes need a connection."
    : pendingCount > 0
      ? `Back online — ${checkInLabel} still waiting to sync. Other changes save only while connected.`
      : "Online — check-ins sync automatically. Other changes save only while connected.";
  const sidebarStatus = !isOnline
    ? pendingCount > 0 ? `Offline · ${pendingCount} pending` : "Offline · saved locally"
    : pendingCount > 0 ? `Back online · ${pendingCount} pending` : "Online · synced";

  const currentLabel = allLeaves.find((i) => isActivePath(pathname, i.href))?.label
    ?? [...primary, ...secondary].find((g) => activeGroupIds.includes(g.id))?.label
    ?? "Workspace";

  function navBadge(item: NavLeaf) { return item.badgeKey === "notifications" ? dueCount : 0; }

  function requestSignOut(event: React.MouseEvent<HTMLButtonElement>) {
    const proceed = () => { void signOut(); };
    if (!navigation?.intercept(proceed, event.currentTarget)) proceed();
  }

  const mobilePrimary: NavLeaf[] = [
    { href: "/app", label: "Overview", icon: LayoutDashboard },
    { href: "/app/tasks", label: "Plan", icon: ListTodo },
    { href: "/app/today", label: "Habits", icon: ListChecks },
    { href: "/app/finance", label: "Finance", icon: WalletCards },
  ];
  const mobilePrimaryActive = (href: string) => {
    if (href === "/app") return pathname === "/app";
    if (href === "/app/tasks") return ["/app/tasks", "/app/planner", "/app/focus"].some((p) => isActivePath(pathname, p));
    if (href === "/app/today") return ["/app/today", "/app/habits", "/app/grid"].some((p) => isActivePath(pathname, p));
    if (href === "/app/finance") return isActivePath(pathname, "/app/finance");
    return isActivePath(pathname, href);
  };
  const moreActive = !mobilePrimary.some((m) => mobilePrimaryActive(m.href));

  return (
    <div className={styles.shell}>
      <DueNudgeToaster />
      <a href="#main-content" className={styles.skipLink}>Skip to main content</a>

      <aside className={styles.sidebar} inert={moreOpen ? true : undefined}>
        <WorkspaceLink href="/app" className={styles.brand}>
          <span className={styles.brandMark}><DaymarkMark /></span>
          <span>{APP_NAME}</span>
        </WorkspaceLink>

        <div className={styles.workspace}>
          <span className={styles.workspaceAvatar} aria-hidden="true">{initial}</span>
          <span className={styles.workspaceCopy}>
            <span className="sr-only">Signed in as</span>
            <strong>{displayNameNow}</strong>
            <small>Your workspace</small>
          </span>
        </div>

        <div className={styles.navLabel}>Your space</div>
        <nav className={styles.nav} aria-label="Main navigation">
          {primary.map((group) => {
            const Icon = group.icon;
            const items = group.items ?? [];
            const isSingle = !!group.href && items.length === 0;
            const groupActive = group.href ? isActivePath(pathname, group.href) : items.some((i) => isActivePath(pathname, i.href));
            const isExpanded = !!expanded[group.id] || groupActive;
            if (isSingle && group.href) {
              return (
                <WorkspaceLink key={group.id} href={group.href} aria-current={groupActive ? "page" : undefined}
                  className={cn(styles.navLink, groupActive && styles.navLinkActive)}>
                  <Icon className="size-4" />
                  <span>{group.label}</span>
                </WorkspaceLink>
              );
            }
            return (
              <div key={group.id} className={styles.navGroup}>
                <button type="button" className={cn(styles.navLink, styles.navGroupButton, groupActive && styles.navLinkActive)}
                  aria-expanded={isExpanded} aria-controls={`nav-group-${group.id}`}
                  onClick={() => setExpanded((p) => ({ ...p, [group.id]: !isExpanded }))}>
                  <Icon className="size-4" />
                  <span className={styles.navGroupLabel}>{group.label}</span>
                  <ChevronDown className={cn("size-4 ml-auto transition-transform", isExpanded && "rotate-180")} />
                </button>
                {isExpanded ? (
                  <div id={`nav-group-${group.id}`} className={styles.navSubitems}>
                    {items.map((item) => {
                      const active = isActivePath(pathname, item.href);
                      const badge = navBadge(item);
                      const ItemIcon = item.icon;
                      return (
                        <WorkspaceLink key={item.href} href={item.href} aria-current={active ? "page" : undefined}
                          aria-label={badge > 0 ? `${item.label}, ${badge} due` : undefined}
                          className={cn(styles.navSubLink, active && styles.navSubLinkActive)}>
                          <ItemIcon className="size-3.5" />
                          <span>{item.label}</span>
                          {badge > 0 ? <span className={styles.navBadge} aria-hidden="true">{badge}</span> : null}
                        </WorkspaceLink>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        <div className={styles.sidebarBottom}>
          {secondary.length > 0 ? (
            <div className={styles.secondaryNav}>
              <div className={styles.navLabel}>Community</div>
              {secondary.flatMap((g) => g.items ?? []).map((item) => {
                const active = isActivePath(pathname, item.href);
                const badge = navBadge(item);
                const Icon = item.icon;
                return (
                  <WorkspaceLink key={item.href} href={item.href} aria-current={active ? "page" : undefined}
                    aria-label={badge > 0 ? `${item.label}, ${badge} due` : undefined}
                    className={cn(styles.navSubLink, active && styles.navSubLinkActive)}>
                    <Icon className="size-3.5" />
                    <span>{item.label}</span>
                    {badge > 0 ? <span className={styles.navBadge} aria-hidden="true">{badge}</span> : null}
                  </WorkspaceLink>
                );
              })}
            </div>
          ) : null}
          <div className={styles.navLabel}>Utilities</div>
          <div className={styles.utilityNav}>
            {utility.map((item) => {
              const active = isActivePath(pathname, item.href);
              const badge = navBadge(item);
              const Icon = item.icon;
              return (
                <WorkspaceLink key={item.href} href={item.href} aria-current={active ? "page" : undefined}
                  aria-label={badge > 0 ? `${item.label}, ${badge} due` : undefined}
                  className={cn(styles.navSubLink, active && styles.navSubLinkActive)}>
                  <Icon className="size-3.5" />
                  <span>{item.label}</span>
                  {badge > 0 ? <span className={styles.navBadge} aria-hidden="true">{badge}</span> : null}
                </WorkspaceLink>
              );
            })}
          </div>
          <div className={styles.sidebarStatus} aria-hidden="true">
            <span className={cn(styles.statusDot, (!isOnline || pendingCount > 0) && styles.statusDotAttention)} />
            {sidebarStatus}
          </div>
          <Button variant="outline" className={styles.signOut} onClick={requestSignOut}>
            <LogOut className="size-4" /> Sign out
          </Button>
        </div>
      </aside>

      <div className={styles.column} inert={moreOpen ? true : undefined}>
        <header className={styles.topbar}>
          <div className={styles.topbarLead}>
            <div className={styles.mobileBrand}><DaymarkMark />{APP_NAME}</div>
            <div className={styles.breadcrumb}>
              <span>My practice</span>
              <ChevronRight className="size-3" aria-hidden="true" />
              <strong>{currentLabel}</strong>
            </div>
          </div>

          <div aria-live="polite" aria-atomic="true" className={styles.syncText}>
            {syncStatus}
            {pendingCount > 0 && isOnline ? <WorkspaceLink href="/app/settings" className={styles.syncLink}>Review pending changes</WorkspaceLink> : null}
          </div>

          <div className={styles.topbarActions}>
            {isOwner && isOnline && <WorkspaceLink href="/usage-dashboard" prefetch={false} className="inline-flex items-center gap-1.5 rounded px-2 py-2 text-xs font-semibold text-[var(--chrome-foreground)]" aria-label="Owner dashboard"><ShieldCheck className="size-4" /><span className="hidden sm:inline">Owner dashboard</span></WorkspaceLink>}
            {pendingCount > 0 ? (
              <span className={cn(styles.statusPill, styles.pendingPill)}><CloudOff className="size-3" />{pendingCount} pending</span>
            ) : !isOnline ? (
              <span className={styles.statusPill}><CloudOff className="size-3" />Offline</span>
            ) : null}
            <span className={styles.topAvatar} aria-hidden="true">{initial}</span>
            <div className={styles.themeControl}><ThemeToggle compact /></div>
            <div className={styles.mobileSignOut}>
              <Button variant="ghost" size="icon" aria-label="Sign out" onClick={requestSignOut}><LogOut className="size-4" /></Button>
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className={styles.content}>{children}</main>
      </div>

      {moreOpen ? (
        <div className={styles.moreSheet} role="dialog" aria-modal="true" aria-labelledby="mobile-more-nav-title">
          <div className={styles.moreSheetBackdrop} aria-hidden="true" onClick={() => { setMoreOpen(false); moreButtonRef.current?.focus(); }} />
          <div className={styles.moreSheetPanel} ref={morePanelRef}>
            <div className={styles.moreSheetHead}>
              <strong id="mobile-more-nav-title">More</strong>
              <Button variant="ghost" size="icon" aria-label="Close menu" onClick={() => { setMoreOpen(false); moreButtonRef.current?.focus(); }}><X className="size-4" /></Button>
            </div>
            <div className={styles.moreSheetBody}>
              {[...primary.filter((g) => ["grow", "review"].includes(g.id)), ...secondary, { id: "utility", label: "Settings & utilities", icon: Settings, items: utility } as NavGroup].map((group) => (
                <div key={group.id} className={styles.moreGroup}>
                  <p className={styles.moreGroupLabel}>{group.label}</p>
                  {(group.items ?? []).map((item) => {
                    const active = isActivePath(pathname, item.href);
                    const badge = navBadge(item);
                    const Icon = item.icon;
                    return (
                      <WorkspaceLink key={item.href} href={item.href} aria-current={active ? "page" : undefined}
                         className={cn(styles.moreLink, active && styles.moreLinkActive)} onClick={() => {
                           setMoreOpen(false);
                           moreButtonRef.current?.focus({ preventScroll: true });
                         }}>
                        <Icon className="size-4" />
                        <span>{item.label}</span>
                        {badge > 0 ? <span className={styles.navBadge} aria-hidden="true">{badge}</span> : null}
                      </WorkspaceLink>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <nav className={styles.mobileNav} aria-label="Mobile navigation">
        {mobilePrimary.map(({ href, label, icon: Icon }) => {
          const active = mobilePrimaryActive(href);
          return (
            <WorkspaceLink key={href} href={href} aria-current={active ? "page" : undefined}
              className={cn(styles.mobileNavLink, active && styles.mobileNavLinkActive)}>
              <Icon className="size-5" />
              <span>{label}</span>
            </WorkspaceLink>
          );
        })}
        <button ref={moreButtonRef} type="button" aria-label="More" aria-expanded={moreOpen} aria-haspopup="dialog"
          className={cn(styles.mobileNavLink, (moreActive || moreOpen) && styles.mobileNavLinkActive)}
          onClick={() => setMoreOpen((v) => {
            const next = !v;
            if (!next) requestAnimationFrame(() => moreButtonRef.current?.focus());
            return next;
          })}>
          <Ellipsis className="size-5" />
          <span>More</span>
          {dueCount > 0 ? <span className={styles.mobileNavBadge} aria-hidden="true">{dueCount}</span> : null}
        </button>
      </nav>
    </div>
  );
}

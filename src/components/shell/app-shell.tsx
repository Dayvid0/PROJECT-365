"use client";

import { usePathname } from "next/navigation";
import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { Check, ChevronDown, CloudOff, LogOut } from "lucide-react";
import { EthosMark } from "@/components/brand/ethos-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { DueNudgeToaster } from "@/components/today/due-nudge-toaster";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { useWorkspaceNavigation } from "@/components/providers/workspace-navigation";
import { WorkspaceUiScope } from "@/components/providers/workspace-ui-scope";
import { Button } from "@/components/ui/button";
import { useSignOut } from "@/lib/hooks/use-sign-out";
import { useReminderCenter } from "@/lib/hooks/use-reminder-center";
import { useBootstrap, useOnlineStatus } from "@/lib/hooks/use-workspace";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { usePendingCheckIns, useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import { APP_NAME } from "@/lib/constants";
import { destinationState, ownerDashboard, primaryNavigation, supportingNavigation, type NavSection } from "./app-navigation";
import { CompactNavigation, ShellDestination } from "./shell-navigation";
import styles from "./app-shell.module.css";

function Brand() {
  return <WorkspaceLink href="/app" className={styles.brand}><EthosMark /><span>{APP_NAME}</span></WorkspaceLink>;
}

function RailDisclosure({ section, pathname }: { section: NavSection; pathname: string }) {
  const id = useId();
  const active = section.items.some(({ href }) => destinationState(pathname, href));
  const [choice, setChoice] = useState<{ pathname: string; open: boolean }>();
  // Reveal the destination on entry, but let the user collapse the current group.
  const expanded = active && choice?.pathname !== pathname ? true : choice?.open ?? false;
  const Icon = section.icon;

  return (
    <div>
      <button type="button" aria-expanded={expanded} aria-controls={id} data-active={active ? "section" : undefined}
        className={styles.destination} onClick={() => setChoice({ pathname, open: !expanded })}>
        <Icon aria-hidden="true" />
        <span>{section.label}</span>
        <ChevronDown aria-hidden="true" className={styles.chevron} />
      </button>
      <ul id={id} className={styles.railSublist} hidden={!expanded}>
        {section.items.map((item) => <li key={item.href}><ShellDestination item={item} pathname={pathname} /></li>)}
      </ul>
    </div>
  );
}

function RailSection({ section, pathname, dueCount }: { section: NavSection; pathname: string; dueCount: number }) {
  return (
    <div className={styles.railSection}>
      <p className={styles.sectionLabel}>{section.label}</p>
      <ul className={styles.destinationList}>
        {section.items.map((item) => <li key={item.href}><ShellDestination item={item} pathname={pathname} dueCount={dueCount} /></li>)}
      </ul>
    </div>
  );
}

export function AppShell({ displayName, isOwner, discoveryEnabled, canModerate, children }: {
  displayName: string;
  isOwner: boolean;
  discoveryEnabled: boolean;
  canModerate: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const userId = useWorkspaceUserId();
  const { data: bootstrap } = useBootstrap(userId);
  const { dueCount } = useReminderCenter();
  const signOut = useSignOut();
  const navigation = useWorkspaceNavigation();
  const isOnline = useOnlineStatus();
  const pendingCount = usePendingCheckIns(userId).length;
  const journalFocusMode = useWorkspaceUIStore((state) => state.journalFocusMode);
  const ownerAvailable = isOwner && isOnline;
  const { community, utilities, more } = supportingNavigation(discoveryEnabled, canModerate);

  const name = bootstrap?.user?.name ?? displayName;
  const initial = (name.trim()[0] ?? "D").toUpperCase();
  const attention = !isOnline || pendingCount > 0;
  const status = !isOnline
    ? pendingCount > 0 ? `Offline · ${pendingCount} pending` : "Offline"
    : pendingCount > 0 ? `Back online · ${pendingCount} pending` : "Check-ins synced";

  function requestSignOut(event: MouseEvent<HTMLButtonElement>) {
    const proceed = () => { void signOut(); };
    if (!navigation?.intercept(proceed, event.currentTarget)) proceed();
  }

  return (
    <WorkspaceUiScope>
      <div
        data-ethos-workspace=""
        data-ui-scope="workspace"
        data-journal-focus={journalFocusMode ? "" : undefined}
        className={styles.shell}
      >
        <DueNudgeToaster />
        <a href="#main-content" className={styles.skipLink}>Skip to main content</a>

        {!journalFocusMode ? (
        <aside className={styles.rail} aria-label="Workspace rail">
          <Brand />
          <div className={styles.identity}>
            <span className={styles.avatar} aria-hidden="true">{initial}</span>
            <div className={styles.identityCopy}>
              <span className="sr-only">Signed in as </span><strong>{name}</strong>
              <span>Your workspace</span>
            </div>
          </div>

          <nav className={styles.railNav} aria-label="Workspace navigation">
            {primaryNavigation.map((entry) => "items" in entry
              ? <RailDisclosure key={entry.id} section={entry} pathname={pathname} />
              : <ShellDestination key={entry.href} item={entry} pathname={pathname} />)}
            <RailSection section={community} pathname={pathname} dueCount={dueCount} />
            <RailSection section={utilities} pathname={pathname} dueCount={dueCount} />
          </nav>
          <Button type="button" variant="ghost" className={styles.railSignOut} onClick={requestSignOut}>
            <LogOut aria-hidden="true" /> Sign out
          </Button>
        </aside>
        ) : null}

        <div className={styles.column}>
          {!journalFocusMode ? (
          <header className={styles.topbar}>
            <WorkspaceLink href="/app" className={styles.compactBrand}>
              <span className={styles.mobileMark} aria-hidden="true">E</span>
              <EthosMark className={styles.tabletMark} />
              <span className={styles.compactBrandName}>{APP_NAME}</span>
            </WorkspaceLink>
            <div className={styles.sync}>
              <p role="status" className={styles.syncStatus} data-attention={attention || undefined}>
                {attention ? <CloudOff aria-hidden="true" /> : <Check aria-hidden="true" className={styles.syncCheck} />}
                {!attention && <span className={styles.syncDot} aria-hidden="true" />}
                <span className={attention ? undefined : styles.syncLabel}>{status}</span>
                {attention && <span className="sr-only">. {isOnline
                  ? "Check-ins are waiting to sync."
                  : "Check-ins save on this device. Other changes need a connection."}</span>}
              </p>
              {pendingCount > 0 && isOnline && <WorkspaceLink href="/app/settings" className={styles.syncLink}>Review pending changes</WorkspaceLink>}
            </div>
            <div className={styles.topbarActions}>
              <span className={styles.compactIdentity} title={name}>
                <span aria-hidden="true">{initial}</span><span className="sr-only">Signed in as {name}</span>
              </span>
              {ownerAvailable && <div className={styles.ownerLink}><ShellDestination item={ownerDashboard} pathname={pathname} prefetch={false} /></div>}
              <div className={styles.topbarThemeToggle}>
                <ThemeToggle compact />
              </div>
              <div className={styles.compactSignOut}>
                <Button type="button" variant="ghost" size="icon" aria-label="Sign out" onClick={requestSignOut}><LogOut aria-hidden="true" /></Button>
              </div>
            </div>
          </header>
          ) : null}

          <main id="main-content" tabIndex={-1} className={`${styles.content} ${styles.main}`}>{children}</main>
        </div>

        {!journalFocusMode ? (
        <CompactNavigation
          pathname={pathname}
          dueCount={dueCount}
          moreSections={more}
          ownerAvailable={ownerAvailable}
          userName={name}
          userInitial={initial}
          onSignOut={requestSignOut}
        />
        ) : null}
      </div>
    </WorkspaceUiScope>
  );
}

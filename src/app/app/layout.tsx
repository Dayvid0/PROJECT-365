import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspaceQueryProvider } from "@/components/providers/query-provider";
import { WorkspaceProvider } from "@/components/providers/workspace-context";
import { WorkspaceNavigationProvider } from "@/components/providers/workspace-navigation";
import { WorkspaceOfflineBridge } from "@/components/pwa/workspace-offline-bridge";
import { CompletionCelebrationHost } from "@/components/rewards/completion-celebration-host";
import { NewYearWelcomeHost } from "@/components/new-year/new-year-welcome-host";
import { AppShell } from "@/components/shell/app-shell";
import { requireLiveSession } from "@/server/dal/auth-guard";
import { isPlatformOwner } from "@/server/platform-usage/config";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { isConfiguredModerator, isPublicDiscoveryEnabled } from "@/server/moderation-config";
import "./workspace.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  // Per-route titles live in segment layouts (QA D10); the root template
  // renders this one as "Overview · ETHOS".
  title: "Overview",
  robots: { index: false, follow: false, nocache: true },
};

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { user } = await requireLiveSession();
  const profile = await workspaceRepository.getProfile(user.id);
  if (!profile.onboardingCompleted) redirect("/onboarding");

  return (
    <WorkspaceProvider userId={user.id} displayName={profile.name}>
      <WorkspaceQueryProvider>
        <WorkspaceOfflineBridge />
        <CompletionCelebrationHost />
        <NewYearWelcomeHost />
        <WorkspaceNavigationProvider key={user.id}>
          <AppShell
            displayName={profile.name}
            isOwner={isPlatformOwner(user.id)}
            discoveryEnabled={isPublicDiscoveryEnabled()}
            canModerate={isConfiguredModerator(user.email)}
          >
            {children}
          </AppShell>
        </WorkspaceNavigationProvider>
      </WorkspaceQueryProvider>
    </WorkspaceProvider>
  );
}

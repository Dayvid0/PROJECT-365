"use client";

import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { cn } from "@/lib/utils";

export type SectionNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Optional: require an exact path match (useful for index routes). */
  exact?: boolean;
};

export function SectionNav({
  items,
  label,
  className,
}: {
  items: readonly SectionNavItem[];
  label: string;
  className?: string;
}) {
  const pathname = usePathname() ?? "";

  return (
    <nav
      aria-label={label}
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-muted/40 p-1",
        className
      )}
    >
      {items.map(({ href, label: itemLabel, icon: Icon, exact }) => {
        const isActive = exact
          ? pathname === href
          : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <WorkspaceLink
            key={href}
            href={href}
            offlineFallback={false}
            aria-current={pathname === href ? "page" : undefined}
            className={cn(
              "inline-flex min-h-[var(--ws-control-floor,2.25rem)] items-center gap-2 rounded-md px-3 py-1.5 text-sm/5 font-medium transition-colors",
              isActive
                ? "bg-[var(--selected-surface)] font-semibold text-[var(--selected-foreground)] underline decoration-2 underline-offset-4"
                : "text-muted-foreground hover:bg-card/60 hover:text-foreground"
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            <span>{itemLabel}</span>
          </WorkspaceLink>
        );
      })}
    </nav>
  );
}

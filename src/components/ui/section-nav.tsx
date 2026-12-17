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
        "flex max-w-full flex-nowrap items-center gap-2 overflow-x-auto whitespace-nowrap border-0 bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:inline-flex md:flex-wrap md:gap-1 md:overflow-visible md:whitespace-normal md:rounded-xl md:border md:border-border/80 md:bg-muted/40 md:p-1",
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
              "inline-flex shrink-0 items-center gap-2 text-sm/5 font-medium transition-colors max-md:min-h-11 max-md:rounded-full max-md:px-4 max-md:py-2 md:min-h-[var(--ws-control-floor,2.25rem)] md:rounded-md md:px-3 md:py-1.5",
              isActive
                ? "max-md:bg-[#1C1B18] max-md:text-white max-md:no-underline dark:max-md:bg-[#F5F1E8] dark:max-md:text-[#171719] md:bg-[var(--selected-surface)] md:font-semibold md:text-[var(--selected-foreground)] md:underline md:decoration-2 md:underline-offset-4"
                : "max-md:border max-md:border-border/80 max-md:bg-card/90 max-md:text-foreground md:text-muted-foreground md:hover:bg-card/60 md:hover:text-foreground"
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

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, NotebookPen, Target } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/app/goals", label: "Goals", description: "Progress", icon: Target },
  { href: "/app/journal", label: "Journal", description: "Private notes", icon: NotebookPen },
  { href: "/app/library", label: "Reading & library", description: "Saved content", icon: BookOpen },
] as const;

export function GrowSectionNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label="Grow section" className="flex flex-wrap gap-2">
      {ITEMS.map(({ href, label, description, icon: Icon }) => {
        const isActive = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors",
              isActive
                ? "border-primary/30 bg-primary/10 text-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50"
            )}
          >
            <Icon className="size-4" />
            <span className="font-medium">{label}</span>
            <span className="hidden sm:inline text-xs text-muted-foreground">· {description}</span>
          </Link>
        );
      })}
    </nav>
  );
}

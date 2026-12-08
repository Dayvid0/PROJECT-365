"use client";

import { CalendarCheck2, Grid3X3, ListChecks } from "lucide-react";
import { SectionNav, type SectionNavItem } from "@/components/ui/section-nav";

const ITEMS: SectionNavItem[] = [
  { href: "/app/today", label: "Today", icon: CalendarCheck2 },
  { href: "/app/habits", label: "Habits", icon: ListChecks },
  { href: "/app/grid", label: "History", icon: Grid3X3 },
];

export function HabitsSectionNav() {
  return <SectionNav items={ITEMS} label="Habits section" />;
}

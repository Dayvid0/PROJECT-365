"use client";

import { BarChart3, CalendarRange, LineChart } from "lucide-react";
import { SectionNav, type SectionNavItem } from "@/components/ui/section-nav";

const ITEMS: SectionNavItem[] = [
  { href: "/app/insights", label: "Insights", icon: BarChart3 },
  { href: "/app/analytics", label: "Analytics", icon: LineChart },
  { href: "/app/review/year", label: "Year in Review", icon: CalendarRange },
];

export function ReviewSectionNav() {
  return <SectionNav items={ITEMS} label="Review section" />;
}

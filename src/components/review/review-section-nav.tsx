"use client";

import { BarChart3, LineChart } from "lucide-react";
import { SectionNav, type SectionNavItem } from "@/components/ui/section-nav";

const ITEMS: SectionNavItem[] = [
  { href: "/app/insights", label: "Insights", icon: BarChart3 },
  { href: "/app/analytics", label: "Analytics", icon: LineChart },
];

export function ReviewSectionNav() {
  return <SectionNav items={ITEMS} label="Review section" />;
}

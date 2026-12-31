"use client";

import { BookOpen, Gift, Images, NotebookPen, Target } from "lucide-react";
import { SectionNav, type SectionNavItem } from "@/components/ui/section-nav";

const ITEMS: SectionNavItem[] = [
  { href: "/app/goals", label: "Goals", icon: Target },
  { href: "/app/journal", label: "Journal", icon: NotebookPen },
  { href: "/app/reading", label: "Reading", icon: BookOpen },
  { href: "/app/library", label: "Library", icon: Images },
  { href: "/app/rewards", label: "Rewards", icon: Gift },
];

export function GrowSectionNav() {
  return <SectionNav items={ITEMS} label="Grow section" />;
}

"use client";

import { BookOpen, NotebookPen, Target } from "lucide-react";
import { SectionNav, type SectionNavItem } from "@/components/ui/section-nav";

const ITEMS: SectionNavItem[] = [
  { href: "/app/goals", label: "Goals", icon: Target },
  { href: "/app/journal", label: "Journal", icon: NotebookPen },
  { href: "/app/library", label: "Library", icon: BookOpen },
];

export function GrowSectionNav() {
  return <SectionNav items={ITEMS} label="Grow section" />;
}

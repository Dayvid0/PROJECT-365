import {
  BarChart3, Bell, BookOpen, CalendarCheck2, CalendarDays, Compass, Grid3X3,
  HeartHandshake, Images, LayoutDashboard, ListChecks, ListTodo, NotebookPen, Settings,
  ShieldCheck, Target, Timer, Users, WalletCards, type LucideIcon,
} from "lucide-react";

export type NavLeaf = {
  href: string;
  label: string;
  icon: LucideIcon;
  badgeKey?: "notifications";
};

export type NavSection = {
  id: string;
  label: string;
  icon: LucideIcon;
  items: readonly NavLeaf[];
};

const overview = { href: "/app", label: "Overview", icon: LayoutDashboard };
const plan = {
  id: "plan", label: "Plan", icon: ListTodo, items: [
    { href: "/app/tasks", label: "Tasks", icon: ListTodo },
    { href: "/app/planner", label: "Planner", icon: CalendarDays },
    { href: "/app/focus", label: "Focus", icon: Timer },
  ],
} satisfies NavSection;
const today = { href: "/app/today", label: "Today", icon: CalendarCheck2 };
const habits = {
  id: "habits", label: "Habits", icon: ListChecks, items: [
    today,
    { href: "/app/habits", label: "Manage habits", icon: ListChecks },
    { href: "/app/grid", label: "Grid / History", icon: Grid3X3 },
  ],
} satisfies NavSection;
const grow = {
  id: "grow", label: "Grow", icon: Target, items: [
    { href: "/app/goals", label: "Goals", icon: Target },
    { href: "/app/journal", label: "Journal", icon: NotebookPen },
    { href: "/app/reading", label: "Reading", icon: BookOpen },
    { href: "/app/library", label: "Library", icon: Images },
  ],
} satisfies NavSection;
const finance = { href: "/app/finance", label: "Finance", icon: WalletCards };
const review = {
  id: "review", label: "Review", icon: BarChart3, items: [
    { href: "/app/insights", label: "Insights", icon: BarChart3 },
    { href: "/app/analytics", label: "Habit analytics", icon: BarChart3 },
    { href: "/app/review/year", label: "Year in Review", icon: CalendarDays },
  ],
} satisfies NavSection;

export const ownerDashboard = { href: "/usage-dashboard", label: "Owner dashboard", icon: ShieldCheck };
export const primaryNavigation: readonly (NavLeaf | NavSection)[] = [overview, plan, habits, grow, finance, review];
export const compactNavigation = {
  overview,
  plan,
  habits: { ...today, label: habits.label, icon: habits.icon },
  habitDestinations: habits.items,
  finance,
};

export function supportingNavigation(discoveryEnabled: boolean, canModerate: boolean) {
  const community: NavSection = {
    id: "community", label: "Community", icon: Users, items: [
      { href: "/app/accountability", label: "Accountability", icon: HeartHandshake },
      { href: "/app/circles", label: "Circles", icon: Users },
      ...(discoveryEnabled ? [{ href: "/app/discover", label: "Discover", icon: Compass }] : []),
    ],
  };
  const utilities: NavSection = {
    id: "utilities", label: "Utilities", icon: Settings, items: [
      { href: "/app/notifications", label: "Notifications", icon: Bell, badgeKey: "notifications" },
      { href: "/app/settings", label: "Settings", icon: Settings },
      { href: "/app/privacy", label: "Privacy", icon: ShieldCheck },
      ...(canModerate ? [{ href: "/app/moderation", label: "Moderation", icon: ShieldCheck }] : []),
    ],
  };
  return { community, utilities, more: [grow, review, community, utilities] };
}

export function destinationState(pathname: string, href: string) {
  if (pathname === href) return "page";
  if (href !== "/app" && pathname.startsWith(`${href}/`)) return "section";
  return undefined;
}

import type { ReactNode } from "react";
import Link from "next/link";
import {
  BarChart3,
  Gift,
  LayoutDashboard,
  ChevronRight,
  UserRound,
  ScrollText,
  Users,
} from "lucide-react";
import { EthosMark } from "@/components/brand/ethos-mark";
import { cn } from "@/lib/utils";
import s from "./platform-usage.module.css";

export type OwnerShellSection =
  | "overview"
  | "users"
  | "perks"
  | "insights"
  | "administration";

const NAV: ReadonlyArray<{
  id: OwnerShellSection;
  label: string;
  href: string;
  Icon: typeof LayoutDashboard;
}> = [
  { id: "overview", label: "Overview", href: "/usage-dashboard", Icon: LayoutDashboard },
  { id: "users", label: "Users", href: "/usage-dashboard/users", Icon: Users },
  { id: "perks", label: "Recognition & Perks", href: "/usage-dashboard/perks", Icon: Gift },
  { id: "insights", label: "Insights", href: "/usage-dashboard/insights", Icon: BarChart3 },
  {
    id: "administration",
    label: "Administration",
    href: "/usage-dashboard/administration",
    Icon: ScrollText,
  },
];

export function OwnerShell({
  active,
  ownerName,
  children,
}: {
  active: OwnerShellSection;
  ownerName?: string;
  children: ReactNode;
}) {
  const name = ownerName?.trim();
  const initials = name?.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
  return (
    <div className={s.console}>
      <aside className={s.consoleRail}>
        <Link className={s.consoleBrand} href="/app" prefetch={false}>
          <EthosMark /> ETHOS
        </Link>
        <div className={s.consoleTitle}>Owner Workspace</div>
        <nav className={s.consoleNav} aria-label="Owner Workspace">
          {NAV.map(({ id, label, href, Icon }) => (
            <Link
              key={id}
              href={href}
              prefetch={false}
              aria-current={active === id ? "page" : undefined}
              className={cn(s.consoleNavItem, active === id && s.consoleNavActive)}
            >
              <Icon size={19} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        <Link className={s.railFoot} href="/app" prefetch={false} aria-label={name ? `${name}, Owner · Open workspace` : "Open workspace"}>
          <span className={s.avatar} aria-hidden>{initials || <UserRound size={18} />}</span>
          <span>{name && <bdi>{name}</bdi>}<small>Owner</small></span>
          <ChevronRight size={17} aria-hidden />
        </Link>
      </aside>
      <div className={s.consoleMain}>{children}</div>
    </div>
  );
}

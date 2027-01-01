import type { ReactNode } from "react";
import s from "./platform-usage.module.css";

/** Keep wide reports scrollable by keyboard without scrolling the entire console. */
export function OwnerTable({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={s.tableScroll} role="region" aria-label={label} tabIndex={0}>
      <table className={className} aria-label={label}>{children}</table>
    </div>
  );
}

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ eyebrow, title, description, meta, actions, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        "mb-4 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-end sm:justify-between",
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow ? <span className="mb-2 block text-[length:var(--ws-type-eyebrow,.75rem)] leading-[var(--ws-leading-eyebrow,1rem)] font-semibold tracking-[.06em] text-[var(--label-accent)] uppercase">
          {eyebrow}
        </span> : null}
        <h1 className="font-serif text-[length:var(--ws-type-title,2rem)] leading-[var(--ws-leading-title,1.125)] font-medium tracking-[-.03em] text-foreground">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-[65ch] text-[length:var(--ws-type-body,1rem)] leading-[var(--ws-leading-body,1.5rem)] text-muted-foreground">{description}</p>
        ) : null}
        {meta ? <div className="mt-3">{meta}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

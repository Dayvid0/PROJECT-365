"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { useWorkspaceNavigation } from "@/components/providers/workspace-navigation";

/** Offline documents use normal navigation, not Next's uncached RSC requests. */
export function WorkspaceLink({ href, offlineFallback = true, prepareNavigation, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  href: string;
  offlineFallback?: boolean;
  /** Close transient UI and supply a surviving opener for the leave guard. */
  prepareNavigation?: () => { opener?: HTMLElement | null; onProceed?: () => void };
}) {
  const navigation = useWorkspaceNavigation();
  return <Link {...props} href={href} onNavigate={(event) => {
    const needsDocument = () => offlineFallback && !navigator.onLine;
    const intent = prepareNavigation?.();
    const active = intent?.opener ?? document.activeElement;
    if (navigation && new URL(href, window.location.href).pathname !== window.location.pathname &&
        navigation.intercept(() => {
          intent?.onProceed?.();
          if (needsDocument()) window.location.assign(href);
          else navigation.push(href, { scroll: props.scroll });
        }, active instanceof HTMLElement ? active : undefined)) {
      event.preventDefault();
    } else {
      intent?.onProceed?.();
      if (needsDocument()) {
        event.preventDefault();
        window.location.assign(href);
      }
    }
  }} />;
}

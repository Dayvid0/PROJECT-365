"use client";

import type { ComponentProps } from "react";
import Link from "next/link";

/** Offline documents use normal navigation, not Next's uncached RSC requests. */
export function WorkspaceLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: string }) {
  return <Link {...props} href={href} onNavigate={(event) => {
    if (navigator.onLine) return;
    event.preventDefault();
    window.location.assign(href);
  }} />;
}

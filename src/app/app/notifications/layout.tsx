import type { Metadata } from "next";

// Per-route document title (QA D10); the root template renders "<title> · ETHOS".
export const metadata: Metadata = { title: "Notifications · ETHOS" };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}

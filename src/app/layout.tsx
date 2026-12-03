import type { Metadata, Viewport } from "next";
import { DM_Sans, Newsreader } from "next/font/google";
import { PlatformAnalyticsRegistrar } from "@/components/platform-analytics/platform-analytics-registrar";
import { ServiceWorkerRegistrar } from "@/components/pwa/service-worker-registrar";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { APP_NAME, APP_TAGLINE } from "@/lib/constants";
import { platformUsageEnabled } from "@/server/platform-usage/config";
import "./globals.css";

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  display: "swap",
  axes: ["opsz"],
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  display: "swap",
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: APP_TAGLINE,
  applicationName: APP_NAME,
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F4ED" },
    { media: "(prefers-color-scheme: dark)", color: "#181C17" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${dmSans.variable} ${newsreader.variable} antialiased`}>
        {/*
          FOUC-safe theme init. Runs synchronously while the HTML parses, before
          first paint, so the stored (or system) theme is applied without a flash.
          This replaces the inline script previously rendered by next-themes, which
          React 19 flagged during render ("Encountered a script tag while rendering
          React component").
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=window.localStorage.getItem("theme");var d=t==="dark"||t==="system"?t:"light";var v=d==="system"?((window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"):d;var r=document.documentElement;r.classList.remove("light","dark");r.classList.add(v);r.style.colorScheme=v;}catch(e){}})();`,
          }}
        />
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
          <ServiceWorkerRegistrar />
          {platformUsageEnabled() && <PlatformAnalyticsRegistrar />}
          <Toaster richColors closeButton />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}

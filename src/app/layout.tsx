import type { Metadata, Viewport } from "next";
import { DM_Sans, Newsreader } from "next/font/google";
import { PlatformAnalyticsRegistrar } from "@/components/platform-analytics/platform-analytics-registrar";
import { PlatformErrorBeacon } from "@/components/platform-analytics/platform-error-beacon";
import { UsageConsentPrompt } from "@/components/platform-analytics/usage-consent-prompt";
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
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F1E8" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0B0D" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${dmSans.variable} ${newsreader.variable} antialiased`}>
        {/* Theme is applied to the document root from the ThemeProvider effect after
            hydration. An inline <script> here was rejected by React 19 hydration
            ("Encountered a script tag while rendering React component"), so the
            stored/system theme is applied post-hydration instead. */}
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
          <ServiceWorkerRegistrar />
          {platformUsageEnabled() && <PlatformAnalyticsRegistrar />}
          {platformUsageEnabled() && <PlatformErrorBeacon />}
          {platformUsageEnabled() && <UsageConsentPrompt />}
          <div data-ethos-toast-host><Toaster richColors closeButton /></div>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}

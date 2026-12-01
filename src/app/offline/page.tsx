import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { APP_NAME } from "@/lib/constants";

export const metadata: Metadata = { title: "Offline", robots: { index: false } };

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm border-border bg-card shadow-none">
        <CardHeader className="text-center">
          <WifiOff className="mx-auto size-8 text-muted-foreground" />
          <CardTitle>You&apos;re offline</CardTitle>
          <CardDescription>
            This page wasn&apos;t saved on this device. Open a previously visited Today, Grid,
            Finance or Analytics page, or reconnect to {APP_NAME}. Only check-ins can be saved offline.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <Button asChild variant="outline">
            <a href="/app/today">Open Today</a>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

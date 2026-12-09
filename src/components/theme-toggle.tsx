"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/providers/theme-provider";
import { Button } from "@/components/ui/button";

/**
 * Both icons are rendered on the server and client; CSS chooses which one is
 * visible. This keeps the markup stable during hydration while still reacting
 * to document theme changes.
 */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <Button
      type="button"
      variant="ghost"
      size={compact ? "icon" : "sm"}
      aria-label={compact ? "Toggle theme" : undefined}
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <Sun className="hidden size-4 dark:block" />
      <Moon className="size-4 dark:hidden" />
      {compact ? null : (
        <>
          <span className="sr-only">Switch to </span>
          <span className="hidden dark:inline">Light</span>
          <span className="dark:hidden">Dark</span>
          <span className="sr-only"> theme</span>
        </>
      )}
    </Button>
  );
}

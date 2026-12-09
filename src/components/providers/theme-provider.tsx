"use client";

import * as React from "react";

export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export interface ThemeContextValue {
  theme?: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme?: ResolvedTheme;
  themes?: Array<Theme | "system">;
  systemTheme?: Theme;
  forcedTheme?: Theme | null;
}

const ThemeContext = React.createContext<ThemeContextValue | undefined>(undefined);

const STORAGE_KEY = "theme";
const MEDIA_QUERY = "(prefers-color-scheme: dark)";

function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark" || value === "system";
}

function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia(MEDIA_QUERY).matches ? "dark" : "light";
}

function readStoredTheme(defaultTheme: Theme): Theme {
  if (typeof window === "undefined") return defaultTheme;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isTheme(stored) ? stored : defaultTheme;
  } catch {
    return defaultTheme;
  }
}

interface ThemeProviderProps {
  attribute?: string;
  defaultTheme?: string;
  enableSystem?: boolean;
  disableTransitionOnChange?: boolean;
  children?: React.ReactNode;
}

/**
 * Daymark theme provider.
 *
 * Replaces the previous next-themes integration, which rendered an inline
 * <script> through React and trips React 19 hydration ("Encountered a script
 * tag while rendering React component"). The theme is applied from effects;
 * components use the resulting document class rather than branching SSR markup.
 */
export function ThemeProvider({
  children,
  attribute = "class",
  defaultTheme = "light",
  enableSystem = true,
  disableTransitionOnChange = false,
}: ThemeProviderProps) {
  const initialTheme: Theme = isTheme(defaultTheme) ? defaultTheme : "light";
  const [theme, setThemeState] = React.useState<Theme>(() => readStoredTheme(initialTheme));
  const [systemThemeState, setSystemThemeState] = React.useState<ResolvedTheme>(() =>
    typeof window !== "undefined" && readStoredTheme(initialTheme) === "system" ? systemTheme() : "light"
  );

  const resolvedTheme: ResolvedTheme = theme === "system" ? systemThemeState : theme;

  const applyResolved = React.useCallback(
    (resolved: ResolvedTheme) => {
      if (typeof document === "undefined") return;
      const root = document.documentElement;
      if (attribute === "class") {
        root.classList.remove("light", "dark");
        root.classList.add(resolved);
      } else {
        root.setAttribute(attribute, resolved);
      }
      root.style.colorScheme = resolved;
    },
    [attribute]
  );

  React.useEffect(() => {
    applyResolved(resolvedTheme);
  }, [applyResolved, resolvedTheme]);

  React.useEffect(() => {
    if (!enableSystem) return;
    const media = window.matchMedia(MEDIA_QUERY);
    const handler = () => {
      const next = systemTheme();
      setSystemThemeState(next);
      if (theme === "system") applyResolved(next);
    };
    media.addEventListener("change", handler);
    return () => media.removeEventListener("change", handler);
  }, [applyResolved, enableSystem, theme]);

  const setTheme = React.useCallback(
    (next: Theme) => {
      const system = systemTheme();
      setSystemThemeState(system);
      setThemeState(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Storage may be unavailable (private mode); keep the in-memory theme.
      }
      const resolved = next === "system" ? system : next;
      if (disableTransitionOnChange) {
        const styleId = "daymark-theme-transition-reset";
        const existing = document.getElementById(styleId);
        const style = existing ?? document.createElement("style");
        if (!existing) document.head.appendChild(style);
        style.id = styleId;
        style.textContent = "*, *::before, *::after { transition: none !important; }";
        window.setTimeout(() => {
          style.remove();
        }, 0);
      }
      applyResolved(resolved);
    },
    [applyResolved, disableTransitionOnChange]
  );

  const value = React.useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme,
      resolvedTheme,
      themes: enableSystem ? ["light", "dark", "system"] : ["light", "dark"],
      systemTheme: enableSystem ? systemThemeState : undefined,
      forcedTheme: null,
    }),
    [theme, setTheme, resolvedTheme, enableSystem, systemThemeState]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = React.useContext(ThemeContext) ?? {
    theme: "light" as Theme,
    setTheme: () => {
      // No provider mounted; ignore writes (mirrors the previous default behavior).
    },
    resolvedTheme: "light" as ResolvedTheme,
    themes: ["light", "dark", "system"] as Array<Theme | "system">,
    systemTheme: "light" as Theme,
    forcedTheme: null,
  };
  return context;
}

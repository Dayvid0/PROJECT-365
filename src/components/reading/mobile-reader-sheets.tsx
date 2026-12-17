"use client";

import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Minus, Plus, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { ReaderCloseSummary } from "./pdf-reader";

export type ReaderViewMode = "fit-width" | "fit-page" | "custom";

export interface ReaderPrefs {
  viewMode: ReaderViewMode;
  /** 0.75–2.5, used when viewMode is "custom". */
  customZoom: number;
  nightMode: boolean;
  cropMargins: boolean;
  /** 0.45–1.0 brightness multiplier for the PDF page surface. */
  brightness: number;
}

export const READER_PREFS_KEY = "ethos-reader-prefs:v1";

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  viewMode: "fit-width",
  customZoom: 1,
  nightMode: false,
  cropMargins: false,
  brightness: 1,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function loadReaderPrefs(): ReaderPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_READER_PREFS };
  try {
    const raw = window.localStorage.getItem(READER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_READER_PREFS };
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs> | null;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_READER_PREFS };
    const viewMode: ReaderViewMode =
      parsed.viewMode === "fit-page" || parsed.viewMode === "custom" || parsed.viewMode === "fit-width"
        ? parsed.viewMode
        : DEFAULT_READER_PREFS.viewMode;
    return {
      viewMode,
      customZoom:
        typeof parsed.customZoom === "number" && Number.isFinite(parsed.customZoom)
          ? clamp(parsed.customZoom, 0.75, 2.5)
          : DEFAULT_READER_PREFS.customZoom,
      nightMode: parsed.nightMode === true,
      cropMargins: parsed.cropMargins === true,
      brightness:
        typeof parsed.brightness === "number" && Number.isFinite(parsed.brightness)
          ? clamp(parsed.brightness, 0.45, 1)
          : DEFAULT_READER_PREFS.brightness,
    };
  } catch {
    return { ...DEFAULT_READER_PREFS };
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or storage disabled — preferences still apply for this open.
  }
}

const sheetStyle: CSSProperties = {
  top: "auto",
  bottom: 0,
  left: 0,
  right: 0,
  width: "100%",
  maxWidth: "100%",
  maxHeight: "88dvh",
  transform: "none",
  translate: "none",
  display: "flex",
  flexDirection: "column",
  gap: 0,
  padding: 0,
  borderRadius: "1.5rem 1.5rem 0 0",
  borderLeft: "none",
  borderRight: "none",
  borderBottom: "none",
  overflow: "hidden",
};

/** Bottom-anchored Radix Dialog used by the mobile reading sheets. */
export function MobileBottomSheet({
  open,
  onOpenChange,
  title,
  description,
  hideTitle,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  hideTitle?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="fixed z-50 bg-card text-sm/relaxed text-card-foreground shadow-2xl" style={sheetStyle}>
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-border" aria-hidden="true" />
        <DialogHeader className="flex-row items-center justify-between gap-3 px-4 pt-1 pb-2 text-left">
          <DialogTitle className={cn("min-w-0 flex-1 truncate font-serif text-lg font-medium", hideTitle && "sr-only")}>
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">{description ?? title}</DialogDescription>
          <DialogClose asChild>
            <button
              type="button"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </DialogClose>
        </DialogHeader>
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          {children}
        </div>
        {footer ? (
          <div
            className="shrink-0 border-t border-border px-4 pt-3"
            style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
          >
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const VIEW_MODES: Array<{ value: ReaderViewMode; label: string }> = [
  { value: "fit-width", label: "Fit width" },
  { value: "fit-page", label: "Fit page" },
  { value: "custom", label: "Custom" },
];

function ToggleRow({
  label,
  helper,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string;
  helper?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <label htmlFor={id} className={cn("min-w-0 flex-1 text-sm font-medium", disabled && "text-muted-foreground")}>
        {label}
        {helper ? <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{helper}</span> : null}
      </label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} aria-label={label} />
    </div>
  );
}

/** Mobile "Aa · View" options sheet for the PDF reader. */
export function ReaderOptionsSheet({
  open,
  onOpenChange,
  prefs,
  onChange,
  page,
  numPages,
  onJumpToPage,
  keepScreenOn,
  onKeepScreenOnChange,
  wakeLockSupported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefs: ReaderPrefs;
  onChange: (prefs: ReaderPrefs) => void;
  page: number;
  numPages: number;
  onJumpToPage: (page: number) => void;
  keepScreenOn: boolean;
  onKeepScreenOnChange: (checked: boolean) => void;
  wakeLockSupported: boolean;
}) {
  const [jumpDraft, setJumpDraft] = useState<string | null>(null);
  const jumpInput = jumpDraft ?? String(page);

  const commitJump = () => {
    const parsed = Number.parseInt(jumpInput, 10);
    if (!Number.isFinite(parsed)) {
      setJumpDraft(null);
      return;
    }
    const clamped = Math.min(Math.max(1, numPages || 1), Math.max(1, parsed));
    onJumpToPage(clamped);
    setJumpDraft(null);
  };

  return (
    <MobileBottomSheet open={open} onOpenChange={onOpenChange} title="Aa · View" description="Reader display options">
      <div className="space-y-5 pb-1">
        <div className="space-y-2">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Reading view</p>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Reading view">
            {VIEW_MODES.map((mode) => {
              const active = prefs.viewMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ ...prefs, viewMode: mode.value })}
                  className={cn(
                    "min-h-11 rounded-full border px-2 text-sm font-medium transition-colors",
                    active
                      ? "border-transparent bg-[#1C1B18] text-white dark:bg-[#F5F1E8] dark:text-[#1C1B18]"
                      : "border-border bg-card text-foreground",
                  )}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
          {prefs.viewMode === "custom" ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2">
              <span className="text-sm font-medium">Zoom</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() =>
                    onChange({
                      ...prefs,
                      customZoom: clamp(Math.round((prefs.customZoom - 0.25) * 100) / 100, 0.75, 2.5),
                    })
                  }
                  className="inline-flex size-11 items-center justify-center rounded-full border border-border bg-card"
                >
                  <Minus className="size-4" aria-hidden="true" />
                </button>
                <span className="w-14 text-center text-sm font-medium tabular-nums">
                  {Math.round(prefs.customZoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() =>
                    onChange({
                      ...prefs,
                      customZoom: clamp(Math.round((prefs.customZoom + 0.25) * 100) / 100, 0.75, 2.5),
                    })
                  }
                  className="inline-flex size-11 items-center justify-center rounded-full border border-border bg-card"
                >
                  <Plus className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="divide-y divide-border rounded-xl border border-border">
          <ToggleRow
            label="Night mode"
            checked={prefs.nightMode}
            onCheckedChange={(checked) => onChange({ ...prefs, nightMode: checked })}
          />
          <ToggleRow
            label="Crop margins"
            checked={prefs.cropMargins}
            onCheckedChange={(checked) => onChange({ ...prefs, cropMargins: checked })}
          />
          <ToggleRow
            label="Keep screen on"
            helper={wakeLockSupported ? undefined : "Not supported on this device"}
            checked={keepScreenOn && wakeLockSupported}
            disabled={!wakeLockSupported}
            onCheckedChange={onKeepScreenOnChange}
          />
        </div>

        <label className="block space-y-1.5">
          <span className="flex items-center justify-between gap-2 text-sm font-medium">
            Brightness
            <span className="text-xs text-muted-foreground tabular-nums">
              {Math.round(prefs.brightness * 100)}%
            </span>
          </span>
          <input
            type="range"
            min={0.45}
            max={1}
            step={0.05}
            value={prefs.brightness}
            onChange={(event) => onChange({ ...prefs, brightness: Number(event.target.value) })}
            className="h-11 w-full accent-[#F2C744]"
            aria-label="Brightness"
          />
        </label>

        <form
          className="space-y-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            commitJump();
          }}
        >
          <label className="block text-sm font-medium">
            Jump to page
            <Input
              className="mt-1 h-11 text-sm"
              inputMode="numeric"
              type="number"
              min={1}
              max={numPages || undefined}
              value={jumpInput}
              onChange={(event) => setJumpDraft(event.target.value)}
              onBlur={commitJump}
              enterKeyHint="go"
              aria-label="Jump to page"
            />
          </label>
        </form>
      </div>
    </MobileBottomSheet>
  );
}

function formatSessionTime(seconds: number): string {
  if (seconds > 0 && seconds < 60) return "<1 min";
  return `${Math.max(0, Math.round(seconds / 60))} min`;
}

/**
 * "Nice session" close sheet. Purely presentational: the parent owns
 * attaching a note to the already-flushed session (never re-counting pages
 * or time).
 */
export function ReaderCloseSheet({
  open,
  summary,
  ruleKind,
  ruleAmount,
  todayCurrent,
  onLog,
  onDismiss,
}: {
  open: boolean;
  summary: ReaderCloseSummary;
  ruleKind: "pages" | "minutes";
  ruleAmount: number;
  todayCurrent: number;
  onLog: (note: string) => void | Promise<void>;
  onDismiss: () => void;
}) {
  const [note, setNote] = useState("");

  const goalCurrent = Math.max(0, todayCurrent);
  const goalPercent = ruleAmount > 0 ? Math.min(100, Math.round((goalCurrent / ruleAmount) * 100)) : 0;
  const ruleUnit = ruleKind === "minutes" ? "min" : ruleAmount === 1 ? "page" : "pages";

  return (
    <MobileBottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss();
      }}
      title="Nice session"
      description={`Session summary for ${summary.title}`}
      hideTitle
    >
      <div className="space-y-5 pb-1">
        <div className="flex flex-col items-center gap-2 pt-1 text-center">
          <span
            className="inline-flex size-14 items-center justify-center rounded-full bg-[#dceadf] text-[#1f4f37] dark:bg-emerald-950 dark:text-emerald-300"
            aria-hidden="true"
          >
            <Check className="size-7" strokeWidth={2.5} />
          </span>
          <h2 className="font-serif text-2xl leading-tight font-medium">Nice session</h2>
          <p className="line-clamp-2 text-sm text-muted-foreground">{summary.title}</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-muted/40 px-3 py-3">
            <p className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Pages</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {summary.startPage} → {summary.endPage}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/40 px-3 py-3">
            <p className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Time</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{formatSessionTime(summary.activeSeconds)}</p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-medium">Today&apos;s goal</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {goalCurrent} of {ruleAmount} {ruleUnit}
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={goalPercent}
            aria-label="Today's reading goal"
          >
            <div className="h-full rounded-full bg-[#F2C744]" style={{ width: `${goalPercent}%` }} />
          </div>
        </div>

        <label className="block text-sm font-medium">
          Session note (optional)
          <Input
            className="mt-1.5 h-11 text-sm"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="What stood out?"
            aria-label="Session note"
          />
        </label>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => void onLog(note)}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#F2C744] px-4 text-base font-semibold text-[#1C1B18] transition-colors hover:bg-[#EAB308]"
          >
            Log session
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="flex min-h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            Not now
          </button>
        </div>
      </div>
    </MobileBottomSheet>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { CELEBRATION_EVENT, type CelebrationDetail } from "@/lib/rewards/celebrate";

const DEFAULT_EMOJIS = ["🔥", "🎉", "🏆", "⭐"];
const BURST_OFFSETS = [
  { x: -72, y: -46, rotate: -18 },
  { x: -38, y: -78, rotate: 12 },
  { x: 0, y: -92, rotate: 0 },
  { x: 40, y: -74, rotate: 16 },
  { x: 74, y: -42, rotate: -10 },
];

/**
 * Listens for completion celebrations anywhere in the workspace and renders a
 * short emoji burst (main emoji + rising satellites). Purely decorative:
 * pointer-events none, removed after the animation, announced via sr-only
 * status for assistive tech.
 */
export function CompletionCelebrationHost() {
  const [burst, setBurst] = useState<{ id: number; emoji: string; label: string } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onCelebrate = (event: Event) => {
      const detail = (event as CustomEvent<CelebrationDetail>).detail ?? {};
      const emoji = detail.emoji ?? DEFAULT_EMOJIS[Math.floor(Math.random() * DEFAULT_EMOJIS.length)] ?? "🔥";
      if (timerRef.current) clearTimeout(timerRef.current);
      setBurst({ id: Date.now(), emoji, label: detail.label ?? "Completed" });
      timerRef.current = setTimeout(() => setBurst(null), 1400);
    };
    window.addEventListener(CELEBRATION_EVENT, onCelebrate);
    return () => {
      window.removeEventListener(CELEBRATION_EVENT, onCelebrate);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!burst) return null;

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-[100] flex items-center justify-center" aria-hidden="true">
        <span key={burst.id} className="daymark-celebrate-main relative text-7xl select-none">
          {burst.emoji}
          {BURST_OFFSETS.map((offset, index) => (
            <span
              key={index}
              className="daymark-celebrate-satellite absolute top-1/2 left-1/2 text-2xl select-none"
              style={
                {
                  "--burst-x": `${offset.x}px`,
                  "--burst-y": `${offset.y}px`,
                  "--burst-r": `${offset.rotate}deg`,
                  animationDelay: `${index * 45}ms`,
                } as React.CSSProperties
              }
            >
              {burst.emoji}
            </span>
          ))}
        </span>
      </div>
      <span className="sr-only" role="status">
        {burst.label}
      </span>
    </>
  );
}

import { cn } from "@/lib/utils";

/** ETHOS tiger mark (supplied artwork in public/brand). Never redraw or distort. */
export function EthosMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- supplied brand artwork
    <img
      src="/brand/ethos-tiger-128.png"
      alt=""
      aria-hidden="true"
      className={cn("size-8 rounded-[22%] object-cover", className)}
      draggable={false}
    />
  );
}

/**
 * Light-background tiger (owner, 2026-12-14): derived from the supplied
 * artwork with the black keyed to transparency and the gold deepened for
 * contrast on cream — for light surfaces where the black tile is not wanted.
 * The default mark above remains the app-icon treatment.
 */
export function EthosMarkLight({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- supplied brand artwork, light variant
    <img
      src="/brand/ethos-tiger-light.png"
      alt=""
      aria-hidden="true"
      className={cn("size-8 object-contain", className)}
      draggable={false}
    />
  );
}

/** Horizontal ETHOS wordmark (supplied artwork in public/brand). */
export function EthosWordmark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- supplied brand artwork
    <img
      src="/brand/ethos-wordmark.png"
      alt="ETHOS"
      className={cn("h-9 w-auto", className)}
      draggable={false}
    />
  );
}

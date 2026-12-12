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

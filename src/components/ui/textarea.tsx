import * as React from "react"
import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-[var(--ws-textarea-height,5rem)] w-full resize-y rounded-md border border-input bg-[color:var(--ui-field-fill)] px-[var(--ws-field-inline,.5rem)] py-1.5 text-[length:var(--ws-type-field,.875rem)] leading-[var(--ws-leading-body,1.25rem)] transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-[length:var(--ws-type-field,.75rem)]",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }

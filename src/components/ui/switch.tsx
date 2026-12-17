"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Switch as SwitchPrimitive } from "radix-ui"

const SWITCH_CLASS =
  "peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive data-[size=default]:h-[18px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] data-[state=checked]:bg-primary data-[state=unchecked]:bg-input disabled:cursor-not-allowed disabled:opacity-50"
const THUMB_CLASS =
  "pointer-events-none block rounded-full bg-background ring-0 transition-transform group-data-[size=default]/switch:size-3.5 group-data-[size=sm]/switch:size-2.5 group-data-[size=default]/switch:data-[state=checked]:translate-x-[14px] group-data-[size=sm]/switch:data-[state=checked]:translate-x-[10px] data-[state=checked]:bg-primary-foreground data-[state=unchecked]:translate-x-[2px] data-[state=unchecked]:bg-card dark:data-[state=unchecked]:bg-foreground"

function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  // Radix's Switch measures its hidden input with ResizeObserver. Fall back to a
  // plain switch button when that API is unavailable (e.g. jsdom tests).
  if (typeof window !== "undefined" && typeof window.ResizeObserver === "undefined") {
    const {
      checked,
      defaultChecked,
      onCheckedChange,
      onClick,
      disabled,
      ...rest
    } = props
    const isControlled = checked !== undefined
    const state = isControlled ? Boolean(checked) : Boolean(defaultChecked)
    return (
      <button
        type="button"
        role="switch"
        data-slot="switch"
        data-size={size}
        data-state={state ? "checked" : "unchecked"}
        aria-checked={state}
        disabled={disabled}
        className={cn(SWITCH_CLASS, className)}
        onClick={(event) => {
          onClick?.(event)
          if (!event.defaultPrevented) onCheckedChange?.(!state)
        }}
        {...rest}
      >
        <span data-slot="switch-thumb" className={THUMB_CLASS} />
      </button>
    )
  }

  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(SWITCH_CLASS, className)}
      {...props}
    >
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className={THUMB_CLASS} />
    </SwitchPrimitive.Root>
  )
}

export { Switch }

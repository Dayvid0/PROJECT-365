import { useLayoutEffect, type RefObject } from "react";

/** On-screen keyboards can reduce and pan the visual viewport without changing dvh. */
export function useGoalDialogViewport(open: boolean, dialog: RefObject<HTMLDivElement | null>, fields: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;

    let frame = 0;
    function resize() {
      const element = dialog.current;
      if (!viewport || !element) return;
      element.style.setProperty("--goal-viewport-width", `${viewport.width}px`);
      element.style.setProperty("--goal-viewport-height", `${viewport.height}px`);
      element.style.setProperty("--goal-viewport-center-x", `${viewport.offsetLeft + viewport.width / 2}px`);
      element.style.setProperty("--goal-viewport-center-y", `${viewport.offsetTop + viewport.height / 2}px`);

      const body = fields.current;
      const active = document.activeElement;
      if (!body || !active || !body.contains(active)) return;
      const field = (active.closest("[data-goal-field]") ?? active).getBoundingClientRect();
      const visible = body.getBoundingClientRect();
      if (field.top < visible.top + 8 || field.height > visible.height - 16) {
        body.scrollBy({ top: field.top - visible.top - 8, behavior: "instant" });
      } else if (field.bottom > visible.bottom - 8) {
        body.scrollBy({ top: field.bottom - visible.bottom + 8, behavior: "instant" });
      }
    }
    function scheduleResize() {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(resize);
    }

    resize();
    // The portal can mount and autofocus after the parent layout effect.
    scheduleResize();
    viewport.addEventListener("resize", scheduleResize);
    viewport.addEventListener("scroll", scheduleResize);
    return () => {
      window.cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", scheduleResize);
      viewport.removeEventListener("scroll", scheduleResize);
    };
  }, [dialog, fields, open]);
}

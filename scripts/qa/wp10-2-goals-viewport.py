"""Run against a loopback production build using an onboarded, disposable account.

Requires Python Playwright and Chromium. Set DAYMARK_QA_EMAIL and
DAYMARK_QA_PASSWORD, then pass the local server URL and optional Chromium path.
The script signs in but does not save a goal. This is not a soft-keyboard test.
"""

import argparse
import os
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


def test_viewport(browser, origin, width, height):
    context = browser.new_context(
        base_url=origin, viewport={"width": width, "height": height},
        is_mobile=True, has_touch=True, service_workers="block",
    )
    try:
        login = context.request.post("/api/auth/sign-in/email", headers={"Origin": origin}, data={
            "email": os.environ["DAYMARK_QA_EMAIL"], "password": os.environ["DAYMARK_QA_PASSWORD"],
        })
        assert login.ok, f"Fixture sign-in failed: HTTP {login.status}"
        page = context.new_page()
        page.goto("/app/goals")
        page.get_by_role("button", name="New goal", exact=True).first.tap()
        dialog = page.get_by_role("dialog", name="New goal", exact=True)
        title = dialog.get_by_role("heading", name="New goal")
        expect(title).to_be_focused()
        dialog.get_by_label("Title", exact=True).fill("Unsaved viewport fixture")
        note = dialog.get_by_label("Review note", exact=True)
        text = "Check the review note remains visible after resizing.\n" * 25
        note.fill(text)
        expect(note).to_be_focused()

        page.set_viewport_size({"width": width, "height": 300})
        page.wait_for_function("""() => {
          const dialog = document.querySelector('[role=dialog]');
          return dialog?.style.getPropertyValue('--goal-viewport-height') === '300px';
        }""")
        # Allow the previous dialog's 100ms CSS transition to finish; the answer
        # must not depend on catching the field before the resize settles.
        page.evaluate("""async () => {
          const dialog = document.querySelector('[role=dialog]');
          await Promise.allSettled(dialog.getAnimations().map(a => a.finished));
        }""")
        expect(note).to_be_focused()
        expect(note).to_have_value(text)
        for control in [note, title, *[dialog.get_by_role("button", name=name, exact=True)
                                       for name in ("Close", "Cancel", "Create goal")]]:
            bounds = control.evaluate("""e => {
              const r = e.getBoundingClientRect(), viewport = window.visualViewport;
              return { y: r.top, bottom: r.bottom, viewport: viewport.height,
                hit: e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
            }""")
            assert bounds["hit"] and 0 <= bounds["y"] <= bounds["bottom"] <= 300, (width, bounds)
        print(f"{width}×{height} → {width}×300: focused note and dialog actions remain reachable")
    finally:
        context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin")
    parser.add_argument("--browser-executable")
    args = parser.parse_args()
    url = urlparse(args.origin)
    if (url.scheme != "http" or url.hostname not in ("localhost", "127.0.0.1", "::1")
            or not url.port or url.path not in ("", "/") or url.query or url.fragment or url.username or url.password):
        parser.error("Use the origin and port of an isolated loopback fixture server.")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.browser_executable)
        for width, height in [(320, 568), (390, 844)]:
            test_viewport(browser, args.origin.rstrip("/"), width, height)

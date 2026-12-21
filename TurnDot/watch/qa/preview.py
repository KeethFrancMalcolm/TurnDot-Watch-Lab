"""Run against our local preview with Chromium. Does not visit external pages."""

import os
from datetime import UTC, datetime
from pathlib import Path

from playwright.sync_api import sync_playwright

with sync_playwright() as w:
    browser = w.chromium.launch(executable_path=os.environ.get("TD_CHROME"))
    p = browser.new_page(
        viewport={"width": 412, "height": 862}, is_mobile=True, has_touch=True
    )
    errors = []
    requests = []
    p.on("pageerror", lambda msg: errors.append(str(msg)))
    p.on("request", lambda req: requests.append(req.url))
    p.clock.install(time=datetime(2026, 12, 21, 5, 0, tzinfo=UTC))
    p.goto(Path("build/TurnDot-0.6.0-preview.html").resolve().as_uri())
    assert p.locator("#issue").is_hidden(), errors

    def snap(name):
        p.screenshot(path=f"build/{name}.png", full_page=True)

    def click(button):
        p.locator("#" + button).click()

    def etaview():
        return p.locator("#arrival").get_attribute("aria-pressed") == "true"

    def mode(n):
        p.locator("#mode button").nth(n).click()

    def screen():
        return p.locator("canvas").evaluate("(c)=>c.toDataURL()")

    def wait(n):
        p.clock.run_for(n)

    snap("pixel")
    first = screen()
    click("arrival")
    assert etaview() and first != screen()
    snap("pixel-eta")
    wait(6220)
    assert not etaview() and first == screen()
    click("face")
    assert etaview()
    click("turn")
    assert not etaview()
    click("step")
    assert first != screen()
    click("link")
    wait(11500)
    assert "Timeout" in p.locator("#state").text_content()
    before = screen()
    wait(800)
    assert before != screen() and p.locator("#arrival").is_disabled()
    snap("pixel-lost")
    click("link")
    assert before == screen()
    click("reroute")
    reroute = screen()
    wait(2200)
    assert screen() != reroute and screen() != before
    for i in range(3):
        mode(i)
        click("auto")
        wait(25000)
        assert p.locator("#auto").inner_text() == "Replay trip"
        click("auto")
        wait(400)
        click("auto")
        assert p.locator("#auto").inner_text() == "Run trip"
    for w, h in [(320, 640), (390, 780), (1366, 768)]:
        p.set_viewport_size({"width": w, "height": h})
        assert p.evaluate("document.body.scrollWidth<=window.innerWidth")
        snap("preview-" + str(w))
    assert not errors, errors
    assert len(requests) == 1 and requests[0].startswith("file://"), requests
    print(
        "Passed: local load, crown, tap, timeout, automatic return, reconnect, reroute, all routes, playback, widths"
    )
    browser.close()

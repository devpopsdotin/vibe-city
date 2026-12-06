"""Checks that every built page declares UTF-8 and that non-ASCII text survives a server that sends
`Content-Type: text/html` with no charset (python -m http.server does exactly that).

  python3 charset_check.py

Static part: each dist/*.html starts with <!doctype html>, has <meta charset="utf-8"> in its first
1024 bytes (where browsers look for it), and is valid UTF-8.
Browser part: both pages are served by http.server, document.characterSet must be UTF-8, the closing
card must show its arrows and middle dots, and no mojibake ("Ã", "â€", "Â") may appear in the page text.
"""
import pathlib
import re
import sys

from playwright.sync_api import sync_playwright

import shoot

DIST = pathlib.Path(__file__).resolve().parent.parent / "dist"
PAGES = ["vibe-city-standalone.html", "vibe-city.html", "index.html"]
MOJIBAKE = re.compile("Ã|â€|Â")
fails = 0


def ok(cond, msg):
    global fails
    print(("PASS " if cond else "FAIL ") + msg)
    fails += 0 if cond else 1


for name in PAGES:
    raw = (DIST / name).read_bytes()
    ok(raw[:15].lower() == b"<!doctype html>", f"{name} starts with <!doctype html>")
    ok(re.search(rb'<meta charset="utf-8">', raw[:1024], re.I) is not None, f"{name} declares <meta charset=\"utf-8\"> in its first 1024 bytes")
    try:
        raw.decode("utf-8")
        ok(True, f"{name} is valid UTF-8")
    except UnicodeDecodeError as e:
        ok(False, f"{name} is valid UTF-8 ({e})")

base = shoot.serve().rsplit("/", 1)[0]
with sync_playwright() as pw:
    b = shoot.launch(pw)
    for name in PAGES:
        page = b.new_context(viewport={"width": 1280, "height": 800}).new_page()
        logs = []
        shoot.route(page, logs)
        page.add_init_script("window.__vcTest = true;")
        resp = page.goto(f"{base}/{name}")
        ctype = resp.headers.get("content-type", "")
        page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
        ok(page.evaluate("document.characterSet") == "UTF-8", f"{name} decodes as UTF-8 (server sent '{ctype}')")
        page.evaluate("window.__vc.setP(window.__vc.stops().lot)")
        page.wait_for_function("document.querySelector('#sheet .actions a')", timeout=15000)
        card = page.locator("#sheet").inner_text()
        ok("↗" in card and "↑" in card, f"{name} closing card shows ↗ ↑")
        dl = page.evaluate("document.getElementById('dirList').textContent")
        ok("·" in dl and "ș" in dl, f"{name} Directory shows · ș")
        text = page.evaluate("document.body.innerText + document.title + document.getElementById('dirList').textContent")
        bad = MOJIBAKE.findall(text)
        ok(not bad, f"{name} has no mojibake in the page text" + (f" (found {bad[:5]})" if bad else ""))
        page.context.close()
    b.close()

print("ALL PASS (charset)" if not fails else f"{fails} FAILED (charset)")
sys.exit(1 if fails else 0)

"""Exercise the real interaction paths (no test shortcuts for scroll smoothing)."""
import json, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot import route, PAGE, frames
from playwright.sync_api import sync_playwright

OUT = pathlib.Path(sys.argv[1])
logs = []
def info(page): return page.evaluate("window.__vc.info()")
def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    page = b.new_context(viewport={"width": 700, "height": 560}).new_page()
    route(page, logs)
    page.goto(PAGE)
    page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
    # 1. rail travel to Agile State
    page.click('.rail button[data-travel="0.74"]')
    page.wait_for_function("Math.abs(window.__vc.info().p - 0.74) < 0.01", timeout=180000)
    ok(abs(info(page)["p"] - 0.74) < 0.01, f"rail travel reaches Agile State (p={info(page)['p']:.3f})")
    page.wait_for_timeout(600)
    ok(page.locator("#sheet h2 .g-txt").inner_text().strip().upper() == "AGILE STATE", "sheet shows the Agile State card")
    # 2. enter via the sheet button, then exit
    page.click('#sheet [data-enter="agilestate"]')
    page.wait_for_function("window.__vc.info().inside === 'agilestate'", timeout=180000)
    page.wait_for_timeout(500)
    ok(page.locator("#interior").is_visible(), "interior opens after the walk-in animation")
    ok(page.evaluate("document.documentElement.classList.contains('locked')"), "page scroll is locked inside")
    page.screenshot(path=str(OUT / "inside-agile.png"))
    page.click("#exitBtn")
    page.wait_for_function("window.__vc.info().ov === null", timeout=180000)
    ok(not page.evaluate("document.documentElement.classList.contains('locked')"), "exit unlocks scrolling")
    ok(page.locator("#interior").is_hidden() or not page.locator("#interior").is_visible(), "interior hidden after exit")
    # 3. directory: go to Sergiu Popa
    page.click("#dirBtn")
    ok(page.locator("#directory").is_visible(), "directory opens")
    page.click('#dirList [data-go="sergiu"]')
    page.wait_for_function("Math.abs(window.__vc.info().p - 0.87) < 0.01", timeout=180000)
    ok(page.locator("#directory").is_hidden(), "directory closes and the camera travels to Sergiu Popa")
    # 4. Enter key opens the active building; hop to DevPops from the profile screen; Escape exits
    page.wait_for_timeout(700)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.keyboard.press("Enter")
    page.wait_for_function("window.__vc.info().inside === 'sergiu'", timeout=180000)
    ok(True, "Enter key walks into Sergiu Popa")
    page.wait_for_timeout(600)
    page.click('[data-hop="devpops"]')
    page.wait_for_timeout(400)
    ok(info(page)["inside"] == "devpops" and abs(info(page)["p"] - 0.675) < 0.01, "profile link hops into DevPops")
    ok("DEVPOPS" in page.locator("#intName").inner_text().upper(), "interior title switched to DevPops")
    page.keyboard.press("Escape")
    page.wait_for_function("window.__vc.info().ov === null", timeout=180000)
    ok(info(page)["inside"] is None, "Escape walks back out")
    # 5. tap a building in 3D from the sky
    page.click('.rail button[data-travel="0"]')
    page.wait_for_function("window.__vc.info().p < 0.005", timeout=180000)
    page.wait_for_timeout(500)
    lab = page.locator('.plabel[data-travel="0.805"]')
    box = lab.bounding_box()
    ok(box is not None, "Knights Quest label visible from the sky")
    lab.click()
    page.wait_for_function("Math.abs(window.__vc.info().p - 0.805) < 0.01", timeout=180000)
    ok(True, "clicking a sky label lands at Knights Quest")
    # 6. showcase shop chip enters the shop (travels first)
    page.click('.rail button[data-travel="0.675"]')
    page.wait_for_function("Math.abs(window.__vc.info().p - 0.675) < 0.01", timeout=180000)
    page.wait_for_timeout(600)
    page.click('#sheet [data-enter="techstart"]')
    page.wait_for_function("window.__vc.info().inside === 'techstart'", timeout=180000)
    ok(True, "showcase chip walks into TechStart Solutions")
    page.screenshot(path=str(OUT / "inside-techstart.png"))
    b.close()
errs = [l for l in logs if "error" in l.lower()]
print("console errors:", len(errs)); [print("  ", e[:300]) for e in errs[:10]]

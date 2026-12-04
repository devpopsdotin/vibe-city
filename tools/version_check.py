"""Versioned film addresses: a changed film file gets a new address, unchanged ones keep theirs.

    python3 version_check.py

Builds the page (node build.js) on the current dist/film/, changes one byte-for-byte copy of one film file
(appends a byte to stills/00-sky-lo.webp), builds again, compares the FILM_V tables inlined into the two pages,
then puts the file back and builds a third time. Needs dist/film/ (tools/film_assets.py).
"""
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
FILM = DIST / "film"
TARGET = FILM / "stills" / "00-sky-lo.webp"
fails = []


def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def build():
    subprocess.run(["node", str(ROOT / "build.js")], check=True, capture_output=True)
    pages = {p: (DIST / p).read_text() for p in ("vibe-city-standalone.html", "index.html", "vibe-city.html")}
    tables = {p: json.loads(re.search(r"const FILM_V = (\{.*?\});", t).group(1)) for p, t in pages.items()}
    first = next(iter(tables.values()))
    ok(all(t == first for t in tables.values()), "every built page carries the same FILM_V table")
    return first


if not TARGET.exists():
    sys.exit("dist/film/ is missing: run tools/film_assets.py first")
orig = TARGET.read_bytes()
try:
    a = build()
    served = sorted(str(p.relative_to(FILM)) for p in FILM.rglob("*") if p.is_file() and p.name != "manifest.json" and p.suffix != ".samples")
    ok(sorted(a) == served, f"FILM_V covers every served film file ({len(a)} of {len(served)})")
    ok(all(re.fullmatch(r"[0-9a-f]{10}", v) for v in a.values()), "each address carries a 10-hex-digit content hash")
    ok(build() == a, "building again without changes keeps every address")
    TARGET.write_bytes(orig + b"\0")
    b = build()
    changed = sorted(k for k in a if a[k] != b.get(k))
    ok(changed == ["stills/00-sky-lo.webp"], f"after changing one file only its address changes ({changed})")
finally:
    TARGET.write_bytes(orig)
    c = build()
ok(c == a, "putting the file back restores its old address")
print("ALL PASS (version)" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)

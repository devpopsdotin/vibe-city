"""The small pixel tram on the Easter egg marker and the Directory entry, cut from the game's own sprite.

    python3 egg_icon.py            (needs Pillow; reads src/egg/px/side-sprites.png, writes src/img/tram-icon.png)

The game's tram (180x68, the "tram" frame in side-sprites.json) downscaled by 4 with a box filter, alpha
thresholded at 45% so there is no halo, and saved as a palette PNG. build.js inlines it into the page as a
data: URI, so the marker shows the game's art without fetching anything from egg/ before the visitor boards.
Deterministic: re-running it gives the same file. Re-run it after tools/egg_pixel.py changes the sprites.
"""
import json, pathlib
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
PX = ROOT / "src" / "egg" / "px"
OUT = ROOT / "src" / "img" / "tram-icon.png"
K = 4

x, y, w, h = json.loads((PX / "side-sprites.json").read_text())["tram"][0][:4]
tram = Image.open(PX / "side-sprites.png").convert("RGBA").crop((x, y, x + w, y + h))
small = tram.resize((w // K, h // K), Image.BOX)
px = small.load()
for j in range(small.height):
    for i in range(small.width):
        r, g, b, a = px[i, j]
        px[i, j] = (r, g, b, 255) if a > 115 else (0, 0, 0, 0)
OUT.parent.mkdir(parents=True, exist_ok=True)
small.quantize(colors=48, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(OUT, optimize=True)
print(OUT.relative_to(ROOT), small.size, OUT.stat().st_size, "bytes")

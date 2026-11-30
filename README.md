# Vibe City

A scroll-driven anime-cyberpunk city. You start above Bucharest, scroll down to Bulevardul Vibe, and walk
into buildings. Every landmark is one of your apps.

There are two renderers behind the same HUD (altimeter, stops bar, labels, directory, interiors, sound):

| URL | Renderer |
|---|---|
| `vibe-city-standalone.html` | **AI footage player** (default): scroll scrubs the AI clips and keyframes in `ai/` |
| `…?mode=stills` | the same ride with the keyframe stills only (also what reduced motion gets) |
| `…?mode=3d` | the real-time Three.js city (three.min.js r128 is loaded from cdnjs only in this mode) |

Without WebGL, `?mode=3d` falls back to the footage player, which only needs a 2D canvas. If even that fails,
the HUD shows the directory as a plain list.

## Run it locally

```
python3 -m venv tools/.venv
tools/.venv/bin/pip install imageio-ffmpeg playwright     # ffmpeg binary + test browser
tools/.venv/bin/python tools/film_assets.py              # ai/ → dist/film/ (≈15 s)
node build.js                                            # src/ → dist/*.html
python3 -m http.server -d dist 8000                      # then open http://localhost:8000/vibe-city-standalone.html
```

Serve over HTTP: from `file://` the clips can't be fetched into memory (the player falls back to streaming
them, which seeks worse) and the manifest can't be read.

## Build

- `dist/vibe-city-standalone.html`: the full page to host (static, one file) next to `dist/film/`.
- `dist/vibe-city.html`: the same page without `<html>/<head>/<body>`, for a Claude artifact. Footage is
  loaded from `FILM.assets` (`film/`, relative to the page); point it at an absolute URL to host the media elsewhere.
- `src/js/*.js` run at load; `src/js/3d/*.js` are wrapped in `bootCity3D()` (see `build.js`).

## AI footage player

`src/js/10-film.js`, configured by `FILM` in `src/js/01-config.js`. The ride is a chain of stops (sky, smog,
street, DevPops, Agile State, Knights Quest, Sergiu Popa, the reserved lot). Each stop has a hold, where the
page dwells on that stop's keyframe still and the building card, door marker and scanner show. Between two
stops runs a segment: a clip, scrubbed frame by frame, or, while no clip exists yet, a crossfade from one still
to the next with a slow push-in. The scroll page height, the stops bar, the building ranges and every stop's
scroll position (`STOPS[].p`, `PLACES[].stop/range`) are derived from that list at boot, so deep links
(`#devpops`, `#knights`, `#artisan-crafts`, ...) and the rail follow the timeline automatically.

### Drop in a new clip

1. Save it as `ai/clips/d-devpops-to-agilestate.mp4` (starts on keyframe 03, ends on keyframe 04).
2. `tools/.venv/bin/python tools/film_assets.py`
3. In `FILM.segments`, give the DevPops → Agile State entry `clip: 'd-devpops-to-agilestate'` (and a `len`
   of about 1.5 screens, like the other clips). No code changes.

If a clip file is missing or fails to load, that segment silently uses the stills crossfade instead.

### Why all-intra H.264 (and not plain video seeking or an image sequence)

The source clips are single-GOP H.264: one keyframe at frame 0, then 240 predicted frames. Seeking to frame
*n* means decoding every frame before it, which is why `<video>.currentTime` scrubbing stutters, worst when
scrolling backwards. Measured on one 10 s clip (854x480, 241 frames), M-series Mac, seek → `seeked` → drawn
on a canvas, median / p90 / max ms:

| Variant | Size | Chrome random seek | WebKit random seek | WebKit backward scrub |
|---|---|---|---|---|
| source mp4 (1 GOP) | 4.8 MB | 0.1 / 3 / **474** | **22 / 40 / 55** | **22 / 37 / 44** |
| H.264, GOP 6 | 5.1 MB | 0.1 / 1.3 / 4 | 2 / 3 / 3 | 2 / 3 / 3 |
| **H.264 all-intra, CRF 23** | 6.7 MB | 0.1 / 0.9 / 6 | 2 / 2 / 3 | 1 / 2 / 2 |
| WebP sequence q70 | 11.5 MB | decode 3.5 / 4.2 / 8 | decode 4 / 5 / 24 | |
| JPEG sequence q5 | 15.8 MB | decode 1.2 / 1.5 / 12 | decode 2 / 2 / 5 | |

All-intra makes every frame independently decodable, so every seek costs one frame decode, in both
directions, and phones (3-5x slower decoders than this Mac) stay well inside a frame budget. It is smaller than
either image sequence, needs one hardware decoder instead of hundreds of decoded bitmaps in memory (an image
sequence of 723 frames at 854x480 is ~1.2 GB as decoded bitmaps; iOS evicts them and re-decodes, which hitches),
and it is one HTTP request per clip. GOP 6 is 25% smaller but each backward seek can decode up to 6 frames.

How it is played (`10-film.js`):

- Each clip is fetched whole into a blob URL first (a progress bar runs at the top). Seeks on iOS Safari
  over the network stall; from a blob they are local. Muted, `playsinline`, played once then paused, which
  some iOS versions need before frames can be painted into a canvas.
- One seek in flight per clip; new scroll targets only move the target frame, so fast scrolling never queues
  stale seeks. Seeks land mid-frame (`(n + 0.5) / fps`) so rounding never picks the neighbour.
- Scroll is damped before it maps to a frame, the canvas is only redrawn when the frame or playhead changes,
  and a clip's first and last few frames blend into the sharp stills of its stops.
- Load order: every low-res still (~0.1 MB each) first so the page paints at once, then high-res stills and
  clips, always the one closest to where the reader is. Until a clip is ready, its segment shows the stills
  crossfade.
- On tall screens the picture fills the top 78% (the HUD sheet covers the rest) with a wet-street reflection
  below; `focus` per stop chooses which part of the 16:9 frame stays in view.

### Asset sizes (`tools/film_assets.py`, output in `dist/film/`, not in git)

| Asset | Size |
|---|---|
| 3 clips, all-intra CRF 23, 854x480, 241 frames each | 6.8 + 7.0 + 6.8 = 20.6 MB (sources: 13.1 MB) |
| 8 stills, WebP 1920x1086 q80 | 0.5–0.7 MB each, 4.7 MB |
| 8 stills, WebP 960x543 q70 (first paint) | ~0.1 MB each, 0.9 MB |
| total | 26.3 MB |

`--crf 26` brings the clips to ~15 MB (SSIM 0.93 vs 0.95). Each new 10 s clip adds about 7 MB.

## Three.js city (`?mode=3d`)

The look is anime cyberpunk: cel-shaded walls with ink outlines (3d/04-shaders.js, BUILD_FS), a colour haze,
and a post-processing pass with bloom, chromatic aberration, screentone and glitch (3d/08b-post.js).
Tune the palette in 3d/09-main.js (the U object: haze colours, pink key light, cyan fill light).
Street screens cycle through ADS in 01-config.js; add an entry to advertise a new app.

## Add a building

1. `src/js/01-config.js`: add an entry to `PLACES` (id, name, domain, url, door, label, hit, stop, range),
   a stop to `STOPS`, and two rows to `KEYS` so the 3D camera dwells in front of it.
2. Footage: a keyframe in `ai/keyframes/`, a stop in `FILM.stops` (still, door, scan, focus), a segment
   into it in `FILM.segments`, and a sky label position in `FILM.labels`.
3. 3D: give it a body in `buildLandmarks()` (`src/js/3d/05-world.js`) with `boxX`, `edges`, `sign`, `beam`.
4. `src/js/07-interior.js`: optional animated preview in `makeAttract()`.

## Run the apps inside the buildings

Set `LIVE_EMBED = true` in `src/js/01-config.js` once the city runs on its own domain. Each app must allow
being framed by the city:

```
Content-Security-Policy: frame-ancestors 'self' https://<city-domain>
```

and must not send `X-Frame-Options: DENY` or `SAMEORIGIN`. Apps that keep a login session need their
cookies set with `SameSite=None; Secure`, or the session won't survive inside the frame.

## Test

```
cd tools && npm install --no-save three@0.128.0 @fontsource/teko @fontsource/chakra-petch @fontsource/jetbrains-mono @fontsource/tilt-neon @fontsource/oxanium @fontsource/dela-gothic-one
.venv/bin/playwright install chromium
.venv/bin/python shoot.py out/phone 412x915 2 --interior devpops   # every stop + every segment midpoint
.venv/bin/python shoot.py out/desk 1440x900 1
.venv/bin/python shoot.py out/3d 412x915 1 --mode 3d
.venv/bin/python functional.py out/                # footage player: travel, enter/exit, directory, hops,
                                                   # door marker, scrubbing, deep links, fallbacks
.venv/bin/python functional.py out/ --mode 3d      # the same paths in the Three.js city
.venv/bin/python functional.py out/ --mode stills
.venv/bin/playwright install webkit && .venv/bin/python webkit_check.py out/webkit   # scrub in Safari's engine
```

Both scripts serve `dist/` on a local port themselves. `window.__vc.settle()` resolves once the frame for
the current scroll position is decoded and drawn, so screenshots never catch a half-loaded frame.

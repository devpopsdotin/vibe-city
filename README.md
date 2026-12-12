# Vibe City

A scroll-driven anime-cyberpunk city. You start above Bucharest, scroll down to Bulevardul Vibe, and walk
into buildings. Every landmark is one of your apps.

Served at **https://vibecity.run** (Cloudflare Workers static assets, see [Hosting](#hosting)).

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
tools/.venv/bin/python tools/film_assets.py              # ai/ → dist/film/ (clips, stills, audio)
node build.js                                            # src/ → dist/*.html
python3 -m http.server -d dist 8000                      # then open http://localhost:8000/vibe-city-standalone.html
```

Serve over HTTP: from `file://` the clips can't be fetched into memory (the player falls back to streaming
them, which seeks worse) and the manifest can't be read.

## Name, address, owner and copy

The site's name and address are written once, in `SITE` (`src/js/01-config.js`): `SITE.name` ("Vibe City"),
`SITE.url` (`https://vibecity.run`, no trailing slash), `SITE.description` and `SITE.image` (the share card,
relative to the site root). `build.js` copies them (and `SITE.owner`) into the static page through
`{{SITE}}` / `{{OWNER}}` / `{{DESC}}` / `{{URL}}` / `{{IMAGE}}` placeholders in `src/shell.html`: `<title>`,
meta description, canonical link, Open Graph and Twitter card tags, wordmark, boot screen, noscript, and the
scripts read `SITE` at runtime. Renaming the city or
moving it to another domain is that one place plus `node build.js`; `tools/site_check.py` then confirms that no
built page names another address.

`SITE.contact` holds the links on the closing card (the last stop) and in the directory footer. Each building's
card copy is in `PLACES`: `kicker` (the small label on the card's tab), `tagline` (the one-line pitch), `chips`,
and an optional `status` (e.g. Knights Quest's "Being rebuilt · back soon"). The primary action on every card
opens the live site; "Step inside" opens the in-city preview.

## Build

- `dist/vibe-city-standalone.html`: the full page to host (static, one file) next to `dist/film/`.
- `dist/index.html`: the same page, so `SITE.url` serves it at `/`. `dist/404.html`: not-found page. `dist/_headers`: Cloudflare response headers.
- `dist/film/share.jpg`: the 1200x630 share card (`og:image`, `twitter:image`), cut from `ai/keyframes/00-sky.png`
  by `tools/film_assets.py`.
- `dist/vibe-city.html`: the same page without `<html>/<head>/<body>`, for a Claude artifact. Footage is
  loaded from `FILM.assets` (`film/`, relative to the page); point it at an absolute URL to host the media elsewhere.
- `src/js/*.js` run at load; `src/js/3d/*.js` are wrapped in `bootCity3D()` (see `build.js`).

## AI footage player

`src/js/10-film.js`, configured by `FILM` in `src/js/01-config.js`. The ride is a chain of stops (sky, smog,
street, DevPops, Agile State, Knights Quest, Sergiu Popa, the reserved lot). Each stop has a hold, where the
page dwells on that stop's keyframe still and the building card, door marker and scanner show. Between two
stops runs a segment: a clip, scrubbed frame by frame, or, if its clip is missing, a crossfade from one still
to the next with a slow push-in. The scroll page height, the stops bar, the building ranges and every stop's
scroll position (`STOPS[].p`, `PLACES[].stop/range`) are derived from that list at boot, so deep links
(`#devpops`, `#knights`, `#artisan-crafts`, ...) and the rail follow the timeline automatically.

### Drop in a new clip

All seven segments (sky → … → reserved lot) now have clips (a–g). To replace one, or to add a stop:

1. Save the clip as `ai/clips/<name>.mp4` (starts on keyframe N, ends on keyframe N+1).
2. `tools/.venv/bin/python tools/film_assets.py`
3. In `FILM.segments`, set `clip: '<name>'` on that segment, with a `len` of about 1.5 screens per 10 s.
   No code changes.

If a clip does not start or end on its keyframe, `trim: [inSec, outSec]` plays only that window of it and
`blend: [start, end]` (fraction of the segment, default 0.035) sets how long it crossfades with the stops'
stills. Of the current clips (footage v1, see `ai/README.md`), d starts at 5.5 s (past a misspelled sign) and
g at 1.5 s, each with a longer crossfade in from the still.

`noReverse` (in `FILM`) lists clips that must never play backwards: clips b and c show a train and a tram,
which would drive backwards when the visitor scrolls back up toward the clouds. Moving up through those
segments, the player crossfades (over 0.35 s) from the clip to the stills dissolve it uses when a clip is
missing (the two stills crossing over in the middle 40% of the segment), and back to the clip as soon as the
visitor scrolls down again. The direction is the scroll's, settled after 4 px, and kept while resting.
`noReverse: []` brings back plain reverse scrubbing.

`portraitPan: [t0, peak, t1, du]` on a segment shifts the crop of portrait screens by `du` (in u) between `t0`
and `t1` and back, for something that passes on one side of the 16:9 clip: on a phone, clip c follows the
tram as it passes on the right. Both ends of the segment keep the stills' framing.

If a clip file is missing or fails to load, that segment silently uses a crossfade with a slow push-in
between the two stills instead.

### Why all-intra H.264 (and not plain video seeking or an image sequence)

The source clips are single-GOP H.264: one keyframe at frame 0, then 240 predicted frames. Seeking to frame
*n* means decoding every frame before it, which is why `<video>.currentTime` scrubbing stutters, worst when
scrolling backwards. Measured on one 10 s clip (the first, 854x480 footage; 241 frames), M-series Mac, seek → `seeked` → drawn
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
- The picture is never drawn straight from the `<video>`: while a seek is in flight, Firefox-engine browsers
  (Firefox, Zen) paint nothing for a video element (readyState 1), so every frame drawn mid-scrub showed the
  dark fill, many black flashes per ride. Each frame is copied into one shared canvas the moment its seek lands
  (`seeked`), and the segment draws that copy, so the screen keeps the last decoded frame until the next one
  arrives (before a clip's first frame has landed, the nearer stop's still). One canvas at the clips' size
  (1280x720, 3.7 MB) serves every clip. `tools/motion_check.py` rides the page in motion in all three engines.
- Scroll is damped before it maps to a frame, the canvas is only redrawn when the frame or playhead changes,
  and a clip's first and last few frames blend into the sharp stills of its stops.
- Load order: every low-res still (~0.1 MB each) first so the page paints at once, then the footage, nearest
  first, one clip at a time, the high-res stills filling the other slots. On a touch screen (`pointer: coarse`:
  phones, tablets) footage loads as you go: the clip the visitor is in and the next two in the direction they
  ride (with the idle loops of the stops on the way). A visitor who never scrolls stops after the first two
  clips; fetched clips stay in memory, so riding back fetches nothing again. A desktop fetches every clip, as
  before (measured on a 30 Mbps line, loading as you go made a visitor who waits and then rides briskly meet
  stills crossfades that loading everything avoids). Until a clip is ready, its segment shows the stills
  crossfade. `?load=all` / `?load=go` force one or the other (the checks use them).
- On tall screens the picture fills the top 78% (the HUD sheet covers the rest) with a wet-street reflection
  below; `focus` per stop chooses which part of the 16:9 frame stays in view.
- WebKit (Safari's engine) reports the first seek after a clip's play-and-pause as done but keeps painting the
  old frame, so the first frame wanted in a clip showed its opening picture (a jump or a deep link straight into
  the middle of a clip): `loadClip` takes that one seek itself, before any frame is wanted.

### On phones

- **Address bar.** The stage and the scroll mapping are measured against the large viewport (`100lvh`, or
  `100vh`, which phones measure the same way; on a desktop both are the window), so the picture neither moves,
  zooms nor jumps frames while a phone's address bar slides in and out. The canvas always matches the window, so
  it is never stretched.
- **Turning the phone** (or resizing the window) changes the page's height in vh; the player puts the visitor
  back on the same frame (before, turning a phone mid-ride landed on another stop).
- **Phone clips.** A portrait phone sees only a strip of each 16:9 clip (at 412x915 about 30% of its width), so
  phones get a second set, `film/phone/`, cut to that strip by `tools/film_assets.py`: the same pixels at the
  same resolution and encoding (no quality drop on a 3x screen), 39 MB for the 7 clips and 2 idle loops instead
  of 99 MB. Each scrubbed clip's strip follows its segment's focus and `portraitPan` frame by frame, as wide as
  the widest phone needs (stage width / height up to `PHONE_AMAX` 0.75: 360x640 is 0.72) plus 1% of the frame
  on each side; frames outside a segment's `trim` are left out. The manifest records where each frame's strip
  sat, and the player draws it there, so the picture is the full clip's (`phone_check` compares the two at every
  stop and at a quarter, half and three quarters of every segment). Tablets (768x1024 is 0.96), landscape and
  desktop get the full clips. Turning a phone to landscape mid-ride shows the stills crossfade in that segment
  until its full clip is in, at the same scroll position; turning back uses the phone clip again at once.
  `?clips=full` keeps the full clips on any screen. A change to a segment's focus, pan or trim in `FILM`
  re-cuts its phone clip on the next `film_assets.py` run.
- **Data Saver.** With `navigator.connection.saveData` (Chrome's Data Saver / Lite mode) or
  `prefers-reduced-data`, the ride uses the stills, as with reduced motion but with the push-in: about 5 MB
  instead of about 105 MB, no clips and no idle loops.
- **Thumbs.** On touch screens (`pointer: coarse`) every control is a 44x44 px target without growing on
  screen: controls that draw their own shape (clip-path) move it to a pseudo-element and become the taller tap
  area, pulled back by negative margins; the others get an invisible `::after` around them; wrapped rows get
  the room their targets need. Night Line's buttons are 44 px tall. Pulling down at the top of the page no
  longer reloads it (`overscroll-behavior-y: none`).
- **Settling on a stop.** On a touch screen, when a swipe or flick comes to rest within `FILM.settle.range`
  screen heights of a stop (0.4), the ride travels on to that stop, eased (0.3 to 0.65 s), forwards or back,
  whichever stop is nearer, like a photo carousel. Further from every stop the page stays where it came to rest.
  It is scripted in the player (`settleStep` in `10-film.js`), not CSS scroll snap: snap would also catch the
  wheel, trackpad, keyboard and scrollbar, has no range, and fights the player's own travel (rail taps, deep
  links). It never fights the thumb: only a finger that moved arms it (a tap, or a finger put down to stop the
  momentum and lifted again, means "stop here"); it waits until no finger is down and the page has been still
  for 160 ms (the momentum is over); the next touch cancels it at once. It does not run inside a building, with
  the Directory open, while the tram is boarding or right after a rotation. The way there is the normal scrub
  (going up through clips b and c, the stills dissolve), and the idle loops start after it as after any stop.
  With reduced motion nothing settles: an unasked jump would be a sudden change of picture, and the rail is
  one tap. `settle: null` switches it off.
- **Compact card on short screens.** When the tallest stop card would leave too little of the picture
  (portrait: under 60% of it above the card, as on 360x640; landscape: under a quarter of the screen above it,
  as on 844x390), `06-hud.js` (`fitCards`) sets `html.compact-card`, which drops the chips, the "Across the
  street" shops and the closing card's last row from the cards. Nothing is lost: the Directory then shows
  each building's chips under it (its shops are always listed there), and the closing card's "Fly back up" and
  "All buildings" are the rail's Sky and the Directory button. 390x844, 412x915 and larger keep the
  full card. It is measured from the cards themselves, so a longer card text moves the switch with it.
- Desktop (`pointer: fine`, a window that does not change size) renders exactly as before.
- `tools/phone_check.py` checks all of this at 360x640, 390x844, 412x915 and 844x390 in Chromium (mobile
  emulation) and WebKit (iPhone profile), including the settle (Chromium only: its CDP touch input drives real
  scrolling), the building showing past every card and the stop rail clear of an iPhone's home bar.

### Asset sizes (`tools/film_assets.py`, output in `dist/film/`, not in git; audio: see Sound)

| Asset | Size |
|---|---|
| 7 clips, all-intra CRF 23, 1280x720, 241 frames each | 12.9–13.9 MB each, 95.0 MB (sources: 69.4 MB, upscaled from 854x480) |
| sky idle loop, H.264 GOP 2 s CRF 23, 1280x720, 9.3 s | 2.0 MB |
| street idle loop (the tram and the viaduct train), H.264 GOP 8 s CRF 23, 1280x720, 15.5 s | 1.8 MB |
| 8 stills, WebP 1920x1086 q80 | 0.5–0.6 MB each, 4.1 MB |
| 8 stills, WebP 960x543 q70 (first paint) | ~0.1 MB each, 0.9 MB |
| total | 104.5 MB |
| phone set (`film/phone/`): 7 clips cut to 544x720, 5.1–6.2 MB each (d 2.9 MB: only the frames after its trim), 37.1 MB; both idle loops 1.0 + 0.7 MB | 38.9 MB |

Each segment shows the stills crossfade until its clip is in, so the page is usable long before everything has
arrived. A phone that rides the whole way fetches about 45 MB (phone clips, idle loops, stills), and one that
never scrolls about 20 MB; a desktop about 105 MB.
`--crf 26` cuts the clips by about a quarter (SSIM 0.93 vs 0.95). Each new 10 s 720p clip adds about 12 MB.

## Sound

Recorded rain and music (`ai/audio/`), mixed with Web Audio in `src/js/08-audio.js`. Both renderers drive
it with `Sound.set(altitude, insideId, time, nearId)` every frame.

- **Off until the visitor turns it on** (the speaker button). The choice is kept in `localStorage`
  (`vc-sound`); a remembered "on" starts at the first tap, click or key press, because browsers (iOS Safari
  above all) only start audio inside a user gesture. The tap resumes the AudioContext and plays one silent
  sample (iOS unlock) and sets `navigator.audioSession.type = 'playback'` where supported, so it plays with
  the ring switch on silent once asked for.
- **Nothing is downloaded before that.** Turning sound on fetches the sky bed, rain-street and music-street;
  a building's track is fetched when its stop is the active one (approached) or it is entered; rain-indoor
  when any building is near. Decoded building music that has been silent for 30 s is released.
- **Outside:** a quiet wind bed in the sky (full above 300 m, silent below 30 m, so it is gone well before
  the street at 1.7 m) while rain-street comes in from 500 m down to 15 m (log altitude), with music-street
  low underneath (the reserved lot plays its own track instead).
- **Sky bed:** `wind-sky-b` (deep smooth wind inside a cloud), band-limited (80 Hz – 4.5 kHz), mastered
  at -30 LUFS (4 dB under the rain) and played at 0.6. The first sky bed (rain-sky) was dropped: it had
  sustained tones at 230–590 Hz (voice pitch) that read as people talking.
- **Inside:** a 1.5 s crossfade to the building's track plus quiet rain-indoor; leaving fades back.
- Every change is an equal-power fade (sin curve) applied with `setTargetAtTime`, so there are no hard
  cuts. Master volume 0.5 into a soft limiter (DynamicsCompressor, -6 dB threshold) that normal levels
  never reach. Sound pauses (`ctx.suspend()`) while the tab is hidden.
- Relative levels are in `LEVEL` in `08-audio.js` (music-street 0.3, building 0.7, rain-indoor 0.42).

Pipeline (`film_assets.py`, audio step):

1. Music: cut fade-outs and quiet intros (keep where the 0.5 s RMS is within 6 dB of the median). Rain: whole file.
2. Sky bed only: high-pass 80 Hz and low-pass 4.5 kHz (12 dB/oct) (`AUDIO_FILTER`).
3. Two-pass EBU R128 `loudnorm` (linear): music -20 LUFS, rain -26 LUFS (so a bed sits under the music), sky wind -30 LUFS.
4. Seamless loop: the last 5 s (music) / 3 s (rain) crossfade into the first ones, equal power.
5. AAC .m4a (112k music, 64k rain and wind) and an .mp3 fallback. Both formats add encoder delay and end padding
   that not every decoder trims, which clicks at the loop point; so each file holds the loop plus its first
   0.5 s again, and the player finds the exact loop by matching that repeat (`loopStart`/`loopEnd`).
   The manifest's `join` column checks it: the jump at the loop point relative to the track's 99th-percentile
   sample step (≤ 1 means smoother than the audio itself; all are 0.0–0.44).

| Asset | Loop | Loudness | m4a | mp3 |
|---|---|---|---|---|
| music-devpops | 83.0 s | -20.0 LUFS | 1.20 MB | 1.17 MB |
| music-agilestate | 85.9 s | -20.0 LUFS | 1.24 MB | 1.21 MB |
| music-knightsquest | 85.9 s | -20.4 LUFS | 1.23 MB | 1.21 MB |
| music-sergiupopa | 80.0 s | -19.9 LUFS | 1.15 MB | 1.13 MB |
| music-nextapp | 54.4 s | -19.9 LUFS | 0.79 MB | 0.77 MB |
| music-street | 85.9 s | -20.1 LUFS | 1.23 MB | 1.21 MB |
| rain-street / rain-indoor | 26.9 s | -26 LUFS | 0.23 MB each | 0.22 MB each |
| wind-sky-b | 26.9 s | -30 LUFS | 0.23 MB | 0.22 MB |
| total | | | 7.5 MB | 7.4 MB |

A visitor who turns sound on and rides to the end downloads about 7.5 MB (m4a); turning it on at the sky
costs 1.7 MB (the sky bed, the street rain and the street music).

## Living sky and weather

**Idle loops.** A stop can have `idle: { clip, after, fadeIn, fadeOut }` in `FILM.stops` (01-config.js).
Once the scroll has rested on that stop for `after` seconds (no scroll, wheel, touch or key, no travel, not
walking in), the player plays the loop (`ai/clips/idle-*.mp4`, a plain muted, inline, looping `<video>`)
and crossfades it in over the still in `fadeIn` s; the first scroll fades it back out in `fadeOut` s. The
sky stop has one (`idle-sky-loop`: traffic, rain, drifting smog, flickering screens, camera locked off). The
street has `idle-street-loop`, made in code from the street still (see [Street tram loop](#street-tram-loop)). A loop always
plays forward and resumes where it paused. `film_assets.py` encodes idle clips with a normal 2 s GOP (they are
played, not scrubbed; the street loop 8 s, `LOOP_GOP`, since a loop is never seeked) and makes the loop seamless by dissolving its last 0.75 s into its first (`LOOP_XF` sets
another length per loop). The sky loop is a separate render of keyframe 00,
so it is not pixel-identical to the still (≈1.5% vertical offset and small detail differences); the 1.2 s
dissolve covers that. Not loaded under reduced motion or in `?mode=stills`.

### Street tram loop

`ai/clips/idle-street-loop.mp4` (16 s, 1280x720, 24 fps; 1.8 MB as served) is rendered frame by frame by `tools/street_tram.py`
from the street still, with no video model and nothing paid. The tram standing under the viaduct pulls out,
comes down the rails toward the camera and passes close on the right; meanwhile the next one appears far down
the boulevard and stops where the first stood, so the loop starts and ends on exactly the still and the tram
only ever drives forwards. Up on the viaduct, the standing train pulls out to the left once the tram has
passed, and the next one comes out from behind the tree on the right and stops where it stood.

- **Clean plate:** the standing tram, its pantograph and its headlight reflections are removed from the still
  by a perspective clone: the boulevard beside it, scaled about the vanishing point and repeated inward, so the
  rails, lamps, trees and catenary poles carry on into the distance.
- **Far away** (more than ~50 m) the tram is the still's own tram, lifted off with a matte (the difference with
  the plate), scaled along the rails, with its painted headlight streaks on the road moving with it.
- **Close** it is a textured box driven along the painted rails by a pinhole camera fitted to the still
  (vanishing point (737, 474), eye height 1.67 m from the rail gauge, the standing tram at 67 m). Its front is
  the still's tram front upscaled x4 with Real-ESRGAN (`ai/street-tram/tram-front-x4.png`, free and local),
  its side is drawn in code in the still's palette and line style (two cars, doors, lit windows with
  passengers, bogies on the rails). It casts a blurred body reflection on the wet road, headlight glow,
  street lights gliding along its glossy side, and motion blur when close.
- **Headlights on the road** are drawn after the still's own painted streaks (warm core, orange halo, from the
  road under each light toward the viewer, cut by the road's seams and breaking into specks lower down, tinted
  by the road), longer as the tram comes closer, and hand over to the painted ones while the tram stands.
  `--reflect none` renders without them, `--reflect old` with the first version's streaks and light pool.
- **The viaduct train:** the two cars are lifted off the still; the railing, catenary poles and wires, trees
  and lamps in front of them are found in the still and drawn back over the moving train, and what the train
  hid is cloned along the bridge (the low city) and a storey down (the facade behind the second car).
- **Living details**, all periodic in the loop: rain streaks (brighter in the headlights), ripples where drops
  hit the road, the painted steam plumes drifting, two signs that buzz and dim.
- The marker's track (`TRAM` in `src/js/12-egg.js`) is printed by the same script.

Redo it: `tools/.venv/bin/pip install numpy opencv-contrib-python-headless imageio-ffmpeg`, then
`tools/.venv/bin/python tools/street_tram.py --sheet sheet.jpg` (about 11 minutes on an M2), then
`tools/film_assets.py`. `--only 6.5 9` renders single frames to look at.

**Rain and drops** (`src/js/09-fx.js`, a WebGL canvas `#weather` over the footage, under the vignette):

- Rain: 520 thin diagonal streaks in three depths (near ones longer, faster and brighter), each a bright
  head fading into its tail, which reads as motion blur. All of them in the cloud, about 30% at street level.
- Drops on the glass: they land, sit, grow, merge when they touch (areas add up), slide down once heavy,
  stick for a moment, and leave a trail of small beads. Each drop is a point sprite that samples a low-res
  copy of the frame (⅓–¼ size, refreshed at most 30 times a second when the frame changes) flipped and
  shrunk like a real lens drop, with a dark rim, a caustic and a highlight.
- Most drops in the cloud and while descending, few at street level, none inside a building (they evaporate
  on the walk-in, and the rain stops).
- Phones: at most 42 drops (desktop 80), the layer at 2x at most (not 3x) and never above 1.6 MP.
- Off under `prefers-reduced-motion`, without WebGL, and with `?fx=off` (to compare). The 3D city never
  creates this context.

Frame times, WebKit at 412x915 @3x on an M-series Mac (`webkit_check.py`; a phone GPU is slower):
median 17 ms (60 fps), p95 17–18 ms, max 26 ms with rain and drops, the same as `?fx=off`.

![phone: cloud, descent, street](docs/screens/fx-phone.jpg)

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

Set `LIVE_EMBED = true` in `src/js/01-config.js` once the city runs on its own domain (`SITE.url`). Each app
must allow being framed by the city:

```
Content-Security-Policy: frame-ancestors 'self' https://vibecity.run
```

and must not send `X-Frame-Options: DENY` or `SAMEORIGIN`. Apps that keep a login session need their
cookies set with `SameSite=None; Secure`, or the session won't survive inside the frame.

## Weather where you are

The city shows the visitor's own weather, made in code over the same footage: a visitor in a storm sees heavier,
slanted rain, splashes on the street and lightning far off in the sky; in fog, a drifting haze; in snow, falling
flakes; in clear weather, no added rain. It is the same anime night either way.

**Where and what** (`worker/index.js`). `GET /api/weather` is the one path that runs Worker code
(`assets.run_worker_first: ["/api/weather"]` in `wrangler.jsonc`); every other address is served from `dist/` by
the static assets as before, without invoking the script. It reads the approximate location Cloudflare attaches to
each request (`request.cf`: latitude, longitude, city; from the IP address, about city level): no browser
geolocation prompt. The coordinates are rounded to 0.1° (about 11 km) before they are used at all, as the cache key
and in the upstream query; nothing is stored or logged (`observability` is off in `wrangler.jsonc`, the Worker
writes no log lines, and only the visitor's own answer carries their city name). It asks
[Open-Meteo](https://open-meteo.com/)'s forecast API (free, no key: current weather code, precipitation, rain,
showers, snowfall, cloud cover, wind speed, gusts and direction, `is_day`, sunrise and sunset), with a 3 s timeout
(a failure is answered `200 {"error": …}`, not a 5xx, so it leaves no failed request in the browser's console),
and keeps the answer per rounded location for 15 minutes in the Cache API (on the custom domain; `workers.dev`
previews have no Cache API, so every preview visit asks Open-Meteo). The browser keeps its own answer 10 minutes
(`private, max-age=600`).

**Open-Meteo's terms** (open-meteo.com/en/terms, read 2026-12-06): the free API is for non-commercial use, under
10,000 calls a day, 5,000 an hour and 600 a minute; Cloudflare Workers are rate-limited per Cloudflare account, not
per shared IP. The data is CC BY 4.0: the Directory credits Open-Meteo whenever live weather is on screen.
Their examples of commercial use include "commercial products or promotional activities"; a personal portfolio
with no ads or subscriptions reads as non-commercial, but the city does advertise paid work (DevPops), so whether
it counts is the owner's call. With the 15-minute cache, the calls are at most one per rounded location per
15 minutes, far under the limits. Their API plans are the fix if it ever needs one; `WEATHER.on = false` turns it
off at once.

**States** (`src/js/04-weather.js`, `classify`): WMO weather codes to sky (clear, partly cloudy, overcast, fog) and
precipitation (drizzle, rain, heavy rain, thunderstorm, snow); 2 mm or more in 15 minutes is heavy whatever the
code says. Wind: calm under 12 km/h, breezy under 29, strong from 29 (or gusts from 50); its direction sets which
way the rain slants. Day or night from `is_day`.

**The look.** Each state is a set of numbers (`lookOf`) that three places read every frame; today's look
(`Weather.TODAY`, no weather) is the page as it always was, and the visitor's weather fades in from it over 2.5 s
after the first picture:

| | made in code |
|---|---|
| rain (`09-fx.js`) | the existing streaks and drops; drizzle: fewer, shorter, slower, fainter, a fine mist, few small drops; heavy and storm: up to 1,200 streaks (680 more than today), longer, faster, brighter, 2.4x the drops on the glass, splashes (70 points: a crown and a flat ring) on the road at street level, a rain haze |
| wind | the rain's slant (calm 0.05, breezy 0.16 = today, strong 0.36), gusts that make the slant breathe, faster drifting clouds, snow drifting sideways |
| storm | a soft glow far off in the sky, at most one every 6 s: one smooth pulse rising over 0.15 s and fading over about a second (no second peak, so it never flickers or strobes), adding at most about a third of the light at its centre and never whitening the screen; a low thunder rumble 1.4–4.6 s later, made with Web Audio (brown noise through a 150 Hz low-pass), only if sound is on |
| snow | 900 soft flakes in depth, slow, swaying, drifting with the wind; a cooler, paler grade |
| fog / clouds | a small canvas (1/8 of the screen's size, about 6,000 pixels on a phone) computed from a 128x128 noise field made at load, at most 12 times a second, and stretched over the screen by the compositor: patchy haze thicker toward the far street; cloud wisps drifting over the high stops (and the top of the street's sky) with the wind |
| grade (`10-film.js`, `gradePass`) | a screen fill over the film canvas (fog, snow and overcast lift the blacks; storms get a blue cast) and a CSS `saturate()` / `brightness()` filter on it (storms darker, fog and snow paler); the canvas `saturation` and `multiply` blends were tried first and cost a throttled phone 15–30 ms a frame |
| sound (`08-audio.js`) | street rain louder in heavy rain, quieter in drizzle, faint when dry (the footage's own streets stay wet); the sky wind bed up to 1.45x in strong wind, and still faintly there at street level |

**How it reads, honestly.** The footage is a rainy night: its rain, wet streets, puddles and reflections are painted
in, and the street loop has its own rain streaks. Clear, partly cloudy and overcast take the added rain off and
change the sky and grade a little; the city still reads as just after rain, not as a dry night. Snow falls over
streets that stay wet and glossy. Fog, heavy rain and storm read well. **Day** (`WEATHER.day`, false): a test grade
(lighter, cooler, less saturated, a touch warm) was made and looked at on every stop; it looks like a washed-out
night, not day: the moon, the lit windows, the neon and the black sky stay. So daytime visitors get the night, and
`&time=day` in the preview still shows that test grade. A real day version needs new footage: the 8 stills
(`ai/keyframes/00-sky` … `07-nextapp`, 1920x1080 or more, the same framing), the 7 ride clips a–g (10 s,
1280x720 or more, 24 fps, starting and ending on those stills) and the 2 idle loops (sky; the street, re-rendered
with `tools/street_tram.py` from the new street still), with a `FILM` switch between the two sets.

**HUD line.** Under the wordmark: "Bucharest · 4° · light rain" (°F for `en-US` browsers), faded in once the
weather is there. `WEATHER.hud = false` hides it; the weather still shows.

**Preview any state** (also in production, harmless, and without an API call):
`?weather=clear|cloudy|overcast|fog|drizzle|rain|heavy|storm|snow`, plus `&wind=calm|breezy|strong` and
`&time=day|night`. `?weather=off` keeps today's look and asks nothing.

**Never in the way.** The API is asked once, after the first picture, never before it. If it fails, answers
nonsense, is slower than 4 s (`WEATHER.timeout`), or is not there (a plain static server, `deploy/deploy.sh`'s
droplet, the Claude artifact), the page stays exactly as it was. Data Saver (`saveData` or `prefers-reduced-data`):
no API call, today's look. Reduced motion: the overlay stays off until there is weather to show, then draws a still
(a calmer, frozen rain or snow, the haze, the grade; no drops, no splashes, no lightning), redrawn only when the
picture under it changes. `?fx=off` turns the weather off with the rain. The 3D city has no weather. The checks'
local server (`tools/shoot.py`) answers `/api/weather` the way the Worker does when the weather is unavailable, so
every other check sees the page as it was; `weather_check.py` answers it itself.

Config (`WEATHER` in `src/js/01-config.js`): `on`, `hud`, `day`, `api`, `timeout`, `fadeIn`.

Frame times, Chromium 412x915 at DPR 2.625, CPU throttled 4x, GPU on, resting at the street (tram loop playing)
and riding on to DevPops, median ms: today 50 / 33, fog 50 / 33, snow 50 / 34, heavy rain 50 / 35, storm 51 / 35
(rain and the clear states measured the same as today). In the software-GL harness the other checks use
(SwiftShader, where the GPU's work runs on the throttled CPU too), the weather costs more: heavy rain, storm and snow
add one or two 16 ms frames to today's 84–100 ms, from the extra streaks, splashes and flakes drawn in software.

## Hosting

**Cloudflare Workers with static assets** (Workers Builds), connected to this GitHub repository: every push
to `main` builds and publishes `https://vibecity.run` (`npx wrangler deploy`); every other branch, so every pull
request, gets its own preview (`npx wrangler preview`, enabled by the `previews` block in `wrangler.jsonc`). Its link
is in the Cloudflare comment on the pull request and in the "Workers Builds: vibe-city" check's Details. `wrangler.jsonc` declares a
Worker named `vibe-city` that serves `dist/` as static assets (no account ID in the repo), plus one small script,
`worker/index.js`, that runs only for `/api/weather` (see [Weather where you are](#weather-where-you-are)), with
`not_found_handling: "404-page"` (unknown paths get `dist/404.html` with a 404) and the default
`html_handling` (`/vibe-city-standalone.html` redirects to `/vibe-city-standalone`).

`deploy/cloudflare-build.sh` is the build command (`deploy/cloudflare-pages-build.sh`, its earlier name, still
works). It installs the `imageio-ffmpeg` wheel (the build image has Python and pip but no ffmpeg), turns `ai/`
(source clips, keyframes and audio, all in the repo) into `dist/film/` with `tools/film_assets.py`, runs
`node build.js` and `tools/site_check.py`, and drops the build-only `_bundle_check.js`. The footage encode takes
about 1.5 minutes on an 8-core laptop; Workers Builds time out after 20 minutes. `.github/workflows/build.yml`
runs the same command on every pull request.

`dist/` is about 67 files and 121 MB (104 MB of clips and stills, 16 MB of audio); the largest file is a 13 MiB
clip, under the 25 MiB per-file limit for static assets (`site_check.py` fails the build past it; the Free plan
allows 20,000 files). `dist/_headers` (from `src/_headers`; parsed, not served) sets the HTML charset and 30-day
caching on `film/clips`, `film/stills` and `film/audio`; pages, `film/manifest.json`, the share card and `egg/`
keep the default `max-age=0, must-revalidate` with an ETag.

**Versioned film addresses.** The media keep their names when the footage changes (footage v2 → v1 replaced
`clips/c-street-to-devpops.mp4` and the stills under the same names), and a browser that cached the old file for
30 days would keep using it: a returning visitor saw the new page over old pictures, a mix of both footages.
So `build.js` hashes every file under `dist/film/` (SHA-256 of the served file, first 10 hex digits) into a
`FILM_V` table inlined in the page, and the player asks for `film/<path>?v=<hash>` (`filmUrl()` in
`02-util.js`: clips, idle loops, stills, low-res stills, audio). The page always revalidates, so after a deploy
a changed file has an address no browser has cached and an unchanged one keeps its address and stays cached;
copies cached under the bare names before this are never asked for again. Run `tools/film_assets.py` before
`node build.js` (`deploy/cloudflare-build.sh` does), or the table is empty and the page falls back to the bare
names. Only versioned addresses may get a long max-age: anything fetched by a fixed name (the share card for
`og:image`, `egg/`, the manifest) revalidates. `tools/version_check.py` (also run by the GitHub build) and
`tools/cache_check.py` test this; `cache_check.py` takes the `dist/` of an earlier build, for example a
`git worktree` at an older commit built with `film_assets.py` and `build.js`.

Static assets answer HTTP Range requests with a full `200`, never `206`. The player never needs ranges: scrubbed
clips, idle loops and audio are fetched whole into memory and played from a blob or a decoded buffer.

Locally, without a Cloudflare login: `npx wrangler deploy --dry-run` lists what would be uploaded, and
`npx wrangler dev` serves `dist/` with the same headers, 404 page and HTML handling on http://localhost:8787.

### One-time setup (repository owner)

1. Cloudflare dashboard → Add a domain → `vibecity.run` (Free plan). Let it import existing records, then
   delete parking-page records on `@` and `www` (a Worker custom domain can't be added on a hostname that
   already has a CNAME record).
2. At the registrar, replace the nameservers for `vibecity.run` with the two that Cloudflare shows. Wait until
   Cloudflare reports the domain as Active.
3. Workers & Pages → Create → Import a repository → `devpopsdotin/vibe-city`, with:

   | Field | Value |
   |---|---|
   | Project name | `vibe-city` (must match `name` in `wrangler.jsonc`) |
   | Build command | `bash deploy/cloudflare-build.sh` |
   | Deploy command | `npx wrangler deploy` |
   | Non-production branch deploy command (Preview command) | `npx wrangler preview` (the default; needs the `previews` block in `wrangler.jsonc`) |
   | Path (root directory) | `/` |
   | Production branch | `main` |

   Create and deploy; wait for the first build to pass and the site to load on its `vibe-city.<account>.workers.dev` URL.
4. The Worker → Settings → Domains & Routes → Add → Custom Domain → `vibecity.run` → Add Custom Domain.
   Cloudflare creates the DNS record and the certificate.
5. `www` → apex: DNS → add record `A`, name `www`, value `192.0.2.1`, Proxied. Then Rules → Redirect Rules →
   Create rule → template "Redirect from WWW to root" (or a custom rule: hostname equals `www.vibecity.run`,
   dynamic redirect to `concat("https://vibecity.run", http.request.uri.path)`, 301, preserve query string).
6. Optional: the Worker → Settings → Domains & Routes → disable the `workers.dev` route once vibecity.run
   works, so the site has one address.
7. Check: `curl -sI https://vibecity.run/` (200, `text/html; charset=utf-8`),
   `curl -sI https://www.vibecity.run/x` (301 to `https://vibecity.run/x`), and
   `curl -sI https://vibecity.run/film/clips/a-sky-to-smog.mp4` (`cache-control: public, max-age=2592000`).

### Alternative: Cloudflare Pages

The same build works as a Pages project with Git integration: build command `bash deploy/cloudflare-build.sh`,
build output directory `dist`, framework preset None. Pages reads the same `dist/_headers` and serves
`dist/404.html`, also answers Range with `200`, and has the same 25 MiB per-file limit. Custom domain: the project →
Custom domains → `vibecity.run`; www → apex through Bulk Redirects (Pages' `_redirects` can't redirect between
host names). Pick Git integration, not Direct Upload: a Direct Upload project can never be switched to Git.

### Fallback: your own server

`deploy/nginx/vibecity.run.conf` (or `deploy/Caddyfile`) serves `/var/www/vibecity.run` with UTF-8, gzip,
byte ranges and the same cache rules; `deploy/deploy.sh` builds and rsyncs `dist/` there, reading
`VIBECITY_HOST` (required), `VIBECITY_USER`, `VIBECITY_PATH`, `VIBECITY_PORT` from the environment:

```
VIBECITY_HOST=<server> VIBECITY_USER=<user> deploy/deploy.sh       # DRY_RUN=1 to preview, SKIP_BUILD=1 to reuse dist/
```

With nginx, get the certificate with `sudo certbot --nginx -d vibecity.run -d www.vibecity.run --redirect`
after installing the config; Caddy gets it itself. Keep the DNS records for that server **DNS only** (grey cloud)
in Cloudflare: Cloudflare's CDN terms for Free/Pro/Business let it "disable or limit your access to or use of the
CDN" if you use it "without such Paid Services to serve video" (Service-Specific Terms, CDN section).

## Tram Easter egg

At the street stop a tram stands on the rails under the viaduct. A golden marker (a pulsing ring with the game's
own pixel tram in it, 56 px, 64 px on touch screens) sits on it (`REST_AT` in `src/js/12-egg.js`). While the street's idle loop plays, the marker rides on the
part of the moving tram that is in view (`TRAM`, printed by `tools/street_tram.py`), just above its roof while the tram is
small so the ring does not hide it. A portrait screen crops the 16:9 street to
its middle, so the close part of the pass happens past the right edge; the marker is always kept whole inside the frame,
under the top bar and clear of the stop card and rail. "Board the tram" shows on hover and focus, and once per
visit, 2.5 s after arriving at the street, the marker bounces once with "A tram is waiting…" (reduced motion:
no pulse, no bounce). The Directory ends with a **Night Line** row that boards too, in every mode. The marker
icon is `src/img/tram-icon.png` (`tools/egg_icon.py` cuts it from the game's sprite; `build.js` inlines it as a
data: URI, so nothing under `egg/` is fetched before boarding). Boarding plays a 3.6 s ride inside the
tram (the interior still with a slow push-in, rain on the windows and city lights sliding past; Skip, any key
or a tap skips it) and opens **Night Line**, a pixel-art endless runner: one of five couriers
follows the last tram's line along a canal boulevard in the rain, left to right. Jump the striped barriers, slide
under the hanging shop signs, and slide into the water to **skim** it. The apps' names are on the neon signs. The
start screen has the five couriers to choose from, their size, one Start button (and Back to the city).

Details:

- **Deep link:** `?egg=tram` lands on the street stop and boards at once (works in every mode). An old
  `&run=side` / `&run=rail` from when there were two runs is ignored and dropped on the way back to the city.
- **Nothing loads before boarding.** The page carries only the marker, its 747-byte icon, the Directory row, the loader and a small hook in
  `10-film.js` (`__vc.egg.view()` / `hold()`), no extra request. The game is `src/egg/` (copied to
  `dist/egg/` by `build.js`, which clears `dist/egg/` first), all fetched on boarding, the art during the ride:

  | File | Size |
  |---|---|
  | `tram-run.js` (the whole game: rules, effects, water, light, the menus) | 164 KB (55 KB gzipped) |
  | `interior.webp` (the ride still), `egg.json` | 202 KB |
  | `px/nl-shops.png`, `nl-back.png`, `nl-ground.png`, `nl-props.png` + `.json`, `nl-cast.png`, the chosen courier's `nl-hero<N>.png` | up to 54 KB |
  | **Boarding, 10 files** | **at most 420 KB (about 315,000 bytes on the wire)** |

  (`NOTICE-pixelfx.md` sits next to them in `dist/egg/` and is never fetched.)

  While it is open the footage player draws nothing and pauses its idle loop, the page scroll is locked, and
  "Back to the city" returns to the same scroll position.
- **Pixels:** the street is drawn on a small canvas scaled up by a whole number of device pixels with
  `image-rendering: pixelated`: about 138 columns on a portrait phone (the pictures' own pixel size, so the
  courier stands 15 % of the height and runs, leaning, at 12.5 to 14.4 %), and on a wide screen about 222 rows, a close view that crops the roofs and the
  sky first (the courier is 20 % of the height; `game.view: "wide"` in `egg.json`, or `&view=wide`, gives the
  whole 300 rows). Pictures and code share one table of 36 colours (`PAL`, written by `tools/nl_art.py`), some of
  them kept for one job: the puddles' lavender, the canal's teals, the coat's reds, and the yellow-green that
  only ever means danger. Text is two bitmap fonts drawn for the game (5 and 7 px high).
- **The street, layer by layer** (`makeScene()`), anchored to the bottom edge, far to near, each at its own
  speed: sky and clouds (0); the far skyline (0.08); the towers (0.25), one step paler than the shops; the shops
  with their pavement (0.55), eight shopfronts in a seeded shuffle with a quarter of the strip left low (a
  railing, the tram shelter, an alley) so the sky and the far houses show; and the play layer (1): the track and
  the tram that overtakes on it, the lamps and the signs' posts, the lane with its water, the quay wall and the
  canal. Everything a light stands on is on the play layer, so a lamp is always whole and its image in the water
  lies right under it. Rain falls in two depths and turns gold inside a lamp's light.
- **Water** is meant to be seen at a glance (`bakePuddle()`, `puddle()`). Each puddle is built once, off screen:
  a flat pale body far lighter than the stones (at least 3:1, measured on the canvas by the tests), a dark line at
  its far bank, the street front as one mirrored mass, a near edge that catches the sky, an unbroken white rim.
  On top, every frame, what stands over it, upside down and whole: the lamp, the lit shop windows, neon signs,
  the tram's windows, the courier in two reds. Its rows shift by whole pixels every 0.12 s, a shine sweeps it as
  it comes into view and again just before the courier reaches it, and it spills over the coping into the canal
  in two thin falls. The canal has one unbroken bright surface line, long columns of light from the lamps and
  signs, and drain spouts pouring into it.
- **Five couriers** (`px/nl-hero1.png` to `nl-hero5.png`): Neon, Skimmer, Worrybox, Tramlet and Hotfoot, 20 frames each
  in 64x64 cells, the figure 44 to 47 px tall and in its own colours. What the game needs to know of them (cell size, the
  anchor between the feet, frames, timings, `squash_w`) is under `heroes` in `nl-props.json`. Only the chosen one's
  picture is fetched; the start menu shows all five from one small strip (`nl-cast.png`), so boarding stays 10
  requests. `&hero=N` in the address picks one, else the last choice (`vc-tram-hero` in `localStorage`), else Neon. A
  number nobody has means Neon, and a bad saved one is put right. Where storage is blocked the choice holds for the
  visit. Start waits up to 5 s for the chosen one's picture; if it comes in later, it is put on before the next run,
  never in the middle of one. One whose picture did not come can be asked for again with a tap on the same window.
- **Their size**, Normal or Bigger (`&size=big`, else `vc-tram-size`). Bigger draws the same frames with pixels a third
  larger, still whole ones (4 CSS px for the street's 3 on a phone: a fifth of the height standing), on a small canvas of
  their own over the street, with a third canvas in front of it for spray, near rain, score and menus (`setSize()`).
  The road, the bodies that collide and every rule are the same, so neither size is easier. In Normal there is one
  canvas. A courier who sits too high for a hanging sign is pressed down while sliding under it (`duck()`; Tramlet, who
  dives on the belly, never is). On a portrait phone the runner stands far enough in for the widest of them, so nobody
  is cut by the edge of the screen while running.
- **The old red courier** (`nl-courier.png` + `.json`, with a scarf drawn in code from its neck points) is not a choice:
  he runs only when a hero's file is lost or does not fit together, so the game always has somebody to run.
- **Another runner:** loose transparent PNG frames (`run_0.png`, `land_0.png`, …) become a sheet with
  `tools/.venv/bin/python tools/nl_art.py hero <N> <folder>`: each is padded or cropped to 64x64 by the feet, never
  resized, its colours kept except that near-black becomes the street's ink and near-twins are joined (at most 40).
  `&hero=<N>&try` then plays `px/nl-hero<N>.png` and `.json`. The five come from `ai/egg/nl/heroes/<N>-<name>/` (frames
  made with PixelLab, and `hero.json` for what differs) with the step `cast`; the colours each may use are written to
  `ai/egg/nl/heroes/colours.json`, which the tests hold them to.
- **Squash and stretch** (`stretch()`, `BEAT`): the figure is drawn scaled round the point between its feet. Takeoff:
  0.75 wide and 1.3 high at once, normal by 0.22 s; falling: up to 0.85 and 1.2 with the speed (0.72 and 1.4 when a
  slide throws the courier down); landing: 1.35 and 0.65 after a full jump, held 33 ms, one overshoot, normal by
  0.22 s. It is one `drawImage` into whole pixels, so the pixels stay hard; the scarf and the mirror in a puddle
  follow; collisions and the jump's arc know nothing of it, and it is the same at both sizes. `squash.strength` in `egg.json` scales it all (1 as
  above, `&squash=1.4` to compare), and an animation's `squash_w` in the sheet's JSON says how much of it its frames
  take (about 1 for jumps and landings, set per hero so that all five reach the same heights; half for slides). Takeoff kicks four pale puffs back; a landing
  rolls out eight on stone, or a thin ring and a six-drop crown on water, with a thud or a splash on the step of
  contact, and the picture dips a pixel for 0.1 s. Reduced motion: none of it.
- **Menus** are drawn on the game's canvas from the street's own parts: a tram's destination board (amber
  dot-matrix, route badge) hanging from an overhead wire rides in along it, sparking at its hangers, brakes and
  settles, and its blind rolls to "NIGHT LINE" ("HOLD ON" when paused, "END OF THE LINE" at the end); an enamel
  stop plate under it carries the controls (or the score, best and sparks); the buttons are neon tubes: lit is what is
  chosen (the size) or comes first (Start, Run again, Resume); the mouse or the keyboard on another one lights only its
  outline, and gold brackets mark the keyboard's. Start sends the
  board off along the wire and the run goes at once. Under the start board hangs a piece of the tram's side with five
  windows, a courier running in each: the chosen one's window is lit and framed by a pink tube, the sill has the name,
  and that courier stands on the street below at the chosen size. Tap or click a window, or use ←/→ (↑/↓ for the
  size), or Tab and Enter; the game over menu's Courier button comes back here. Real `<button>`s lie transparent over the drawn ones, so
  keys, screen readers and taps work as before (`.tr-card`). No menu covers the
  courier: `titleLayout()` and `menuLayout()` try their shapes from the best looking to the most compact, and take the
  first that keeps clear of `keepOut()` (the largest courier in the bigger size, or as they hang in the air when the run
  is paused in mid-jump; the score and hearts; Sound and Pause; the pads). On a low wide screen the menu stands beside
  the courier instead of over them. A phone's lit JUMP pad starts the run too.
- **Presses wait for the menu.** A menu that has just come up (after the ride, at the end of a run, on the way back to
  the choice) takes no tap, click or key for 0.95 s of drawn time: until its board hangs still, its buttons are drawn and
  there was time to see them. So a second tap to skip the ride, or a jump pressed as the run ends, presses nothing, and
  the focus is on the first choice afterwards.
- **Turning the phone** in mid-run keeps the run; the water and the posts are drawn anew at the new scale.
- **The ride is data:** `egg.json` → `transition` (`still`, `clip`, `seconds`, `focus`, `push`). To swap in a
  clip, put it in `src/egg/` and set `"clip": "ride.mp4"` (and `seconds`); the still stays its fallback. Game
  tuning (`startSpeed`, `maxSpeed`, `accel`, `hearts`, `view`, `scarf`) is in `egg.json` → `game`.
- **The rules** (in `tram-run.js`), simulated in fixed steps of 1/120 s: speed rises from 12 to at most 29 m/s,
  less on a narrow screen, so that there are always at least 1.5 s to react at the start and 0.8 s at top speed.
  Striped barriers (jump) and hanging signs (slide) cost a heart. Water never does: slide into it to skim it (the
  slide holds as long as there is water, +2 a metre, the spark streak is kept), run through it and it splashes
  (slower for 0.6 s, streak lost), jump over it and nothing happens. Gold sparks are +10. Three hearts; after a hit
  2.5 s in which nothing can hurt. Score is distance/2 + sparks + skimming, the best one is in `localStorage`
  (`vc-tram-best`; a blocked storage just keeps no best). The first 52 seconds are written by hand, in seconds of
  travel (`script()`), water first; then rows at random.
- **Feel:** a press is kept for 0.1 s, so a jump pressed just before landing still happens; letting go of the
  jump key or pad early makes a lower jump (never over a barrier); bodies are four fifths of the drawings and a
  clip in the last four pixels is only a scrape (once in ten seconds); the picture follows a jump by at most 6 px.
  The signs are the apps in `PLACES` (short name and colour) plus the reserved lot's stop label.
- **Effects** (`makeFx()` in `tram-run.js`), made the [pixelfx](https://github.com/patch-gg/pixelfx) way (MIT;
  the adapted recipes and its licence are in `src/egg/NOTICE-pixelfx.md`) and drawn on the game's own canvas in its
  night palette: a hit is acted out (a white frame, a 0.1 s freeze on contact, 0.2 s on the last heart, a cross
  flare and sparks that bounce on the street, the barrier or the sign's board knocked away tumbling, pink edges, a shake
  that rings down, the HUD heart breaking); a spark pops (white cross, two rings, twinkles that brake and wink);
  jumps and landings kick up puffs; running into water throws a crown that tears into
  beads and a jet that bounces back, a skim throws a fan of spray, every falling bead plinks; a
  close shave whooshes; speed lines once the run is quick; drops splashing on the street
  and the tram's pantograph arcing on the wire; "GO!" at the start, confetti for a new best, the street dimming
  under the game over card, and an iris closing on the runner on the way back to the city. At most 260
  particles. Reduced motion: no freeze, shake, flash, dimming or iris and nothing in the background; a pickup
  leaves a still glint, a hit obstacle fades where it stood, a puddle only ripples.
- **Code layout:** `tram-run.js` is the whole game: the core (ride, input, rules, sound, fonts, HUD),
  `makeFx()`, the pixel effects, `makeScene()`, the street (bands, layers, water, light, the run's script, the
  courier, the pads), and the menus (`menuShow()`, `menuDraw()`). `TramRun.layout()`, `.water()`, `.lamps()`,
  `.peek()` and `.state()` tell the tests what is where.
- **Controls:** ↑ / W / Space jump, ↓ / S slide, P / Esc pause, M sound. On a phone tap or swipe up to jump,
  swipe down to slide, or use the JUMP and SLIDE pads over the canal; sideways swipes do nothing. Pause,
  Run again and Back to the city on screen.
- **Finding it on a phone:** on touch screens (`pointer: coarse`) the hotspot is thumb-sized: its tap target
  is 64 px with a slightly warmer glow. A mouse gets the small 44 px ring, so the secret stays quiet on desktop.
- **Sound:** the game's Sound button is the site's sound setting (`vc-sound`). The street's rain and music
  keep playing under the game; its effects are a tiny square-wave synth, only when sound is on.
- **Reduced motion:** no animated ride (straight to the start screen) and no screen shake; the menu's board is
  simply there (nothing rides in, rolls, sparks or flickers), the water holds still, barrier lamps stay lit, no glints.
- **Modes:** the hotspot needs the footage player or `?mode=stills` (it sits on the tram in the street still);
  `?mode=3d` has the deep link only.
- **Art:** `ai/egg/interior.png` is the source of the ride still (`interior.webp`: 1600 px, WebP q72, made
  with ffmpeg). Everything in `src/egg/px/` is made by `tools/nl_art.py` from the masters in `ai/egg/nl/`:
  `tools/.venv/bin/python tools/nl_art.py` (or one step of it: palette, shops, back, ground, courier, props, cast, look; `hero` makes a new runner's sheet, see above).
  The masters are painted plates put on a true pixel grid: a plate's "pixels" are soft blobs on a grid that
  drifts, so the script finds the grid lines themselves, row by row and column by column, takes each cell's
  median colour and snaps it to the 36, without dithering. Rain, falls and reflections painted into the plates
  are taken out (the game draws its own, moving); the ground is drawn by the script in the plate's proportions;
  the old courier is put together from hand-cleaned parts (`ai/egg/nl/courier-parts.txt`). Its output is the same on
  every run. The marker's icon still comes from the first version's tram (`ai/egg/pixel/`, `tools/egg_pixel.py`,
  which writes `side-*` files into `src/egg/px/`, then `tools/egg_icon.py`; delete the `side-*` files again
  afterwards). Pictures of that first version are in `docs/egg/`.

## Test

```
cd tools && npm install --no-save three@0.128.0 @fontsource/teko @fontsource/chakra-petch @fontsource/jetbrains-mono @fontsource/tilt-neon @fontsource/oxanium @fontsource/dela-gothic-one
.venv/bin/playwright install chromium
.venv/bin/python shoot.py out/phone 412x915 2 --interior devpops   # every stop + every segment midpoint
.venv/bin/python shoot.py out/desk 1440x900 1
.venv/bin/python shoot.py out/3d 412x915 1 --mode 3d
.venv/bin/python functional.py out/                # footage player: travel, enter/exit, directory, hops,
                                                   # door marker, scrubbing, deep links, fallbacks, sound
.venv/bin/python functional.py out/ --mode 3d      # the same paths in the Three.js city
.venv/bin/python functional.py out/ --mode stills
.venv/bin/python charset_check.py                     # built pages declare UTF-8; ↗ · ș survive a charset-less server
.venv/bin/python site_check.py                        # canonical / og / twitter use SITE.url; no stray addresses; no file over 25 MiB
.venv/bin/python egg_check.py out/egg                 # tram Easter egg: marker findable at 4 sizes, Directory entry, deep links, ride, the menu, whole lamp posts, the run, back to the city;
                                                   # the water, the courier, reaction time, the input buffer and the jump's squash and stretch measured on the real canvas,
                                                   # all five couriers at both sizes, choosing one by touch and by keyboard, reload, blocked storage, &hero=N and its fallback, Chromium + WebKit;
                                                   # no menu covers the courier on 42 screens, double taps, a slow line, turning the phone
.venv/bin/python version_check.py                     # a changed film file gets a new ?v= address, unchanged ones keep theirs
.venv/bin/python cache_check.py <old dist>            # a returning visitor: old build then this one in one browser profile, no stale film file
.venv/bin/playwright install webkit && .venv/bin/python webkit_check.py out/webkit   # scrub + frame times in Safari's engine
.venv/bin/python phone_check.py out/phone                # phones: no sideways scroll, 44 px thumb targets, safe areas, subject in the crop, address bar, rotation, Data Saver,
                                                         # which clips a screen gets, nothing fetched far ahead, phone clips = full clips' picture
.venv/bin/playwright install firefox && .venv/bin/python motion_check.py out/motion      # the ride in motion, Chromium + Firefox + WebKit
.venv/bin/python motion_check.py out/motion --engines firefox --headed                   # the same in a visible window (60 Hz; headless Firefox draws ~10 Hz)
.venv/bin/python weather_check.py out/weather --main <old dist> --engines chromium,webkit,firefox
                                                         # the visitor's weather: every preview state renders and differs, live answer + HUD line,
                                                         # WEATHER.hud off, API failure / garbage / timeout, Data Saver and ?weather=off ask nothing,
                                                         # reduced motion has no flashes, storm lightning never strobes, identical to main when the API fails
```

`motion_check.py` is the only check that looks at the picture while it moves: no `__vcTest` (scroll damping on),
real mouse-wheel input from stop to stop at the owner's pace (about 2 s per clip, the ride in 21 s), fast
(8 s) and backwards, sampling the film canvas every frame. It fails on any frame inside a segment whose clip is
ready where the luminance collapses to the fill colour (black) or dips under 55 % for a few frames, and then
stops in the middle of every segment (one resize while a clip is on screen) and fails unless the settled
picture is the exact wanted frame. `--size 412x915 --dpr 2` rides the portrait layout (reflection pass);
`--url` rides a deployed preview. On the main branch before the frame cache, headed Firefox showed about 360
black frames per ride; Chromium and WebKit none.

Both scripts serve `dist/` on a local port themselves. `window.__vc.settle()` resolves once the frame for
the current scroll position is decoded and drawn, so screenshots never catch a half-loaded frame.

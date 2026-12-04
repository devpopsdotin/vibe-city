# AI visuals

Keyframes made with Higgsfield (GPT Image 2.6, 2K, 16:9). Every frame after 00-sky uses 00-sky as a style reference.
Footage v2 (2026-12-02) remade 01–05 and 07; 00-sky and 06-sergiupopa are the originals.

| File | Stop | Higgsfield job |
|---|---|---|
| 00-sky.png | 950 m above the city | 805bc0d2-a36d-42b7-be91-13a15ef5d2ab |
| 01-smog.png | rooftop height over the same boulevard | 9be2915c-4430-4b9d-9aba-996c28e6bcf1 |
| 02-street.png | street level, fountain boulevard, no bridge | de940af1-9018-4a11-9406-c7790ed586d8 |
| 03-devpops.png | DevPops HQ (clean reflection) | ee0c286e-d187-4ce3-8151-c594976e09dc |
| 04-agilestate.png | Agile State (sign reads AGILE STATE only) | 95ffde5e-5eeb-455c-98e9-b5a06c616744 |
| 05-knightsquest.png | K9TS Knights Quest (no text in the reflection) | dfdca26c-1af5-4e61-99ec-349592e339d9 |
| 06-sergiupopa.png | Sergiu Popa tower | a9baf010-65b3-46ae-9e21-8aa1991932f7 |
| 07-nextapp.png | Reserved lot (clean reflection) | 48a62646-3d71-4eee-b52e-d3749bcee483 |

Clips v2 (Seedance 2.5, omni_reference, start_image = keyframe N, end_image = keyframe N+1, 10 s, 1280x720,
24 fps, camera-only motion, no vehicles; vehicles live only in the idle loops).

| Clip | From → to | Higgsfield job | Source size |
|---|---|---|---|
| clips/a-sky-to-smog.mp4 | 00 → 01 | afb7ec62-1020-4ddb-adef-a5639663b9bf | 6.6 MB |
| clips/b-smog-to-street.mp4 | 01 → 02 | 8fbb5f7d-a88e-4dd0-bf34-848b3f6d54dc | 5.6 MB |
| clips/c-street-to-devpops.mp4 | 02 → 03 | d00fcee8-dd16-43c1-b358-6504dbd51021 | 7.8 MB |
| clips/d-devpops-to-agilestate.mp4 | 03 → 04 | 5413d0eb-04f1-4ae5-8d92-1c2ae9d7fe42 | 8.2 MB |
| clips/e-agilestate-to-knightsquest.mp4 | 04 → 05 | 6311f8f4-a7ad-41e5-94d3-87ec49182a52 | 8.7 MB |
| clips/f-knightsquest-to-sergiupopa.mp4 | 05 → 06 | c250348b-0ddc-442d-b125-bf356355475c | 7.2 MB |
| clips/g-sergiupopa-to-nextapp.mp4 | 06 → 07 | 71411f80-cf73-4998-ab5c-f202cc300972 | 7.9 MB |
| clips/idle-sky-loop.mp4 | idle loop at 00 (10 s, 1280x720, locked off: traffic, rain, smog, screens; v1, still matches 00) | 6d760e53-9b23-4d0e-97cf-0d223715a82c | 2.0 MB |
| clips/idle-street-loop.mp4 | idle loop at 02 (10 s, 1280x720, locked off: a tram arrives and passes; starts and ends on 02) | 4a0ae22a-d734-41c4-9ac6-5d7c0f31e7f3 | 3.1 MB |

Keyframe PNGs are 7.6–8.6 MB each (63.8 MB). After `tools/film_assets.py` the web set is 94.4 MB (clips
85.1 MB, idle loops 4.3 MB, stills 5.0 MB; sizes in the main README) plus 7.5 MB of audio.

## Audio

Made with Higgsfield (generated audio, MP3 sources, 90 s music / 28–30 s rain and wind beds). `tools/film_assets.py`
normalises and loops them (see the main README, "Sound").

| File | Used for | Higgsfield job |
|---|---|---|
| audio/wind-sky-b.mp3 | sky bed: deep smooth wind inside a cloud, no rain (Mirelo) | 98f78d1d |
| audio/rain-street.mp3 | rain at street level | 4dcd65fe |
| audio/rain-indoor.mp3 | rain on the windows, inside any building | e00a2853 |
| audio/music-street.mp3 | low music on the street | d099151c |
| audio/music-devpops.mp3 | inside DevPops HQ | 5ac7c539 |
| audio/music-agilestate.mp3 | inside Agile State | f1c320e1 |
| audio/music-knightsquest.mp3 | inside Knights Quest | 1ed2b8c4 |
| audio/music-sergiupopa.mp3 | inside the Sergiu Popa tower | 9632ec41 |
| audio/music-nextapp.mp3 | at and inside the reserved lot | 74e894b2 |

Known audio issues (from levels and waveforms): music-nextapp opens with ~30 s of quiet intro and then jumps
~8 dB (the loop uses only the part after it, 54 s); music-devpops and music-sergiupopa end on fade-outs (cut);
music-knightsquest builds from about -21 to -14 dB over the track; rain-indoor steps up ~8 dB at 15 s;
wind-sky-b measured clean; rain-street has sharp drip transients (true peak -1.7 dBTP after normalising).

The first sky bed, `rain-sky.mp3` (job 58ecdc6e), was removed after the owner heard people in it: it has
sustained tonal peaks at 230–590 Hz (16–24 s and around 2 s), the pitch range of voices. Its candidate
replacement `wind-sky-a` (job ac521a0b) was dropped too, after the owner picked wind-sky-b by ear.

## Web assets

`tools/film_assets.py` turns these into `dist/film/` (all-intra H.264 clips, WebP stills, manifest.json) for
the footage player; see the main README. The output stays out of git.

Known footage issues (v2, checked frame by frame and at every seam):
- Every clip starts and ends on its keyframes, so the player uses each clip whole: no trims and only the
  default 3.5% crossfade with the stills at each end. The v1 workarounds (clip d started at 4.75 s past a
  misspelled "DEVPOS" sign, clip g started at 1.5 s, the longer crossfades) are gone, and so are the v1 text
  flaws (DEVPOS, "Tech co-working" under Agile State, the garbled "KNIGHJS QUEST" reflection).
- The ends of c, e and g are zoomed slightly differently from the next keyframe; the default crossfade hides it.
- a, 5.5–6.3 s: a fast morph rather than a cut: the cyan tower fades and the boulevard re-forms into the
  fountain chain in about 0.6 s. It reads as a quick dissolve while scrolling, not as a jump.
- c, ~5–6 s: a fast swing through dark haze toward DevPops. d, 2–3 s: passes very close to the DevPops facade.
  f, ~1.4 s: a fast swing, then a stretch of empty low street. g, 4–6 s: passes close to a wall.
- In the footage DevPops and the reserved lot are on the right and Knights Quest and the Sergiu Popa tower
  are straight ahead (the 3D city puts them elsewhere), so `FILM.stops.*.side` overrides the side for film mode.
- idle-street-loop: the tram enters at ~3.5 s and leaves frame at ~9.6 s of 10.04 s; `film_assets.py` dissolves
  only the last 0.4 s into the start (`LOOP_XF`) so no ghost of the tram fades into the loop point.

## Tram Easter egg

`egg/interior.png` (2688x1520): the warm tram interior with the cold neon city outside, one of the concept
pictures the owner approved the egg from (the others are in `docs/egg/`). `src/egg/interior.webp` is made from
it (1600 px wide, WebP q72, ffmpeg) and is the still of the ride into the game; see the main README,
"Tram Easter egg".

`egg/pixel/` (all 2688x1520): the pixel art of the game, as made. `side-street-strip.png` (shopfronts with
blank neon sign frames, pavement, rails; it tiles), `far-sky-skyline.png` (the far layer), `behind-boulevard.png`
(the rail run's backdrop), `sprites-side.png` and `sprites-side-extra-tram-lamp.png` (side-view runner poses,
obstacles, sparks, hearts, the tram and a lamp post), `sprites-behind.png` (back-view runner poses, obstacles,
sparks, the tram's rear). `target-side.png` and `target-behind.png` are the two layouts the owner picked both of.
`tools/egg_pixel.py` turns them into `src/egg/px/`.

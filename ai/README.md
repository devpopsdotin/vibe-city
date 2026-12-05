# AI visuals

Footage v1 (the ride with the trams). Footage v2 (2026-12-02: fountain boulevard, no vehicles in the scroll
clips, a street idle loop) was live until the owner picked v1 back for its vehicles; v2's files are in git history
(a05c777).

Keyframes made with Higgsfield (GPT Image 2.6, 2K, 16:9). Every frame after 00-sky uses 00-sky as a style reference.

| File | Stop | Higgsfield job |
|---|---|---|
| 00-sky.png | 950 m above the city | 805bc0d2-a36d-42b7-be91-13a15ef5d2ab |
| 01-smog.png | ~300 m, inside the smog | 32b1f25c-d251-4478-a42e-f3d03bed4cbb |
| 02-street.png | street level, Bulevardul Vibe: viaduct with a train, rails with a tram | afde39dc-0102-4f9b-8887-38ee10fb6ff0 |
| 03-devpops.png | DevPops HQ | 25a1bba6-61fa-4e5b-bb61-17f2b37d01b7 |
| 04-agilestate.png | Agile State | 82a6a515-f056-4147-a161-f3802055a76e |
| 05-knightsquest.png | K9TS Knights Quest | 06f5801d-73d8-4ded-a203-3fe6842c8372 |
| 06-sergiupopa.png | Sergiu Popa tower | a9baf010-65b3-46ae-9e21-8aa1991932f7 |
| 07-nextapp.png | Reserved lot | b7764274-625e-45c7-be33-874fadcf0add |

Clips (Seedance 2.5, omni_reference, start_image = keyframe N, end_image = keyframe N+1, 10 s, 24 fps). Higgsfield
only ever rendered them as 854x480 drafts (finalizing at 1080p is a paid step). The files here are those drafts
upscaled for free with `tools/upscale_clips.sh`: Real-ESRGAN `realesr-animevideov3` x2 (ncnn-vulkan, per frame),
Lanczos down to 1280x720, H.264 CRF 18. Measured against a plain resize, the upscale has ~40% more fine detail and
the same frame-to-frame stability of that detail (no added shimmer).

| Clip | From → to | Higgsfield job | Source size |
|---|---|---|---|
| clips/a-sky-to-smog.mp4 | 00 → 01 | 380eb6a8-fd69-413c-aac6-1a8ce6a3dd29 | 7.8 MB |
| clips/b-smog-to-street.mp4 | 01 → 02: the viaduct and its train rise into view | 2444bf66-24e9-468b-8c3c-1d0c2f58457a | 9.0 MB |
| clips/c-street-to-devpops.mp4 | 02 → 03: a street tram passes close on the right | 96279ff0-9829-48be-a3ad-dd12103dd607 | 10.0 MB |
| clips/d-devpops-to-agilestate.mp4 | 03 → 04 | b5c07f67-3883-4185-a8d8-266725998d2b | 10.6 MB |
| clips/e-agilestate-to-knightsquest.mp4 | 04 → 05 | e9251ecf-de7c-45f0-8da7-ad9d036ed677 | 12.6 MB |
| clips/f-knightsquest-to-sergiupopa.mp4 | 05 → 06 | cd8490d8-b9f3-473b-ad8a-70651c9fa907 | 10.5 MB |
| clips/g-sergiupopa-to-nextapp.mp4 | 06 → 07 | e3e4180a-5969-4a56-90aa-142ef320f825 | 9.1 MB |
| clips/idle-sky-loop.mp4 | idle loop at 00 (10 s, 1280x720, locked off: traffic, rain, smog, screens) | 6d760e53-9b23-4d0e-97cf-0d223715a82c | 2.0 MB |
| clips/idle-street-loop.mp4 | idle loop at 02 (16 s, 1280x720): the tram pulls out and passes, the next one arrives; the viaduct train leaves and the next pulls in. Made in code, no video model: `tools/street_tram.py` (main README, "Street tram loop") | none (no video model) | 3.6 MB |

`street-tram/tram-front-x4.png`: the tram of 02-street.png (x 1612..1692, y 918..1038) upscaled x4 with Real-ESRGAN
`realesrgan-x4plus-anime` (ncnn-vulkan v0.2.5.0, free, local), the close-up front of the tram in the street loop.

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

Known footage issues (v1, checked frame by frame and at every seam):
- d opens on a close-up of a misspelled "DEVPOS" sign and dollies back out; a cut-off edge of it is in frame
  until ~5.4 s. The player starts d at 5.5 s (`trim`) and crossfades in from the still over 20%.
- g starts lower and closer than the end of f; the player starts it at 1.5 s.
- b: seen from the smog the street is a fountain boulevard without the viaduct; the viaduct and the train rise
  into the frame at ~4 s, so the street seen from above is not quite the street on the ground.
- c morphs into the DevPops facade around 6.5–7.5 s; f shows garbled blade-sign text as it turns past Knights
  Quest; the Agile State sign reads "Tech co-working"; the reflected sign at Knights Quest reads "KNIGHJS QUEST".
- The vehicles in b and c would drive backwards when the clip is scrubbed up, so the player never runs those two
  clips backwards (`FILM.noReverse`, see the main README).
- In the footage DevPops, Agile State and the reserved lot are on the right and Knights Quest and the Sergiu
  Popa tower are straight ahead, so `FILM.stops.*.side` overrides the side for film mode.

## Tram Easter egg

`egg/interior.png` (2688x1520): the warm tram interior with the cold neon city outside, one of the concept
pictures the owner approved the egg from (the others are in `docs/egg/`). `src/egg/interior.webp` is made from
it (1600 px wide, WebP q72, ffmpeg) and is the still of the ride into the game; see the main README,
"Tram Easter egg".

`egg/pixel/` (all 2688x1520): the pixel art of the game, as made. `side-street-strip.png` (shopfronts with
blank neon sign frames, pavement, rails; it tiles), `far-sky-skyline.png` (the far layer), `sprites-side.png`
and `sprites-side-extra-tram-lamp.png` (runner poses, obstacles, sparks, hearts, the tram; the lamp post on the
extra sheet is not used). `target-side.png` is the layout the owner picked.
`tools/egg_pixel.py` turns them into `src/egg/px/`.

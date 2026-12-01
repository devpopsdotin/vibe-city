# AI visuals

Keyframes made with Higgsfield (GPT Image 2.6, 2K, 16:9). Every frame after 00-sky uses 00-sky as a style reference.

| File | Stop | Higgsfield job |
|---|---|---|
| 00-sky.png | 950 m above the city | 805bc0d2-a36d-42b7-be91-13a15ef5d2ab |
| 01-smog.png | ~300 m, inside the smog | 32b1f25c-d251-4478-a42e-f3d03bed4cbb |
| 02-street.png | Street level, Bulevardul Vibe | afde39dc-0102-4f9b-8887-38ee10fb6ff0 |
| 03-devpops.png | DevPops HQ | 25a1bba6-61fa-4e5b-bb61-17f2b37d01b7 |
| 04-agilestate.png | Agile State | 82a6a515-f056-4147-a161-f3802055a76e |
| 05-knightsquest.png | K9TS Knights Quest | 06f5801d-73d8-4ded-a203-3fe6842c8372 |
| 06-sergiupopa.png | Sergiu Popa tower | a9baf010-65b3-46ae-9e21-8aa1991932f7 |
| 07-nextapp.png | Reserved lot | b7764274-625e-45c7-be33-874fadcf0add |

Clips (Seedance 2.5, omni_reference, start_image = keyframe N, end_image = keyframe N+1, 10 s, 480p draft;
drafts can be finalized at 1080p within seven days of generation).

| Clip | From → to | Higgsfield job |
|---|---|---|
| clips/a-sky-to-smog.mp4 | 00 → 01 | 380eb6a8-fd69-413c-aac6-1a8ce6a3dd29 |
| clips/b-smog-to-street.mp4 | 01 → 02 | 2444bf66-24e9-468b-8c3c-1d0c2f58457a |
| clips/c-street-to-devpops.mp4 | 02 → 03 | 96279ff0-9829-48be-a3ad-dd12103dd607 |
| clips/d-devpops-to-agilestate.mp4 | 03 → 04 | b5c07f67-3883-4185-a8d8-266725998d2b |
| clips/e-agilestate-to-knightsquest.mp4 | 04 → 05 | e9251ecf-de7c-45f0-8da7-ad9d036ed677 |
| clips/f-knightsquest-to-sergiupopa.mp4 | 05 → 06 | cd8490d8-b9f3-473b-ad8a-70651c9fa907 |
| clips/g-sergiupopa-to-nextapp.mp4 | 06 → 07 | e3e4180a-5969-4a56-90aa-142ef320f825 |

## Audio

Made with Higgsfield (generated audio, MP3 sources, 90 s music / 28–30 s rain and wind beds). `tools/film_assets.py`
normalises and loops them (see the main README, "Sound").

| File | Used for | Higgsfield job |
|---|---|---|
| audio/wind-sky-b.mp3 | sky bed (default): deep smooth wind inside a cloud, no rain (Mirelo) | 98f78d1d |
| audio/wind-sky-a.mp3 | sky bed with `?sky=a`: high-altitude wind with fine rain hiss (Mirelo) | ac521a0b |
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
wind-sky-a is gusty and has a whistle at 11–14 s gliding ~740–1480 Hz (harmonic, so it can read as a voice; the
1476 Hz partial is notched, the glide stays), wind-sky-b measured clean; rain-street has sharp drip transients (true peak -1.7 dBTP after normalising).

The first sky bed, `rain-sky.mp3` (job 58ecdc6e), was removed after the owner heard people in it: it has
sustained tonal peaks at 230–590 Hz (16–24 s and around 2 s), the pitch range of voices.

## Web assets

`tools/film_assets.py` turns these into `dist/film/` (all-intra H.264 clips, WebP stills, manifest.json) for
the footage player; see the main README. The output stays out of git.

Known footage issues (drafts): clip d does not start on keyframe 03 but on a close-up of a misspelled
"DEVPOS" sign and dollies back out, with the misspelled sign readable until ~4.5 s (the player starts it at
4.75 s, `trim` in FILM.segments, crossfading in from the still over the first 20% of the segment); clip g starts lower and
closer than the end of f (started at 1.5 s); clip f shows garbled blade-sign text as it turns past Knights Quest;
clip c morphs/snaps into the DevPops facade around 6.5–7.5 s; in the footage
DevPops and the reserved lot are on the right of the street (the 3D city has them on the left, so
`FILM.stops.*.side` overrides it); the Agile State sign reads "Tech co-working"; the reflected sign text at
Knights Quest is garbled ("KNIGHJS QUEST").

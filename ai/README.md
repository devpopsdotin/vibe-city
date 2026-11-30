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

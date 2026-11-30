# Vibe City

A scroll-driven 3D city (Three.js r128 from cdnjs, no runtime build step). You start above the clouds,
scroll down to Bulevardul Vibe, and walk into buildings. Every landmark is one of your apps.

The look is anime cyberpunk: cel-shaded walls with ink outlines (04-shaders.js, BUILD_FS), a colour haze,
and a post-processing pass with bloom, chromatic aberration, screentone and glitch (08b-post.js).
Tune the palette in 09-main.js (the U object: haze colours, pink key light, cyan fill light).
Street screens cycle through ADS in 01-config.js; add an entry to advertise a new app.

## Build

```
node build.js
```

- `dist/vibe-city-standalone.html`: the full page to host (static, one file).
- `dist/vibe-city.html`: the same page without `<html>/<head>/<body>`, for a Claude artifact.

## Add a building

1. `src/js/01-config.js`: add an entry to `PLACES` (id, name, domain, url, door, label, hit, stop, range),
   a stop to `STOPS`, and two rows to `KEYS` so the camera dwells in front of it.
2. `src/js/05-world.js`: give it a body in `buildLandmarks()` with `boxX`, `edges`, `sign`, `beam`.
3. `src/js/07-interior.js`: optional animated preview in `makeAttract()`.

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
cd tools && npm install three@0.128.0 @fontsource/teko @fontsource/chakra-petch @fontsource/jetbrains-mono @fontsource/tilt-neon
python3 shoot.py out/ 412x915 1          # renders frames at several scroll depths
python3 functional.py out/               # clicks through travel, enter/exit, directory, hops
```

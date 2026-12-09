# Notice: pixelfx

The pixel effects in `tram-run.js` (the section "pixel effects", `makeFx()`) are written the pixelfx way and
adapt some of its recipes: the particle kinds and their motion (sparks that stretch with speed, fall and bounce
off the floor; grit that bounces once and settles; dust that swells and thins), the 4x4 Bayer threshold for
fades, the pickup's flash, rings and twinkles (after its `pickups/collect-burst`), the hit's lopsided cross
flare round a white diamond (after its `impacts/hit-spark`), the water splash's crown that leaps up, flares, tears
into beads and bounces back as a jet (after its `water/splash`), the beads that plink where they land (after its
`water/rain-splash`), and its acting notes: a white hero frame, a freeze
on contact, a target that reacts, a recovery. No pixelfx file is copied or loaded; the code is rewritten for this
game's canvas and palette.

pixelfx: https://github.com/patch-gg/pixelfx

    MIT License

    Copyright (c) 2026 Patch
    Copyright (c) 2026 Hugo Duprez

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

pixelfx's own notices, carried with the parts adapted here:

- **Hugo Duprez.** pixelfx's `src/core/sim.js` (the particle motion) and its `impacts/hit-spark` and
  `pickups/collect-burst` adapt Sprite Fusion's open-source pixel art VFX
  (https://www.spritefusion.com/pixel-art-vfx), Copyright (c) 2026 Hugo Duprez, MIT License.
- **Hollow Crown.** pixelfx's `src/core/act.js` (hit-stops, the freeze on contact, a target that reacts) adapts
  how Hollow Crown plays its skills, from https://github.com/rehan-remade/hollow-crown, Copyright (c) 2026
  rehan-remade, MIT License.

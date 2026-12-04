// ============================================================================
// Night Line, "Rail run": three tracks down the boulevard, seen from behind the
// runner. The backdrop is one pixel-art picture (px/rail-boulevard.png); the
// perspective below is fitted to its tram tracks (vanishing point and the four
// rails measured on the 538x304 picture), so the lanes sit on its tracks.
// Obstacles and sparks come toward the camera in whole-pixel sizes: each frame
// is kept at a few box-filtered sizes and drawn nearest-neighbour from there.
// Registered on TramRun.modes by name; the core (tram-run.js) loads it on demand.
// ============================================================================
(function () {
  'use strict';
  window.TramRun = window.TramRun || { modes: {} };
  window.TramRun.modes = window.TramRun.modes || {};
  window.TramRun.modes.rail = function (K) {
    const { clamp, spr } = K;
    const ART_W = 538, ART_H = 304;
    const VX = 280, VY = 156; // vanishing point of the tracks on the picture
    const CAM_H = 2.05, RZ = 5, PF = 327; // camera height (m), runner distance from the camera (m), focal length (px)
    // world X of the four rails, from their measured slopes (lane centres at -1.7, 0, +1.7 m)
    const RAILS = [-2.74, -0.72, 0.71, 2.67];
    const LANES = [-1.7, 0, 1.7];
    const FAR = 82;
    // real widths (m) of the things on the street; heights follow the art
    const SIZE = { barrier: 1.55, puddle: 1.6, drone: 1.05, spark: 0.42, tram: 2.7 };
    let at, back, ext = null, W = 0, H = 0, oy = 0, bgX = 0, pan = 0, portrait = false;
    let skyTop = '#120b26', parts = [], tramZ = 0, anim = 0;
    const mips = {}; // 'name|i' → [canvas at 1/1, 1/2, 1/4, 1/8 of the atlas frame]
    const sized = new Map(); // 'name|i|w' → canvas w px wide

    const sx = (X, zc) => VX + (X * PF) / zc;
    const sy = (Y, zc) => VY + ((CAM_H - Y) * PF) / zc;

    function frameCanvas(r) {
      const c = document.createElement('canvas'); c.width = r[2]; c.height = r[3];
      c.getContext('2d').drawImage(at.img, r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]);
      return c;
    }
    // half-size steps with a box filter, then hard alpha again (pixel art has no soft edges)
    function halve(src) {
      const w = Math.max(1, src.width >> 1), h = Math.max(1, src.height >> 1);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const cg = c.getContext('2d'); cg.imageSmoothingEnabled = true; cg.imageSmoothingQuality = 'high';
      cg.drawImage(src, 0, 0, w, h);
      try {
        const d = cg.getImageData(0, 0, w, h), a = d.data;
        for (let i = 3; i < a.length; i += 4) {
          if (a[i] < 110) { a[i] = 0; continue; }
          const k = 255 / a[i]; a[i - 3] = Math.min(255, a[i - 3] * k); a[i - 2] = Math.min(255, a[i - 2] * k); a[i - 1] = Math.min(255, a[i - 1] * k); a[i] = 255;
        }
        cg.putImageData(d, 0, 0);
      } catch (e) { /* tainted canvas: keep the soft version */ }
      return c;
    }
    function sprite(name, i, w) {
      const key = name + '|' + i;
      if (!mips[key]) {
        const fr = at.rects[name][i % at.rects[name].length], l0 = frameCanvas(fr), l = [l0];
        while (l.length < 5 && l[l.length - 1].width > 8) l.push(halve(l[l.length - 1]));
        mips[key] = l;
      }
      const sk = key + '|' + w;
      let c = sized.get(sk);
      if (!c) {
        const l = mips[key];
        let src = l[0];
        for (const m of l) if (m.width >= w) src = m; // the smallest level still at least w wide
        const h = Math.max(1, Math.round((w * l[0].height) / l[0].width));
        c = document.createElement('canvas'); c.width = w; c.height = h;
        const cg = c.getContext('2d'); cg.imageSmoothingEnabled = false;
        cg.drawImage(src, 0, 0, w, h);
        if (sized.size > 900) sized.clear();
        sized.set(sk, c);
      }
      return c;
    }

    function avgRow(img, y) {
      const c = document.createElement('canvas'); c.width = img.width; c.height = 1;
      const cg = c.getContext('2d'); cg.drawImage(img, 0, -y);
      const d = cg.getImageData(0, 0, img.width, 1).data; let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return `rgb(${(r / n) | 0},${(g / n) | 0},${(b / n) | 0})`;
    }
    // the road below the picture (tall portrait screens): each row samples the picture's last rows, pulled
    // toward the vanishing point, so the rails carry on in straight lines
    function buildExt(rows) {
      ext = null;
      if (rows <= 0) return;
      try {
        const c = document.createElement('canvas'); c.width = ART_W; c.height = ART_H;
        const cg = c.getContext('2d'); cg.drawImage(back, 0, 0);
        const src = cg.getImageData(0, 0, ART_W, ART_H).data;
        const e = document.createElement('canvas'); e.width = ART_W; e.height = rows;
        const eg = e.getContext('2d'), out = eg.createImageData(ART_W, rows), o = out.data;
        for (let j = 0; j < rows; j++) {
          const Y = ART_H + j, sy0 = ART_H - 10 + (j % 9), k = (sy0 - VY) / (Y - VY), dark = 1 - Math.min(0.45, j / rows * 0.5);
          for (let x = 0; x < ART_W; x++) {
            const s = clamp(Math.round(VX + (x - VX) * k), 0, ART_W - 1), si = (sy0 * ART_W + s) * 4, oi = (j * ART_W + x) * 4;
            o[oi] = src[si] * dark; o[oi + 1] = src[si + 1] * dark; o[oi + 2] = src[si + 2] * dark; o[oi + 3] = 255;
          }
        }
        eg.putImageData(out, 0, 0);
        ext = e;
      } catch (err) { ext = null; }
    }

    const mode = {
      lanes: 3,
      maxW: ART_W,
      behind: 4,
      async load() {
        [at, back] = await Promise.all([K.loadAtlas('px/rail-sprites'), K.loadImg('px/rail-boulevard.png')]);
        try { skyTop = avgRow(back, 0); } catch (e) { /* keep the default */ }
      },
      resize(w, h, o) {
        W = w; H = h; portrait = o.portrait;
        const feet = VY + (CAM_H * PF) / RZ; // the runner's feet on the picture (row 290)
        oy = portrait ? Math.round(H * 0.64) - Math.round(feet) : H - ART_H;
        buildExt(H - (oy + ART_H));
      },
      reset(S) { parts = []; tramZ = S.dist + 16; S.nextRow = S.dist + 34; },
      spawn(S) {
        while (S.nextRow < S.dist + FAR) {
          const r = S.rnd, z = S.nextRow, lvl = clamp(S.t / 90, 0, 1);
          const free = (r() * 3) | 0, pat = r();
          const put = (type, lane, dz) => S.ents.push({ type, lane, z: z + (dz || 0), hit: false, ph: r() * 6 });
          const sparkLine = (lane, n, arc) => { for (let i = 0; i < n; i++) S.ents.push({ type: 'spark', lane, z: z - 6 + i * 2.6, y: arc ? 1 + Math.sin((i / (n - 1)) * Math.PI) * 1.7 : 1, ph: i, hit: false }); };
          const obstacle = () => { const k = r(); return k < 0.42 ? 'barrier' : k < 0.75 ? 'drone' : 'puddle'; };
          if (pat < 0.3) { // one obstacle, sparks next to it
            const lane = (free + 1 + ((r() * 2) | 0)) % 3, ty = obstacle();
            put(ty, lane);
            if (ty === 'barrier' && r() < 0.5) sparkLine(lane, 5, true); else sparkLine(free, 5, false);
          } else if (pat < 0.62 + lvl * 0.1) { // two tracks blocked, one free
            for (let l = 0; l < 3; l++) if (l !== free) put(obstacle(), l);
            sparkLine(free, 4, false);
          } else if (pat < 0.8) { // a wall of one kind: everyone jumps, or everyone slides
            const ty = r() < 0.55 ? 'barrier' : 'drone';
            for (let l = 0; l < 3; l++) put(ty, l);
            if (ty === 'barrier') sparkLine(free, 5, true);
          } else { // puddles and a spark trail weaving through
            for (let l = 0; l < 3; l++) if (r() < 0.6) put('puddle', l, r() * 4);
            sparkLine(free, 6, false);
          }
          S.nextRow += S.speed * (1.45 - lvl * 0.63) + 6 + r() * 6;
        }
      },
      step(S, dt) {
        anim += dt * Math.max(5, S.speed) * 1.1;
        // the tram waits ahead on the title screen, then pulls away down the boulevard
        if (S.attract) tramZ = S.dist + 16;
        else if (tramZ - S.dist < FAR + 20) tramZ += (S.speed + 3 + S.t * 1.5) * dt;
        // the camera follows the runner across the tracks (only when the picture is wider than the screen)
        const want = ART_W <= W ? (W - ART_W) / 2 : clamp(W / 2 - VX - (S.x * PF) / RZ * (portrait ? 1 : 0.6), W - ART_W, 0);
        pan += (want - pan) * Math.min(1, 8 * dt);
        if (Math.abs(want - pan) > 400) pan = want;
        for (const p of parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
        parts = parts.filter((p) => p.life > 0);
      },
      event(kind, e, S) {
        const n = kind === 'spark' ? 10 : kind === 'splash' ? 14 : kind === 'hit' ? 12 : 5;
        const c = kind === 'spark' ? ['#ff7cc8', '#ffd98a'] : kind === 'splash' ? ['#7cf3ff', '#c9f8ff'] : kind === 'hit' ? ['#ff2a55', '#ffd98a'] : ['#b9a6e8'];
        const x = sx(S.x, RZ), y = sy(kind === 'spark' ? S.y + 0.9 : kind === 'hit' ? 0.8 : 0, RZ);
        for (let i = 0; i < n; i++) parts.push({ x: x + (Math.random() - 0.5) * 24, y, vx: (Math.random() - 0.5) * 140, vy: -50 - Math.random() * 120, life: 0.35 + Math.random() * 0.3, c: c[i % c.length] });
      },
      render(g, S, dt, phase) {
        bgX = Math.round(pan);
        K.skyFill(g, skyTop, oy + 1);
        g.drawImage(back, bgX, oy);
        if (ext) g.drawImage(ext, bgX, oy + ART_H);
        g.save(); g.translate(bgX, oy);
        drawGlints(g, S);
        // everything on the street, far to near, the runner among them
        const list = [];
        for (const e of S.ents) {
          if (e.hit && e.type !== 'puddle') continue;
          const zc = e.z - S.dist + RZ;
          if (zc > 1.8 && zc < FAR + RZ) list.push([zc, e]);
        }
        const tz = tramZ - S.dist + RZ;
        if (tz > 2 && tz < FAR + 18) list.push([tz, 'tram']);
        list.push([RZ, 'runner']);
        list.sort((a, b) => b[0] - a[0]);
        for (const [zc, it] of list) {
          if (it === 'runner') { if (!(S.invuln > 0 && S.hitT <= 0 && Math.floor(S.t * 10) % 2)) drawRunner(g, S); }
          else if (it === 'tram') put(g, 'tram', 0, 0, 0, zc, 1);
          else drawEnt(g, it, zc, S.t);
        }
        for (const p of parts) { g.fillStyle = p.c; g.fillRect(Math.round(p.x), Math.round(p.y), 2, 2); }
        g.restore();
        K.drawRain(g, dt, 1);
      },
    };

    // a sprite standing on the street at (X, Y) metres, zc metres from the camera
    function put(g, name, i, X, Y, zc, lift) {
      const w = Math.max(1, Math.round((SIZE[name] * PF) / zc));
      const c = sprite(name, i, w);
      const x = Math.round(sx(X, zc) - w / 2), y = Math.round(sy(Y, zc) - c.height * (lift == null ? 1 : lift));
      const fade = clamp((FAR + RZ - zc) / 18, 0, 1);
      if (fade < 1) g.globalAlpha = fade;
      g.drawImage(c, x, y);
      g.globalAlpha = 1;
    }
    function drawEnt(g, e, zc, t) {
      const X = LANES[e.lane];
      if (e.type === 'barrier') put(g, 'barrier', 0, X, 0, zc);
      else if (e.type === 'puddle') put(g, 'puddle', 0, X, 0, zc, 0.6);
      else if (e.type === 'drone') put(g, 'drone', Math.floor(t * 10 + e.ph) % 2, X, 1.2 + Math.sin(t * 5 + e.ph) * 0.05, zc);
      else if (e.type === 'spark') put(g, 'spark', Math.floor(t * 8 + e.ph) % 4, X, e.y * 0.8 - 0.2, zc, 0.5);
    }
    // light running along the rails toward the camera: the sense of speed on a still picture
    function drawGlints(g, S) {
      const step = 4, off = S.dist % step;
      for (let k = 0; k < 22; k++) {
        const z1 = k * step - off + 1.2, z0 = z1 + 0.9;
        if (z1 < 0.9) continue;
        const a = clamp((FAR - z1) / 40, 0, 1) * 0.75;
        g.fillStyle = `rgba(255,214,150,${a.toFixed(3)})`;
        for (const X of RAILS) {
          const xa = sx(X, z0), ya = sy(0, z0), xb = sx(X, z1), yb = sy(0, z1);
          const n = Math.max(1, Math.round(yb - ya));
          for (let i = 0; i <= n; i++) { const u = i / n; g.fillRect(Math.round(xa + (xb - xa) * u), Math.round(ya + (yb - ya) * u), z1 < 12 ? 2 : 1, 1); }
        }
      }
    }
    function drawRunner(g, S) {
      let name = 'run', i = Math.floor(anim) % 8;
      const dx = LANES[S.lane] - S.x;
      if (S.hitT > 0) { name = 'hit'; i = 0; }
      else if (S.slide > 0) { name = 'slide'; i = 0; }
      else if (S.y > 0) { name = S.air < 0.07 ? 'crouch' : S.vy > 3 ? 'rise' : S.vy > -3 ? 'up' : 'air'; i = 0; }
      else if (S.land > 0) { name = 'land'; i = 0; }
      else if (Math.abs(dx) > 0.25) { name = dx < 0 ? 'leanL' : 'leanR'; i = 0; }
      const x = Math.round(sx(S.x, RZ)), feet = Math.round(sy(0, RZ));
      // shadow on the street, smaller in the air
      const sw = Math.max(10, 34 - Math.round(S.y * 8));
      g.fillStyle = 'rgba(7,6,13,.5)';
      g.fillRect(x - (sw >> 1), feet - 1, sw, 3); g.fillRect(x - (sw >> 1) + 3, feet - 2, sw - 6, 5);
      spr(g, at, name, i, x, feet - Math.round((S.y * PF) / RZ));
    }
    return mode;
  };
})();

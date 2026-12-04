// ============================================================================
// Night Line, "Side run": the boulevard seen from the side, running left to right
// on the tram rails. Parallax: far sky and skyline, the shopfronts (with the
// city's app names on their blank neon signs), the pavement and rails, now and
// then a lamp post in front. A tram passes on the far rail.
// Registered on TramRun.modes by name; the core (tram-run.js) loads it on demand.
// Art: px/side-*.png, sliced from ai/egg/pixel/ by tools/egg_pixel.py.
// ============================================================================
(function () {
  'use strict';
  window.TramRun = window.TramRun || { modes: {} };
  window.TramRun.modes = window.TramRun.modes || {};
  window.TramRun.modes.side = function (K) {
    const { clamp, font, spr } = K;
    const ART_H = 304, GROUND = 284, FAR_RAIL = 272; // scene rows: the runner's feet, the far rail
    const FACADE_H = 241; // the facade layer's height; the ground layer starts there
    // blank neon sign frames in side-facade.png (inner dark area: x, y, w, h), measured by tools/egg_pixel.py
    const SIGNS = [[102, 168, 48, 8], [241, 165, 58, 10], [377, 168, 48, 8], [512, 168, 54, 8]];
    const P = { far: 0.1, facade: 0.55, ground: 1, front: 1.35 }; // parallax
    const YPX = 44; // pixels per metre of jump height
    let at, far, facade, ground, W = 0, H = 0, top = 0, runX = 0, PXM = 16, portrait = false;
    let skyTop = '#120b26', names = [], parts = [], tram = null, tramWait = 6, anim = 0;

    function avgRow(img, y) {
      const c = document.createElement('canvas'); c.width = img.width; c.height = 1;
      const cg = c.getContext('2d'); cg.drawImage(img, 0, -y);
      const d = cg.getImageData(0, 0, img.width, 1).data; let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return `rgb(${(r / n) | 0},${(g / n) | 0},${(b / n) | 0})`;
    }

    const mode = {
      lanes: 1,
      behind: 12, // metres of world kept behind the runner (things scroll off the left edge)
      async load() {
        [at, far, facade, ground] = await Promise.all([K.loadAtlas('px/side-sprites'), K.loadImg('px/side-far.png'), K.loadImg('px/side-facade.png'), K.loadImg('px/side-ground.png')]);
        try { skyTop = avgRow(far, 0); } catch (e) { /* keep the default */ }
        names = (K.C.signs || []).filter((s) => s && s.name).map((s) => ({ text: String(s.name), color: s.color || '#7cf3ff' }));
      },
      resize(w, h, o) {
        W = w; H = h; portrait = o.portrait;
        // the art is 304 rows: landscape crops or extends the sky; portrait puts the street lower and shows more sky
        top = portrait ? Math.round(H * 0.68) - GROUND : H - ART_H;
        runX = Math.round(W * (portrait ? 0.2 : 0.22));
        PXM = clamp(W / 30, 8, 16); // fewer pixels per metre on narrow screens, so there is as much time to react
      },
      reset(S) { parts = []; tram = null; tramWait = S.attract ? 1 : 8; S.nextRow = 26; },
      spawn(S) {
        const ahead = (W - runX) / PXM + 14;
        while (S.nextRow < S.dist + ahead) {
          const r = S.rnd, z = S.nextRow, lvl = clamp(S.t / 90, 0, 1);
          const put = (type, dz) => S.ents.push({ type, lane: 0, z: z + (dz || 0), hit: false, ph: r() * 6 });
          const sparks = (n, y0, arc, dz) => { for (let i = 0; i < n; i++) S.ents.push({ type: 'spark', lane: 0, z: z + (dz || 0) + (i - (n - 1) / 2) * 1.6, y: y0 + (arc ? Math.sin((i / (n - 1)) * Math.PI) * 1.6 : 0), ph: i, hit: false }); };
          const k = r();
          if (k < 0.34) { put('barrier'); if (r() < 0.6) sparks(5, 1, true); }
          else if (k < 0.6) { put('drone'); if (r() < 0.5) sparks(3, 0.5, false); }
          else if (k < 0.78) { put('puddle'); if (r() < 0.5) sparks(4, 1, true); }
          else if (k < 0.9 && lvl > 0.15) { put('barrier'); put('drone', S.speed * 0.85 + 4); } // jump, then slide
          else sparks(5, 1, false);
          S.nextRow += S.speed * (1.25 - lvl * 0.3) + 5 + r() * 7;
        }
      },
      step(S, dt) {
        anim += dt * Math.max(5, S.speed) * 1.2;
        // a tram on the far rail: it overtakes, or comes the other way
        if (!tram) {
          tramWait -= dt;
          if (tramWait <= 0) { const over = Math.random() < 0.6; tram = { over, x: over ? -260 : W + 260 }; }
        } else {
          const rel = tram.over ? 5 : -(S.speed + 9); // m/s relative to the runner
          tram.x += rel * PXM * 0.9 * dt;
          if (tram.x < -300 || tram.x > W + 300) { tram = null; tramWait = 12 + Math.random() * 14; }
        }
        for (const p of parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
        parts = parts.filter((p) => p.life > 0);
      },
      event(kind, e, S) {
        const n = kind === 'spark' ? 8 : kind === 'splash' ? 12 : kind === 'hit' ? 10 : 4;
        const c = kind === 'spark' ? ['#ff7cc8', '#ffd98a'] : kind === 'splash' ? ['#7cf3ff', '#c9f8ff'] : kind === 'hit' ? ['#ff2a55', '#ffd98a'] : ['#b9a6e8'];
        const x = runX + 4, y = top + (kind === 'spark' && e ? sparkY(e) : GROUND - (kind === 'hit' ? 20 : 2));
        for (let i = 0; i < n; i++) parts.push({ x: x + (Math.random() - 0.5) * 10, y, vx: (Math.random() - 0.6) * 120, vy: -40 - Math.random() * 110, life: 0.35 + Math.random() * 0.25, c: c[i % c.length] });
      },
      render(g, S, dt, phase) {
        const cam = S.dist * PXM;
        // sky above the art (tall screens), then the far layer
        K.skyFill(g, skyTop, top + 2);
        tile(g, far, cam * P.far, top);
        tile(g, facade, cam * P.facade, top);
        drawSigns(g, cam * P.facade, S.t);
        tile(g, ground, cam * P.ground, top + FACADE_H);
        // below the art (portrait): the wet street mirrors the shopfronts
        const bot = top + ART_H;
        if (bot < H) {
          g.fillStyle = '#0b0818'; g.fillRect(0, bot, W, H - bot);
          g.save(); g.translate(0, bot * 2); g.scale(1, -1);
          g.globalAlpha = 0.5; tile(g, ground, cam * P.ground, top + FACADE_H);
          g.globalAlpha = 0.3; tile(g, facade, cam * P.facade, top);
          g.restore(); g.globalAlpha = 1;
          g.fillStyle = 'rgba(11,8,24,.35)';
          for (let y = bot + 2; y < H; y += 3) g.fillRect(0, y, W, 1); // ripples
        }
        if (tram) spr(g, at, 'tram', 0, Math.round(tram.x), top + FAR_RAIL, !tram.over);
        // things on the rail, then the runner (and their reflections on the wet street)
        for (const e of S.ents) {
          if (e.hit && e.type !== 'puddle') continue;
          const x = Math.round(runX + (e.z - S.dist) * PXM);
          if (x < -60 || x > W + 60) continue;
          drawEnt(g, e, x, S.t);
        }
        if (!(S.invuln > 0 && S.hitT <= 0 && Math.floor(S.t * 10) % 2)) drawRunner(g, S, phase);
        for (const p of parts) { g.fillStyle = p.c; g.fillRect(Math.round(p.x), Math.round(p.y), 2, 2); }
        // a lamp post close to the eye now and then
        const fx = cam * P.front, period = 1100;
        for (let k = Math.floor(fx / period) - 1; k <= Math.floor((fx + W) / period) + 1; k++) {
          const x = Math.round(k * period + 640 - fx);
          if (x > -80 && x < W + 80) { g.globalAlpha = 0.6; spr(g, at, 'lamp', 0, x, top + ART_H + 24); g.globalAlpha = 1; }
        }
        K.drawRain(g, dt, 1);
        if (top < 0) return; // nothing else to cover
      },
      layout: () => ({ runX, ground: top + GROUND, pxm: PXM }),
    };

    function tile(g, img, off, y) {
      const w = img.width, o = ((Math.round(off) % w) + w) % w;
      for (let x = -o; x < W; x += w) g.drawImage(img, x, y);
    }
    // the app names, in the pixel font, on the blank neon frames; long names scroll like a ticker
    function drawSigns(g, off, t) {
      if (!names.length) return;
      const w = facade.width, k0 = Math.floor(off / w) - 1, k1 = Math.floor((off + W) / w) + 1;
      for (let k = k0; k <= k1; k++) {
        for (let j = 0; j < SIGNS.length; j++) {
          const [sx, sy, sw, sh] = SIGNS[j], x = Math.round(k * w + sx - off), y = top + sy;
          if (x + sw < 0 || x > W) continue;
          const n = names[(((k * SIGNS.length + j) % names.length) + names.length) % names.length];
          const tw = font.width(n.text), ty = y + Math.floor((sh - 5) / 2);
          g.save(); g.beginPath(); g.rect(x, y, sw, sh); g.clip();
          const xs = [x + Math.floor((sw - tw) / 2)];
          if (tw > sw - 2) { const span = tw + 12, o = Math.floor(t * 14 + j * 9) % span; xs[0] = x + 2 - o; xs.push(xs[0] + span); } // a ticker, end to end
          const img = signImg(n);
          for (const tx of xs) g.drawImage(img, tx - 1, ty - 1);
          g.restore();
        }
      }
    }
    // a name in neon: a soft one-pixel halo in the app's colour around a near-white core tinted with it
    const signCache = new Map();
    function signImg(n) {
      const key = n.text + n.color;
      let c = signCache.get(key);
      if (!c) {
        c = document.createElement('canvas'); c.width = font.width(n.text) + 2; c.height = 7;
        const cg = c.getContext('2d');
        cg.globalAlpha = 0.35; for (const [dx, dy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) font.text(cg, n.text, dx, dy, n.color);
        cg.globalAlpha = 1; font.text(cg, n.text, 1, 1, '#fff7fb');
        cg.globalAlpha = 0.55; font.text(cg, n.text, 1, 1, n.color);
        signCache.set(key, c);
      }
      return c;
    }
    const sparkY = (e) => GROUND - Math.round(e.y * YPX * 0.75) - 10;
    function drawEnt(g, e, x, t) {
      if (e.type === 'barrier') spr(g, at, 'barrier', 0, x, top + GROUND + 1);
      else if (e.type === 'puddle') spr(g, at, 'puddle', 0, x, top + GROUND + 4);
      else if (e.type === 'drone') spr(g, at, 'drone', Math.floor(t * 10 + e.ph) % 2, x, top + GROUND - 30 + Math.round(Math.sin(t * 5 + e.ph) * 2));
      else if (e.type === 'spark') {
        const fr = Math.floor(t * 8 + e.ph) % 4;
        const r = at.rects.spark[fr];
        spr(g, at, 'spark', fr, x, top + sparkY(e) + Math.round(r[3] / 2));
      }
    }
    function drawRunner(g, S, phase) {
      let name = 'run', i = Math.floor(anim) % 8;
      if (S.hitT > 0) { name = 'hit'; i = 0; }
      else if (S.slide > 0) { name = 'slide'; i = Math.floor(S.t * 8) % 2; }
      else if (S.y > 0) { name = S.air < 0.08 ? 'takeoff' : S.vy > 1.5 ? 'rise' : 'fall'; i = 0; }
      else if (S.land > 0) { name = 'land'; i = 0; }
      const fy = top + GROUND - Math.round(S.y * YPX);
      // reflection on the wet street
      g.save(); g.globalAlpha = 0.16; g.translate(0, (top + GROUND) * 2 + 1); g.scale(1, -1);
      spr(g, at, name, i, runX, fy); g.restore();
      // shadow
      g.fillStyle = 'rgba(7,6,13,.45)';
      const sw = Math.max(6, 18 - Math.round(S.y * 4));
      g.fillRect(runX - (sw >> 1), top + GROUND, sw, 2);
      spr(g, at, name, i, runX, fy);
    }
    return mode;
  };
})();

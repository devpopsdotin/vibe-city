// ============================================================================
// Night Line: the tram Easter egg of Vibe City. Loaded by src/js/12-egg.js only
// after the visitor boards the tram (or opens ?egg=tram), never with the page.
//
//   1. the ride: a still of the tram interior (egg.json, transition) with a slow
//      push-in, rain on the windows and city lights passing, 3-4 s, skippable.
//      egg.json can name a clip instead; the still stays as its fallback.
//   2. the run: an endless runner in pixel art, drawn on a small canvas that is
//      scaled up by a whole number with image-rendering: pixelated.
//
// The run is a side-scroller: left to right on the tram rails of the boulevard,
// jumping barriers and puddles, sliding under drones, grabbing sparks. Sections:
// pixel font, kit (images, sprites, rain, sky), rules, sound, size, HUD, pixel
// effects (makeFx, after pixelfx: see NOTICE-pixelfx.md), the street (scene),
// menus, input, ride, loop.
//
// window.TramRun.open(ctx) → Promise; ctx comes from 12-egg.js:
//   { base, reduceMotion, signs: [{ name, color, domain }], site, veil, sound: { on, toggle() }, close() }
// ============================================================================
(function () {
  'use strict';
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const BEST_KEY = 'vc-tram-best';
  const readBest = () => { try { return +localStorage.getItem(BEST_KEY) || 0; } catch (e) { return 0; } };
  const writeBest = (v) => { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* private mode */ } };

  // ---------- defaults (egg.json overrides) ----------
  const DEF = {
    transition: { still: 'interior.webp', clip: null, seconds: 3.6, focus: [0.5, 0.55], push: 1.14 },
    game: { startSpeed: 12, maxSpeed: 29, accel: 0.16, hearts: 3 },
  };

  // ---------- pixel font: 5 px high, drawn for this game (glyph rows top to bottom, width = length / 5) ----------
  const GLYPHS = {
    A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
    F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '11111', J: '001001001101010',
    K: '101101110101101', L: '100100100100111', M: '1000111011101011000110001', N: '10011101101110011001',
    O: '010101101101010', P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110',
    T: '111010010010010', U: '101101101101111', V: '101101101010010', W: '1000110001101011101110001', X: '101101010101101',
    Y: '101101010010010', Z: '111001010100111',
    0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110', 4: '101101111001001',
    5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001110',
    ' ': '0000000000', '.': '00001', ',': '0000101010', '-': '000000111000000', ':': '01010', '!': '11101', "'": '11000',
    '&': '010101010101011', '/': '001001010100100', '?': '110001010000010', '+': '000010111010000',
  };
  const GW = {};
  for (const k in GLYPHS) GW[k] = GLYPHS[k].length / 5;
  const norm = (s) => String(s).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const font = {
    width(s, sc) { s = norm(s); let w = 0; for (const ch of s) w += (GW[ch] || 3) + 1; return Math.max(0, w - 1) * (sc || 1); },
    // draws text with its top-left at x, y (logical pixels), sc whole-pixel scale
    text(g, s, x, y, color, sc) {
      sc = sc || 1; s = norm(s); g.fillStyle = color; x = Math.round(x); y = Math.round(y);
      for (const ch of s) {
        const gl = GLYPHS[ch] || GLYPHS['?'], w = gl.length / 5;
        for (let i = 0; i < gl.length; i++) if (gl.charCodeAt(i) === 49) g.fillRect(x + (i % w) * sc, y + ((i / w) | 0) * sc, sc, sc);
        x += (w + 1) * sc;
      }
      return x;
    },
    // a crisp text image for the DOM menus (scaled up with image-rendering: pixelated)
    canvas(s, color, glow) {
      const w = font.width(s) + 2, c = document.createElement('canvas'); c.width = w; c.height = 7;
      const cg = c.getContext('2d');
      if (glow) font.text(cg, s, 0, 1, glow); // a hard one-pixel shadow underneath
      font.text(cg, s, 0, 0, color);
      return c;
    },
  };
  // small icons in the same grid: a heart (7x6) and a spark (5x5)
  const ICONS = {
    heart: [7, '011011011111111111111011111000111000001000'], spark: [5, '0010001110111110111000100'],
    up: [7, '00000000001000001110001111101111111'], down: [7, '11111110111110001110000010000000000'],
  };
  function icon(g, name, x, y, color, sc) {
    const [w, bits] = ICONS[name]; sc = sc || 1; g.fillStyle = color;
    for (let i = 0; i < bits.length; i++) if (bits.charCodeAt(i) === 49) g.fillRect(Math.round(x) + (i % w) * sc, Math.round(y) + ((i / w) | 0) * sc, sc, sc);
  }

  const CSS = `
.trun { position: fixed; inset: 0; z-index: 70; background: #07060d; color: #f2f0f7; overflow: hidden; touch-action: none;
  -webkit-user-select: none; user-select: none; font: 15px/1.4 "JetBrains Mono", ui-monospace, monospace; }
.trun canvas.tr-game { position: absolute; top: 0; left: 0; display: block; image-rendering: pixelated; image-rendering: crisp-edges; }
.trun img.tr-px, .trun canvas.tr-px { image-rendering: pixelated; image-rendering: crisp-edges; display: block; }
.tr-ride { position: absolute; inset: 0; z-index: 5; overflow: hidden; background: #07060d; transition: opacity .45s ease; }
.tr-ride.out { opacity: 0; pointer-events: none; }
.tr-ride .tr-pic { position: absolute; inset: -3%; width: 106%; height: 106%; object-fit: cover; transform-origin: var(--fx, 50%) var(--fy, 55%);
  animation: tr-push var(--dur, 3.6s) cubic-bezier(.35,.05,.4,1) both, tr-sway 1.7s ease-in-out infinite alternate; }
@keyframes tr-push { from { transform: scale(1) translateY(0); } to { transform: scale(var(--push, 1.14)) translateY(-1%); } }
@keyframes tr-sway { from { translate: 0 0; } to { translate: 0 .5%; } }
.tr-ride canvas { position: absolute; inset: 0; width: 100%; height: 100%; mix-blend-mode: screen; pointer-events: none; }
.tr-ride .tr-glow { position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(circle at 50% 45%, transparent 35%, rgba(7,6,13,.55) 100%); }
.tr-ride .tr-fade { position: absolute; inset: 0; background: #07060d; pointer-events: none; animation: tr-fade var(--dur, 3.6s) linear both; }
@keyframes tr-fade { 0% { opacity: 1; } 12% { opacity: 0; } 82% { opacity: 0; } 100% { opacity: 1; } }
.tr-btn { appearance: none; border: 2px solid #f2f0f7; border-radius: 0; background: #120d22; color: #f2f0f7; cursor: pointer;
  font: 700 12px/1 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .12em; text-transform: uppercase; padding: 9px 13px;
  box-shadow: 3px 3px 0 #07060d, inset -2px -2px 0 rgba(255,255,255,.08); }
.tr-btn:hover { border-color: #ffd98a; color: #ffe3a3; }
.tr-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #07060d; }
.tr-btn:focus-visible { outline: 2px solid #ffd98a; outline-offset: 3px; }
.tr-btn.go { background: #ff2a8a; border-color: #ffd0e6; color: #fff; font-size: 13px; padding: 12px 18px; }
.tr-btn.go:hover { background: #ff4fa0; color: #fff; }
.tr-btn[aria-busy="true"] { opacity: .6; cursor: progress; }
.tr-skip { position: absolute; z-index: 6; right: max(16px, env(safe-area-inset-right)); bottom: calc(env(safe-area-inset-bottom) + 22px); }
.tr-hud { position: absolute; top: 0; right: 0; z-index: 3; pointer-events: none; padding: calc(env(safe-area-inset-top) + 10px) max(12px, env(safe-area-inset-right)) 0 0; }
.tr-hud > * { pointer-events: auto; }
.tr-tools { display: flex; gap: 6px; }
.tr-tools .tr-btn { padding: 7px 9px; font-size: 11px; }
.tr-card { position: absolute; inset: 0; z-index: 4; display: grid; place-items: center; padding: 16px; background: rgba(7,6,13,.4); }
.tr-card[hidden] { display: none; }
.tr-panel { width: min(100%, 430px); display: grid; gap: 12px; padding: 20px 18px 18px; background: #0d0a1a; border: 2px solid #f2f0f7;
  box-shadow: 6px 6px 0 rgba(7,6,13,.85), inset 0 0 0 2px #2a1f4a; }
.tr-kick { margin: 0; font: 700 11px/1.2 "JetBrains Mono", monospace; letter-spacing: .16em; text-transform: uppercase; color: #ffd98a; }
.tr-title { margin: 0; line-height: 0; }
.tr-title canvas { height: calc(var(--px, 6) * 7px); width: auto; max-width: 100%; }
.tr-lede { margin: 0; color: #cfc9e6; font-size: 13px; line-height: 1.5; }
.tr-keys { margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; font-size: 12px; color: #a09bb8; }
.tr-keys kbd { font: 700 11px/1.6 "JetBrains Mono", monospace; color: #f2f0f7; white-space: nowrap; }
.tr-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.tr-stats div { display: grid; gap: 6px; padding: 8px 10px; background: #160f2c; border: 2px solid #2a1f4a; }
.tr-stats span { font: 700 10px/1 "JetBrains Mono", monospace; letter-spacing: .12em; text-transform: uppercase; color: #a09bb8; }
.tr-stats canvas { height: 21px; width: auto; }
.tr-acts { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
.tr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.trun .touch-only { display: none; }
.trun .key-only { display: contents; }
@media (hover: none) and (pointer: coarse) { .trun .touch-only { display: contents; } .trun .key-only { display: none; } }
@media (pointer: coarse) { .trun .tr-btn { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .tr-ride .tr-pic { animation: none; } }
`;

  const TramRun = {};
  let C = null; // ctx from 12-egg.js
  let root, cv, g, hud, card, sr, cfg;
  let W = 0, H = 0, SC = 1, DPR = 1; // logical canvas size, whole-number scale in device pixels
  let raf = 0, last = 0, fpsT = 0, fpsN = 0, fps = 0, frameMs = [], overT = 0;
  let phase = 'ride'; // ride | title | run | paused | over | leaving
  let resolveOpen = null;
  let M = null; // the street (makeScene below), once its art is in
  let S = null; // run state

  // ---------- kit: images, sprites, rain, sky (what the street draws with) ----------
  const imgCache = {};
  function loadImg(name) {
    if (!imgCache[name]) {
      imgCache[name] = new Promise((res, rej) => {
        const im = new Image(); im.decoding = 'async';
        im.onload = () => res(im); im.onerror = () => rej(new Error('egg ' + name));
        im.src = C.base + name;
      });
    }
    return imgCache[name];
  }
  async function loadAtlas(name) {
    const [img, rects] = await Promise.all([loadImg(name + '.png'), fetch(C.base + name + '.json').then((r) => { if (!r.ok) throw new Error('egg ' + name); return r.json(); })]);
    return { img, rects };
  }
  // draw atlas frame `name`[i] with its anchor (feet / centre bottom) at x, y; flip mirrors it
  function spr(g2, at, name, i, x, y, flip) {
    const fr = at.rects[name]; if (!fr) return;
    const r = fr[i % fr.length];
    const dx = Math.round(x - (flip ? r[2] - r[4] : r[4])), dy = Math.round(y - r[5]);
    if (flip) { g2.save(); g2.translate(dx + r[2], dy); g2.scale(-1, 1); g2.drawImage(at.img, r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]); g2.restore(); }
    else g2.drawImage(at.img, r[0], r[1], r[2], r[3], dx, dy, r[2], r[3]);
  }
  // falling rain in whole pixels
  let rain = [];
  function drawRain(g2, dt, k, slant) {
    const n = Math.round(W * H / 900 * (k || 1));
    while (rain.length < n) rain.push({ x: Math.random() * (W + 40), y: Math.random() * H, v: 260 + Math.random() * 220, l: 3 + ((Math.random() * 4) | 0) });
    if (rain.length > n) rain.length = n;
    g2.fillStyle = 'rgba(190,180,255,.32)';
    for (const d of rain) {
      d.y += d.v * dt; d.x -= d.v * dt * (slant || 0.18);
      if (d.y > H) { d.y = -6; d.x = Math.random() * (W + 40); }
      const x = Math.round(d.x), y = Math.round(d.y);
      g2.fillRect(x, y, 1, d.l); g2.fillRect(x + 1, y - 2, 1, 2);
    }
  }
  const KIT = { clamp, lerp, rng, font, icon, loadImg, loadAtlas, spr, drawRain, get C() { return C; }, get cfg() { return cfg; } };

  // ---------- the run's rules ----------
  const GRAV = 22, JUMP_V = 8, SLIDE_T = 0.66;
  function newRun(attract) {
    const G = cfg.game;
    S = {
      attract, t: 0, dist: 0, speed: attract ? 6 : G.startSpeed, slow: 0, y: 0, vy: 0, air: 0, land: 0, slide: 0, invuln: 0, hearts: G.hearts, sparks: 0, streak: 0, score: 0,
      ents: [], jumps: 0, slides: 0, nextRow: 30, rnd: rng((Math.random() * 1e9) | 0), shake: 0, over: 0, splash: 0, hitT: 0,
      freeze: 0, hard: 0, bump: 0, lost: -1,
    };
    M.reset(S);
  }
  function act(a) {
    if (phase !== 'run') return;
    if (a === 'jump' && S.y <= 0.001) { S.vy = JUMP_V; S.slide = 0; S.air = 0; S.jumps++; sfx('jump'); M.event('jump', null, S); }
    else if (a === 'slide') { if (S.y > 0.001) S.vy = -14; S.slide = SLIDE_T; S.slides++; sfx('slide'); }
  }
  function hurt() {
    S.hearts--; S.invuln = 1.5; S.hitT = 0.45; S.streak = 0; S.speed = Math.max(cfg.game.startSpeed, S.speed * 0.85);
    // acted out (not with reduced motion): a freeze on contact, longer on the last heart, then the picture shakes
    if (!C.reduceMotion) { S.freeze = S.hearts > 0 ? 0.1 : 0.2; S.shake = 0.3; S.hard = S.hearts > 0 ? 2 : 3; }
    S.lost = S.hearts;
    sfx('hit'); say(S.hearts > 0 ? `Hit. ${S.hearts} ${S.hearts === 1 ? 'heart' : 'hearts'} left.` : 'Out of hearts.');
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { /* ignore */ }
    if (S.hearts <= 0) S.over = 0.9;
  }
  function step(dt) {
    const G = cfg.game;
    S.t += dt;
    if (!S.attract) S.speed = Math.min(G.maxSpeed, S.speed + G.accel * dt);
    const sp = S.speed * (S.slow > 0 ? 0.72 : 1) * (S.over > 0 ? 0.4 : 1);
    S.slow = Math.max(0, S.slow - dt);
    const prev = S.dist;
    S.dist += sp * dt;
    if (S.y > 0 || S.vy > 0) {
      S.vy -= GRAV * dt; S.y += S.vy * dt; S.air += dt;
      if (S.y <= 0) { const v = -S.vy; S.y = 0; S.vy = 0; S.land = 0.12; M.event('land', null, S, v); }
    }
    S.land = Math.max(0, S.land - dt);
    S.slide = Math.max(0, S.slide - dt);
    S.invuln = Math.max(0, S.invuln - dt);
    S.hitT = Math.max(0, S.hitT - dt);
    S.shake = Math.max(0, S.shake - dt);
    S.bump = Math.max(0, S.bump - dt);
    // collisions: whatever the runner passes this frame
    const r0 = prev, r1 = S.dist;
    for (const e of S.ents) {
      if (e.hit || e.z > r1 + 0.6 || e.z < r0 - 0.6) continue;
      if (e.type === 'spark') {
        if (Math.abs(e.y - (S.y + (S.slide > 0 ? 0.5 : 0.9))) < 0.95) { e.hit = true; S.sparks++; S.streak++; S.bump = 0.16; sfx('spark'); M.event('spark', e, S); }
        continue;
      }
      if (e.z > r1 || e.z < r0 - 0.3) continue;
      if (e.type === 'barrier' && S.y < 0.6) { e.hit = true; if (S.invuln <= 0) { hurt(); M.event('hit', e, S); } }
      else if (e.type === 'drone' && S.slide <= 0) { e.hit = true; if (S.invuln <= 0) { hurt(); M.event('hit', e, S); } }
      else if (e.type === 'puddle' && S.y < 0.12) { e.hit = true; S.slow = 0.9; S.streak = 0; S.splash = 0.3; sfx('splash'); M.event('splash', e, S); }
      // a close one (no effect on the rules): a barrier cleared by a hair, a drone ducked at the last moment
      else if (!e.close && ((e.type === 'barrier' && S.y < 0.95) || (e.type === 'drone' && S.slide > SLIDE_T - 0.2))) { e.close = true; M.event('pass', e, S); }
    }
    S.ents = S.ents.filter((e) => e.z > S.dist - M.behind && !(e.hit && e.type === 'spark'));
    if (!S.attract) { S.score = Math.floor(S.dist / 2) + S.sparks * 10; M.spawn(S); }
    M.step(S, dt);
    if (S.over > 0) { S.over -= dt; if (S.over <= 0) gameOver(); }
  }

  // ---------- sound effects (own tiny synth, only when the site's sound is on) ----------
  let ac = null;
  function sfx(kind) {
    if (!C.sound.on) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state !== 'running') ac.resume().catch(() => {});
      const t = ac.currentTime, o = ac.createOscillator(), gn = ac.createGain();
      o.connect(gn).connect(ac.destination);
      const env = (a, d, v) => { gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(v, t + a); gn.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
      // square and triangle waves, short envelopes: a chiptune palette to go with the pixels
      if (kind === 'spark') { o.type = 'square'; o.frequency.setValueAtTime(880 * Math.pow(2, Math.min(S.streak, 12) / 12), t); o.frequency.setValueAtTime(1320 * Math.pow(2, Math.min(S.streak, 12) / 12), t + 0.04); env(0.004, 0.1, 0.05); }
      else if (kind === 'jump') { o.type = 'square'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(560, t + 0.12); env(0.005, 0.12, 0.05); }
      else if (kind === 'slide') { o.type = 'triangle'; o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.2); env(0.01, 0.18, 0.08); }
      else if (kind === 'hit') { o.type = 'square'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3); env(0.005, 0.32, 0.14); }
      else if (kind === 'splash') { o.type = 'triangle'; o.frequency.setValueAtTime(700, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.18); env(0.005, 0.2, 0.08); }
      else if (kind === 'over') { o.type = 'square'; o.frequency.setValueAtTime(440, t); o.frequency.setValueAtTime(330, t + 0.18); o.frequency.setValueAtTime(220, t + 0.36); env(0.01, 0.7, 0.06); }
      o.start(t); o.stop(t + 1);
    } catch (e) { /* no audio */ }
  }

  // ---------- size: a low-res canvas, a whole-number scale ----------
  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    DPR = window.devicePixelRatio || 1;
    const dw = Math.round(vw * DPR), dh = Math.round(vh * DPR);
    // landscape: about 304 logical rows (the art's height); portrait phones: about 240 logical columns
    const portrait = vw / vh < 0.8;
    SC = Math.max(1, Math.round(portrait ? dw / 240 : dh / 304));
    W = Math.ceil(dw / SC); H = Math.ceil(dh / SC);
    cv.width = W; cv.height = H;
    const cssW = (W * SC) / DPR, cssH = (H * SC) / DPR;
    cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
    cv.style.left = Math.round((vw - cssW) / 2) + 'px';
    g.imageSmoothingEnabled = false;
    if (M) M.resize(W, H, { portrait, scale: SC, dpr: DPR });
  }

  // ---------- HUD, drawn on the canvas in the pixel font ----------
  function drawHud() {
    const pad = 6, top = Math.max(6, Math.ceil(10 * DPR / SC));
    const txt = String(S.score).padStart(5, '0'), sc = W >= 200 ? 2 : 1, tw = font.width(txt, sc);
    g.fillStyle = 'rgba(8,6,18,.72)'; g.fillRect(pad - 3, top - 3, Math.max(tw, 50) + 6 + 2, 5 * sc + 6 + 12);
    g.fillStyle = '#ff2a8a'; g.fillRect(pad - 3, top - 3, 2, 5 * sc + 6 + 12);
    font.text(g, txt, pad + 1 + 1, top + 1, '#2a1150', sc);
    font.text(g, txt, pad + 1, top, '#7cf3ff', sc);
    const y2 = top + 5 * sc + 4;
    for (let i = 0; i < cfg.game.hearts; i++) icon(g, 'heart', pad + 1 + i * 9, y2, i < S.hearts ? '#ff2a8a' : 'rgba(242,240,247,.22)');
    if (S.lost >= 0) { M.fx.heart(pad + 1 + S.lost * 9, y2); S.lost = -1; }
    const sx = pad + 1 + cfg.game.hearts * 9 + 3, bump = S.bump > 0 && !C.reduceMotion;
    icon(g, 'spark', sx, y2, bump ? '#ffffff' : '#ff7cc8');
    font.text(g, String(S.sparks), sx + 7, y2 - (bump ? 1 : 0), bump ? '#fff3c4' : '#ffd98a');
    M.fx.drawHud(g);
  }

  function render(dt) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    // the shake after a hit: a kick that rings down (reduced motion never shakes)
    if (S.shake > 0 && !C.reduceMotion) {
      const u = S.shake / 0.3, a = S.hard * u * u;
      g.translate(Math.round(a * Math.cos(S.t * 85)), Math.round(a * 0.6 * Math.sin(S.t * 67)));
    }
    M.render(g, S, dt, phase);
    g.setTransform(1, 0, 0, 1, 0, 0);
    M.fx.drawScreen(g);
    if (phase === 'run' || phase === 'paused' || (phase === 'over' && !S.attract)) drawHud();
  }

  // ---------- pixel effects: what the runner does, and what happens to them, gets a pixel reaction ----------
  // Built the pixelfx way (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch; its particle core
  // adapts Sprite Fusion's open-source pixel art VFX, https://www.spritefusion.com/pixel-art-vfx, MIT, Copyright (c)
  // 2026 Hugo Duprez; see NOTICE-pixelfx.md): particles with real motion (sparks that stretch with speed, fall and
  // bounce; dust that swells and thins; twinkles thrown out that brake and wink), every fade by a 4x4 Bayer
  // threshold rather than a blend, light added on top, and hits acted out: a white hero frame, a freeze on contact,
  // a target that reacts, a recovery. Drawn straight onto the game's small canvas in its own night palette.
  // Reduced motion gets calm versions: no freeze, shake or flash, nothing thrown about, nothing in the background.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  const dith = (x, y, a) => a > BAYER[((y & 3) << 2) | (x & 3)];
  const FXP = { SPARK: 0, GRIT: 1, DUST: 2, TWINK: 3, DROP: 4, STREAK: 5, FLAKE: 6, SPLASH: 7 };
  const FX_MAX = 260; // particles alive at once, whatever happens
  function makeFx(K, calm) {
    const { font } = K;
    const ps = [], lights = [], rings = [], bodies = [], texts = [], hudBits = [], flares = [];
    let W = 0, H = 0, floor = 0, vig = 0, white = 0, dim = 0, iris = -1, irisX = 0, irisY = 0, spawned = 0;
    const R = Math.random, rr = (a, b) => a + (b - a) * R(), pick = (a) => a[(R() * a.length) | 0];
    const vigC = [];
    // a particle: kind, place, speed, life, colours [head, middle, tail], size; w: it belongs to the street and
    // scrolls with it; fl: the floor it bounces on
    function add(k, x, y, vx, vy, life, c, s, w, fl) {
      if (ps.length >= FX_MAX) return null;
      const p = { k, x, y, vx, vy, life, max: life, c, s: s || 1, w: w !== false, fl: fl == null ? floor : fl, ph: R() * 6.3, b: 0 };
      ps.push(p); spawned++;
      return p;
    }
    const light = (x, y, r, c, k, life, w) => { if (lights.length < 24) lights.push({ x, y, r, c, k, life, max: life, w: w !== false }); };
    const ring = (x, y, r0, r1, sy, life, c, delay) => { if (rings.length < 16) rings.push({ x, y, r0, r1, sy, life, max: life, c, d: delay || 0 }); };
    // a soft round light, drawn once per colour, added on top with 'lighter'
    const glowCache = new Map();
    function glowImg(c) {
      let im = glowCache.get(c);
      if (!im) {
        im = document.createElement('canvas'); im.width = im.height = 32;
        const cg = im.getContext('2d'), gr = cg.createRadialGradient(16, 16, 0, 16, 16, 16);
        gr.addColorStop(0, c); gr.addColorStop(0.35, c.replace('rgb(', 'rgba(').replace(')', ',.45)')); gr.addColorStop(1, c.replace('rgb(', 'rgba(').replace(')', ',0)'));
        cg.fillStyle = gr; cg.fillRect(0, 0, 32, 32); glowCache.set(c, im);
      }
      return im;
    }
    // the edges of the screen in the hit colour, dithered, at three strengths (built once per size)
    function buildVig() {
      vigC.length = 0;
      if (calm) return; // reduced motion never flashes the edges
      for (const k of [0.25, 0.45, 0.7]) {
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const cg = c.getContext('2d'), band = Math.max(10, Math.round(Math.min(W, H) * 0.09)), im = cg.createImageData(W, H), px = im.data;
        for (let y = 0; y < H; y++) {
          const dy = Math.min(y, H - 1 - y);
          for (let x = 0; x < W; x++) {
            const d = Math.min(dy, x, W - 1 - x);
            if (d < band && dith(x, y, k * Math.pow(1 - d / band, 1.6))) { const i = (y * W + x) * 4; px[i] = 255; px[i + 1] = 42; px[i + 2] = 85; px[i + 3] = 255; }
          }
        }
        cg.putImageData(im, 0, 0);
        vigC.push(c);
      }
    }
    const fx = {
      resize(w, h, fl) { W = w; H = h; floor = fl; buildVig(); },
      reset() { ps.length = lights.length = rings.length = bodies.length = texts.length = hudBits.length = flares.length = 0; vig = white = dim = 0; iris = -1; },
      get white() { return white; },
      drewWhite() { white = Math.max(0, white - 1); },
      count: () => ({ iris: iris >= 0, parts: ps.length, lights: lights.length, rings: rings.length, bodies: bodies.length, texts: texts.length, flares: flares.length, hud: hudBits.length, vig: vig > 0, white: white > 0, dim, spawned }),

      // ----- what the runner does -----
      jump(x) {
        if (calm) return;
        for (let i = 0; i < 2; i++) add(FXP.DUST, x - 4 - i * 3, floor - 1, -rr(25, 55), -rr(2, 8), rr(0.25, 0.4), ['#9d8cc0', '#6b5a88'], rr(1.5, 2.5));
        for (let i = 0; i < 3; i++) add(FXP.DROP, x - 2, floor - 1, -rr(30, 80), -rr(70, 130), 0.6, ['#c9f8ff', '#7cf3ff']);
      },
      land(x, hard) {
        if (calm) return;
        // dust rolls out along the wet street both ways, a few drops jump up, a hard landing rings the floor
        for (const s of [-1, 1]) for (let i = 0; i < (hard ? 3 : 2); i++) add(FXP.DUST, x + s * rr(3, 7), floor - 1, s * rr(35, 80), -rr(2, 9), rr(0.3, 0.5), ['#e2d8ff', '#9a88cc'], rr(2, hard ? 3.6 : 2.8));
        for (let i = 0; i < (hard ? 7 : 4); i++) { const s = R() < 0.5 ? -1 : 1; add(FXP.DROP, x + s * rr(1, 6), floor - 1, s * rr(15, 70), -rr(70, hard ? 180 : 130), 0.7, ['#ffffff', '#7cf3ff']); }
        if (hard) ring(x, floor, 4, 20, 0.22, 0.32, '#c9b8ff');
      },
      slide(x, dt) { // spray off the wet street while sliding
        if (calm) return;
        if (R() < dt * 45) add(FXP.DROP, x - rr(2, 10), floor - 1, -rr(40, 110), -rr(25, 75), 0.5, ['#c9f8ff', '#7cf3ff']);
      },
      spark(x, y) {
        if (calm) { add(FXP.TWINK, x, y, 0, 0, 0.3, ['#fff7fb', '#ffd98a', '#ff7cc8'], 3); return; }
        // the pickup: a one-frame white cross, a thin ring snapping out ahead of a softer one, twinkles thrown wide
        // that brake, hang and wink out, a pink light pop
        add(FXP.TWINK, x, y, 0, 0, 0.07, ['#ffffff', '#ffffff', '#fff7fb'], 5);
        ring(x, y, 2, 11, 1, 0.2, '#ffd98a');
        ring(x, y, 1, 7, 1, 0.3, '#ff7cc8', 0.04);
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + rr(-0.5, 0.5) - Math.PI / 2, v = rr(80, 150);
          add(FXP.TWINK, x, y, Math.cos(a) * v, Math.sin(a) * v - 20, rr(0.25, 0.42), pick([['#fff7fb', '#ffd98a', '#ff7cc8'], ['#fff7fb', '#ff7cc8', '#b03a8a']]), rr(1.5, 2.5));
        }
        light(x, y, 9, 'rgb(255,124,200)', 0.55, 0.2);
      },
      splash(x) {
        // a crown of drops off the puddle and ripples on the floor (calm: just the ripples, slow)
        if (!calm) {
          for (let i = 0; i < 14; i++) {
            const a = -Math.PI / 2 + rr(-1.15, 1.15), v = rr(80, 210);
            add(FXP.DROP, x + rr(-4, 4), floor - 1, Math.cos(a) * v, Math.sin(a) * v, 0.9, pick([['#ffffff', '#c9f8ff'], ['#c9f8ff', '#7cf3ff'], ['#7cf3ff', '#3aa8c8']]));
          }
          light(x, floor - 4, 10, 'rgb(124,243,255)', 0.35, 0.25);
        }
        ring(x, floor + 1, 4, 22, 0.22, calm ? 0.9 : 0.5, '#7cf3ff');
        ring(x, floor + 1, 2, 14, 0.22, calm ? 1.1 : 0.6, '#c9f8ff', 0.12);
      },
      pass(x, y) { // a close one: air rushing past, a glint where it nearly touched
        if (calm) return;
        for (let i = 0; i < 4; i++) add(FXP.STREAK, x + rr(-6, 10), y + rr(-14, 10), -rr(260, 380), 0, rr(0.12, 0.2), ['rgba(242,240,255,.55)'], rr(8, 16), false);
        add(FXP.TWINK, x + 6, y - 6, 0, 0, 0.18, ['#ffffff', '#c9f8ff', '#7cf3ff'], 3);
      },

      // ----- what happens to the runner: a hit, acted out -----
      // contact x, y; the obstacle (name, frame, feet) that takes the blow and reacts; last: the run is over
      hit(x, y, ob, last) {
        if (calm) { if (ob) bodies.push({ ...ob, vx: 0, vy: 0, a: 0, va: 0, life: 0.6, max: 0.6, rest: true, calm: true }); return; }
        white = 2; vig = last ? 0.4 : 0.28; // the white hero frame: two drawn frames, whatever the frame rate
        flares.push({ x, y, t: 0, aim: -0.18 + rr(-0.08, 0.08) });
        light(x, y, 22, 'rgb(255,217,138)', 0.6, 0.18); light(x, y, 9, 'rgb(255,255,255)', 0.5, 0.08);
        // sparks sprayed on along the blow: they fall, bounce off the street and die; hot chips tumble down
        for (let i = 0; i < 10; i++) {
          const a = -0.25 + rr(-0.75, 0.55), v = rr(150, 300);
          add(FXP.SPARK, x, y, Math.cos(a) * v, Math.sin(a) * v - 40, rr(0.25, 0.5), ['#ffffff', '#ffd98a', '#ff8a2a', '#c9281f']);
        }
        for (let i = 0; i < 6; i++) { const a = rr(-1.4, 0.3), v = rr(60, 160); add(FXP.GRIT, x, y, Math.cos(a) * v, Math.sin(a) * v - rr(30, 80), rr(0.5, 0.8), [pick(['#ffd98a', '#ff8a2a', '#f2f0f7'])]); }
        // the target reacts: knocked forward, tumbling, bouncing on the street, then left lying there
        if (ob) {
          const drone = ob.name === 'drone';
          bodies.push({ ...ob, vx: drone ? rr(170, 210) : rr(210, 250), vy: drone ? -rr(60, 100) : -rr(180, 220), a: 0, va: (drone ? -1 : 1) * rr(10, 14), life: 1.5, max: 1.5, rest: false, smoke: drone ? 0.9 : 0 });
        }
      },
      heart(x, y) { // the lost heart in the HUD flashes white and breaks into pixels
        if (calm) return;
        hudBits.push({ k: 'flash', x, y, life: 0.09 });
        for (let i = 0; i < 8; i++) hudBits.push({ k: 'px', x: x + 1 + (i % 4) * 1.5, y: y + 1 + ((i / 4) | 0) * 2, vx: rr(-40, 40), vy: -rr(20, 70), life: rr(0.35, 0.55), c: i % 3 ? '#ff2a8a' : '#ffd0e6' });
      },
      dim(v) { dim = v; },

      // ----- moments -----
      start(x) {
        if (calm) return;
        ring(x, floor, 3, 30, 0.22, 0.45, '#7cf3ff');
        ring(x, floor, 2, 18, 0.22, 0.5, '#ffffff', 0.08);
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(FXP.DUST, x + s * 3, floor - 1, s * rr(40, 90), -rr(3, 10), rr(0.35, 0.6), ['#9d8cc0', '#6b5a88'], rr(2, 3));
        texts.push({ s: 'GO!', x: x + 4, y: floor - 64, vy: -40, life: 0.6, max: 0.6, c: '#ffffff', glow: '#ff2a8a', sc: 2 });
      },
      best() { // a new best: pixel confetti shot up from both bottom corners, fluttering down behind the card
        if (calm) return;
        const cols = [['#ffd98a', '#b8862e'], ['#ff7cc8', '#b03a8a'], ['#7cf3ff', '#2a8fb0'], ['#ffffff', '#a09bb8']];
        for (let i = 0; i < 80; i++) {
          const s = i % 2 ? -1 : 1;
          add(FXP.FLAKE, s > 0 ? rr(-4, 6) : W - rr(-4, 6), H * rr(0.8, 0.95), s * rr(40, 190), -rr(220, 420), rr(2.2, 3.4), pick(cols), 1, false, H + 10);
        }
        for (let i = 0; i < 6; i++) add(FXP.TWINK, rr(W * 0.1, W * 0.9), rr(H * 0.1, H * 0.6), 0, 0, rr(0.5, 0.9), ['#ffffff', '#ffd98a', '#ff7cc8'], 3, false);
      },
      // the wire over the tram arcs: a jagged white-blue bolt for a frame or two and sparks dropping off
      wire(x, y, vx, fl) {
        if (calm) return;
        flares.push({ x, y, t: 0, bolt: true, seed: R() * 1000 });
        light(x, y - 2, 12, 'rgb(124,243,255)', 0.6, 0.12, false);
        for (let i = 0, n = 3 + ((R() * 4) | 0); i < n; i++) add(FXP.SPARK, x + rr(-2, 2), y, vx + rr(-60, 60), -rr(10, 70), rr(0.35, 0.7), ['#ffffff', '#c9f8ff', '#7cf3ff', '#2a8fb0'], 1, false, fl);
      },
      rain(dt, y0, y1, rate) { // drops landing on the street: tiny crowns
        if (calm) return;
        let n = dt * rate;
        while (n > 0) { if (R() < n) add(FXP.SPLASH, rr(0, W), rr(y0, y1), 0, 0, 0.2, ['rgba(214,206,255,.75)'], 1); n -= 1; }
      },
      speed(dt, k, y0, y1, v) { // speed lines through the air once the run is quick
        if (calm || k <= 0) return;
        if (R() < dt * 14 * k) add(FXP.STREAK, W + 4, rr(y0, y1), -v * rr(1.6, 2.4), 0, 1.2, ['rgba(242,240,255,.28)'], rr(10, 26) * (0.5 + k), false);
      },
      irisClose(x, y) { if (!calm) { iris = 0; irisX = x; irisY = y; } },
      get irisT() { return iris; },

      // ----- time -----
      scroll(dx) { // the street moved dx pixels to the left
        for (const p of ps) if (p.w) p.x -= dx;
        for (const l of lights) if (l.w) l.x -= dx;
        for (const r of rings) r.x -= dx;
        for (const b of bodies) b.x -= dx;
        for (const f of flares) if (!f.bolt) f.x -= dx;
      },
      update(dt) {
        vig = Math.max(0, vig - dt);
        if (iris >= 0) iris += dt;
        for (let i = ps.length - 1; i >= 0; i--) {
          const p = ps[i];
          if ((p.life -= dt) <= 0) { ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
          switch (p.k) {
            case FXP.SPARK: {
              p.vy += 430 * dt; p.vx -= p.vx * 2.2 * dt; p.vy -= p.vy * 2.2 * dt;
              p.x += p.vx * dt; const ny = p.y + p.vy * dt;
              if (p.vy > 0 && ny >= p.fl) { p.y = p.fl - 0.25; p.vy = -p.vy * 0.45; p.vx *= 0.7; } else p.y = ny;
              break;
            }
            case FXP.GRIT: {
              p.vy += 900 * dt; p.vx -= p.vx * 0.8 * dt;
              p.x += p.vx * dt; const ny = p.y + p.vy * dt;
              if (p.vy > 0 && ny >= p.fl) {
                p.y = p.fl - 0.25;
                if (p.vy > 130 && !p.b) { p.b = 1; p.vy = -p.vy * 0.3; p.vx *= 0.5; } else { p.vx = p.vy = 0; p.life = Math.min(p.life, 0.35); }
              } else p.y = ny;
              break;
            }
            case FXP.DROP: {
              p.vy += 760 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
              if (p.vy > 0 && p.y >= p.fl) p.life = 0;
              break;
            }
            case FXP.DUST: p.vx -= p.vx * 4 * dt; p.vy -= p.vy * 4 * dt + 6 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.s += dt * 3; break;
            case FXP.TWINK: p.vx -= p.vx * 6 * dt; p.vy -= p.vy * 6 * dt - 30 * dt; p.x += p.vx * dt; p.y += p.vy * dt; break;
            case FXP.FLAKE: p.vy += (40 - p.vy) * 2.4 * dt; p.vx -= p.vx * 1.6 * dt; p.x += (p.vx + Math.sin(p.ph + p.life * 4) * 14) * dt; p.y += p.vy * dt; if (p.y > p.fl) p.life = 0; break;
            default: p.x += p.vx * dt; p.y += p.vy * dt;
          }
        }
        for (let i = lights.length - 1; i >= 0; i--) if ((lights[i].life -= dt) <= 0) lights.splice(i, 1);
        for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; if (r.d > 0) r.d -= dt; else if ((r.life -= dt) <= 0) rings.splice(i, 1); }
        for (let i = flares.length - 1; i >= 0; i--) if ((flares[i].t += dt) > (flares[i].bolt ? 0.07 : 0.1)) flares.splice(i, 1);
        for (let i = texts.length - 1; i >= 0; i--) { const t = texts[i]; t.y += t.vy * dt; t.vy *= 1 - 2.5 * dt; if ((t.life -= dt) <= 0) texts.splice(i, 1); }
        for (let i = hudBits.length - 1; i >= 0; i--) { const b = hudBits[i]; if (b.k === 'px') { b.vy += 300 * dt; b.x += b.vx * dt; b.y += b.vy * dt; } if ((b.life -= dt) <= 0) hudBits.splice(i, 1); }
        for (let i = bodies.length - 1; i >= 0; i--) {
          const b = bodies[i];
          if ((b.life -= dt) <= 0) { bodies.splice(i, 1); continue; }
          if (b.rest) continue;
          b.vy += 800 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt;
          if (b.smoke > 0 && R() < dt * 30) add(FXP.DUST, b.x, b.y - 8, rr(-10, 10), -rr(10, 25), rr(0.4, 0.7), ['#5c5664', '#2b2630'], rr(1.5, 2.5));
          if (b.y >= b.foot && b.vy > 0) {
            b.y = b.foot;
            if (b.vy > 160) { b.vy = -b.vy * 0.3; b.vx *= 0.5; b.va *= 0.5; for (let k = 0; k < 3; k++) add(FXP.DUST, b.x + rr(-8, 8), floor - 1, rr(-30, 30), -rr(2, 8), rr(0.3, 0.5), ['#9d8cc0', '#6b5a88'], rr(1.5, 2.5)); }
            else { b.vy = b.vx = b.va = 0; b.a = Math.round(b.a / (Math.PI / 2)) * (Math.PI / 2); b.rest = true; b.life = Math.min(b.life, 0.7); }
          }
        }
      },

      // ----- drawing -----
      // back: what goes behind the runner (dust, the floor rings, a knocked obstacle)
      drawBack(g, at) {
        for (const r of rings) {
          if (r.d > 0) continue;
          const u = 1 - r.life / r.max, rad = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - u, 3)), a = 1 - u;
          g.fillStyle = r.c;
          const n = Math.max(12, Math.round(rad * 6.3));
          for (let i = 0; i < n; i++) {
            const an = (i / n) * Math.PI * 2, x = Math.round(r.x + Math.cos(an) * rad), y = Math.round(r.y + Math.sin(an) * rad * r.sy);
            if (dith(x, y, a)) g.fillRect(x, y, 1, 1);
          }
        }
        for (const p of ps) if (p.k === FXP.DUST) dust(g, p);
        for (const b of bodies) {
          const k = b.life / b.max;
          if (b.calm) { g.globalAlpha = k; K.spr(g, at, b.name, b.i, b.x, b.y); g.globalAlpha = 1; continue; }
          if (b.rest && k < 0.4 && Math.floor(b.life * 20) % 2) continue; // lying there, then gone
          const fr = at.rects[b.name][b.i % at.rects[b.name].length], h = fr[3];
          const a = Math.round(b.a / (Math.PI / 8)) * (Math.PI / 8); // turns in whole steps, like hand-drawn frames
          g.save(); g.translate(Math.round(b.x), Math.round(b.y - h / 2)); g.rotate(a);
          K.spr(g, at, b.name, b.i, 0, Math.round(h / 2)); g.restore();
        }
      },
      // front: over the runner
      draw(g) {
        for (const p of ps) {
          if (p.k === FXP.DUST) continue;
          const k = p.life / p.max, x = Math.round(p.x), y = Math.round(p.y);
          switch (p.k) {
            case FXP.SPARK: {
              const sp = Math.hypot(p.vx, p.vy) || 1, ux = p.vx / sp, uy = p.vy / sp, len = Math.min(7, 1 + sp * 0.025);
              const head = k > 0.6 ? p.c[0] : k > 0.3 ? p.c[1] : p.c[2];
              for (let d = 0; d <= len; d += 0.7) {
                g.fillStyle = d < len * 0.45 ? head : k > 0.5 ? p.c[2] : p.c[3];
                g.fillRect(Math.round(p.x - ux * d), Math.round(p.y - uy * d), 1, 1);
              }
              break;
            }
            case FXP.GRIT: if (dith(x, y, Math.min(1, k * 3))) { g.fillStyle = p.c[0]; g.fillRect(x, y, 1, 1); } break;
            case FXP.DROP: g.fillStyle = p.c[0]; g.fillRect(x, y, 1, 1); if (Math.abs(p.vy) > 60) { g.fillStyle = p.c[1]; g.fillRect(x, y + (p.vy > 0 ? -1 : 1), 1, 1); } break;
            case FXP.TWINK: {
              const arm = Math.round(p.s * Math.min(1, k * 1.6));
              if (!dith(x, y, Math.min(1, k * 2.2))) break;
              g.fillStyle = p.c[1]; g.fillRect(x - arm, y, arm * 2 + 1, 1); g.fillRect(x, y - arm, 1, arm * 2 + 1);
              if (arm >= 3) { g.fillStyle = p.c[2]; g.fillRect(x - arm, y, 1, 1); g.fillRect(x + arm, y, 1, 1); g.fillRect(x, y - arm, 1, 1); g.fillRect(x, y + arm, 1, 1); }
              g.fillStyle = p.c[0]; g.fillRect(x, y, 1, 1);
              break;
            }
            case FXP.STREAK: g.fillStyle = p.c[0]; g.fillRect(x, y, Math.round(p.s), 1); break;
            case FXP.FLAKE: break; // over the dimming, in drawScreen
            case FXP.SPLASH: {
              const u = 1 - k; g.fillStyle = p.c[0];
              if (u < 0.3) g.fillRect(x, y, 1, 1);
              else if (u < 0.65) { g.fillRect(x - 1, y - 1, 1, 1); g.fillRect(x + 1, y - 1, 1, 1); }
              else if (dith(x, y, 0.6)) { g.fillRect(x - 2, y, 1, 1); g.fillRect(x + 2, y, 1, 1); }
              break;
            }
          }
        }
        for (const f of flares) f.bolt ? bolt(g, f) : cross(g, f);
        for (const t of texts) {
          const k = t.life / t.max;
          if (k < 0.25 && Math.floor(t.life * 24) % 2) continue;
          const tw = font.width(t.s, t.sc), x = Math.round(t.x - tw / 2), y = Math.round(t.y);
          font.text(g, t.s, x + 1, y + 1, t.glow, t.sc); font.text(g, t.s, x, y, t.c, t.sc);
        }
        if (lights.length) {
          g.globalCompositeOperation = 'lighter';
          for (const l of lights) { const k = l.life / l.max; g.globalAlpha = Math.min(1, l.k * k * k); g.drawImage(glowImg(l.c), Math.round(l.x - l.r), Math.round(l.y - l.r), l.r * 2, l.r * 2); }
          g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        }
      },
      // over the whole screen: the hit's red edges, the game over dimming, the iris on the way out
      drawScreen(g) {
        if (vig > 0 && vigC.length) g.drawImage(vigC[vig > 0.2 ? 2 : vig > 0.09 ? 1 : 0], 0, 0);
        if (dim > 0) { g.globalAlpha = dim; g.fillStyle = '#07060d'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
        // confetti, above the dimming: each piece tumbles, wide, square, tall, square, its lit and shaded side in turn
        for (const p of ps) {
          if (p.k !== FXP.FLAKE) continue;
          const k = p.life / p.max, x = Math.round(p.x), y = Math.round(p.y), f = ((p.ph * 2 + p.life * 10) | 0) & 3;
          if (k < 0.15 && !dith(x, y, k / 0.15)) continue;
          g.fillStyle = f < 2 ? p.c[0] : p.c[1];
          if (f === 0) g.fillRect(x - 1, y, 3, 1); else if (f === 2) g.fillRect(x, y - 1, 1, 3); else g.fillRect(x, y, 2, 2);
        }
        if (iris >= 0) {
          const u = clamp(iris / 0.45, 0, 1), maxR = Math.hypot(Math.max(irisX, W - irisX), Math.max(irisY, H - irisY)), rad = maxR * Math.pow(1 - u, 1.6);
          g.fillStyle = '#07060d';
          for (let y = 0; y < H; y++) {
            const dy = y - irisY;
            if (Math.abs(dy) >= rad) { g.fillRect(0, y, W, 1); continue; }
            const hw = Math.sqrt(rad * rad - dy * dy), x0 = Math.round(irisX - hw), x1 = Math.round(irisX + hw);
            g.fillRect(0, y, Math.max(0, x0), 1); g.fillRect(x1, y, W - x1, 1);
            if (dith(x0, y, 0.5)) g.fillRect(x0, y, 1, 1);
          }
        }
      },
      drawHud(g) {
        for (const b of hudBits) {
          if (b.k === 'flash') { K.icon(g, 'heart', b.x, b.y, '#ffffff'); continue; }
          g.fillStyle = b.c; g.fillRect(Math.round(b.x), Math.round(b.y), 1, 1);
        }
      },
    };
    // a puff: a truly translucent disc, lit on top, swelling and thinning
    function dust(g, p) {
      const k = p.life / p.max, r = Math.round(p.s), cx = Math.round(p.x), cy = Math.round(p.y);
      g.globalAlpha = 0.62 * k;
      for (let dy = -r; dy <= r; dy++) {
        const hw = Math.floor(Math.sqrt(r * r - dy * dy + r * 0.6));
        g.fillStyle = dy < -r * 0.3 ? p.c[0] : p.c[1];
        g.fillRect(cx - hw, cy + dy, hw * 2 + 1, 1);
      }
      g.globalAlpha = 1;
    }
    // the hit's flash, after pixelfx's hit spark: a lopsided cross with one long ray along the blow round a white
    // diamond core; then the rays reach further and thin; then only the long ray lingers, burning away from the root
    function cross(g, f) {
      const C = ['#4a1712', '#c9281f', '#ff8a2a', '#ffd98a', '#fff3c4', '#ffffff'];
      const rays = [[f.aim, 26, 2.2], [f.aim + Math.PI, 7, 2], [f.aim - Math.PI / 2, 13, 2.4], [f.aim + Math.PI / 2, 9, 2], [f.aim - Math.PI / 4, 5, 1]];
      const ray = (a, L, w, from, pal) => {
        const c = Math.cos(a), s = Math.sin(a);
        for (let d = from * L; d <= L; d += 0.6) {
          const u = d / L, hw = w * Math.pow(1 - u, 1.6);
          g.fillStyle = u < 0.3 ? pal[5] : u < 0.62 ? pal[4] : u < 0.88 ? pal[3] : pal[2];
          g.fillRect(Math.round(f.x + c * d), Math.round(f.y + s * d), 1, 1);
          if (hw > 0.5) { g.fillStyle = pal[3]; for (let o = 0.7; o <= hw; o += 0.7) for (const e of [-o, o]) g.fillRect(Math.round(f.x + c * d - s * e), Math.round(f.y + s * d + c * e), 1, 1); }
        }
      };
      const diamond = (r) => {
        for (let dy = -r - 1; dy <= r + 1; dy++) for (let dx = -r - 1; dx <= r + 1; dx++) {
          const m = Math.abs(dx) + Math.abs(dy);
          if (m <= r + 1) { g.fillStyle = m <= r ? '#ffffff' : C[3]; g.fillRect(f.x + dx, f.y + dy, 1, 1); }
        }
      };
      if (f.t < 0.03) { for (const [a, L, w] of rays) ray(a, L, w, 0, C); diamond(3); }
      else if (f.t < 0.06) { for (const [a, L, w] of rays) ray(a, L * 1.2, w * 0.55, 0.12, C); diamond(2); }
      else ray(rays[0][0], rays[0][1] * 1.3, 0.6, 0.4, ['#4a1712', '#4a1712', '#c9281f', '#ff8a2a', '#ffd98a', '#ffd98a']);
    }
    // a short jagged bolt up to the wire
    function bolt(g, f) {
      const r = K.rng(f.seed | 0);
      let x = f.x, y = f.y;
      g.fillStyle = f.t < 0.035 ? '#ffffff' : '#7cf3ff';
      for (let i = 0; i < 7; i++) { g.fillRect(Math.round(x), Math.round(y), 1, 1); x += (r() - 0.5) * 3; y -= 1; }
      g.fillStyle = '#c9f8ff'; g.fillRect(Math.round(f.x) - 1, Math.round(f.y), 3, 1);
    }
    return fx;
  }

  // ---------- the street: the side view of Bulevardul Vibe, drawn from px/side-*.png ----------
  // Parallax: far sky and skyline, the shopfronts (the city's app names on their blank neon signs), the
  // pavement and rails. A tram passes on the far rail. Art sliced from ai/egg/pixel/ by tools/egg_pixel.py.
  function makeScene(K) {
    const { clamp, font, spr } = K;
    const ART_H = 304, GROUND = 284, FAR_RAIL = 272; // scene rows: the runner's feet, the far rail
    const FACADE_H = 241; // the facade layer's height; the ground layer starts there
    // blank neon sign frames in side-facade.png (inner dark area: x, y, w, h), measured by tools/egg_pixel.py
    const SIGNS = [[102, 168, 48, 8], [241, 165, 58, 10], [377, 168, 48, 8], [512, 168, 54, 8]];
    const P = { far: 0.1, facade: 0.55, ground: 1 }; // parallax
    const YPX = 44; // pixels per metre of jump height
    let at, far, facade, ground, W = 0, H = 0, top = 0, runX = 0, PXM = 16, portrait = false;
    let skyTop = [18, 11, 38], names = [], tram = null, tramWait = 6, anim = 0, lastD = 0;
    const fx = makeFx(K, !!K.C.reduceMotion);
    let padH = 0, pads = [], sky = null, lastJ = 0, lastS = 0;
    const press = { jump: 0, slide: 0 };

    function avgRow(img, y) {
      const c = document.createElement('canvas'); c.width = img.width; c.height = 1;
      const cg = c.getContext('2d'); cg.drawImage(img, 0, -y);
      const d = cg.getImageData(0, 0, img.width, 1).data; let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return [(r / n) | 0, (g / n) | 0, (b / n) | 0];
    }

    const scene = {
      behind: 12, // metres of world kept behind the runner (things scroll off the left edge)
      fx,
      async load() {
        [at, far, facade, ground] = await Promise.all([K.loadAtlas('px/side-sprites'), K.loadImg('px/side-far.png'), K.loadImg('px/side-facade.png'), K.loadImg('px/side-ground.png')]);
        try { skyTop = avgRow(far, 0); } catch (e) { /* keep the default */ }
        names = (K.C.signs || []).filter((s) => s && s.name).map((s) => ({ text: String(s.name), color: s.color || '#7cf3ff' }));
      },
      resize(w, h, o) {
        W = w; H = h; portrait = o.portrait;
        // The art is 304 rows. Landscape: the street sits on the bottom edge (a short screen loses a little sky).
        // Portrait phone, top to bottom: the night sky going on up (HUD in it), the street, then the kerb and a
        // JUMP / SLIDE pad for the thumbs, like a handheld.
        padH = portrait ? clamp(Math.round(H * 0.24), 70, 150) : 0;
        if (portrait && H - padH - ART_H < 40) padH = Math.max(0, H - ART_H - 40);
        top = H - padH - ART_H;
        runX = Math.round(W * (portrait ? 0.2 : 0.22));
        PXM = clamp(W / 30, 8, 16); // fewer pixels per metre on narrow screens, so there is as much time to react
        sky = top > 0 ? buildSky(top + 1) : null;
        fx.resize(W, H, top + GROUND);
        pads = [];
        if (padH >= 50) {
          const m = 8, gap = 8, ph = Math.min(64, padH - 28), py = H - padH + 6 + Math.round((padH - 6 - ph) / 2), pw = Math.floor((W - 2 * m - gap) / 2);
          pads = [{ act: 'jump', x: m, y: py, w: pw, h: ph, label: 'JUMP', col: '#ff2a8a' }, { act: 'slide', x: m + pw + gap, y: py, w: pw, h: ph, label: 'SLIDE', col: '#7cf3ff' }];
        }
      },
      padRects: () => pads,
    padAt(x, y) { const p = pads.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h); return p ? p.act : null; },
    reset(S) { fx.reset(); lastD = S.dist; lastJ = S.jumps; lastS = S.slides; tram = null; tramWait = S.attract ? 1 : 8; S.nextRow = 26; },
      spawn(S) {
        const ahead = (W - runX) / PXM + 14;
        while (S.nextRow < S.dist + ahead) {
          const r = S.rnd, z = S.nextRow, lvl = clamp(S.t / 90, 0, 1);
          const put = (type, dz) => S.ents.push({ type, z: z + (dz || 0), hit: false, ph: r() * 6 });
          const sparks = (n, y0, arc, dz) => { for (let i = 0; i < n; i++) S.ents.push({ type: 'spark', z: z + (dz || 0) + (i - (n - 1) / 2) * 1.6, y: y0 + (arc ? Math.sin((i / (n - 1)) * Math.PI) * 1.6 : 0), ph: i, hit: false }); };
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
          // its pantograph arcs on the overhead wire now and then
          else if (dt > 0 && Math.random() < dt * 1.3) {
            const px = Math.round(tram.x + (tram.over ? 1 : -1) * PANTO[0]);
            if (px > -4 && px < W + 4) fx.wire(px, top + FAR_RAIL - PANTO[1], rel * PXM * 0.9, top + FAR_RAIL - 2);
          }
        }
        if (S.jumps !== lastJ) { lastJ = S.jumps; press.jump = 0.18; }
        if (S.slides !== lastS) { lastS = S.slides; press.slide = 0.18; }
        press.jump = Math.max(0, press.jump - dt); press.slide = Math.max(0, press.slide - dt);
        // effects: the street moved under them; spray while sliding; rain landing; speed lines once it is quick
        fx.scroll((S.dist - lastD) * PXM); lastD = S.dist;
        fx.update(dt);
        if (dt > 0) {
          if (S.slide > 0 && S.y <= 0 && !S.attract) fx.slide(runX, dt);
          fx.rain(dt, top + FACADE_H + 12, top + ART_H - 2, W * 0.14);
          const G = K.cfg.game;
          if (!S.attract && S.over <= 0) fx.speed(dt, (S.speed - G.startSpeed - 4) / (G.maxSpeed - G.startSpeed - 4), top + 120, top + GROUND - 8, S.speed * PXM);
        }
      },
      event(kind, e, S, v) {
        const feet = top + GROUND;
        if (kind === 'jump') fx.jump(runX);
        else if (kind === 'land') fx.land(runX, v > 10);
        else if (kind === 'spark') fx.spark(Math.round(runX + (e.z - S.dist) * PXM), top + sparkY(e));
        else if (kind === 'splash') fx.splash(runX + 4);
        else if (kind === 'pass') fx.pass(runX, feet - 24);
        else if (kind === 'start') fx.start(runX);
        else if (kind === 'best') fx.best();
        else if (kind === 'hit') {
          const drone = e.type === 'drone', x = Math.round(runX + (e.z - S.dist) * PXM);
          const ob = drone ? { name: 'drone', i: 0, x: x + 6, y: feet - 30, foot: feet + 1 } : { name: 'barrier', i: 0, x: x + 6, y: feet + 1, foot: feet + 1 };
          fx.hit(runX + 12, drone ? feet - 32 : feet - 20, ob, S.hearts <= 0);
        }
      },
      render(g, S, dt, phase) {
        const cam = S.dist * PXM;
        // sky above the art (tall screens), then the far layer
        if (sky) g.drawImage(sky, 0, 0);
        tile(g, far, cam * P.far, top);
        tile(g, facade, cam * P.facade, top);
        drawSigns(g, cam * P.facade, S.t);
        tile(g, ground, cam * P.ground, top + FACADE_H);
        if (tram) spr(g, at, 'tram', 0, Math.round(tram.x), top + FAR_RAIL, !tram.over);
        fx.drawBack(g, at);
        // things on the rail, then the runner (and their reflections on the wet street)
        for (const e of S.ents) {
          if (e.hit && e.type !== 'puddle') continue;
          const x = Math.round(runX + (e.z - S.dist) * PXM);
          if (x < -60 || x > W + 60) continue;
          drawEnt(g, e, x, S.t);
        }
        if (!(S.invuln > 0 && S.hitT <= 0 && Math.floor(S.t * 10) % 2)) drawRunner(g, S, phase);
        fx.draw(g);
        K.drawRain(g, dt, 1, S.attract ? 0.18 : 0.18 + clamp((S.speed - 12) / 17, 0, 1) * 0.2);
        if (padH > 0) drawDeck(g, cam, phase);
      },
      layout: () => ({ runX, ground: top + GROUND, pxm: PXM }),
    };

    // the sky above the art: from the far layer's top colour up to night black, ordered dither (no banding,
    // no blur), and a few stars; drawn once per size
    function buildSky(h) {
      const c = document.createElement('canvas'); c.width = W; c.height = h;
      const cg = c.getContext('2d'), im = cg.createImageData(W, h), d = im.data;
      const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], top3 = [7, 6, 13], steps = 6;
      for (let y = 0; y < h; y++) {
        const k = (1 - y / h) * steps; // 0 at the art, `steps` at the top
        for (let x = 0; x < W; x++) {
          const lvl = Math.min(steps, Math.floor(k + B[(y & 3) * 4 + (x & 3)] / 16)), t = lvl / steps, i = (y * W + x) * 4;
          d[i] = lerp(skyTop[0], top3[0], t); d[i + 1] = lerp(skyTop[1], top3[1], t); d[i + 2] = lerp(skyTop[2], top3[2], t); d[i + 3] = 255;
        }
      }
      const r = K.rng(7);
      for (let n = Math.round((W * h) / 700), i = 0; i < n; i++) {
        const x = (r() * W) | 0, y = (r() * (h - 8)) | 0, j = (y * W + x) * 4, br = r() < 0.2;
        d[j] = br ? 255 : 190; d[j + 1] = br ? 243 : 182; d[j + 2] = br ? 214 : 235;
      }
      cg.putImageData(im, 0, 0);
      return c;
    }
    // under the street on a portrait phone: the near kerb, the wet road's glow, and the two thumb pads
    function drawDeck(g, cam, phase) {
      const y0 = H - padH;
      g.fillStyle = '#0d0a1a'; g.fillRect(0, y0, W, padH);
      // the road's lights, smeared down into the wet tarmac
      g.save(); g.globalAlpha = 0.22; g.translate(0, y0 * 2); g.scale(1, -1);
      tile(g, ground, cam * P.ground, top + FACADE_H); g.restore();
      for (let i = 0; i < 4; i++) { g.fillStyle = `rgba(13,10,26,${0.35 + i * 0.2})`; g.fillRect(0, y0 + 4 + i * 8, W, 8); }
      g.fillStyle = '#0d0a1a'; g.fillRect(0, y0 + 36, W, padH - 36);
      // kerb stones
      g.fillStyle = '#8a76a8'; g.fillRect(0, y0, W, 1);
      g.fillStyle = '#4b3b68'; g.fillRect(0, y0 + 1, W, 2);
      g.fillStyle = '#2a1f42';
      for (let x = -Math.round(cam) % 24; x < W; x += 24) g.fillRect(x, y0 + 1, 1, 2);
      const live = phase === 'run';
      for (const p of pads) {
        const on = press[p.act] > 0;
        g.fillStyle = on ? p.col : '#160f2c'; g.fillRect(p.x, p.y, p.w, p.h);
        g.fillStyle = live ? p.col : '#4b3b68';
        g.fillRect(p.x, p.y, p.w, 2); g.fillRect(p.x, p.y + p.h - 2, p.w, 2); g.fillRect(p.x, p.y, 2, p.h); g.fillRect(p.x + p.w - 2, p.y, 2, p.h);
        g.fillStyle = 'rgba(7,6,13,.6)'; g.fillRect(p.x + 2, p.y + p.h, p.w, 2); g.fillRect(p.x + p.w, p.y + 2, 2, p.h);
        const sc = p.w >= 90 ? 2 : 1, tw = font.width(p.label, sc), aw = 7 * sc, gap = 4 * sc;
        const x = p.x + Math.round((p.w - aw - gap - tw) / 2), y = p.y + Math.round((p.h - 5 * sc) / 2), col = on ? '#0d0a1a' : live ? '#f2f0f7' : '#8a80a8';
        arrow(g, x, y, sc, p.act === 'jump', col);
        font.text(g, p.label, x + aw + gap, y, col, sc);
      }
    }
    function arrow(g, x, y, sc, up, col) { K.icon(g, up ? 'up' : 'down', x, y, col, sc); }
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
    const PANTO = [4, 66]; // the tram's pantograph head, from its anchor (feet, centre)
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
    // the sprite sheet as a white silhouette, made once
    let whiteSheet = null;
    function whiteAt() {
      if (!whiteSheet) {
        const c = document.createElement('canvas'); c.width = at.img.width; c.height = at.img.height;
        const cg = c.getContext('2d'); cg.drawImage(at.img, 0, 0); cg.globalCompositeOperation = 'source-in'; cg.fillStyle = '#fff7fb'; cg.fillRect(0, 0, c.width, c.height);
        whiteSheet = { img: c, rects: at.rects };
      }
      return whiteSheet;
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
      if (fx.white > 0) { spr(g, whiteAt(), name, i, runX, fy); fx.drewWhite(); } // the hit's white hero frame
      else spr(g, at, name, i, runX, fy);
    }
    return scene;
  }

  // ---------- DOM ----------
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  let muteB, pauseB;
  function buildDom() {
    if (!document.getElementById('tr-css')) { const st = el('style'); st.id = 'tr-css'; st.textContent = CSS; document.head.appendChild(st); }
    root = el('div', 'trun'); root.id = 'tramRun'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', `Night Line, a run on the tram rails of ${C.site}`);
    cv = el('canvas', 'tr-game'); cv.setAttribute('aria-hidden', 'true');
    g = cv.getContext('2d', { alpha: false });
    hud = el('div', 'tr-hud'); hud.hidden = true;
    const tools = el('div', 'tr-tools');
    pauseB = el('button', 'tr-btn', 'Pause'); pauseB.type = 'button'; pauseB.addEventListener('click', () => { pauseB.blur(); if (phase === 'run') pause(); else if (phase === 'paused') resume(); });
    muteB = el('button', 'tr-btn'); muteB.type = 'button'; muteB.addEventListener('click', () => { C.sound.toggle(); updMute(); if (phase === 'run') muteB.blur(); });
    tools.append(muteB, pauseB); hud.append(tools);
    card = el('div', 'tr-card'); card.hidden = true;
    sr = el('p', 'tr-sr'); sr.setAttribute('aria-live', 'polite');
    root.append(cv, hud, card, sr);
    document.body.appendChild(root);
    updMute();
    bindInput();
  }
  const say = (t) => { sr.textContent = t; };
  function updMute() { const on = C.sound.on; muteB.textContent = on ? 'Sound on' : 'Sound off'; muteB.setAttribute('aria-pressed', on ? 'true' : 'false'); }

  function pxText(s, color, glow, px) {
    const c = font.canvas(s, color, glow); c.className = 'tr-px'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', s);
    if (px) c.style.height = px * 7 + 'px';
    return c;
  }
  function panel(kick, title, lede, extra, actions) {
    card.textContent = '';
    const p = el('div', 'tr-panel');
    const h = el('h2', 'tr-title'); h.append(pxText(title, '#ffffff', '#ff2a8a')); h.setAttribute('aria-label', title);
    p.append(el('p', 'tr-kick', kick), h);
    if (lede) p.append(el('p', 'tr-lede', lede));
    if (extra) p.append(extra);
    if (actions && actions.length) {
      const row = el('div', 'tr-acts');
      for (const [label, fn, go] of actions) { const b = el('button', 'tr-btn' + (go ? ' go' : ''), label); b.type = 'button'; b.addEventListener('click', fn); row.append(b); }
      p.append(row);
    }
    card.append(p); card.hidden = false;
    requestAnimationFrame(() => { const b = p.querySelector('button'); if (b) b.focus({ preventScroll: true }); });
    return p;
  }
  function keysList() {
    const ul = el('ul', 'tr-keys');
    const rows = [['↑ W Space', 'jump', 'key-only'], ['↓ S', 'slide', 'key-only'], ['P Esc', 'pause', 'key-only'], ['M', 'sound', 'key-only'],
      ['Tap, swipe ↑ or JUMP', 'jump', 'touch-only'], ['Swipe ↓ or SLIDE', 'slide', 'touch-only']];
    for (const [k, v, c] of rows) { const s = el('span', c); const kb = el('kbd', null, k); s.append(kb, el('span', null, v)); ul.append(s); }
    return ul;
  }
  function showTitle() {
    phase = 'title'; hud.hidden = true;
    const best = readBest();
    panel('Bulevardul Vibe · after midnight', 'Night Line',
      'Run the tram rails past the shopfronts. Grab the pink sparks, jump the striped barriers and the puddles, slide under the drones.' + (best ? ` Best: ${best}.` : ''),
      keysList(), [['Start', () => start(), true], ['Back to the city', () => leave()]]);
  }
  function start() { if (M) startRun(); }
  function startRun() {
    newRun(false); phase = 'run'; card.hidden = true; hud.hidden = false; updMute();
    M.event('start', null, S);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    say('Run started. Three hearts.');
  }
  function pause() {
    if (phase !== 'run') return;
    phase = 'paused'; pauseB.textContent = 'Resume';
    panel('Paused', 'Hold on', null, null, [['Resume', () => resume(), true], ['Run again', () => { pauseB.textContent = 'Pause'; startRun(); }], ['Back to the city', () => leave()]]);
  }
  function resume() { if (phase !== 'paused') return; phase = 'run'; pauseB.textContent = 'Pause'; card.hidden = true; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
  function gameOver() {
    phase = 'over'; sfx('over'); hud.hidden = true; overT = 0;
    const best = readBest(), isBest = S.score > best;
    if (isBest) { writeBest(S.score); M.event('best', null, S); }
    const st = el('div', 'tr-stats');
    const cell = (k, v, col) => { const d = el('div'); d.append(el('span', null, k), pxText(String(v), col)); d.setAttribute('aria-label', `${k} ${v}`); st.append(d); };
    cell('Score', S.score, '#7cf3ff'); cell(isBest ? 'New best' : 'Best', Math.max(best, S.score), isBest ? '#ffd98a' : '#7cf3ff'); cell('Sparks', S.sparks, '#ff7cc8');
    panel(`${Math.round(S.dist)} m down the boulevard`, 'End of the line', null, st, [['Run again', () => startRun(), true], ['Back to the city', () => leave()]]);
    say(`Game over. Score ${S.score}.${isBest ? ' New best.' : ''}`);
  }

  // ---------- input ----------
  const KEYMAP = { ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide' };
  function onKey(e) {
    if (!root) return;
    const onButton = e.target && e.target.tagName === 'BUTTON';
    // Enter and Space on a focused button press it (the game's menus); every other key stays in the game
    if (onButton && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && phase !== 'run') return;
    e.stopPropagation(); // the city underneath does not hear keys while the game is open
    if (phase === 'ride') { if (e.key !== 'Tab') { e.preventDefault(); skipRide(); } return; }
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); if (phase === 'run') pause(); else if (phase === 'paused') resume(); else if (phase === 'title' && e.code === 'Escape') leave(); return; }
    if (e.code === 'KeyM') { C.sound.toggle(); updMute(); return; }
    if (phase === 'run' && KEYMAP[e.code]) { e.preventDefault(); if (!e.repeat) act(KEYMAP[e.code]); return; }
    if (phase === 'title' && (e.code === 'Space' || e.code === 'Enter') && !onButton) { e.preventDefault(); start(); }
  }
  let sw = null;
  function bindInput() {
    window.addEventListener('keydown', onKey, true);
    cv.addEventListener('pointerdown', (e) => {
      sw = { x: e.clientX, y: e.clientY, done: false, id: e.pointerId };
      // the JUMP and SLIDE pads under the street on a portrait phone act at once
      const r = cv.getBoundingClientRect(), lx = ((e.clientX - r.left) / r.width) * W, ly = ((e.clientY - r.top) / r.height) * H;
      const pad = M && M.padAt(lx, ly);
      if (pad) { sw.done = true; act(pad); }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!sw || sw.done || e.pointerId !== sw.id) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y, th = Math.max(22, Math.min(window.innerWidth, window.innerHeight) * 0.05);
      if (Math.abs(dx) < th && Math.abs(dy) < th) return;
      sw.done = true;
      if (Math.abs(dy) >= Math.abs(dx)) act(dy < 0 ? 'jump' : 'slide'); // sideways swipes do nothing
    });
    cv.addEventListener('pointerup', (e) => { if (sw && !sw.done && e.pointerType !== 'mouse') act('jump'); sw = null; });
    cv.addEventListener('pointercancel', () => { sw = null; });
    root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVis);
  }
  function onVis() { if (document.hidden && phase === 'run') pause(); }
  function unbind() {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVis);
  }

  // ---------- the street's art: fetched during the ride ----------
  async function loadScene() {
    const sc = makeScene(KIT);
    await sc.load();
    if (!root) return;
    M = sc;
    resize();
    newRun(true);
  }

  // ---------- the ride in (transition) ----------
  let ride = null;
  async function playRide() {
    const T = cfg.transition;
    const dur = clamp(+T.seconds || 3.6, 1, 12);
    if (C.reduceMotion) { showTitle(); return Promise.resolve(); }
    phase = 'ride';
    const box = el('div', 'tr-ride');
    box.style.setProperty('--dur', dur + 's');
    box.style.setProperty('--push', String(T.push || 1.14));
    if (T.focus) { box.style.setProperty('--fx', T.focus[0] * 100 + '%'); box.style.setProperty('--fy', T.focus[1] * 100 + '%'); }
    let media;
    const still = () => { const im = el('img', 'tr-pic'); im.alt = ''; im.decoding = 'async'; im.src = C.base + T.still; return im; };
    if (T.clip) {
      media = el('video', 'tr-pic'); media.muted = true; media.playsInline = true; media.autoplay = true; media.setAttribute('playsinline', ''); media.src = C.base + T.clip;
      media.addEventListener('error', () => { const im = still(); media.replaceWith(im); }, { once: true });
    } else {
      media = still();
      // start the push-in on a decoded picture, not on a blank one (at most 1.5 s of waiting, under the veil)
      if (media.decode) await Promise.race([media.decode().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    }
    if (!root) return;
    const rc = el('canvas'); const fade = el('i', 'tr-fade'), glow = el('i', 'tr-glow');
    const skip = el('button', 'tr-btn tr-skip', 'Skip'); skip.type = 'button';
    box.append(media, rc, glow, fade, skip);
    root.append(box);
    requestAnimationFrame(() => skip.focus({ preventScroll: true }));
    // rain on the windows and the city's lights sliding past outside
    const rg = rc.getContext('2d');
    const k = Math.min(DPR, 1.5), rw = Math.round(window.innerWidth * k), rh = Math.round(window.innerHeight * k);
    rc.width = rw; rc.height = rh;
    const drops = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), v: 0.05 + Math.random() * 0.25, r: 1 + Math.random() * 2.5 }));
    const lights = Array.from({ length: 7 }, (_, i) => ({ c: ['255,79,180', '51,240,255', '255,200,120'][i % 3], y: 0.15 + Math.random() * 0.45, ph: Math.random(), sp: 0.35 + Math.random() * 0.5, side: i % 2 }));
    const t0 = performance.now();
    return new Promise((res) => {
      let fin = false;
      const end = () => {
        if (fin) return; fin = true; cancelAnimationFrame(rq);
        if (document.activeElement === skip) skip.blur();
        box.classList.add('out'); ride = null;
        setTimeout(() => box.remove(), 500);
        showTitle(); res();
      };
      ride = { end, t0 };
      skip.addEventListener('click', end);
      box.addEventListener('pointerup', end);
      let rq = 0;
      const tick = (now) => {
        const kk = (now - t0) / 1000;
        if (kk >= dur) { end(); return; }
        rq = requestAnimationFrame(tick);
        rg.clearRect(0, 0, rw, rh);
        for (const L of lights) {
          const u = ((L.ph + kk * L.sp) % 1), x = L.side ? rw * (0.62 + u * 0.4) : rw * (0.38 - u * 0.4), y = rh * L.y;
          const gr = rg.createRadialGradient(x, y, 0, x, y, rw * 0.09);
          gr.addColorStop(0, `rgba(${L.c},.5)`); gr.addColorStop(1, `rgba(${L.c},0)`);
          rg.fillStyle = gr; rg.fillRect(x - rw * 0.1, y - rw * 0.1, rw * 0.2, rw * 0.2);
        }
        rg.fillStyle = 'rgba(210,220,255,.55)';
        for (const d of drops) {
          d.y += d.v * 0.016; if (d.y > 0.7) { d.y = 0; d.x = Math.random(); }
          const x = d.x < 0.5 ? d.x * 0.6 : 0.7 + (d.x - 0.5) * 0.6; // windows on both sides
          rg.fillRect(x * rw, d.y * rh, d.r, d.r * 3.2);
        }
      };
      rq = requestAnimationFrame(tick);
    });
  }
  function skipRide() { if (ride) ride.end(); }

  // ---------- loop ----------
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    const ms = now - last;
    last = now;
    if (!S || !M) return;
    if (phase === 'ride' && ride) return; // the transition covers the screen
    if (phase === 'run' && S.freeze > 0) { S.freeze -= dt; render(0); } // the freeze on contact: all holds still
    else {
      if (phase === 'run' || phase === 'title' || (phase === 'over' && S.over > 0)) step(dt);
      else if (phase === 'over' || phase === 'leaving') {
        S.t += dt; S.dist += 3 * dt; M.step(S, dt);
        overT += dt; if (phase === 'over' && !C.reduceMotion) M.fx.dim(Math.min(0.4, overT * 1.1)); // the street dims under the card
      }
      render(phase === 'paused' ? 0 : dt);
    }
    fpsN++; fpsT += dt;
    if (ms > 0 && ms < 1000) { frameMs.push(ms); if (frameMs.length > 240) frameMs.shift(); }
    if (fpsT >= 1) { fps = Math.round(fpsN / fpsT); fpsN = 0; fpsT = 0; }
  }

  // back to the city: the picture closes in on the runner (an iris), then the city comes back
  function leave() {
    if (!root || phase === 'leaving') return;
    if (C.reduceMotion || !M || !S || phase === 'ride') { close(); return; }
    phase = 'leaving'; card.hidden = true; hud.hidden = true;
    const L = M.layout(); M.fx.irisClose(L.runX, L.ground - 24);
    setTimeout(close, 480);
  }
  function close() {
    if (!root) return;
    cancelAnimationFrame(raf);
    unbind();
    root.remove(); root = null; S = null; ride = null; rain = [];
    if (ac) { ac.close().catch(() => {}); ac = null; }
    phase = 'closed';
    const c = C; C = null;
    if (resolveOpen) { resolveOpen(); resolveOpen = null; }
    c.close();
  }

  TramRun.open = async function (ctx) {
    if (root) return;
    C = ctx;
    cfg = JSON.parse(JSON.stringify(DEF));
    try {
      const r = await fetch(C.base + 'egg.json');
      if (r.ok) { const j = await r.json(); for (const k of Object.keys(j)) if (cfg[k] && typeof j[k] === 'object') Object.assign(cfg[k], j[k]); }
    } catch (e) { /* defaults */ }
    buildDom();
    resize();
    const ready = loadScene(); // the street's art loads under the ride
    phase = 'ride';
    last = performance.now();
    raf = requestAnimationFrame(loop);
    const rideDone = playRide();
    try { await ready; } catch (e) { close(); throw e; }
    rideDone.then(() => { if (C && C.veil) C.veil.remove(); });
    return new Promise((res) => { resolveOpen = res; });
  };
  // read-only state and inputs for tools/egg_check.py
  TramRun.state = () => (S ? { phase, ride: !!ride, score: S.score, hearts: S.hearts, sparks: S.sparks, speed: +S.speed.toFixed(2), dist: Math.round(S.dist), y: +S.y.toFixed(2), jumps: S.jumps, slides: S.slides, slide: S.slide > 0, best: readBest(), fps, scale: SC, w: W, h: H, dpr: +DPR.toFixed(2), frameMs: frameMs.slice() } : { phase, ride: !!ride });
  TramRun.act = (a) => act(a);
  // what the pixel effects are doing (tools/egg_check.py): live counts, and whether a freeze or shake is on
  TramRun.fx = () => (M && S ? { ...M.fx.count(), freeze: S.freeze > 0, shake: S.shake > 0 } : null);
  // the thumb pads (portrait phones) in page coordinates: [{ act, x, y }] at their centres
  TramRun.pads = () => {
    if (!M || !cv) return [];
    const r = cv.getBoundingClientRect();
    return M.padRects().map((q) => ({ act: q.act, x: r.left + ((q.x + q.w / 2) / W) * r.width, y: r.top + ((q.y + q.h / 2) / H) * r.height }));
  };
  TramRun.peek = (ahead) => (S ? S.ents.filter((e) => !e.hit && e.type !== 'spark' && e.z - S.dist > -0.5 && e.z - S.dist < (ahead || 30)).map((e) => ({ type: e.type, dz: +(e.z - S.dist).toFixed(2) })) : []);
  window.TramRun = TramRun;
})();

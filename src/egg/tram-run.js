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
// The run is a side-scroller along a rainy canal boulevard: jump the barriers,
// slide under the hanging signs, skim the water (slide into it), grab sparks.
// Sections: palette, pixel fonts, kit (images, sprites), rules, sound, size, HUD,
// pixel effects (makeFx, after pixelfx: see NOTICE-pixelfx.md), the street
// (makeScene), menus, input, ride, loop.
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

  // the player's choices (courier, size), kept for next time; where storage is blocked, for this visit
  const kept = {};
  const recall = (k) => { try { const v = localStorage.getItem('vc-tram-' + k); if (v != null) return v; } catch (e) { /* private mode */ } return kept[k] || null; };
  const keep = (k, v) => { kept[k] = String(v); try { localStorage.setItem('vc-tram-' + k, String(v)); } catch (e) { /* private mode */ } };

  // ---------- defaults (egg.json overrides) ----------
  const DEF = {
    transition: { still: 'interior.webp', clip: null, seconds: 3.6, focus: [0.5, 0.55], push: 1.14 },
    game: { startSpeed: 12, maxSpeed: 29, accel: 0.16, hearts: 3, view: 'close', scarf: 'b' }, // view: close | wide (landscape); scarf: a | b
    squash: { strength: 1 }, // squash and stretch in a jump and a landing: 0 none, 1 as designed (makeScene's BEAT)
  };

  // ---------- one palette for everything: 36 colours, the pictures' and the code's ----------
  // NL-PALETTE (tools/nl_art.py palette)
  const PAL = {
    ink: '#151727', white: '#eef7ff', slate1: '#173356', slate2: '#1c3e62', slate3: '#24477a', slate4: '#2b5d85',
    slate5: '#427798', slate6: '#5c9fb3', indigo1: '#2c2a58', indigo2: '#3a4770', indigo3: '#4a5b9b',
    indigo4: '#6671b3', indigo5: '#8798cb', mauve1: '#683b7d', mauve2: '#9d6777', mauve3: '#bb797c',
    mirror: '#5b6fb8', pool: '#a8a6e0', poolLight: '#c9c8f2', canal1: '#0b4a66', canal2: '#046983', canal3: '#0f8aa3',
    canal4: '#26abbd', wood: '#462f2e', leather: '#7c4b3b', amber: '#e3a05f', gold: '#ffd98a', pink: '#ff5fa8',
    cyan: '#3fe6dc', coatDark: '#8b2a34', coat: '#bf3438', coatLight: '#de5764', skin: '#faba85', teal: '#29797e',
    tealLight: '#3aa2a2', danger: '#e6f25a',
  };
  // /NL-PALETTE
  // the menus' names for the same colours
  const UI = {
    ...PAL, deep: PAL.slate1, night: PAL.slate1, dusk: PAL.indigo1, plum: PAL.indigo2, iris: PAL.indigo3, lav: PAL.indigo5, mist: PAL.indigo5, pale: PAL.white,
    cream: PAL.white, sun: PAL.gold, rose: PAL.pink, wine: PAL.mauve1, berry: PAL.mauve1, sea: PAL.slate4,
  };

  // ---------- pixel font: 5 px high, drawn for this game (glyph rows top to bottom, width = length / 5) ----------
  const GLYPHS = {
    A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
    F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '11111', J: '001001001101010',
    K: '101101110101101', L: '100100100100111', M: '1000111011101011000110001', N: '1000111001101011001110001',
    O: '010101101101010', P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110',
    T: '111010010010010', U: '101101101101111', V: '101101101010010', W: '1000110001101011101110001', X: '101101010101101',
    Y: '101101010010010', Z: '111001010100111',
    0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110', 4: '101101111001001',
    5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001110',
    ' ': '0000000000', '.': '00001', ',': '0000101010', '-': '000000111000000', ':': '01010', '!': '11101', "'": '11000',
    '&': '010101010101011', '/': '001001010100100', '?': '110001010000010', '+': '000010111010000',
  };
  // and a 5x7 one for the score, the buttons and the pads: seven base-32 digits per glyph, a row each
  const BIG = {
    A: 'EHHVHHH', B: 'UHHUHHU', C: 'EHGGGHE', D: 'UHHHHHU', E: 'VGGUGGV', F: 'VGGUGGG', G: 'EHGNHHF', H: 'HHHVHHH', I: 'E44444E', J: '72222IC', K: 'HIKOKIH', L: 'GGGGGGV', M: 'HRLLHHH',
    N: 'HPLJHHH', O: 'EHHHHHE', P: 'UHHUGGG', Q: 'EHHHLID', R: 'UHHUKIH', S: 'FGGE11U', T: 'V444444', U: 'HHHHHHE', V: 'HHHHHA4', W: 'HHHLLRH', X: 'HHA4AHH', Y: 'HHA4444', Z: 'V1248GV',
    0: 'EHJLPHE', 1: '4C4444E', 2: 'EH1248V', 3: 'V2421HE', 4: '26AIV22', 5: 'VGU11HE', 6: '68GUHHE', 7: 'V124888', 8: 'EHHEHHE', 9: 'EHHF12C', ' ': '0000000', '!': '4444404', '-': '000E000', '.': '0000066',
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
    wide(s, sc) { return Math.max(0, norm(s).length * 6 - 1) * (sc || 1); },
    big(g, s, x, y, color, sc) {
      sc = sc || 1; s = norm(s); g.fillStyle = color; x = Math.round(x); y = Math.round(y);
      for (const ch of s) { const gl = BIG[ch] || BIG['-']; for (let j = 0; j < 7; j++) { const r = parseInt(gl[j], 32); for (let i = 0; i < 5; i++) if (r & (16 >> i)) g.fillRect(x + i * sc, y + j * sc, sc, sc); } x += 6 * sc; }
      return x;
    },
  };
  // small icons in the same grid: a heart (9x8) and a spark (5x5)
  const ICONS = {
    heart: [9, '011000110111101111111111111111111111011111110001111100000111000000010000'], spark: [5, '0010001110111110111000100'],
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
.trun canvas.tr-over { position: absolute; top: 0; left: 0; display: block; pointer-events: none; image-rendering: pixelated; image-rendering: crisp-edges; }
.trun canvas.tr-over[hidden] { display: none; }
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
.tr-btn { appearance: none; border: 2px solid #f2f0f7; border-radius: 0; background: #151727; color: #eef7ff; cursor: pointer;
  font: 700 12px/1 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .12em; text-transform: uppercase; padding: 9px 13px;
  box-shadow: 3px 3px 0 #07060d, inset -2px -2px 0 rgba(255,255,255,.08); }
.tr-btn:hover { border-color: #ffd98a; color: #ffe3a3; }
.tr-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #07060d; }
.tr-btn:focus-visible { outline: 2px solid #ffd98a; outline-offset: 3px; }
.tr-btn[aria-busy="true"] { opacity: .6; cursor: progress; }
.tr-skip { position: absolute; z-index: 6; right: max(16px, env(safe-area-inset-right)); bottom: calc(env(safe-area-inset-bottom) + 22px); }
.tr-hud { position: absolute; top: 0; right: 0; z-index: 3; pointer-events: none; padding: calc(env(safe-area-inset-top) + 10px) max(12px, env(safe-area-inset-right)) 0 0; }
.tr-hud > * { pointer-events: auto; }
.tr-tools { display: flex; gap: 6px; }
.tr-tools .tr-btn { padding: 7px 9px; font-size: 11px; }
.tr-card { position: absolute; inset: 0; z-index: 4; pointer-events: none; }
.tr-card[hidden] { display: none; }
.tr-card .tr-btn { position: absolute; pointer-events: auto; margin: 0; padding: 0; border: 0; background: transparent; box-shadow: none; color: transparent;
  font-size: 1px; overflow: hidden; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.tr-card.wait .tr-btn { pointer-events: none; }
.tr-card .tr-btn:focus-visible { outline: none; }
.tr-card .tr-btn:active { transform: none; box-shadow: none; }
.tr-safe { position: absolute; visibility: hidden; pointer-events: none; top: 0; left: 0; width: 0; height: 0;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px); }
.tr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.trun .touch-only { display: none; }
.trun .key-only { display: contents; }
@media (hover: none) and (pointer: coarse) { .trun .touch-only { display: contents; } .trun .key-only { display: none; } }
@media (pointer: coarse) { .trun .tr-btn { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .tr-ride .tr-pic { animation: none; } }
`;

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const TramRun = {};
  let C = null; // ctx from 12-egg.js
  let root, cv, g, hud, card, sr, cfg;
  let W = 0, H = 0, SC = 1, DPR = 1; // logical canvas size, whole-number scale in device pixels
  let hero = 1, big = false; // the player's courier (a number in px/nl-props.json "heroes") and size
  let over = null; // the bigger courier's two extra canvases (see setSize), while that size is on
  let raf = 0, last = 0, fpsT = 0, fpsN = 0, fps = 0, frameMs = [], overT = 0;
  let phase = 'ride'; // ride | title | run | paused | over | leaving
  let resolveOpen = null;
  let M = null; // the street (makeScene below), once its art is in
  let S = null; // run state

  // ---------- kit: images, sprites (what the street draws with) ----------
  const imgCache = {};
  // a dropped request (a tunnel, a weak signal) is asked again twice, after a short wait, while the ride is still on
  const tries = (ask, waits = [300, 1200]) => ask().catch((e) => {
    if (!waits.length || !C || e.gone) throw e;
    return new Promise((r) => setTimeout(r, waits[0])).then(() => { if (!C) throw e; return tries(ask, waits.slice(1)); });
  });
  function loadImg(name) {
    if (!imgCache[name]) {
      const once = () => new Promise((res, rej) => {
        const im = new Image(); im.decoding = 'async';
        im.onload = () => res(im); im.onerror = () => rej(new Error('egg ' + name));
        im.src = C.base + name;
      });
      imgCache[name] = tries(once);
      imgCache[name].catch(() => { delete imgCache[name]; }); // a failure is not remembered: boarding again asks again
    }
    return imgCache[name];
  }
  // draw atlas frame `name`[i] with its anchor (feet / centre bottom) at x, y; flip mirrors it
  function spr(g2, at, name, i, x, y, flip) {
    const fr = at.rects[name]; if (!fr) return;
    const r = fr[i % fr.length];
    const dx = Math.round(x - (flip ? r[2] - r[4] : r[4])), dy = Math.round(y - r[5]);
    if (flip) { g2.save(); g2.translate(dx + r[2], dy); g2.scale(-1, 1); g2.drawImage(at.img, r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]); g2.restore(); }
    else g2.drawImage(at.img, r[0], r[1], r[2], r[3], dx, dy, r[2], r[3]);
  }
  const param = (k) => new URLSearchParams(location.search).get(k);
  const CAST = 5; // the couriers to choose from are 1 to 5 (nl-props.json has their names)
  const KIT = { clamp, lerp, rng, font, icon, loadImg, tries, spr, get C() { return C; }, get cfg() { return cfg; },
    over: () => over, shakeX: () => shX, who: () => hero, running: () => !!S && !S.attract && phase !== 'title', get SC() { return SC; },
    // &squash=1.4: a stronger squash and stretch
    squash: () => { const q = parseFloat(param('squash')); return clamp(isFinite(q) ? q : cfg.squash.strength, 0, 2); },
    scarf: () => param('scarf') || cfg.game.scarf, tailGoal: (s) => 10 + Math.min(8, s.streak * 0.8) };

  // ---------- the run's rules ----------
  // Simulated in fixed steps of 1/120 s (see loop), so a jump is the same jump on every screen.
  const STEP = 1 / 120, GRAV = 22, JUMP_V = 8, SLIDE_T = 0.66, BUFFER = 0.1, SAFE_T = 2.5;
  const YPX = 44; // art pixels per metre of jump height (a full jump is 64 high, one let go early about 36)
  const LOW_JUMP = 36 / YPX;
  // bodies for collisions, in art pixels: four fifths of the drawings
  const BODY = { half: 4, barrier: 8, barrierH: 17.6, sign: 15 };
  let uid = 0;
  function newRun(attract) {
    const G = cfg.game;
    S = {
      attract, still: !!attract, t: 0, dist: 0, speed: attract ? 0 : G.startSpeed, v: 0, slow: 0, y: 0, vy: 0, air: 0, slide: 0, slid: 0, invuln: 0, hearts: G.hearts, sparks: 0, streak: 0, score: 0,
      ents: [], posts: [], jumps: 0, slides: 0, nextRow: 30, rnd: rng((Math.random() * 1e9) | 0), shake: 0, shakeT: 0.3, hard: 0, over: 0, hitT: 0,
      freeze: 0, bump: 0, lost: -1, lead: 0, want: null, held: false, scrape: 0, water: null, skim: null, skimM: 0, skims: 0,
    };
    M.reset(S);
  }
  // Every press is kept for a tenth of a second, so one made just before landing still counts. held: the press came
  // from a key or pad that will be let go (letting go early makes a lower jump); taps and swipes are always full jumps.
  function act(a, held) {
    if (phase !== 'run' || S.over > 0) return;
    S.want = { a, t: BUFFER, held: !!held };
    tryAct();
  }
  function underSign(more) { const p = M.pxm(); return S.ents.some((e) => e.type === 'sign' && !e.hit && Math.abs(e.z - S.dist) * p < BODY.sign + BODY.half + (more || 0)); }
  function tryAct() {
    const w = S.want; if (!w) return;
    if (w.a === 'slide') {
      S.want = null; if (S.y > 0) S.vy = Math.min(S.vy, -14); // in the air: straight down into the slide
      if (S.slide <= 0) S.slid = 0;
      S.slide = SLIDE_T; S.slides++; sfx('slide');
    } else if (S.y <= 0 && !(S.slide > 0 && underSign())) { // a jump under a sign waits until the sign is past
      S.want = null; S.vy = JUMP_V; S.slide = 0; S.air = 0; S.jumps++; S.held = w.held; sfx('jump'); M.event('jump', null, S);
    }
  }
  function letGo() {
    if (!S || phase !== 'run') return;
    if (S.want) S.want.held = false;
    if (!S.held || S.y <= 0 || S.vy <= 0) return;
    S.held = false;
    if (S.ents.some((e) => e.type === 'barrier' && !e.hit && e.z > S.dist && e.z < S.dist + S.speed * 0.78)) return; // never cut a jump short over a barrier
    S.vy = Math.min(S.vy, Math.sqrt(2 * GRAV * Math.max(0.02, LOW_JUMP - S.y)));
  }
  function hurt() {
    S.hearts--; S.invuln = SAFE_T; S.hitT = 0.2; S.streak = 0; S.want = null; S.speed = Math.max(cfg.game.startSpeed, S.speed * 0.85);
    // acted out (not with reduced motion): a freeze on contact, longer on the last heart, then the picture shakes
    if (!C.reduceMotion) { S.freeze = S.hearts > 0 ? 0.1 : 0.2; shake(S.hearts > 0 ? 2 : 3, 0.3); }
    S.lost = S.hearts;
    sfx('hit'); say(S.hearts > 0 ? `Hit. ${S.hearts} ${S.hearts === 1 ? 'heart' : 'hearts'} left.` : 'Out of hearts.');
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { /* ignore */ }
    if (S.hearts <= 0) { S.over = 0.9; S.invuln = 0; return; }
    // then two and a half seconds in which nothing can hurt: what is not on screen yet goes, the rest is harmless
    const clear = S.dist + S.speed * SAFE_T, seen = S.dist + M.ahead();
    S.ents = S.ents.filter((e) => !((e.type === 'barrier' || e.type === 'sign') && e.z > seen && e.z < clear));
    for (const e of S.ents) if ((e.type === 'barrier' || e.type === 'sign') && e.z > S.dist && e.z < clear) e.safe = true;
    S.nextRow = Math.max(S.nextRow, clear);
  }
  const waterHere = () => S.ents.find((e) => e.type === 'puddle' && S.dist > e.z && S.dist < e.z + e.len) || null;
  function shake(px, t) { if (C.reduceMotion) return; S.shake = S.shakeT = t; S.hard = px; }
  function step(dt) {
    const G = cfg.game;
    S.t += dt;
    if (!S.attract) S.speed = Math.min(M.vmax(), S.speed + G.accel * dt);
    S.v = S.speed * (S.slow > 0 ? 0.85 : 1) * (S.over > 0 ? 0.4 : 1);
    S.slow = Math.max(0, S.slow - dt);
    const moved = S.v * dt, p = M.pxm();
    S.dist += moved;
    if (S.want) { tryAct(); if (S.want && !(S.y <= 0 && S.slide > 0) && (S.want.t -= dt) <= 0) S.want = null; }
    if (S.y > 0 || S.vy > 0) {
      S.vy -= GRAV * dt; S.y += S.vy * dt; S.air += dt;
      if (S.y <= 0) { // contact: heard and seen on this very step
        const v = -S.vy, w = waterHere(); S.y = 0; S.vy = 0; S.held = false; if (S.slide > 0) S.slide = Math.max(S.slide, SLIDE_T - 0.1);
        if (w) w.heard = true;
        sfx(w ? 'splash' : 'thud'); M.event('land', w, S, v); if (S.want) tryAct();
      }
    }
    // the water under the courier: sliding on it is a skim, standing in it a splash
    S.water = S.y <= 0 ? waterHere() : null;
    if (S.slide > 0) {
      S.slid += dt;
      if (S.y > 0 || !(S.slide - dt < 0.03 && (S.water || underSign(3)))) S.slide = Math.max(0, S.slide - dt); // a slide holds while there is water under it or a sign above
    }
    const w = S.water;
    if (w && S.slide > 0) {
      if (S.skim !== w) { S.skim = w; w.met = true; S.skims++; M.event('skim', w, S); }
      S.skimM += moved;
    } else {
      S.skim = null;
      if (w && !w.wet && (w.up = (w.up || 0) + dt) > 0.07) {
        w.wet = w.met = true;
        if (!w.soft) { S.slow = 0.6; S.streak = 0; if (!w.heard) sfx('splash'); shake(1, 0.1); }
        M.event('splash', w, S);
      }
    }
    for (const k of ['invuln', 'hitT', 'shake', 'bump', 'scrape']) S[k] = Math.max(0, S[k] - dt);
    // collisions, in art pixels: how deep the two bodies are in each other. The first four pixels are only a scrape
    // (once in ten seconds); deeper is a hit.
    const yp = S.y * YPX, slack = S.scrape > 0 ? 0 : 4;
    for (const e of S.ents) {
      if (e.hit || e.type === 'puddle') continue;
      const dx = (e.z - S.dist) * p;
      if (dx > 24 || dx < -40) continue;
      if (e.type === 'spark') {
        if (Math.abs(dx) < 10 && e.h > yp - 6 && e.h < yp + (S.slide > 0 ? 26 : 41) + 6) { e.hit = true; S.sparks++; S.streak++; S.bump = 0.16; sfx('spark'); M.event('spark', e, S); }
        continue;
      }
      if (S.over > 0) continue;
      let deep;
      if (e.type === 'barrier') deep = Math.min(BODY.barrier + BODY.half - Math.abs(dx), BODY.barrierH - yp);
      else deep = S.slide > 0 && yp < 4 ? -1 : BODY.sign + BODY.half - Math.abs(dx);
      if (e.type === 'barrier' && Math.abs(dx) < BODY.barrier) e.gap = Math.min(e.gap == null ? 99 : e.gap, yp - BODY.barrierH);
      if (deep > slack && !e.safe && S.invuln <= 0) { e.hit = true; hurt(); M.event('hit', e, S); if (S.freeze > 0) return; }
      else if (deep > 0) e.touch = true;
      else if (dx < -8 && !e.done) {
        e.done = true;
        if (e.touch && !e.safe && S.invuln <= 0) { S.scrape = 10; M.event('scrape', e, S); }
        else if (!e.touch && (e.type === 'barrier' ? e.gap < 12 : S.slid < 0.3)) M.event('pass', e, S); // a close one
      }
    }
    if (!S.attract) S.score = Math.floor(S.dist / 2) + S.sparks * 10 + Math.floor(S.skimM * 2);
    if (S.over > 0) { S.over -= dt; if (S.over <= 0) gameOver(); }
  }
  // once per drawn frame: what is behind goes, what is ahead comes
  function tidy() {
    S.ents = S.ents.filter((e) => e.z + (e.len || 0) > S.dist - M.behind && !(e.hit && e.type === 'spark'));
    if (!S.attract) M.spawn(S);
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
      else if (kind === 'thud') { o.type = 'triangle'; o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.09); env(0.003, 0.13, 0.2); }
      else if (kind === 'slide') { o.type = 'triangle'; o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.2); env(0.01, 0.18, 0.08); }
      else if (kind === 'hit') { o.type = 'square'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3); env(0.005, 0.32, 0.14); }
      else if (kind === 'splash') { o.type = 'triangle'; o.frequency.setValueAtTime(700, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.18); env(0.005, 0.2, 0.08); }
      else if (kind === 'over') { o.type = 'square'; o.frequency.setValueAtTime(440, t); o.frequency.setValueAtTime(330, t + 0.18); o.frequency.setValueAtTime(220, t + 0.36); env(0.01, 0.7, 0.06); }
      o.start(t); o.stop(t + 1);
    } catch (e) { /* no audio */ }
  }

  // ---------- size: a low-res canvas, a whole-number scale ----------
  // A phone gets about 138 art pixels across, the pictures' own grid, so the courier, the lamps and the water are
  // big. A wide screen gets the closer view (about 222 art rows: the roofs are cropped, the street is not) or, with
  // game.view 'wide' in egg.json, the whole 300 rows.
  let safeEl = null, safe = { t: 0, l: 0, b: 0, r: 0 }; // the notch and the home bar, in logical pixels
  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    DPR = window.devicePixelRatio || 1;
    const dw = Math.round(vw * DPR), dh = Math.round(vh * DPR), portrait = vw / vh < 0.8, view = param('view') || cfg.game.view;
    SC = Math.max(1, portrait ? Math.round(Math.min(dw / 138, dh / 300)) : Math.max(Math.round(dh / (view === 'wide' ? 304 : 222)), Math.ceil(dw / 640)));
    W = Math.ceil(dw / SC); H = Math.ceil(dh / SC);
    cv.width = W; cv.height = H;
    const cssW = (W * SC) / DPR, cssH = (H * SC) / DPR;
    cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
    cv.style.left = Math.round((vw - cssW) / 2) + 'px';
    g.imageSmoothingEnabled = false;
    sizeLayers();
    if (safeEl) { const q = getComputedStyle(safeEl), n = (v) => Math.ceil(((parseFloat(v) || 0) * DPR) / SC); safe = { t: n(q.paddingTop), l: n(q.paddingLeft), b: n(q.paddingBottom), r: n(q.paddingRight) }; }
    if (M) M.resize(W, H, { portrait, safeB: safe.b });
    if (M && S) { // the run's street is kept in metres: water and posts are drawn anew in the new scale, so what is seen is what the rules use
      for (const e of S.ents) if (e.type === 'puddle') { e.w = Math.max(8, Math.round(e.len * M.pxm())); e.img = null; }
      for (const q of S.posts) if (q.at != null) q.z = q.at - 28 / M.pxm();
    }
    if (M && S && phase === 'paused') render(0, 0); // (where the courier hangs in the new size, for the menu to keep clear of)
    if (M && MN.kind) menuLayout();
  }

  // ---------- the bigger courier ----------
  // Normal: the courier is drawn into the street's own canvas. Bigger: the same frames with pixels a third larger (4 CSS
  // pixels for the street's 3 on a phone), still whole device pixels: on a small canvas of their own over the street,
  // and what is in front of the courier (spray, near rain, score, menus) on a third one over that. The road, the
  // bodies that collide and every rule are the same at both sizes.
  const HW = 126, HH = 126, HX = 60, HY = 92; // the courier's canvas (126: whole CSS pixels at 2x, 3x and 2.625x, so no row of dots is cut), and the place of the feet on it
  function sizeLayers() {
    if (!over) return;
    const k = Math.max(SC + 1, Math.round(SC * 4 / 3));
    over.q = k / SC; over.k = k;
    over.fc.width = W; over.fc.height = H; Object.assign(over.fc.style, { width: cv.style.width, height: cv.style.height, left: cv.style.left });
    Object.assign(over.hc.style, { width: (HW * k) / DPR + 'px', height: (HH * k) / DPR + 'px', left: cv.style.left });
    over.g.imageSmoothingEnabled = over.f.imageSmoothingEnabled = false;
  }
  function setSize(b) {
    big = !!b;
    if (big && !over) {
      const hc = el('canvas', 'tr-over tr-hero'), fc = el('canvas', 'tr-over tr-front'); hc.width = HW; hc.height = HH; hc.setAttribute('aria-hidden', 'true'); fc.setAttribute('aria-hidden', 'true');
      cv.after(hc, fc);
      over = { hc, fc, g: hc.getContext('2d'), f: fc.getContext('2d'), x: HX, y: HY, dx: 0, dy: 0, q: 1, k: 1,
        clear() { this.g.clearRect(0, 0, HW, HH); },
        // the feet to this pixel of the street
        at(x, y) { this.hc.style.transform = `translate(${((x + this.dx) * SC - HX * this.k) / DPR}px, ${((y + this.dy) * SC - HY * this.k) / DPR}px)`; } };
      sizeLayers();
    } else if (!big && over) { over.hc.remove(); over.fc.remove(); over = null; }
  }

  // ---------- HUD, drawn on the canvas in the pixel fonts ----------
  // light shapes with a dark edge, straight on the picture: the score, the hearts, the sparks
  function edged(draw) { for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) draw(x, y, PAL.ink); draw(0, 0, null); }
  const hudAt = () => ({ x: Math.max(6, safe.l + 3), y: Math.max(6, Math.ceil(10 * DPR / SC)) + safe.t }); // clear of the notch
  function drawHud(g) {
    const { x, y } = hudAt(), y2 = y + 11;
    edged((dx, dy, c) => font.big(g, String(S.score).padStart(5, '0'), x + dx, y + dy, c || PAL.white));
    for (let i = 0; i < cfg.game.hearts; i++) {
      const hx = x + i * 11, on = i < S.hearts;
      edged((dx, dy, c) => icon(g, 'heart', hx + dx, y2 + dy, c || (on ? PAL.pink : PAL.indigo2)));
      if (on) { g.fillStyle = PAL.white; g.fillRect(hx + 2, y2 + 2, 2, 1); g.fillRect(hx + 2, y2 + 3, 1, 1); }
    }
    if (S.lost >= 0) { M.fx.heart(x + S.lost * 11, y2); S.lost = -1; }
    const sx = x + cfg.game.hearts * 11 + 3, bump = S.bump > 0 && !C.reduceMotion;
    edged((dx, dy, c) => icon(g, 'spark', sx + dx, y2 + 1 + dy, c || (bump ? PAL.white : PAL.gold)));
    edged((dx, dy, c) => font.big(g, String(S.sparks), sx + 8 + dx, y2 + dy - (bump ? 1 : 0), c || (bump ? PAL.white : PAL.gold)));
    M.fx.drawHud(g);
  }

  let shX = 0; // the shake's sideways kick just now, in street pixels
  function render(dt, rdt) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    // the shake after a hit: a kick that rings down (reduced motion never shakes)
    let dx = 0, dy = 0; shX = 0;
    if (S.shake > 0 && !C.reduceMotion) {
      const u = S.shake / S.shakeT, a = S.hard * (S.hard > 1 ? u * u : 1);
      dx = Math.round(a * Math.cos(S.t * 85)); dy = Math.round(a * 0.6 * Math.sin(S.t * 67)); g.translate(dx, dy); shX = dx;
    }
    const top = over ? over.f : g; // what is in front of the courier
    if (over) { over.dx = dx; over.dy = dy; top.setTransform(1, 0, 0, 1, 0, 0); top.clearRect(0, 0, W, H); top.translate(dx, dy); }
    M.render(g, S, dt, phase);
    top.setTransform(1, 0, 0, 1, 0, 0);
    M.fx.drawScreen(top);
    menuDraw(top, rdt == null ? dt : rdt);
    if (phase === 'run' || phase === 'paused' || (phase === 'over' && !S.attract)) drawHud(top);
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
  const FXP = { SPARK: 0, GRIT: 1, DUST: 2, TWINK: 3, DROP: 4, STREAK: 5, FLAKE: 6, SPLASH: 7, PUFF: 8 };
  const FX_MAX = 260; // particles alive at once, whatever happens
  function makeFx(K, calm) {
    const { font } = K, P = PAL;
    const ps = [], lights = [], rings = [], bodies = [], texts = [], hudBits = [], flares = [], crowns = [];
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
            if (d < band && dith(x, y, k * Math.pow(1 - d / band, 1.6))) { const i = (y * W + x) * 4; px[i] = 255; px[i + 1] = 95; px[i + 2] = 168; px[i + 3] = 255; }
          }
        }
        cg.putImageData(im, 0, 0);
        vigC.push(c);
      }
    }
    const fx = {
      resize(w, h, fl) { W = w; H = h; floor = fl; buildVig(); },
      reset() { ps.length = lights.length = rings.length = bodies.length = texts.length = hudBits.length = flares.length = crowns.length = 0; vig = white = dim = 0; iris = -1; },
      get white() { return white; },
      drewWhite() { white = Math.max(0, white - 1); },
      count: () => ({ iris: iris >= 0, parts: ps.length, lights: lights.length, rings: rings.length, bodies: bodies.length, texts: texts.length, flares: flares.length, crowns: crowns.length, hud: hudBits.length, vig: vig > 0, white: white > 0, dim, spawned }),

      // ----- what the runner does -----
      jump(x) { // four pale puffs kicked backwards off the stones
        if (calm) return;
        for (let i = 0; i < 4; i++) add(FXP.PUFF, x - 3 - i * 5, floor - 1 - [0, 3, 1, 5][i], -50 - i * 14, -rr(8, 24), 0.28 + i * 0.02, [P.white, P.poolLight], i === 3 ? 2 : 3);
      },
      // contact. Dry stone: eight puffs roll out, four each way (beside the runner, so both ways read at any speed).
      // Water: one thin ring from 8 to 30 wide, and a crown of six drops that rises 12.
      land(x, hard, wet) {
        if (calm) return;
        if (wet) {
          ring(x, floor + 2, 4, 15, 0.2, 0.3, P.white);
          for (let i = 0; i < 6; i++) add(FXP.DROP, x + (i - 2.5) * 5, floor - 1, (i - 2.5) * 22, -rr(128, 146), 0.6, i & 1 ? [P.white, P.cyan] : [P.cyan, P.white], 2);
          return;
        }
        for (const s of [-1, 1]) for (let i = 0; i < 4; i++) add(FXP.PUFF, x + s * (13 + i * 4), floor - 1 - [0, 4, 1, 6][i], s * (60 + i * 10), -rr(8, 22), 0.25, [P.white, P.poolLight], i === 3 ? 2 : 3, false);
        if (hard) ring(x, floor, 4, 20, 0.22, 0.32, P.indigo5);
      },
      slide(x, dt) { // spray off the wet street while sliding
        if (calm) return;
        if (R() < dt * 45) add(FXP.DROP, x - rr(2, 10), floor - 1, -rr(40, 110), -rr(25, 75), 0.5, [P.white, P.cyan]);
      },
      spark(x, y) {
        if (calm) { add(FXP.TWINK, x, y, 0, 0, 0.3, [P.white, P.gold, P.amber], 3); return; }
        // the pickup: a one-frame white cross, a thin ring snapping out ahead of a softer one, twinkles thrown wide
        // that brake, hang and wink out, a pink light pop
        add(FXP.TWINK, x, y, 0, 0, 0.07, [P.white, P.white, P.white], 5);
        ring(x, y, 2, 11, 1, 0.2, P.gold);
        ring(x, y, 1, 7, 1, 0.3, P.amber, 0.04);
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + rr(-0.5, 0.5) - Math.PI / 2, v = rr(80, 150);
          add(FXP.TWINK, x, y, Math.cos(a) * v, Math.sin(a) * v - 20, rr(0.25, 0.42), pick([[P.white, P.gold, P.amber], [P.white, P.amber, P.leather]]), rr(1.5, 2.5));
        }
        light(x, y, 9, 'rgb(255,217,138)', 0.55, 0.2);
      },
      // into the water: a crown (after pixelfx's water/splash) leaps up in a few frames, flares, tears into beads that
      // arc out and plink down with rings, and a jet bounces back up the middle. small: a skim's first bite, or the
      // title's. Calm: only the ripples, slow.
      splash(x, small) {
        if (!calm) {
          if (crowns.length < 3) crowns.push({ x, t: 0, k: small ? 0.55 : 1, torn: false, ph: R() * 6.3, seed: (R() * 1e6) | 0 });
          for (let i = 0, n = small ? 6 : 14; i < n; i++) { const a = -Math.PI / 2 + rr(-1.1, 1.1), v = rr(70, small ? 130 : 220); add(FXP.DROP, x + rr(-4, 4), floor - 1, Math.cos(a) * v, Math.sin(a) * v, 0.9, [P.white, P.cyan], R() < 0.3 ? 2 : 1); }
          light(x, floor - 4, small ? 8 : 14, 'rgb(63,230,220)', 0.3, 0.22);
        }
        ring(x, floor + 2, 4, small ? 18 : 30, 0.2, calm ? 0.9 : 0.55, P.white);
        ring(x, floor + 2, 2, small ? 12 : 20, 0.2, calm ? 1.1 : 0.7, P.cyan, 0.12);
      },
      // the spray a skim throws behind it: beads up and back off both edges of the slide
      skim(x, y, dt) {
        if (calm) return;
        for (let n = dt * 70; n > 0; n -= 1) if (R() < n) { const a = rr(0.15, 1.15), v = rr(90, 230); add(FXP.DROP, x - rr(4, 14), y + 2, -Math.cos(a) * v, -Math.sin(a) * v * 0.9, 0.8, R() < 0.6 ? [P.white, P.cyan] : [P.cyan, P.canal4], R() < 0.35 ? 2 : 1); }
      },
      step(x, wet) { // a foot coming down on wet stone
        if (calm) return;
        for (let i = 0, n = wet ? 5 : 2; i < n; i++) add(FXP.DROP, x + rr(-5, 3), floor - 1, -rr(10, wet ? 80 : 60), -rr(30, wet ? 120 : 70), 0.5, [P.white, P.cyan]);
      },
      drop(x, y, vx, vy, fl) { add(FXP.DROP, x, y, vx, vy, 0.5, [P.white, P.cyan], 1, false, fl); },
      scrape(x, y) { if (calm) return; for (let i = 0; i < 7; i++) add(FXP.SPARK, x, y, -rr(20, 160), -rr(20, 130), rr(0.2, 0.4), [P.white, P.gold, P.amber, P.leather]); },
      threads(x, y) { if (calm) return; for (let i = 0; i < 7; i++) add(FXP.FLAKE, x - i, y, -rr(20, 90), -rr(40, 140), rr(0.7, 1.1), i % 3 ? [P.coat, P.coatDark] : [P.white, P.indigo5], 1, true, floor); },
      pass(x, y) { // a close one: air rushing past, a glint where it nearly touched
        if (calm) return;
        for (let i = 0; i < 4; i++) add(FXP.STREAK, x + rr(-6, 10), y + rr(-14, 10), -rr(260, 380), 0, rr(0.12, 0.2), ['rgba(242,240,255,.55)'], rr(8, 16), false);
        add(FXP.TWINK, x + 6, y - 6, 0, 0, 0.18, [P.white, P.white, P.cyan], 3);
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
          add(FXP.SPARK, x, y, Math.cos(a) * v, Math.sin(a) * v - 40, rr(0.25, 0.5), [P.white, P.gold, P.amber, P.leather]);
        }
        for (let i = 0; i < 6; i++) { const a = rr(-1.4, 0.3), v = rr(60, 160); add(FXP.GRIT, x, y, Math.cos(a) * v, Math.sin(a) * v - rr(30, 80), rr(0.5, 0.8), [pick([P.gold, P.amber, P.white])]); }
        // the target reacts: knocked forward, tumbling, bouncing on the street, then left lying there
        if (ob) {
          const drone = ob.name === 'drone' || ob.name === 'board';
          bodies.push({ ...ob, vx: drone ? rr(170, 210) : rr(210, 250), vy: drone ? -rr(60, 100) : -rr(180, 220), a: 0, va: (drone ? -1 : 1) * rr(10, 14), life: 1.5, max: 1.5, rest: false, smoke: ob.name === 'drone' ? 0.9 : 0 });
        }
      },
      heart(x, y) { // the lost heart in the HUD flashes white and breaks into pixels
        if (calm) return;
        hudBits.push({ k: 'flash', x, y, life: 0.09 });
        for (let i = 0; i < 8; i++) hudBits.push({ k: 'px', x: x + 1 + (i % 4) * 1.5, y: y + 1 + ((i / 4) | 0) * 2, vx: rr(-40, 40), vy: -rr(20, 70), life: rr(0.35, 0.55), c: i % 3 ? P.pink : P.white });
      },
      dim(v) { dim = v; },

      // ----- moments -----
      start(x) {
        if (calm) return;
        ring(x, floor, 3, 30, 0.22, 0.45, P.cyan);
        ring(x, floor, 2, 18, 0.22, 0.5, P.white, 0.08);
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(FXP.DUST, x + s * 3, floor - 1, s * rr(40, 90), -rr(3, 10), rr(0.35, 0.6), [P.indigo5, P.indigo4], rr(2, 3));
        texts.push({ s: 'GO!', x: x + 4, y: floor - 64, vy: -40, life: 0.6, max: 0.6, c: P.white, glow: P.ink, sc: 2 });
      },
      best() { // a new best: pixel confetti shot up from both bottom corners, fluttering down behind the card
        if (calm) return;
        const cols = [[P.gold, P.amber], [P.pink, P.mauve1], [P.cyan, P.canal4], [P.white, P.indigo5]];
        for (let i = 0; i < 80; i++) {
          const s = i % 2 ? -1 : 1;
          add(FXP.FLAKE, s > 0 ? rr(-4, 6) : W - rr(-4, 6), H * rr(0.8, 0.95), s * rr(40, 190), -rr(220, 420), rr(2.2, 3.4), pick(cols), 1, false, H + 10);
        }
        for (let i = 0; i < 6; i++) add(FXP.TWINK, rr(W * 0.1, W * 0.9), rr(H * 0.1, H * 0.6), 0, 0, rr(0.5, 0.9), [P.white, P.gold, P.pink], 3, false);
      },
      // the wire over the tram arcs: a jagged white-blue bolt for a frame or two and sparks dropping off
      wire(x, y, vx, fl) {
        if (calm) return;
        flares.push({ x, y, t: 0, bolt: true, seed: R() * 1000 });
        light(x, y - 2, 12, 'rgb(63,230,220)', 0.6, 0.12, false);
        for (let i = 0, n = 3 + ((R() * 4) | 0); i < n; i++) add(FXP.SPARK, x + rr(-2, 2), y, vx + rr(-60, 60), -rr(10, 70), rr(0.35, 0.7), [P.white, P.white, P.cyan, P.canal4], 1, false, fl);
      },
      rain(dt, y0, y1, rate) { // drops landing on the street: tiny crowns
        if (calm) return;
        let n = dt * rate;
        while (n > 0) { if (R() < n) add(FXP.SPLASH, rr(0, W), rr(y0, y1), 0, 0, 0.2, ['rgba(238,247,255,.8)'], 1); n -= 1; }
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
        for (const c of crowns) c.x -= dx;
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
              if (p.vy > 0 && p.y >= p.fl) { p.life = 0; if (p.s > 1) { p.k = FXP.SPLASH; p.y = p.fl; p.vx = p.vy = 0; p.life = p.max = 0.2; p.c = [P.white]; p.s = 1; } }
              break;
            }
            case FXP.DUST: p.vx -= p.vx * 4 * dt; p.vy -= p.vy * 4 * dt + 6 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.s += dt * 3; break;
            case FXP.PUFF: p.vx -= p.vx * 2 * dt; p.vy -= p.vy * 3 * dt; p.x += p.vx * dt; p.y += p.vy * dt; break;
            case FXP.TWINK: p.vx -= p.vx * 6 * dt; p.vy -= p.vy * 6 * dt - 30 * dt; p.x += p.vx * dt; p.y += p.vy * dt; break;
            case FXP.FLAKE: p.vy += (40 - p.vy) * 2.4 * dt; p.vx -= p.vx * 1.6 * dt; p.x += (p.vx + Math.sin(p.ph + p.life * 4) * 14) * dt; p.y += p.vy * dt; if (p.y > p.fl) p.life = 0; break;
            default: p.x += p.vx * dt; p.y += p.vy * dt;
          }
        }
        for (let i = lights.length - 1; i >= 0; i--) if ((lights[i].life -= dt) <= 0) lights.splice(i, 1);
        for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; if (r.d > 0) r.d -= dt; else if ((r.life -= dt) <= 0) rings.splice(i, 1); }
        for (let i = flares.length - 1; i >= 0; i--) if ((flares[i].t += dt) > (flares[i].bolt ? 0.07 : 0.1)) flares.splice(i, 1);
        for (let i = crowns.length - 1; i >= 0; i--) {
          const c = crowns[i]; c.t += dt;
          if (!c.torn && c.t > 0.11) { // the beads on the fingers' tips tear off
            c.torn = true; const h = crownH(c.t) * c.k, r = crownLip(c.t, c.k);
            for (let n = 0; n < 10; n++) { const a = (n / 10) * Math.PI * 2 + c.ph, v = rr(32, 88); add(FXP.DROP, c.x + Math.cos(a) * r * 1.1, floor + 1 + Math.sin(a) * r * 0.2 - h - 2, Math.cos(a) * v, -rr(60, 150), 0.9, [P.white, P.cyan], R() < 0.4 ? 2 : 1); }
          }
          if (c.t > 0.72) crowns.splice(i, 1);
        }
        for (let i = texts.length - 1; i >= 0; i--) { const t = texts[i]; t.y += t.vy * dt; t.vy *= 1 - 2.5 * dt; if ((t.life -= dt) <= 0) texts.splice(i, 1); }
        for (let i = hudBits.length - 1; i >= 0; i--) { const b = hudBits[i]; if (b.k === 'px') { b.vy += 300 * dt; b.x += b.vx * dt; b.y += b.vy * dt; } if ((b.life -= dt) <= 0) hudBits.splice(i, 1); }
        for (let i = bodies.length - 1; i >= 0; i--) {
          const b = bodies[i];
          if ((b.life -= dt) <= 0) { bodies.splice(i, 1); continue; }
          if (b.rest) continue;
          b.vy += 800 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt;
          if (b.smoke > 0 && R() < dt * 30) add(FXP.DUST, b.x, b.y - 8, rr(-10, 10), -rr(10, 25), rr(0.4, 0.7), [P.indigo4, P.indigo2], rr(1.5, 2.5));
          if (b.y >= b.foot && b.vy > 0) {
            b.y = b.foot;
            if (b.vy > 160) { b.vy = -b.vy * 0.3; b.vx *= 0.5; b.va *= 0.5; for (let k = 0; k < 3; k++) add(FXP.DUST, b.x + rr(-8, 8), floor - 1, rr(-30, 30), -rr(2, 8), rr(0.3, 0.5), [P.indigo5, P.indigo4], rr(1.5, 2.5)); }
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
        for (const p of ps) if (p.k === FXP.DUST) dust(g, p); else if (p.k === FXP.PUFF) puff(g, p);
        for (const c of crowns) crown(g, c, true);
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
          if (p.k === FXP.DUST || p.k === FXP.PUFF) continue;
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
            case FXP.DROP: g.fillStyle = p.c[0]; g.fillRect(x, y, p.s, p.s); if (Math.abs(p.vy) > 60) { g.fillStyle = p.c[1]; g.fillRect(x, y + (p.vy > 0 ? -1 : 1), 1, 1); } break;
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
        for (const c of crowns) crown(g, c, false);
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
        if (dim > 0) { g.globalAlpha = dim; g.fillStyle = P.ink; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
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
          if (b.k === 'flash') { K.icon(g, 'heart', b.x, b.y, P.white); continue; }
          g.fillStyle = b.c; g.fillRect(Math.round(b.x), Math.round(b.y), 1, 1);
        }
      },
    };
    // the crown's shape over time: how high its wall stands, how wide its foot and its lip are, the jet after it
    const ez = (u) => 1 - Math.pow(1 - clamp(u, 0, 1), 3), sq = (u) => { const v = clamp(u, 0, 1); return v * v; };
    const crownH = (t) => 17 * ez(t / 0.09) * (1 - sq((t - 0.12) / 0.3)), crownFoot = (t, k) => (3 + 7 * ez(t / 0.45)) * (0.5 + k * 0.5), crownLip = (t, k) => crownFoot(t, k) + crownH(t) * k * 0.42 + 3 * k * ez(t / 0.25);
    const jetH = (t) => 18 * (ez((t - 0.3) / 0.12) - sq((t - 0.45) / 0.26));
    function crown(g, c, back) {
      const h = crownH(c.t) * c.k, r0 = crownFoot(c.t, c.k), rt = crownLip(c.t, c.k), y0 = floor + 1, hot = c.t < 0.04, r = K.rng(c.seed);
      if (h >= 0.8) for (let i = 0, n = Math.ceil(rt * 6.3); i < n; i++) {
        const a = (i / n) * Math.PI * 2, s = Math.sin(a), cs = Math.cos(a), k = r(); if (s < 0 !== back) continue;
        const hh = h * (0.84 + 0.16 * Math.sin(a * 3 + c.ph)), keep = 1 - clamp((c.t - 0.13 - 0.14 * k) / 0.1, 0, 1), steps = Math.ceil(hh);
        for (let v = 0; v <= steps * keep; v++) {
          const u = v / Math.max(1, steps), rr2 = r0 + (rt - r0) * Math.pow(u, 2.2);
          if (!hot && !back && u > 0.12 && u < 0.85 && k > 0.42 && Math.abs(cs) < 0.9) continue; // see-through between the streaks
          g.fillStyle = hot ? P.white : back ? (u > 0.7 ? P.poolLight : P.pool) : u > 0.85 || u < 0.12 || cs < -0.8 ? P.white : k < 0.2 ? P.white : P.cyan;
          g.fillRect(Math.round(c.x + cs * rr2), Math.round(y0 + s * rr2 * 0.2 - hh * u), 1, 1);
        }
      }
      if (c.t < 0.12 && h > 2) for (let n = 0; n < 10; n++) { // fingers off the lip, a bead on each
        const a = (n / 10) * Math.PI * 2 + c.ph; if (Math.sin(a) < 0 !== back) continue;
        const L = h * 0.32, x = c.x + Math.cos(a) * rt, y = y0 + Math.sin(a) * rt * 0.2 - h; g.fillStyle = back ? P.poolLight : P.white;
        for (let d = 0; d < L; d++) g.fillRect(Math.round(x + Math.cos(a) * d * 0.45), Math.round(y - d), 1, 1);
        g.fillRect(Math.round(x + Math.cos(a) * L * 0.45), Math.round(y - L - 1), 2, 2);
      }
      const j = jetH(c.t) * c.k;
      if (!back && j > 1) { const x = Math.round(c.x), y = Math.round(y0 - j); g.fillStyle = P.cyan; g.fillRect(x + 1, y + 2, 1, y0 - y - 2); g.fillStyle = P.white; g.fillRect(x, y, 1, y0 - y); g.fillRect(x - 1, y0 - 2, 3, 2); if (c.t < 0.44) g.fillRect(x - 1, y - 1, 3, 2); }
    }
    // a puff off a jump or a landing: a hard little ball, 2 or 3 pixels, that breaks up by the Bayer pattern
    function puff(g, p) {
      const k = p.life / p.max, n = k < 0.3 ? 2 : p.s, x = Math.round(p.x) - (n >> 1), y = Math.round(p.y) - (n >> 1);
      g.fillStyle = k > 0.5 ? p.c[0] : p.c[1];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (dith(x + i, y + j, Math.min(1, k * 2.6))) g.fillRect(x + i, y + j, 1, 1);
    }
    // a cloud: a truly translucent disc, lit on top, swelling and thinning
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
      const C = [P.wood, P.leather, P.amber, P.gold, P.gold, P.white];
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
          if (m <= r + 1) { g.fillStyle = m <= r ? P.white : C[3]; g.fillRect(f.x + dx, f.y + dy, 1, 1); }
        }
      };
      if (f.t < 0.03) { for (const [a, L, w] of rays) ray(a, L, w, 0, C); diamond(3); }
      else if (f.t < 0.06) { for (const [a, L, w] of rays) ray(a, L * 1.2, w * 0.55, 0.12, C); diamond(2); }
      else ray(rays[0][0], rays[0][1] * 1.3, 0.6, 0.4, [P.wood, P.wood, P.leather, P.amber, P.gold, P.gold]);
    }
    // a short jagged bolt up to the wire
    function bolt(g, f) {
      const r = K.rng(f.seed | 0);
      let x = f.x, y = f.y;
      g.fillStyle = f.t < 0.035 ? P.white : P.cyan;
      for (let i = 0; i < 7; i++) { g.fillRect(Math.round(x), Math.round(y), 1, 1); x += (r() - 0.5) * 3; y -= 1; }
      g.fillStyle = P.white; g.fillRect(Math.round(f.x) - 1, Math.round(f.y), 3, 1);
    }
    return fx;
  }

  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };

  // ---------- the street: the last tram's line along a canal boulevard ----------
  // Anchored to the bottom edge, far to near, each at its own speed: the sky (0) and its clouds · the far skyline
  // (0.08) · the towers (0.25) · the shops with their pavement (0.55; a quarter of the strip is low, a railing, the
  // tram shelter or an alley, so the sky and the far houses show) · and the play layer (1): tram track, tram, lamps and
  // sign posts, the lane with its water, the quay wall, the canal. Everything a light stands on is on the play layer,
  // so a lamp is always whole and its image in the water lies right under it.
  // Art: px/nl-*.png, made by tools/nl_art.py; water, light, rain, falls and the scarf are drawn here.
  function makeScene(K) {
    const { clamp, font, spr } = K, P = PAL;
    const calm = !!K.C.reduceMotion;
    const R = Math.random;
    let W = 0, H = 0, portrait = false, close = false, runX = 0, PXM = 16, vmax = 29;
    let yPave = 0, yTrack = 0, yLane = 0, yWall = 0, yCanal = 0, G = 0, rowsTrack = 12, rowsLane = 30, rowsWall = 16, depth = 14, camY = 0;
    let at, meta, shopsImg, backImg, groundImg, cour, courMeta, whiteC, redC, boxes = [];
    let seq = [], seqW = 1, names = [], T = 0, lastD = 0, pads = [], lastJ = 0, lastS = 0, tram = null, tramWait = 8, tramCue = false, safeB = 0;
    let lampImg, lampRefl, columns = {}, sky = null, clouds = [], rainN = [], rainF = [], tail = [], runPh = 0, animT = 0, animN = '', stepped = 0, lit = [], scarf = 'b', tailLen = 10, beat = null, strength = 1, cam = 0, who = 0, asked = 0, later = null, sheet = null;
    const press = { jump: 0, slide: 0 };
    const fx = makeFx(K, calm);
    const hue = { cyan: [P.cyan, P.canal4], pink: [P.pink, P.mauve1], gold: [P.gold, P.amber] };
    const rect = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w == null ? 1 : w, h == null ? 1 : h); };

    const scene = {
      behind: 14,
      fx,
      async load() {
        const base = K.C.base, get = (n) => fetch(base + n).then((r) => { if (!r.ok) throw Object.assign(new Error('egg ' + n), { gone: r.status === 404 }); return r.json(); });
        const json = (n) => K.tries(() => get(n)), props = json('px/nl-props.json');
        // a courier: the frames and what the game needs to know about them, which for the five to choose from is in
        // nl-props.json, for another one tried with &hero=N in nl-hero<N>.json. 0 is the red one of before, who only
        // runs when a file is lost or does not fit together: the game always has somebody to run.
        sheet = async (n) => {
          const f = n ? 'px/nl-hero' + n : 'px/nl-courier', r = await Promise.all([n ? props.then((m) => m.heroes[n] || json(f + '.json')) : json(f + '.json'), K.loadImg(f + '.png')]);
          fits(...r); return r;
        };
        let propsImg;
        [meta, propsImg, shopsImg, backImg, groundImg, scene.cast] = await Promise.all([props,
          K.loadImg('px/nl-props.png'), K.loadImg('px/nl-shops.png'), K.loadImg('px/nl-back.png'), K.loadImg('px/nl-ground.png'), K.loadImg('px/nl-cast.png').catch(() => null), scene.wear(K.who())]);
        scene.heroes = Object.entries(meta.heroes).map(([n, h]) => ({ n: +n, name: h.name })); scene.castCell = meta.cast;
        at = { img: propsImg, rects: {} };
        for (const k in meta.props) at.rects[k] = meta.props[k].rects.map((r) => [...r, ...meta.props[k].anchor]);
        names = (K.C.signs || []).filter((s) => s && s.name).map((s) => String(s.name));
        scarf = K.scarf(); strength = K.squash();
        bakeLamp(); bakeColumns(); buildStreet();
      },
      // dress the runner as courier n (the last one asked for wins)
      async wear(n) {
        const my = ++asked; let r; scene.coming = n; later = null;
        try { try { r = await sheet(n); } catch (e) { n = 0; r = await sheet(0); } } finally { if (my === asked) scene.coming = 0; }
        if (my !== asked) return;
        const dress = () => { [courMeta, cour] = r; who = n; later = null; bakeCourier(); };
        if (K.running()) later = dress; else dress(); // (a picture that comes in mid-run is put on before the next one)
      },
      coming: 0, // the courier whose picture is on its way
      who: () => who,
      resize(w, h, o) {
        W = w; H = h; portrait = o.portrait; close = !portrait && h < 270; safeB = o.safeB || 0;
        // bands from the bottom up (art rows)
        const canalH = portrait ? clamp(Math.round(H * 0.26), 56, 84) : Math.round(H * (close ? 0.115 : 0.1));
        rowsWall = portrait ? 16 : close ? 15 : 18; rowsLane = portrait ? 30 : close ? 34 : 36; rowsTrack = portrait || close ? 12 : 14; depth = portrait ? 14 : 16;
        yCanal = H - canalH; yWall = yCanal - rowsWall; yLane = yWall - rowsLane; yTrack = yLane - rowsTrack; yPave = yTrack - 6; G = yWall - 12;
        runX = portrait ? Math.max(34, Math.round(W * 0.2)) : Math.round(W * 0.22); // (34: room behind for the widest courier, in the bigger size)
        // time to react is the same promise on every screen: 1.5 s at the start, 0.8 s at top speed
        PXM = clamp(W / 25, 5, 16); vmax = Math.min(K.cfg.game.maxSpeed, (W - runX) / (PXM * 0.8));
        scene.behind = (runX + 70) / PXM;
        bakeSky();
        fx.resize(W, H, G);
        pads = [];
        if (portrait) { // JUMP on the right, SLIDE on the left, drawn over the lower canal; touch reaches the edge
          const y = yCanal + 33, ph = clamp(H - y - 5 - safeB, 15, 30), m = 6, gap = 6, pw = Math.floor((W - 2 * m - gap) / 2);
          pads = [{ act: 'slide', x: m, y, w: pw, h: ph, label: 'SLIDE' }, { act: 'jump', x: m + pw + gap, y, w: pw, h: ph, label: 'JUMP' }];
        }
      },
      padRects: () => pads,
      padAt(x, y) { if (!pads.length || y < pads[0].y - 4) return null; return x < W / 2 ? 'slide' : 'jump'; },
      vmax: () => vmax,
      ahead: () => (W - runX) / PXM, // metres of street in view ahead of the courier
      pxm: () => PXM,
      reset(S) {
        if (later) later();
        fx.reset(); lastD = S.dist; lastJ = S.jumps; lastS = S.slides; tail = []; tram = null; tramWait = S.attract ? 3 : 1e9; tramCue = false; beat = null; runPh = 0;
        S.posts = []; S.lampZ = 0;
        opening(S);
        if (S.attract) { S.nextRow = 1e9; S.fill = (W * 2) / PXM; } else script(S);
        lamps(S);
      },
      spawn(S) {
        const ahead = (W - runX) / PXM + 16;
        while (S.nextRow < S.dist + ahead) row(S);
        lamps(S);
      },
      // once per drawn frame: what moves by itself
      step(S, dt) {
        T += dt;
        const moving = (S.still ? 0 : S.v) * PXM, cps = clamp(moving / ((courMeta.anims.run.px_per_cycle || 48) * (K.over() ? K.over().q : 1)), 0, 2.5); // (a bigger courier takes longer steps)
        if (S.y <= 0 && S.slide <= 0) runPh = (runPh + dt * (moving > 0 ? Math.max(1.25, cps) : 0)) % 1;
        animT += dt;
        if (beat) { beat.t = beat.t < 0 ? 0 : beat.t + dt; if (beat.t > 0.4) beat = null; } // (its clock starts on the first frame that shows it)
        // the tram: it overtakes on its track, its windows lighting the lane
        if (S.t > 24.2 && !S.attract && !tramCue) { tramCue = true; tramWait = 0; }
        if (!tram) {
          tramWait -= dt;
          if (tramWait <= 0) tram = { x: -130, v: S.attract ? 46 : 62, spray: 0 };
        } else {
          tram.x += tram.v * (W > 200 ? 2.1 : 1) * dt;
          if (tram.x > W + 140) { tram = null; tramWait = 16 + R() * 14; }
          else if (dt > 0 && !calm) {
            if (R() < dt * 1.6) { const px = Math.round(tram.x + 60); if (px > -4 && px < W + 4) fx.wire(px, yTrack + rowsTrack - 4 - 90, tram.v, yLane); }
            for (const wx of [-62, -38, 32, 62]) if (R() < dt * 14) fx.drop(tram.x + wx, yLane - 1, -30 - R() * 50, -30 - R() * 60, yLane + 3);
          }
        }
        if (S.jumps !== lastJ) { lastJ = S.jumps; press.jump = 0.18; }
        if (S.slides !== lastS) { lastS = S.slides; press.slide = 0.18; }
        press.jump = Math.max(0, press.jump - dt); press.slide = Math.max(0, press.slide - dt);
        const moved = (S.dist - lastD) * PXM;
        fx.scroll(moved); lastD = S.dist;
        fx.update(dt);
        if (dt > 0 && !calm) {
          if (S.skim) fx.skim(runX, G, dt);
          else if (S.slide > 0 && S.y <= 0 && !S.attract) fx.slide(runX, dt);
          // a foot in the wet: a little splash twice a cycle, bigger in water
          const f = Math.floor(runPh * 2);
          if (f !== stepped && S.y <= 0 && S.slide <= 0 && moving > 0) { stepped = f; fx.step(runX, !!S.water); }
          fx.rain(dt, yLane + 3, yWall - 2, 7);
          const Gm = K.cfg.game;
          if (!S.attract && S.over <= 0) fx.speed(dt, (S.speed - Gm.startSpeed - 5) / 12, yPave - 60, G - 10, S.speed * PXM);
        }
        // the scarf follows the neck: where the neck was a moment ago, the tail is now
        tailLen += (K.tailGoal(S) - tailLen) * Math.min(1, dt * 6);
      },
      event(kind, e, S, v) {
        if (kind === 'jump') { beat = { land: false, t: -1, k: 1 }; fx.jump(runX); }
        else if (kind === 'land') { beat = { land: true, t: -1, k: clamp(v / JUMP_V, 0.6, 1.25), hard: v > 11 }; runPh = 0; fx.land(runX, v > 11, !!e); }
        else if (kind === 'spark') fx.spark(Math.round(runX + (e.z - S.dist) * PXM), G - e.h);
        else if (kind === 'splash') fx.splash(runX + 3, e.soft);
        else if (kind === 'skim') fx.splash(runX + 12, true);
        else if (kind === 'pass') fx.pass(runX, G - 24);
        else if (kind === 'scrape') fx.scrape(runX + 4, G - 14);
        else if (kind === 'start') fx.start(runX);
        else if (kind === 'best') fx.best();
        else if (kind === 'hit') {
          const x = Math.round(runX + (e.z - S.dist) * PXM), sign = e.type === 'sign';
          const ob = sign ? { name: 'board', i: 0, x, y: G - 29, foot: G + 4 } : { name: 'barrier', i: 0, x: x + 4, y: G + 2, foot: G + 2 };
          fx.hit(runX + 9, sign ? G - 34 : G - 18, ob, S.hearts <= 0);
          if (scarf === 'b' && courMeta.neck) fx.threads(runX - 8, G - 26);
        }
      },
      render(g, S, dt, phase) {
        const lead = S.still ? 0 : (S.lead || 0) * S.v; // the part of a step not simulated yet, so motion is even at any refresh rate
        cam = Math.round((S.dist + lead) * PXM); // whole pixels, the same for all: a lamp, its image and the stones never shift against each other
        const t = calm ? 0 : T, X = (z) => runX + Math.round(z * PXM) - cam;
        camY = calm ? 0 : Math.max(Math.round(Math.min(6, S.y * YPX * 0.12)), beat && beat.land && beat.t < 0.1 ? (beat.hard ? 2 : 1) : 0); // up with a jump; a landing knocks the picture down a pixel for a moment
        g.save(); g.translate(0, camY);
        // ---- sky, far city, towers
        g.drawImage(sky, 0, -8);
        for (const c of clouds) { const w = W + 90, x = Math.round((((c.x * w - cam * 0.03 - t * 1.2) % w) + w) % w) - 80; g.drawImage(c.img, x, c.y); }
        strip(g, backImg, meta.far, cam * 0.08, yPave - meta.far[3] - (close ? 20 : 34));
        rect(g, P.indigo2, 0, yPave - (close ? 20 : 34), W, close ? 20 : 34);
        strip(g, backImg, meta.towers, cam * 0.25, yPave - meta.towers[3]);
        drops(g, rainF, dt, 0.5, P.indigo4, yPave);
        // ---- the shops (0.55) with their pavement
        const shown = street(g, cam * 0.55, t);
        // ---- the play layer: track, lane, quay wall, canal
        band(g, meta.ground.track, rowsTrack, yTrack, true); band(g, meta.ground.lane, rowsLane, yLane, true); band(g, meta.ground.wall, rowsWall, yWall); band(g, meta.ground.canal, H - yCanal, yCanal);
        const posts = [];
        for (const p of S.posts) { const x = X(p.z); if (x > -60 && x < W + 60) posts.push({ x, kind: p.kind, p }); }
        wire(g);
        for (const p of posts) if (p.kind === 'lamp') halo(g, p.x);
        if (tram) drawTram(g);
        lit.length = 0;
        for (const p of posts) if (p.kind === 'lamp') { g.drawImage(lampImg, p.x - (lampImg.width >> 1), yLane + 3 - lampImg.height); lit.push({ x: p.x, y: lampY(), r: 24 }); }
        if (tram) tramLight(g);
        // ---- water in the lane, with the street standing in it
        const ws = [];
        for (const e of S.ents) if (e.type === 'puddle') { const x = X(e.z); if (x < W + 4 && x + e.w > -4) ws.push(e), e.x = x; }
        for (const e of ws) puddle(g, e, e.x, t, S, posts, shown);
        canal(g, t, posts, shown, S, ws);
        fx.drawBack(g, at);
        for (const e of S.ents) if (e.type === 'sign') { const x = X(e.z); if (x > -60 && x < W + 60) drawSign(g, e, x, S, t); }
        for (const e of S.ents) {
          const x = X(e.z);
          if (e.hit || x < -40 || x > W + 40) continue;
          if (e.type === 'barrier') drawBarrier(g, e, x, S, t);
          else if (e.type === 'spark') spr(g, at, 'spark', calm ? 0 : Math.floor(T * 9 + e.ph) % 4, x, G - e.h);
        }
        const big = K.over();
        if (!(S.invuln > 0 && S.hitT <= 0 && !calm && Math.floor(S.t * 12) % 2)) courier(g, S, phase, t, big); else if (big) big.clear();
        let top = g; // in front of the courier
        if (big) { g.restore(); top = big.f; top.save(); top.translate(0, camY); }
        if (S.skim && !calm) fan(top, t);
        fx.draw(top);
        drops(top, rainN, dt, 1, P.slate6, H, lit);
        top.restore();
        if (pads.length) deck(top, phase);
      },
      // the lamps on screen: lantern, and the row their foot stands on (tools/egg_check.py)
      lamps: () => lit.map((L) => ({ x: L.x, head: L.y + camY, foot: yLane + 1 + camY })),
      layout: () => ({ runX, ground: G, pxm: PXM, vmax, top: yPave - 130, street: yPave, track: yTrack, lane: yLane, wall: yWall, canal: yCanal, W, H, portrait, close, safeB, camY, hero: heroBox(), strength }),
      // the water on screen: { kind, x, y, w, h, mirrors: what stands in it, under its source }
      water(S) {
        const out = [];
        for (const e of S.ents) if (e.type === 'puddle' && e.x != null && e.x < W && e.x + e.w > 0) out.push({ kind: e.kind, id: e.id, len: e.len, x: e.x, y: top0() + camY, w: e.w, h: depth, inset: e.ins, mirrors: (e.mir || []).slice() });
        out.push({ kind: 'canal', x: 0, y: yCanal + camY, w: W, h: H - yCanal - camY, mirrors: [] });
        return out;
      },
      PAL: UI,
    };
    const top0 = () => G + 9 - depth - (depth > 14 ? 0 : 1) + 1; // the first row of a puddle: G-6 on phones, G-7 on a desktop
    const lampY = () => yLane + 3 - lampImg.height + 22;

    // ---------- the run's script ----------
    function add(S, type, z, o) { const e = Object.assign({ type, z, hit: false, ph: R() * 6, id: ++uid }, o); S.ents.push(e); return e; }
    function water(S, z, frac, o) { const w = Math.round(clamp(frac * W, 44, 420)), e = add(S, 'puddle', z, Object.assign({ w, len: w / PXM, kind: frac >= (portrait ? 0.7 : 0.45) ? 'flood' : 'puddle' }, o)); return e; }
    const sparks = (S, z0, z1, n, h, arc) => { for (let i = 0; i < n; i++) { const u = n > 1 ? i / (n - 1) : 0; add(S, 'spark', z0 + (z1 - z0) * u, { h: Math.round(h + (arc ? Math.sin(u * Math.PI) * arc : 0)), ph: i }); } };
    const hang = (S, z) => { const e = add(S, 'sign', z, { n: names.length ? names[uid % names.length] : 'NIGHT LINE' }); S.posts.push({ z: z - 28 / PXM, kind: 'post', at: z }); return e; };
    const P_ = () => (portrait ? 0.49 : close ? 0.3 : 0.27), F_ = () => (portrait ? 0.96 : close ? 0.74 : 0.66);
    // the first metres, the same under the start menu and under the run: the courier by a wide puddle, a lamp in it
    function opening(S) {
      const w = portrait ? 0.62 : 0.36, e = water(S, 20 / PXM, w, { soft: true, kind: 'puddle' });
      S.posts.push({ z: e.z + e.len * 0.5, kind: 'lamp' });
      if (!portrait) S.posts.push({ z: e.z + e.len + 130 / PXM, kind: 'lamp' });
      S.lampZ = e.z + e.len * 0.5 + (portrait ? 90 : 260) / PXM;
      if (S.attract && !portrait) { water(S, e.z + e.len + 60 / PXM, 0.3, { soft: true }); }
    }
    // the first 52 seconds by hand, in seconds of travel, so they play the same on every screen; water comes first
    function script(S) {
      const Gm = K.cfg.game, ta = Math.max(0, (vmax - Gm.startSpeed) / Gm.accel);
      const D = (t) => (t <= ta ? Gm.startSpeed * t + Gm.accel * t * t / 2 : Gm.startSpeed * ta + Gm.accel * ta * ta / 2 + vmax * (t - ta));
      const p = P_(), f = F_(), low = (e, n) => sparks(S, e.z + e.len * 0.2, e.z + e.len * 0.86, n, 8);
      let e;
      sparks(S, D(1.9), D(2.9), 3, 20);
      low(water(S, D(4.6), p, { teach: true }), 4);
      low(water(S, D(8), f), 7);
      add(S, 'barrier', D(13)); sparks(S, D(12.7), D(13.35), 5, 44, 26);
      low(water(S, D(14.7), p), 3);
      hang(S, D(17.6)); sparks(S, D(17.4), D(17.9), 3, 12);
      e = water(S, D(20.6), p * 1.05); hang(S, e.z + e.len * 0.55); low(e, 4);
      sparks(S, D(23.8), D(24.8), 4, 20); low(water(S, D(25.4), f * 0.9), 6); low(water(S, D(27.9), p), 4);
      add(S, 'barrier', D(30)); low(water(S, D(32.3), p), 4); add(S, 'barrier', D(35)); sparks(S, D(34.7), D(35.3), 4, 44, 26);
      add(S, 'barrier', D(37.6)); low(water(S, D(38.9), p), 3); hang(S, D(41.6)); add(S, 'barrier', D(43.2));
      e = water(S, D(46), portrait ? 1 : 0.75); sparks(S, e.z + e.len * 0.08, e.z + e.len * 0.3, 3, 8); add(S, 'barrier', e.z + e.len * 0.55); sparks(S, e.z + e.len * 0.3, e.z + e.len * 0.8, 5, 30, 40);
      low(water(S, D(50), p), 4);
      S.nextRow = D(53);
    }
    // then rows at random, as before, with the new water
    function row(S) {
      const r = S.rnd, z = S.nextRow, lvl = clamp((S.t - 30) / 90, 0, 1), k = r(); let extra = 0;
      const low = (e, n) => sparks(S, e.z + e.len * 0.2, e.z + e.len * 0.86, n, 8);
      const jumpArc = () => { if (r() < 0.6) { const h = S.speed * 0.3; sparks(S, z - h, z + h, 5, 40, 28); } };
      if (k < 0.26) { add(S, 'barrier', z); jumpArc(); }
      else if (k < 0.44) { hang(S, z); if (r() < 0.5) sparks(S, z - 2, z + 2, 3, 12); }
      else if (k < 0.66) { const e = water(S, z, P_() * (0.88 + r() * 0.18)); extra = e.len; if (r() < 0.7) low(e, 4); }
      else if (k < 0.78) { const e = water(S, z, F_() * (0.82 + r() * 0.2)); extra = e.len; low(e, 6); if (lvl > 0.2 && r() < 0.5) hang(S, e.z + e.len * 0.6); }
      else if (k < 0.9 && lvl > 0.1) { add(S, 'barrier', z); if (r() < 0.5) hang(S, z + S.speed * 0.95 + 4); else { const e = water(S, z + S.speed * 0.8, P_()); low(e, 3); extra = e.len; } extra += S.speed * 0.95 + 4; }
      else sparks(S, z, z + 8, 5, 20);
      S.nextRow = z + extra + S.speed * (1.25 - lvl * 0.3) + 5 + r() * 7;
    }
    // lamps: one about every hundred pixels, nudged so that one always stands in a puddle, and never in a sign's post
    function lamps(S) {
      const gap = (portrait ? 92 : 168) / PXM, to = S.attract ? S.fill : S.nextRow - 4;
      while (S.lampZ < to) {
        let z = S.lampZ;
        const e = S.ents.find((q) => q.type === 'puddle' && q.z + q.len > z - gap * 0.45 && q.z < z + gap * 0.45);
        if (e) z = clamp(z, e.z + e.len * 0.22, e.z + e.len * 0.8);
        for (const p of S.posts) if (p.kind === 'post') { const d = (z - p.z) * PXM; if (d > -18 && d < 66) z = p.z - 20 / PXM; }
        if (!S.posts.some((p) => p.kind === 'lamp' && Math.abs(p.z - z) < gap * 0.5)) S.posts.push({ z, kind: 'lamp' });
        S.lampZ = Math.max(S.lampZ, z) + gap * (0.92 + S.rnd() * 0.2);
      }
      S.posts = S.posts.filter((p) => p.z > S.dist - scene.behind);
    }

    // ---------- baking ----------
    // a sheet the game can run: a cell, an anchor, a run, and every frame named is on the picture
    function fits(j, im) {
      const [cw, ch] = j.cell, cols = j.cols || Math.floor(im.width / cw), n = cols * Math.floor(im.height / ch);
      if (!(j.anchor.length === 2 && j.anims.run.frames.length) || Object.values(j.anims).some((a) => !a.frames.length || a.frames.some((i) => !(i >= 0 && i < n)))) throw new Error('egg hero');
    }
    function bakeCourier() {
      const [cw, ch] = courMeta.cell, w = cour.width, h = cour.height, src = mk(w, h), sg = src.getContext('2d', { willReadFrequently: true });
      sg.drawImage(cour, 0, 0);
      const d = sg.getImageData(0, 0, w, h).data, cols = courMeta.cols = courMeta.cols || Math.floor(w / cw), n = cols * Math.floor(h / ch), hex = (p) => '#' + [0, 1, 2].map((k) => d[p + k].toString(16).padStart(2, '0')).join('');
      boxes = [];
      whiteC = mk(w, h); let q = whiteC.getContext('2d'); q.drawImage(cour, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = P.white; q.fillRect(0, 0, w, h);
      // each frame's image in the water: the whole figure, upside down and squashed to 12 rows, in two reds (or, with
      // "mirror": "own" in the sheet's JSON, in its own colours, white one step darker)
      redC = mk(cw * n, 12); q = redC.getContext('2d');
      const reds = ['#bf3438', '#de5764'].map((c) => parseInt(c.slice(1, 3), 16));
      for (let i = 0; i < n; i++) {
        const ox = (i % cols) * cw, oy = Math.floor(i / cols) * ch; let x0 = cw, x1 = 0, y0 = ch, y1 = 0;
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (d[((oy + y) * w + ox + x) * 4 + 3] > 127) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        if (x1 < x0 || y1 < y0) { boxes[i] = [0, 0, 1, 1]; continue; } // an empty cell at the end of the sheet
        boxes[i] = [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
        const rows = Math.max(8, Math.round((y1 - y0) / 3.5));
        for (let j = 0; j < Math.min(12, rows); j++) for (let x = x0; x <= x1; x++) {
          let red = 0, any = 0; const own = {};
          for (let k = 0; k < 4; k++) { const y = y1 - Math.round((j + k / 4) * (y1 - y0) / rows), p = ((oy + y) * w + ox + x) * 4; if (y >= 0 && d[p + 3] > 127) { any++; if (reds.includes(d[p])) red++; const c = hex(p); own[c] = (own[c] || 0) + 1; } }
          if (any > 1) { q.fillStyle = red > 1 ? P.coat : P.coatDark; if (courMeta.mirror === 'own') { const c = Object.keys(own).sort((a, b) => own[b] - own[a])[0]; q.fillStyle = c === P.white ? P.indigo5 : c; } q.fillRect(i * cw + x, j, 1, 1); }
        }
      }
    }
    function bakeLamp() {
      const r = at.rects.lamp[0]; lampImg = mk(r[2], r[3]); lampImg.getContext('2d').drawImage(at.img, r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]);
      // the lamp in a puddle: the post comes down from the far edge, the lantern hangs at the near one
      lampRefl = mk(15, 12); const q = lampRefl.getContext('2d');
      // the post in its own light, then the lantern's panes between dark bars, then the cap: upside down, near rim last
      const rows = [[7, 3], [9, 3], [9, 3], [11, 3], [11, 0], [11, 0], [11, 0], [11, 0], [11, 0], [13, 0], [13, -1], [7, -1]];
      rows.forEach(([w, post], j) => {
        const x = 7 - (w >> 1);
        if (post < 0) { rect(q, P.leather, x, j, w, 1); return; }
        rect(q, P.amber, x, j, w, 1); if (post) { rect(q, P.leather, 6, j, 3, 1); return; }
        rect(q, P.gold, x + 1, j, w - 2, 1); rect(q, P.leather, 4, j); rect(q, P.leather, 10, j); if (j > 4 && j < 8) rect(q, P.white, 7, j);
      });
    }
    // long broken columns of light in the canal: 8 positions of the water
    function bakeColumns() {
      for (const k of ['gold', 'cyan', 'pink']) {
        columns[k] = [];
        for (let f = 0; f < 8; f++) {
          const c = mk(34, 46), q = c.getContext('2d'), wide = k === 'gold' ? 5 : 13;
          for (let j = 0; j < 46; j++) {
            const u = j / 46, hit = (j * 5 + f * 2 + (j >> 2)) % 9;
            if (j > 5 && hit < 2 + u * 5) continue;
            const dx = Math.round(Math.sin(j * 0.7 + f * Math.PI / 4) * (0.6 + u * 2.6)), w = Math.max(2, Math.round(wide * (1 - u * 0.5) + ((j * 7) % 3) - 1 + (k === 'gold' && j % 4 === 0 ? 3 : 0)));
            rect(q, u < 0.3 ? hue[k][0] : u < 0.7 ? (k === 'gold' ? P.amber : hue[k][0]) : hue[k][1], 17 - (w >> 1) + dx, j, w, 1);
          }
          columns[k].push(c);
        }
      }
    }
    function bakeSky() {
      sky = mk(W, yPave + 8); const q = sky.getContext('2d'), h = yPave + 8;
      rect(q, P.indigo2, 0, 0, W, h); const steps = [[0.14, P.indigo3], [0.66, P.indigo4]];
      for (const [k, c] of steps) { const y = Math.round(h * k); for (let x = 0; x < W; x++) { const e = Math.round(Math.sin(x * 0.045 + k * 9) * 2.4 + Math.sin(x * 0.017 + k * 4) * 3); rect(q, c, x, y + e, 1, h); } }
      clouds = [[0.15, 0.08, 1], [0.62, 0.2, 0.7], [0.95, 0.04, 0.85]].map(([x, y, s]) => ({ x, y: Math.round(yPave * y), img: cloud(Math.round(64 * s + (portrait ? 0 : 20)), Math.round(17 * s)) }));
    }
    function cloud(w, h) {
      const c = mk(w, h + 1), q = c.getContext('2d');
      const bumps = [[0.3, 0.55, 0.2], [0.52, 0.98, 0.17], [0.72, 0.5, 0.2]];
      for (let x = 0; x < w; x++) {
        const u = x / w; let y = Math.min(1, Math.min(u, 1 - u) * 5) * 0.2;
        for (const [m, k, r] of bumps) { const d = (u - m) / r; if (Math.abs(d) < 1) y = Math.max(y, k * Math.sqrt(1 - d * d)); }
        const hh = Math.round(Math.round(y * h / 2) * 2); rect(q, P.indigo5, x, h - hh, 1, Math.min(hh, 2)); rect(q, P.indigo4, x, h - hh + 2, 1, Math.max(0, hh - 2));
      }
      return c;
    }
    // the order of the houses: a seeded shuffle of bags, two shops then an opening, so no stretch repeats for minutes
    function buildStreet() {
      const r = K.rng(1905), by = (n) => meta.shops.find((m) => m.name === n), shops = meta.shops.filter((m) => !['alley', 'shelter', 'railing'].includes(m.name));
      const gaps = [['railing'], ['shelter'], ['alley', 'railing'], ['shelter', 'railing'], ['alley']];
      const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
      let x = 0, n = 0; seq = [];
      const put = (m) => { seq.push({ m, x, n: m.sign ? n++ : 0 }); x += m.rect[2]; };
      for (let b = 0; b < 4; b++) { const s = shuffle(shops), q = shuffle(gaps); s.forEach((m, i) => { put(m); if (i % 2 === 1) for (const gn of q[(i >> 1) % q.length]) put(by(gn)); }); }
      seqW = x;
    }

    // ---------- backdrops ----------
    function strip(g, img, [sx, sy, w, h], off, y) { const o = ((Math.round(off) % w) + w) % w; for (let x = -o; x < W; x += w) g.drawImage(img, sx, sy, w, h, x, y, w, h); }
    function band(g, [sy, h], rows, y, low) { const w = meta.ground.w, o = ((Math.round(cam) % w) + w) % w, s = low ? sy + h - Math.min(h, rows) : sy; for (let x = -o; x < W; x += w) g.drawImage(groundImg, 0, s, w, Math.min(h, rows), x, y, w, Math.min(h, rows)); }
    function street(g, off, t) {
      const o = ((Math.round(off) % seqW) + seqW) % seqW, shown = [];
      strip(g, shopsImg, meta.pave, off, yPave);
      for (let k = -1; k <= 1; k++) for (const q of seq) {
        const x = q.x + k * seqW - o, [sx, sy, w, h] = q.m.rect;
        if (x + w < -20 || x > W + 20) continue;
        const y = yPave - h; g.drawImage(shopsImg, sx, sy, w, h, x, y, w, h);
        if (q.m.sign && names.length) { const [a, b, sw, sh] = q.m.sign; name(g, names[q.n % names.length], x + a, y + b, sw, sh, hue[q.m.neon][0], t); }
        if (q.m.fall) fall(g, x + q.m.fall[0] - 1, y + q.m.fall[1], yPave + 2, 3, t, q.x);
        if (q.m.neon || q.m.win.length) shown.push({ x: x + q.m.nx, w: q.m.nw, c: q.m.neon, x0: x, win: q.m.win });
      }
      return shown;
    }
    // a name on a blank board: whole if it fits, a ticker if not
    function name(g, s, x, y, w, h, c, t) {
      const tw = font.width(s), ty = y + ((h - 5) >> 1);
      if (tw <= w) { font.text(g, s, x + ((w - tw) >> 1), ty, c); return; }
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      const span = tw + 12, o = Math.floor(t * 14) % span; font.text(g, s, x + 2 - o, ty, c); font.text(g, s, x + 2 - o + span, ty, c); g.restore();
    }
    // pouring water: a lit stream whose light runs down it, and foam where it lands
    function fall(g, x, y0, y1, w, t, ph, foam) {
      const f = Math.floor(t * 18);
      rect(g, P.canal4, x, y0, w, y1 - y0); rect(g, P.cyan, x, y0, 1, y1 - y0);
      for (let y = y0; y < y1; y++) { const k = (y - f + ph * 3) % 11; if (k === 0 || k === 1 || k === -1) rect(g, P.white, x + (w > 2 ? 1 : 0), y, Math.max(1, w - 1), 1); else if (k === 6 || k === -5) rect(g, P.cyan, x, y, w, 1); }
      if (foam !== false) splashlet(g, x + (w >> 1), y1, Math.floor(t * 9 + ph) % 3, w + 2);
    }
    // where water lands: a low crown of foam in three frames, thrown out from the middle
    const CROWN = [
      ['..#.......#..', '....#.#.#....', '.#..##.##..#.', '..##.###.##..', '.###########.'],
      ['#.....#.....#', '...#.....#...', '.#...#.#...#.', '..#.##.##.#..', '.###.###.###.'],
      ['.............', '#..#..#..#..#', '....#...#....', '.##..###..##.', '####.###.####'],
    ];
    const BIG_CROWN = [
      ['.....#.......#.....', '..#.....#.......#..', '.....##.#.##.#.....', '.#...##.###.##...#.', '..##..#######..##..', '...#############...', '.#################.'],
      ['.#.......#.......#.', '....#.........#....', '#.....#..#..#.....#', '...#..##.#.##..#...', '..##.#.#####.#.##..', '.#..##.#####.##..#.', '..######.########..'],
      ['...................', '#...#.........#...#', '.......#...#.......', '..#..#...#...#..#..', '.....##.#.#.##.....', '#..####..#..####..#', '.######.###.######.'],
    ];
    function splashlet(g, x, y, f, r) {
      const big = r > 5, c = (big ? BIG_CROWN : CROWN)[f], w = c[0].length; g.fillStyle = P.white;
      for (let j = big ? 0 : 1; j < c.length; j++) for (let i = 0; i < w; i++) if (c[j].charCodeAt(i) === 35) g.fillRect(x - (w >> 1) + i, y + 1 - c.length + j, 1, 1);
      rect(g, P.cyan, x - r - 2, y + 1, r * 2 + 5, 1);
    }
    // the overhead line: the contact wire, the thin carrier that sags from mast to mast above it, droppers between them
    function wire(g) {
      const y = yTrack + rowsTrack - 4 - 93, w = 168, o = ((Math.round(cam) % w) + w) % w; g.fillStyle = P.ink; g.fillRect(0, y, W, 1);
      for (let x = 0; x < W; x++) { const u = ((x + o) % w) / w, dy = Math.round(12 - 34 * u * (1 - u)); g.fillRect(x, y - dy, 1, 1); if ((x + o) % 28 === 14) g.fillRect(x, y - dy, 1, dy); }
    }
    // a lamp's light: warm round the lantern and fading out in five dithered steps, and a pool on the stones at its foot
    function disc(g, x, y, rx, ry) { for (let j = -ry; j <= ry; j++) { const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (j * j) / (ry * ry + 0.01)))); g.fillRect(x - hw, y + j, hw * 2 + 1, 1); } }
    const WARM = '#b25c00'; // a lamp's light, added to what it falls on
    const SHEEN = [[-21, 1, 7, P.leather], [-13, 3, 9, P.amber], [-19, 4, 6, P.leather], [9, 1, 8, P.amber], [5, 4, 11, P.leather], [14, 3, 7, P.amber], [-5, 6, 9, P.amber], [-9, 5, 5, P.leather], [-2, 8, 7, P.leather]];
    const GLOW = 34; let glow = null;
    function bakeGlow() {
      glow = mk(GLOW * 2 + 1, GLOW * 2 + 1); const q = glow.getContext('2d'), N = 5, B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      for (let j = -GLOW; j <= GLOW; j++) for (let i = -GLOW; i <= GLOW; i++) {
        const u = 1 - Math.hypot(i, j) / GLOW; if (u <= 0) continue;
        const v = Math.pow(u, 1.35) * N, n = Math.min(N, Math.floor(v) + (v % 1 > 0.25 + ((B[(j & 3) * 4 + (i & 3)] + 0.5) / 16) * 0.5 ? 1 : 0)); // flat steps, dithered only where they meet
        if (n) { q.globalAlpha = n / N; rect(q, '#e06a08', GLOW + i, GLOW + j); }
      }
    }
    function halo(g, x) {
      if (!glow) bakeGlow();
      const y = lampY(); g.globalCompositeOperation = 'lighter'; g.drawImage(glow, x - GLOW, y - GLOW); g.fillStyle = WARM;
      g.globalAlpha = 0.4; disc(g, x, yLane + 3, 26, 5); g.globalAlpha = 0.6; disc(g, x, yLane + 3, 15, 3);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      for (const [dx, dy, n, c] of SHEEN) rect(g, c, x + dx, yLane + 3 + dy, n, 1); // the wet stones catch it in strokes
    }

    // ---------- the tram ----------
    function drawTram(g) { spr(g, at, 'tram', 0, Math.round(tram.x), yTrack + rowsTrack - 4); }
    const WIN = [-92, -59, -36, -13, 11, 35, 80];
    function tramLight(g) { // its windows on the wet stones
      g.fillStyle = WARM; g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.55;
      for (const wx of WIN) for (let j = 0; j < 9; j++) g.fillRect(Math.round(tram.x) + wx - 8 - j, yLane + 2 + j, 16, 1);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }

    // ---------- water in the lane ----------
    // Each puddle is built once, when it first comes up: a pale flat body far lighter than the stones, a dark line at
    // its far bank, the street behind it as one mirrored mass, a near third that catches the sky, an unbroken white rim.
    function bakePuddle(e) {
      const w = e.w, D = depth, r = K.rng(e.id * 77 + 5), c = mk(w + 6, D + 3), q = c.getContext('2d'), cap = 15, ins = [];
      for (let j = 0; j < D; j++) { const u = Math.abs(j - (D - 1) * 0.5) / (D * 0.5); ins[j] = Math.round((1 - Math.sqrt(Math.max(0, 1 - u * u))) * cap + (j % 3 === 1 ? r() * 2 : 0)); }
      ins[0] = Math.max(ins[0], cap - 3); ins[D - 1] = Math.max(ins[D - 1], cap - 4);
      const X0 = (j) => 3 + ins[j], X1 = (j) => 3 + w - ins[j];
      for (let j = 0; j < D; j++) rect(q, P.slate2, X0(j) - 2, j + 1, X1(j) - X0(j) + 4, 2); // the damp stone round it
      for (let j = 0; j < D; j++) rect(q, j === 0 ? P.slate1 : P.pool, X0(j), j + 1, X1(j) - X0(j), 1);
      let x = X0(1), h = 1; // the street front, mirrored: one mass with a stepped edge
      while (x < X1(1)) { const n = 5 + Math.floor(r() * 11); h = r() < 0.62 ? 1 : 2; for (let j = 1; j <= h; j++) { const a = Math.max(x, X0(j)), b = Math.min(x + n, X1(j)); if (b > a) rect(q, P.mirror, a, j + 1, b - a, 1); } x += n; }
      const nl = D - 3; // the near light, a long lens
      for (let j = nl; j < D - 1; j++) { const k = (D - 1 - j) * 5; if (X1(j) - X0(j) > k * 2) rect(q, P.poolLight, X0(j) + k, j + 1, X1(j) - X0(j) - k * 2, 1); }
      for (let j = Math.floor(D * 0.55); j < D; j++) { // the rim, unbroken from end to end
        const a = X0(j), b = X1(j), na = j < D - 1 ? X0(j + 1) : (a + b) >> 1, nb = j < D - 1 ? X1(j + 1) : (a + b) >> 1;
        rect(q, P.white, a, j + 1, Math.max(1, na - a), 1); rect(q, P.white, Math.min(nb, b - 1), j + 1, Math.max(1, b - nb), 1);
      }
      e.img = c; e.out = mk(w + 6, D + 3); e.ins = ins;
      e.gl = Array.from({ length: e.kind === 'flood' ? 5 : 2 }, () => [0.15 + r() * 0.7, 4 + Math.floor(r() * (D - 7)), r()]);
      e.fa = [0.3 + r() * 0.1, 0.62 + r() * 0.12];
    }
    const wave = (j, t) => Math.round(Math.sin(j * 0.9 + Math.floor(t / 0.12) * (portrait ? 0.26 : 0.36)) * (0.5 + j * 0.03));
    function puddle(g, e, x, t, S, posts, shown) {
      if (!e.img || e.img.width !== e.w + 6) bakePuddle(e);
      const D = depth, o = e.out, q = o.getContext('2d'), y = top0();
      q.globalCompositeOperation = 'copy'; q.drawImage(e.img, 0, 0); q.globalCompositeOperation = 'source-over';
      const mir = e.mir = [];
      // an image in the water, row by row, shifted by whole pixels as the surface moves; kept inside the rim
      const inWater = (j, a, n) => { const l = 4 + e.ins[j], r2 = 2 + e.w - e.ins[j], s = Math.max(a, l), f = Math.min(a + n, r2); return f > s ? [s, f - s] : null; };
      const img = (src, sx, sy, sw, rows, cx, j0) => {
        for (let j = 0; j < rows; j++) {
          const jj = j0 + j; if (jj < 1 || jj > D - 2) continue;
          const px = cx - (sw >> 1) + wave(jj, t), k = inWater(jj, px, sw);
          if (k) q.drawImage(src, sx + k[0] - px, sy + j, k[1], 1, k[0], jj + 1, k[1], 1);
        }
      };
      // the lit windows of the shops, upside down at the far bank
      for (const s of shown) for (const [wx, ww] of s.win) { const cx = s.x0 + wx - x + 3; for (let j = 1; j < (portrait ? 3 : 4); j++) { const k = inWater(j, cx + wave(j, t), j < 3 ? ww : ww >> 1); if (k) rect(q, j < 3 || !calm && (j + wx) % 2 ? P.amber : P.gold, k[0], j + 1, k[1], 1); } }
      // neon over the shops: their arches upside down, in two tones (they drift: they stand further off)
      for (const s of shown) {
        const cx = s.x - x + 3, w = Math.min(portrait ? 14 : 24, Math.round(s.w * 0.5)); if (cx < 6 || cx > e.w || !s.c || s.c === 'gold') continue;
        const c = hue[s.c][0];
        for (let j = 0; j < (portrait ? 3 : 4); j++) { const ww = j < 2 ? w : j === 2 ? Math.round(w * 0.6) : 7, px = cx - (ww >> 1) + wave(j + 4, t), k = inWater(j + 4, px, ww); if (!k) continue; rect(q, c, k[0], j + 5, k[1], 1); if (!portrait && j > 0 && j < 3) { const m = inWater(j + 4, px + 3, ww - 6); if (m) rect(q, P.mirror, m[0], j + 5, m[1], 1); } }
        mir.push({ kind: s.c, x: s.x });
      }
      if (tram) for (const wx of WIN) { const cx = Math.round(tram.x) + wx - x + 3; for (let j = 2; j < (portrait ? 4 : 5); j++) { const k = inWater(j, cx - 6 + wave(j, t), j < 4 ? 13 : 9); if (k) rect(q, P.amber, k[0], j + 1, k[1], 1); } }
      for (const p of posts) {
        const cx = p.x - x + 3; if (cx < 8 || cx > e.w - 4) continue;
        if (p.kind === 'lamp') { img(lampRefl, 0, 0, 15, 12, cx, D - 13); mir.push({ kind: 'lamp', x: p.x }); }
      }
      for (const s of S.ents) if (s.type === 'sign') { const sx = runX + Math.round(s.z * PXM) - cam, cx = sx - x + 3; if (cx < -14 || cx > e.w + 16) continue; for (let j = 0; j < 6; j++) { const ww = j < 3 ? 30 : j === 3 ? 26 : 16, px = cx - (ww >> 1) + wave(j + 3, t), k = inWater(j + 3, px, ww); if (k) rect(q, j === 1 ? P.slate4 : P.cyan, k[0], j + 4, k[1], 1); } if (cx > 12 && cx < e.w - 8) mir.push({ kind: 'sign', x: sx }); }
      // the courier, under their own feet
      const cr = runX - x + 3;
      if (cr > -20 && cr < e.w + 26 && S.hitT <= 0) { const f = frame(S), sink = 5 + Math.round(S.y * YPX * 0.14); const [cw] = courMeta.cell, ax = courMeta.anchor[0], [sx0, sy0] = stretch(S), big = K.over(), sx = sx0 * (big ? big.q : 1), sy = sy0 * (big ? big.q : 1), mw = Math.round(cw * sx), mh = Math.round(12 * sy); let im = redC, ix = f * cw; if (mw !== cw || mh !== 12) { const m = mirC.getContext('2d'); mirC.width = mw; mirC.height = mh; m.imageSmoothingEnabled = false; m.drawImage(redC, ix, 0, cw, 12, 0, 0, mw, mh); im = mirC; ix = 0; } /* it squashes along */ for (let j = 0; j < mh; j++) { const jj = sink + 1 + j; if (jj > D - 2) break; const px = cr - Math.round(ax * sx) + wave(jj, t), k = inWater(jj, px, mw); if (k) q.drawImage(im, ix + k[0] - px, j, k[1], 1, k[0], jj + 1, k[1], 1); } if (cr > 6 && cr < e.w - 6) mir.push({ kind: 'courier', x: runX }); }
      if (!calm) {
        // a shine sweeps it twice: as it comes into view, and just before the courier reaches it
        const right = x + e.w * 0.5 < W, eta = (x - runX) / (S.speed * PXM);
        if (right && e.s1 == null) e.s1 = t; if (eta < 0.6 && !S.attract && e.s2 == null) e.s2 = t; if (S.attract && e.s1 != null && t - e.s1 > 4) e.s1 = t;
        for (const s of [e.s1, e.s2]) if (s != null && t - s < 0.45) { const px = Math.round(((t - s) / 0.45) * (e.w + 24)) - 8; for (let j = 1; j < D - 1; j++) { const k = inWater(j, px - j, e.kind === 'flood' ? 6 : portrait ? 2 : 3); if (k) rect(q, P.white, k[0], j + 1, k[1], 1); } }
        for (const [u, j, ph] of e.gl) { const k = (t * 0.7 + ph * 3) % 1.6; if (k < 0.34) { const a = inWater(j, 3 + Math.round(u * e.w) - 2, k > 0.1 && k < 0.24 ? 5 : 3); if (a) rect(q, P.white, a[0], j + 1, a[1], 1); } }
        const rg = (t * 0.8 + e.ph) % 1.7; // one rain ring at a time
        const shining = [e.s1, e.s2].some((s) => s != null && t - s < 0.45); // (one thing at a time on a small puddle)
        if (rg < 0.5 && !(shining && portrait)) { const n = Math.floor(rg / 0.17), hw = 2 + n * 3, cx = Math.round(e.w * (0.25 + ((Math.floor((t * 0.8 + e.ph) / 1.7) * 37) % 50) / 100)), cy = Math.floor(D * 0.55); for (const [dx, dy, ww] of [[-hw + 2, -1 - (n >> 1), hw * 2 - 3], [-hw + 2, 1 + (n >> 1), hw * 2 - 3], [-hw, 0, 1], [hw, 0, 1]]) { const a = inWater(clamp(cy + dy, 1, D - 2), cx + dx, ww); if (a) rect(q, P.white, a[0], cy + dy + 1, a[1], 1); } }
      }
      g.drawImage(o, x - 3, y - 1);
      // it spills over the coping into the canal in two thin falls
      for (const u of e.fa) { const fx0 = x + Math.round(e.w * u); rect(g, P.poolLight, fx0 - 1, y + D - 1, 5, 1); rect(g, P.poolLight, fx0, y + D, 3, yWall + 4 - y - D); rect(g, P.white, fx0, y + D, 1, yWall + 4 - y - D); fall(g, fx0, yWall + 4, yCanal, 3, t, e.id + u * 9); }
    }

    // ---------- the canal ----------
    function canal(g, t, posts, shown, S, ws) {
      const f = Math.floor(t * 8), y = yCanal, n = H - y;
      const col = (k, x, w) => { const h = Math.min(46, n - 2); g.drawImage(columns[k][(f + (Math.abs(x) >> 4)) % 8], 0, 0, 34, h, x - 17, y + 2, 34, h); };
      for (const s of shown) if (s.c && s.x > -10 && s.x < W + 10) col(s.c, s.x);
      for (const p of posts) if (p.kind === 'lamp') col('gold', p.x);
      // drain spouts in the wall
      const w = portrait ? 118 : 190, o = ((Math.round(cam) % w) + w) % w;
      for (let x = 46 - o; x < W + 20; x += w) { if (x < -20) continue; fall(g, x - 2, yWall + 10, y, 5, t, 3); spr(g, at, 'spout', 0, x, yWall + 11); rings(g, x, y + 3, f); }
      for (const e of ws) for (const u of e.fa) rings(g, e.x + Math.round(e.w * u) + 1, y + 2, f, true);
      // the surface: one unbroken bright line, dashes drifting under it
      rect(g, P.cyan, 0, y, W, 1); rect(g, P.canal4, 0, y + 1, W, 1);
      const L = [[3, 12, 61], [5, 7, 43], [8, 15, 97], [12, 9, 71], [17, 14, 113]];
      L.forEach(([dy, len, every], i) => { if (dy > n - 4) return; const span = every * Math.ceil((W + every) / every), so = ((Math.round(cam + (calm ? 0 : t * (4 + i * 2))) % every) + every) % every; for (let x = -so; x < span; x += every) rect(g, i < 2 ? P.cyan : P.canal4, x + ((i * 17) % 23), y + dy, len, 1); });
      // the courier's red in it (or the two colours the sheet names as "canal"), broken by the swell
      const tint = courMeta.canal || [P.coat, P.coatDark];
      if (S.y < 1.6 && n > 20) for (let j = 0; j < 5; j++) { const ww = [5, 9, 7, 4, 3][j], dx = calm ? 0 : Math.round(Math.sin(f * 0.8 + j * 1.3) * 1.6); rect(g, tint[j % 2], runX - (ww >> 1) + dx, y + 4 + j * 2, ww, 1); }
    }
    function rings(g, x, y, f, small) { const r = (small ? 5 : 8) + (f % 4) * 2; rect(g, P.cyan, x - r, y, r * 0.7 | 0, 1); rect(g, P.cyan, x + r - (r * 0.7 | 0), y, r * 0.7 | 0, 1); if (!small) rect(g, P.canal4, x - 5, y + 2, 11, 1); }

    // ---------- hazards ----------
    const near = (e, S) => (e.z - S.dist) / Math.max(6, S.speed); // seconds until it is here
    function drawBarrier(g, e, x, S, t) {
      rect(g, P.slate1, x - 10, G + 2, 21, 1); // its shadow on the stones
      spr(g, at, 'barrier', 0, x, G + 2);
      const tell = near(e, S) < 0.75, on = calm || tell ? Math.floor(t * 12) % 3 > 0 || calm : Math.floor(t * 2.6 + e.ph) % 2;
      if (on && !e.safe) { rect(g, P.danger, x - 2, G - 19, 4, 3); rect(g, P.white, x - 1, G - 19, 1, 1); if (tell) { rect(g, P.danger, x - 5, G - 18, 2, 1); rect(g, P.danger, x + 4, G - 18, 2, 1); rect(g, P.danger, x - 1, G - 22, 1, 2); } }
    }
    function drawSign(g, e, x, S, t) {
      const y = G - 28, sway = e.hit && !calm ? Math.round(Math.sin(S.t * 16) * Math.max(0, 3 - (S.dist - e.z) * 0.4)) : 0;
      spr(g, at, 'sign', 0, x + sway, y);
      const [a, b, w, h] = meta.signName;
      if (e.hit) rect(g, P.ink, x - 19 + sway, y - 11, 38, 10);
      else name(g, e.n, x - 30 + a, y - 50 + b, w, h, P.white, t);
      const tell = near(e, S) < 0.75;
      if (tell && !e.safe && !e.hit && (calm || Math.floor(t * 12) % 3 > 0)) { rect(g, P.danger, x - 19, y + 1, 38, 1); rect(g, P.danger, x - 19, y, 2, 1); rect(g, P.danger, x + 17, y, 2, 1); }
    }

    // ---------- the courier ----------
    const lasts = (n) => { const a = courMeta.anims[n]; return a && a.ms ? a.ms.reduce((p, q) => p + q, 0) / 1000 : 0; };
    function pick(S) { // which animation, and how far into it
      if (S.over > 0) return ['hit', 0.2 - Math.min(0.1, S.hitT)];
      if (S.hitT > 0) return ['hit', 0.2 - S.hitT];
      if (S.attract || S.still) return ['idle', T];
      if (S.slide > 0 && S.y * YPX < 14) return S.slid < 0.05 && !signOver(S) ? ['slide_in', 0] : ['slide', Math.max(0, S.slid - 0.05)]; // (under a sign: straight into the low frames)
      if (S.y > 0 || S.vy > 0) { const u = lasts('jump_take') || 0.04, v = S.vy; return S.air < u ? ['jump_take', S.air] : Math.abs(v) < 2 ? ['jump_apex', (2 - v) / GRAV] : v > 0 ? ['jump_rise', S.air - u] : ['jump_fall', (-2 - v) / GRAV]; }
      if (beat && beat.land && beat.t < lasts('land')) return ['land', beat.t];
      return ['run', 0];
    }
    const BACKUP = { slide_in: 'slide', jump_take: 'jump_rise', jump_fall: 'jump_apex', jump_apex: 'jump_rise' };
    const anim = (n) => { const A = courMeta.anims; while (!A[n] && BACKUP[n]) n = BACKUP[n]; return A[n] || A.run; };
    function frame(S) {
      const [n, t] = pick(S), a = anim(n);
      if (a.per === 'ground') return a.frames[Math.floor(runPh * a.frames.length) % a.frames.length];
      if (!a.ms) return a.frames[0];
      const sum = a.ms.reduce((p, q) => p + q, 0) / 1000; let u = a.loop ? (calm && n === 'idle' ? 0 : t % sum) : Math.min(t, sum - 0.001);
      for (let i = 0; i < a.frames.length; i++) { if ((u -= a.ms[i] / 1000) < 0) return a.frames[i]; }
      return a.frames[a.frames.length - 1];
    }
    // Squash and stretch: how wide and how high the figure is drawn, round the point between the feet. Looks only: the
    // bodies that collide and the jump's arc know nothing of it. Takeoff: tall and thin at once, normal again by 0.22 s.
    // Falling: longer with the speed. Landing: a pancake (flatter the harder the landing) held for 33 ms, one overshoot,
    // normal by 0.22 s. All times `strength` (egg.json, &squash=) and the animation's own `squash_w`, the share of it
    // used on those frames (1 if not given; less for frames that are drawn squashed already). Never with reduced motion.
    const BEAT = { take: [0.75, 1.3], tau: 0.075, end: 0.22, fall: [0.85, 1.2], dive: [0.72, 1.4], land: 0.35, hold: 0.033, over: [0.94, 1.08], top: 0.11 };
    function stretch(S) {
      const [sx, sy] = squash(S), big = K.over(), d = ducked = duck(S, boxes[frame(S)][3] * sy * (big ? big.q : 1));
      return [sx * (1 + (1 - d) * 0.5), sy * d];
    }
    // a slide under a sign: whoever sits too high for it is pressed down to fit while it passes over them (the rules
    // let every courier through at both sizes, so it must not look as if the head went into the board)
    const UNDER = 28;
    let ducked = 1; // (how far the one drawn last was pressed: 1 is not at all)
    const signOver = (S) => { let u = 0; for (const e of S.ents) if (e.type === 'sign' && !e.hit) u = Math.max(u, clamp((54 - Math.abs(e.z - S.dist) * PXM) / 14, 0, 1)); return u; };
    function duck(S, h) {
      if (!(S.slide > 0) || S.y > 0 || h <= UNDER) return 1;
      return 1 - (1 - UNDER / h) * signOver(S);
    }
    function squash(S) {
      const n = pick(S)[0], A = courMeta.anims;
      if (calm || !strength || n === 'idle' || n === 'hit') return [1, 1];
      const out = (u) => 1 - (1 - u) * (1 - u), one = [1, 1]; let a = one, b = one, u = 0;
      if (S.y > 0 || S.vy > 0) {
        const f = clamp((-2 - S.vy) / 6, 0, 1), e = Math.exp(-BEAT.end / BEAT.tau);
        if (f > 0) { b = S.slide > 0 ? BEAT.dive : BEAT.fall; u = f; }
        else if (beat && !beat.land && beat.t < BEAT.end) { b = BEAT.take; u = (Math.exp(-Math.max(0, beat.t) / BEAT.tau) - e) / (1 - e); }
      } else if (beat && beat.land && beat.t < BEAT.end) {
        const t = Math.max(0, beat.t), flat = [1 + BEAT.land * beat.k, 1 - BEAT.land * beat.k];
        if (t < BEAT.top) { a = flat; b = BEAT.over; u = out(clamp((t - BEAT.hold) / (BEAT.top - BEAT.hold), 0, 1)); } else { a = BEAT.over; u = out((t - BEAT.top) / (BEAT.end - BEAT.top)); }
      }
      const own = n === 'run' && A.land ? A.land : anim(n), k = strength * (own.squash_w == null ? 1 : own.squash_w);
      return [0, 1].map((i) => Math.max(0.3, 1 + (a[i] + (b[i] - a[i]) * u - 1) * k));
    }
    const mirC = mk(1, 1);
    let heroNow = null;
    const heroBox = () => heroNow;
    function courier(street, S, phase, t, big) { // big: the bigger courier's canvases (setSize)
      const i = frame(S), [cw, ch] = courMeta.cell, [ax, ay] = courMeta.anchor, cols = courMeta.cols, fy = G - Math.round(S.y * YPX), [sx, sy] = stretch(S);
      const k = big ? big.q : 1, g = big ? big.g : street, b = boxes[i];
      // (flattened by a landing or under a sign, or shaken by a hit, the widest of them would reach over the left edge of a phone: then they grow to the right)
      const push = Math.max(0, Math.ceil((1 - runX - K.shakeX() - Math.round((b[0] - ax) * sx) * k) / k)), X0 = (big ? big.x : runX) + push, Y0 = big ? big.y : fy;
      const sh = Math.round((S.y > 0 ? 8 - Math.min(5, Math.round(S.y * 3)) : 8 * sx) * k);
      if (!S.water) rect(street, P.slate1, runX - sh, G, 2 * sh, 1);
      if (big) { big.clear(); big.at(runX, fy + camY); }
      // a point of the cell, on the canvas: whole pixels, scaled round the feet (everything that hangs on the figure uses it)
      const px = (x) => X0 + Math.round((x - ax) * sx), py = (y) => Y0 + Math.round((y - ay) * sy);
      const x0 = px(b[0]), y0 = py(b[1]), w = px(b[0] + b[2]) - x0, h = py(b[1] + b[3]) - y0;
      // (in the street's pixels)
      heroNow = { x: Math.round(runX + (x0 - X0 + push) * k), y: Math.round(fy + (y0 - Y0) * k) + camY, w: Math.round(w * k), h: Math.round(h * k), frame: i, box: b, sx, sy, duck: ducked, sign: signOver(S), foot: fy + camY,
        glass: big ? [(runX + big.dx) * K.SC - (X0 - push - x0) * big.k, (fy + camY + big.dy) * K.SC - (Y0 - y0) * big.k, w * big.k, h * big.k] : [x0 * K.SC, (y0 + camY) * K.SC, w * K.SC, h * K.SC] }; // (and in the screen's own pixels)
      const nk = courMeta.neck && courMeta.neck[i]; // a sheet without neck points has no scarf
      if (nk) scarfTail(g, px(nk[0]), py(nk[1]), S, t);
      // one copy into a box of whole pixels, no smoothing: the pixels stay hard however it is stretched
      const src = fx.white > 0 ? whiteC : cour, ox = (i % cols) * cw + b[0], oy = Math.floor(i / cols) * ch + b[1], body = ay - 18 - b[1];
      // a sheet with a single standing frame still breathes: what is above the legs sinks a pixel and comes back
      if (!calm && body > 0 && pick(S)[0] === 'idle' && anim('idle').frames.length === 1 && Math.floor(T * 2) % 2) {
        g.drawImage(src, ox, oy + body, b[2], b[3] - body, x0, y0 + body, w, h - body); g.drawImage(src, ox, oy, b[2], body, x0, y0 + 1, w, body);
      } else g.drawImage(src, ox, oy, b[2], b[3], x0, y0, w, h);
      if (fx.white > 0) fx.drewWhite();
    }
    // The scarf's tails are not in the frames: they trail from the neck, rise and fall with the jump and flap with the
    // run. Two settings: (a) two plain tails, as in the approved pictures; (b) one tail that grows with the streak.
    function scarfTail(g, nx, ny, S, t) {
      const v = Math.max(60, S.speed * PXM), still = S.attract || S.still, slope = clamp((S.vy * YPX) / v, -1.1, 1.1) * (S.y > 0 ? 0.75 : 0) + (still ? 0.32 : S.slide > 0 ? -0.12 : 0.02);
      const tails = scarf === 'a' ? [[20, 0, 0], [17, 4, 1.9]] : [[Math.round(tailLen), 1, 0]];
      for (const [L, oy, ph] of tails) {
        const pts = [];
        for (let i = 0; i <= L; i++) {
          const u = i / L, flap = calm ? Math.sin(i * 0.4 + ph) * u * 1.2 : Math.sin(t * (still ? 4 : 13) - i * 0.42 + ph) * (0.35 + u * (still ? 1.3 : 2));
          pts.push([nx - i, Math.round(ny + oy + slope * i + flap), u < 0.3 || u > 0.92 ? 2 : 3]);
        }
        for (const [x, y, h] of pts) { rect(g, P.ink, x, y - 1, 1, h + 2); } rect(g, P.ink, pts[L][0] - 1, pts[L][1], 1, pts[L][2]);
        pts.forEach(([x, y, h], i) => {
          const tip = scarf === 'b' && i > L - 6, pale = tip && (i - L + 6) % 3 !== 0;
          rect(g, pale ? P.white : P.coat, x, y, 1, h); if (!pale) rect(g, P.coatDark, x, y + h - 1, 1, 1);
        });
      }
    }
    // the spray fan behind a skim, and the bow wave the umbrella throws
    function fan(g, t) {
      const f = Math.floor(t * 20), y = G + 3;
      for (let k = 0; k < 9; k++) { // strands thrown back and up, each falling over in an arc, broken where it thins
        const a = 0.12 + k * 0.135, v = 25 + ((k * 7 + f * 5) % 13) - Math.abs(k - 4) * 1.6, vx = -Math.cos(a) * v, vy = -Math.sin(a) * v * 1.15;
        for (let s = 0.2; s < 1; s += 0.035) {
          const i = Math.round(s / 0.035); if (s > 0.35 && (i + f * 2 + k * 3) % 5 > (s > 0.7 ? 1 : 3)) continue;
          rect(g, s < 0.45 ? P.white : s < 0.75 ? (k % 2 ? P.poolLight : P.white) : P.cyan, Math.round(runX - 6 + vx * s), Math.round(y + vy * s + 13 * s * s), s < 0.4 ? 2 : 1, 1);
        }
      }
      for (let k = 0; k < 5; k++) { const h = 3 + ((f * 3 + k * 5) % 5) - (k >> 1); rect(g, k % 2 ? P.poolLight : P.white, runX + 17 + k * 2, y - h + (k >> 1), 1, Math.max(1, h)); } // the bow wave off the umbrella
      for (let k = 0; k < 7; k++) { const x = runX + 20 - ((k * 13 + f * 4) % 46); rect(g, k % 3 ? P.white : P.cyan, x, y + 1 + (k % 3), 3 + (k * 5) % 6, 1); } // foam sliding back under
    }

    // ---------- rain in two depths, warm where it falls through a lamp's light ----------
    function drops(g, list, dt, k, c, floor, lamps2) {
      const far = k < 1, n = Math.round(W * H / (calm ? 4200 : far ? 900 : 1500));
      while (list.length < n) list.push({ x: R() * (W + 90), y: R() * floor, v: (230 + R() * 110) * (far ? 0.7 : 1.3), l: far ? 4 + ((R() * 5) | 0) : 9 + ((R() * 11) | 0), b: R() < 0.3 });
      if (list.length > n) list.length = n;
      const sl = 0.45;
      for (const d of list) {
        d.y += d.v * dt * (calm ? 0.35 : 1); d.x -= d.v * dt * sl * (calm ? 0.35 : 1);
        if (d.y > floor) { d.y = -8 - R() * 20; d.x = R() * (W + 90); }
        const x = Math.round(d.x), y = Math.round(d.y); let col = c;
        if (lamps2) for (const L of lamps2) if ((x - L.x) ** 2 + (y - L.y) ** 2 < L.r * L.r) { col = P.gold; break; }
        // a thin tail, a bright end where the drop is
        g.fillStyle = col; for (let i = 0; i < d.l; i += 2) { if (i + 2 >= d.l && (d.b || col !== c) && !far) g.fillStyle = col === c ? P.indigo5 : P.white; g.fillRect(x - Math.round(i * sl), y + i, 1, 2); }
      }
    }

    // ---------- the thumb pads: light outlines over the lower canal ----------
    function deck(g, phase) {
      const live = phase === 'run' || phase === 'title';
      for (const p of pads) {
        const on = press[p.act] > 0, c = live ? P.white : P.canal4;
        const teach = phase === 'run' && p.act === 'slide' && S && S.ents.some((e) => e.teach && !e.met && near(e, S) < 1.3 && near(e, S) > -0.2);
        if (on || teach && Math.floor(T * 6) % 2) { g.globalAlpha = 0.35; rect(g, P.white, p.x + 1, p.y + 1, p.w - 2, p.h - 2); g.globalAlpha = 1; }
        rect(g, c, p.x + 2, p.y, p.w - 4, 1); rect(g, c, p.x + 2, p.y + p.h - 1, p.w - 4, 1); rect(g, c, p.x, p.y + 2, 1, p.h - 4); rect(g, c, p.x + p.w - 1, p.y + 2, 1, p.h - 4);
        for (const [dx, dy] of [[1, 1], [p.w - 2, 1], [1, p.h - 2], [p.w - 2, p.h - 2]]) rect(g, c, p.x + dx, p.y + dy);
        const tw = font.wide(p.label), x = p.x + ((p.w - tw - 11) >> 1), y = p.y + ((p.h - 7) >> 1);
        K.icon(g, p.act === 'jump' ? 'up' : 'down', x, y + 1, c); font.big(g, p.label, x + 11, y, c);
      }
    }
    return scene;
  }

  // ---------- DOM ----------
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
    safeEl = el('div', 'tr-safe');
    root.append(cv, hud, card, sr, safeEl);
    document.body.appendChild(root);
    updMute();
    bindInput();
  }
  const say = (t) => { sr.textContent = t; };
  function updMute() { const on = C.sound.on; muteB.textContent = on ? 'Sound on' : 'Sound off'; muteB.setAttribute('aria-pressed', on ? 'true' : 'false'); }

  // ---------- menus, made of the street: a tram's destination board on the overhead line ----------
  // Start, pause and game over are drawn on the game's own canvas, in its palette and pixel scale: a destination
  // board (amber dot-matrix, like a tram's) rides in along an overhead wire, sparking at its hangers, brakes and
  // settles; under it an enamel stop plate with the controls (or the run's numbers); under that the buttons, neon
  // tubes: lit is what is chosen or comes first, an outline is where the mouse or the keyboard is. The board rolls to its new
  // destination when the menu changes, and rides off along the wire when the run starts. Real <button>s lie over
  // the drawn ones (transparent), so the keyboard, screen readers and taps work as before. On a portrait phone the
  // board hangs over the shops, above the street, so the courier and the water under it and the JUMP and SLIDE pads stay in view (lit:
  // JUMP starts the run). Reduced motion: the board is just there, nothing rides, sways, sparks or flickers.
  // The start menu has no plate: under its board hangs a strip of tram windows, a courier running in each. The one
  // chosen has the light on (and stands on the street below, at the size chosen). Arrow keys change them too.
  const MN = { kind: null, t: 0, at: 0, seen: 0, deaf: false, out: -1, roll: 1, prev: null, lines: null, items: [], lay: null, sparked: false };
  const ease3 = (u) => 1 - Math.pow(1 - u, 3);
  function menuShow(kind, lines, items) {
    const again = MN.kind && MN.out < 0 && card && !card.hidden;
    MN.prev = again ? MN.lines : null; MN.roll = again && !C.reduceMotion ? 0 : 1;
    if (!again) { MN.t = C.reduceMotion ? 9 : 0; MN.sparked = !!C.reduceMotion; if (!C.reduceMotion) { MN.prev = { kick: '', big: '' }; MN.roll = 0; } }
    MN.kind = kind; MN.lines = lines; MN.out = -1; MN.at = performance.now(); MN.seen = 0; MN.deaf = true; if (downs.size) early = true; MN.wait = null; card.classList.add('wait');
    card.textContent = '';
    const p = el('div', 'tr-panel'); p.setAttribute('role', 'group'); p.setAttribute('aria-label', lines.big);
    const h = el('h2', 'tr-sr', lines.big), d = el('p', 'tr-sr', lines.say || '');
    p.append(h, d);
    MN.items = items.map(([label, fn, go, o]) => {
      const b = el('button', 'tr-btn' + (go ? ' go' : ''), label); b.type = 'button';
      const it = { label, fn, go, b, hover: false, down: false, lit: 0, flick: -1, ...o };
      if (it.say) b.setAttribute('aria-label', it.say);
      if (it.on) b.setAttribute('aria-pressed', String(it.on()));
      b.addEventListener('click', (e) => { if (!ready() || e.detail && early) return; fn(); if (it.on && e.detail) goFocus(); }); // (chosen with a finger or the mouse: Enter starts the run)
      b.addEventListener('pointerenter', () => { it.hover = true; });
      b.addEventListener('pointerleave', () => { it.hover = false; it.down = false; });
      b.addEventListener('pointerdown', () => { it.down = true; });
      b.addEventListener('pointerup', () => { it.down = false; });
      p.append(b);
      return it;
    });
    card.append(p); card.hidden = false;
    menuLayout();
    requestAnimationFrame(goFocus);
  }
  // A press meant for what was there before (a second tap to skip the ride, a jump as the run ended, a double tap on
  // COURIER) must not press what has just come up under it. Every menu takes presses only once its board hangs still, its
  // buttons are drawn and there has been time to see them; until then the buttons let taps through and keys do nothing.
  // Both on the clock: 0.95 s from when it came, and SEEN_S from the first frame that drew its buttons with the board
  // hanging still. So a slow phone does not wait much longer, and a menu that came while nothing was drawn (a hidden tab,
  // frames that stall) never takes a press before its buttons have been on screen. A press that began before that (a
  // finger put down at 0.9 s and lifted at 1 s) presses nothing either: only one that begins after it counts.
  // (Escape and P resume a pause at once, inside the wait: the key that paused also takes the pause away.)
  const READY_S = 0.95, SEEN_S = 0.25;
  const due = () => !!MN.kind && MN.out < 0 && MN.seen > 0 && Math.min(performance.now() - MN.at - READY_S * 1000, performance.now() - MN.seen - SEEN_S * 1000) >= 0;
  const ready = () => due() && !MN.deaf; // (and its buttons have been let through: the next frame drawn after that time)
  let early = false; // the press now down began before the menu took presses (or before it came: a finger held from the run)
  const downs = new Set(); // the fingers and buttons down just now
  function goFocus() { const it = MN.items.find((i) => i.go); if (it && card && !card.hidden) it.b.focus({ preventScroll: true }); }
  // the run starts: the board rides off along the wire (or, with reduced motion, is simply gone)
  function menuHide() {
    if (!MN.kind) return;
    card.hidden = true; card.textContent = '';
    MN.out = C.reduceMotion ? -1 : 0;
    if (C.reduceMotion) MN.kind = null;
  }
  // Where everything goes, in logical pixels; the transparent buttons are laid over the drawn ones.
  // One rule for all three menus, on every screen: nothing of a menu covers the courier. Each menu has a list of shapes,
  // the best looking first (a tall board, words on the buttons, all of it above the street) and the most compact last; the
  // first one that keeps clear of `keepOut` is taken. Where there is no room over the courier's head, it stands beside.
  const COUR = { l: 26, r: 14, up: 47 }; // the five couriers' widest and tallest, standing or hit, round the feet (tools/egg_check.py measures it)
  // the rectangles to keep clear, [left, top, right, bottom]: the courier, always as big as Bigger makes the largest of
  // them, so that no button moves when another courier or size is chosen (and as they are now, if the run was paused in
  // mid-air); the score, Sound and Pause; the thumb pads
  function keepOut() {
    const L = M.layout(), q = Math.max(SC + 1, Math.round(SC * 4 / 3)) / SC, m = 2;
    const out = [[L.runX - Math.ceil(COUR.l * q) - m, L.ground - Math.ceil(COUR.up * q) - m, L.runX + Math.ceil(COUR.r * q) + m, L.ground + m]];
    if (MN.kind === 'paused' && L.hero) out.push([L.hero.x - m, L.hero.y - m, L.hero.x + L.hero.w + m, L.hero.y + L.hero.h + m]);
    if (MN.kind !== 'title') { const { x, y } = hudAt(); out.push([0, 0, x + cfg.game.hearts * 11 + 11 + font.wide(String(S.sparks)) + m, y + 20 + m]); }
    if (!hud.hidden) { const r = muteB.parentNode.getBoundingClientRect(), k = DPR / SC, l = parseFloat(cv.style.left) || 0; out.push([(r.left - l) * k - m, 0, W, r.bottom * k + m]); }
    for (const p of M.padRects()) out.push([0, p.y - 4, W, H]);
    return out;
  }
  const hits = (keep, x, y, w, h) => keep.some((k) => x < k[2] && x + w > k[0] && y < k[3] && y + h > k[1]);
  // the widest free stretch of a row of buttons, between x0 and x1
  function gapAt(keep, y, h, x0, x1) {
    let free = [[x0, x1]];
    for (const k of keep) if (y < k[3] && y + h > k[1]) free = free.flatMap(([a, b]) => (k[0] >= b || k[2] <= a ? [[a, b]] : [[a, k[0]], [k[2], b]]));
    return free.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a), [0, 0]);
  }
  const spread = (r) => r.reduce((a, b) => a + b.w, 4 * (r.length - 1));
  // puts a row in its free stretch; null when it does not fit
  function setRow(r, y, keep, x0, x1, lead) {
    const h = Math.max(...r.map((b) => b.h)), [a, b] = gapAt(keep, y, h, x0, x1), w = spread(r) + (lead || 0);
    if (w > b - a) return null;
    let x = Math.round((a + b - w) / 2) + (lead || 0);
    return r.map((q) => { const o = { ...q, x, y, h }; x += q.w + 4; return o; });
  }
  // tries a shape at every height, from where it looks best up to the top of the screen (below a notch) and then down; `at(y0)` gives the
  // layout or null
  function hang(best, low, at) {
    const top = 2 + safe.t, from = Math.max(top, Math.round(best));
    for (let y = from; y >= top; y--) { const r = at(y); if (r) return r; }
    for (let y = from + 1; y <= low; y++) { const r = at(y); if (r) return r; }
    return null;
  }
  const beside = (L) => Math.max(...keepOut().slice(0, 1).map((k) => k[2])) + 2; // the first column right of the courier
  const thumb = () => (matchMedia('(pointer: coarse)').matches ? Math.ceil((44 * DPR) / SC) : 0); // a thumb-sized target on touch screens
  // pause and the end of a run: a board, a plate with numbers, the buttons
  function menuLayout() {
    if (!MN.kind || !M) return;
    if (MN.kind === 'title') { titleLayout(); return; }
    const L = M.layout(), minH = thumb(), slim = W < 200, words = W < 136 ? font.wide(MN.lines.big) + 9 : font.width(MN.lines.big) * 2 + 9, hp = MN.lines.plate ? MN.lines.plate.h : 0;
    const shape = ({ bh, plate, tight, right, lim }) => { // (keep: what it must leave free, as now)
      const x0 = right ? beside(L) : 4 + safe.l, x1 = W - 4 - safe.r, bw = Math.min(x1 - x0 - 2, 236), drop = bh < 44 || H < 270 ? 8 : 14, ph = plate ? hp + 5 : 0;
      if (bw < words) return null;
      const bx = Math.round((x0 + x1 - bw) / 2), list = MN.items.map((it) => { const label = tight && it.short || it.label; return { it, label, w: font.wide(label) + (tight ? 10 : it.go ? (slim ? 16 : 30) : slim ? 12 : 18), h: Math.max(it.go ? 19 : 15, minH) }; });
      const body = drop + bh + ph + 6 + list[0].h, top = L.portrait ? Math.ceil((54 * DPR) / SC) - drop + 6 + safe.t : 3;
      return hang(Math.min(Math.max(top, (lim - body - 20) * 0.6), lim - body), lim - body, (y0) => {
        const by = y0 + drop; if (hits(keep, bx - 1, by - 1, bw + 3, bh + 3) || plate && hits(keep, bx + 9, by + bh, bw - 18, ph + 1)) return null;
        const btn = []; let i = 0, y = by + bh + ph + 6;
        while (i < list.length) { // as many in a row as fit between the courier and the edge of the screen
          let row = null, n = 0;
          for (let j = i + 1; j <= list.length; j++) { const r = setRow(list.slice(i, j), y, keep, x0, x1); if (!r || spread(r) > 236) break; row = r; n = j - i; }
          if (!row) { if (++y > lim) return null; continue; }
          if (y + row[0].h > lim) return null;
          btn.push(...row); i += n; y += row[0].h + 4;
        }
        return { bx, by, bw, bh, wireY: y0 + 2, plateY: by + bh + 5, plateOn: plate, btn };
      });
    };
    const tall = [[44, 1, 0], [36, 1, 0], [36, 1, 1], [26, 1, 0], [26, 1, 1], [20, 1, 1]], low = [[36, 0, 1], [26, 0, 1], [20, 0, 1]];
    let lay = null, keep = keepOut();
    for (const free of [1, 0]) {
      for (const [lim, list] of [[L.street - 2, tall], [L.ground, [...tall, ...low]], [H - 4 - safe.b, [...tall, ...low]]]) for (const [bh, plate, tight] of list) for (const right of L.portrait && lim < L.ground ? [0] : [0, 1]) lay = lay || shape({ bh, plate, tight, right, lim });
      if (lay) break; keep = keep.filter((k, i) => i > 0 && !(MN.kind === 'paused' && L.hero && i === 1)); // (a very low window: rather over the courier than no menu)
    }
    MN.lay = lay || bare(); overlay(MN.lay.btn);
  }
  // the last resort, where not even a menu over the courier fits (a window a few street pixels high): no board and no
  // windows, the buttons alone in rows along the top (the arrow keys still choose the courier)
  function bare() {
    const minH = thumb(), list = MN.items.filter((i) => !i.hero).map((it) => ({ it, label: it.short || it.label, w: font.wide(it.short || it.label) + 10, h: Math.max(15, minH) })), btn = [];
    let x = 0, y = 2 + safe.t, row = [];
    const put = () => { let a = Math.max(2 + safe.l, Math.round((W - spread(row)) / 2)); for (const b of row) { btn.push({ ...b, x: a, y }); a += b.w + 4; } y += (row[0] ? row[0].h : 0) + 3; row = []; x = 0; };
    for (const b of list) { if (row.length && x + b.w > W - 4 - safe.l - safe.r) put(); row.push(b); x += b.w + 4; }
    put();
    return { bare: true, bx: 0, by: 0, bw: 0, bh: 0, wireY: 0, plateY: 0, btn };
  }
  // the real buttons, over the drawn ones (CSS pixels); one that is not drawn is not there either
  function overlay(rows) {
    const k = SC / DPR, left = parseFloat(cv.style.left) || 0;
    for (const it of MN.items) it.b.hidden = !rows.some((b) => b.it === it);
    for (const b of rows) Object.assign(b.it.b.style, { left: left + b.x * k + 'px', top: b.y * k + 'px', width: b.w * k + 'px', height: b.h * k + 'px' });
  }
  // The start menu: board, the couriers' windows, size, Start. One under the other on a phone; on a wide screen the
  // buttons stand beside the windows, and where the courier's head needs the room, all of it stands beside the courier.
  // Start comes before Back, so that the middle of the screen, where a tap to skip the ride lands, is never Back.
  const PANE = 48, SILL = 11; // the strip: a lintel with words, the windows, a sill with the name
  const HINTS = () => (touchUI() ? [['TAP', 'JUMP'], ['SWIPE DOWN', 'SLIDE']] : [['SPACE', 'JUMP'], ['DOWN', 'SLIDE'], ['P', 'PAUSE'], ['M', 'SOUND']]);
  const hintW = ([a, b]) => font.width(a) + font.width(b) + 12;
  function titleLayout() {
    const L = M.layout(), minH = thumb(), S1 = L.street - 2; let keep = keepOut();
    const cast = MN.items.filter((i) => i.hero), sizes = MN.items.filter((i) => i.size), go = MN.items.find((i) => i.go), back = MN.items.find((i) => i.short), n = cast.length;
    const bt = (it, label, pad, h) => ({ it, label, w: font.wide(label) + pad, h: Math.max(h, minH) });
    const shape = ({ side, bh, drop, words, tight, right, lim }) => {
      const x0 = right ? beside(L) : 4 + safe.l, x1 = W - 4 - safe.r, room = x1 - x0, band = words ? 12 : 4, sh = band + PANE + SILL, gap = side ? 1 : bh < 36 || drop < 8 ? 2 : 3;
      let rows = side || room >= 210 ? [sizes.map((i) => bt(i, i.label, tight ? 8 : 18, 17)), [bt(go, go.label, tight ? 20 : 28, 19), bt(back, side && !tight ? back.label : back.short, tight ? 8 : 12, 19)]]
        : [sizes.map((i) => bt(i, i.label, tight ? 8 : 12, 15)), [bt(go, go.label, tight ? 12 : 26, 19), bt(back, back.short, tight ? 7 : 12, 19)]];
      const colW = side ? Math.max(...rows.map(spread)) : 0, ww = Math.min(34, Math.floor((room - 6 - (side ? colW + 6 : 0)) / n)), sw = n * ww + 6;
      if (ww < (side ? tight ? 24 : 34 : 20)) return null;
      if (side) for (const r of rows) { const more = colW - spread(r); if (r[0].it.size) { r[0].w += more >> 1; r[1].w += more - (more >> 1); } else r[0].w += more; }
      else if (spread(rows.flat()) <= room - 4 && room >= 180) { const all = rows.flat(); for (const b of all) b.h = Math.max(19, minH); rows = [all]; }
      const stack = rows.reduce((a, r) => a + Math.max(...r.map((b) => b.h)) + 3, -3), body = drop + bh + gap + (side ? Math.max(sh, stack) : sh + gap + stack);
      const all = side ? sw + 6 + colW : sw, left = Math.round((x0 + x1 - all) / 2), bw = side ? all : Math.min(room - 4, 236), bx = side ? left : Math.round((x0 + x1 - bw) / 2);
      if (bw < font.width('NIGHT LINE') * 2 + 11) return null;
      return hang(Math.min(Math.max(3 + safe.t, (lim - body) * (side ? 0.2 : 0.6)), lim - body), lim - body, (y0) => {
        const by = y0 + drop, sy = by + bh + gap, out = [];
        if (hits(keep, bx - 1, by - 1, bw + 3, bh + 3) || hits(keep, left - 2, sy, sw + 4, sh + 2)) return null;
        cast.forEach((it, i) => out.push({ it, label: it.label, x: left + 3 + i * ww, y: sy + band, w: ww, h: PANE }));
        let y = side ? sy + Math.max(sh, stack) - stack : sy + sh + gap, plate = null, sizeAt = null;
        for (const todo = rows.slice(); todo.length;) {
          const r = todo.shift(); let put;
          if (side) { let x = left + sw + 6; put = r.map((b) => { const o = { ...b, x, y, h: Math.max(...r.map((q) => q.h)) }; x += b.w + 4; return o; }); if (put.some((b) => hits(keep, b.x, b.y, b.w, b.h))) return null; }
          else {
            const lead = r[0].it.size ? font.width('SIZE') + 8 : 0; // the word SIZE before the two, where there is room for it
            put = lead && setRow(r, y, keep, x0, x1, lead); if (put) sizeAt = [put[0].x - lead, y + ((put[0].h - 5) >> 1)]; else put = setRow(r, y, keep, x0, x1);
          }
          if (!put && tight && lim > S1 && r.length > 1) { todo.unshift(...r.map((b) => [b])); continue; } // (a very narrow screen: one under the other)
          if (!put || y + put[0].h > lim) return null;
          out.push(...put); y += put[0].h + 3;
        }
        if (side && sh - stack >= 25 && colW >= Math.max(...HINTS().map(hintW))) plate = { x: left + sw + 6, y: sy, w: colW, h: sh - stack - 3 };
        return { bx, by, bw, bh, wireY: y0 + 2, plateY: 0, btn: out, strip: { x: left, y: sy, w: sw, h: sh, ww, band }, plate, sizeAt };
      });
    };
    const G1 = L.ground, sideOk = !L.portrait && W >= 230, tries = [];
    const add = (o) => { for (const tight of [0, 1]) tries.push({ ...o, tight }); };
    const sides = (lim) => {
      for (const [bh, drop] of [[36, 6], [26, 6]]) for (const right of [0, 1]) add({ side: 1, bh, drop, words: 1, right, lim });
      for (const words of [1, 0]) for (const right of [0, 1]) add({ side: 1, bh: 20, drop: 5, words, right, lim });
    };
    if (sideOk) for (const lim of [S1, G1]) sides(lim);
    for (const lim of [S1, G1, H - 4 - safe.b]) for (const [bh, drop, words] of [[36, 8, 1], [36, 5, 1], [26, 8, 1], [26, 5, 1], [20, 5, 1], [26, 5, 0], [20, 5, 0]]) for (const right of L.portrait ? [0] : [0, 1]) { if (lim === S1 && !words) continue; add({ side: 0, bh, drop, words, right, lim }); }
    if (sideOk) sides(H - 4 - safe.b); // (only where nothing else fits: beside the courier, down to the bottom of the picture)
    let lay = null; for (const t of tries) { lay = shape(t); if (lay) break; }
    if (!lay) { keep = keep.slice(1); for (const t of tries) { lay = shape(t); if (lay) break; } } // (a very low window: rather over the courier than no menu)
    MN.lay = lay || bare(); overlay(MN.lay.btn);
  }
  // the dot-matrix: every lit pixel of the 5 px font becomes a 2x2 dot with a hot corner
  function dots(g2, s, x, y, P) {
    s = norm(s); x = Math.round(x);
    for (const ch of s) {
      const gl = GLYPHS[ch] || GLYPHS['?'], w = gl.length / 5;
      for (let i = 0; i < gl.length; i++) if (gl.charCodeAt(i) === 49) {
        const dx = x + (i % w) * 2, dy = y + ((i / w) | 0) * 2;
        g2.fillStyle = P.cream; g2.fillRect(dx, dy, 1, 1); g2.fillStyle = P.gold; g2.fillRect(dx + 1, dy, 1, 1); g2.fillRect(dx, dy + 1, 1, 1);
        g2.fillStyle = P.amber; g2.fillRect(dx + 1, dy + 1, 1, 1);
      }
      x += (w + 1) * 2;
    }
  }
  function menuDraw(g2, rdt) {
    if (!MN.kind || !M) return;
    if (MN.deaf && due()) { // now it takes presses; the focus waits on the first choice, wherever a tap fell before
      MN.deaf = false; card.classList.remove('wait');
      if (!MN.items.some((i) => i.b === document.activeElement)) goFocus();
    }
    if (!MN.lay) return;
    const P = M.PAL, calm = C.reduceMotion, lay = MN.lay;
    MN.t += rdt;
    if (MN.roll < 1 && MN.t > 0.5) MN.roll = Math.min(1, MN.roll + rdt / 0.32); // the blind rolls once the board has stopped
    // riding in along the wire, braking with a little overshoot; riding out to the left
    const u = clamp(MN.t / 0.55, 0, 1), inX = calm ? 0 : Math.round((1 - ease3(u)) * (W * 0.9) + Math.sin(Math.min(1, Math.max(0, (MN.t - 0.45) / 0.5)) * Math.PI) * -3);
    let ox = inX;
    if (MN.out >= 0) { MN.out += rdt; ox = -Math.round(Math.pow(Math.min(1, MN.out / 0.4), 2) * W); if (MN.out > 0.4) { MN.kind = null; MN.out = -1; return; } }
    // the start board's small line changes now and then, like a real blind: what to know before the first run
    const ks = MN.lines.kicks;
    if (ks && MN.out < 0 && MN.roll >= 1) { const ln = ks[calm ? 0 : Math.floor(MN.t / 3.4) % ks.length]; if (ln !== MN.lines.now) { MN.prev = MN.lines.now || MN.lines; MN.lines.now = ln; if (!calm && MN.t > 1) MN.roll = 0.02; } }
    const shownLines = MN.lines.now || MN.lines;
    if (!lay.bare) {
      const { bx, by, bw, bh, wireY } = lay, x0 = bx + ox, hx = [x0 + 22, x0 + bw - 23];
      // the overhead wire the board hangs from, across the screen
      g2.fillStyle = P.ink; g2.fillRect(0, wireY, W, 1); g2.fillStyle = P.iris; g2.fillRect(0, wireY + 1, W, 1);
      for (let x = ((-Math.round(MN.t * 6)) % 11 + 11) % 11; x < W; x += 11) { g2.fillStyle = P.lav; g2.fillRect(x, wireY, 2, 1); }
      // sparks where the hangers' wheels run on the wire while it moves, a burst as it brakes
      if (!calm && (u < 1 || MN.out >= 0) && Math.random() < rdt * 40) M.fx.wire(hx[(Math.random() * 2) | 0], wireY + 1, MN.out >= 0 ? -200 : 120, wireY + 40);
      if (!MN.sparked && u >= 0.8) { MN.sparked = true; for (const x of hx) M.fx.wire(x, wireY + 1, 60, wireY + 50); }
      // hangers: a trolley on the wire, a rod down to the board
      for (const x of hx) {
        g2.fillStyle = P.mist; g2.fillRect(x - 2, wireY - 2, 5, 2); g2.fillStyle = P.lav; g2.fillRect(x - 1, wireY - 3, 3, 1);
        g2.fillStyle = P.ink; g2.fillRect(x, wireY + 2, 1, by - wireY - 2); g2.fillStyle = P.lav; g2.fillRect(x + 1, wireY + 2, 1, by - wireY - 2);
      }
      // the board: a riveted housing, a black window with unlit dots, the destination lit in amber (each part drawn
      // once into a small canvas and reused while it is on screen)
      const ww = bw - 8, wh = bh - 8;
      if (!MN.shell || MN.shell.width !== bw + 3 || MN.shell.height !== bh + 4) {
        const c = MN.shell = document.createElement('canvas'); c.width = bw + 3; c.height = bh + 4;
        const q = c.getContext('2d');
        q.fillStyle = P.ink; q.fillRect(0, 0, bw + 2, bh + 2); q.fillRect(3, bh + 2, bw, 2);
        q.fillStyle = P.plum; q.fillRect(1, 1, bw, bh);
        q.fillStyle = P.lav; q.fillRect(1, 1, bw, 1); q.fillRect(1, 1, 1, bh);
        q.fillStyle = P.deep; q.fillRect(1, bh, bw, 1); q.fillRect(bw, 1, 1, bh);
        q.fillStyle = P.mist; for (const [rx, ry] of [[2, 2], [bw - 3, 2], [2, bh - 3], [bw - 3, bh - 3]]) q.fillRect(1 + rx, 1 + ry, 1, 1);
        q.fillStyle = P.ink; q.fillRect(5, 5, ww, wh);
        q.fillStyle = P.dusk; for (let yy = 1; yy < wh - 1; yy += 2) for (let xx = 1; xx < ww - 1; xx += 2) q.fillRect(5 + xx, 5 + yy, 1, 1);
        MN.faces = new Map();
      }
      const faceImg = (ln) => {
        let c = MN.faces.get(ln);
        if (!c) {
          c = document.createElement('canvas'); c.width = ww; c.height = wh;
          const q = c.getContext('2d');
          // a route badge, the kicker in small amber, the destination in big dots
          const bigW = font.width(ln.big) * 2 + 1, badge = ww - bigW >= 40 ? 16 : 0, tx = Math.round((ww - bigW - badge) / 2) + badge;
          if (badge && ln.big) { const bx2 = Math.max(4, tx - badge - 4), yb = Math.min(15, Math.max(-1, wh - 15)); q.fillStyle = P.pink; q.fillRect(bx2, yb, 14, 14); q.fillStyle = P.wine; q.fillRect(bx2, yb + 13, 14, 1); font.text(q, 'N1', bx2 + 2, yb + 5, P.white); }
          if (wh > 20) font.text(q, ln.kick, Math.round((ww - font.width(ln.kick)) / 2), 4, P.amber);
          if (bigW > ww) font.big(q, ln.big, Math.round((ww - font.wide(ln.big)) / 2), wh > 20 ? 16 : (wh - 7) >> 1, P.gold); // (the narrowest screens: plain letters)
          else dots(q, ln.big, tx, wh > 20 ? 15 - (wh < 30 ? 1 : 0) : wh > 14 ? 4 : 1, P);
          if (ln.plate) { // and the enamel stop plate that hangs under the board
            const pl = ln.plate, pw = bw - 20, pc = ln.plateImg = document.createElement('canvas'); pc.width = pw + 2; pc.height = pl.h + 2;
            const r = pc.getContext('2d');
            r.fillStyle = P.ink; r.fillRect(0, 0, pw + 2, pl.h + 2);
            r.fillStyle = P.deep; r.fillRect(1, 1, pw, pl.h);
            r.fillStyle = P.iris; r.fillRect(2, 2, pw - 2, 1); r.fillRect(2, pl.h - 1, pw - 2, 1);
            pl.draw(r, 1, 1, pw, P);
          }
          MN.faces.set(ln, c);
        }
        return c;
      };
      g2.drawImage(MN.shell, x0 - 1, by - 1);
      const wx = x0 + 4, wy = by + 4;
      if (MN.roll < 1 && MN.prev) { // the blind rolls: the old destination goes up and out, the new one comes up in
        const k = Math.round(ease3(MN.roll) * wh), a = faceImg(MN.prev), b = faceImg(shownLines);
        if (k < wh) g2.drawImage(a, 0, k, ww, wh - k, wx, wy, ww, wh - k);
        if (k > 0) g2.drawImage(b, 0, 0, ww, k, wx, wy + wh - k, ww, k);
      } else g2.drawImage(faceImg(shownLines), wx, wy);
      const pl = MN.lines.plate;
      if (pl && MN.lines.plateImg && lay.plateOn !== 0) {
        const px = x0 + 10, py = lay.plateY, pw = bw - 20;
        g2.fillStyle = P.lav; g2.fillRect(px + 10, by + bh + 1, 1, py - by - bh - 1); g2.fillRect(px + pw - 11, by + bh + 1, 1, py - by - bh - 1);
        g2.drawImage(MN.lines.plateImg, px - 1, py - 1);
      }
      if (lay.strip) castDraw(g2, lay, ox, P, calm);
    }
    // the buttons: neon tubes on a dark backing
    if (MN.out >= 0) return;
    const showB = calm || MN.t > 0.5;
    if (!showB) return;
    if (!MN.seen && (calm || u >= 1)) MN.seen = performance.now(); // (the first frame with its buttons drawn and the board still)
    for (const b of lay.btn) {
      const it = b.it, kb = document.activeElement === it.b && it.b.matches(':focus-visible'), label = b.label || it.label;
      if (it.hero) { if (kb) brackets(g2, b.x + ox + 2, b.y + 2, b.w - 4, b.h - 4, P); continue; } // (its window is drawn; the brackets sit on its frame, off the name below)
      // a lit tube is what is chosen (of the two sizes) or what comes first (Start, Run again, Resume); a button the mouse is
      // on, or the keyboard, only has its outline lit, and the keyboard's has gold brackets
      const on = it.on ? it.on() : it.go || it.down, at = it.at = !on && (it.hover || kb);
      if (on && !it.lit) it.flick = calm ? -1 : 0;
      it.lit = on ? 1 : 0;
      if (it.flick >= 0) { it.flick += rdt; if (it.flick > 0.16) it.flick = -1; }
      const flickOff = it.flick >= 0 && it.flick > 0.04 && it.flick < 0.09; // on, off, on: the tube catching
      const lit = on && !flickOff, col = it.go ? P.pink : P.cyan, dim = it.go ? P.wine : P.sea;
      const x = b.x + ox, y = b.y + (it.down ? 1 : 0), w = b.w, h = b.h;
      // a halo round a lit tube, in the tube's dark colour
      if (lit) { g2.fillStyle = dim; g2.fillRect(x - 1, y - 2, w + 2, h + 4); g2.fillRect(x - 2, y - 1, w + 4, h + 2); }
      g2.fillStyle = P.ink; g2.fillRect(x, y, w, h);
      const plate = lit && it.size; // (the chosen size is a filled plate: what the mouse or the keyboard is on only gets its frame)
      g2.fillStyle = plate ? P.cyan : P.night; g2.fillRect(x + 1, y + 1, w - 2, h - 2);
      // the tube, with rounded corners
      g2.fillStyle = lit || at ? col : it.go ? P.berry : P.plum;
      g2.fillRect(x + 3, y + 2, w - 6, 1); g2.fillRect(x + 3, y + h - 3, w - 6, 1); g2.fillRect(x + 2, y + 3, 1, h - 6); g2.fillRect(x + w - 3, y + 3, 1, h - 6);
      const tx = x + Math.round((w - font.wide(label)) / 2), ty = y + Math.round((h - 7) / 2);
      if (it.go && MN.wait) { for (let q = 0; q < 3; q++) { g2.fillStyle = calm || Math.floor(MN.t * 5) % 3 === q ? P.white : P.rose; g2.fillRect(x + (w >> 1) - 6 + q * 5, y + (h >> 1) - 1, 3, 3); } continue; } // (waiting for the courier's picture)
      if (plate) font.big(g2, label, tx, ty, P.ink);
      else if (lit) { font.big(g2, label, tx, ty + 1, dim); font.big(g2, label, tx, ty, P.white); }
      else font.big(g2, label, tx, ty, it.go ? P.rose : it.size ? P.mist : P.white);
      // the keyboard's focus: gold brackets at the corners
      if (kb) brackets(g2, x, y, w, h, P);
    }
  }
  function brackets(g2, x, y, w, h, P) {
    g2.fillStyle = P.sun; for (const [cx, cy, sx, sy] of [[x - 3, y - 3, 1, 1], [x + w + 2, y - 3, -1, 1], [x - 3, y + h + 2, 1, -1], [x + w + 2, y + h + 2, -1, -1]]) { g2.fillRect(Math.min(cx, cx + sx * 3), cy, 4, 1); g2.fillRect(cx, Math.min(cy, cy + sy * 3), 1, 4); }
  }
  // the couriers' windows: a piece of the last tram's side, in its own purple and amber. All five run; the chosen
  // one's window is lit and framed by a pink tube, and the sill has the name.
  function castDraw(g2, lay, ox, P, calm) {
    const T = lay.strip, x = T.x + ox, y = T.y, R = (c, a, b, w, h) => { g2.fillStyle = c; g2.fillRect(a, b, w, h); };
    for (const rx of [x + 14, x + T.w - 15]) R(P.lav, rx, lay.by + lay.bh + 1, 1, y - lay.by - lay.bh);
    R(P.ink, x - 1, y, T.w + 2, T.h + 1); R(P.berry, x, y + 1, T.w, T.h - 1); R(P.sun, x, y + 1, T.w, 1); R(P.amber, x, y + 2, T.w, 1);
    const words = 'CHOOSE YOUR COURIER'; if (T.band > 8) font.text(g2, words, x + Math.round((T.w - font.width(words)) / 2), y + 4, P.white);
    const py = y + T.band, look = lay.btn.find((b) => b.it.hero && b.it.hover), [cw, ch, n] = M.castCell;
    for (const [i, b] of lay.btn.filter((q) => q.it.hero).entries()) {
      const bx = b.x + ox, w = b.w, on = b.it.hero === hero, hot = look === b;
      R(P.ink, bx, py, w, PANE); R(on ? P.amber : hot ? P.iris : P.dusk, bx + 1, py + 1, w - 2, PANE - 2);
      if (on) { R(P.sun, bx + 1, py + 1, w - 2, 9); for (let q = 0; q < w - 2; q += 2) { R(P.sun, bx + 1 + q, py + 10, 1, 1); R(P.sun, bx + 2 + q, py + 12, q < w - 3 ? 1 : 0, 1); } } // the lamp in the roof
      else for (let q = 0; q < 9; q++) R(hot ? P.lav : P.plum, bx + w - 6 - q, py + 6 + q, 3, 1); // glass
      R(on ? P.leather : P.ink, bx + 1, py + PANE - 4, w - 2, 3);
      if (M.cast) { // the courier, cut to the window
        const f = calm ? 3 : Math.floor(MN.t * 11 + i * 3) % n, vw = Math.min(w - 2, cw), cut = (cw - vw) >> 1, lift = 2;
        g2.drawImage(M.cast, f * cw + cut, i * ch + lift, vw, ch - lift, bx + 1 + ((w - 2 - vw) >> 1), py, vw, ch - lift);
      }
    }
    const mine = lay.btn.find((b) => b.it.hero === hero);
    if (mine) { // the tube round the chosen one, over the windows beside it
      const a = mine.x + ox - 1, w = mine.w + 2, h = PANE + 2;
      for (const [c, q] of [[P.plum, 1], [P.pink, 0]]) { R(c, a - q, py - 1 - q, w + 2 * q, 1); R(c, a - q, py + PANE + q, w + 2 * q, 1); R(c, a - q, py - 1, 1, h); R(c, a + w - 1 + q, py - 1, 1, h); }
      R(P.rose, a + 2, py - 1, w - 4, 1);
    }
    const nm = T.name = (mine || { it: { label: '' } }).it.label, nx = x + Math.round((T.w - font.wide(nm)) / 2), ny = y + T.band + PANE + 2;
    font.big(g2, nm, nx, ny + 1, P.ink); font.big(g2, nm, nx, ny, P.sun);
    for (const [ax, d] of [[nx - 9, 1], [nx + font.wide(nm) + 5, -1]]) for (let q = 0; q < 4; q++) R(P.white, d > 0 ? ax + q : ax + 3 - q, ny + 3 - q, 1, 1 + q * 2); // the arrow keys do it too
    if (lay.sizeAt) { const w = font.width('SIZE') + 8; R(P.ink, lay.sizeAt[0] + ox - 5, lay.sizeAt[1] - 4, w + 2, 13); R(P.deep, lay.sizeAt[0] + ox - 4, lay.sizeAt[1] - 3, w, 11); font.text(g2, 'SIZE', lay.sizeAt[0] + ox, lay.sizeAt[1], P.white); }
    const K = lay.plate;
    if (K) {
      R(P.ink, K.x + ox - 1, K.y, K.w + 2, K.h + 1); R(P.deep, K.x + ox, K.y + 1, K.w, K.h - 1); R(P.iris, K.x + ox + 1, K.y + 2, K.w - 2, 1);
      const list = HINTS(), two = K.w >> 1, pairs = [[0, 1], [2, 3]].every(([i, j]) => !list[i] || hintW(list[i]) <= two && (!list[j] || hintW(list[j]) <= two)); // two in a row where they fit, or the first two, one under the other
      (pairs ? list : list.slice(0, 2)).forEach((q, i) => { const cx = K.x + ox + (pairs && i % 2 ? two + 2 : 5), cy = K.y + 6 + (pairs ? i >> 1 : i) * 9; font.text(g2, q[0], cx, cy, P.pale); font.text(g2, q[1], cx + font.width(q[0]) + 5, cy, P.rose); });
    }
  }
  // the stop plate's contents
  const touchUI = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
  function plateStats(cells) {
    return { h: 24, draw(g2, x, y, w, P) {
      const cw = Math.floor((w - 4) / cells.length);
      cells.forEach(([k, v, col], i) => { const cx = x + 2 + i * cw + Math.round(cw / 2); font.text(g2, k, cx - Math.round(font.width(k) / 2), y + 4, P.mist); font.big(g2, String(v), cx - Math.round(font.wide(String(v)) / 2), y + 12, M.PAL[col]); });
    } };
  }
  function showTitle() {
    phase = 'title'; hud.hidden = true;
    const best = readBest();
    const line = (kick) => ({ kick, big: 'NIGHT LINE' }), kicks = [line(W < 200 ? 'LAST TRAM - AFTER MIDNIGHT' : 'BULEVARDUL VIBE - AFTER MIDNIGHT'), line('SLIDE ON WATER TO SKIM IT')];
    if (best) kicks.push(line('YOUR BEST  ' + best));
    menuShow('title', { ...kicks[0], kicks,
      say: 'Run the canal boulevard after the last tram. Choose your courier and how big they are. Jump the striped barriers, slide under the hanging signs, slide through the water to skim it, grab the gold sparks.' + (best ? ` Best: ${best}.` : '') + (touchUI() ? ' Tap or swipe up to jump, swipe down to slide, or use the JUMP and SLIDE pads.' : ' Left and right arrows change the courier, up and down the size. In the run: Space, up or W jumps; down or S slides; P pauses; M toggles sound.') },
    [...M.heroes.map((h, i) => [h.name, () => choose(h.n), false, { hero: h.n, on: () => hero === h.n, say: `${h.name}, courier ${i + 1} of ${M.heroes.length}` }]),
      ['Normal', () => resizeHero(false), false, { size: 'normal', on: () => !big, say: 'Normal size' }], ['Bigger', () => resizeHero(true), false, { size: 'big', on: () => big, say: 'Bigger size' }],
      ['Start', () => start(), true], ['Back to the city', () => leave(), false, { short: 'BACK' }]]);
  }
  function pressed() { for (const it of MN.items) if (it.on) it.b.setAttribute('aria-pressed', String(it.on())); }
  // a courier is chosen: theirs is the only big picture fetched, now; they step onto the street as soon as it is here
  function choose(n) {
    if (n === hero && (M.who() === n || M.coming === n)) return; // (one whose picture did not come can be asked for again)
    hero = n; keep('hero', n); pressed(); sfx('spark'); say(M.heroes.find((h) => h.n === n).name + ' runs tonight.');
    M.wear(n).catch(() => { /* nobody else to wear: the one on the street stays */ });
  }
  function resizeHero(b) { if (b === big) return; setSize(b); keep('size', b ? 'big' : 'normal'); pressed(); sfx('spark'); say(b ? 'Bigger courier.' : 'Normal size.'); }
  function backToTitle() { M.fx.dim(0); newRun(true); menuHide(); MN.kind = null; showTitle(); } // (from the end of a run)
  // Start waits for the chosen courier's picture, but not for ever: after START_WAIT the one on the street runs.
  const START_WAIT = 5;
  function start() {
    if (!M || MN.wait) return;
    if (!M.coming) { startRun(); return; }
    const mine = MN.wait = {}, t0 = performance.now(), at = root; say('One moment, the courier is on the way.');
    const look = () => {
      if (MN.wait !== mine) return;
      if (root !== at || phase !== 'title') { MN.wait = null; return; }
      if (M.coming && performance.now() - t0 < START_WAIT * 1000) { setTimeout(look, 50); return; }
      MN.wait = null; startRun();
    };
    look();
  }
  function startRun() {
    newRun(false); phase = 'run'; menuHide(); hud.hidden = false; updMute(); pauseB.textContent = 'Pause';
    M.event('start', null, S);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    say('Run started. Three hearts.');
  }
  function pause() {
    if (phase !== 'run') return;
    phase = 'paused'; pauseB.textContent = 'Resume';
    menuShow('paused', { kick: 'PAUSED', big: 'HOLD ON', plate: plateStats([['SCORE', S.score, 'cyan'], ['SPARKS', S.sparks, 'rose']]), say: `Paused. Score ${S.score}.` },
      [['Resume', () => resume(), true], ['Run again', () => startRun()], ['Back to the city', () => leave(), false, { short: 'BACK' }]]);
  }
  function resume() { if (phase !== 'paused') return; phase = 'run'; pauseB.textContent = 'Pause'; menuHide(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
  function gameOver() {
    phase = 'over'; sfx('over'); hud.hidden = true; overT = 0;
    const best = readBest(), isBest = S.score > best;
    if (isBest) { writeBest(S.score); M.event('best', null, S); }
    menuShow('over', { kick: `${Math.round(S.dist)} M DOWN THE CANAL`, big: 'END OF THE LINE',
      plate: plateStats([['SCORE', S.score, 'cyan'], [isBest ? 'NEW BEST' : 'BEST', Math.max(best, S.score), isBest ? 'sun' : 'cyan'], ['SPARKS', S.sparks, 'rose']]),
      say: `${Math.round(S.dist)} metres down the boulevard. Score ${S.score}, ${isBest ? 'a new best' : 'best ' + Math.max(best, S.score)}, ${S.sparks} sparks.` },
    [['Run again', () => startRun(), true], ['Courier', () => backToTitle(), false, { say: 'Choose a courier' }], ['Back to the city', () => leave(), false, { short: 'BACK' }]]);
    say(`Game over. Score ${S.score}.${isBest ? ' New best.' : ''}`);
  }

  // ---------- input ----------
  const KEYMAP = { ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide' };
  function onKey(e) {
    if (!root) return;
    const onButton = e.target && e.target.tagName === 'BUTTON';
    // Enter and Space on a focused button press it (the game's menus); every other key stays in the game
    // (not before the menu is ready, and not by a key still held down from before: it has to be let go first)
    const press = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space';
    if (press && !e.repeat) held = null;
    if (press && phase !== 'run' && phase !== 'ride' && MN.kind && (!ready() || e.repeat)) { held = e.code; e.preventDefault(); e.stopPropagation(); return; }
    if (onButton && press && phase !== 'run') return;
    e.stopPropagation(); // the city underneath does not hear keys while the game is open
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey) { // round the game's own buttons, not out into the page it covers
      const all = [...root.querySelectorAll('button')].filter((b) => b.offsetWidth), i = all.indexOf(document.activeElement);
      if (all.length) { e.preventDefault(); all[i < 0 ? (e.shiftKey ? all.length - 1 : 0) : (i + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus({ preventScroll: true }); }
      return;
    }
    if ((phase === 'ride' || e.code === 'Escape' || e.code === 'KeyP') && e.repeat) { e.preventDefault(); return; } // (a key held down does not flip the pause at every repeat, or leave)
    if (phase === 'ride') { if (e.key !== 'Tab') { e.preventDefault(); skipRide(); } return; }
    if (phase === 'title' && !ready() && e.code !== 'KeyM') { e.preventDefault(); return; } // (Escape skips the ride too: the second one must not leave)
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); if (phase === 'run') pause(); else if (phase === 'paused') resume(); else if (phase === 'title' && e.code === 'Escape') leave(); return; }
    if (e.code === 'KeyM') { C.sound.toggle(); updMute(); return; }
    if (phase === 'run' && KEYMAP[e.code]) { e.preventDefault(); if (!e.repeat) { if (KEYMAP[e.code] === 'jump') jumpKey = e.code; act(KEYMAP[e.code], true); } return; }
    if (phase === 'title' && M && /^Arrow/.test(e.code)) { // the couriers stand in a row, the sizes are small and big
      e.preventDefault();
      const i = M.heroes.findIndex((h) => h.n === hero), n = M.heroes.length;
      if (e.code === 'ArrowLeft') choose(M.heroes[(Math.max(i, 0) + n - 1) % n].n); else if (e.code === 'ArrowRight') choose(M.heroes[(i + 1) % n].n); else resizeHero(e.code === 'ArrowUp');
      if (onButton) { const on = document.activeElement, it = MN.items.find((q) => q.b === on); if (it && it.on) { const now = MN.items.find((q) => (it.hero ? q.hero : q.size) && q.on()); if (now) now.b.focus({ preventScroll: true }); } }
      return;
    }
    if (phase === 'title' && (e.code === 'Space' || e.code === 'Enter') && !onButton) { e.preventDefault(); start(); }
  }
  // letting go of the jump key or pad early makes a lower jump
  let jumpKey = null, sw = null, held = null;
  function onKeyUp(e) {
    if (held && e.code === held) { held = null; e.preventDefault(); return; } // (Space presses a button when it comes up)
    if (e.code === jumpKey) { jumpKey = null; letGo(); }
  }
  function bindInput() {
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    root.addEventListener('pointerdown', (e) => { downs.add(e.pointerId); early = !!MN.kind && !ready(); }, true); // (before the buttons and the canvas hear it)
    for (const k of ['pointerup', 'pointercancel']) root.addEventListener(k, (e) => { downs.delete(e.pointerId); }, true);
    cv.addEventListener('pointerdown', (e) => {
      sw = { x: e.clientX, y: e.clientY, done: false, id: e.pointerId };
      // the JUMP and SLIDE pads over the canal on a portrait phone act at once
      const r = cv.getBoundingClientRect(), lx = ((e.clientX - r.left) / r.width) * W, ly = ((e.clientY - r.top) / r.height) * H;
      const pad = M && M.padAt(lx, ly);
      if (pad) { sw.done = true; if (phase === 'title') { if (pad === 'jump' && ready() && !early) start(); } else { act(pad, true); sw.pad = pad; } }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!sw || sw.done || e.pointerId !== sw.id) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y, th = Math.max(22, Math.min(window.innerWidth, window.innerHeight) * 0.05);
      if (Math.abs(dx) < th && Math.abs(dy) < th) return;
      sw.done = true;
      if (Math.abs(dy) >= Math.abs(dx)) act(dy < 0 ? 'jump' : 'slide'); // sideways swipes do nothing
    });
    cv.addEventListener('pointerup', (e) => { if (sw && !sw.done && e.pointerType !== 'mouse') act('jump'); if (sw && sw.pad === 'jump' && e.pointerId === sw.id) letGo(); sw = null; });
    cv.addEventListener('pointercancel', () => { if (sw && sw.pad === 'jump') letGo(); sw = null; });
    root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVis);
  }
  function onVis() { if (document.hidden && phase === 'run') pause(); }
  function unbind() {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVis);
  }

  // ---------- the street's art: fetched during the ride ----------
  async function loadScene() {
    const sc = makeScene(KIT), mine = root;
    await sc.load();
    if (!root || root !== mine) return; // (closed meanwhile, or boarded again: that ride loads its own)
    M = sc;
    resize();
    newRun(true);
  }

  // ---------- the ride in (transition) ----------
  let ride = null;
  async function playRide(ready) {
    const T = cfg.transition;
    const dur = clamp(+T.seconds || 3.6, 1, 12);
    if (C.reduceMotion) return ready.then(() => { if (root) showTitle(); }, () => {}); // no ride: the menu, once the street it hangs over is there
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
      let fin = false, late = false;
      const end = () => {
        if (fin) return;
        if (root && !M) { late = true; fade.style.animation = 'none'; fade.style.opacity = '0'; return; } // the street is not here yet: ride on
        fin = true; cancelAnimationFrame(rq);
        if (!root) { res(); return; } // the game closed during the ride (its art could not load)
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
        if (kk >= dur && !late || late && M || !root) { end(); if (fin) return; }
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
  let acc = 0; // time not simulated yet
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    const ms = now - last;
    last = now;
    if (!S || !M) return;
    if (phase === 'ride') return; // the transition covers the screen, or is about to: no glimpse of the street before it
    if (phase === 'run' && S.freeze > 0) { S.freeze -= dt; acc = 0; render(0, dt); } // the freeze on contact: all holds still
    else {
      if (phase === 'run' || phase === 'title' || (phase === 'over' && S.over > 0)) {
        const was = phase;
        for (acc += dt; acc >= STEP; acc -= STEP) { step(STEP); if (phase !== was || S.freeze > 0) { acc = 0; break; } }
        S.lead = phase === 'run' ? acc : 0; tidy(); M.step(S, dt);
      } else if (phase === 'over' || phase === 'leaving') {
        S.still = true; S.t += dt; S.lead = 0; M.step(S, dt);
        overT += dt; if (phase === 'over' && !C.reduceMotion) M.fx.dim(Math.min(0.3, overT * 0.9)); // the street dims under the card
      }
      if (phase === 'paused') M.fx.update(dt); // (sparks already flying, say from the menu's board, finish falling)
      render(phase === 'paused' ? 0 : dt, dt);
    }
    fpsN++; fpsT += dt;
    if (ms > 0 && ms < 1000) { frameMs.push(ms); if (frameMs.length > 240) frameMs.shift(); }
    if (fpsT >= 1) { fps = Math.round(fpsN / fpsT); fpsN = 0; fpsT = 0; }
  }

  // back to the city: the picture closes in on the runner (an iris), then the city comes back
  function leave() {
    if (!root || phase === 'leaving') return;
    if (C.reduceMotion || !M || !S || phase === 'ride') { close(); return; }
    phase = 'leaving'; card.hidden = true; hud.hidden = true; MN.kind = null;
    const L = M.layout(); M.fx.irisClose(L.runX, L.ground - 24);
    setTimeout(close, 480);
  }
  function close() {
    if (!root) return;
    cancelAnimationFrame(raf);
    unbind();
    root.remove(); root = null; S = null; ride = null; safeEl = null; over = null; downs.clear(); early = false;
    M = null; MN.kind = null; MN.lay = null; MN.items = []; MN.out = -1; MN.wait = null; held = jumpKey = sw = null; // (the next ride waits for its own street)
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
    // the courier: &hero=N, or the one chosen last time. A number nobody has means Neon, and a bad saved one is put right.
    // (&hero=7&try loads a sheet that is not in the menu, px/nl-hero7.png and .json: README, Trying another runner)
    const there = (n) => /^[1-9]\d?$/.test(n || '') && +n <= CAST, saved = recall('hero'), asked = param('hero');
    if (saved != null && !there(saved)) keep('hero', 1);
    hero = asked != null ? (there(asked) || param('try') != null && /^[1-9]\d?$/.test(asked) ? +asked : 1) : there(saved) ? +saved : 1;
    big = param('size') ? param('size') === 'big' : recall('size') === 'big';
    buildDom(); setSize(big);
    resize();
    const ready = loadScene(); // the street's art loads under the ride
    phase = 'ride';
    last = performance.now();
    raf = requestAnimationFrame(loop);
    const rideDone = playRide(ready);
    try { await ready; } catch (e) { close(); throw e; }
    rideDone.then(() => { if (C && C.veil) C.veil.remove(); });
    return new Promise((res) => { resolveOpen = res; });
  };
  // read-only state and inputs for tools/egg_check.py
  TramRun.state = () => (S ? { phase, ride: !!ride, t: +S.t.toFixed(2), score: S.score, hearts: S.hearts, sparks: S.sparks, speed: +S.speed.toFixed(2), dist: Math.round(S.dist), y: +S.y.toFixed(2), jumps: S.jumps, slides: S.slides, slide: S.slide > 0, skim: !!S.skim, skims: S.skims, skimMetres: +S.skimM.toFixed(1), inWater: !!S.water, invuln: +S.invuln.toFixed(2), vmax: +M.vmax().toFixed(2), best: readBest(), hero, wears: M.who(), size: big ? 'big' : 'normal', fps, scale: SC, w: W, h: H, dpr: +DPR.toFixed(2), frameMs: frameMs.slice() } : { phase, ride: !!ride });
  TramRun.act = (a, held) => act(a, held);
  TramRun.letGo = () => letGo();
  // what the pixel effects are doing (tools/egg_check.py): live counts, and whether a freeze or shake is on
  TramRun.fx = () => (M && S ? { ...M.fx.count(), freeze: S.freeze > 0, shake: S.shake > 0 } : null);
  // the thumb pads (portrait phones) in page coordinates: [{ act, x, y }] at their centres
  TramRun.pads = () => {
    if (!M || !cv) return [];
    const r = cv.getBoundingClientRect();
    return M.padRects().map((q) => ({ act: q.act, x: r.left + ((q.x + q.w / 2) / W) * r.width, y: r.top + ((q.y + q.h / 2) / H) * r.height, w: (q.w / W) * r.width, h: (q.h / H) * r.height }));
  };
  // the top left corner of the score and the hearts, in CSS pixels
  TramRun.hud = () => { const r = cv.getBoundingClientRect(), q = hudAt(); return { x: r.left + (q.x - 1) * SC / DPR, y: r.top + (q.y - 1) * SC / DPR }; };
  // what is coming: barrier, sign, puddle (dz: metres to its near edge, or to its middle for the others)
  TramRun.peek = (ahead) => (S ? S.ents.filter((e) => !e.hit && e.type !== 'spark' && e.z + (e.len || 0) - S.dist > -0.5 && e.z - S.dist < (ahead || 30)).map((e) => ({ type: e.type, kind: e.kind, dz: +(e.z - S.dist).toFixed(2), len: e.len && +e.len.toFixed(2), safe: !!e.safe })) : []);
  // the water on screen, in canvas pixels: [{ kind: puddle | flood | canal, x, y, w, h, mirrors: [{ kind, x }] }]
  TramRun.water = () => (M && S ? M.water(S) : []);
  // the menu as drawn (logical pixels) and as laid over (CSS pixels), and whether the thumb pads are live
  TramRun.menu = () => {
    if (!M) return null;
    const L = M.layout(), lay = MN.lay, k = SC / DPR;
    return { kind: MN.kind, ready: ready(), age: MN.kind ? (performance.now() - MN.at) / 1000 : null, bare: !!(lay && lay.bare), arrived: MN.kind ? MN.t >= 0.6 && MN.roll >= 1 : false, street: L.street, lane: L.lane, pads: phase === 'run' || phase === 'title',
      board: lay && MN.kind ? { x: lay.bx, y: lay.by, w: lay.bw, h: lay.bh, wire: lay.wireY } : null,
      bottom: lay && MN.kind ? Math.max(...lay.btn.map((b) => b.y + b.h)) : null,
      strip: lay && lay.strip || null, plate: lay && lay.plateOn ? { x: lay.bx + 10, y: lay.plateY, w: lay.bw - 20, h: 24 } : lay && lay.plate || null,
      keep: MN.kind ? keepOut()[0] : null, safe: { ...safe }, sill: lay && lay.strip ? lay.strip.name : null, hudTop: safe.t, waiting: !!MN.wait,
      buttons: lay && MN.kind ? lay.btn.map((b) => { const r = b.it.b.getBoundingClientRect(), left = parseFloat(cv.style.left) || 0; return { label: b.it.label, hero: b.it.hero || 0, size: b.it.size || null, on: b.it.on ? b.it.on() : null, lit: !!b.it.lit, outlined: !!b.it.at, ringed: document.activeElement === b.it.b && b.it.b.matches(':focus-visible'), x: b.x, y: b.y, w: b.w, h: b.h, css: { x: r.x, y: r.y, w: r.width, h: r.height }, drawnCss: { x: left + b.x * k, y: b.y * k } }; }) : [] };
  };
  TramRun.lamps = () => (M ? M.lamps() : []);
  TramRun.layout = () => (M ? M.layout() : null);
  window.TramRun = TramRun;
})();

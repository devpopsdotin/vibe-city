// ============================================================================
// Night Line: the tram Easter egg of Vibe City. Loaded by src/js/12-egg.js only
// after the visitor boards the tram (or opens ?egg=tram), never with the page.
//
//   1. the ride: a still of the tram interior (egg.json, transition) with a slow
//      push-in, rain on the windows and city lights passing, 3-4 s, skippable.
//      egg.json can name a clip instead; the still stays as its fallback.
//   2. the run: an endless runner on the tram rails of Bulevardul Vibe, drawn
//      on one 2D canvas in a simple perspective (no libraries).
//
// window.TramRun.open(ctx) → Promise; ctx comes from 12-egg.js:
//   { base, reduceMotion, signs: [{ name, color, domain }], site, veil, sound: { on, toggle() }, close() }
// ============================================================================
(function () {
  'use strict';
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const BEST_KEY = 'vc-tram-best';
  const readBest = () => { try { return +localStorage.getItem(BEST_KEY) || 0; } catch (e) { return 0; } };
  const writeBest = (v) => { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* private mode */ } };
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
  const hex = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  // ---------- defaults (egg.json overrides) ----------
  const DEF = {
    transition: { still: 'interior.webp', clip: null, seconds: 3.6, focus: [0.5, 0.55], push: 1.14 },
    game: { startSpeed: 12, maxSpeed: 29, accel: 0.16, hearts: 3 },
  };

  const CSS = `
.trun { position: fixed; inset: 0; z-index: 70; background: #07060d; color: #f2f0f7; overflow: hidden; touch-action: none;
  -webkit-user-select: none; user-select: none; font: 15px/1.4 "Chakra Petch", system-ui, sans-serif; }
.trun canvas.tr-game { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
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
.tr-btn { appearance: none; border: 1px solid rgba(242,240,247,.28); background: rgba(8,7,16,.72); color: #f2f0f7; cursor: pointer;
  font: 600 12px/1 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .14em; text-transform: uppercase; padding: 10px 14px;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
.tr-btn:hover { border-color: #ffd98a; color: #ffe3a3; }
.tr-btn:focus-visible { outline: 2px solid #ffd98a; outline-offset: 2px; }
.tr-btn.go { background: #ff2a8a; border-color: #ff7cc0; color: #fff; font-size: 14px; padding: 14px 22px; }
.tr-btn.go:hover { background: #ff4fa0; color: #fff; }
.tr-skip { position: absolute; z-index: 6; right: max(16px, env(safe-area-inset-right)); bottom: calc(env(safe-area-inset-bottom) + 22px); }
.tr-hud { position: absolute; inset: 0; z-index: 3; pointer-events: none; padding: calc(env(safe-area-inset-top) + 12px) max(16px, env(safe-area-inset-right)) 0 max(16px, env(safe-area-inset-left));
  display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.tr-hud > * { pointer-events: auto; }
.tr-score { display: grid; gap: 3px; padding: 7px 14px 8px 12px; background: rgba(8,7,16,.66); box-shadow: inset 2px 0 0 #ff2a8a;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%); }
.tr-score span { font: 600 10px/1 "JetBrains Mono", monospace; letter-spacing: .18em; text-transform: uppercase; opacity: .75; }
.tr-score b { font: 800 26px/1 Oxanium, "Chakra Petch", sans-serif; color: #7cf3ff; letter-spacing: .06em; font-variant-numeric: tabular-nums;
  text-shadow: 0 0 12px rgba(51,240,255,.55); }
.tr-score small { font: 600 11px/1 "JetBrains Mono", monospace; color: #ff8fca; }
.tr-right { display: grid; justify-items: end; gap: 8px; }
.tr-hearts { display: flex; gap: 5px; filter: drop-shadow(0 0 6px rgba(255,42,138,.7)); }
.tr-hearts i { width: 24px; height: 22px; display: block; background: #ff2a8a;
  -webkit-mask: var(--heart) center/contain no-repeat; mask: var(--heart) center/contain no-repeat; transition: opacity .3s, transform .3s; }
.tr-hearts i.off { opacity: .18; transform: scale(.8); background: #f2f0f7; }
.tr-tools { display: flex; gap: 6px; }
.tr-tools .tr-btn { padding: 8px 10px; font-size: 11px; }
.tr-card { position: absolute; inset: 0; z-index: 4; display: grid; place-items: center; padding: 16px; background: rgba(7,6,13,.45); }
.tr-card[hidden] { display: none; }
.tr-panel { width: min(100%, 420px); display: grid; gap: 12px; padding: 22px 20px 20px; background: rgba(10,8,20,.9); border: 1px solid rgba(242,240,247,.14);
  box-shadow: inset 3px 0 0 #ff2a8a, 0 20px 60px rgba(0,0,0,.5); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%); }
.tr-kick { margin: 0; font: 600 11px/1.2 "JetBrains Mono", monospace; letter-spacing: .18em; text-transform: uppercase; color: #ffd98a; }
.tr-title { margin: 0; font: 800 clamp(34px, 9vw, 52px)/0.95 Oxanium, "Chakra Petch", sans-serif; letter-spacing: .02em; text-transform: uppercase;
  color: #fff; text-shadow: 0 0 18px rgba(255,42,138,.65), 2px 0 0 rgba(51,240,255,.5); }
.tr-lede { margin: 0; color: #cfc9e6; }
.tr-keys { margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: auto 1fr; gap: 5px 12px; font-size: 13px; color: #a09bb8; }
.tr-keys kbd { font: 600 11px/1.6 "JetBrains Mono", monospace; color: #f2f0f7; white-space: nowrap; }
.tr-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.tr-stats div { display: grid; gap: 4px; padding: 8px 10px; background: rgba(242,240,247,.05); }
.tr-stats span { font: 600 10px/1 "JetBrains Mono", monospace; letter-spacing: .14em; text-transform: uppercase; color: #a09bb8; }
.tr-stats b { font: 800 22px/1 Oxanium, sans-serif; color: #7cf3ff; font-variant-numeric: tabular-nums; }
.tr-stats .new b { color: #ffd98a; }
.tr-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.tr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.trun .touch-only { display: none; }
@media (hover: none) and (pointer: coarse) { .trun .touch-only { display: contents; } .trun .key-only { display: none; } }
@media (prefers-reduced-motion: reduce) { .tr-ride .tr-pic { animation: none; } }
`;
  const HEART = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 22'%3E%3Cpath d='M12 21.5 1.9 11.6A6 6 0 0 1 12 3.3a6 6 0 0 1 10.1 8.3Z'/%3E%3C/svg%3E\")";

  const TramRun = {};
  let C = null; // ctx from 12-egg.js
  let root, cv, g, hud, card, sr, cfg;
  let W = 0, H = 0, DPR = 1, F = 0, HOR = 0;
  let raf = 0, last = 0, fpsT = 0, fpsN = 0, fps = 0, frameMs = [], quality = 1, slowT = 0, slowN = 0;
  let phase = 'ride'; // ride | title | run | paused | over
  let resolveOpen = null;

  // ---------- world ----------
  const LANES = [-1.7, 0, 1.7];
  let RZ = 7; // runner's distance ahead of the camera, m (closer on portrait screens)
  const NEAR = 0.9, FAR = 160, FACADE = 10.5, CURB = 4.6, LAMP_X = 5.3, TREE_X = 7.2;
  let S = null; // run state

  function newRun(attract) {
    const G = cfg.game;
    S = {
      attract, t: 0, dist: 0, speed: attract ? 6 : G.startSpeed, slow: 0,
      lane: 1, x: 0, y: 0, vy: 0, slide: 0, invuln: 0, hearts: G.hearts, sparks: 0, streak: 0, score: 0,
      ents: [], parts: [], jumps: 0, slides: 0, nextRow: 34, rnd: rng((Math.random() * 1e9) | 0), shake: 0, flash: 0, over: 0, splash: 0,
      bld: { '-1': [], '1': [] }, bldEnd: { '-1': -10, '1': -14 }, signI: 0, lean: 0,
    };
    fillBuildings();
  }

  // Belle Epoque facades along both kerbs, made up as we go
  const BTONES = [[196, 110, 150], [170, 92, 140], [214, 140, 160], [150, 84, 132], [205, 122, 128], [128, 70, 120]];
  function fillBuildings() {
    for (const side of [-1, 1]) {
      const list = S.bld[side];
      while (list.length && list[0].z1 < S.dist - 2) list.shift();
      while (S.bldEnd[side] < S.dist + FAR + 20) {
        const r = S.rnd, z0 = S.bldEnd[side] + (r() < 0.12 ? 5 : 0); // now and then a side street
        const w = 10 + r() * 9, floors = 4 + ((r() * 3) | 0), fh = 3.3;
        const cols = Math.max(3, Math.round(w / 2.6)), lit = [];
        for (let i = 0; i < floors * cols; i++) lit.push(r() < 0.62 ? (r() < 0.18 ? 2 : 1) : 0);
        const b = {
          side, z0, z1: z0 + w, floors, fh, h: floors * fh, cols, lit, tone: BTONES[(r() * BTONES.length) | 0],
          roof: 2.4 + r() * 1.6, dome: r() < 0.22, neon: r() < 0.55 ? (r() < 0.5 ? [255, 79, 180] : [51, 240, 255]) : null, sign: null,
        };
        // the owner's apps hang their signs off every third building or so, in turn
        if (r() < 0.38 && C.signs.length) { b.sign = sprites.signs[S.signI % sprites.signs.length]; S.signI++; b.signZ = z0 + 1.6 + r() * (w - 3.2); }
        list.push(b);
        S.bldEnd[side] = b.z1;
      }
    }
  }

  // Obstacles and sparks come in rows; every row can be passed (jump a barrier, slide under a drone).
  function spawnRows() {
    if (S.attract) return;
    while (S.nextRow < S.dist + FAR * 0.9) {
      const r = S.rnd, z = S.nextRow, lvl = clamp(S.t / 90, 0, 1);
      const free = (r() * 3) | 0, pat = r();
      const put = (type, lane, dz) => S.ents.push({ type, lane, z: z + (dz || 0), x: LANES[lane], hit: false, ph: r() * 6 });
      const sparkLine = (lane, n, arc) => { for (let i = 0; i < n; i++) S.ents.push({ type: 'spark', lane, z: z - 6 + i * 2.6, x: LANES[lane], y: arc ? 1 + Math.sin((i / (n - 1)) * Math.PI) * 1.7 : 1, ph: i }); };
      const obstacle = () => { const k = r(); return k < 0.42 ? 'barrier' : k < 0.75 ? 'drone' : 'puddle'; };
      if (pat < 0.3) { // one obstacle, sparks next to it
        const lane = (free + 1 + ((r() * 2) | 0)) % 3, ty = obstacle();
        put(ty, lane);
        if (ty === 'barrier' && r() < 0.5) sparkLine(lane, 5, true); else sparkLine(free, 5, false);
      } else if (pat < 0.62 + lvl * 0.1) { // two lanes blocked, one free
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
      S.nextRow += S.speed * lerp(1.45, 0.82, lvl) + 6 + r() * 6;
    }
  }

  // ---------- sprites (drawn once) ----------
  const sprites = {};
  function mk(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }
  function buildSprites() {
    sprites.glow = mk(128, 128, (x, w) => { const gr = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(255,214,140,1)'); gr.addColorStop(0.25, 'rgba(255,170,80,.55)'); gr.addColorStop(1, 'rgba(255,120,60,0)'); x.fillStyle = gr; x.fillRect(0, 0, w, w); });
    sprites.pglow = mk(128, 128, (x, w) => { const gr = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(255,120,200,1)'); gr.addColorStop(0.3, 'rgba(255,42,138,.5)'); gr.addColorStop(1, 'rgba(255,42,138,0)'); x.fillStyle = gr; x.fillRect(0, 0, w, w); });
    const streak = (c) => mk(32, 128, (x, w, h) => { const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, `rgba(${c},.9)`); gr.addColorStop(1, `rgba(${c},0)`); x.fillStyle = gr; x.beginPath(); x.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); x.fill(); });
    sprites.streak = streak('255,180,90'); sprites.streakP = streak('255,60,160'); sprites.streakR = streak('255,60,90');
    sprites.barrier = mk(256, 176, (x) => {
      x.fillStyle = '#20182c'; x.fillRect(18, 120, 22, 56); x.fillRect(216, 120, 22, 56);
      x.save(); x.beginPath(); x.rect(4, 40, 248, 92); x.clip();
      x.fillStyle = '#f3c400'; x.fillRect(4, 40, 248, 92);
      x.fillStyle = '#16121e'; for (let i = -4; i < 12; i++) { x.beginPath(); x.moveTo(i * 36, 132); x.lineTo(i * 36 + 18, 132); x.lineTo(i * 36 + 18 + 92, 40); x.lineTo(i * 36 + 92, 40); x.fill(); }
      x.restore();
      x.strokeStyle = '#fff4b0'; x.lineWidth = 3; x.strokeRect(5.5, 41.5, 245, 89);
      for (const cx of [44, 212]) { const gr = x.createRadialGradient(cx, 26, 0, cx, 26, 30); gr.addColorStop(0, '#fff'); gr.addColorStop(0.25, '#ff4fb4'); gr.addColorStop(1, 'rgba(255,42,138,0)'); x.fillStyle = gr; x.fillRect(cx - 30, 0, 60, 52); x.fillStyle = '#ff2a8a'; x.fillRect(cx - 9, 28, 18, 12); }
    });
    sprites.drone = [0, 1].map((k) => mk(256, 128, (x) => {
      x.strokeStyle = '#8b86a8'; x.lineWidth = 6; x.beginPath(); x.moveTo(60, 58); x.lineTo(20, 40); x.moveTo(196, 58); x.lineTo(236, 40); x.stroke();
      x.fillStyle = 'rgba(200,220,255,.35)'; for (const cx of [20, 236]) { x.beginPath(); x.ellipse(cx, 36, k ? 26 : 16, 6, 0, 0, Math.PI * 2); x.fill(); }
      x.fillStyle = '#2a2440'; x.beginPath(); x.ellipse(128, 66, 66, 30, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#3d3560'; x.beginPath(); x.ellipse(128, 56, 52, 18, 0, 0, Math.PI * 2); x.fill();
      x.strokeStyle = '#33f0ff'; x.lineWidth = 3; x.beginPath(); x.ellipse(128, 70, 62, 24, 0, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
      const gr = x.createRadialGradient(128, 74, 0, 128, 74, 30); gr.addColorStop(0, '#fff'); gr.addColorStop(0.3, k ? '#ff2a55' : '#ff5a7a'); gr.addColorStop(1, 'rgba(255,42,85,0)');
      x.fillStyle = gr; x.beginPath(); x.arc(128, 74, 30, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#ff2a55'; x.beginPath(); x.arc(128, 74, 9, 0, Math.PI * 2); x.fill();
    }));
    sprites.puddle = mk(256, 96, (x, w, h) => {
      const gr = x.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(120,250,255,.85)'); gr.addColorStop(0.45, 'rgba(51,160,255,.55)'); gr.addColorStop(0.8, 'rgba(160,60,255,.35)'); gr.addColorStop(1, 'rgba(30,20,60,0)');
      x.fillStyle = gr; x.beginPath(); x.ellipse(w / 2, h / 2, w / 2 - 2, h / 2 - 2, 0, 0, Math.PI * 2); x.fill();
      x.strokeStyle = 'rgba(200,255,255,.7)'; x.lineWidth = 2; x.beginPath(); x.ellipse(w / 2, h / 2, w / 2 - 10, h / 2 - 8, 0, 0, Math.PI * 2); x.stroke();
    });
    sprites.spark = mk(128, 128, (x, w) => {
      const c = w / 2, gr = x.createRadialGradient(c, c, 0, c, c, c); gr.addColorStop(0, 'rgba(255,200,240,.9)'); gr.addColorStop(0.3, 'rgba(255,42,138,.45)'); gr.addColorStop(1, 'rgba(255,42,138,0)');
      x.fillStyle = gr; x.fillRect(0, 0, w, w);
      x.fillStyle = '#ffe6f6'; x.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? 9 : 40; x.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); }
      x.fill();
    });
    sprites.tram = mk(160, 200, (x) => { // the tram we are chasing, seen from behind
      x.fillStyle = '#d9d2e6'; x.beginPath(); x.moveTo(20, 196); x.lineTo(20, 40); x.quadraticCurveTo(80, 0, 140, 40); x.lineTo(140, 196); x.fill();
      x.fillStyle = '#ffcf7a'; x.fillRect(36, 54, 88, 64);
      x.fillStyle = '#7a1d4a'; x.fillRect(20, 132, 120, 18);
      x.fillStyle = '#ff2a55'; x.fillRect(26, 160, 20, 12); x.fillRect(114, 160, 20, 12);
      x.strokeStyle = '#3a3150'; x.lineWidth = 4; x.beginPath(); x.moveTo(80, 18); x.lineTo(60, 0); x.moveTo(80, 18); x.lineTo(100, 0); x.stroke();
    });
    sprites.signs = C.signs.map((s) => {
      const col = s.color;
      return mk(512, 168, (x, w, h) => {
        x.fillStyle = 'rgba(10,8,20,.92)'; x.fillRect(8, 8, w - 16, h - 16);
        x.strokeStyle = col; x.lineWidth = 5; x.shadowColor = col; x.shadowBlur = 18; x.strokeRect(14, 14, w - 28, h - 28);
        let fs = 84; x.font = `800 ${fs}px Oxanium, "Chakra Petch", sans-serif`;
        const label = s.name.toUpperCase();
        while (x.measureText(label).width > w - 70 && fs > 30) { fs -= 4; x.font = `800 ${fs}px Oxanium, "Chakra Petch", sans-serif`; }
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.shadowBlur = 24;
        x.fillText(label, w / 2, s.domain ? h / 2 - 12 : h / 2 + 2);
        x.fillStyle = col; x.shadowBlur = 0; x.globalAlpha = 0.9;
        if (s.domain) { x.font = '600 26px "JetBrains Mono", monospace'; x.fillText(s.domain, w / 2, h / 2 + 44); }
      });
    });
  }

  // ---------- sky (drawn once per size) ----------
  let skyC = null;
  function buildSky() {
    skyC = mk(Math.max(1, Math.round(W * DPR)), Math.max(1, Math.round((HOR + 4) * DPR)), (x, w, h) => {
      x.scale(DPR, DPR);
      const hh = HOR + 4;
      const gr = x.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, '#120a2e'); gr.addColorStop(0.55, '#3a1656'); gr.addColorStop(1, '#8a2a7a');
      x.fillStyle = gr; x.fillRect(0, 0, W, hh);
      const r = rng(7);
      x.fillStyle = 'rgba(180,90,200,.25)';
      for (let i = 0; i < 9; i++) { const cx = r() * W, cy = r() * hh * 0.55, rw = 60 + r() * 160; x.beginPath(); x.ellipse(cx, cy, rw, rw * 0.22, 0, 0, Math.PI * 2); x.fill(); }
      const mx = W * 0.72, my = hh * 0.22, mr = Math.max(14, Math.min(W, H) * 0.045);
      const mg = x.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 3.2); mg.addColorStop(0, 'rgba(255,230,255,.5)'); mg.addColorStop(1, 'rgba(255,200,255,0)');
      x.fillStyle = mg; x.fillRect(mx - mr * 4, my - mr * 4, mr * 8, mr * 8);
      x.fillStyle = '#f6eefc'; x.beginPath(); x.arc(mx, my, mr, 0, Math.PI * 2); x.fill();
      // the far end of the boulevard: towers with screens and a palace dome, in haze
      const cx = W / 2;
      x.fillStyle = '#2a1446';
      for (let i = 0; i < 14; i++) { const bw = 10 + r() * 26, bh = 20 + r() * hh * 0.4, bx = cx + (r() - 0.5) * W * 0.9; x.fillRect(bx - bw / 2, hh - bh, bw, bh); if (r() < 0.5) { x.fillStyle = r() < 0.5 ? 'rgba(255,79,180,.7)' : 'rgba(51,240,255,.6)'; x.fillRect(bx - bw / 4, hh - bh + 6, bw / 2, Math.min(bh * 0.3, 26)); x.fillStyle = '#2a1446'; } }
      x.fillStyle = '#3b1d55'; const pw = Math.min(W * 0.34, 260), ph = hh * 0.14;
      x.fillRect(cx - pw / 2, hh - ph, pw, ph); x.beginPath(); x.ellipse(cx, hh - ph, pw * 0.09, pw * 0.09, 0, Math.PI, 0); x.fill();
      x.fillStyle = 'rgba(255,200,120,.55)'; for (let i = 0; i < 16; i++) x.fillRect(cx - pw / 2 + 6 + i * (pw - 12) / 16, hh - ph * 0.6, 3, 3);
      const hz = x.createLinearGradient(0, hh * 0.6, 0, hh); hz.addColorStop(0, 'rgba(200,60,150,0)'); hz.addColorStop(1, 'rgba(230,90,170,.55)');
      x.fillStyle = hz; x.fillRect(0, hh * 0.6, W, hh * 0.4);
    });
  }

  // ---------- projection ----------
  let camX = 0, camY = 3;
  const sx = (x, z) => W / 2 + ((x - camX) * F) / z;
  const sy = (y, z) => HOR + ((camY - y) * F) / z;
  const fogK = (z) => smooth(20, FAR, z);
  const HAZE = [150, 50, 130];
  const mixc = (c, k) => `rgb(${(c[0] + (HAZE[0] - c[0]) * k) | 0},${(c[1] + (HAZE[1] - c[1]) * k) | 0},${(c[2] + (HAZE[2] - c[2]) * k) | 0})`;

  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    // pixel budget: phones draw at most ~1.25 MP so a mid-range GPU keeps up, and less if frames run long (see loop)
    const coarse = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    DPR = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt((coarse ? 1.25e6 : 2.6e6) / Math.max(1, W * H))) * quality;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    const portrait = W / H < 0.8;
    F = portrait ? W * 1.2 : Math.min(W * 0.56, H * 0.95);
    HOR = H * (portrait ? 0.44 : 0.4);
    RZ = portrait ? 4.6 : 7;
    railG = groundG = vigG = null;
    buildSky();
  }

  // ---------- drawing ----------
  function quad(a, b, c, d) { g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.closePath(); }
  let railG = null, groundG = null, vigG = null;
  function drawGround() {
    if (!groundG) { groundG = g.createLinearGradient(0, HOR, 0, H); groundG.addColorStop(0, '#5a2468'); groundG.addColorStop(0.25, '#2a1840'); groundG.addColorStop(1, '#120c22'); }
    g.fillStyle = groundG; g.fillRect(0, HOR, W, H - HOR);
    // pavements
    for (const s of [-1, 1]) {
      g.fillStyle = '#2c2042'; g.beginPath();
      quad([sx(s * CURB, NEAR), sy(0, NEAR)], [sx(s * CURB, FAR), sy(0, FAR)], [sx(s * FACADE, FAR), sy(0, FAR)], [sx(s * FACADE, NEAR), sy(0, NEAR)]); g.fill();
      g.strokeStyle = 'rgba(255,170,220,.35)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(sx(s * CURB, NEAR), sy(0, NEAR)); g.lineTo(sx(s * CURB, FAR), sy(0, FAR)); g.stroke();
    }
    // lane dashes, which carry the sense of speed
    g.fillStyle = 'rgba(255,255,255,.16)';
    g.beginPath();
    const step = 6, off = S.dist % step;
    for (const lx of [-0.85, 0.85]) for (let z = step - off; z < 70; z += step) {
      const z0 = Math.max(NEAR, z), z1 = z + 2.2;
      if (z1 <= NEAR) continue;
      const hw = 0.06;
      quad([sx(lx - hw, z0), sy(0, z0)], [sx(lx - hw, z1), sy(0, z1)], [sx(lx + hw, z1), sy(0, z1)], [sx(lx + hw, z0), sy(0, z0)]);
    }
    g.fill();
    // tram rails, one pair per lane, catching the neon
    if (!railG || railG.h !== H) { railG = g.createLinearGradient(0, H, 0, HOR); railG.addColorStop(0, 'rgba(255,215,240,.9)'); railG.addColorStop(0.55, 'rgba(255,120,210,.55)'); railG.addColorStop(1, 'rgba(255,120,210,.12)'); railG.h = H; }
    g.fillStyle = railG; g.beginPath();
    const zn = NEAR * 1.3;
    for (const lx of LANES) for (const o of [-0.52, 0.52]) {
      const x = lx + o, hw = 0.045;
      quad([sx(x - hw, zn), sy(0, zn)], [sx(x - hw, FAR), sy(0, FAR)], [sx(x + hw, FAR), sy(0, FAR)], [sx(x + hw, zn), sy(0, zn)]);
    }
    g.fill();
  }

  function drawFacades() {
    const all = S.bld['-1'].concat(S.bld['1']).sort((a, b) => b.z0 - a.z0);
    for (const b of all) {
      const z0 = Math.max(NEAR, b.z0 - S.dist), z1 = Math.min(FAR, b.z1 - S.dist);
      if (z1 <= z0) continue;
      const X = b.side * FACADE, fk = fogK((z0 + z1) / 2);
      const p00 = [sx(X, z0), sy(0, z0)], p01 = [sx(X, z0), sy(b.h, z0)], p11 = [sx(X, z1), sy(b.h, z1)], p10 = [sx(X, z1), sy(0, z1)];
      if (Math.abs(p00[0] - p10[0]) < 0.5 && z0 > 30) continue;
      // mansard roof, set back
      const RX = X + b.side * 1.6, rh = b.h + b.roof;
      g.fillStyle = mixc([44, 30, 64], fk); g.beginPath(); quad(p01, [sx(RX, z0), sy(rh, z0)], [sx(RX, z1), sy(rh, z1)], p11); g.fill();
      if (b.dome) {
        const zm = (b.z0 + b.z1) / 2 - S.dist;
        if (zm > NEAR + 2 && zm < FAR) {
          const cx = sx(X + b.side * 3.4, zm), cy = sy(rh, zm), rr = (2.6 * F) / zm;
          g.fillStyle = mixc([40, 70, 96], fk); g.beginPath(); g.ellipse(cx, cy, rr, rr * 1.05, 0, Math.PI, 0); g.fill();
          g.fillStyle = mixc([255, 200, 120], fk * 0.7); g.fillRect(cx - rr * 0.08, cy - rr * 1.5, rr * 0.16, rr * 0.5);
        }
      }
      g.fillStyle = mixc(b.tone, fk); g.beginPath(); quad(p00, p01, p11, p10); g.fill();
      // shopfronts: a warm band at street level
      g.fillStyle = mixc([255, 160, 90], Math.min(1, fk + 0.25)); g.globalAlpha = 0.55; g.beginPath();
      quad([sx(X, z0), sy(0.3, z0)], [sx(X, z0), sy(2.8, z0)], [sx(X, z1), sy(2.8, z1)], [sx(X, z1), sy(0.3, z1)]); g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = mixc([200, 30, 110], fk); g.lineWidth = Math.max(1, (0.35 * F) / Math.max(z0, 4));
      g.beginPath(); g.moveTo(sx(X, z0), sy(3.2, z0)); g.lineTo(sx(X, z1), sy(3.2, z1)); g.stroke();
      // windows (skip them where the facade is a sliver)
      if (Math.abs(p00[0] - p10[0]) > 6) {
        const cw = (b.z1 - b.z0) / b.cols;
        for (const kind of [1, 2]) {
          g.fillStyle = kind === 1 ? mixc([255, 204, 120], fk) : mixc([255, 110, 200], fk);
          g.beginPath();
          for (let f = 1; f < b.floors; f++) for (let c = 0; c < b.cols; c++) {
            if (b.lit[f * b.cols + c] !== kind) continue;
            const za = b.z0 + c * cw + cw * 0.28 - S.dist, zb = za + cw * 0.44;
            if (za < NEAR || zb > FAR) continue;
            const ya = f * b.fh + 0.6, yb = ya + b.fh * 0.55;
            quad([sx(X, za), sy(ya, za)], [sx(X, za), sy(yb, za)], [sx(X, zb), sy(yb, zb)], [sx(X, zb), sy(ya, zb)]);
          }
          g.fill();
        }
        g.strokeStyle = mixc([60, 30, 70], fk); g.lineWidth = 1; g.beginPath();
        for (let f = 1; f <= b.floors; f++) { g.moveTo(sx(X, z0), sy(f * b.fh, z0)); g.lineTo(sx(X, z1), sy(f * b.fh, z1)); }
        g.stroke();
      }
      if (b.neon) { g.strokeStyle = rgba(b.neon, 0.9 * (1 - fk * 0.7)); g.lineWidth = Math.max(1.2, (0.22 * F) / Math.max(z0, 4)); g.beginPath(); g.moveTo(p01[0], p01[1]); g.lineTo(p11[0], p11[1]); g.stroke(); }
    }
  }

  // sprite on the ground plane / facing the camera, bottom-centre at world (x, y, z), size in metres
  function bill(img, x, y, z, w, h, alpha) {
    if (z < NEAR) return;
    const k = F / z, pw = w * k, ph = h * k;
    g.globalAlpha = alpha == null ? 1 : alpha;
    g.drawImage(img, sx(x, z) - pw / 2, sy(y, z) - ph, pw, ph);
    g.globalAlpha = 1;
  }

  // a reflection on the wet street: hangs down from the ground point at world (x, 0, z)
  function refl(img, x, z, w, h, alpha) {
    if (z < NEAR) return;
    const k = F / z, pw = w * k, ph = h * k;
    g.globalAlpha = alpha;
    g.drawImage(img, sx(x, z) - pw / 2, sy(0, z), pw, ph);
    g.globalAlpha = 1;
  }

  function collectProps(list) {
    // lamps every 18 m on both kerbs
    const step = 18, first = Math.ceil((S.dist + NEAR) / step) * step;
    for (let zA = first; zA < S.dist + FAR * 0.8; zA += step) for (const s of [-1, 1]) list.push({ kind: 'lamp', z: zA + (s > 0 ? 9 : 0) - S.dist, s });
    const ts = 12, tf = Math.ceil((S.dist + NEAR) / ts) * ts;
    for (let zA = tf; zA < S.dist + FAR * 0.7; zA += ts) for (const s of [-1, 1]) { const z = zA + (s > 0 ? 6 : 0) + 3 - S.dist; if (z > 4) list.push({ kind: 'tree', z, s, k: (zA / ts + (s > 0 ? 1 : 0)) % 3 }); }
    for (const s of [-1, 1]) for (const b of S.bld[s]) if (b.sign) { const z = b.signZ - S.dist; if (z > 7 && z < FAR) list.push({ kind: 'sign', z, s, img: b.sign }); }
    list.push({ kind: 'tram', z: 120 });
  }

  function drawProp(p) {
    const k = F / p.z, fk = fogK(p.z);
    if (p.kind === 'lamp') {
      const x = p.s * LAMP_X;
      g.strokeStyle = mixc([30, 22, 40], fk); g.lineWidth = Math.max(1, 0.12 * k);
      g.beginPath(); g.moveTo(sx(x, p.z), sy(0, p.z)); g.lineTo(sx(x, p.z), sy(4.6, p.z)); g.stroke();
      g.globalCompositeOperation = 'lighter';
      const a = 1 - fk * 0.6;
      bill(sprites.glow, x, 4.0, p.z, 2.2, 2.2, a);
      // its reflection on the wet street
      refl(sprites.streak, x, p.z, 0.45, Math.min(10, 1.5 + p.z * 0.09), 0.4 * a);
      g.globalCompositeOperation = 'source-over';
    } else if (p.kind === 'tree') {
      // boulevard trees, dark leaves with pink blossom
      const x = p.s * TREE_X, bx = sx(x, p.z), r = 1.5 * k;
      g.strokeStyle = mixc([28, 20, 34], fk); g.lineWidth = Math.max(1, 0.2 * k);
      g.beginPath(); g.moveTo(bx, sy(0, p.z)); g.lineTo(bx, sy(2.6, p.z)); g.stroke();
      const cy = sy(3.6, p.z);
      g.fillStyle = mixc([26, 52, 58], fk); g.beginPath(); g.arc(bx - r * 0.45, cy + r * 0.1, r * 0.8, 0, 7); g.arc(bx + r * 0.5, cy, r * 0.85, 0, 7); g.arc(bx, cy - r * 0.45, r * 0.9, 0, 7); g.fill();
      g.fillStyle = mixc(p.k === 1 ? [255, 120, 190] : [235, 80, 170], fk); g.globalAlpha = 0.85; g.beginPath();
      g.arc(bx - r * 0.3, cy - r * 0.55, r * 0.42, 0, 7); g.arc(bx + r * 0.55, cy - r * 0.2, r * 0.36, 0, 7); g.arc(bx - r * 0.7, cy + r * 0.15, r * 0.3, 0, 7); g.fill();
      g.globalAlpha = 1;
    } else if (p.kind === 'sign') {
      const x = p.s * 8.2;
      g.strokeStyle = mixc([30, 22, 40], fk); g.lineWidth = Math.max(1, 0.05 * k);
      g.beginPath(); g.moveTo(sx(x - 1.2, p.z), sy(8.4, p.z)); g.lineTo(sx(x - 1.2, p.z), sy(10, p.z)); g.moveTo(sx(x + 1.2, p.z), sy(8.4, p.z)); g.lineTo(sx(x + 1.2, p.z), sy(10, p.z)); g.stroke();
      bill(p.img, x, 7.2, p.z, 3.8, 1.25, (1 - fk * 0.5) * smooth(7, 14, p.z));
      if (p.z > 14) { // its reflection on the wet street
        g.globalCompositeOperation = 'lighter';
        g.save(); g.translate(0, sy(0, p.z) * 2); g.scale(1, -1);
        bill(p.img, x, 7.2, p.z, 3.8, 1.25, 0.09 * (1 - fk));
        g.restore();
        g.globalCompositeOperation = 'source-over';
      }
    } else if (p.kind === 'tram') {
      bill(sprites.tram, 0 + Math.sin(S.t * 0.3) * 0.2, 0, p.z, 2.6, 3.4, 0.85);
      g.globalCompositeOperation = 'lighter';
      bill(sprites.pglow, 0, 0.2, p.z, 3.2, 1.6, 0.5);
      g.globalCompositeOperation = 'source-over';
    }
  }

  function drawEnt(e, z) {
    if (e.type === 'barrier') {
      g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(sx(e.x, z), sy(0, z), (0.9 * F) / z, (0.12 * F) / z, 0, 0, Math.PI * 2); g.fill();
      bill(sprites.barrier, e.x, 0, z, 1.6, 0.95);
      g.globalCompositeOperation = 'lighter'; refl(sprites.streakP, e.x, z, 1.2, 1.8, 0.3); g.globalCompositeOperation = 'source-over';
    } else if (e.type === 'drone') {
      const y = 1.25 + Math.sin(S.t * 4 + e.ph) * 0.08;
      g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(sx(e.x, z), sy(0, z), (0.6 * F) / z, (0.08 * F) / z, 0, 0, Math.PI * 2); g.fill();
      bill(sprites.drone[((S.t * 14) | 0) % 2], e.x, y, z, 1.7, 0.85);
      g.globalCompositeOperation = 'lighter'; refl(sprites.streakR, e.x, z, 0.6, 2.4, 0.4); g.globalCompositeOperation = 'source-over';
    } else if (e.type === 'puddle') {
      const za = Math.max(NEAR, z - 1.3), zb = z + 1.3;
      if (zb <= NEAR) return;
      const x0 = sx(e.x - 0.85, za), x1 = sx(e.x + 0.85, za), y0 = sy(0, zb), y1 = sy(0, za);
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.85;
      g.drawImage(sprites.puddle, x0, y0, x1 - x0, Math.max(2, y1 - y0));
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    } else if (e.type === 'spark') {
      const s = 0.62 + Math.sin(S.t * 6 + e.ph) * 0.06;
      g.globalCompositeOperation = 'lighter';
      bill(sprites.spark, e.x, e.y - s / 2, z, s, s);
      g.globalCompositeOperation = 'source-over';
    }
  }

  // The courier, seen from behind: hood, dark jacket, pink coat-tails, a pink bag with chevrons, cyan soles.
  function drawRunner() {
    const z = RZ, k = F / z, gx = sx(S.x, z), gy = sy(0, z);
    const air = S.y, sl = S.slide > 0;
    g.fillStyle = `rgba(0,0,0,${0.45 - Math.min(0.3, air * 0.18)})`;
    g.beginPath(); g.ellipse(gx, gy, 0.42 * k * (1 - air * 0.15), 0.09 * k, 0, 0, Math.PI * 2); g.fill();
    if (S.invuln > 0 && ((S.invuln * 12) | 0) % 2) g.globalAlpha = 0.35;
    g.save();
    g.translate(gx, sy(air, z));
    g.rotate(S.lean);
    g.scale(k, k); // metres from here; y up is negative
    const ph = S.dist * 3.1, run = air > 0.05 ? 0 : 1;
    const hipY = sl ? -0.42 : -0.92, shY = sl ? -0.86 : -1.46, headY = sl ? -1.0 : -1.62;
    g.lineCap = 'round'; g.lineJoin = 'round';
    // legs
    for (const s of [-1, 1]) {
      const lift = sl ? 0 : run ? Math.max(0, Math.sin(ph + (s > 0 ? Math.PI : 0))) * 0.34 : 0.28 + (s > 0 ? 0.08 : 0);
      const fx = s * (sl ? 0.26 : 0.13), fy = -lift - (sl ? 0.06 : 0);
      g.strokeStyle = '#2a2148'; g.lineWidth = 0.16;
      g.beginPath(); g.moveTo(s * 0.1, hipY); g.lineTo(s * 0.15, (hipY + fy) / 2 - lift * 0.2); g.lineTo(fx, fy - 0.06); g.stroke();
      g.fillStyle = '#e8f6ff'; g.beginPath(); g.ellipse(fx, fy - 0.04, 0.09, 0.06, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#33f0ff'; g.fillRect(fx - 0.09, fy - 0.01, 0.18, 0.03);
    }
    // coat-tails flapping
    const flap = Math.sin(S.t * 14) * 0.05;
    g.fillStyle = '#b0175a';
    g.beginPath(); g.moveTo(-0.24, hipY - 0.12); g.lineTo(-0.34 - flap, hipY + 0.32); g.lineTo(-0.05, hipY + 0.12); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0.24, hipY - 0.12); g.lineTo(0.36 + flap, hipY + 0.3); g.lineTo(0.05, hipY + 0.12); g.closePath(); g.fill();
    // arms
    for (const s of [-1, 1]) {
      const sw = run && !sl ? Math.sin(ph + (s > 0 ? 0 : Math.PI)) * 0.14 : -0.1;
      g.strokeStyle = '#2a2046'; g.lineWidth = 0.12;
      g.beginPath(); g.moveTo(s * 0.23, shY + 0.06); g.lineTo(s * 0.33, shY + 0.3 + sw * 0.5); g.lineTo(s * 0.3, shY + 0.5 + sw); g.stroke();
      g.fillStyle = '#ffd2b0'; g.beginPath(); g.arc(s * 0.3, shY + 0.52 + sw, 0.045, 0, Math.PI * 2); g.fill();
    }
    // torso
    g.fillStyle = '#34295a'; g.beginPath(); g.moveTo(-0.2, hipY); g.lineTo(-0.26, shY + 0.04); g.quadraticCurveTo(0, shY - 0.06, 0.26, shY + 0.04); g.lineTo(0.2, hipY); g.closePath(); g.fill();
    g.strokeStyle = '#ff4fb4'; g.lineWidth = 0.025; g.beginPath(); g.moveTo(-0.2, hipY); g.lineTo(-0.26, shY + 0.04); g.stroke();
    g.strokeStyle = '#33f0ff'; g.beginPath(); g.moveTo(0.2, hipY); g.lineTo(0.26, shY + 0.04); g.stroke();
    // bag
    const by0 = shY + 0.05, by1 = sl ? hipY - 0.02 : hipY - 0.1;
    g.fillStyle = '#ff2a8a'; g.fillRect(-0.19, by0, 0.38, by1 - by0);
    g.fillStyle = '#c21a6a'; g.fillRect(-0.19, by0, 0.38, 0.07);
    g.strokeStyle = '#fff'; g.lineWidth = 0.035;
    const cy = (by0 + by1) / 2 + 0.03;
    g.beginPath(); for (const o of [-0.07, 0.04]) { g.moveTo(o - 0.03, cy - 0.06); g.lineTo(o + 0.03, cy); g.lineTo(o - 0.03, cy + 0.06); } g.stroke();
    // hood
    g.fillStyle = '#3a2d5c'; g.beginPath(); g.ellipse(0, headY, 0.15, 0.17, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,79,180,.8)'; g.lineWidth = 0.025; g.beginPath(); g.arc(0, headY, 0.15, Math.PI * 0.75, Math.PI * 1.35); g.stroke();
    g.strokeStyle = 'rgba(51,240,255,.7)'; g.beginPath(); g.arc(0, headY, 0.15, -Math.PI * 0.35, Math.PI * 0.25); g.stroke();
    g.restore();
    g.globalAlpha = 1;
  }

  function drawParts() {
    g.globalCompositeOperation = 'lighter';
    for (const p of S.parts) {
      const z = p.z - S.dist;
      if (z < NEAR) continue;
      const a = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.c; g.globalAlpha = a;
      const r = Math.max(1, (p.r * F) / z);
      g.fillRect(sx(p.x, z) - r / 2, sy(p.y, z) - r / 2, r, r);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }

  let rain = [];
  function drawRain(dt) {
    const n = W * H > 6e5 ? 110 : 70;
    while (rain.length < n) rain.push({ x: Math.random() * W, y: Math.random() * H, v: 700 + Math.random() * 600, l: 10 + Math.random() * 18 });
    g.strokeStyle = 'rgba(200,190,255,.28)'; g.lineWidth = 1; g.beginPath();
    for (const d of rain) {
      d.y += d.v * dt; d.x -= d.v * dt * 0.12;
      if (d.y > H) { d.y = -20; d.x = Math.random() * W * 1.1; }
      g.moveTo(d.x, d.y); g.lineTo(d.x + d.l * 0.12, d.y - d.l);
    }
    g.stroke();
  }

  function render(dt) {
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const sh = S.shake > 0 && !C.reduceMotion ? S.shake * 6 : 0;
    if (sh) g.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    g.drawImage(skyC, 0, 0, W, HOR + 4);
    drawGround();
    drawFacades();
    // overhead tram wires
    g.strokeStyle = 'rgba(30,20,50,.8)'; g.lineWidth = 1; g.beginPath();
    for (const lx of LANES) { g.moveTo(sx(lx, NEAR * 2), sy(6.2, NEAR * 2)); g.lineTo(sx(lx, FAR), sy(6.2, FAR)); }
    g.stroke();
    const list = [];
    collectProps(list);
    for (const e of S.ents) { const z = e.z - S.dist; if (z > RZ * 0.45 && z < FAR) list.push({ kind: 'ent', z, e }); }
    list.push({ kind: 'runner', z: RZ });
    list.sort((a, b) => b.z - a.z);
    for (const it of list) {
      if (it.kind === 'ent') drawEnt(it.e, it.z);
      else if (it.kind === 'runner') { if (!S.attract || phase === 'title') drawRunner(); }
      else drawProp(it);
    }
    drawParts();
    drawRain(dt);
    // speed lines at the edges once it gets fast
    const sp = smooth(16, 28, S.speed);
    if (sp > 0.02 && !C.reduceMotion) {
      g.strokeStyle = `rgba(255,79,180,${0.35 * sp})`; g.lineWidth = 2; g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + S.t * 0.7, r0 = Math.max(W, H) * (0.42 + ((S.t * 3 + i * 0.37) % 1) * 0.3);
        const cx = W / 2, cy = HOR;
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.8); g.lineTo(cx + Math.cos(a) * (r0 + 60), cy + Math.sin(a) * (r0 + 60) * 0.8);
      }
      g.stroke();
    }
    if (S.flash > 0) { g.setTransform(DPR, 0, 0, DPR, 0, 0); g.fillStyle = `rgba(255,42,85,${S.flash * 0.35})`; g.fillRect(0, 0, W, H); }
    if (!vigG) { vigG = g.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.35, W / 2, H * 0.5, Math.max(W, H) * 0.75); vigG.addColorStop(0, 'rgba(7,6,13,0)'); vigG.addColorStop(1, 'rgba(7,6,13,.55)'); }
    g.setTransform(DPR, 0, 0, DPR, 0, 0); g.fillStyle = vigG; g.fillRect(0, 0, W, H);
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
      if (kind === 'spark') { o.type = 'triangle'; o.frequency.setValueAtTime(880 * Math.pow(2, Math.min(S.streak, 12) / 12), t); env(0.005, 0.12, 0.12); }
      else if (kind === 'jump') { o.type = 'sine'; o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(520, t + 0.12); env(0.01, 0.12, 0.08); }
      else if (kind === 'slide') { o.type = 'sawtooth'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.2); env(0.01, 0.18, 0.04); }
      else if (kind === 'hit') { o.type = 'square'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3); env(0.005, 0.32, 0.18); }
      else if (kind === 'splash') { o.type = 'sine'; o.frequency.setValueAtTime(600, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.18); env(0.005, 0.2, 0.07); }
      else if (kind === 'over') { o.type = 'triangle'; o.frequency.setValueAtTime(440, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.8); env(0.01, 0.85, 0.14); }
      o.start(t); o.stop(t + 1);
    } catch (e) { /* no audio */ }
  }

  // ---------- simulation ----------
  const GRAV = 22, JUMP_V = 8, SLIDE_T = 0.66;
  function act(a) {
    if (phase !== 'run') return;
    if (a === 'left' && S.lane > 0) S.lane--;
    else if (a === 'right' && S.lane < 2) S.lane++;
    else if (a === 'jump' && S.y <= 0.001) { S.vy = JUMP_V; S.slide = 0; S.jumps++; sfx('jump'); }
    else if (a === 'slide') { if (S.y > 0.001) S.vy = -14; S.slide = SLIDE_T; S.slides++; sfx('slide'); }
  }
  function burst(x, y, z, c, n, spd) {
    if (S.parts.length > 160) return;
    for (let i = 0; i < n; i++) S.parts.push({ x, y, z, vx: (Math.random() - 0.5) * spd, vy: Math.random() * spd, vz: (Math.random() - 0.3) * spd, c, r: 0.05 + Math.random() * 0.06, life: 0.5, max: 0.5 });
  }
  function hurt() {
    S.hearts--; S.invuln = 1.5; S.shake = 0.4; S.flash = 1; S.streak = 0; S.speed = Math.max(cfg.game.startSpeed, S.speed * 0.85);
    sfx('hit'); updHud(); say(S.hearts > 0 ? `Hit. ${S.hearts} ${S.hearts === 1 ? 'heart' : 'hearts'} left.` : 'Out of hearts.');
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
    const tx = LANES[S.lane], vx = (tx - S.x) * 14;
    S.x += vx * dt;
    S.lean = lerp(S.lean, clamp(vx * 0.03, -0.25, 0.25), 1 - Math.exp(-10 * dt));
    if (S.y > 0 || S.vy > 0) { S.vy -= GRAV * dt; S.y += S.vy * dt; if (S.y <= 0) { S.y = 0; S.vy = 0; burst(S.x, 0.05, S.dist + RZ, '#9ff', 4, 2); } }
    S.slide = Math.max(0, S.slide - dt);
    S.invuln = Math.max(0, S.invuln - dt);
    S.shake = Math.max(0, S.shake - dt);
    S.flash = Math.max(0, S.flash - dt * 2.5);
    camX = lerp(camX, S.x * 0.55, 1 - Math.exp(-6 * dt));
    camY = 3 + S.y * 0.25;
    // collisions: whatever crosses the runner's depth this frame, in the runner's lane
    const lane = LANES.reduce((b, l, i) => (Math.abs(S.x - l) < Math.abs(S.x - LANES[b]) ? i : b), 0);
    const r0 = prev + RZ, r1 = S.dist + RZ;
    for (const e of S.ents) {
      if (e.hit || e.z > r1 + 0.6 || e.z < r0 - 0.6) continue;
      if (e.lane !== lane && Math.abs(S.x - e.x) > 0.75) continue;
      if (e.type === 'spark') {
        if (Math.abs(e.y - (S.y + (S.slide > 0 ? 0.5 : 0.9))) < 0.95) { e.hit = true; S.sparks++; S.streak++; sfx('spark'); burst(e.x, e.y, e.z, '#ff7cc8', 8, 3); }
        continue;
      }
      if (e.z > r1 || e.z < r0 - 0.3) continue;
      if (e.type === 'barrier' && S.y < 0.6) { e.hit = true; if (S.invuln <= 0) hurt(); }
      else if (e.type === 'drone' && S.slide <= 0) { e.hit = true; if (S.invuln <= 0) hurt(); }
      else if (e.type === 'puddle' && S.y < 0.12) { e.hit = true; S.slow = 0.9; S.streak = 0; S.splash = 0.3; sfx('splash'); burst(S.x, 0.1, S.dist + RZ, '#7cf3ff', 14, 4); }
    }
    S.ents = S.ents.filter((e) => e.z > S.dist - 2 && !(e.hit && e.type === 'spark'));
    for (const p of S.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= 9 * dt; }
    S.parts = S.parts.filter((p) => p.life > 0);
    if (!S.attract) S.score = Math.floor(S.dist / 2) + S.sparks * 10;
    fillBuildings(); spawnRows();
    if (S.over > 0) { S.over -= dt; if (S.over <= 0) gameOver(); }
  }

  // ---------- DOM ----------
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  let scoreB, sparkS, hearts = [], muteB, pauseB;
  function buildDom() {
    if (!document.getElementById('tr-css')) { const st = el('style'); st.id = 'tr-css'; st.textContent = CSS; document.head.appendChild(st); }
    root = el('div', 'trun'); root.id = 'tramRun'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', `Night Line, a run on the tram rails of ${C.site}`);
    root.style.setProperty('--heart', HEART);
    cv = el('canvas', 'tr-game'); cv.setAttribute('aria-hidden', 'true');
    g = cv.getContext('2d', { alpha: false });
    hud = el('div', 'tr-hud'); hud.hidden = true;
    const sc = el('div', 'tr-score'); sc.append(el('span', null, 'Score'), (scoreB = el('b', null, '00000')), (sparkS = el('small', null, '✦ 0')));
    const right = el('div', 'tr-right'), hs = el('div', 'tr-hearts'); hs.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < cfg.game.hearts; i++) { const h = el('i'); hs.append(h); hearts.push(h); }
    const tools = el('div', 'tr-tools');
    pauseB = el('button', 'tr-btn', 'Pause'); pauseB.type = 'button'; pauseB.addEventListener('click', () => { pauseB.blur(); if (phase === 'run') pause(); else if (phase === 'paused') resume(); });
    muteB = el('button', 'tr-btn'); muteB.type = 'button'; muteB.addEventListener('click', () => { C.sound.toggle(); updMute(); if (phase === 'run') muteB.blur(); });
    tools.append(muteB, pauseB); right.append(hs, tools); hud.append(sc, right);
    card = el('div', 'tr-card'); card.hidden = true;
    sr = el('p', 'tr-sr'); sr.setAttribute('aria-live', 'polite');
    root.append(cv, hud, card, sr);
    document.body.appendChild(root);
    updMute();
    bindInput();
  }
  const say = (t) => { sr.textContent = t; };
  function updMute() { const on = C.sound.on; muteB.textContent = on ? 'Sound on' : 'Sound off'; muteB.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  let lastScore = -1;
  function updHud() {
    if (S.score !== lastScore) { lastScore = S.score; scoreB.textContent = String(S.score).padStart(5, '0'); }
    sparkS.textContent = `✦ ${S.sparks}`;
    hearts.forEach((h, i) => h.classList.toggle('off', i >= S.hearts));
  }

  function panel(kick, title, lede, extra, actions) {
    card.textContent = '';
    const p = el('div', 'tr-panel');
    p.append(el('p', 'tr-kick', kick), el('h2', 'tr-title', title));
    if (lede) p.append(el('p', 'tr-lede', lede));
    if (extra) p.append(extra);
    const row = el('div', 'tr-acts');
    for (const [label, fn, go] of actions) { const b = el('button', 'tr-btn' + (go ? ' go' : ''), label); b.type = 'button'; b.addEventListener('click', fn); row.append(b); }
    p.append(row); card.append(p); card.hidden = false;
    requestAnimationFrame(() => { const b = row.querySelector('button'); if (b) b.focus({ preventScroll: true }); });
  }
  function keysList() {
    const ul = el('ul', 'tr-keys');
    const rows = [['← → or A D', 'change lane', 'key-only'], ['↑ W Space', 'jump', 'key-only'], ['↓ S', 'slide', 'key-only'], ['P Esc', 'pause', 'key-only'],
      ['Swipe ← →', 'change lane', 'touch-only'], ['Swipe ↑ or tap', 'jump', 'touch-only'], ['Swipe ↓', 'slide', 'touch-only']];
    for (const [k, v, c] of rows) { const s = el('span', c); const kb = el('kbd', null, k); s.append(kb, el('span', null, v)); ul.append(s); }
    return ul;
  }
  function showTitle() {
    phase = 'title'; hud.hidden = true;
    panel('Bulevardul Vibe · after midnight', 'Night Line',
      'Run the tram rails down the boulevard. Grab the pink sparks, jump the striped barriers, slide under the drones, and keep clear of the puddles.',
      keysList(), [['Run', () => startRun(), true], ['Back to the city', () => leave()]]);
  }
  function startRun() {
    newRun(false); phase = 'run'; card.hidden = true; hud.hidden = false; lastScore = -1; updHud(); updMute();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    say('Run started. Three hearts.');
  }
  function pause() {
    if (phase !== 'run') return;
    phase = 'paused'; pauseB.textContent = 'Resume';
    panel('Paused', 'Hold on', null, null, [['Resume', () => resume(), true], ['Run again', () => startRun()], ['Back to the city', () => leave()]]);
  }
  function resume() { if (phase !== 'paused') return; phase = 'run'; pauseB.textContent = 'Pause'; card.hidden = true; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
  function gameOver() {
    phase = 'over'; sfx('over');
    const best = readBest(), isBest = S.score > best;
    if (isBest) writeBest(S.score);
    const st = el('div', 'tr-stats');
    const cell = (k, v, cls) => { const d = el('div', cls); d.append(el('span', null, k), el('b', null, String(v))); st.append(d); };
    cell('Score', S.score); cell(isBest ? 'New best' : 'Best', Math.max(best, S.score), isBest ? 'new' : ''); cell('Sparks', S.sparks);
    panel(`${Math.round(S.dist)} m down the boulevard`, 'End of the line', null, st, [['Run again', () => startRun(), true], ['Back to the city', () => leave()]]);
    say(`Game over. Score ${S.score}.${isBest ? ' New best.' : ''}`);
  }

  // ---------- input ----------
  const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide' };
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
    if (phase === 'title' && (e.code === 'Space' || e.code === 'Enter') && !onButton) { e.preventDefault(); startRun(); }
  }
  let sw = null;
  function bindInput() {
    window.addEventListener('keydown', onKey, true);
    cv.addEventListener('pointerdown', (e) => { sw = { x: e.clientX, y: e.clientY, done: false, id: e.pointerId }; });
    cv.addEventListener('pointermove', (e) => {
      if (!sw || sw.done || e.pointerId !== sw.id) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y, th = Math.max(22, Math.min(W, H) * 0.05);
      if (Math.abs(dx) < th && Math.abs(dy) < th) return;
      sw.done = true;
      act(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'jump' : 'slide');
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
    const rw = Math.round(W * Math.min(DPR, 1.5)), rh = Math.round(H * Math.min(DPR, 1.5));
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
        const k = (now - t0) / 1000;
        if (k >= dur) { end(); return; }
        rq = requestAnimationFrame(tick);
        rg.clearRect(0, 0, rw, rh);
        // passing lights: soft bands sweeping across the side windows
        for (const L of lights) {
          const u = ((L.ph + k * L.sp) % 1), x = L.side ? rw * (0.62 + u * 0.4) : rw * (0.38 - u * 0.4), y = rh * L.y;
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
    if (!S) return;
    if (phase === 'ride' && ride) return; // the transition covers the screen
    if (phase === 'run' || phase === 'title' || (phase === 'over' && S.over > 0)) step(dt);
    else if (phase === 'over') { S.t += dt; S.dist += 3 * dt; fillBuildings(); }
    render(phase === 'paused' ? 0 : dt);
    if (phase === 'run') updHud();
    fpsN++; fpsT += dt;
    if (ms > 0 && ms < 1000) { frameMs.push(ms); if (frameMs.length > 240) frameMs.shift(); }
    if (fpsT >= 1) { fps = Math.round(fpsN / fpsT); fpsN = 0; fpsT = 0; }
    // adaptive resolution: frames over ~22 ms for two seconds drop the canvas resolution a step (down to 0.6 of it)
    if (phase === 'run') {
      slowT += dt; if (ms > 22) slowN++;
      if (slowT >= 2) { if (slowN > 60 && quality > 0.6 && DPR > 0.75) { quality *= 0.8; resize(); } slowT = 0; slowN = 0; }
    }
  }

  function leave() {
    if (!root) return;
    cancelAnimationFrame(raf);
    unbind();
    root.remove(); root = null; S = null; ride = null; hearts = [];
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
    if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]);
    buildDom();
    resize();
    buildSprites();
    newRun(true);
    last = performance.now();
    raf = requestAnimationFrame(loop);
    playRide().then(() => { if (C && C.veil) C.veil.remove(); });
    return new Promise((res) => { resolveOpen = res; });
  };
  // read-only state and inputs for tools/egg_check.py
  TramRun.state = () => (S ? { phase, ride: !!ride, score: S.score, hearts: S.hearts, sparks: S.sparks, speed: +S.speed.toFixed(2), dist: Math.round(S.dist), lane: S.lane, y: +S.y.toFixed(2), jumps: S.jumps, slides: S.slides, slide: S.slide > 0, best: readBest(), fps, dpr: +DPR.toFixed(2), quality: +quality.toFixed(2), frameMs: frameMs.slice() } : { phase });
  TramRun.act = (a) => act(a);
  TramRun.peek = (ahead) => (S ? S.ents.filter((e) => !e.hit && e.type !== 'spark' && e.z - S.dist - RZ > -0.5 && e.z - S.dist - RZ < (ahead || 30)).map((e) => ({ type: e.type, lane: e.lane, dz: +(e.z - S.dist - RZ).toFixed(2) })) : []);
  window.TramRun = TramRun;
})();

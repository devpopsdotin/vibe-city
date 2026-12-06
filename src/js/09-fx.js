// ============================================================================
// Weather in front of the footage (footage player only): a WebGL canvas over
// #city with
//   rain   thin diagonal streaks in three depths, a bright head fading into a
//          tail (reads as motion blur), dense in the cloud, light on the street
//   drops  water on the "camera glass": drops land, sit, grow, slide down when
//          heavy, leave a trail of small beads and merge when they touch; each
//          one refracts (and flips, like a real lens drop) a low-res copy of the
//          frame behind it
// and, from the visitor's weather (04-weather.js, the look L passed every frame):
//   more or less rain, longer and faster streaks, slant and gusts from the wind,
//   splashes on the street in heavy rain, snow, fog drifting over the picture,
//   clouds drifting over the high stops, distant lightning glow in a storm.
// With L = Weather.TODAY (no weather, or it failed) it draws exactly what it drew
// before the weather existed.
// Hidden inside buildings. Off with ?fx=off and without WebGL. Phones get fewer
// drops and a lower-resolution layer. Under prefers-reduced-motion it draws
// nothing until the visitor's weather arrives, and then a still: no drops, no
// lightning, nothing moving (redrawn only when the picture under it changes).
// bootFilm() calls makeWeather() once; the 3D city never creates this context.
// ============================================================================
function makeWeather(onFlash) {
  const OFF = { on: false, frame() {}, info: () => ({ on: false }) };
  let Q = null;
  try { Q = new URLSearchParams(location.search); } catch (e) { /* old browser */ }
  if (Q && Q.get('fx') === 'off') return OFF;
  if (!reduceMotion) return buildWeather(false, onFlash) || OFF;
  // reduced motion: nothing until there is weather to show, then a still overlay
  let inst = null, failed = false;
  return {
    get on() { return !!inst; },
    frame(dt, k, src, L) {
      if (!inst && (failed || !L || L === Weather.TODAY)) return;
      if (!inst) { inst = buildWeather(true, onFlash); if (!inst) { failed = true; return; } }
      inst.frame(dt, k, src, L);
    },
    info: () => (inst ? inst.info() : { on: false }),
  };
}
function buildWeather(still, onFlash) {
  const OFF = null;
  const cv = document.getElementById('weather');
  if (!cv) return OFF;
  let gl = null;
  try {
    const o = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' };
    gl = cv.getContext('webgl', o) || cv.getContext('experimental-webgl', o);
  } catch (e) { gl = null; }
  if (!gl) return OFF;

  // deterministic in tests, so screenshots are repeatable
  let seed = window.__vcTest ? 7 : (Math.random() * 1e9) | 0;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  function prog(vs, fs) {
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  // ---------- rain streaks ----------
  // Each streak is a line: a = (seed x, seed y, depth 0 far … 1 near, rank), e = 0 head / 1 tail.
  const RAIN_VS = `
    attribute vec4 a; attribute float e;
    uniform float t, dens, aspect, slant, speedK, lenK, brightK; varying float va;
    void main() {
      float d = a.z;
      float speed = mix(0.55, 1.6, d) * speedK; // screen heights per second
      float len = mix(0.018, 0.075, d * d) * lenK; // streak length, in screen heights
      float y = fract(a.y + t * speed) * 1.2 - 0.1;
      float x = fract(a.x + y * slant / aspect) * 1.1 - 0.05;
      y -= e * len; x -= e * len * slant / aspect;
      va = (1.0 - e) * mix(0.10, 0.42, d) * brightK * step(a.w, dens);
      gl_Position = vec4(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
    }`;
  const RAIN_FS = `
    precision mediump float; varying float va;
    void main() { gl_FragColor = vec4(vec3(0.82, 0.88, 1.0) * va, va); }`;

  // ---------- lens drops ----------
  const DROP_VS = `
    attribute vec4 d; // x, y (backing px, y down), radius px, alpha
    uniform vec2 res; varying vec4 vd;
    void main() {
      vd = d;
      gl_PointSize = d.z * 2.0 + 2.0;
      gl_Position = vec4(d.x / res.x * 2.0 - 1.0, 1.0 - d.y / res.y * 2.0, 0.0, 1.0);
    }`;
  const DROP_FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform sampler2D scene; uniform vec2 res; varying vec4 vd;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;              // y down
      p *= (vd.z * 2.0 + 2.0) / (vd.z * 2.0);
      p.y *= p.y > 0.0 ? 0.92 : 1.08;                  // heavier at the bottom
      float r = length(p);
      if (r > 1.0) discard;
      float h = sqrt(1.0 - r * r);
      vec2 c = vd.xy / res;
      // a drop is a tiny fish-eye lens: it shows a flipped, shrunk view of a wider patch
      vec2 uv = c - p * (vd.z / res) * 2.6 * (0.55 + 0.45 * h);
      vec3 col = texture2D(scene, clamp(uv, 0.0, 1.0)).rgb * 1.18 + 0.03;
      col = mix(col, col * 0.22, smoothstep(0.62, 0.98, r));    // dark rim, where the glass bends light away
      col += vec3(1.0, 0.85, 1.0) * smoothstep(0.5, 0.9, r) * max(p.y, 0.0) * 0.32 * (1.0 - smoothstep(0.9, 1.0, r)); // caustic
      vec3 n = normalize(vec3(p * 0.9, h));
      vec3 L = normalize(vec3(-0.45, -0.6, 0.65));
      col += vec3(1.0, 0.96, 1.0) * (pow(max(dot(n, L), 0.0), 70.0) * 1.1 + pow(max(dot(n, L), 0.0), 8.0) * 0.08);
      float al = smoothstep(1.0, 0.88, r) * vd.w;
      gl_FragColor = vec4(col * al, al);
    }`;

  // ---------- splashes on the street (heavy rain) ----------
  // s = (id, seed); each splash lands, spreads as a flat ring and fades, then lands again somewhere else.
  const SPLASH_VS = `
    attribute vec2 s;
    uniform float t, amt, S, stage; varying float vph; varying float vk;
    float h(float n) { return fract(sin(n * 12.9898 + s.y * 78.233) * 43758.5453); }
    void main() {
      float rate = 1.6 + s.y * 1.4;
      float cyc = t * rate + s.y * 7.0;
      float n = floor(cyc);
      vph = fract(cyc);
      float x = h(n + 0.1), v = 0.64 + 0.34 * pow(h(n + 0.7), 0.8); // road and pavement, lower third of the picture
      vk = step(h(n + 0.3), amt) * (1.0 - vph) * (1.0 - vph);
      float size = mix(8.0, 30.0, (v - 0.64) / 0.34) * S;
      gl_PointSize = vk > 0.0 ? size : 0.0;
      gl_Position = vec4(x * 2.0 - 1.0, 1.0 - v * stage * 2.0, 0.0, 1.0);
    }`;
  const SPLASH_FS = `
    precision mediump float; varying float vph; varying float vk;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      p.y = p.y * 3.0 - 0.9;                                  // a flat ring on the ground
      float r = length(p), rr = 0.25 + 0.75 * vph;
      float ring = smoothstep(0.22, 0.0, abs(r - rr));
      vec2 q = gl_PointCoord * 2.0 - 1.0;                     // the crown: a short spike up at the start
      float crown = (1.0 - smoothstep(0.0, 0.35, vph)) * smoothstep(0.12, 0.0, abs(q.x)) * step(q.y, 0.3) * step(-0.6, q.y);
      float a = min(1.0, ring * 0.85 + crown * 0.8) * vk;
      if (a < 0.004) discard;
      gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * a, a);
    }`;
  // ---------- snow ----------
  const SNOW_VS = `
    attribute vec4 a; // seed x, seed y, depth 0 far … 1 near, rank
    uniform float t, dens, slant, S; varying float va;
    void main() {
      float d = a.z;
      float speed = mix(0.035, 0.13, d);
      float y = fract(a.y + t * speed) * 1.1 - 0.05;
      float x = fract(a.x + t * speed * slant * 1.6 + sin(t * (0.5 + d) + a.x * 40.0) * 0.012 * (0.5 + d)) * 1.1 - 0.05;
      va = mix(0.45, 0.95, d) * step(a.w, dens);
      gl_PointSize = va > 0.0 ? mix(2.2, 9.0, d * d) * S : 0.0;
      gl_Position = vec4(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
    }`;
  const SNOW_FS = `
    precision mediump float; varying float va;
    void main() {
      float r = length(gl_PointCoord * 2.0 - 1.0);
      float al = smoothstep(1.0, 0.25, r) * va;
      gl_FragColor = vec4(vec3(0.94, 0.94, 1.0) * al, al);
    }`;
  // ---------- lightning: a glow far away in the sky (adds light, never a white screen) ----------
  // Drawn only while a flash lasts (about 2 s in every 6 s or more). Fog and clouds are not drawn here: they are
  // low-frequency, so they live on a small 2D canvas the compositor stretches over the screen (skyLayer below);
  // a full-screen pass here cost a frame on a throttled phone.
  const SKY_VS = `
    attribute vec2 q; varying vec2 uv;
    void main() { uv = q * 0.5 + 0.5; gl_Position = vec4(q, 0.0, 1.0); }`;
  const SKY_FS = `
    precision mediump float; varying vec2 uv; // y up
    uniform float aspect, stage, flash; uniform vec2 fpos;
    void main() {
      float ys = clamp((1.0 - uv.y) / stage, 0.0, 1.0);           // 0 at the top of the picture
      vec2 d = vec2((uv.x - fpos.x) * aspect, ys - fpos.y);
      float g = flash * (exp(-dot(d, d) * 5.0) * 0.5 + 0.14 * smoothstep(0.75, 0.0, ys));
      gl_FragColor = vec4(vec3(0.72, 0.76, 1.0) * g, 0.0);
    }`;

  let rainP, dropP, splashP = null, snowP = null, skyP = null;
  try { rainP = prog(RAIN_VS, RAIN_FS); dropP = prog(DROP_VS, DROP_FS); } catch (e) { console.warn('[fx]', e.message || e); return OFF; }
  // the weather's programs are compiled the first time they are needed
  const lazy = (vs, fs) => { try { return prog(vs, fs); } catch (e) { console.warn('[fx]', e.message || e); return false; } };

  // 520 streaks (ranks 0-1, today's rain) and 680 more for heavy rain (ranks 1-2.3), from their own random
  // sequence so the first 520 and everything drawn from rnd() afterwards stay what they always were
  const NSTREAK = 520, NHEAVY = 680, NALL = NSTREAK + NHEAVY;
  const rainBuf = gl.createBuffer(), eBuf = gl.createBuffer();
  {
    const a = new Float32Array(NALL * 8), e = new Float32Array(NALL * 2);
    const r2 = rng(2024);
    for (let i = 0; i < NALL; i++) {
      const R = i < NSTREAK ? rnd : r2;
      const sx = R(), sy = R(), dep = Math.pow(R(), 1.7), k = i < NSTREAK ? R() : 1 + R() * 1.3;
      a.set([sx, sy, dep, k, sx, sy, dep, k], i * 8);
      e[i * 2] = 0; e[i * 2 + 1] = 1;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, rainBuf); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, eBuf); gl.bufferData(gl.ARRAY_BUFFER, e, gl.STATIC_DRAW);
  }
  const RU = {};
  for (const u of ['t', 'dens', 'aspect', 'slant', 'speedK', 'lenK', 'brightK']) RU[u] = gl.getUniformLocation(rainP, u);
  const RA = { a: gl.getAttribLocation(rainP, 'a'), e: gl.getAttribLocation(rainP, 'e') };
  const DU = { res: gl.getUniformLocation(dropP, 'res'), scene: gl.getUniformLocation(dropP, 'scene') };
  const DA = gl.getAttribLocation(dropP, 'd');
  const dropBuf = gl.createBuffer();
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 10, 40, 255]));
  const maxPoint = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) || [1, 64])[1];

  // low-res copy of the frame behind the glass (drops are out of focus anyway)
  const snap = document.createElement('canvas');
  const sctx = snap.getContext('2d');

  // ---------- size ----------
  let W = 0, H = 0, S = 1, small = false, CAP = 60;
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    small = Math.min(w, h) < 600;
    S = Math.min(window.devicePixelRatio || 1, small ? 2 : 1.5); // phones: 2x at most (not their 3x)
    S = Math.min(S, Math.sqrt(1.6e6 / Math.max(1, w * h)));
    W = Math.max(1, Math.round(w * S)); H = Math.max(1, Math.round(h * S));
    cv.width = W; cv.height = H;
    CAP = small ? 42 : 80;
    snap.width = Math.max(64, Math.round(w / (small ? 3 : 4))); snap.height = Math.max(36, Math.round(h / (small ? 3 : 4)));
    sceneAt = -1;
  }
  window.addEventListener('resize', resize);

  // ---------- drops ----------
  const drops = []; // { x, y (CSS px), r, vy, a, life, slide, trail }
  const unit = () => Math.max(0.7, Math.min(1.25, Math.min(window.innerWidth, window.innerHeight) / 700));
  let capK = 1; // heavy rain: more drops on the glass at once
  function spawn(big) {
    if (drops.length >= CAP * capK) return;
    const u = unit(), r = (big ? 6 + rnd() * 8 : 1.8 + rnd() * 3) * u;
    drops.push({ x: rnd() * window.innerWidth, y: rnd() * window.innerHeight * 0.95, r, vy: 0, a: 0, life: 7 + rnd() * 14, slide: false, trail: 0, wob: rnd() * 6.28 });
  }
  function simulate(dt, rate, bigP) {
    const u = unit(), Hc = window.innerHeight;
    // new drops land at `rate` per second (small beads, and big ones with probability bigP)
    let n = rate * dt;
    while (n > 0) { if (rnd() < n) spawn(rnd() < bigP); n -= 1; }
    for (const d of drops) {
      d.life -= dt;
      const fadeOut = rate <= 0.01 ? 2.5 : d.life < 0 ? 0.6 : 0;
      d.a = fadeOut ? Math.max(0, d.a - dt * fadeOut) : Math.min(1, d.a + dt * 9);
      if (!d.slide && d.r > 9 * u && rnd() < dt * 0.9) d.slide = true;
      if (d.slide) {
        const vmax = 30 + 14 * (d.r / u);
        d.vy = Math.min(vmax, d.vy + dt * 260);
        if (rnd() < dt * 2.5) d.vy *= 0.3; // catches on the glass for a moment
        const dy = d.vy * dt;
        d.y += dy; d.x += Math.sin((d.wob += dt * 3)) * 6 * dt;
        d.trail += dy;
        if (d.trail > 22 * u && drops.length < CAP * capK) { // leave a bead behind, losing a little water
          d.trail = 0;
          const br = d.r * (0.22 + rnd() * 0.15);
          drops.push({ x: d.x + (rnd() - 0.5) * 2, y: d.y - d.r * 1.1, r: br, vy: 0, a: d.a, life: 2 + rnd() * 4, slide: false, trail: 0, wob: 0 });
          d.r = Math.sqrt(Math.max(0.5, d.r * d.r - br * br));
        }
        if (d.r < 7.5 * u && rnd() < dt * 1.5) d.slide = false;
      }
    }
    // merge: the bigger drop takes the water (area adds up)
    for (let i = 0; i < drops.length; i++) {
      const p = drops[i];
      if (!p.a) continue;
      for (let j = i + 1; j < drops.length; j++) {
        const q = drops[j];
        if (!q.a) continue;
        const dx = p.x - q.x, dy = p.y - q.y, rr = (p.r + q.r) * 0.85;
        if (dx * dx + dy * dy > rr * rr) continue;
        const [big, sm] = p.r >= q.r ? [p, q] : [q, p];
        big.r = Math.min(17 * u, Math.sqrt(big.r * big.r + sm.r * sm.r));
        big.y = (big.y * big.r + sm.y * sm.r * 0.4) / (big.r + sm.r * 0.4);
        big.life = Math.max(big.life, sm.life);
        sm.a = 0; sm.life = -9;
      }
    }
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      if ((d.a <= 0 && (d.life < 0 || rate <= 0.01)) || d.y - d.r > Hc || d.r < 0.4) drops.splice(i, 1);
    }
  }

  // ---------- frame ----------
  let rainK = 0, dropK = 0, T = still ? 3.7 : 0, sceneAt = -1, cleared = false, lastSnap = -1;
  let source = null, lastL = null, lastKey = '';
  const arr = new Float32Array(200 * 4);
  resize();

  // weather buffers, made the first time they are needed
  let splashBuf = null, snowBuf = null, quadBuf = null, SU = null, NU = null, KU = null;
  // 128x128 tileable value noise, four octaves, made once (fog and clouds)
  let NOISE = null;
  function noiseField() {
    const N = 128, out = new Float32Array(N * N), R = rng(11);
    const grids = [4, 8, 16, 32].map((g) => { const a = new Float32Array(g * g); for (let i = 0; i < a.length; i++) a[i] = R(); return { g, a }; });
    const sm = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0, amp = 0.5, tot = 0;
      for (const { g, a } of grids) {
        const fx = (x / N) * g, fy = (y / N) * g, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
        const at = (i, j) => a[((j % g) * g) + (i % g)];
        const top = lerp(at(x0, y0), at(x0 + 1, y0), tx), bot = lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx);
        v += lerp(top, bot, ty) * amp; tot += amp; amp *= 0.5;
      }
      out[y * N + x] = v / tot;
    }
    return out;
  }
  function noiseAt(u, v) { // bilinear, wrapping
    const N = 128, x = (u - Math.floor(u)) * N, y = (v - Math.floor(v)) * N, x0 = x | 0, y0 = y | 0, x1 = (x0 + 1) & 127, y1 = (y0 + 1) & 127, tx = x - x0, ty = y - y0;
    const a = NOISE[y0 * N + x0], b = NOISE[y0 * N + x1], c = NOISE[y1 * N + x0], d = NOISE[y1 * N + x1];
    return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
  }
  // Fog and drifting clouds: a canvas at 1/8 of the screen's CSS size (about 6,000 pixels on a phone), computed
  // in JS, stretched over the screen by the compositor (smooth, like the haze it is). Under the rain canvas.
  let skyCv = null, skyX = null, skyIm = null, skyShown = false, skyAt = -1, skyKey = '';
  function skyLayer(on, fog, cloud, cspd, high, stage) {
    if (!on) { if (skyShown) { skyCv.style.display = 'none'; skyShown = false; } return; }
    if (!skyCv) {
      NOISE = noiseField();
      skyCv = document.createElement('canvas');
      skyCv.id = 'wxsky'; skyCv.setAttribute('aria-hidden', 'true');
      cv.parentNode.insertBefore(skyCv, cv);
      skyX = skyCv.getContext('2d');
    }
    const w = Math.max(16, Math.ceil(window.innerWidth / 8)), h = Math.max(16, Math.ceil(window.innerHeight / 8));
    // it drifts slowly: 12 updates a second are plenty, and none while nothing about it changes
    const key = [w, h, fog.toFixed(3), cloud.toFixed(3), high.toFixed(3), stage].join();
    if (key === skyKey && (cspd === 0 || T - skyAt < 0.083) && skyShown) return;
    skyKey = key; skyAt = T;
    if (skyCv.width !== w || skyCv.height !== h) { skyCv.width = w; skyCv.height = h; skyIm = skyX.createImageData(w, h); }
    const d = skyIm.data, aspect = w / h, o1 = T * 0.010 * cspd, o2 = T * 0.026 * cspd, o3 = T * 0.003;
    for (let y = 0, i = 0; y < h; y++) {
      const top = (y + 0.5) / h, vy = 1 - top, ys = Math.min(1, top / stage);
      const band = 0.55 + 0.45 * (1 - Math.abs(ys - 0.55) * 1.6);
      const cw = 0.42 * (high + (1 - high) * 0.75 * (1 - smooth(0, 0.42, ys)));
      for (let x = 0; x < w; x++, i += 4) {
        const ux = ((x + 0.5) / w) * aspect;
        const n = noiseAt(ux * 0.45 + o1, vy * 0.45) * 0.62 + noiseAt(ux * 1.1 + o2, vy * 1.1 + o3) * 0.38;
        const fa = fog * (0.16 + 0.5 * smooth(0.3, 0.85, n)) * band;
        const ca = cloud * smooth(0.42, 0.9, n) * cw;
        const al = fa + ca - fa * ca;
        if (al < 0.002) { d[i + 3] = 0; continue; }
        d[i] = ((0.60 * fa + 0.34 * ca) / al) * 255; d[i + 1] = ((0.56 * fa + 0.28 * ca) / al) * 255; d[i + 2] = ((0.72 * fa + 0.46 * ca) / al) * 255;
        d[i + 3] = Math.min(1, al) * 255;
      }
    }
    skyX.putImageData(skyIm, 0, 0);
    if (!skyShown) { skyCv.style.display = 'block'; skyShown = true; }
  }

  const NSPLASH = 70, NFLAKE = 900;
  function ensure(kind) {
    if (kind === 'splash' && splashP === null) {
      splashP = lazy(SPLASH_VS, SPLASH_FS);
      if (splashP) {
        const a = new Float32Array(NSPLASH * 2), R = rng(31);
        for (let i = 0; i < NSPLASH; i++) { a[i * 2] = i; a[i * 2 + 1] = R(); }
        splashBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, splashBuf); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
        SU = { s: gl.getAttribLocation(splashP, 's') };
        for (const u of ['t', 'amt', 'S', 'stage']) SU[u] = gl.getUniformLocation(splashP, u);
      }
    }
    if (kind === 'snow' && snowP === null) {
      snowP = lazy(SNOW_VS, SNOW_FS);
      if (snowP) {
        const a = new Float32Array(NFLAKE * 4), R = rng(47);
        for (let i = 0; i < NFLAKE; i++) a.set([R(), R(), Math.pow(R(), 1.5), R()], i * 4);
        snowBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, snowBuf); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
        NU = { a: gl.getAttribLocation(snowP, 'a') };
        for (const u of ['t', 'dens', 'slant', 'S']) NU[u] = gl.getUniformLocation(snowP, u);
      }
    }
    if (kind === 'sky' && skyP === null) {
      skyP = lazy(SKY_VS, SKY_FS);
      if (skyP) {
        quadBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        KU = { q: gl.getAttribLocation(skyP, 'q') };
        for (const u of ['aspect', 'stage', 'flash', 'fpos']) KU[u] = gl.getUniformLocation(skyP, u);
      }
    }
  }

  // lightning: one soft pulse (and a weaker shoulder while it is still fading, never back to dark in between),
  // at most one every 6 s; the thunder follows after the light (08-audio.js), never under reduced motion
  const flash = { next: 0, at: -99, x: 0.5, y: 0.2, amp: 1, count: 0 };
  const frnd = rng(5);
  function flashLevel(storm) {
    if (still || storm <= 0.01) { flash.next = 0; return 0; }
    if (!flash.next) flash.next = T + (window.__vcTest ? 1.2 : 2 + frnd() * 5);
    if (T >= flash.next) {
      flash.at = T; flash.x = 0.15 + frnd() * 0.7; flash.y = 0.05 + frnd() * 0.25; flash.amp = 0.65 + frnd() * 0.35;
      flash.next = T + 6 + frnd() * 10; flash.count++;
      if (onFlash) onFlash(flash.amp * storm, 1.4 + frnd() * 3.2);
    }
    const t = T - flash.at;
    if (t < 0 || t > 2) return 0;
    const pulse = (t0, a) => { const u = t - t0; return u < 0 ? 0 : u < 0.09 ? a * (u / 0.09) : a * Math.exp(-(u - 0.09) / 0.32); };
    return Math.min(1, pulse(0, 1) + pulse(0.2, 0.45)) * flash.amp * storm;
  }

  // gusts: the slant breathes, slow, never a jump
  const gustAt = (t) => 0.55 * Math.sin(t * 0.63) + 0.3 * Math.sin(t * 1.71 + 1.3) + 0.15 * Math.sin(t * 3.1 + 0.4);

  // k: { alt (m), inside (bool), descending (bool), changed (scene redrawn this frame), stage (picture height / screen height) }
  // L: the weather's look (04-weather.js); Weather.TODAY = the page as it always was
  function frame(dt, k, src, L) {
    L = L || Weather.TODAY;
    source = src;
    if (!still) T += dt;
    // tools/weather_check.py: a fixed moment, no drops, so two renders of one state are the same picture
    const freeze = window.__vcFxFreeze;
    if (freeze != null) { T = freeze; drops.length = 0; }
    // targets: dense rain and many drops up in the cloud and while coming down, light on the street
    const lift = clamp((Math.log10(k.alt + 1) - Math.log10(3)) / (Math.log10(301) - Math.log10(3)), 0, 1);
    const rT = k.inside ? 0 : (0.3 + 0.7 * lift) * L.rain;
    const dT = k.inside || still ? 0 : (k.descending ? 1 : 0.22 + 0.68 * lift) * L.drops;
    if (still) { rainK = rT * 0.6; dropK = 0; } // reduced motion: a calmer, still rain, no drops
    else if (freeze != null) { rainK = rT; dropK = dT; }
    else {
      rainK += (rT - rainK) * Math.min(1, dt * (k.inside ? 4 : 1.5));
      dropK += (dT - dropK) * Math.min(1, dt * (k.inside ? 4 : 1.2));
    }
    capK = L.drops > 1 ? 1.4 : 1;
    if (!still && freeze == null) simulate(dt, k.inside ? 0 : dropK * (small ? 3.2 : 5.5), L.dropBig);
    const out = k.inside ? 0 : 1;
    const street = 1 - smooth(4, 40, k.alt); // 1 at street level
    const splash = L.splash * street * out * (still ? 0 : 1);
    const snow = L.snow * out, fog = L.fog * out, cloud = L.cloud * out;
    const fl = flashLevel(L.storm * out);
    const haze = fog > 0.005 || cloud > 0.005, sky = fl > 0.002;
    const stage = k.stage || 1;

    if (still) {
      // redraw only when something under or in it changed
      const key = [W, H, rainK.toFixed(3), snow.toFixed(3), fog.toFixed(3), cloud.toFixed(3), stage, lift.toFixed(2)].join();
      if (L === lastL && key === lastKey && !k.changed) return;
      lastL = L; lastKey = key; draws++;
    }
    skyLayer(haze, fog, cloud, still ? 0 : L.cloudSpeed, smooth(40, 250, k.alt), stage);
    if (rainK < 0.01 && !drops.length && !splash && snow < 0.005 && !sky) {
      if (!cleared) { gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); cleared = true; }
      return;
    }
    cleared = false;
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // lightning: behind the rain
    if (sky) {
      ensure('sky');
      if (skyP) {
        gl.useProgram(skyP);
        gl.uniform1f(KU.aspect, W / H); gl.uniform1f(KU.stage, stage);
        gl.uniform1f(KU.flash, fl); gl.uniform2f(KU.fpos, flash.x, flash.y);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.enableVertexAttribArray(KU.q); gl.vertexAttribPointer(KU.q, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disableVertexAttribArray(KU.q);
      }
    }

    // rain
    if (rainK > 0.01) {
      const slant = L.gust ? L.slant * (1 + L.gust * 0.45 * gustAt(T)) : L.slant;
      gl.useProgram(rainP);
      gl.uniform1f(RU.t, T); gl.uniform1f(RU.dens, rainK); gl.uniform1f(RU.aspect, W / H); gl.uniform1f(RU.slant, slant);
      gl.uniform1f(RU.speedK, L.rainSpeed); gl.uniform1f(RU.lenK, L.rainLen); gl.uniform1f(RU.brightK, L.rainBright);
      gl.bindBuffer(gl.ARRAY_BUFFER, rainBuf); gl.enableVertexAttribArray(RA.a); gl.vertexAttribPointer(RA.a, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, eBuf); gl.enableVertexAttribArray(RA.e); gl.vertexAttribPointer(RA.e, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, (rainK > 1 ? NALL : NSTREAK) * 2);
      gl.disableVertexAttribArray(RA.a); gl.disableVertexAttribArray(RA.e);
    }

    // splashes on the street
    if (splash > 0.01) {
      ensure('splash');
      if (splashP) {
        gl.useProgram(splashP);
        gl.uniform1f(SU.t, T); gl.uniform1f(SU.amt, splash); gl.uniform1f(SU.S, S); gl.uniform1f(SU.stage, stage);
        gl.bindBuffer(gl.ARRAY_BUFFER, splashBuf); gl.enableVertexAttribArray(SU.s); gl.vertexAttribPointer(SU.s, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.POINTS, 0, NSPLASH);
        gl.disableVertexAttribArray(SU.s);
      }
    }

    // snow
    if (snow > 0.005) {
      ensure('snow');
      if (snowP) {
        gl.useProgram(snowP);
        gl.uniform1f(NU.t, T); gl.uniform1f(NU.dens, snow * (still ? 0.6 : 1)); gl.uniform1f(NU.slant, L.slant * 2.2); gl.uniform1f(NU.S, S);
        gl.bindBuffer(gl.ARRAY_BUFFER, snowBuf); gl.enableVertexAttribArray(NU.a); gl.vertexAttribPointer(NU.a, 4, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.POINTS, 0, NFLAKE);
        gl.disableVertexAttribArray(NU.a);
      }
    }

    // drops
    if (drops.length) {
      // refresh the copy of the frame behind the glass when it changed, at most ~30 times a second
      if (source && (k.changed || sceneAt < 0) && T - lastSnap > 0.033) {
        try {
          sctx.drawImage(source, 0, 0, snap.width, snap.height);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snap);
          sceneAt = T; lastSnap = T;
        } catch (e) { /* tainted or not ready */ }
      }
      let n = 0;
      for (const d of drops) {
        if (n >= 200 || d.a <= 0.01) continue;
        const r = Math.min(d.r * S, maxPoint / 2 - 2);
        arr[n * 4] = d.x * S; arr[n * 4 + 1] = d.y * S; arr[n * 4 + 2] = r; arr[n * 4 + 3] = d.a * 0.92;
        n++;
      }
      if (n) {
        gl.useProgram(dropP);
        gl.uniform2f(DU.res, W, H);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(DU.scene, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, dropBuf); gl.bufferData(gl.ARRAY_BUFFER, arr.subarray(0, n * 4), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(DA); gl.vertexAttribPointer(DA, 4, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.POINTS, 0, n);
        gl.disableVertexAttribArray(DA);
      }
    }
    lastFlash = fl;
  }
  let lastFlash = 0, draws = 0;

  document.documentElement.classList.add('fx-on');
  return {
    on: true,
    frame,
    info: () => ({
      on: true, still, rain: +rainK.toFixed(3), drops: drops.length, dropK: +dropK.toFixed(3), cap: CAP, w: W, h: H, snap: [snap.width, snap.height],
      flash: +lastFlash.toFixed(3), flashes: flash.count, draws,
    }),
  };
}

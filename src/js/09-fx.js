// ============================================================================
// Weather in front of the footage (footage player only): a WebGL canvas over
// #city with
//   rain   thin diagonal streaks in three depths, a bright head fading into a
//          tail (reads as motion blur), dense in the cloud, light on the street
//   drops  water on the "camera glass": drops land, sit, grow, slide down when
//          heavy, leave a trail of small beads and merge when they touch; each
//          one refracts (and flips, like a real lens drop) a low-res copy of the
//          frame behind it
// Hidden inside buildings. Off with ?fx=off, under prefers-reduced-motion, and
// without WebGL. Phones get fewer drops and a lower-resolution layer.
// bootFilm() calls makeWeather() once; the 3D city never creates this context.
// ============================================================================
function makeWeather() {
  const OFF = { on: false, frame() {}, info: () => ({ on: false }) };
  let Q = null;
  try { Q = new URLSearchParams(location.search); } catch (e) { /* old browser */ }
  if ((Q && Q.get('fx') === 'off') || reduceMotion) return OFF;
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
    uniform float t, dens, aspect, slant; varying float va;
    void main() {
      float d = a.z;
      float speed = mix(0.55, 1.6, d);          // screen heights per second
      float len = mix(0.018, 0.075, d * d);      // streak length, in screen heights
      float y = fract(a.y + t * speed) * 1.2 - 0.1;
      float x = fract(a.x + y * slant / aspect) * 1.1 - 0.05;
      y -= e * len; x -= e * len * slant / aspect;
      va = (1.0 - e) * mix(0.10, 0.42, d) * step(a.w, dens);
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

  let rainP, dropP;
  try { rainP = prog(RAIN_VS, RAIN_FS); dropP = prog(DROP_VS, DROP_FS); } catch (e) { console.warn('[fx]', e.message || e); return OFF; }

  const NSTREAK = 520;
  const rainBuf = gl.createBuffer(), eBuf = gl.createBuffer();
  {
    const a = new Float32Array(NSTREAK * 8), e = new Float32Array(NSTREAK * 2);
    for (let i = 0; i < NSTREAK; i++) {
      const sx = rnd(), sy = rnd(), dep = Math.pow(rnd(), 1.7), k = rnd();
      a.set([sx, sy, dep, k, sx, sy, dep, k], i * 8);
      e[i * 2] = 0; e[i * 2 + 1] = 1;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, rainBuf); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, eBuf); gl.bufferData(gl.ARRAY_BUFFER, e, gl.STATIC_DRAW);
  }
  const RU = { t: gl.getUniformLocation(rainP, 't'), dens: gl.getUniformLocation(rainP, 'dens'), aspect: gl.getUniformLocation(rainP, 'aspect'), slant: gl.getUniformLocation(rainP, 'slant') };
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
  function spawn(big) {
    if (drops.length >= CAP) return;
    const u = unit(), r = (big ? 6 + rnd() * 8 : 1.8 + rnd() * 3) * u;
    drops.push({ x: rnd() * window.innerWidth, y: rnd() * window.innerHeight * 0.95, r, vy: 0, a: 0, life: 7 + rnd() * 14, slide: false, trail: 0, wob: rnd() * 6.28 });
  }
  function simulate(dt, rate) {
    const u = unit(), Hc = window.innerHeight;
    // new drops land at `rate` per second (mostly small beads, some big ones)
    let n = rate * dt;
    while (n > 0) { if (rnd() < n) spawn(rnd() < 0.5); n -= 1; }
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
        if (d.trail > 22 * u && drops.length < CAP) { // leave a bead behind, losing a little water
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
  let rainK = 0, dropK = 0, T = 0, sceneAt = -1, cleared = false, lastSnap = -1;
  let source = null;
  const arr = new Float32Array(200 * 4);
  resize();

  // k: { alt (m), inside (bool), descending (bool), changed (scene redrawn this frame) }
  function frame(dt, k, src) {
    source = src;
    T += dt;
    // targets: dense rain and many drops up in the cloud and while coming down, light on the street
    const lift = clamp((Math.log10(k.alt + 1) - Math.log10(3)) / (Math.log10(301) - Math.log10(3)), 0, 1);
    const rT = k.inside ? 0 : 0.3 + 0.7 * lift;
    const dT = k.inside ? 0 : k.descending ? 1 : 0.22 + 0.68 * lift;
    rainK += (rT - rainK) * Math.min(1, dt * (k.inside ? 4 : 1.5));
    dropK += (dT - dropK) * Math.min(1, dt * (k.inside ? 4 : 1.2));
    simulate(dt, k.inside ? 0 : dropK * (small ? 3.2 : 5.5));

    if (rainK < 0.01 && !drops.length) {
      if (!cleared) { gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); cleared = true; }
      return;
    }
    cleared = false;
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // rain
    if (rainK > 0.01) {
      gl.useProgram(rainP);
      gl.uniform1f(RU.t, T); gl.uniform1f(RU.dens, rainK); gl.uniform1f(RU.aspect, W / H); gl.uniform1f(RU.slant, 0.16);
      gl.bindBuffer(gl.ARRAY_BUFFER, rainBuf); gl.enableVertexAttribArray(RA.a); gl.vertexAttribPointer(RA.a, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, eBuf); gl.enableVertexAttribArray(RA.e); gl.vertexAttribPointer(RA.e, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, NSTREAK * 2);
      gl.disableVertexAttribArray(RA.a); gl.disableVertexAttribArray(RA.e);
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
  }

  document.documentElement.classList.add('fx-on');
  return {
    on: true,
    frame,
    info: () => ({ on: true, rain: +rainK.toFixed(3), drops: drops.length, dropK: +dropK.toFixed(3), cap: CAP, w: W, h: H, snap: [snap.width, snap.height] }),
  };
}

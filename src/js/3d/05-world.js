// ============================================================================
// The city: sky, streets, instanced towers, landmarks, arcologies, signs,
// screens, holograms, lights, trains and weather. Units are metres.
// Bulevardul Vibe runs north (-z) along x = 0.
// ============================================================================
const HAZE_AVG = new THREE.Color(0.18, 0.07, 0.25);

function buildWorld(scene, U) {
  const W = { spinners: [], cranes: [], trams: [], trains: [], flicker: [], smog: [], boards: [], doors: {}, hits: [], decor: 0 };
  const R = rng(20261014);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3();
  const _s = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
  const haze = (o) => Object.assign({ uHazeLo: U.uHazeLo, uHazeHi: U.uHazeHi, uHazeN: U.uHazeN, uFogD: U.uFogD }, o);
  let suppress = false; // set while a city block sits under an arcology: random draws still happen, boxes don't

  // ---------- collectors, flushed into a few instanced draw calls at the end ----------
  const IB = { mats: [], info: [], tint: [] };
  function box(cx, y0, cz, w, h, d, kind, lit, tint, rotY, seed) {
    const sd = seed == null ? R() : seed;
    if (suppress) return;
    _q.setFromAxisAngle(_y, rotY || 0); _p.set(cx, y0, cz); _s.set(w, h, d);
    IB.mats.push(_m.compose(_p, _q, _s).clone());
    IB.info.push(sd, kind, lit || 0, y0 < 0.5 ? 1 : 0);
    if (tint) { _c.set(tint); IB.tint.push(_c.r, _c.g, _c.b); } else IB.tint.push(0, 0, 0);
  }
  function boxX(x0, x1, y0, y1, z0, z1, kind, lit, tint, seed) {
    box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, kind, lit, tint, 0, seed);
  }
  const TB = { mats: [], col: [] };
  function tube(ax, ay, az, bx, by, bz, color, t = 0.34) {
    if (suppress) return;
    _q.identity(); _p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    _s.set(Math.abs(bx - ax) + t, Math.abs(by - ay) + t, Math.abs(bz - az) + t);
    TB.mats.push(_m.compose(_p, _q, _s).clone());
    _c.set(color); TB.col.push(_c.r, _c.g, _c.b);
  }
  function edges(x0, x1, y0, y1, z0, z1, color, o = 0.18) {
    x0 -= o; x1 += o; z0 -= o; z1 += o;
    for (const x of [x0, x1]) for (const z of [z0, z1]) tube(x, y0, z, x, y1, z, color);
    tube(x0, y1, z0, x1, y1, z0, color); tube(x0, y1, z1, x1, y1, z1, color);
    tube(x0, y1, z0, x0, y1, z1, color); tube(x1, y1, z0, x1, y1, z1, color);
  }
  const GL = { pos: [], col: [], size: [], blink: [] };
  function glow(x, y, z, color, size, hz = 0, phase = 0) {
    if (suppress) return;
    GL.pos.push(x, y, z); _c.set(color); GL.col.push(_c.r, _c.g, _c.b); GL.size.push(size); GL.blink.push(hz, phase);
  }
  const ST = { o: [], col: [], dims: [] };
  function streak(x, z, color, w, len, gain = 1) {
    ST.o.push(x, z, 0); _c.set(color); ST.col.push(_c.r * gain, _c.g * gain, _c.b * gain); ST.dims.push(w, len);
  }

  // ---------- materials ----------
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x0a0812 });
  const steelMat = new THREE.MeshBasicMaterial({ color: 0x6b5414 });
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uScale: U.uScale, uFogD: U.uFogD },
    vertexShader: GLOW_VS, fragmentShader: GLOW_FS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  function signMat(tex, gain = 1) {
    return new THREE.ShaderMaterial({
      uniforms: haze({ map: { value: tex }, uGain: { value: gain } }),
      vertexShader: SIGN_VS, fragmentShader: SIGN_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
  }
  function sign(tex, w, h, x, y, z, rotY, opts = {}) {
    const mat = signMat(tex, opts.gain || 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z); m.rotation.y = rotY || 0; m.renderOrder = 2;
    scene.add(m);
    if (opts.flicker) W.flicker.push({ mat, next: 2 + Math.random() * 6, state: false });
    if (opts.backing) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, h + 0.5, 0.3), darkMat);
      b.position.set(x, y, z); b.rotation.y = rotY || 0; b.translateZ(-0.2);
      scene.add(b);
    }
    return m;
  }
  function localGlows(list) {
    const g = new THREE.BufferGeometry();
    const pos = [], col = [], size = [], blink = [];
    for (const [x, y, z, color, s, hz, ph] of list) {
      pos.push(x, y, z); _c.set(color); col.push(_c.r, _c.g, _c.b); size.push(s); blink.push(hz || 0, ph || 0);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
    g.setAttribute('aBlink', new THREE.Float32BufferAttribute(blink, 2));
    const pts = new THREE.Points(g, glowMat); pts.frustumCulled = false; pts.renderOrder = 4;
    return pts;
  }
  function beamMat(color, opacity) {
    return new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uFogD: U.uFogD },
      vertexShader: BEAM_VS, fragmentShader: BEAM_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
  }
  function beam(x, y, z, color, opacity = 0.5) {
    const geo = new THREE.CylinderGeometry(7, 2.2, 700, 24, 1, true); geo.translate(0, 350, 0);
    const m = new THREE.Mesh(geo, beamMat(color, opacity)); m.position.set(x, y, z); m.renderOrder = 3; m.frustumCulled = false;
    scene.add(m);
  }
  function holoMat(tex, color, o = {}) {
    return new THREE.ShaderMaterial({
      uniforms: haze({
        map: { value: tex }, uColor: { value: new THREE.Color(color) }, uTime: U.uTime, uGain: { value: o.gain || 1 },
        uRepeat: { value: new THREE.Vector2(o.rx || 1, 1) }, uScroll: { value: new THREE.Vector2(o.sx || 0, 0) },
      }),
      vertexShader: SIGN_VS, fragmentShader: HOLO_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    });
  }
  // A scrolling ticker band wrapped around a tower.
  function tickerRing(x, y, z, r, h, tex, color, speed, o = {}) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 72, 1, true), holoMat(tex, color, { rx: o.rx || 3, sx: o.sx || 0.01 }));
    m.position.set(x, y, z); m.renderOrder = 3; scene.add(m);
    W.spinners.push({ o: m, speed });
  }
  // A two-sided hologram card, projected from the roof below it.
  function holoCard(x, y, z, w, h, tex, color, speed, o = {}) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = o.rotY || 0;
    const mat = holoMat(tex, color, { gain: o.gain || 1 });
    const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); back.rotation.y = Math.PI;
    front.renderOrder = back.renderOrder = 3;
    g.add(front, back); scene.add(g);
    if (o.roof != null) {
      const ph = y - h / 2 - o.roof;
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.45, 0.8, ph, 20, 1, true), beamMat(color, 0.32));
      cone.position.set(x, o.roof + ph / 2, z); cone.renderOrder = 3; scene.add(cone);
    }
    W.spinners.push({ o: g, speed, bob: y });
  }
  function makeDoor(place) {
    const d = place.door, w = d.w, h = d.h, col = new THREE.Color(place.color);
    const g = new THREE.Group();
    g.position.set(d.x + d.nx * 0.08, 0, d.z + d.nz * 0.08);
    g.rotation.y = Math.atan2(d.nx, d.nz);
    const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMat(doorGlowTex(place.color), 0.95));
    glowPlane.position.set(0, h / 2, 0.02); glowPlane.renderOrder = 2; g.add(glowPlane);
    const panelMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(0.14) });
    const stripMat = new THREE.MeshBasicMaterial({ color: col });
    const mkPanel = (sx) => {
      const pnl = new THREE.Mesh(new THREE.BoxGeometry(w / 2, h, 0.12), panelMat);
      pnl.position.set(sx * w / 4, h / 2, 0.14);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.16), stripMat);
      strip.position.set(-sx * (w / 4 - 0.05), 0, 0);
      pnl.add(strip); g.add(pnl); return pnl;
    };
    const pl = mkPanel(-1), pr = mkPanel(1);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.22, 0.22), stripMat);
    frame.position.set(0, h + 0.11, 0.16); g.add(frame);
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.22, h, 0.22), stripMat);
      side.position.set(sx * (w / 2 + 0.19), h / 2, 0.16); g.add(side);
    }
    scene.add(g);
    W.doors[place.id] = { pl, pr, w };
  }
  W.setDoor = (id, k) => {
    const D = W.doors[id]; if (!D) return;
    D.pl.position.x = -D.w / 4 - k * D.w * 0.47;
    D.pr.position.x = D.w / 4 + k * D.w * 0.47;
  };

  // ---------- sky + ground ----------
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), new THREE.ShaderMaterial({
    uniforms: haze({ uTime: U.uTime, uMoonDir: { value: new THREE.Vector3(0.08, 0.4, -1).normalize() } }),
    vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false,
    extensions: { derivatives: true },
  }));
  sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky); W.sky = sky;

  const spots = [
    [-24, -45, 14, 0.34, PLACE.devpops.color], [19, -45, 16, 0.22, '#ff9f1c'], [20, -135, 16, 0.34, PLACE.agilestate.color],
    [-21, -225, 15, 0.34, PLACE.knights.color], [22, -315, 15, 0.3, PLACE.sergiu.color], [-17, -405, 12, 0.26, PLACE.lot.color],
    [-15, 203, 7, 0.45, '#ffd6ec'], [0, 270, 13, 0.16, '#33f0ff'],
  ];
  const groundMat = new THREE.ShaderMaterial({
    uniforms: haze({
      uTime: U.uTime, uStreet: U.uStreet, uAerial: U.uAerial,
      uSpots: { value: spots.map((s) => new THREE.Vector4(s[0], s[1], s[2], s[3])) },
      uSpotCols: { value: spots.map((s) => new THREE.Color(s[4])) },
    }),
    vertexShader: GROUND_VS, fragmentShader: GROUND_FS, extensions: { derivatives: true },
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000).rotateX(-Math.PI / 2), groundMat);
  ground.position.set(0, 0, -600); scene.add(ground);

  // ---------- landmarks ----------
  buildLandmarks();

  // ---------- background city ----------
  const P = 90;
  const hw = (i) => (i === 0 ? 18 : 10);
  const FEAT = { '-1,-1': 1, '0,-1': 2, '0,-2': 1, '-1,-3': 1, '0,-4': 1, '-1,-5': 1 };
  const fronts = [];
  const RN = rng(4242);
  const neonCols = ['#ff2a6d', '#33f0ff', '#f3e600', '#b14cff', '#ff9f1c', '#4dffb8'];
  const megaOver = (cx, cz) => MEGAS.some((m) => Math.abs(cx - m.x) < m.w / 2 + 50 && Math.abs(cz - m.z) < m.d / 2 + 50);
  function heightAt(x, z) {
    let h = 16 + R() * 36;
    const dt = Math.min(Math.hypot(x + 260, z + 640), Math.hypot(x - 300, z + 780), Math.hypot(x + 20, z + 1080), Math.hypot(x - 420, z + 260));
    const k = Math.max(0, 1 - dt / 360);
    h += k * k * (80 + R() * 190);
    if (Math.abs(x) < 120 && z < 110) h = Math.max(h, 30 + R() * 55);
    if (z > 110 && Math.abs(x) < 300) h = Math.min(h, 14 + R() * 18);
    if (z > 400) h *= 0.75;
    return h;
  }
  function cityNeon(cx, cz, w, d, h) {
    if (suppress) return;
    if (h > 46 && RN() < 0.16) {
      const sx = RN() < 0.5 ? -1 : 1, sz = RN() < 0.5 ? -1 : 1, c = neonCols[Math.floor(RN() * neonCols.length)];
      tube(cx + sx * (w / 2 + 0.25), 4, cz + sz * (d / 2 + 0.25), cx + sx * (w / 2 + 0.25), h - 1, cz + sz * (d / 2 + 0.25), c, 0.5);
    }
    if (RN() < 0.09 && w > 12 && d > 12) {
      const c = neonCols[Math.floor(RN() * neonCols.length)], y = h + 0.4, ix = w / 2 - 2.5, iz = d / 2 - 2.5;
      tube(cx - ix, y, cz - iz, cx + ix, y, cz - iz, c, 0.45); tube(cx - ix, y, cz + iz, cx + ix, y, cz + iz, c, 0.45);
      tube(cx - ix, y, cz - iz, cx - ix, y, cz + iz, c, 0.45); tube(cx + ix, y, cz - iz, cx + ix, y, cz + iz, c, 0.45);
    }
  }
  function tower(cx, cz, w, d, h, fronting) {
    const seed = R(), lit = 0.24 + R() * 0.4;
    if (h > 64 && w > 16 && d > 16 && R() < 0.85) {
      const h1 = h * (0.32 + R() * 0.28);
      box(cx, 0, cz, w, h1, d, 0, lit, null, 0, seed);
      const s2 = 0.66 + R() * 0.2, h2 = h1 + (h - h1) * (0.55 + R() * 0.45);
      const ox = fronting ? fronting * w * (1 - s2) * 0.5 : 0;
      box(cx + ox, h1, cz, w * s2, h2 - h1, d * s2, 0, lit, null, 0, seed + 0.31);
      let top = h2;
      if (h2 < h - 4) { const s3 = s2 * (0.55 + R() * 0.25); box(cx + ox, h2, cz, w * s3, h - h2, d * s3, 0, lit, null, 0, seed + 0.63); top = h; }
      if (top > 140 && R() < 0.55) {
        const sh = 12 + R() * 30;
        box(cx + ox, top, cz, 1.4, sh, 1.4, 1, 0, null, 0, seed);
        glow(cx + ox, top + sh + 0.8, cz, '#ff3030', 2.8, 0.8 + R() * 0.4, R());
      } else if (top > 100) {
        glow(cx + ox - w * s2 * 0.3, top + 0.8, cz - d * s2 * 0.3, '#ff2a2a', 2.3, 0.9, R());
        glow(cx + ox + w * s2 * 0.3, top + 0.8, cz + d * s2 * 0.3, '#ff2a2a', 2.3, 0.9, R());
      }
      cityNeon(cx + ox, cz, w * s2, d * s2, h2);
      return h1;
    }
    box(cx, 0, cz, w, h, d, 0, lit, null, 0, seed);
    const k = R() < 0.75 ? 1 + Math.floor(R() * 3) : 0;
    for (let q = 0; q < k; q++) {
      const bw = 2 + R() * 5, bd = 2 + R() * 5, bh = 1.5 + R() * 4;
      box(cx + (R() - 0.5) * (w - bw) * 0.8, h, cz + (R() - 0.5) * (d - bd) * 0.8, bw, bh, bd, 1, 0, null, 0, R());
    }
    cityNeon(cx, cz, w, d, h);
    return h;
  }
  function fillLots(x0, x1, z0, z1) {
    const bw = x1 - x0, bd = z1 - z0;
    const nx = bw > 46 && R() < 0.55 ? 2 : 1;
    const nz = R() < 0.3 ? 1 : (R() < 0.65 ? 2 : 3);
    const aveSide = x1 === -18 ? -1 : (x0 === 18 ? 1 : 0);
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      let lx0 = x0 + (bw * a) / nx, lx1 = x0 + (bw * (a + 1)) / nx;
      let lz0 = z0 + (bd * b) / nz, lz1 = z0 + (bd * (b + 1)) / nz;
      const gap = 1.2 + R() * 2.5;
      if (a > 0) lx0 += gap / 2; if (a < nx - 1) lx1 -= gap / 2;
      if (b > 0) lz0 += gap / 2; if (b < nz - 1) lz1 -= gap / 2;
      const fronting = aveSide === -1 && a === nx - 1 ? -1 : (aveSide === 1 && a === 0 ? 1 : 0);
      const sb = R() < 0.5 ? 0 : R() * 3;
      if (fronting !== -1) lx1 -= sb;
      if (fronting !== 1) lx0 += sb;
      lz0 += sb * 0.5; lz1 -= sb * 0.5;
      if (lx1 - lx0 < 8 || lz1 - lz0 < 8) continue;
      const h = heightAt((lx0 + lx1) / 2, (lz0 + lz1) / 2);
      const base = tower((lx0 + lx1) / 2, (lz0 + lz1) / 2, lx1 - lx0, lz1 - lz0, h, fronting);
      if (fronting && !suppress) fronts.push({ side: fronting, z0: lz0, z1: lz1, h: base });
    }
  }
  for (let i = -15; i <= 14; i++) {
    for (let j = -21; j <= 9; j++) {
      const x0 = i * P + hw(i), x1 = (i + 1) * P - hw(i + 1);
      const z0 = j * P + 10, z1 = (j + 1) * P - 10;
      if ((i === -1 || i === 0) && (j === 2 || j === 3)) continue; // the plaza
      const f = FEAT[i + ',' + j];
      if (f === 1) continue;
      suppress = megaOver((x0 + x1) / 2, (z0 + z1) / 2);
      if (f === 2) fillLots(38, x1, z0, z1);
      else fillLots(x0, x1, z0, z1);
      suppress = false;
    }
  }

  // ---------- arcologies on the skyline ----------
  MEGAS.forEach((m, k) => {
    const t1 = m.h * 0.42, t2 = m.h * 0.78;
    const tiers = [[m.w / 2, m.d / 2, 0, t1], [m.w * 0.39, m.d * 0.39, t1, t2], [m.w * 0.25, m.d * 0.25, t2, m.h]];
    tiers.forEach(([hx, hz, y0, y1], i) => {
      boxX(m.x - hx, m.x + hx, y0, y1, m.z - hz, m.z + hz, 7, 0.5 + i * 0.06, m.c, 0.8 + k * 0.013 + i * 0.003);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) tube(m.x + sx * (hx + 0.5), y0, m.z + sz * (hz + 0.5), m.x + sx * (hx + 0.5), y1, m.z + sz * (hz + 0.5), m.c, 1.3);
    });
    boxX(m.x - 2, m.x + 2, m.h, m.h + 90, m.z - 2, m.z + 2, 1, 0, null, 0.86);
    glow(m.x, m.h + 92, m.z, '#ff3030', 7, 0.6, k * 0.37);
    const sw = Math.min(m.w * 0.42, 86), sh = sw * 1.5, sy = (t1 + t2) / 2;
    const B = billboard(ADS, k * 2 + 1, 512, 768);
    sign(B.tex, sw, sh, m.x, sy, m.z + m.d * 0.39 + 0.8, 0, { gain: 1.15 });
    W.boards.push({ B, next: 3 + k * 1.9, off: 0 });
  });

  // ---------- Bulevardul Vibe frontage: neon strips, blade signs, street screens ----------
  const stripCols = ['#ff2a6d', '#33f0ff', '#f3e600', '#b14cff', '#ff3cac'];
  for (const f of fronts) {
    if (f.h > 24 && R() < 0.28) {
      const x = f.side * 17.75, c = stripCols[Math.floor(R() * stripCols.length)];
      tube(x, 4.5, f.z1 - 0.3, x, f.h - 0.5, f.z1 - 0.3, c, 0.3);
    }
  }
  for (const dsc of DECOR) {
    const f = fronts.find((q) => q.side === dsc.side && dsc.z > q.z0 + 3 && dsc.z < q.z1 - 3 && q.h > 23);
    if (!f) continue;
    const x = dsc.side * (18 - 1.85);
    sign(bladeTex({ text: dsc.text, jp: dsc.jp, color: dsc.color, cross: dsc.cross }), 3.2, 16, x, 14.5, dsc.z + 0.2, 0,
      { backing: true, flicker: dsc.text === 'HOTEL' || dsc.text === 'BAR' });
    streak(x, dsc.z + 1, dsc.color, 2.4, 26, 0.75);
    W.decor++;
  }
  {
    const RB = rng(31);
    const nearPlace = (side, zc) => STREET_PLACES.some((p) => p.side === side && Math.abs((p.door ? p.door.z : p.label.z) - zc) < 44);
    const nearDecor = (side, zc) => DECOR.some((d) => d.side === side && Math.abs(d.z - zc) < 16);
    const chosen = [];
    fronts.filter((f) => f.h >= 34 && f.z1 - f.z0 >= 14)
      .map((f) => ({ side: f.side, zc: (f.z0 + f.z1) / 2, h: f.h }))
      .filter((c) => c.zc < 320 && c.zc > -900 && !nearPlace(c.side, c.zc) && !nearDecor(c.side, c.zc))
      .sort((a, b) => b.zc - a.zc)
      .forEach((c) => { if (chosen.length < 12 && !chosen.some((o) => o.side === c.side && Math.abs(o.zc - c.zc) < 55)) chosen.push(c); });
    chosen.forEach((c, i) => {
      const y = Math.min(c.h - 9, 23.5);
      box(c.side * 17.82, y - 7.05, c.zc, 0.4, 14.1, 9.6, 1, 0, null, 0, 0.5);
      const B = billboard(ADS, i);
      sign(B.tex, 9, 13.5, c.side * 17.55, y, c.zc, c.side < 0 ? Math.PI / 2 : -Math.PI / 2);
      W.boards.push({ B, next: 1.5 + RB() * 6, off: 0 });
      streak(c.side * 17.4, c.zc, ADS[i % ADS.length].color, 6, 26, 0.55);
    });
  }

  // ---------- street furniture ----------
  for (let z = 330; z >= -1500; z -= 30) {
    for (const s of [-1, 1]) {
      box(s * 16.5, 0, z, 0.26, 9.2, 0.26, 1, 0, null, 0, 0.5);
      box(s * 15.3, 8.95, z, 2.4, 0.18, 0.2, 1, 0, null, 0, 0.5);
      glow(s * 14.3, 8.75, z, '#ffb35c', 2.4);
      streak(s * 14.3, z, '#ff9a5c', 2.2, 32, 0.95);
    }
  }
  {
    const pts = [];
    for (const x of [-6, 6]) pts.push(x, 6.3, 600, x, 6.3, -1500);
    for (let z = 330; z >= -1500; z -= 30) pts.push(-16.5, 6.75, z, 16.5, 6.75, z);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x3e3052 }));
    lines.frustumCulled = false; scene.add(lines);
  }
  boxX(-18, -12, 0, 3.6, 194, 198, 1, 0, null, 0.5);
  sign(kioskTex(), 5.6, 1.9, -15, 1.75, 198.17, 0, { gain: 0.9 });
  sign(wideTex(512, 128, [{ text: 'NON-STOP', size: 86, color: '#33f0ff', font: F_COND, weight: 600, y: 0.55, track: 6 }]), 5.4, 1.35, -15, 3.05, 198.2, 0, { flicker: true });
  glow(-15, 2.4, 199.5, '#ffd6ec', 3.2);
  box(-8, 0, 186, 0.12, 3.9, 0.12, 1, 0, null, 0, 0.5);
  sign(plateTex(), 1.9, 0.48, -8, 3.55, 186.1, 0, { gain: 0.8 });

  // ---------- elevated rail over the cross street at z = 90 ----------
  {
    const RY = 24, RZ = 90;
    boxX(-1350, 1350, RY, RY + 2.2, RZ - 4.2, RZ + 4.2, 1, 0, null, 0.71);
    for (let x = -1305; x <= 1305; x += 90) boxX(x - 1.1, x + 1.1, 0, RY, RZ - 1.1, RZ + 1.1, 1, 0, null, 0.72);
    tube(-1350, RY + 2.35, RZ - 4.3, 1350, RY + 2.35, RZ - 4.3, '#33f0ff', 0.22);
    tube(-1350, RY + 2.35, RZ + 4.3, 1350, RY + 2.35, RZ + 4.3, '#33f0ff', 0.22);
    tube(-1350, RY - 0.12, RZ, 1350, RY - 0.12, RZ, '#ff2a6d', 0.3);
    for (let x = -1335; x <= 1335; x += 30) glow(x, RY - 0.6, RZ, '#ff7ab8', 1.7);
    const sideMat = new THREE.MeshBasicMaterial({ map: trainSideTex() });
    const capMat = new THREE.MeshBasicMaterial({ color: 0x16121f });
    const mats = [capMat, capMat, capMat, capMat, sideMat, sideMat];
    [[RZ - 1.9, 1, 0], [RZ + 1.9, -1, 1450]].forEach(([z, dir, off]) => {
      const g = new THREE.Group(); g.position.set(0, RY + 2.4, z);
      for (let k = 0; k < 4; k++) {
        const car = new THREE.Mesh(new THREE.BoxGeometry(20, 3.4, 3.1), mats);
        car.position.set(-k * 21 * dir, 1.7, 0); g.add(car);
      }
      g.add(localGlows([[10.2 * dir, 1.0, -1.0, '#fff4dc', 2.2], [10.2 * dir, 1.0, 1.0, '#fff4dc', 2.2], [-(3 * 21 + 10.2) * dir, 1.0, 0, '#ff2a2a', 1.7]]));
      scene.add(g); W.trains.push({ g, dir, off });
    });
  }

  // ---------- flush instanced geometry ----------
  {
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const n = IB.mats.length;
    geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(new Float32Array(IB.info), 4));
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(IB.tint), 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: haze({ uKey: U.uKey, uKeyCol: U.uKeyCol, uFillCol: U.uFillCol, uPx: U.uPx }),
      vertexShader: BUILD_VS, fragmentShader: BUILD_FS, extensions: { derivatives: true },
    });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, IB.mats[i]);
    mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; scene.add(mesh);
    W.buildingCount = n;
  }
  {
    const geo = new THREE.BoxGeometry(1, 1, 1), n = TB.mats.length;
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(TB.col), 3));
    const mat = new THREE.ShaderMaterial({ uniforms: haze({}), vertexShader: TUBE_VS, fragmentShader: TUBE_FS });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, TB.mats[i]);
    mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; scene.add(mesh);
  }
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(GL.pos, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(GL.col, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(GL.size, 1));
    g.setAttribute('aBlink', new THREE.Float32BufferAttribute(GL.blink, 2));
    const pts = new THREE.Points(g, glowMat); pts.frustumCulled = false; pts.renderOrder = 4; scene.add(pts);
  }
  {
    const n = ST.dims.length / 2;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(new Float32Array(ST.o), 3));
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(ST.col), 3));
    g.setAttribute('aDims', new THREE.InstancedBufferAttribute(new Float32Array(ST.dims), 2));
    g.instanceCount = n;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uCam: U.uCam, uFogD: U.uFogD, uStreet: U.uStreet, uTime: U.uTime },
      vertexShader: STREAK_VS, fragmentShader: STREAK_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 1; scene.add(m);
  }

  // ---------- sky traffic ----------
  {
    const N = 320, geo = new THREE.BoxGeometry(1, 1, 1);
    const lane = new Float32Array(N * 4), move = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const alongX = R() < 0.5;
      const k = Math.round((R() - 0.5) * (alongX ? 36 : 28));
      const fixed = (alongX ? k * 90 - 300 : (R() < 0.25 ? 0 : k * 90)) + (R() < 0.5 ? -3 : 3);
      lane.set([alongX ? 0 : 1, fixed, 40 + Math.floor(R() * 6) * 30, R() < 0.5 ? -1 : 1], i * 4);
      move.set([18 + R() * 22, R() * 2600], i * 2);
    }
    geo.setAttribute('aLane', new THREE.InstancedBufferAttribute(lane, 4));
    geo.setAttribute('aMove', new THREE.InstancedBufferAttribute(move, 2));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uFogD: U.uFogD }, vertexShader: CAR_VS, fragmentShader: CAR_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const cars = new THREE.InstancedMesh(geo, mat, N); cars.frustumCulled = false; cars.renderOrder = 3; scene.add(cars);
  }

  // ---------- rain ----------
  {
    const N = 2600, seed = new Float32Array(N * 6), end = new Float32Array(N * 2), pos = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) { const a = R(), b = R(), c = R(); seed.set([a, b, c, a, b, c], i * 6); end.set([0, 1], i * 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uCam: U.uCam, uTime: U.uTime, uRain: U.uRain }, vertexShader: RAIN_VS, fragmentShader: RAIN_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const rain = new THREE.LineSegments(g, mat); rain.frustumCulled = false; rain.renderOrder = 5; scene.add(rain);
  }

  // ---------- cloud deck ----------
  {
    const tex = smogTex();
    [[300, 0.55], [340, 0.575], [384, 0.565]].forEach(([y, th], k) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: tex }, uOff: { value: new THREE.Vector2(k * 0.31, k * 0.17) }, uOpacity: { value: 0.9 }, uScale: { value: 2.0 + k * 0.4 }, uTh: { value: th } },
        vertexShader: SMOG_VS, fragmentShader: SMOG_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        extensions: { derivatives: true },
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600).rotateX(-Math.PI / 2), mat);
      m.position.set(0, y, -250); m.renderOrder = 6; scene.add(m);
      W.smog.push({ mat, y, base: 0.9 });
    });
  }

  // ---------- trams (route 41) ----------
  {
    const side = new THREE.MeshBasicMaterial({ map: tramSideTex() });
    const front = new THREE.MeshBasicMaterial({ map: tramFrontTex() });
    const roof = new THREE.MeshBasicMaterial({ color: 0x15121d });
    const mats = [side, side, roof, roof, front, front];
    [[6, 1, 0], [-6, -1, 1050]].forEach(([x, dir, off]) => {
      const g = new THREE.Group(); g.position.x = x; if (dir < 0) g.rotation.y = Math.PI;
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.2, 30), mats); body.position.y = 1.95; g.add(body);
      const panto = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.1), roof); panto.position.set(0, 6.25, -4); g.add(panto);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.7, 0.08), roof); arm.position.set(0, 4.9, -4); arm.rotation.x = 0.35; g.add(arm);
      g.add(localGlows([[-0.85, 0.9, -15.1, '#fff4dc', 1.3], [0.85, 0.9, -15.1, '#fff4dc', 1.3], [-0.85, 0.9, 15.1, '#ff2a2a', 1.0], [0.85, 0.9, 15.1, '#ff2a2a', 1.0], [0, 6.35, -4, '#9fd8ff', 0.7, 3.1, 0.2]]));
      scene.add(g); W.trams.push({ g, dir, off });
    });
  }

  // ---------- hit boxes for tapping buildings ----------
  for (const p of PLACES) {
    if (!p.hit) continue;
    const h = p.hit;
    const m = new THREE.Mesh(new THREE.BoxGeometry(h.x1 - h.x0, h.y1, h.z1 - h.z0), darkMat);
    m.position.set((h.x0 + h.x1) / 2, h.y1 / 2, (h.z0 + h.z1) / 2);
    m.updateMatrixWorld(true); m.userData.id = p.id;
    W.hits.push(m);
  }

  W.update = (t, dt, camY) => {
    for (const s of W.spinners) {
      s.o.rotation.y += dt * s.speed;
      if (s.bob != null) s.o.position.y = s.bob + Math.sin(t * 0.7 + s.bob) * 1.1;
    }
    for (const c of W.cranes) c.head.rotation.y = c.base + Math.sin(t * c.speed) * 0.6;
    for (const tr of W.trams) {
      const s = (t * 11 + tr.off) % 2100;
      tr.g.position.z = tr.dir > 0 ? 600 - s : -1500 + s;
    }
    for (const tr of W.trains) {
      const s = (t * 34 + tr.off) % 2900;
      tr.g.position.x = tr.dir > 0 ? -1450 + s : 1450 - s;
    }
    for (const f of W.flicker) {
      if (t > f.next) { f.state = !f.state; f.next = t + (f.state ? 0.04 + Math.random() * 0.12 : 0.8 + Math.random() * 5); }
      f.mat.uniforms.uGain.value = f.state ? 0.22 : 1;
    }
    W.smog.forEach((s, i) => {
      s.mat.uniforms.uOff.value.set(t * 0.003 * (i % 2 ? 1 : -1) + i * 0.3, t * 0.0018 + i * 0.17);
      s.mat.uniforms.uOpacity.value = s.base * smooth(8, 46, Math.abs(camY - s.y));
    });
    for (const b of W.boards) {
      if (b.off && t > b.off) { b.B.glitch = false; b.B.draw(); b.off = 0; }
      if (t > b.next) {
        b.B.next(); b.B.glitch = !reduceMotion; b.B.draw();
        b.off = reduceMotion ? 0 : t + 0.14;
        b.next = t + 6.5 + Math.random() * 4;
      }
    }
  };
  return W;

  // =========================================================================
  // Landmarks: one block per address on Bulevardul Vibe
  // =========================================================================
  function buildLandmarks() {
    // --- Bd. Vibe 1 · DevPops HQ (west) ---
    const A = PLACE.devpops.color;
    boxX(-70, -30, 0, 60, -65, -25, 2, 0.55, A, 0.11);
    boxX(-65, -35, 60, 140, -60, -30, 2, 0.6, A, 0.12);
    boxX(-60, -40, 140, 190, -55, -35, 2, 0.65, A, 0.13);
    boxX(-51.2, -48.8, 190, 232, -46.2, -43.8, 1, 0, null, 0.14);
    glow(-50, 233.5, -45, '#ff3030', 3.2, 0.9, 0);
    edges(-70, -30, 0, 60, -65, -25, A); edges(-65, -35, 60, 140, -60, -30, A); edges(-60, -40, 140, 190, -55, -35, A);
    boxX(-30, -25.5, 5.8, 6.2, -51, -39, 1, 0, null, 0.15);
    tube(-25.5, 5.8, -51, -25.5, 5.8, -39, A);
    sign(bladeTex({ text: 'DEVPOPS', color: A, stack: true, tall: true }), 4.6, 36, -27.4, 28, -25.9, 0, { backing: true });
    sign(wideTex(1024, 256, [
      { text: 'DEVPOPS.IN', size: 120, color: A, y: 0.4, track: 8 },
      { text: 'websites from €25 · live in 3 days', size: 40, color: '#fff7b0', font: F_BODY, weight: 500, y: 0.8 },
    ]), 20, 5, -29.75, 10.5, -45, Math.PI / 2);
    sign(wideTex(1024, 256, [{ text: 'DEVPOPS', size: 150, color: A, font: F_HEAD, weight: 800, y: 0.52, track: 14 }]), 18, 4.5, -50, 181, -34.7, 0);
    tickerRing(-50, 168, -45, 15.6, 6, tickerTex('DEVPOPS · WEBSITES FROM €25 · LIVE IN 3 DAYS · '), A, 0.1, { rx: 2, sx: 0.012 });
    tickerRing(-50, 205, -45, 6, 3, tickerTex('DEVPOPS.IN · '), A, -0.35, { rx: 2, sx: -0.02 });
    beam(-50, 190, -45, A);
    glow(-50, 192, -45, A, 34);
    streak(-29, -45, A, 6, 32, 0.8);
    streak(-27.4, -26.5, A, 3, 30, 0.8);

    // --- Bd. Vibe 2/4/6 · DevPops showcase row (east, across the street) ---
    [['brasov-brews', -65, 11, 0.21], ['techstart', -45, 13, 0.22], ['artisan-crafts', -25, 10, 0.23]].forEach(([id, c, h, seed]) => {
      const pl = PLACE[id], col = pl.color;
      boxX(20, 34, 0, h, c - 8.7, c + 8.7, 5, 0.5, col, seed);
      boxX(18.4, 20, 4.3, 4.6, c - 7.5, c + 7.5, 1, 0, null, 0.5);
      tube(18.4, 4.3, c - 7.5, 18.4, 4.3, c + 7.5, col, 0.2);
      sign(wideTex(1024, 256, [{ text: pl.name.toUpperCase(), size: 118, color: col, y: 0.52, track: 4 }]), 12.5, 3.1, 19.75, 6.4, c, -Math.PI / 2);
      streak(19, c, col, 4, 20, 0.6);
    });
    box(19.2, 0, -12.5, 0.2, 4, 0.2, 1, 0, null, 0, 0.5);
    sign(bladeTex({ text: 'SHOWCASE', color: '#ff9f1c', header: 'DEVPOPS', headerColor: A }), 2.6, 13, 19.2, 10.5, -12.4, 0, { backing: true });

    // --- Bd. Vibe 8 · Agile State (east) ---
    const RO = PLACE.agilestate.color;
    boxX(24, 64, 0, 26, -160, -110, 2, 0.4, RO, 0.31);
    boxX(44, 66, 26, 95, -147, -123, 2, 0.55, RO, 0.32);
    edges(24, 64, 0, 26, -160, -110, RO); edges(44, 66, 26, 95, -147, -123, RO);
    sign(cardsTex(RO), 34, 17, 23.75, 16.6, -135, -Math.PI / 2, { gain: 0.8 });
    sign(bladeTex({ text: 'PLANNING POKER', jp: 'ポーカー', color: RO, tall: true }), 3.6, 28, 21.7, 18, -109.6, 0, { backing: true });
    sign(wideTex(1024, 256, [{ text: 'AGILE STATE', size: 130, color: RO, font: F_HEAD, weight: 800, y: 0.52, track: 10 }]), 20, 5, 55, 86, -122.7, 0);
    holoCard(55, 114, -135, 12.5, 18.75, holoCardTex(), RO, 0.45, { roof: 95 });
    beam(55, 95, -135, RO, 0.35);
    streak(23, -135, RO, 8, 32, 0.8);
    streak(21.7, -110, RO, 3, 26, 0.7);

    // --- Bd. Vibe 3 · K9TS Knights Quest (west) ---
    const V = PLACE.knights.color;
    boxX(-66, -26, 0, 30, -245, -205, 4, 0.5, V, 0.41);
    for (let x = -63.5; x <= -28; x += 5) { boxX(x - 1.2, x + 1.2, 30, 33, -245, -242.6, 4, 0.3, V, 0.42); boxX(x - 1.2, x + 1.2, 30, 33, -207.4, -205, 4, 0.3, V, 0.42); }
    for (let z = -242.5; z <= -207; z += 5) { boxX(-66, -63.6, 30, 33, z - 1.2, z + 1.2, 4, 0.3, V, 0.43); boxX(-28.4, -26, 30, 33, z - 1.2, z + 1.2, 4, 0.3, V, 0.43); }
    const coneMat = new THREE.MeshBasicMaterial({ color: 0x24183c });
    for (const [tx, tz] of [[-66, -245], [-26, -245], [-66, -205], [-26, -205]]) {
      box(tx, 0, tz, 9, 44, 9, 4, 0.4, V, 0, 0.44); box(tx, 0, tz, 9, 44, 9, 4, 0.4, V, Math.PI / 4, 0.45);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(7.4, 14, 8), coneMat); cone.position.set(tx, 51, tz); scene.add(cone);
      tube(tx - 6.4, 44.2, tz, tx + 6.4, 44.2, tz, V, 0.28); tube(tx, 44.2, tz - 6.4, tx, 44.2, tz + 6.4, V, 0.28);
      glow(tx, 58.5, tz, V, 3.5);
    }
    boxX(-54, -38, 30, 96, -233, -217, 4, 0.45, V, 0.46);
    for (let k = -52; k <= -40; k += 4) { boxX(k - 1, k + 1, 96, 99, -233, -231.2, 4, 0, V, 0.47); boxX(k - 1, k + 1, 96, 99, -218.8, -217, 4, 0, V, 0.47); }
    edges(-54, -38, 30, 96, -233, -217, V);
    sign(gateTex(V), 8, 16, -25.7, 8, -225, Math.PI / 2);
    sign(wideTex(1024, 256, [{ text: 'KNIGHTS.QUEST', size: 120, color: V, y: 0.52, track: 8 }]), 22, 5.5, -25.7, 18.5, -225, Math.PI / 2);
    sign(bladeTex({ text: 'K9TS', color: V, stack: true, shield: true }), 4.4, 22, -26, 22, -198.3, 0, { backing: true });
    sign(wideTex(1024, 256, [{ text: 'K9TS', size: 170, color: V, font: F_HEAD, weight: 800, y: 0.52, track: 20 }]), 14, 3.5, -46, 88, -216.7, 0);
    glow(-25.2, 6.6, -230.2, '#ffb347', 1.8, -1, 0.3); glow(-25.2, 6.6, -219.8, '#ffb347', 1.8, -1, 0.8);
    holoCard(-46, 113, -225, 11, 13.75, holoShieldTex(), V, 0.4, { roof: 99 });
    beam(-46, 99, -225, V, 0.35);
    streak(-25, -225, V, 7, 30, 0.75);

    // --- Bd. Vibe 10 · Sergiu Popa (east) ---
    const T = PLACE.sergiu.color;
    boxX(26, 56, 0, 120, -330, -300, 3, 0.72, T, 0.51);
    box(41, 120, -315, 21, 40, 21, 3, 0.75, T, Math.PI / 4, 0.52);
    edges(26, 56, 0, 120, -330, -300, T);
    box(41, 160, -315, 1.2, 18, 1.2, 1, 0, null, 0, 0.53);
    glow(41, 178.8, -315, '#ff3030', 3, 0.9, 0.5);
    tickerRing(41, 141, -315, 17.5, 6, tickerTex('KUBERNETES · DOCKER · AZURE DEVOPS · CI/CD · AUTOMATION · '), T, -0.08, { rx: 2, sx: -0.01 });
    sign(wideTex(1024, 256, [
      { text: 'SERGIU POPA', size: 118, color: T, font: F_HEAD, weight: 800, y: 0.4, track: 6 },
      { text: 'DevOps Engineer & Automation Strategist', size: 38, color: '#d8fffb', font: F_BODY, weight: 500, y: 0.8 },
    ]), 20, 5, 25.75, 10.5, -315, -Math.PI / 2);
    sign(wideTex(1024, 128, [{ text: 'SERGIUPOPA.WORK', size: 96, color: T, y: 0.55, track: 6 }]), 26, 3.25, 41, 110, -299.7, 0);
    sign(bladeTex({ text: 'WORK', jp: '仕事', color: T, stack: true }), 3.8, 19, 23.8, 17, -299.5, 0, { backing: true });
    beam(41, 160, -315, T);
    glow(41, 182, -315, T, 30);
    streak(25, -315, T, 6, 30, 0.75);

    // --- Bd. Vibe 5 · reserved lot (west) ---
    const Y = PLACE.lot.color, LR = rng(55);
    for (const x of [-66, -58, -50, -42]) for (let z = -428; z <= -380; z += 8) {
      const fl = 1 + Math.floor(LR() * 4 + (x < -55 ? 1 : 0));
      boxX(x - 0.5, x + 0.5, 0, fl * 4, z - 0.5, z + 0.5, 6, 0, null, 0.6);
    }
    for (let f = 1; f <= 3; f++) boxX(-67, -41, f * 4 - 0.35, f * 4, -429, -379 - f * 11, 6, 0, null, 0.61);
    boxX(-20.2, -19.8, 0, 3.95, -436, -374, 1, 0, null, 0.62);
    sign(fenceTex(Y), 62, 3.88, -19.55, 1.98, -405, Math.PI / 2, { gain: 0.85 });
    for (const [x, z] of [[-41, -380], [-67, -428], [-41, -428]]) glow(x, 13, z, '#f4f7ff', 3.5);
    crane(-46, -392, 64, 44, 0.9, 0.05);
    crane(-63, -425, 52, 36, -2.2, 0.07);
    holoCard(-27, 26, -405, 20, 6.25, holoLotTex(), Y, 0, { rotY: Math.PI / 2, gain: 0.9 });
    beam(-52, 70, -405, Y, 0.22);
    streak(-19.4, -405, Y, 10, 22, 0.5);

    for (const p of PLACES) if (p.door) makeDoor(p);
  }

  function crane(x, z, h, jib, rot, speed) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const mast = new THREE.Mesh(new THREE.BoxGeometry(2, h, 2), steelMat); mast.position.y = h / 2; g.add(mast);
    const head = new THREE.Group(); head.position.y = h; head.rotation.y = rot; g.add(head);
    const jibM = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, jib), steelMat); jibM.position.set(0, 1, -jib / 2); head.add(jibM);
    const cj = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 14), steelMat); cj.position.set(0, 1, 7); head.add(cj);
    const cw = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 4), darkMat); cw.position.set(0, -0.5, 12); head.add(cw);
    const peak = new THREE.Mesh(new THREE.BoxGeometry(1, 8, 1), steelMat); peak.position.y = 5; head.add(peak);
    const cable = new THREE.Mesh(new THREE.BoxGeometry(0.12, 24, 0.12), steelMat); cable.position.set(0, -11, -jib * 0.62); head.add(cable);
    head.add(localGlows([[0, 9.6, 0, '#ff3030', 2.6, 0.9, 0.1], [0, 1.9, -jib, '#ff3030', 2.2, 0.9, 0.6], [0, 1.6, 14, '#ff3030', 2, 0.9, 0.3], [0, -1, -jib * 0.62, '#f4f7ff', 2.4]]));
    scene.add(g); W.cranes.push({ head, base: rot, speed });
  }
}

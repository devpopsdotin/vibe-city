// ============================================================================
// Three.js city (?mode=3d): renderer, scroll-driven camera, entering buildings, input.
// Runs inside bootCity3D() (see build.js); the default mode is the AI-footage player, 10-film.js.
// ============================================================================
const html = document.documentElement;
const canvas = document.getElementById('city');
const flashEl = document.getElementById('flash');
const state = { inside: null, ov: null, travel: null };
const TEST = !!window.__vcTest;
// ?mode=3d&capture=1 (tools/capture_flythrough.py): no render loop; the tool renders exact frames with
// __vc.renderAt(p, t) on a fixed timestep, with no rain streaks and a clean composite (bloom only).
const CAPTURE = new URLSearchParams(location.search).get('capture') === '1';


function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}
let renderer = null;
if (window.THREE && webglOK()) {
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch (e) { renderer = null; }
}
// No WebGL: the AI-footage player needs only a 2D canvas, so fall back to it.
if (!renderer) { bootFilm(); return; }
html.classList.add('mode-3d');
initUI({ travel: (p) => travelTo(p), enter: (id) => enter(id), go: (id) => go(id), exit: () => exitInterior(), hop: (id) => hop(id) });

MAX_ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());
renderer.info.autoReset = false;
renderer.setClearColor(HAZE_AVG, 1);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(HAZE_AVG.getHex(), 0.0008);
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 6000);
camera.rotation.order = 'YXZ';
const U = {
  uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uStreet: { value: 0 }, uAerial: { value: 1 },
  uRain: { value: 0 }, uFogD: { value: 0.0005 }, uScale: { value: 600 }, uPx: { value: 1 },
  uHazeLo: { value: new THREE.Color(0.05, 0.026, 0.11) },
  uHazeHi: { value: new THREE.Color(0.26, 0.09, 0.36) },
  uHazeN: { value: new THREE.Color(0.62, 0.17, 0.44) },
  uKey: { value: new THREE.Vector3(-0.97, 0, -0.24).normalize() },
  uKeyCol: { value: new THREE.Color(0.98, 0.24, 0.58) },
  uFillCol: { value: new THREE.Color(0.12, 0.78, 1.0) },
};
const world = buildWorld(scene, U);
const post = createPost(renderer);
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); HUD.fallback(); });

if (document.fonts && document.fonts.load) {
  Promise.all([
    document.fonts.load('400 64px "Tilt Neon"', 'DEVPOPS BRAȘOV TERASĂ'),
    document.fonts.load('600 64px "Teko"', 'SCHIMB VALUTAR ȘĂ 0123'),
    document.fonts.load('800 64px "Oxanium"', 'AGILE STATE €25 ÂȚ'),
    document.fonts.load('700 64px "Oxanium"', 'DEVPOPS · KUBERNETES'),
    document.fonts.load('500 32px "Chakra Petch"', 'Bulevardul websites €'),
    document.fonts.load('600 20px "JetBrains Mono"', 'SECTOR 7 DIMINEAȚA ↗'),
    document.fonts.load('400 64px "Dela Gothic One"', '薬局両替営業中カラオケホテルラーメンテラスバーピザ映画ポーカー仕事'),
  ]).then(() => PAINTERS.forEach((fn) => fn())).catch(() => {});
}

// ---------- size ----------
let vw = 0, vh = 0, baseFov = 55, portrait = false, dpr = 1;
const dbs = new THREE.Vector2();
const pickDpr = () => Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3.4e6 / Math.max(1, vw * vh)));
function applyDpr() {
  renderer.setPixelRatio(dpr);
  renderer.setSize(vw, vh, false);
  post.setSize(vw, vh, dpr);
  U.uPx.value = dpr;
}
function resize(force) {
  const w = window.innerWidth, h = window.innerHeight;
  if (!force && vw && w === vw && Math.abs(h - vh) < 120) return; // ignore mobile URL-bar jitter
  vw = w; vh = h;
  dpr = pickDpr();
  applyDpr();
  camera.aspect = w / h;
  portrait = camera.aspect < 0.9;
  baseFov = lerp(64, 46, clamp((camera.aspect - 0.55) / 1.2, 0, 1));
}
window.addEventListener('resize', () => resize(false));
resize(true);

// ---------- scroll ----------
const scrollMax = () => Math.max(1, html.scrollHeight - window.innerHeight);
const readP = () => clamp(window.scrollY / scrollMax(), 0, 1);
let pS = readP(), first = true;

function travelTo(p, then) {
  if (state.inside || state.ov) return;
  const max = scrollMax(), from = window.scrollY, to = clamp(p, 0, 1) * max;
  if (reduceMotion || Math.abs(to - from) < 2) { window.scrollTo(0, to); if (then) setTimeout(then, reduceMotion ? 50 : 0); return; }
  state.travel = { from, to, t0: performance.now(), dur: clamp((Math.abs(to - from) / max) * 3400, 700, 2800), then };
}
['wheel', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { state.travel = null; }, { passive: true }));

const activePlace = (p) => STREET_PLACES.find((pl) => p >= pl.range[0] && p <= pl.range[1]) || null;
const stopOf = (place) => (place.parent ? PLACE[place.parent] : place).stop;

function doorPoses(place) {
  const d = place.door, yaw = Math.atan2(d.nx, d.nz);
  return {
    approach: { x: d.x + d.nx * 13, y: 2.0, z: d.z + d.nz * 13, yaw, pitch: 5 * D2R, roll: 0 },
    inner: { x: d.x - d.nx * 1.2, y: 2.0, z: d.z - d.nz * 1.2, yaw, pitch: 3 * D2R, roll: 0 },
  };
}

function enter(id) {
  const place = PLACE[id];
  if (!place || !place.door || state.inside || state.ov) return;
  if (Math.abs(pS - stopOf(place)) > 0.04) { travelTo(stopOf(place), () => enter(id)); return; }
  state.travel = null;
  state.ov = Object.assign({ mode: 'in', t: 0, dur: reduceMotion ? 0.45 : 1.9, place, heldAt: 0 }, doorPoses(place));
  flashEl.style.transition = 'none';
  flashEl.style.background = place.color;
  html.classList.add('locked');
  try { history.replaceState(null, '', '#' + place.id); } catch (e) { /* ignore */ }
}

function exitInterior() {
  if (!state.inside || !state.ov) return;
  Interior.close();
  Object.assign(state.ov, { mode: 'out', t: 0, dur: reduceMotion ? 0.35 : 1.25 });
  state.inside = null;
  flashEl.style.transition = 'opacity .25s ease';
  flashEl.style.opacity = '0';
  try { history.replaceState(null, '', location.href.split('#')[0]); } catch (e) { /* ignore */ }
}

function hop(id) {
  const place = PLACE[id];
  if (!place || !place.door || !state.inside || !state.ov) return;
  const p = stopOf(place);
  window.scrollTo(0, p * scrollMax()); pS = p;
  world.setDoor(state.inside.id, 0); world.setDoor(place.id, 1);
  Object.assign(state.ov, { place }, doorPoses(place));
  state.inside = place;
  Interior.open(place);
  try { history.replaceState(null, '', '#' + place.id); } catch (e) { /* ignore */ }
}

function go(id) {
  const place = PLACE[id];
  if (!place || state.inside || state.ov) return;
  if (place.kind === 'shop') travelTo(stopOf(place), () => enter(id));
  else travelTo(place.stop);
}

// ---------- tapping buildings ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(x, y) {
  ndc.set((x / vw) * 2 - 1, -(y / vh) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(world.hits, false);
  return hits.length ? hits[0].object.userData.id : null;
}
let down = null, hoverAt = 0;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y, dt = performance.now() - down.t;
  down = null;
  if (dx * dx + dy * dy > 100 || dt > 650 || state.inside || state.ov) return;
  const id = pick(e.clientX, e.clientY);
  if (!id) return;
  const place = PLACE[id], act = activePlace(pS);
  if (place.door && act && (act.id === id || place.parent === act.id)) enter(id);
  else go(id);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || state.inside) return;
  const now = performance.now();
  if (now - hoverAt < 90) return;
  hoverAt = now;
  canvas.style.cursor = pick(e.clientX, e.clientY) ? 'pointer' : '';
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (HUD.dirOpen) HUD.closeDir(); else if (state.inside) exitInterior(); }
  if (e.key === 'Enter' && (document.activeElement === document.body || document.activeElement === html) && !state.inside) {
    const act = activePlace(pS);
    if (act && act.door) enter(act.id);
  }
});

// deep link: #devpops, #agilestate, ...
{
  const id = (location.hash || '').slice(1);
  if (PLACE[id]) requestAnimationFrame(() => { const p = stopOf(PLACE[id]); window.scrollTo(0, p * scrollMax()); pS = p; });
}

// ---------- projection for HUD overlays ----------
const v3 = new THREE.Vector3();
function projectRaw(x, y, z) {
  v3.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
  if (v3.z > -1) return null;
  v3.applyMatrix4(camera.projectionMatrix);
  return { x: (v3.x * 0.5 + 0.5) * vw, y: (-v3.y * 0.5 + 0.5) * vh, nx: v3.x, ny: v3.y };
}
function project(x, y, z) {
  const q = projectRaw(x, y, z);
  return q && Math.abs(q.nx) <= 1.25 && Math.abs(q.ny) <= 1.25 ? q : null;
}
function scanRect(place) {
  const d = place.door, hwid = d.w / 2 + 4, top = d.h + 8.5;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const [dz, y] of [[-hwid, 0], [hwid, 0], [-hwid, top], [hwid, top]]) {
    const q = projectRaw(d.x + d.nx * 0.3, y, d.z + dz);
    if (!q) return null;
    x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
  }
  return { id: place.id, color: place.color, addr: place.addr, x0, x1, y0, y1 };
}

// ---------- loop ----------
let T = 0, last = performance.now(), fAcc = 0, fN = 0, adaptAt = 0;
const G = { next: 7 + Math.random() * 8, end: 0 };
function frame(now) {
  if (CAPTURE) return;
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  step(dt, now);
}
function step(dt, now) {
  T += dt;
  if (CAPTURE) { /* pS was set by renderAt */ } else {
  if (state.travel) {
    const tr = state.travel, k = clamp((now - tr.t0) / tr.dur, 0, 1);
    window.scrollTo(0, tr.from + (tr.to - tr.from) * easeInOut(k));
    if (k >= 1) { state.travel = null; if (tr.then) setTimeout(tr.then, 380); }
  }
  const pT = readP();
  if (first || TEST) { pS = pT; first = false; } else if (!state.ov) pS = damp(pS, pT, state.travel ? 9 : 5, dt);
  }

  let pose = poseAt(pS);
  let glitch = 0;
  const ov = state.ov;
  if (ov) {
    ov.t += dt;
    const k = clamp(ov.t / ov.dur, 0, 1);
    if (ov.mode === 'in') {
      pose = k < 0.58 ? blendPose(pose, ov.approach, easeInOut(k / 0.58)) : blendPose(ov.approach, ov.inner, easeIn((k - 0.58) / 0.42));
      world.setDoor(ov.place.id, smooth(0.45, 0.78, k));
      glitch = smooth(0.55, 0.95, k);
      flashEl.style.opacity = (smooth(0.86, 1, k) * 0.85).toFixed(3);
      if (k >= 1) {
        ov.mode = 'held'; ov.heldAt = T; state.inside = ov.place;
        Interior.open(ov.place);
        flashEl.style.transition = 'opacity .5s ease';
        requestAnimationFrame(() => { flashEl.style.opacity = '0'; });
      }
    } else if (ov.mode === 'held') {
      pose = ov.inner;
    } else if (ov.mode === 'out') {
      pose = k < 0.35 ? blendPose(ov.inner, ov.approach, easeOut(k / 0.35)) : blendPose(ov.approach, pose, easeInOut((k - 0.35) / 0.65));
      world.setDoor(ov.place.id, 1 - smooth(0.2, 0.6, k));
      glitch = (1 - smooth(0, 0.3, k)) * 0.8;
      if (k >= 1) { state.ov = null; html.classList.remove('locked'); }
    }
  }
  if (!reduceMotion && !TEST && !CAPTURE && T > G.next) { G.end = T + 0.08 + Math.random() * 0.12; G.next = T + 9 + Math.random() * 13; }
  if (T < G.end) glitch = Math.max(glitch, 0.3);

  camera.position.set(pose.x, pose.y, pose.z);
  camera.rotation.set(pose.pitch, pose.yaw, pose.roll || 0);
  const alt = pose.y;
  const street = smooth(60, 4, alt);
  const air = smooth(30, 500, alt);
  camera.fov = baseFov + 6 * street;
  camera.near = clamp(alt * 0.04, 0.3, 40);
  if (portrait) camera.setViewOffset(vw, vh, 0, vh * 0.12 * smooth(0.45, 0.62, pS), vw, vh);
  else if (camera.view) camera.clearViewOffset();
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();

  U.uTime.value = T;
  U.uCam.value.copy(camera.position);
  U.uStreet.value = street;
  U.uAerial.value = smooth(25, 90, alt);
  U.uRain.value = CAPTURE ? 0 : smooth(170, 25, alt) * (reduceMotion ? 0.35 : 1);
  U.uFogD.value = lerp(0.0019, 0.00042, air);
  U.uHazeLo.value.setRGB(lerp(0.1, 0.05, air), lerp(0.045, 0.026, air), lerp(0.17, 0.11, air));
  scene.fog.density = U.uFogD.value * 0.8;
  renderer.getDrawingBufferSize(dbs);
  U.uScale.value = dbs.y / (2 * Math.tan((camera.fov * D2R) / 2));
  world.sky.position.copy(camera.position);
  world.update(T, reduceMotion ? dt * 0.3 : dt, alt);

  post.uniforms.uTime.value = T;
  post.uniforms.uGlitch.value = CAPTURE ? 0 : reduceMotion ? glitch * 0.25 : glitch;
  post.uniforms.uClean.value = CAPTURE ? 1 : 0;
  post.uniforms.uBloom.value = lerp(0.85, 1.05, street);
  post.threshold = lerp(0.66, 0.58, street);
  const covered = state.inside && state.ov && state.ov.mode === 'held' && T - state.ov.heldAt > 0.6;
  renderer.info.reset();
  if (!covered || TEST) post.render(scene, camera);

  const phase = pS < 0.055 ? 'sky' : pS < 0.585 ? 'descent' : 'street';
  const act = phase === 'street' ? activePlace(pS) : null;
  const next = phase === 'street' && !act ? STREET_PLACES.find((pl) => pl.range[0] > pS) || null : null;
  const nextZ = next ? (next.door ? next.door.z : next.label.z) : 0;
  let door = null, scan = null;
  if (act && act.door && !state.ov) {
    const d = act.door, q = project(d.x + d.nx * 0.6, d.h * 0.5, d.z + d.nz * 0.6);
    if (q && q.y > 70 && q.y < vh - 40 && q.x > 20 && q.x < vw - 20) door = { id: act.id, name: act.name, color: act.color, x: q.x, y: q.y };
    scan = scanRect(act);
  }
  HUD.update({
    p: pS, alt, phase, stage: alt > 420 ? 'high' : alt > 250 ? 'smog' : 'final',
    active: act, next, nextDist: pose.z - nextZ, vw, vh,
    labelsVis: (1 - smooth(0.52, 0.58, pS)) * (state.ov ? 0 : 1),
    project, door, scan, haze: 0.42 * smooth(410, 365, alt) * smooth(280, 325, alt),
  });
  Sound.set(alt, state.inside ? state.inside.id : state.ov && state.ov.mode === 'in' ? state.ov.place.id : null, T, act ? act.id : null);

  fAcc += dt; fN++;
  if (!TEST && !CAPTURE && T - adaptAt > 3) {
    const avg = fAcc / fN; fAcc = 0; fN = 0; adaptAt = T;
    if (avg > 0.034 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); applyDpr(); }
  }
  if (!window.__vc.ready) window.__vc.ready = true;
}

window.__vc = {
  ready: false, mode: '3d',
  stops() { return Object.fromEntries(STOPS.map((st) => [st.id, st.p])); },
  setP(p) { window.scrollTo(0, p * scrollMax()); pS = p; },
  enter(id) { const pl = PLACE[id]; if (pl && pl.door) { const p = stopOf(pl); window.scrollTo(0, p * scrollMax()); pS = p; } enter(id); },
  exit() { exitInterior(); },
  finish() { if (state.ov) state.ov.t = state.ov.dur; },
  glitch(v) { G.end = v ? T + 99 : 0; },
  // capture mode only: camera pose of the guided path at p, and one exact frame at playhead p, time t (s)
  pose: (p) => { const q = poseAt(p); return [q.x, q.y, q.z, q.yaw, q.pitch, q.roll]; },
  renderAt(p, t) {
    if (!CAPTURE || !Number.isFinite(p) || !Number.isFinite(t)) return false;
    pS = p; step(Math.max(0, t - T), performance.now()); return true;
  },
  info() {
    return {
      p: pS, alt: camera.position.y, inside: state.inside && state.inside.id, ov: state.ov && state.ov.mode,
      buildings: world.buildingCount, decor: world.decor, boards: world.boards.length,
      calls: renderer.info.render.calls, tris: renderer.info.render.triangles, dpr,
    };
  },
};
requestAnimationFrame(frame);

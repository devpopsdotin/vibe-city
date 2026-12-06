// ============================================================================
// AI footage player (default mode). Scroll scrubs a playhead along the ride
// described by FILM in 01-config.js: holds at each stop (the keyframe still),
// clips between stops (all-intra H.264, sought frame by frame), and, where no
// clip exists yet, a crossfade with a slow push-in between the two stills.
// Everything is drawn on one 2D canvas, so no WebGL is needed. HUD, interiors,
// sound and deep links are shared with the 3D city (06-hud, 07-interior, 08-audio).
// ============================================================================
function bootFilm() {
  const html = document.documentElement;
  const canvas = document.getElementById('city');
  const flashEl = document.getElementById('flash');
  const loadEl = document.getElementById('filmLoad');
  const TEST = !!window.__vcTest;
  const Q = new URLSearchParams(location.search);
  html.classList.remove('mode-3d');
  html.classList.add('mode-film');

  let ctx = null;
  try { ctx = canvas.getContext('2d', { alpha: false }); } catch (e) { ctx = null; }
  if (!ctx) {
    const noop = () => {};
    initUI({ travel: noop, enter: noop, go: noop, exit: noop, hop: noop });
    HUD.fallback();
    window.__vc = { ready: true, fallback: true, mode: 'film' };
    return;
  }

  // Clips need H.264 in MP4. Reduced motion (and ?mode=stills) skips the footage:
  // the ride becomes plain crossfades between the stills, without the push-in.
  const probe = document.createElement('video');
  const H264 = !!(probe.canPlayType && probe.canPlayType('video/mp4; codecs="avc1.640028"'));
  // A visitor who has asked the browser to save data (Data Saver, Lite mode: navigator.connection.saveData,
  // or prefers-reduced-data) gets the same ride on the stills too, about 5 MB instead of about 105 MB.
  const SAVE_DATA = !!((navigator.connection && navigator.connection.saveData) || (window.matchMedia && matchMedia('(prefers-reduced-data: reduce)').matches));
  const STILLS_ONLY = reduceMotion || SAVE_DATA || Q.get('mode') === 'stills' || !H264;
  const REST = 1.06; // stills and clips sit slightly zoomed so the push-in has room
  // On touch screens (phones, tablets: mobile data) footage is fetched as you go: the clip you are in and the next
  // AHEAD in the direction you ride (with the idle loops on the way), nearest first; fetched clips stay in memory.
  // A desktop fetches every clip up front, nearest first, as before: on a 30 Mbps line a full clip takes ~4 s, so
  // fetching as you go made a visitor who waits and then rides at the owner's pace meet stills crossfades near the
  // end that loading everything avoids. ?load=all / ?load=go force one or the other (the checks use them).
  const AHEAD = 2;
  const LOAD_ALL = Q.get('load') === 'all' || (Q.get('load') !== 'go' && !(window.matchMedia && matchMedia('(pointer: coarse)').matches));

  // ---------- timeline: hold, segment, hold, segment, ... ----------
  const segs = FILM.segments;
  const order = [segs[0].from];
  segs.forEach((s, i) => {
    if (s.from !== order[order.length - 1]) console.warn(`FILM.segments[${i}] starts at ${s.from}, expected ${order[order.length - 1]}`);
    order.push(s.to);
  });
  const items = [];
  const holdOf = {};
  let acc = 0;
  order.forEach((id, i) => {
    const st = FILM.stops[id];
    const h = { kind: 'hold', id, stop: st, a: acc, w: st.hold };
    items.push(h); holdOf[id] = h; acc += st.hold;
    if (i < segs.length) {
      const sg = segs[i];
      items.push({ kind: 'seg', seg: sg, from: FILM.stops[sg.from], to: FILM.stops[sg.to], fromId: sg.from, toId: sg.to, a: acc, w: sg.len });
      acc += sg.len;
    }
  });
  const TOTAL = acc;
  items.forEach((it, i) => { it.i = i; it.p0 = it.a / TOTAL; it.p1 = (it.a + it.w) / TOTAL; });
  const stopP = (id) => { const h = holdOf[id]; return h.i === 0 ? 0 : h.p0 + 0.35 * (h.p1 - h.p0); };

  // The HUD reads STOPS and PLACES positions, so move them onto this timeline.
  STOPS.forEach((s) => { if (holdOf[s.id]) s.p = +stopP(s.id).toFixed(4); });
  for (const pl of STREET_PLACES) {
    const h = holdOf[pl.id];
    if (!h) continue;
    const prev = items[h.i - 1], next = items[h.i + 1];
    pl.stop = +stopP(pl.id).toFixed(4);
    if (h.stop.side != null) pl.side = h.stop.side;
    pl.range = [h.p0 - (prev ? 0.12 * (prev.p1 - prev.p0) : 0), h.p1 + (next ? 0.1 * (next.p1 - next.p0) : 0)];
  }
  const skyHold = items[0];
  const streetHold = items.find((it) => it.kind === 'hold' && it.stop.alt < 4) || items[items.length - 1];
  document.getElementById('track').style.height = `${Math.round((TOTAL + 1) * 100)}vh`;

  const state = { inside: null, ov: null, travel: null };
  initUI({ travel: (p) => travelTo(p), enter: (id) => enter(id), go: (id) => go(id), exit: () => exitInterior(), hop: (id) => hop(id) });

  // ---------- assets ----------
  let MAN = { clips: {}, stills: {} };
  const stills = {}; // name → { lo, hi } HTMLImageElements once decoded
  const clips = {}; // name → clip record
  let dirty = true, bytesWant = 0, bytesGot = 0;

  function loadImage(url) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => res(im));
      im.onerror = () => rej(new Error('image ' + url));
      im.src = url;
    });
  }
  const stillRec = (name) => (stills[name] = stills[name] || { lo: null, hi: null });
  const stillUrl = (name, lo) => filmUrl(`stills/${name}${lo ? '-lo' : ''}.webp`);

  // Frame of clip c at segment progress t, inside the segment's trim window [in, out] (seconds).
  function frameAt(it, c, t) {
    const tr = it.seg.trim || [];
    const f0 = clamp(Math.round((tr[0] || 0) * c.fps), 0, c.frames - 1);
    const f1 = tr[1] != null ? clamp(Math.round(tr[1] * c.fps), f0, c.frames - 1) : c.frames - 1;
    return f0 + Math.round(t * (f1 - f0));
  }
  // FILM.noReverse: going up through these clips' segments shows a stills dissolve instead of the clip run
  // backwards. upW eases to 1 while the playhead moves up and back to 0 while it moves down (UP_FADE s).
  const NO_REVERSE = new Set(FILM.noReverse || []), UP_FADE = 0.35;
  let upW = 0, upDir = 0, dirAt = -1;
  // How much of the segment, at each end, crossfades between the clip and the stops' stills.
  function blendOf(seg) {
    const b = seg.blend == null ? 0.035 : seg.blend;
    return Array.isArray(b) ? b : [b, b];
  }

  // Two sets of clips (tools/film_assets.py): the full 16:9 clips, and for tall screens (stage width / height up
  // to MAN.phone.aMax: portrait phones) the same clips cut to the strip such a screen shows, phone/<name>.mp4.
  // A phone clip keeps only the frames its segment uses (from `first`) and records where each frame's strip
  // sat in the full frame (crop.x), so it is drawn exactly where the full frame would be.
  // ?clips=full keeps the full set on any screen (tools/phone_check.py compares the two).
  const phoneView = () => Q.get('clips') !== 'full' && !!(MAN.phone && MAN.phone.clips) && VW / SH <= MAN.phone.aMax;
  function clipRec(name, phone) {
    const key = phone ? name + '@phone' : name;
    if (!clips[key]) {
      const m = MAN.clips[name] || {}, ph = phone ? MAN.phone.clips[name] : null;
      clips[key] = { name, key, phone: !!phone, url: filmUrl(`${phone ? 'phone' : 'clips'}/${name}.mp4`), fps: m.fps || 24, frames: m.frames || 0,
        first: ph ? ph.first : 0, crop: ph ? { w: ph.w, fullW: ph.fullW, x: ph.x } : null, bytes: (ph || m).bytes || 0,
        got: 0, v: null, state: 'idle', want: -1, have: -1, busy: false, seekAt: 0 };
    }
    return clips[key];
  }
  // The clip a segment draws: on a phone screen the phone clip, unless only the full one is in (it covers any
  // screen); elsewhere the full clip (a phone strip is too narrow for it).
  function clipFor(it) {
    if (it.pclip && phoneView() && (it.pclip.state === 'ready' || !(it.clip && it.clip.state === 'ready'))) return it.pclip;
    return it.clip;
  }

  // Whole file into memory first (a blob URL makes every seek local, which matters
  // on iOS, where seeks over the network stall), then hand it to a <video>.
  async function loadClip(c) {
    c.state = 'loading';
    let src = c.url;
    try {
      const r = await fetch(c.url);
      if (!r.ok) throw new Error(r.status);
      let blob;
      if (r.body && r.body.getReader) {
        const reader = r.body.getReader(), parts = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value); c.got += value.length; bytesGot += value.length; showLoad();
        }
        blob = new Blob(parts, { type: 'video/mp4' });
      } else blob = await r.blob();
      src = URL.createObjectURL(blob);
    } catch (e) { /* file:// or no fetch: let the element stream it */ }
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
    v.disablePictureInPicture = true;
    v.src = src;
    await new Promise((res, rej) => {
      if (v.readyState >= 2) { res(); return; }
      v.addEventListener('loadeddata', res, { once: true });
      v.addEventListener('error', () => rej(new Error('video ' + c.url)), { once: true });
      v.load();
    });
    if (!c.frames) c.frames = Math.max(2, Math.round(v.duration * c.fps) + c.first);
    // Some iOS versions paint nothing into a canvas until the element has played once.
    try { await v.play(); } catch (e) { /* autoplay refused: seeking still works */ }
    v.pause();
    // WebKit (Safari's engine) reports the first seek after that as done but keeps painting the old frame, so
    // the first frame wanted in this clip would show its opening picture until the next seek: take that seek
    // here, before any frame is wanted.
    await new Promise((res) => {
      const to = setTimeout(res, 1500);
      v.addEventListener('seeked', () => { clearTimeout(to); res(); }, { once: true });
      v.currentTime = 1.5 / c.fps;
    });
    c.v = v; c.state = 'ready'; c.have = -1; dirty = true;
    pump(c);
  }

  // The picture of a clip is never drawn straight from its <video>: while a seek is in flight, Gecko
  // (Firefox, Zen) paints nothing for it (readyState 1), so every draw mid-scrub showed the fill colour.
  // Each decoded frame is copied into one shared canvas the moment it lands (`seeked`), and the segment
  // draws that copy until the next frame has landed. One canvas at the clip's size (1280x720: 3.7 MB)
  // serves every clip; it belongs to the clip that last filled it.
  const frameCache = { cv: null, cx: null, c: null, f: -1 };
  function cacheFrame(c) {
    const v = c.v;
    if (!v || c.have < 0 || v.seeking || v.readyState < 2) return false;
    if (frameCache.c === c && frameCache.f === c.have) return true;
    const w = v.videoWidth || 1280, h = v.videoHeight || 720;
    if (!frameCache.cv) { frameCache.cv = document.createElement('canvas'); frameCache.cx = frameCache.cv.getContext('2d', { alpha: false }); }
    if (frameCache.cv.width !== w || frameCache.cv.height !== h) { frameCache.cv.width = w; frameCache.cv.height = h; }
    try { frameCache.cx.drawImage(v, 0, 0, w, h); } catch (e) { return false; }
    frameCache.c = c; frameCache.f = c.have;
    return true;
  }
  const cachedFrame = (c) => (frameCache.c === c ? frameCache.f : -1);

  // One seek in flight per clip; later requests just move the target.
  function pump(c) {
    if (c.state !== 'ready' || c.want < 0) return;
    if (c.busy) { if (performance.now() - c.seekAt > 1500) c.busy = false; else return; }
    if (c.want === c.have) { cacheFrame(c); return; }
    const f = c.want, t = (f - c.first + 0.5) / c.fps;
    c.busy = true; c.seekAt = performance.now();
    const v = c.v;
    let tries = 0;
    // `seeked` can come before the frame is paintable (readyState < 2); give it a few frames, then move on.
    const land = () => { if (!cacheFrame(c) && ++tries < 30) { requestAnimationFrame(land); return; } c.busy = false; dirty = true; pump(c); };
    const done = () => { c.have = f; land(); };
    if (Math.abs(v.currentTime - t) < 1e-4) { done(); return; }
    v.addEventListener('seeked', done, { once: true });
    v.currentTime = t;
  }

  // ---------- idle loops (FILM.stops[id].idle): played, not scrubbed ----------
  function idleRec(it) {
    const cfg = it.stop.idle;
    return (it.idle = it.idle || { cfg, name: cfg.clip, url: '', crop: null, bytes: 0, v: null, state: 'idle', w: 0, playing: false });
  }
  // A loop fetched for a phone screen is the phone cut; it only covers a phone screen (idleFits).
  const idleFits = (r) => !r.crop || phoneView();
  // Into memory first, like the scrubbed clips: hosts that answer Range requests with a plain 200
  // (Cloudflare Workers static assets and Pages, python -m http.server) are enough for a blob, while Safari won't stream a
  // <video> from them.
  async function loadIdle(r) {
    r.state = 'loading';
    const ph = phoneView() && MAN.phone.clips[r.name];
    r.url = filmUrl(`${ph ? 'phone' : 'clips'}/${r.name}.mp4`);
    r.crop = ph ? { w: ph.w, fullW: ph.fullW, x: ph.x } : null;
    let src = r.url;
    try {
      const resp = await fetch(r.url);
      if (!resp.ok) throw new Error(resp.status);
      src = URL.createObjectURL(await resp.blob());
    } catch (e) { /* file:// or no fetch: let the element stream it */ }
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.loop = true; v.preload = 'auto';
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); v.setAttribute('loop', '');
    v.disablePictureInPicture = true;
    v.src = src;
    // Some browsers hold back `canplay` on a muted video nobody has played yet; the first frame is enough.
    // A loop that never gets there gives up after 20 s, so it doesn't hold a load slot forever.
    return new Promise((res, rej) => {
      let to = 0;
      const ok = () => { if (r.state !== 'loading') return; clearTimeout(to); r.v = v; r.state = 'ready'; res(); };
      const fail = (why) => { if (r.state !== 'loading') return; clearTimeout(to); r.state = 'error'; rej(new Error(`idle ${r.url} (${why})`)); };
      v.addEventListener('canplay', ok, { once: true });
      v.addEventListener('loadeddata', ok, { once: true });
      v.addEventListener('error', () => fail('error'), { once: true });
      to = setTimeout(() => (v.readyState >= 2 ? ok() : fail('timeout')), 20000);
      v.load();
    });
  }
  // A loop whose play() was refused (autoplay blocked, e.g. iOS Low Power Mode) is retried at the visitor's
  // next tap, click or key: play() inside the gesture unlocks the element, then idleStep takes over again.
  let idleBlocked = false;
  const unblockIdle = () => {
    if (!idleBlocked) return;
    idleBlocked = false;
    for (const h of items) {
      const r = h.idle;
      if (!r || !r.v || r.playing) continue;
      const pr = r.v.play();
      if (pr && pr.then) pr.then(() => { if (!r.playing) r.v.pause(); }, () => {});
    }
  };
  ['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, unblockIdle, { passive: true, capture: true }));
  // Resting on a stop with an idle loop: fade it in over the still, play it; any scroll fades it out.
  let movedAt = 0;
  ['wheel', 'touchmove', 'keydown'].forEach((ev) => window.addEventListener(ev, () => { movedAt = T; }, { passive: true }));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    for (const h of items) if (h.idle && h.idle.playing) { h.idle.playing = false; h.idle.w = 0; h.idle.v.pause(); }
  });
  function idleStep(dt, it) {
    for (const h of items) {
      if (!h.idle) continue;
      const r = h.idle, c = r.cfg;
      const want = r.state === 'ready' && idleFits(r) && !idleBlocked && h === it && !state.ov && !state.travel && !document.hidden && T - movedAt > (c.after || 0.7);
      r.w = want ? Math.min(1, r.w + dt / (c.fadeIn || 1.2)) : Math.max(0, r.w - dt / (c.fadeOut || 0.25));
      if ((want || r.w > 0) && !r.playing) { r.playing = true; const pr = r.v.play(); if (pr && pr.catch) pr.catch(() => { r.playing = false; r.w = 0; idleBlocked = true; }); }
      else if (!want && r.w === 0 && r.playing) { r.playing = false; r.v.pause(); }
      // a phone loop on a screen it does not cover (the phone was turned): fetch the full loop instead
      if (r.state === 'ready' && !idleFits(r) && r.w === 0 && !r.playing) { r.v.removeAttribute('src'); r.v.load(); r.v = null; r.state = 'idle'; }
    }
  }

  // Load queue: every low-res still first, then high-res stills and clips,
  // always the one nearest the playhead next.
  const jobs = [];
  function distTo(it) { return pS < it.p0 ? it.p0 - pS : pS > it.p1 ? pS - it.p1 : 0; }
  function queue() {
    for (const it of items) if (it.kind === 'hold') jobs.push({ pri: 0, it, run: () => loadImage(stillUrl(it.stop.still, true)).then((im) => { stillRec(it.stop.still).lo = im; dirty = true; }) });
    for (const it of items) {
      if (it.kind === 'hold') {
        jobs.push({ pri: 1, it, run: () => loadImage(stillUrl(it.stop.still, false)).then((im) => { stillRec(it.stop.still).hi = im; dirty = true; }) });
        if (it.stop.idle && !STILLS_ONLY && MAN.clips[it.stop.idle.clip]) idleRec(it);
      }
      else if (it.seg.clip && !STILLS_ONLY && MAN.clips[it.seg.clip]) {
        it.clip = clipRec(it.seg.clip);
        it.pclip = MAN.phone && MAN.phone.clips && MAN.phone.clips[it.seg.clip] ? clipRec(it.seg.clip, true) : null;
      }
    }
    showLoad();
  }
  // What to fetch footage for: the item the playhead is in, then on in the riding direction up to AHEAD more
  // segments (and the stops between them).
  function fetchWindow() {
    if (LOAD_ALL) return items;
    const here = items.find((x) => pS <= x.p1) || items[items.length - 1], dir = upDir > 0 ? -1 : 1, out = [here];
    for (let i = here.i + dir, n = 0; i >= 0 && i < items.length; i += dir) {
      if (items[i].kind === 'seg' && n++ === AHEAD) break;
      out.push(items[i]);
    }
    return out;
  }
  // The clip a segment still needs for this screen, if any.
  function clipToLoad(it) {
    const c = clipFor(it);
    if (!c || c.state === 'ready') return null;
    const want = phoneView() && it.pclip ? it.pclip : it.clip;
    return want && want.state === 'idle' ? want : null;
  }
  let running = 0, clipRunning = 0;
  function start(run, clip, fail) {
    running++; if (clip) clipRunning++;
    run().catch((e) => { if (fail) fail(); console.warn('[film]', e.message || e); })
      .finally(() => { running--; if (clip) clipRunning--; dirty = true; showLoad(); nextJobs(); });
  }
  // Every low-res still first (the page paints at once); then the footage in the fetch window, nearest first (one
  // clip at a time, the idle loops beside it); the high-res stills, nearest first, fill the other slots.
  function nextJobs() {
    const stillJobs = (pri) => {
      while (running < 3) {
        let best = -1;
        for (let i = 0; i < jobs.length; i++) if (jobs[i].pri === pri && (best < 0 || distTo(jobs[i].it) < distTo(jobs[best].it))) best = i;
        if (best < 0) return;
        start(jobs.splice(best, 1)[0].run);
      }
    };
    stillJobs(0);
    if (jobs.some((j) => j.pri === 0)) return;
    if (!STILLS_ONLY) {
      const win = fetchWindow().slice().sort((a, b) => distTo(a) - distTo(b));
      if (clipRunning < 1 && running < 3) {
        const it = win.find((x) => x.kind === 'seg' && clipToLoad(x)), c = it && clipToLoad(it);
        if (c) { bytesWant += c.bytes; start(() => loadClip(c), true, () => { c.state = 'error'; }); }
      }
      for (const it of win) {
        const r = it.idle;
        if (r && r.state === 'idle' && running < 3) start(() => loadIdle(r));
      }
    }
    stillJobs(1);
  }
  function showLoad() {
    if (!loadEl) return;
    const k = bytesWant ? clamp(bytesGot / bytesWant, 0, 1) : 1;
    const pending = clipRunning > 0;
    loadEl.style.setProperty('--k', k.toFixed(3));
    loadEl.hidden = !pending;
  }

  // ---------- size ----------
  // On tall screens the HUD sheet covers the lower part, so the footage fills a
  // stage of the top PORTRAIT_STAGE of the screen; a reflection fills the rest.
  // The stage is sized to the large viewport (a phone's address bar hidden: 100lvh, or 100vh, which
  // phones also measure that way), so the picture neither moves nor zooms while the address bar slides
  // in and out; the canvas itself always matches the window, so it is never stretched. On a desktop both
  // heights are the window's.
  const PORTRAIT_STAGE = 0.78;
  const lvhProbe = document.createElement('div');
  lvhProbe.setAttribute('aria-hidden', 'true');
  lvhProbe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:100vh;height:100lvh;visibility:hidden;pointer-events:none';
  document.body.appendChild(lvhProbe);
  let VW = 0, VH = 0, LH = 0, SH = 0, dpr = 1;
  function resize() {
    const w = window.innerWidth, h = window.innerHeight, lh = Math.max(h, lvhProbe.offsetHeight || 0);
    if (w === VW && h === VH && lh === LH) return false;
    const turned = !!VW && (w !== VW || lh !== LH); // rotated or resized (the address bar alone changes neither)
    VW = w; VH = h; LH = lh;
    SH = w / lh < 0.8 ? Math.round(lh * PORTRAIT_STAGE) : lh;
    dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3.5e6 / Math.max(1, w * lh)));
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    dirty = true;
    return turned;
  }
  resize();

  // ---------- scroll ----------
  // Measured against the large viewport too: the page (in vh) keeps its height while a phone's address bar
  // comes and goes, so the same scroll offset stays the same place on the ride (with the bar showing, the
  // last few pixels of scroll all read as the end).
  const scrollMax = () => Math.max(1, html.scrollHeight - LH);
  const readP = () => clamp(window.scrollY / scrollMax(), 0, 1);
  let pS = readP(), first = true;
  // Turning the phone (or resizing the window) changes the page height in vh, so the old scroll offset would
  // land somewhere else on the ride: put the visitor back where they were, at once and again a frame later
  // (iOS settles its scroll position after the resize event).
  let keepP = -1;
  window.addEventListener('resize', () => {
    const p = keepP >= 0 ? keepP : lastPT >= 0 ? lastPT : pS;
    if (!resize()) return;
    if (state.inside || state.ov) return;
    keepP = p;
    const put = () => { window.scrollTo(0, p * scrollMax()); pS = p; dirty = true; };
    put();
    requestAnimationFrame(() => { put(); requestAnimationFrame(() => { keepP = -1; }); });
  });

  function travelTo(p, then) {
    if (state.inside || state.ov) return;
    const max = scrollMax(), from = window.scrollY, to = clamp(p, 0, 1) * max;
    if (reduceMotion || Math.abs(to - from) < 2) { window.scrollTo(0, to); if (then) setTimeout(then, reduceMotion ? 50 : 0); return; }
    state.travel = { from, to, t0: performance.now(), dur: clamp((Math.abs(to - from) / max) * 4200, 700, 3200), then };
  }
  ['wheel', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { state.travel = null; }, { passive: true }));

  // ---------- settle on a stop after a touch scroll (FILM.settle) ----------
  // A swipe or flick that comes to rest within FILM.settle.range screen heights of a stop travels on to it, eased,
  // forwards or back, whichever stop is nearer; further from every stop the page stays where it came to rest. Only
  // touch arms it (wheel, trackpad, keyboard and scrollbar never do), only once no finger is down and the momentum
  // has stopped (the page has not moved for SETTLE_STILL ms), and the next touch cancels it at once (the
  // touchstart listener above). The way there is the normal scrub. Reduced motion: no settle at all, since an
  // unasked jump is a sudden change of picture; the visitor rests where they let go (the rail is one tap).
  const SETTLE = !reduceMotion && FILM.settle && FILM.settle.range > 0 ? FILM.settle : null, SETTLE_STILL = 160;
  const touch = { down: 0, fy: 0, moved: 0, armed: false, y: -1, stillAt: 0 };
  let lastSettle = null; // for tools/phone_check.py
  if (SETTLE) {
    const move = (e) => { if (e.touches.length) touch.moved = Math.max(touch.moved, Math.abs(e.touches[0].clientY - touch.fy)); };
    const up = (e) => {
      touch.down = e.touches.length;
      // Only a swipe arms it. A tap, or a finger put down to stop the momentum and lifted again without moving,
      // means "stop here" and never settles.
      if (!touch.down && touch.moved > 10) { touch.armed = true; touch.y = window.scrollY; touch.stillAt = performance.now(); }
    };
    const opts = { passive: true, capture: true };
    let target = null;
    const listen = (on, t) => { if (!t) return; const f = on ? 'addEventListener' : 'removeEventListener'; t[f]('touchmove', move, opts); t[f]('touchend', up, opts); t[f]('touchcancel', up, opts); };
    window.addEventListener('touchstart', (e) => {
      touch.down = e.touches.length; touch.armed = false;
      if (e.touches.length === 1) { touch.fy = e.touches[0].clientY; touch.moved = 0; }
      if (lastSettle && lastSettle.state === 'moving') lastSettle.state = 'cancelled';
      // Touch events go to the element the finger came down on. The stop card is rebuilt as the ride passes a stop,
      // and events on a node that has left the page never reach window, so listen on that node as well.
      listen(false, target); target = e.target; listen(true, target);
    }, opts);
    window.addEventListener('touchmove', move, opts);
    window.addEventListener('touchend', up, opts);
    window.addEventListener('touchcancel', up, opts);
  }
  function settleStep(now) {
    if (!touch.armed || touch.down) return;
    const y = window.scrollY;
    if (Math.abs(y - touch.y) > 0.5) { touch.y = y; touch.stillAt = now; return; } // momentum still carrying the page
    if (now - touch.stillAt < SETTLE_STILL) return;
    touch.armed = false;
    if (state.travel || state.inside || state.ov || HUD.dirOpen || eggHeld || keepP >= 0) return;
    const max = scrollMax();
    let d = Infinity, id = null;
    for (const s of STOPS) { const dd = stopP(s.id) * max - y; if (Math.abs(dd) < Math.abs(d)) { d = dd; id = s.id; } }
    if (Math.abs(d) > SETTLE.range * LH || Math.abs(d) < 1) return;
    state.travel = { from: y, to: y + d, t0: now, dur: clamp(260 + (900 * Math.abs(d)) / LH, 300, 650), settle: true };
    lastSettle = { stop: id, from: y, to: y + d, screens: +(d / LH).toFixed(3), state: 'moving', at: now };
  }

  const activePlace = (p) => STREET_PLACES.find((pl) => p >= pl.range[0] && p <= pl.range[1]) || null;
  const hostOf = (place) => (place.parent ? PLACE[place.parent] : place);
  const doorOf = (place) => (place.parent ? FILM.shopDoor : (FILM.stops[place.id] || {}).door);
  const inHold = (id, p) => { const h = holdOf[id]; return h && p >= h.p0 - 1e-4 && p <= h.p1 + 1e-4; };

  function enter(id) {
    const place = PLACE[id];
    if (!place || !place.door || state.inside || state.ov) return;
    const host = hostOf(place);
    if (!inHold(host.id, pS)) { travelTo(host.stop, () => enter(id)); return; }
    state.travel = null;
    state.ov = { mode: 'in', t: 0, dur: reduceMotion ? 0.45 : 1.9, place, host, door: doorOf(place), heldAt: 0 };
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
    const host = hostOf(place);
    window.scrollTo(0, host.stop * scrollMax()); pS = host.stop;
    Object.assign(state.ov, { place, host, door: doorOf(place) });
    state.inside = place;
    Interior.open(place);
    dirty = true;
    try { history.replaceState(null, '', '#' + place.id); } catch (e) { /* ignore */ }
  }

  function go(id) {
    const place = PLACE[id];
    if (!place || state.inside || state.ov) return;
    if (place.kind === 'shop') travelTo(hostOf(place).stop, () => enter(id));
    else travelTo(place.stop);
  }

  // ---------- drawing ----------
  // Cover-fit an image, zoomed by `scale`, keeping image point (fu, fv) as close
  // to the centre as the edges allow. Returns the rectangle in CSS pixels.
  function fit(iw, ih, scale, fu, fv) {
    const s = Math.max(VW / iw, SH / ih) * scale, w = iw * s, h = ih * s;
    return { x: clamp(VW / 2 - fu * w, VW - w, 0), y: clamp(SH / 2 - fv * h, SH - h, 0), w, h };
  }
  const toScreen = (r, u, v) => ({ x: r.x + u * r.w, y: r.y + v * r.h });
  function stillImg(name) { const s = stills[name]; return s ? s.hi || s.lo : null; }
  function drawSrc(src, iw, ih, scale, f, alpha) {
    if (!src || alpha <= 0.002) return null;
    const r = fit(iw, ih, scale, f[0], f[1]);
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(src, r.x, r.y, r.w, r.h);
    return r;
  }
  // A phone clip's frame (or a phone idle loop): a strip `w` px wide whose left edge sat at x in the full frame
  // (fullW wide). Drawn where it sits in the full frame, so the picture is the full clip's. A frame drawn while
  // the next one is still decoding can belong to a slightly different focus: the view is then kept inside the
  // strip (moved by a few pixels at most) rather than showing past its edge.
  function drawCut(src, crop, x, f, alpha) {
    if (!src || alpha <= 0.002) return null;
    const h = src.videoHeight || src.height || 720, r = fit(crop.fullW, h, REST, f[0], f[1]), k = r.w / crop.fullW;
    const a = -r.x / k, b = (VW - r.x) / k;
    if (a < x) r.x -= (x - a) * k; else if (b > x + crop.w) r.x += (b - x - crop.w) * k;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(src, r.x + x * k, r.y, crop.w * k, r.h);
    return r;
  }
  function drawStill(stop, scale, f, alpha) {
    const im = stillImg(stop.still);
    return im ? drawSrc(im, im.naturalWidth, im.naturalHeight, scale, f, alpha) : null;
  }
  const lerp2 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

  // What the playhead shows: returns overlay rect (for door/scan/labels) and altitude.
  function compose(p, ov) {
    let it = items.find((x) => p <= x.p1) || items[items.length - 1];
    const out = { it, rect: null, alt: 0, t: 0, frame: -1, clipReady: false };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#0b0718';
    ctx.fillRect(0, 0, VW, VH);
    if (ov) {
      // walk-in / walk-out: zoom into the entrance of the host building's still
      const st = FILM.stops[ov.host.id], k = clamp(ov.t / ov.dur, 0, 1);
      let a; // 0 = resting at the stop, 1 = at the door, >1 = through it
      if (ov.mode === 'in') a = k < 0.58 ? easeInOut(k / 0.58) : 1 + easeIn((k - 0.58) / 0.42) * 2.4;
      else if (ov.mode === 'held') a = 3.4;
      else a = k < 0.35 ? 3.4 - 2.4 * easeOut(k / 0.35) : 1 - easeInOut((k - 0.35) / 0.65);
      const scale = REST * (a <= 1 ? lerp(1, 1.7, a) : 1.7 * (1 + (a - 1) * 1.4));
      const f = lerp2(st.focus, ov.door || st.focus, clamp(a, 0, 1));
      drawStill(st, scale, f, 1);
      out.alt = st.alt;
      return out;
    }
    if (it.kind === 'hold') {
      out.rect = drawStill(it.stop, REST, it.stop.focus, 1);
      const r = it.idle;
      if (r && r.w > 0 && r.v && r.v.readyState >= 2 && idleFits(r)) {
        if (r.crop) drawCut(r.v, r.crop, r.crop.x[0], it.stop.focus, smooth(0, 1, r.w));
        else drawSrc(r.v, r.v.videoWidth || 1280, r.v.videoHeight || 720, REST, it.stop.focus, smooth(0, 1, r.w));
      }
      out.alt = it.stop.alt;
      return out;
    }
    const t = clamp((p - it.p0) / (it.p1 - it.p0), 0, 1);
    out.t = t;
    out.alt = Math.exp(lerp(Math.log(it.from.alt + 1), Math.log(it.to.alt + 1), t)) - 1;
    const c = clipFor(it);
    if (c && c.state === 'ready') {
      const frame = frameAt(it, c, t);
      out.frame = frame; out.clipReady = true;
      if (c.want !== frame) { c.want = frame; pump(c); }
      const f = lerp2(it.from.focus, it.to.focus, smooth(0, 1, t));
      // portrait screens see a narrow middle strip of the 16:9 clip: pan toward what passes on one side
      // (seg.portraitPan [t0, peak, t1, du]) and back, so both ends still line up with the stills
      const pp = it.seg.portraitPan;
      if (pp && VW < VH) f[0] += pp[3] * (t < pp[1] ? smooth(pp[0], pp[1], t) : 1 - smooth(pp[1], pp[2], t));
      // the last frame that landed (the wanted one once its seek is done); before this clip has
      // landed any, the nearer stop's still
      if (cachedFrame(c) >= 0 || cacheFrame(c)) {
        if (c.crop) drawCut(frameCache.cv, c.crop, c.crop.x[clamp(cachedFrame(c) - c.first, 0, c.crop.x.length - 1)], f, 1);
        else drawSrc(frameCache.cv, frameCache.cv.width, frameCache.cv.height, REST, f, 1);
      }
      else drawStill(t < 0.5 ? it.from : it.to, REST, f, 1);
      // the clip's first/last frames are the stops' keyframes: blend into the sharp stills
      const [E0, E1] = blendOf(it.seg);
      if (t < E0) drawStill(it.from, REST * (1 + 0.04 * t / E0), it.from.focus, 1 - smooth(0, E0, t));
      if (t > 1 - E1) out.rect = drawStill(it.to, REST, it.to.focus, smooth(1 - E1, 1, t));
      // going up a noReverse segment: the two stills (pushed as without a clip) cross over the clip, weight
      // upW; the cross is kept to the middle 40% so most of the way up shows one clean picture
      if (upW > 0 && NO_REVERSE.has(c.name)) {
        const e = smooth(0.3, 0.7, t), w = upW, push = it.seg.push || it.to.focus;
        const aT = w * e, aF = aT < 1 ? (w * (1 - e)) / (1 - aT) : 0;
        drawStill(it.from, REST * (1 + 0.42 * Math.pow(t, 1.6)), lerp2(it.from.focus, push, smooth(0, 1, t)), aF);
        const r = drawStill(it.to, lerp(1, REST, smooth(0.15, 1, t)), it.to.focus, aT);
        if (t > 1 - E1) out.rect = r;
      }
      return out;
    }
    // no clip (yet): push into the first still while the next one fades in
    const push = it.seg.push || it.to.focus;
    if (STILLS_ONLY && reduceMotion) {
      drawStill(it.from, REST, it.from.focus, 1);
      drawStill(it.to, REST, it.to.focus, smooth(0.2, 0.8, t));
      return out;
    }
    const e = smooth(0.18, 0.82, t);
    drawStill(it.from, REST * (1 + 0.42 * Math.pow(t, 1.6)), lerp2(it.from.focus, push, smooth(0, 1, t)), 1);
    drawStill(it.to, lerp(1, REST, smooth(0.15, 1, t)), it.to.focus, e);
    return out;
  }

  // Below a portrait stage: the bottom of the frame mirrored, like the wet street, fading to dark.
  function reflectPass() {
    if (SH >= VH) return;
    const W = canvas.width, top = Math.round(SH * dpr), H2 = canvas.height - top;
    ctx.setTransform(1, 0, 0, -1, 0, top * 2);
    ctx.globalAlpha = 0.7;
    ctx.drawImage(canvas, 0, top - H2, W, H2, 0, top - H2, W, H2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    const g = ctx.createLinearGradient(0, SH, 0, VH);
    g.addColorStop(0, 'rgba(11,7,24,0.35)'); g.addColorStop(1, 'rgba(11,7,24,0.92)');
    ctx.fillStyle = g;
    ctx.fillRect(0, SH, VW, VH - SH);
  }

  // The visitor's weather as a colour grade over the picture (04-weather.js): screen (lift toward fog, snow light,
  // the blue of a storm, or day) and soft light (warmth, the day test only) on the canvas; desaturating and dimming
  // are a CSS filter on the canvas, done by the compositor: the canvas 'saturation' and 'multiply' blends cost a
  // throttled phone 15-30 ms a frame. Nothing with today's look.
  let satNow = '';
  const rgbOf = (c) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
  function gradePass(L) {
    const sat = (L.desat > 0.003 ? `saturate(${(1 - L.desat).toFixed(3)})` : '') + (L.dim > 0.003 ? ` brightness(${(1 - L.dim).toFixed(3)})` : '');
    if (sat !== satNow) { satNow = sat; canvas.style.filter = sat; }
    if (!(L.liftA > 0.003 || L.warm > 0.003)) return;
    const W = canvas.width, Hh = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const pass = (op, a, fill) => { if (a <= 0.003) return; ctx.globalCompositeOperation = op; ctx.globalAlpha = Math.min(1, a); ctx.fillStyle = fill; ctx.fillRect(0, 0, W, Hh); };
    pass('screen', L.liftA, rgbOf(L.lift));
    pass('soft-light', L.warm, 'rgb(255,196,128)');
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  let gseed = 1;
  const grand = () => ((gseed = (gseed * 16807) % 2147483647) / 2147483647);
  function glitchPass(g) {
    if (g <= 0.01) return;
    const W = canvas.width, Hh = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    gseed = 1 + ((performance.now() / 50) | 0) % 9973;
    const n = 3 + Math.round(g * 9);
    for (let i = 0; i < n; i++) {
      const y = grand() * Hh, h = (3 + grand() * 36 * g) * dpr, dx = (grand() - 0.5) * 90 * g * dpr;
      ctx.drawImage(canvas, 0, y, W, h, dx, y, W, h);
    }
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.28 * g;
    ctx.drawImage(canvas, 7 * g * dpr, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  // ---------- input ----------
  let lastScan = null;
  const inScan = (x, y) => lastScan && x >= lastScan.x0 && x <= lastScan.x1 && y >= lastScan.y0 && y <= lastScan.y1;
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y, dt = performance.now() - down.t;
    down = null;
    if (dx * dx + dy * dy > 100 || dt > 650 || state.inside || state.ov) return;
    if (inScan(e.clientX, e.clientY)) enter(lastScan.id);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !state.inside) canvas.style.cursor = inScan(e.clientX, e.clientY) ? 'pointer' : '';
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
    if (PLACE[id]) requestAnimationFrame(() => { const p = hostOf(PLACE[id]).stop; window.scrollTo(0, p * scrollMax()); pS = p; dirty = true; });
  }

  // ---------- loop ----------
  let T = 0, last = performance.now(), lastP = -1, lastPT = -1, lastShown = null, fxP = 0;
  const fx = makeWeather((amp, delay) => Sound.thunder(amp, delay));
  let look = Weather.TODAY, wxStarted = false;
  Weather.onChange(() => HUD.weather(Weather.line, Weather.info()));
  const G = { next: 7 + Math.random() * 8, end: 0 };
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now; T += dt;
    // The tram Easter egg (12-egg.js) covers the screen: draw nothing, keep the sound mix running.
    if (eggHeld) { Sound.set(lastShown ? lastShown.alt : 0, null, T, null); return; }

    if (SETTLE) settleStep(now);
    if (state.travel) {
      const tr = state.travel, k = clamp((now - tr.t0) / tr.dur, 0, 1);
      window.scrollTo(0, tr.from + (tr.to - tr.from) * easeInOut(k));
      if (k >= 1) { state.travel = null; if (tr.settle && lastSettle) lastSettle.state = 'done'; if (tr.then) setTimeout(tr.then, 380); }
    }
    const pT = readP();
    if (first || TEST || reduceMotion) { if (!state.ov || first) pS = pT; first = false; }
    else if (!state.ov) { pS = damp(pS, pT, state.travel ? 10 : 6, dt); if (Math.abs(pS - pT) < 1e-5) pS = pT; }

    let glitch = 0;
    const ov = state.ov;
    if (ov) {
      ov.t += dt;
      const k = clamp(ov.t / ov.dur, 0, 1);
      if (ov.mode === 'in') {
        glitch = smooth(0.55, 0.95, k);
        flashEl.style.opacity = (smooth(0.86, 1, k) * 0.85).toFixed(3);
        if (k >= 1) {
          ov.mode = 'held'; ov.heldAt = T; state.inside = ov.place;
          Interior.open(ov.place);
          flashEl.style.transition = 'opacity .5s ease';
          requestAnimationFrame(() => { flashEl.style.opacity = '0'; });
        }
      } else if (ov.mode === 'out') {
        glitch = (1 - smooth(0, 0.3, k)) * 0.8;
        if (k >= 1) { state.ov = null; html.classList.remove('locked'); }
      }
      dirty = true;
    }
    if (!reduceMotion && !TEST && T > G.next) { G.end = T + 0.08 + Math.random() * 0.12; G.next = T + 9 + Math.random() * 13; }
    if (T < G.end) glitch = Math.max(glitch, 0.3);
    if (reduceMotion) glitch *= 0.25;
    if (glitch > 0) dirty = true;
    const L = Weather.step(dt);
    if (L !== look) { look = L; dirty = true; Sound.weather(L); }

    if (NO_REVERSE.size) {
      const w = clamp(upW + (upDir > 0 ? 1 : -1) * dt / UP_FADE, 0, 1);
      if (w !== upW) { upW = w; dirty = true; }
    }
    const covered = state.inside && state.ov && state.ov.mode === 'held' && T - state.ov.heldAt > 0.6 && !TEST;
    if (pT !== lastPT) {
      // which way the visitor scrolls (kept while resting), for FILM.noReverse: 4 px away from where the
      // direction was last settled, so rounding jitter is not a move and a slow trackpad still counts
      if (dirAt < 0) dirAt = pT;
      else if (Math.abs(pT - dirAt) * scrollMax() >= 4) { upDir = pT < dirAt ? 1 : -1; dirAt = pT; }
      lastPT = pT; movedAt = T;
    }
    const here = items.find((x) => pS <= x.p1) || items[items.length - 1];
    idleStep(dt, here);
    const idleOn = !!(here.idle && here.idle.w > 0) || (lastShown && lastShown.it.idle && lastShown.it.idle.w > 0);
    let changed = false;
    if ((dirty || pS !== lastP || idleOn) && !covered) {
      changed = true;
      dirty = false; lastP = pS;
      lastShown = compose(pS, state.ov);
      reflectPass();
      gradePass(look);
      glitchPass(glitch);
      if (glitch > 0.01) dirty = true;
    }
    const shown = lastShown || { it: items[0], rect: null, alt: FILM.stops[order[0]].alt };

    // ---------- HUD ----------
    const p = pS;
    const phase = p < skyHold.p1 ? 'sky' : p < streetHold.p0 ? 'descent' : 'street';
    const act = phase === 'street' ? activePlace(p) : null;
    const next = phase === 'street' && !act ? STREET_PLACES.find((pl) => pl.range[0] > p) || null : null;
    let nextDist = 0;
    if (next) {
      const target = holdOf[next.id].p0;
      for (const it of items) {
        if (it.kind !== 'seg' || it.p1 <= p || it.p0 >= target) continue;
        nextDist += (it.seg.dist || 0) * (Math.min(it.p1, target) - Math.max(it.p0, p)) / (it.p1 - it.p0);
      }
    }
    const rect = shown.it.kind === 'hold' && !state.ov ? shown.rect : null;
    let door = null, scan = null;
    lastScan = null;
    if (act && act.door && rect && shown.it.id === act.id) {
      const st = FILM.stops[act.id];
      if (st.door) {
        const q = toScreen(rect, st.door[0], st.door[1]);
        if (q.y > 70 && q.y < VH - 40 && q.x > 20 && q.x < VW - 20) door = { id: act.id, name: act.name, color: act.color, x: q.x, y: q.y };
      }
      if (st.scan) {
        const a = toScreen(rect, st.scan[0], st.scan[1]), b = toScreen(rect, st.scan[2], st.scan[3]);
        scan = { id: act.id, color: act.color, addr: act.addr, x0: a.x, y0: a.y, x1: b.x, y1: b.y };
        lastScan = scan;
      }
    }
    const skyRect = shown.it === skyHold ? shown.rect : null;
    const project = (x, y, z, id) => {
      const l = ((SH < VH && FILM.labelsTall) || FILM.labels)[id];
      if (!l || !skyRect) return null;
      const q = toScreen(skyRect, l[0], l[1]);
      const nx = (q.x / VW) * 2 - 1, ny = 1 - (q.y / VH) * 2;
      return Math.abs(nx) <= 1.05 && Math.abs(ny) <= 1.05 ? { x: q.x, y: q.y, nx, ny } : null;
    };
    const alt = shown.alt;
    HUD.update({
      p, alt, phase, stage: alt > 420 ? 'high' : alt > 250 ? 'smog' : 'final',
      active: act, next, nextDist, vw: VW, vh: VH,
      labelsVis: (1 - smooth(skyHold.p1 - 0.004, skyHold.p1, p)) * (state.ov ? 0 : 1),
      project, door, scan, haze: 0,
    });
    fx.frame(dt, { alt, inside: !!state.inside || !!(state.ov && state.ov.mode !== 'out'), descending: phase === 'descent' && Math.abs(pS - fxP) > 1e-6, changed, stage: SH / VH }, canvas, look);
    fxP = pS;
    Sound.set(alt, state.inside ? state.inside.id : state.ov && state.ov.mode === 'in' ? state.ov.place.id : null, T, act ? act.id : null);
    if (!window.__vc.ready && stillImg(FILM.stops[order[0]].still)) { window.__vc.ready = true; dirty = true; }
    // the weather is asked for once the first picture is up, never before: it never delays the city
    if (window.__vc.ready && !wxStarted) { wxStarted = true; setTimeout(() => Weather.start(), 0); }
    if (T - lastJobsAt > 0.5) { lastJobsAt = T; nextJobs(); }
  }
  let lastJobsAt = 0, eggHeld = false;

  // Has the frame for the current playhead been drawn with its final assets?
  function settled() {
    if (Math.abs(pS - readP()) > 1e-5) return false; // still easing towards the scroll position
    const it = items.find((x) => pS <= x.p1) || items[items.length - 1];
    const hi = (stop) => stills[stop.still] && stills[stop.still].hi;
    if (it.kind === 'hold') return !!hi(it.stop) && !dirty;
    if (!hi(it.from) || !hi(it.to)) return false;
    const c = clipFor(it);
    if (!c || c.state === 'error' || STILLS_ONLY) return !dirty;
    if (c.state !== 'ready') return false;
    return !dirty && !c.busy && c.have === c.want && cachedFrame(c) === c.have && c.have === frameAt(it, c, clamp((pS - it.p0) / (it.p1 - it.p0), 0, 1));
  }

  window.__vc = {
    ready: false, mode: 'film', stillsOnly: STILLS_ONLY, saveData: SAVE_DATA,
    stops() { return Object.fromEntries(STOPS.map((st) => [st.id, st.p])); },
    settleInfo() { return { on: !!SETTLE, range: SETTLE ? SETTLE.range : 0, last: lastSettle, armed: touch.armed, down: touch.down }; },
    stopFrame(id) { const st = FILM.stops[id]; return st ? { focus: st.focus, door: st.door || null } : null; }, // for tools/phone_check.py
    trims() { return Object.fromEntries(FILM.segments.filter((g) => g.clip).map((g) => [g.clip, [(g.trim || [0])[0], (g.trim || [])[1] ?? null, (MAN.clips[g.clip] || {}).fps || 24]])); },
    setP(p) { window.scrollTo(0, p * scrollMax()); pS = p; dirty = true; },
    enter(id) { const pl = PLACE[id]; if (pl && pl.door) { const p = hostOf(pl).stop; window.scrollTo(0, p * scrollMax()); pS = p; } enter(id); },
    exit() { exitInterior(); },
    finish() { if (state.ov) state.ov.t = state.ov.dur; },
    glitch(v) { G.end = v ? T + 99 : 0; },
    // For the tram Easter egg (12-egg.js): what is on screen while resting at a stop, and a pause while it plays.
    egg: {
      view() {
        const it = lastShown && lastShown.it;
        if (!it || it.kind !== 'hold' || state.ov || state.inside || state.travel || eggHeld || Math.abs(pS - readP()) > 1e-4) return null;
        const r = it.idle, v = r && r.v, f = it.stop.focus;
        return { stop: it.id, vw: VW, sh: SH, idle: v && r.w > 0 ? { t: v.currentTime, w: r.w, rect: fit(r.crop ? r.crop.fullW : v.videoWidth || 1280, v.videoHeight || 720, REST, f[0], f[1]) } : null, rect: lastShown.rect };
      },
      hold(on) {
        eggHeld = !!on;
        if (on) { state.travel = null; for (const h of items) if (h.idle && h.idle.playing) { h.idle.playing = false; h.idle.w = 0; h.idle.v.pause(); } }
        else { dirty = true; movedAt = T; }
      },
      get held() { return eggHeld; },
    },
    settle(timeout) {
      const t0 = performance.now(), lim = timeout || 20000;
      return new Promise((res) => {
        const tick = () => (settled() || performance.now() - t0 > lim ? res(settled()) : requestAnimationFrame(tick));
        tick();
      });
    },
    // For tools/motion_check.py: how far the cached picture is from the clip's current frame (mean abs RGB, 0-255).
    // The video is first copied at full size, exactly as the cache was, and both copies are then shrunk the same
    // way: headless Chromium shrinks a <video> with another filter than a canvas (mean difference ~12 on one frame).
    frameCheck() {
      const c = frameCache.c;
      if (!c || !c.v || c.v.seeking || c.v.readyState < 2) return null;
      const w = frameCache.cv.width, h = frameCache.cv.height;
      const full = document.createElement('canvas'); full.width = w; full.height = h;
      full.getContext('2d', { alpha: false }).drawImage(c.v, 0, 0, w, h);
      const k = document.createElement('canvas'); k.width = 64; k.height = 36;
      const kx = k.getContext('2d', { willReadFrequently: true });
      kx.drawImage(frameCache.cv, 0, 0, 64, 36); const a = kx.getImageData(0, 0, 64, 36).data;
      kx.drawImage(full, 0, 0, 64, 36); const b = kx.getImageData(0, 0, 64, 36).data;
      let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      return { clip: c.name, frame: frameCache.f, have: c.have, diff: +(d / (a.length / 4) / 3).toFixed(2) };
    },
    info() {
      const it = lastShown ? lastShown.it : items[0];
      const c = it.kind === 'seg' ? clipFor(it) : null, set = phoneView() ? 'phone' : 'full';
      const states = (ph) => Object.fromEntries(Object.values(clips).filter((x) => x.phone === ph).map((x) => [x.name, x.state]));
      return {
        p: pS, alt: lastShown ? lastShown.alt : 0, inside: state.inside && state.inside.id, ov: state.ov && state.ov.mode,
        item: it.kind === 'hold' ? 'hold:' + it.id : `seg:${it.fromId}>${it.toId}`, clip: c ? c.name : null,
        clipState: c ? c.state : null, first: c ? c.first : 0, frame: c ? c.have : -1, want: c ? c.want : -1, shown: c ? cachedFrame(c) : -1,
        cache: frameCache.cv ? { clip: frameCache.c && frameCache.c.name, frame: frameCache.f, w: frameCache.cv.width, h: frameCache.cv.height } : null,
        // clips: the set this screen uses (phone or full); phone / full: both sets
        set, clipSet: c ? (c.phone ? 'phone' : 'full') : null, clips: states(set === 'phone'), phone: states(true), full: states(false), loadAll: LOAD_ALL,
        stills: Object.keys(stills).filter((k) => stills[k].hi).length, total: TOTAL, dpr, stillsOnly: STILLS_ONLY,
        idle: Object.fromEntries(items.filter((h) => h.idle).map((h) => [h.id, { state: h.idle.state, w: +h.idle.w.toFixed(3), playing: h.idle.playing, t: h.idle.v ? +h.idle.v.currentTime.toFixed(2) : 0 }])),
        fx: fx.info(), up: +upW.toFixed(3), weather: Weather.info(),
      };
    },
  };

  fetch(FILM.assets + 'manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)
    .then((m) => { if (m) MAN = Object.assign(MAN, m); queue(); nextJobs(); });
  requestAnimationFrame(frame);
}

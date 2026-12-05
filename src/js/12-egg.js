// ============================================================================
// Tram Easter egg, the part that ships with the page: a golden marker on the tram
// of the street stop's idle loop (on the rails between passes), a row in the
// Directory, the ?egg=tram deep link, and a loader.
// The game itself (egg/tram-run.js, its pixel art in egg/px/, the interior still)
// is only fetched once the tram is clicked; see src/egg/ and README, "Tram Easter egg".
// ============================================================================
(() => {
  const html = document.documentElement;
  const film = () => (window.__vc && window.__vc.egg) || null; // footage player only (10-film.js)
  // Where the tram is in idle-street-loop.mp4 (fractions of the 1280x720 frame), printed by tools/street_tram.py,
  // which renders that loop: the tram stands, pulls out at ~0.7 s (the marker leaves the rails for it at 3 s),
  // passes close on the right and leaves frame at ~9.4 s; the next one comes from far away and stops where the
  // first stood (~13.7 s).
  // [t s, u, v, width u]; width 0 = no moving tram in view, the marker rests on the rails (REST_AT).
  const TRAM = [[0, 0, 0, 0], [0.25, 0, 0, 0], [0.5, 0, 0, 0], [0.75, 0, 0, 0], [1, 0, 0, 0], [1.25, 0, 0, 0], [1.5, 0, 0, 0], [1.75, 0, 0, 0], [2, 0, 0, 0], [2.25, 0, 0, 0], [2.5, 0, 0, 0], [2.75, 0, 0, 0], [3, 0.615, 0.647, 0.039], [3.25, 0.617, 0.647, 0.041], [3.5, 0.619, 0.646, 0.042], [3.75, 0.620, 0.646, 0.045], [4, 0.623, 0.645, 0.047], [4.25, 0.625, 0.645, 0.050], [4.5, 0.628, 0.644, 0.054], [4.75, 0.632, 0.643, 0.059], [5, 0.636, 0.642, 0.064], [5.25, 0.641, 0.641, 0.071], [5.5, 0.647, 0.639, 0.080], [5.75, 0.655, 0.637, 0.093], [6, 0.665, 0.634, 0.109], [6.25, 0.679, 0.630, 0.131], [6.5, 0.699, 0.625, 0.164], [6.75, 0.728, 0.617, 0.216], [7, 0.778, 0.604, 0.308], [7.25, 0.815, 0.594, 0.370], [7.5, 0.818, 0.593, 0.364], [7.75, 0.822, 0.592, 0.356], [8, 0.827, 0.590, 0.345], [8.25, 0.835, 0.588, 0.331], [8.5, 0.845, 0.586, 0.310], [8.75, 0.862, 0.581, 0.277], [9, 0.892, 0.573, 0.217], [9.25, 0.963, 0.554, 0.073], [9.5, 0.596, 0.650, 0.030], [9.75, 0.597, 0.650, 0.031], [10, 0.598, 0.649, 0.031], [10.25, 0.599, 0.649, 0.032], [10.5, 0.601, 0.649, 0.033], [10.75, 0.602, 0.648, 0.034], [11, 0.603, 0.648, 0.035], [11.25, 0.604, 0.648, 0.035], [11.5, 0.604, 0.648, 0.036], [11.75, 0.605, 0.647, 0.037], [12, 0, 0, 0], [12.25, 0, 0, 0], [12.5, 0.607, 0.647, 0.038], [12.75, 0.608, 0.647, 0.039], [13, 0.608, 0.647, 0.039], [13.25, 0.609, 0.646, 0.039], [13.5, 0.609, 0.646, 0.039], [13.75, 0, 0, 0], [14, 0, 0, 0], [14.25, 0, 0, 0], [14.5, 0, 0, 0], [14.75, 0, 0, 0], [15, 0, 0, 0], [15.25, 0, 0, 0], [15.5, 0, 0, 0], [15.75, 0, 0, 0], [16, 0, 0, 0]];
  // A portrait screen crops the 16:9 street to its middle (at 1023x1179 only u 0.27..0.73 is in view), so the
  // close part of the pass happens past the right edge: the marker then rides on the part of the tram that is
  // in view, and is always kept whole inside the frame, clear of the top bar and the stop card.
  // Otherwise it rests on the tram standing on the rails under the viaduct in the street still (02-street.png),
  // which is also where the loop starts and ends.
  const REST_AT = [0.605, 0.645];
  const SEEN_TRAM = 28; // px of tram in view before the marker leaves the rails for it
  const NUDGE_AFTER = 2500, NUDGE_FOR = 5200; // ms at the street stop before the one-time nudge, and how long it shows
  const base = new URL(String(FILM.assets || 'film/').replace(/film\/?$/, '') + 'egg/', location.href).href;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'tramEgg';
  btn.className = 'tram-egg';
  btn.hidden = true;
  btn.setAttribute('aria-label', 'Board the tram: Night Line, a hidden tram game');
  btn.innerHTML = '<span class="te-dot" aria-hidden="true"><i class="te-ico"></i></span>'
    + '<span class="te-tip" aria-hidden="true"><span class="te-board">Board the tram</span><span class="te-nudge">A tram is waiting…</span></span>';
  document.body.appendChild(btn);
  const touch = window.matchMedia ? matchMedia('(pointer: coarse)') : { matches: false };

  // The second way in, for anyone who misses the marker: a quiet row at the end of the Directory.
  const dirFoot = document.getElementById('dirFoot');
  if (dirFoot) {
    const row = document.createElement('div');
    row.className = 'dir-egg';
    row.innerHTML = '<i class="te-ico" aria-hidden="true"></i><div class="dir-txt"><b>Night Line</b><span class="mono">Hidden tram game · a pixel-art night run</span></div>'
      + '<button class="btn-ghost sm" id="dirEgg" type="button">Board the tram</button>';
    dirFoot.parentNode.insertBefore(row, dirFoot);
    row.querySelector('#dirEgg').addEventListener('click', () => {
      HUD.closeDir();
      start();
    });
  }

  function tramAt(t) {
    let i = 0;
    while (i < TRAM.length - 2 && t > TRAM[i + 1][0]) i++;
    const a = TRAM[i], b = TRAM[i + 1];
    if (t < a[0] || t > b[0] || !a[3] || !b[3]) return null;
    const k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)];
  }

  // The room the marker may use: under the top bar, above the stop card where it is in the way, inside the frame.
  const rectOf = (sel) => { const e = document.querySelector(sel); return e ? e.getBoundingClientRect() : null; };

  let shown = '', loading = false, open = false, boarded = false;
  let atStreet = 0, nudged = false, nudgeEnd = 0;
  function place() {
    requestAnimationFrame(place);
    const f = film();
    const v = f && !open && !loading && !HUD.dirOpen ? f.view() : null;
    let pos = null, cls = 'rest';
    const size = touch.matches ? 64 : 56, half = size / 2, m = 10;
    const now = performance.now();
    if (v && v.stop === 'street') {
      if (!atStreet) atStreet = now;
      const tr = v.idle && v.idle.w > 0.6 ? tramAt(v.idle.t) : null;
      if (tr) {
        const r = v.idle.rect, x = r.x + tr[0] * r.w, y = r.y + tr[1] * r.h, w = tr[2] * r.w;
        // the part of the tram that is in view
        const x0 = Math.max(m, x - w / 2), x1 = Math.min(v.vw - m, x + w / 2);
        // a small (far) tram would vanish under the ring: hover just above its roof instead
        const lift = w < 3 * size ? w * 0.8 + half + 4 : 0;
        if (x1 - x0 >= SEEN_TRAM) { pos = [(x0 + x1) / 2, y - lift]; cls = 'live'; }
      }
      const R = v.rect || (v.idle && v.idle.rect);
      if (!pos && R) pos = [R.x + REST_AT[0] * R.w, R.y + REST_AT[1] * R.h];
      if (pos) {
        const box = { top: rectOf('.top'), sheet: rectOf('#sheet'), rail: rectOf('#rail') };
        const lo = (box.top ? box.top.bottom : 0) + m + half;
        let hi = Math.min(v.sh, window.innerHeight) - m - half;
        let cx = clamp(pos[0], m + half, v.vw - m - half);
        for (const q of [box.sheet, box.rail]) {
          // keep clear of the stop card and the stop rail when they are under the marker
          if (q && q.width && cx + half > q.left - m && cx - half < q.right + m) hi = Math.min(hi, q.top - m - half);
        }
        pos = [cx, clamp(pos[1], lo, Math.max(lo, hi))];
      }
    } else atStreet = 0;
    // the one-time nudge: a few seconds after arriving at the street, the marker bounces once and says why it is there
    if (pos && !nudged && !boarded && atStreet && now - atStreet > NUDGE_AFTER) { nudged = true; nudgeEnd = now + NUDGE_FOR; }
    const nudge = !!pos && now < nudgeEnd;
    if (!pos && nudgeEnd > now) nudgeEnd = 0; // left the stop: the nudge is spent
    const tipR = !!pos && pos[0] < v.vw / 2;
    const key = pos ? `${cls}|${nudge}|${tipR}|${pos.map(Math.round).join(',')}` : '';
    if (key === shown) return;
    const wasHidden = btn.hidden;
    shown = key;
    if (!pos) { btn.hidden = true; return; }
    btn.hidden = false;
    btn.classList.toggle('live', cls === 'live');
    btn.classList.toggle('rest', cls !== 'live');
    btn.classList.toggle('nudge', nudge);
    btn.classList.toggle('tip-r', tipR);
    if (wasHidden) btn.style.transition = 'none'; // appear in place, then glide between the rails and the tram
    btn.style.transform = `translate(${Math.round(pos[0] - half)}px, ${Math.round(pos[1] - half)}px)`;
    if (wasHidden) { void btn.offsetWidth; btn.style.transition = ''; }
  }
  btn.addEventListener('click', () => start());

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = res; s.onerror = () => rej(new Error('egg ' + src));
      document.head.appendChild(s);
    });
  }

  // Board: freeze the city where it is, fetch the game, hand it what it needs from the config.
  async function start() {
    if (loading || open) return;
    loading = true;
    boarded = true;
    const y = window.scrollY, f = film();
    if (f) f.hold(true);
    html.classList.add('locked', 'egg-on');
    btn.hidden = true;
    const veil = document.createElement('div');
    veil.className = 'egg-veil';
    document.body.appendChild(veil);
    const done = () => {
      open = false;
      html.classList.remove('locked', 'egg-on');
      window.scrollTo(0, y);
      if (f) f.hold(false);
      veil.remove();
      try {
        const u = new URL(location.href);
        if (u.searchParams.has('egg')) { u.searchParams.delete('egg'); u.searchParams.delete('run'); history.replaceState(null, '', u.href); }
      } catch (e) { /* ignore */ }
      shown = '';
    };
    try {
      if (!window.TramRun) await loadScript(base + 'tram-run.js');
      open = true;
      const apps = PLACES.filter((p) => p.kind === 'app').map((p) => ({ name: p.short || p.name, color: p.color, domain: p.domain }));
      const lot = PLACE.lot, lotStop = STOPS.find((s) => s.id === 'lot');
      if (lot && lotStop) apps.push({ name: lotStop.label, color: lot.color, domain: null });
      await window.TramRun.open({
        base, reduceMotion, signs: apps, site: SITE.name, veil,
        sound: { get on() { return Sound.on; }, toggle() { const on = Sound.toggle(); HUD.setSound(on); return on; } },
        close: () => { done(); requestAnimationFrame(() => { if (!btn.hidden) btn.focus({ preventScroll: true }); }); },
      });
    } catch (e) {
      console.warn('[egg]', e.message || e);
      done();
    } finally { loading = false; }
  }

  // ?egg=tram: land on the street stop and board at once (for testing and sharing). An old &run=… is ignored.
  if (new URLSearchParams(location.search).get('egg') === 'tram') {
    const go = () => {
      if (!(window.__vc && window.__vc.ready)) { setTimeout(go, 100); return; }
      const st = window.__vc.stops && window.__vc.stops().street;
      if (film() && st != null) window.__vc.setP(st);
      setTimeout(start, 250);
    };
    go();
  }
  window.__vcEgg = { start, get open() { return open; }, get loading() { return loading; } };
  requestAnimationFrame(place);
})();

// ============================================================================
// Tram Easter egg, the part that ships with the page: a discreet hotspot on the
// tram of the street stop's idle loop, the ?egg=tram deep link, and a loader.
// The game itself (egg/tram-run.js, its pixel art in egg/px/, the interior still)
// is only fetched once the tram is clicked; see src/egg/ and README, "Tram Easter egg".
// ============================================================================
(() => {
  const html = document.documentElement;
  const film = () => (window.__vc && window.__vc.egg) || null; // footage player only (10-film.js)
  // Where the tram is in idle-street-loop.mp4 (fractions of the 1280x720 frame), from tools: it enters
  // far away at ~3.4 s, its long body passes on the right, its tail leaves frame at ~8.9 s.
  // [t s, u, v, width u]
  const TRAM = [[3.3, 0.6, 0.6, 0.06], [4.25, 0.67, 0.63, 0.17], [5, 0.76, 0.63, 0.3], [6, 0.8, 0.63, 0.36], [7, 0.82, 0.63, 0.34], [8, 0.86, 0.63, 0.26], [8.5, 0.9, 0.66, 0.17], [8.9, 0.95, 0.66, 0.08]];
  const REST_AT = [0.6, 0.6]; // where the tram first shows on the street still: a faint glint waits there
  const base = new URL(String(FILM.assets || 'film/').replace(/film\/?$/, '') + 'egg/', location.href).href;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'tramEgg';
  btn.className = 'tram-egg';
  btn.hidden = true;
  btn.setAttribute('aria-label', 'Board the tram');
  document.body.appendChild(btn);
  const touch = window.matchMedia ? matchMedia('(pointer: coarse)') : { matches: false };

  function tramAt(t) {
    if (t < TRAM[0][0] || t > TRAM[TRAM.length - 1][0]) return null;
    let i = 0;
    while (i < TRAM.length - 2 && t > TRAM[i + 1][0]) i++;
    const a = TRAM[i], b = TRAM[i + 1], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)];
  }

  let shown = '', loading = false, open = false;
  function place() {
    requestAnimationFrame(place);
    const f = film();
    const v = f && !open && !loading && !HUD.dirOpen ? f.view() : null;
    let pos = null, cls = 'rest';
    const tap = touch.matches ? 64 : 44; // the smallest target: a thumb's on a touch screen
    if (v && v.stop === 'street') {
      const tr = v.idle && v.idle.w > 0.6 ? tramAt(v.idle.t) : null;
      if (tr) {
        const r = v.idle.rect, x = r.x + tr[0] * r.w, y = r.y + tr[1] * r.h, w = tr[2] * r.w;
        const cx = clamp(x, 28, v.vw - 28), cy = clamp(y, 80, v.sh - 28);
        // on narrow screens most of the tram is past the right edge: hold the hotspot on the part in view
        pos = [cx, cy, clamp(Math.min(w, (v.vw - cx) * 2), tap, 150)];
        if (touch.matches) {
          // a phone: the target covers the part of the tram that is on screen (its nose at the right edge for
          // most of the pass), whole and thumb-sized, so a tap anywhere on the visible tram boards it
          const x0 = Math.max(0, x - w / 2), x1 = Math.min(v.vw, x + w / 2), size = clamp(x1 - x0, tap, 120);
          if (x1 > x0) pos = [clamp((x0 + x1) / 2, size / 2, v.vw - size / 2), cy, size];
        }
        cls = 'live';
      } else if (v.rect) pos = [v.rect.x + REST_AT[0] * v.rect.w, v.rect.y + REST_AT[1] * v.rect.h, tap];
      if (pos && (pos[0] < 0 || pos[0] > v.vw || pos[1] > v.sh)) pos = null;
    }
    const key = pos ? `${cls}|${pos.map(Math.round).join(',')}` : '';
    if (key === shown) return;
    shown = key;
    if (!pos) { btn.hidden = true; return; }
    btn.hidden = false;
    btn.classList.toggle('live', cls === 'live');
    btn.classList.toggle('rest', cls !== 'live');
    btn.style.transform = `translate(${Math.round(pos[0] - pos[2] / 2)}px, ${Math.round(pos[1] - pos[2] / 2)}px)`;
    btn.style.width = btn.style.height = `${Math.round(pos[2])}px`;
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

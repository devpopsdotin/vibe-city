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
  // Where the tram is in idle-street-loop.mp4 (fractions of the 1280x720 frame), from tools: it enters
  // far away at ~3.4 s, its long body passes on the right, its tail leaves frame at ~8.9 s.
  // [t s, u, v, width u]
  const TRAM = [[3.3, 0.6, 0.6, 0.06], [4.25, 0.67, 0.63, 0.17], [5, 0.76, 0.63, 0.3], [6, 0.8, 0.63, 0.36], [7, 0.82, 0.63, 0.34], [8, 0.86, 0.63, 0.26], [8.5, 0.9, 0.66, 0.17], [8.9, 0.95, 0.66, 0.08]];
  // Between passes the marker waits on the far rail where the tram first shows. A portrait screen crops the
  // 16:9 street to its middle (at 1023x1179 only u 0.27..0.73 is in view), so most of the pass happens past
  // the right edge: the marker then rides on the part of the tram that is in view, and is always kept whole
  // inside the frame, clear of the top bar and the stop card.
  const REST_AT = [0.6, 0.6];
  const SEEN_TRAM = 28; // px of tram in view before the marker leaves the rails for it
  const NUDGE_FOR = 4200; // ms the one-time nudge shows, from the moment the ride first reaches street level
  const NUDGED = 'vc-tram-nudged'; // sessionStorage: once per visit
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

  // The tram stop sign: a HUD chip under the Directory and sound buttons, from street level to the end of the ride,
  // moving or resting. At the street stop the in-scene marker takes over (the sign gives way while it is up), so
  // there is never more than one way in on screen. In the HUD's tab order right after the Directory button.
  const sign = document.createElement('button');
  sign.type = 'button';
  sign.id = 'tramSign';
  sign.className = 'tram-sign';
  sign.hidden = true;
  sign.setAttribute('aria-label', 'Board the tram: Night Line, a hidden tram game');
  sign.innerHTML = '<i class="te-ico" aria-hidden="true"></i><span class="ts-name" aria-hidden="true">Night Line</span>'
    + '<span class="te-tip" aria-hidden="true"><span class="te-board">Board the tram</span><span class="te-nudge">A tram is waiting…</span></span>';
  const topActions = document.querySelector('.top-actions');
  if (topActions) topActions.after(sign); else document.body.appendChild(sign);
  sign.addEventListener('click', () => start());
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
    if (t < TRAM[0][0] || t > TRAM[TRAM.length - 1][0]) return null;
    let i = 0;
    while (i < TRAM.length - 2 && t > TRAM[i + 1][0]) i++;
    const a = TRAM[i], b = TRAM[i + 1], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)];
  }

  // The room the marker may use: under the top bar, above the stop card where it is in the way, inside the frame.
  const rectOf = (sel) => { const e = document.querySelector(sel); return e ? e.getBoundingClientRect() : null; };

  let shown = '', signShown = '', loading = false, open = false, boarded = false;
  let nudged = false, nudgeEnd = 0, nudgeP = null;
  try { nudged = sessionStorage.getItem(NUDGED) === '1'; } catch (e) { /* storage blocked: nudge once per page load */ }
  function place() {
    requestAnimationFrame(place);
    const f = film();
    // view(true): the street hold shows the marker at once, even while the scroll is still moving
    const v = f && !open && !loading && !HUD.dirOpen ? f.view(true) : null;
    let pos = null, cls = 'rest';
    const size = touch.matches ? 64 : 56, half = size / 2, m = 10;
    const now = performance.now();
    if (v && v.stop === 'street') {
      const tr = v.resting && v.idle && v.idle.w > 0.6 ? tramAt(v.idle.t) : null;
      if (tr) {
        const r = v.idle.rect, x = r.x + tr[0] * r.w, y = r.y + tr[1] * r.h, w = tr[2] * r.w;
        // the part of the tram that is in view
        const x0 = Math.max(m, x - w / 2), x1 = Math.min(v.vw - m, x + w / 2);
        if (x1 - x0 >= SEEN_TRAM) { pos = [(x0 + x1) / 2, y]; cls = 'live'; }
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
    }
    // the sign: street level onwards, whenever the marker is not up
    const signOn = !!(v && v.street) && !pos;
    // the one-time nudge: the first time the ride reaches street level, "A tram is waiting…" for ~4 s on whichever is up
    if ((pos || signOn) && !nudged && !boarded) {
      nudged = true; nudgeEnd = now + NUDGE_FOR; nudgeP = window.__vc.info().p;
      try { sessionStorage.setItem(NUDGED, '1'); } catch (e) { /* ignore */ }
    }
    const nudge = now < nudgeEnd;
    placeSign(signOn, nudge && signOn);
    const tipR = !!pos && pos[0] < v.vw / 2;
    const key = pos ? `${cls}|${nudge}|${tipR}|${pos.map(Math.round).join(',')}` : '';
    if (key === shown) return;
    const wasHidden = btn.hidden;
    shown = key;
    if (!pos) { btn.hidden = true; btn.classList.remove('nudge'); return; }
    btn.hidden = false;
    btn.classList.toggle('live', cls === 'live');
    btn.classList.toggle('rest', cls !== 'live');
    btn.classList.toggle('nudge', nudge);
    btn.classList.toggle('tip-r', tipR);
    if (wasHidden) btn.style.transition = 'none'; // appear in place, then glide between the rails and the tram
    btn.style.transform = `translate(${Math.round(pos[0] - half)}px, ${Math.round(pos[1] - half)}px)`;
    if (wasHidden) { void btn.offsetWidth; btn.style.transition = ''; }
  }
  // The sign sits under the top bar's buttons, right-aligned with them.
  function placeSign(on, nudge) {
    const top = on && topActions ? Math.round(topActions.getBoundingClientRect().bottom + 8) : 0;
    const key = on ? `${top}|${nudge}` : '';
    if (key === signShown) return;
    signShown = key;
    if (!on) {
      if (document.activeElement === sign) sign.blur();
      sign.hidden = true;
      sign.classList.remove('nudge');
      return;
    }
    sign.hidden = false;
    sign.style.top = `${top}px`;
    sign.classList.toggle('nudge', nudge);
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
    sign.hidden = true; signShown = '';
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
      shown = ''; signShown = '';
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
        close: () => { done(); requestAnimationFrame(() => requestAnimationFrame(() => { const el = !btn.hidden ? btn : !sign.hidden ? sign : null; if (el) el.focus({ preventScroll: true }); })); },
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
  window.__vcEgg = { start, get open() { return open; }, get loading() { return loading; }, get nudgedAt() { return nudgeP; } };
  requestAnimationFrame(place);
})();

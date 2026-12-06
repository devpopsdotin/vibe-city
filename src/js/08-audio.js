// ============================================================================
// Sound: recorded rain and music (ai/audio → film/audio via tools/film_assets.py),
// mixed with Web Audio.
//   outside   a quiet wind bed high up, gone by 30 m, while rain-street rises as the camera comes
//             down, with music-street low underneath (the reserved lot has its own track)
//   inside    the building's own track plus rain on the windows, 1.5 s equal-power
//             crossfade in and out
// Off until the visitor turns it on (the choice is remembered). Nothing is fetched
// before that, and a building's track only when the building is near or entered.
// ============================================================================
const Sound = (() => {
  const KEY = 'vc-sound';
  const MASTER = 0.5; // gentle default; the files are normalised to -20 LUFS (music) and -26 LUFS (rain)
  const SKY = 'wind-sky-b'; // deep smooth wind inside the cloud
  // the sky bed is mastered 4 dB under the rain (-30 LUFS) and played lower again
  const LEVEL = { 'wind-sky-b': 0.6, 'rain-street': 1, 'rain-indoor': 0.42, 'music-street': 0.3, building: 0.7, 'music-nextapp': 0.34 };
  const TRACK = { devpops: 'music-devpops', agilestate: 'music-agilestate', knights: 'music-knightsquest', sergiu: 'music-sergiupopa', lot: 'music-nextapp' };
  const FADE = 1.5; // seconds for every crossfade between tracks
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, master = null, on = false, man = null, manReady = Promise.resolve(), lastT = -1, lastApply = 0, errors = 0;
  const voices = {}; // name → { name, gain, w, target, buf, src, state, idleAt }
  // the visitor's weather (04-weather.js): street rain louder or quieter, the sky wind a little stronger (and, in
  // strong wind, still faintly there at street level); 1 / 1 / 0 is the mix as it always was
  let wx = { rain: 1, wind: 1, floor: 0 }, thunders = 0;

  const readPref = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };
  const writePref = (v) => { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* private mode */ } };
  let wanted = readPref();

  function decode(ab) {
    return new Promise((res, rej) => {
      const p = ctx.decodeAudioData(ab, res, rej); // callback form for older Safari
      if (p && p.then) p.then(res, rej);
    });
  }
  async function fetchBuffer(name) {
    for (const ext of ['.m4a', '.mp3']) {
      try {
        const r = await fetch(filmUrl('audio/' + name + ext));
        if (!r.ok) continue;
        return await decode(await r.arrayBuffer());
      } catch (e) { /* try the next format */ }
    }
    throw new Error('audio ' + name);
  }

  function voice(name) {
    if (voices[name]) return voices[name];
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(master);
    const v = voices[name] = { name, gain: g, w: 0, target: 0, buf: null, src: null, state: 'loading', idleAt: 0 };
    Promise.all([fetchBuffer(name), manReady]).then(([buf]) => {
      if (voices[name] !== v) return;
      v.buf = buf; v.state = 'ready';
      start(v);
    }).catch(() => { v.state = 'error'; errors++; });
    return v;
  }
  function start(v) {
    if (!ctx || !v.buf || v.src) return;
    const s = ctx.createBufferSource();
    s.buffer = v.buf;
    s.loop = true;
    // Each file holds an exact loop plus its first 0.5 s again (tools/film_assets.py), because AAC/MP3
    // decoders may add encoder delay at the head and padding at the tail. Find where the loop starts
    // by matching the repeat, then loop exactly that span: no gap, no click.
    const m = man && man.audio && man.audio[v.name];
    if (m && m.loop) {
      const sr = v.buf.sampleRate, L = Math.round(m.loop * sr), d = v.buf.getChannelData(0);
      let lead = 0, best = Infinity;
      for (let k = 0, n = Math.min(4096, d.length - L - 256); k < n; k++) {
        let e = 0;
        for (let i = 0; i < 256 && e < best; i += 4) e += Math.abs(d[k + i] - d[k + L + i]);
        if (e < best) { best = e; lead = k; }
      }
      s.loopStart = lead / sr;
      s.loopEnd = (lead + L) / sr;
      s.start(0, s.loopStart);
    } else s.start(0);
    s.connect(v.gain);
    v.src = s;
  }
  function drop(v) {
    try { if (v.src) v.src.stop(); } catch (e) { /* already stopped */ }
    v.gain.disconnect();
    delete voices[v.name];
  }

  function build() {
    if (!AC) return false;
    try { ctx = new AC({ latencyHint: 'playback' }); } catch (e) { try { ctx = new AC(); } catch (e2) { return false; } }
    // iOS: play through the ring/silent switch once the visitor has asked for sound.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
    master = ctx.createGain();
    master.gain.value = 0;
    // a soft safety limiter: nothing should reach it at normal levels
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6; lim.knee.value = 6; lim.ratio.value = 8; lim.attack.value = 0.01; lim.release.value = 0.3;
    master.connect(lim).connect(ctx.destination);
    manReady = fetch(FILM.assets + 'manifest.json').then((r) => (r.ok ? r.json() : null)).then((m) => { man = m; }).catch(() => {});
    return true;
  }
  // iOS unlocks audio only inside a user gesture: resume and play one silent sample right here.
  function unlock() {
    if (!ctx) return;
    if (ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {});
    try {
      const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start(0);
    } catch (e) { /* ignore */ }
  }

  function enable(v) {
    if (v && !ctx && !build()) return false;
    on = v;
    if (ctx) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(on ? MASTER : 0, t + (on ? 0.8 : 0.3));
      if (on) unlock();
      else setTimeout(() => { if (!on && ctx) ctx.suspend().catch(() => {}); }, 400);
    }
    return on;
  }

  function toggle() {
    wanted = !on;
    writePref(wanted);
    return enable(wanted);
  }

  // A remembered "on" can only start at the visitor's first tap, click or key press.
  function arm() {
    const go = () => {
      if (wanted && !on) { enable(true); HUD.setSound(true); }
      ['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.removeEventListener(ev, go, true));
    };
    ['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, go, true));
  }

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {});
    else if (on) ctx.resume().catch(() => {});
  });

  const eqp = (w) => Math.sin(clamp(w, 0, 1) * Math.PI / 2); // equal-power fade curve

  // Called every frame by the renderer. alt in metres, insideId/nearId are place ids or null.
  function set(alt, insideId, now, nearId) {
    const dt = lastT < 0 ? 0 : clamp(now - lastT, 0, 0.25);
    lastT = now;
    if (!ctx || !on || ctx.state !== 'running') return;
    const host = (id) => (id && PLACE[id] && PLACE[id].parent) || id;
    const inside = host(insideId), near = host(nearId);
    const atLot = !inside && near === 'lot';
    // which voices should be heard, and which only need to be loaded
    const want = { [SKY]: !inside, 'rain-street': !inside, 'music-street': !inside && !atLot };
    if (near || inside) want['rain-indoor'] = !!inside; // preload by the door, play inside
    for (const id of [near, inside]) if (id && TRACK[id]) want[TRACK[id]] = !!want[TRACK[id]] || id === inside || (id === 'lot' && atLot);
    for (const name of Object.keys(want)) voice(name).target = want[name] ? 1 : 0;
    for (const name of Object.keys(voices)) if (!(name in want)) voices[name].target = 0;

    // altitude, log scale: the sky bed is full above 300 m and silent below 30 m (street level is 1.7 m),
    // the street rain comes in from 500 m down to 15 m
    const up = (lo, hi) => clamp((Math.log10(alt + 1) - Math.log10(lo + 1)) / (Math.log10(hi + 1) - Math.log10(lo + 1)), 0, 1);
    const split = { [SKY]: eqp(Math.max(up(30, 300), wx.floor)) * wx.wind, 'rain-street': eqp(1 - up(15, 500)) * wx.rain };

    const t = ctx.currentTime, apply = now - lastApply > 0.05;
    if (apply) lastApply = now;
    for (const v of Object.values(voices)) {
      v.w = v.target > v.w ? Math.min(v.target, v.w + dt / FADE) : Math.max(v.target, v.w - dt / FADE);
      const lvl = LEVEL[v.name] != null ? LEVEL[v.name] : LEVEL.building;
      const g = lvl * eqp(v.w) * (split[v.name] != null ? split[v.name] : 1);
      if (apply && Math.abs(g - v.gain.gain.value) > 1e-4) v.gain.gain.setTargetAtTime(g, t, 0.06);
      // free decoded music that has been silent for a while (a 90 s track is ~30 MB decoded)
      if (v.w === 0 && v.target === 0) { if (!v.idleAt) v.idleAt = now; else if (now - v.idleAt > 30 && v.name.startsWith('music-') && v.name !== 'music-street') drop(v); }
      else v.idleAt = 0;
    }
  }

  function weather(L) { wx = { rain: L.sndRain, wind: L.sndWind, floor: L.sndWindFloor }; }

  // Thunder after a lightning glow (09-fx.js): a low rumble made here, no file. Brown noise through a low-pass,
  // a slow swell and a long tail, `delay` s after the light (the storm is a few km away). Only with sound on.
  let rumble = null;
  function thunder(amp, delay) {
    if (!ctx || !on || ctx.state !== 'running') return;
    if (!rumble) {
      const n = Math.round(ctx.sampleRate * 4.5), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
      let last = 0;
      for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
      rumble = b;
    }
    const t = ctx.currentTime + delay, src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = rumble; src.playbackRate.value = 0.8 + Math.random() * 0.3;
    lp.type = 'lowpass'; lp.frequency.value = 150; lp.Q.value = 0.4;
    const peak = 0.55 * clamp(amp, 0, 1);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.5);
    g.gain.setTargetAtTime(peak * 0.55, t + 0.6, 0.5);
    g.gain.setTargetAtTime(0, t + 1.6, 0.8);
    src.connect(lp).connect(g).connect(master);
    src.start(t); src.stop(t + 4.4);
    thunders++;
  }

  function info() {
    return {
      on, wanted, state: ctx ? ctx.state : 'none', errors, wx, thunders,
      voices: Object.fromEntries(Object.values(voices).map((v) => [v.name, { state: v.state, w: +v.w.toFixed(3), gain: +v.gain.gain.value.toFixed(3) }])),
    };
  }

  if (wanted) arm();
  return { toggle, set, info, weather, thunder, get on() { return on; }, get wanted() { return wanted; } };
})();

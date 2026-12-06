// ============================================================================
// Weather where the visitor is (footage player only). WEATHER in 01-config.js.
//
// The page asks its own Worker (GET /api/weather, worker/index.js) once, after the first picture: the Worker reads
// the approximate location Cloudflare attaches to the request (no geolocation prompt) and returns Open-Meteo's
// current weather there. That answer becomes a state (sky, precipitation, wind, day or night), and the state a
// "look": numbers the rain/drops/snow/fog/lightning overlay (09-fx.js), the colour grade (10-film.js) and the
// sound mix (08-audio.js) read every frame. The look starts as today's (TODAY: the rainy night as it always was)
// and fades to the visitor's weather once it arrives, so nothing waits on the network and nothing changes if the
// call fails, times out, is not there (a plain static server) or is never made (Data Saver, ?weather=off).
//
// Preview without travelling (also in production, harmless): ?weather=clear|cloudy|overcast|fog|drizzle|rain|
// heavy|storm|snow, &wind=calm|breezy|strong, &time=day|night. A preview makes no API call.
// ============================================================================
const Weather = (() => {
  const Q = (() => { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(''); } })();
  const SKIES = { clear: 'clear', cloudy: 'cloudy', overcast: 'overcast', fog: 'fog' };
  const PRECIP = { drizzle: 1, rain: 1, heavy: 1, storm: 1, snow: 1 };
  const WINDS = { calm: 1, breezy: 1, strong: 1 };

  // ---------- the look: everything the overlay, grade and sound read ----------
  // TODAY is the page as it was before the weather: the overlay's rain and drops at their usual amounts, no grade.
  const TODAY = {
    rain: 1, rainLen: 1, rainSpeed: 1, rainBright: 1, drops: 1, dropBig: 0.5, splash: 0,
    slant: 0.16, gust: 0, snow: 0, fog: 0, cloud: 0, cloudSpeed: 0.3, storm: 0,
    // grade (10-film.js gradePass): screen-lift colour and amount, desaturation and dimming (CSS filter), warmth
    lift: [0, 0, 0], liftA: 0, desat: 0, dim: 0, warm: 0,
    sndRain: 1, sndWind: 1, sndWindFloor: 0,
  };
  const SLANT = { calm: 0.05, breezy: 0.16, strong: 0.36 };

  function lookOf(s) {
    const L = Object.assign({}, TODAY, { lift: TODAY.lift.slice() });
    const p = s.precip;
    // rain: amount (today = 1), streak length, speed, brightness, drops on the glass, splashes on the street
    if (p === 'none') Object.assign(L, { rain: 0, drops: 0, sndRain: s.sky === 'fog' ? 0.35 : 0.22 });
    else if (p === 'drizzle') Object.assign(L, { rain: 0.38, rainLen: 0.45, rainSpeed: 0.62, rainBright: 0.7, drops: 0.35, dropBig: 0.08, sndRain: 0.55 });
    else if (p === 'rain') Object.assign(L, { rain: 1, drops: 1 });
    else if (p === 'heavy' || p === 'storm') Object.assign(L, { rain: 4, rainLen: 1.5, rainSpeed: 1.3, rainBright: 1.35, drops: 2.4, dropBig: 0.7, splash: 1, sndRain: 1.3 });
    else if (p === 'snow') Object.assign(L, { rain: 0, drops: 0, snow: 1, sndRain: 0.12 });
    if (p === 'storm') L.storm = 1;
    // wind: slant of the rain (its sign from where it blows), gusts, clouds, the sky bed a little stronger
    const dir = s.windDir == null ? 1 : (s.windDir % 360 + 360) % 360 >= 180 ? 1 : -1; // from the west: blows to the right
    L.slant = SLANT[s.wind] * dir;
    L.gust = s.wind === 'strong' ? 1 : s.wind === 'breezy' ? 0.35 : 0;
    L.cloudSpeed = s.wind === 'strong' ? 1.6 : s.wind === 'breezy' ? 0.7 : 0.3;
    L.sndWind = s.wind === 'strong' ? 1.45 : s.wind === 'breezy' ? 1.15 : 0.85;
    L.sndWindFloor = s.wind === 'strong' ? 0.4 : s.wind === 'breezy' ? 0.15 : 0;
    // sky: clouds drifting over the high stops, fog/mist, and the grade
    if (s.sky === 'cloudy') Object.assign(L, { cloud: 0.8, lift: [26, 22, 36], liftA: 0.18 });
    if (s.sky === 'overcast' || p === 'drizzle' || p === 'rain') Object.assign(L, { cloud: 1, desat: 0.14, lift: [40, 36, 54], liftA: 0.3 });
    if (p === 'drizzle') L.fog = 0.32; // a fine mist
    if (s.sky === 'fog') Object.assign(L, { fog: 1, cloud: 0.4, desat: 0.3, lift: [120, 112, 140], liftA: 0.34 });
    if (p === 'heavy') Object.assign(L, { cloud: 0.9, fog: 0.3, desat: 0.16, dim: 0.14, lift: [10, 14, 34], liftA: 0.3 });
    if (p === 'storm') Object.assign(L, { cloud: 1, fog: 0.3, desat: 0.2, dim: 0.24, lift: [8, 12, 40], liftA: 0.35 });
    if (p === 'snow') Object.assign(L, { cloud: 0.8, fog: 0.25, desat: 0.38, lift: [140, 150, 182], liftA: 0.3 });
    if (s.sky === 'clear' && p === 'none') Object.assign(L, { cloud: 0 });
    // live visitors get the day grade only if WEATHER.day; the preview (&time=day) always shows it, to judge it
    if (s.day && (WEATHER.day || preview)) dayGrade(L, s);
    return L;
  }
  // Day on night footage (WEATHER.day). See README "Weather where you are" for how it reads.
  function dayGrade(L, s) {
    const dull = s.precip !== 'none' || s.sky === 'overcast' || s.sky === 'fog';
    L.liftA = Math.max(L.liftA, dull ? 0.5 : 0.46);
    L.lift = dull ? [150, 158, 172] : [150, 176, 214];
    L.desat = Math.max(L.desat, dull ? 0.5 : 0.36);
    L.warm = dull ? 0 : 0.18;
  }

  // ---------- state from Open-Meteo's answer ----------
  // WMO weather codes (https://open-meteo.com/en/docs): 0-1 clear, 2 partly cloudy, 3 overcast, 45/48 fog,
  // 51-57 drizzle, 61-67 rain, 71-77 snow, 80-82 showers, 85-86 snow showers, 95-99 thunderstorm.
  const WORDS = {
    0: 'clear', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog',
    51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle',
    61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain',
    71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'rain showers', 81: 'rain showers',
    82: 'violent showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm', 96: 'thunderstorm, hail', 99: 'thunderstorm, hail',
  };
  function classify(d) {
    const c = d.code | 0;
    let sky = 'overcast', precip = 'none';
    if (c <= 1) sky = 'clear';
    else if (c === 2) sky = 'cloudy';
    else if (c === 45 || c === 48) sky = 'fog';
    else if (c >= 51 && c <= 57) precip = 'drizzle';
    else if (c === 65 || c === 67 || c === 82) precip = 'heavy';
    else if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) precip = 'rain';
    else if ((c >= 71 && c <= 77) || c === 85 || c === 86) precip = 'snow';
    else if (c >= 95) precip = 'storm';
    // 2 mm or more in the last 15 minutes (about 8 mm an hour) is heavy whatever the code says
    if (precip === 'rain' && d.precip >= 2) precip = 'heavy';
    const wind = d.wind >= 29 || d.gust >= 50 ? 'strong' : d.wind >= 12 ? 'breezy' : 'calm';
    return { sky: precip === 'none' ? sky : 'overcast', precip, wind, windDir: d.windDir, day: !!d.isDay };
  }
  const NAME = { clear: 'clear', cloudy: 'partly cloudy', overcast: 'overcast', fog: 'fog', drizzle: 'drizzle', rain: 'rain', heavy: 'heavy rain', storm: 'thunderstorm', snow: 'snow' };
  function words(s, d) {
    let w = d && WORDS[d.code] ? WORDS[d.code] : NAME[s.precip !== 'none' ? s.precip : s.sky];
    if (s.wind === 'strong') w += ', windy';
    return w;
  }
  const fahrenheit = (() => { try { return /^en-US\b/.test(navigator.language || ''); } catch (e) { return false; } })();
  function line(s, d) {
    const parts = [];
    if (d) {
      if (d.city) parts.push(d.city);
      if (typeof d.temp === 'number') parts.push(Math.round(fahrenheit ? d.temp * 9 / 5 + 32 : d.temp) + '°');
    } else parts.push('Preview');
    parts.push(words(s, d));
    if (!d) parts.push(s.day ? 'day' : 'night');
    return parts.join(' · ');
  }

  // ---------- what this visit gets ----------
  const SAVE_DATA = !!((navigator.connection && navigator.connection.saveData) || (window.matchMedia && matchMedia('(prefers-reduced-data: reduce)').matches));
  const qw = (Q.get('weather') || '').toLowerCase();
  let preview = null;
  if (SKIES[qw] || PRECIP[qw]) {
    const precip = PRECIP[qw] ? qw : 'none';
    const qwind = (Q.get('wind') || '').toLowerCase();
    preview = {
      sky: SKIES[qw] || 'overcast', precip,
      wind: WINDS[qwind] ? qwind : precip === 'storm' ? 'strong' : qw === 'fog' || qw === 'snow' || qw === 'clear' ? 'calm' : 'breezy',
      windDir: 270, day: (Q.get('time') || '').toLowerCase() === 'day',
    };
  }
  const off = qw === 'off' || Q.get('fx') === 'off' || !WEATHER.on;

  let askedAfterPicture = null, state = null, data = null, look = TODAY, from = TODAY, k = 1, fadeDur = 1, status = 'today', calls = 0, text = '';
  const listeners = [];
  function arrive(s, d) {
    state = s; data = d || null;
    from = current(); look = lookOf(s); k = 0;
    fadeDur = window.__vcTest ? 0 : preview ? 0.6 : WEATHER.fadeIn;
    text = line(s, data);
    listeners.forEach((f) => f());
  }

  // After the first picture (the boot screen is gone), never before: the weather never delays the city.
  function start() {
    if (off) { status = 'off'; return; }
    if (preview) { status = 'preview'; arrive(preview, null); return; }
    if (SAVE_DATA) { status = 'save-data'; return; }
    status = 'asking'; calls++; askedAfterPicture = !!(window.__vc && window.__vc.ready);
    let done = false;
    const ac = window.AbortController ? new AbortController() : null;
    const timer = setTimeout(() => { if (!done) { done = true; status = 'timeout'; if (ac) ac.abort(); } }, WEATHER.timeout);
    fetch(WEATHER.api, { signal: ac ? ac.signal : undefined, credentials: 'omit', cache: 'default' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('http ' + r.status))))
      .then((d) => {
        if (done) return;
        done = true; clearTimeout(timer);
        if (!d || typeof d.code !== 'number') { status = 'failed'; return; }
        status = 'live';
        arrive(classify(d), d);
      })
      .catch(() => { if (!done) { done = true; clearTimeout(timer); status = 'failed'; } });
  }

  // ---------- per frame ----------
  const mix = (a, b, t) => {
    const o = {};
    for (const key in b) {
      const x = a[key], y = b[key];
      o[key] = Array.isArray(y) ? y.map((v, i) => v + (x[i] - v) * (1 - t)) : x + (y - x) * t;
    }
    return o;
  };
  let cur = TODAY;
  function current() { return cur; }
  // Advances the fade-in and returns the look for this frame (the same object while nothing changes).
  function step(dt) {
    if (k >= 1) { cur = look; return cur; }
    k = fadeDur <= 0 ? 1 : Math.min(1, k + dt / fadeDur);
    const e = k * k * (3 - 2 * k);
    cur = k >= 1 ? look : mix(from, look, e);
    return cur;
  }

  window.__vcWeather = { classify, lookOf, line, info: () => Weather.info() }; // for tools/weather_check.py
  return {
    TODAY, start, step, classify, lookOf,
    onChange(f) { listeners.push(f); },
    get state() { return state; },
    get line() { return text; },
    get fading() { return k < 1; },
    get preview() { return !!preview; },
    info: () => ({ status, calls, askedAfterPicture, state, line: text, k: +k.toFixed(3), saveData: SAVE_DATA, preview: !!preview, data }),
  };
})();

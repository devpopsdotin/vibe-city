// Vibe City's only Worker code: GET /api/weather, the weather where the visitor is.
//
// wrangler.jsonc runs this script first for /api/weather and nothing else (assets.run_worker_first); every other
// address is served from dist/ by the static assets exactly as before, without invoking this script.
//
// Where: the approximate location Cloudflare attaches to every request (request.cf: latitude, longitude, city,
// timezone; from the IP address, about city level). No browser geolocation prompt. Nothing is stored or logged:
// the coordinates are rounded to 0.1° (about 11 km) before they are used at all, as the cache key and in the
// upstream query, and only the visitor's own response carries the city name.
// What: Open-Meteo's free forecast API (no key; CC BY 4.0, credited in the page's Directory), cached per rounded
// location for 15 minutes with the Cache API (on the custom domain; workers.dev previews have no cache).
// Fails fast (3 s upstream timeout). A failure is a 200 with {"error"} (not a 5xx, which every browser logs as a
// failed request in the console); the page then keeps its usual rainy night.

const TTL = 900; // s, Open-Meteo's own update interval for "current" is 15 min
const UPSTREAM_TIMEOUT = 3000; // ms
const FIELDS = 'temperature_2m,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m';

const json = (body, status, cache) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    // the answer depends on the visitor's location: never stored by a shared cache
    'cache-control': cache || 'private, no-store',
    'x-content-type-options': 'nosniff',
  },
});

const round1 = (v) => Math.round(Number(v) * 10) / 10;

async function lookup(lat, lon, origin, ctx) {
  const key = new Request(`${origin}/api/weather/cache?lat=${lat}&lon=${lon}`);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return { data: await hit.json(), cached: true };
  }
  const q = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${FIELDS}`
    + '&daily=sunrise,sunset&timezone=auto&forecast_days=1&wind_speed_unit=kmh';
  const r = await fetch(q, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT), headers: { 'user-agent': 'vibe-city weather (https://vibecity.run)' } });
  if (!r.ok) throw new Error('upstream ' + r.status);
  const m = await r.json();
  const c = m.current || {};
  if (typeof c.weather_code !== 'number') throw new Error('upstream shape');
  const data = {
    at: c.time, tz: m.timezone || null,
    temp: c.temperature_2m, code: c.weather_code, isDay: c.is_day === 1,
    precip: c.precipitation, rain: c.rain, showers: c.showers, snow: c.snowfall,
    cloud: c.cloud_cover, wind: c.wind_speed_10m, windDir: c.wind_direction_10m, gust: c.wind_gusts_10m,
    sunrise: (m.daily && m.daily.sunrise && m.daily.sunrise[0]) || null,
    sunset: (m.daily && m.daily.sunset && m.daily.sunset[0]) || null,
  };
  if (cache) {
    const put = cache.put(key, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${TTL}` } })).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(put);
  }
  return { data, cached: false };
}

async function weather(request, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method' }, 405);
  const cf = request.cf || {};
  const lat = round1(cf.latitude), lon = round1(cf.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || cf.latitude == null || cf.longitude == null) return json({ v: 1, error: 'no location' }, 200);
  try {
    const { data, cached } = await lookup(lat, lon, new URL(request.url).origin, ctx);
    // the visitor's own city name (from their own request) goes back to them only, never into the cache
    return json({ v: 1, src: 'open-meteo', city: cf.city || null, lat, lon, cached, ...data }, 200, 'private, max-age=600');
  } catch (e) {
    return json({ v: 1, error: 'weather unavailable' }, 200);
  }
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/api/weather') return weather(request, ctx);
    // not reached in production (run_worker_first lists /api/weather only); kept so `wrangler dev` and any
    // other path that does reach the script are served exactly as the assets would be
    return env.ASSETS.fetch(request);
  },
};

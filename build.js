// Builds src/ into:
//   dist/vibe-city.html             page content for the artifact (doctype + charset, the host adds head/body)
//   dist/vibe-city-standalone.html  full HTML document for self-hosting
//   dist/index.html                 the same document, served at SITE.url
//   dist/404.html                   not-found page
//   dist/_headers                   Cloudflare response headers (from src/_headers), Workers static assets and Pages
// src/js/*.js run at load. src/js/3d/*.js (the Three.js city) are wrapped in
// bootCity3D(), which 11-boot.js calls only in ?mode=3d once three.min.js has loaded.
// The film assets (dist/film/) come from tools/film_assets.py, not from this script.
const fs = require('fs');
const path = require('path');
const src = (p) => fs.readFileSync(path.join(__dirname, 'src', p), 'utf8');
const cat = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()
  .map((f) => `// ---- ${path.relative(path.join(__dirname, 'src', 'js'), path.join(dir, f))} ----\n${fs.readFileSync(path.join(dir, f), 'utf8')}`).join('\n');
const jsDir = path.join(__dirname, 'src', 'js');
const js = `${cat(jsDir)}\n// ---- 3d/ (Three.js city, ?mode=3d) ----\nfunction bootCity3D() {\n${cat(path.join(jsDir, '3d'))}\n}`;
// Versioned film addresses. The media under dist/film/ are served with a 30-day max-age (src/_headers) and keep
// their names across footage versions, so a browser that cached an older clip or still would keep showing it.
// Every file there gets a short hash of its content, and the page asks for film/<path>?v=<hash> (filmUrl() in
// 02-util.js): a changed file gets a new address that no cache has seen, an unchanged one keeps its address and
// stays cached. Built from the files tools/film_assets.py wrote (run it first; without dist/film the table is empty
// and the page uses the bare names). manifest.json is left out: it is fetched by its name and always revalidates.
const crypto = require('crypto');
const filmDir = path.join(__dirname, 'dist', 'film');
const FILM_V = {};
(function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : 1))) {
    const f = path.join(dir, e.name), rel = path.relative(filmDir, f).split(path.sep).join('/');
    if (e.isDirectory()) walk(f);
    else if (rel !== 'manifest.json' && !rel.endsWith('.samples')) FILM_V[rel] = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 10);
  }
})(filmDir);
const bundle = `(function () {\n'use strict';\n// film/ path → content hash (build.js)\nconst FILM_V = ${JSON.stringify(FILM_V)};\n${js}\n})();`;
// SITE in 01-config.js is the one place the site's name and address are written; the static
// page gets them through {{SITE}} / {{OWNER}} / {{DESC}} / {{URL}} / {{IMAGE}} placeholders.
const cfg = src('js/01-config.js');
const field = (k) => { const m = cfg.match(new RegExp(`const SITE = \\{[\\s\\S]*?\\b${k}: '([^']+)'`)); if (!m) throw new Error(`SITE.${k} not found in 01-config.js`); return m[1]; };
const htmlEsc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const siteUrl = new URL(field('url'));
if (siteUrl.protocol !== 'https:' || siteUrl.pathname !== '/' || /\/$/.test(field('url'))) throw new Error('SITE.url must be https://host with no path or trailing slash');
const SITE_NAME = htmlEsc(field('name')), OWNER = htmlEsc(field('owner')), DESC = htmlEsc(field('description'));
const URL_ = htmlEsc(siteUrl.origin + '/'), IMAGE = htmlEsc(new URL(field('image'), siteUrl.origin + '/').href);
// The tram Easter egg's marker icon (tools/egg_icon.py, 747 bytes), inlined so nothing under egg/ is fetched before boarding.
const TRAM_ICON = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'src', 'img', 'tram-icon.png')).toString('base64');
const page = src('shell.html').replace(/\{\{SITE\}\}/g, SITE_NAME).replace(/\{\{OWNER\}\}/g, OWNER)
  .replace(/\{\{DESC\}\}/g, DESC).replace(/\{\{URL\}\}/g, URL_).replace(/\{\{IMAGE\}\}/g, IMAGE)
  .replace('/*@CSS*/', () => src('style.css').replace(/@TRAM_ICON@/g, TRAM_ICON))
  .replace('/*@JS*/', () => bundle);
const [headPart, bodyPart] = page.split('<!--@BODY-->');
const standalone = `<!doctype html>\n<html lang="en">\n<head>\n${headPart.trim()}\n</head>\n<body>\n${bodyPart.trim()}\n</body>\n</html>\n`;
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
// Both pages start with a doctype and <meta charset="utf-8"> (first line of shell.html): a server that sends
// text/html without a charset (python -m http.server does) would otherwise decode ↗ · ș as Windows-1252.
fs.writeFileSync(path.join(__dirname, 'dist', 'vibe-city.html'), `<!doctype html>\n${page.replace('<!--@BODY-->', '')}`);
fs.writeFileSync(path.join(__dirname, 'dist', 'vibe-city-standalone.html'), standalone);
// SITE.url serves the standalone page at its root.
fs.writeFileSync(path.join(__dirname, 'dist', 'index.html'), standalone);
// Not-found page (wrangler.jsonc: not_found_handling "404-page"; Pages serves a top-level 404.html on its own).
fs.writeFileSync(path.join(__dirname, 'dist', '404.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Not found · ${SITE_NAME}</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#07060d;color:#e8e4f4;font:16px/1.5 system-ui,sans-serif;text-align:center}a{color:#ff3fa4}</style>
</head>
<body>
<main><h1>Off the map</h1><p>This street isn't in ${SITE_NAME}. <a href="${URL_}">Back to the city</a></p></main>
</body>
</html>
`);
// Response headers for Cloudflare Workers static assets and Pages (charset, media caching); deploy/deploy.sh leaves it off the droplet.
fs.copyFileSync(path.join(__dirname, 'src', '_headers'), path.join(__dirname, 'dist', '_headers'));
fs.writeFileSync(path.join(__dirname, 'dist', '_bundle_check.js'), bundle);
console.log('built', (page.length / 1024).toFixed(1) + ' KB,', Object.keys(FILM_V).length, 'versioned film files');
// Tram Easter egg (src/egg/): the game, its config, its pixel art and the interior still are copied as they are and
// fetched only after the visitor boards the tram (src/js/12-egg.js), so the page itself stays the same size.
fs.rmSync(path.join(__dirname, 'dist', 'egg'), { recursive: true, force: true }); // no files left over from an earlier build
fs.cpSync(path.join(__dirname, 'src', 'egg'), path.join(__dirname, 'dist', 'egg'), { recursive: true });

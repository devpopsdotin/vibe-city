// Builds src/ into:
//   dist/vibe-city.html             page content for the artifact (doctype + charset, the host adds head/body)
//   dist/vibe-city-standalone.html  full HTML document for self-hosting
//   dist/index.html                 the same document, served at SITE.url
//   dist/_headers                   Cloudflare Pages response headers (from src/_headers)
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
const bundle = `(function () {\n'use strict';\n${js}\n})();`;
// SITE in 01-config.js is the one place the site's name and address are written; the static
// page gets them through {{SITE}} / {{OWNER}} / {{DESC}} / {{URL}} / {{IMAGE}} placeholders.
const cfg = src('js/01-config.js');
const field = (k) => { const m = cfg.match(new RegExp(`const SITE = \\{[\\s\\S]*?\\b${k}: '([^']+)'`)); if (!m) throw new Error(`SITE.${k} not found in 01-config.js`); return m[1]; };
const htmlEsc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const siteUrl = new URL(field('url'));
if (siteUrl.protocol !== 'https:' || siteUrl.pathname !== '/' || /\/$/.test(field('url'))) throw new Error('SITE.url must be https://host with no path or trailing slash');
const SITE_NAME = htmlEsc(field('name')), OWNER = htmlEsc(field('owner')), DESC = htmlEsc(field('description'));
const URL_ = htmlEsc(siteUrl.origin + '/'), IMAGE = htmlEsc(new URL(field('image'), siteUrl.origin + '/').href);
const page = src('shell.html').replace(/\{\{SITE\}\}/g, SITE_NAME).replace(/\{\{OWNER\}\}/g, OWNER)
  .replace(/\{\{DESC\}\}/g, DESC).replace(/\{\{URL\}\}/g, URL_).replace(/\{\{IMAGE\}\}/g, IMAGE)
  .replace('/*@CSS*/', () => src('style.css'))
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
// Response headers for Cloudflare Pages (charset, media caching); deploy/deploy.sh leaves it off the droplet.
fs.copyFileSync(path.join(__dirname, 'src', '_headers'), path.join(__dirname, 'dist', '_headers'));
fs.writeFileSync(path.join(__dirname, 'dist', '_bundle_check.js'), bundle);
console.log('built', (page.length / 1024).toFixed(1) + ' KB');

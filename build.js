// Builds src/ into:
//   dist/vibe-city.html             page content for the artifact (the host adds doctype/head/body)
//   dist/vibe-city-standalone.html  full HTML document for self-hosting
const fs = require('fs');
const path = require('path');
const src = (p) => fs.readFileSync(path.join(__dirname, 'src', p), 'utf8');
const jsDir = path.join(__dirname, 'src', 'js');
const js = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).sort()
  .map((f) => `// ---- ${f} ----\n${fs.readFileSync(path.join(jsDir, f), 'utf8')}`).join('\n');
const bundle = `(function () {\n'use strict';\n${js}\n})();`;
const page = src('shell.html')
  .replace('/*@CSS*/', () => src('style.css'))
  .replace('/*@JS*/', () => bundle);
const [headPart, bodyPart] = page.split('<!--@BODY-->');
const standalone = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n${headPart.trim()}\n</head>\n<body>\n${bodyPart.trim()}\n</body>\n</html>\n`;
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'vibe-city.html'), page.replace('<!--@BODY-->', ''));
fs.writeFileSync(path.join(__dirname, 'dist', 'vibe-city-standalone.html'), standalone);
fs.writeFileSync(path.join(__dirname, 'dist', '_bundle_check.js'), bundle);
console.log('built', (page.length / 1024).toFixed(1) + ' KB');

// ============================================================================
// Boot: pick the renderer and wire the shared HUD to it.
//   default      AI footage player (10-film.js), 2D canvas only
//   ?mode=stills the same ride, keyframe stills only (also used for reduced motion)
//   ?mode=3d     the Three.js city (3d/*.js), three.min.js is loaded on demand
// ============================================================================
const APP = {};
function initUI(h) {
  Object.assign(APP, h);
  HUD.init({ travel: (p) => APP.travel(p), enter: (id) => APP.enter(id), go: (id) => APP.go(id) });
  Interior.init({ exit: () => APP.exit(), hop: (id) => APP.hop(id) });
}
document.getElementById('soundBtn').addEventListener('click', () => HUD.setSound(Sound.toggle()));
HUD.setSound(Sound.wanted); // a remembered "on" starts at the first tap (browsers need a gesture)
document.getElementById('brand').addEventListener('click', (e) => { e.preventDefault(); if (APP.travel) APP.travel(0); });

const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
const MODE = (new URLSearchParams(location.search).get('mode') || 'film').toLowerCase();
if (MODE === '3d') {
  const s = document.createElement('script');
  s.src = THREE_URL;
  s.onload = () => bootCity3D();
  s.onerror = () => bootFilm(); // no CDN: the footage player has no dependencies
  document.head.appendChild(s);
} else bootFilm();
window.__vcSound = () => Sound.info(); // read-only mixer state, for tools/functional.py

// Boot screen: wordmark + bar until the first frame of the city is drawn (or 9 s, whichever is first).
{
  const t0 = performance.now();
  const done = () => document.documentElement.classList.add('booted');
  const wait = () => (window.__vc && window.__vc.ready) || performance.now() - t0 > 9000 ? setTimeout(done, 120) : requestAnimationFrame(wait);
  wait();
}

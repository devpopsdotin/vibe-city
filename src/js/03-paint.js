// ============================================================================
// Canvas painters for signs, street screens and holograms. Every painter re-runs
// once web fonts load. Signs are drawn on black because they render additively.
// ============================================================================
const F_NEON = '"Tilt Neon", "Chakra Petch", system-ui, sans-serif';
const F_COND = '"Teko", "Arial Narrow", "Roboto Condensed", sans-serif';
const F_HEAD = '"Oxanium", "Chakra Petch", system-ui, sans-serif';
const F_BODY = '"Chakra Petch", system-ui, sans-serif';
const F_MONO = '"JetBrains Mono", ui-monospace, monospace';
const F_JP = '"Dela Gothic One", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", sans-serif';
const PAINTERS = [];
let MAX_ANISO = 1;

function canvasTex(w, h, paint, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = MAX_ANISO;
  if (opts.wrap) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const redraw = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = opts.bg || '#000';
    ctx.fillRect(0, 0, w, h);
    paint(ctx, w, h);
    tex.needsUpdate = true;
  };
  redraw();
  if (!opts.static) PAINTERS.push(redraw);
  return tex;
}

function setFont(ctx, size, font, weight, track) {
  ctx.font = `${weight || 400} ${Math.round(size)}px ${font}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = (track || 0) + 'px';
}
function fitFont(ctx, text, size, font, weight, track, maxW) {
  let s = size;
  setFont(ctx, s, font, weight, track);
  while (maxW && s > 8 && ctx.measureText(text).width > maxW) { s *= 0.94; setFont(ctx, s, font, weight, track); }
  return s;
}

function neonText(ctx, text, x, y, o) {
  const color = o.color;
  ctx.save();
  const size = fitFont(ctx, text, o.size, o.font || F_NEON, o.weight, o.track, o.maxW);
  ctx.textAlign = o.align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.shadowColor = color;
  if (o.glow !== false) {
    ctx.shadowBlur = size * 0.45; ctx.globalAlpha = 0.85; ctx.fillText(text, x, y);
    ctx.shadowBlur = size * 0.16; ctx.globalAlpha = 1; ctx.fillText(text, x, y);
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = o.core || mixWhite(color, 0.6);
  ctx.fillText(text, x, y);
  ctx.restore();
}

function neonStroke(ctx, color, lw, pathFn) {
  ctx.save();
  ctx.strokeStyle = color; ctx.shadowColor = color; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.lineWidth = lw; ctx.shadowBlur = lw * 5; ctx.globalAlpha = 0.9;
  ctx.beginPath(); pathFn(ctx); ctx.stroke();
  ctx.shadowBlur = lw * 1.5; ctx.globalAlpha = 1; ctx.stroke();
  ctx.shadowBlur = 0; ctx.lineWidth = lw * 0.45; ctx.strokeStyle = mixWhite(color, 0.7); ctx.stroke();
  ctx.restore();
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}
// Cut top-left and bottom-right corners, the house shape of every panel in the city.
function chamferPath(ctx, x, y, w, h, c) {
  ctx.moveTo(x + c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + c); ctx.closePath();
}

// Vertical stack of characters. In vertical Japanese the long-vowel mark stands upright.
function stackText(ctx, text, cx, top, bottom, o) {
  const chars = [...text];
  const step = (bottom - top) / chars.length;
  const size = Math.min(o.maxSize || 96, step * 0.92);
  chars.forEach((ch, i) => {
    if (ch === ' ') return;
    const y = top + step * (i + 0.5);
    if (ch === 'ー') {
      ctx.save(); ctx.translate(cx, y); ctx.rotate(Math.PI / 2);
      neonText(ctx, ch, 0, 0, { size, color: o.color, font: o.font, weight: o.weight });
      ctx.restore();
    } else neonText(ctx, ch, cx, y, { size, color: o.color, font: o.font, weight: o.weight });
  });
}

function rotText(ctx, text, cx, cy, len, o) {
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(-Math.PI / 2);
  neonText(ctx, text, 0, 0, { size: o.size, color: o.color, font: o.font, weight: o.weight, track: o.track, maxW: len });
  ctx.restore();
}

// Vertical blade sign: optional cross or shield badge, Japanese on top, Romanian below.
function bladeTex(o) {
  const W = 128, H = o.tall ? 1024 : 640, C = o.color;
  return canvasTex(W, H, (ctx) => {
    neonStroke(ctx, C, 4, (c) => chamferPath(c, 9, 9, W - 18, H - 18, 18));
    let top = 30; const bottom = H - 30;
    if (o.cross) {
      const s = 30, cx = W / 2, cy = 78;
      ctx.save(); ctx.fillStyle = C; ctx.shadowColor = C; ctx.shadowBlur = 26;
      ctx.fillRect(cx - s / 3, cy - s, (2 * s) / 3, 2 * s); ctx.fillRect(cx - s, cy - s / 3, 2 * s, (2 * s) / 3);
      ctx.shadowBlur = 0; ctx.fillStyle = mixWhite(C, 0.55);
      ctx.fillRect(cx - s / 3 + 4, cy - s + 4, (2 * s) / 3 - 8, 2 * s - 8); ctx.fillRect(cx - s + 4, cy - s / 3 + 4, 2 * s - 8, (2 * s) / 3 - 8);
      ctx.restore();
      top = 132;
    }
    if (o.shield) {
      const cx = W / 2, cy = 74;
      neonStroke(ctx, C, 4, (c) => {
        c.moveTo(cx - 38, cy - 42); c.lineTo(cx + 38, cy - 42); c.lineTo(cx + 38, cy + 2);
        c.quadraticCurveTo(cx + 36, cy + 34, cx, cy + 52); c.quadraticCurveTo(cx - 36, cy + 34, cx - 38, cy + 2); c.closePath();
      });
      neonStroke(ctx, C, 3, (c) => { c.moveTo(cx - 20, cy - 22); c.lineTo(cx + 20, cy + 22); c.moveTo(cx + 20, cy - 22); c.lineTo(cx - 20, cy + 22); });
      top = 150;
    }
    if (o.header) {
      neonText(ctx, o.header, W / 2, top + 16, { size: 26, color: o.headerColor || C, font: F_HEAD, weight: 700, maxW: W - 30 });
      top += 46;
    }
    if (o.jp) {
      const n = [...o.jp].length;
      const seg = Math.min(n * 80, (bottom - top) * 0.58);
      stackText(ctx, o.jp, W / 2, top, top + seg, { color: C, font: F_JP, maxSize: 74 });
      top += seg + 8;
      ctx.save(); ctx.fillStyle = C; ctx.shadowColor = C; ctx.shadowBlur = 8;
      ctx.fillRect(30, top, W - 60, 3); ctx.restore();
      top += 14;
    }
    if (o.text) {
      if (o.stack) stackText(ctx, o.text, W / 2, top, bottom, { color: C, font: F_NEON, maxSize: 96 });
      else rotText(ctx, o.text, W / 2, (top + bottom) / 2, bottom - top - 8, { color: C, font: F_COND, weight: 600, size: 104, track: 2 });
    }
  });
}

// Generic horizontal sign. lines: [{ text, size, color, font, weight, y (0..1), track }]
function wideTex(W, H, lines, opts = {}) {
  return canvasTex(W, H, (ctx) => {
    if (opts.frame) neonStroke(ctx, opts.frame, opts.frameW || 5, (c) => chamferPath(c, 10, 10, W - 20, H - 20, opts.cut || 22));
    for (const l of lines) {
      neonText(ctx, l.text, W / 2, H * l.y, {
        size: l.size, color: l.color, font: l.font || F_NEON, weight: l.weight, track: l.track,
        maxW: W - (opts.pad || 60), glow: l.glow, core: l.core,
      });
    }
  });
}

function cardsTex(color) {
  return canvasTex(1024, 512, (ctx) => {
    neonText(ctx, 'AGILE STATE', 512, 74, { size: 104, color, font: F_NEON, track: 6, maxW: 900 });
    ['1', '2', '3', '5', '8'].forEach((v, i) => {
      ctx.save();
      ctx.translate(512, 700); ctx.rotate((i - 2) * 11 * D2R); ctx.translate(0, -430);
      neonStroke(ctx, color, 5, (c) => roundRectPath(c, -66, -98, 132, 196, 16));
      neonText(ctx, v, 0, 8, { size: 128, color: i === 3 ? '#ffffff' : color, font: F_HEAD, weight: 800, core: i === 3 ? '#ffffff' : undefined });
      ctx.restore();
    });
  });
}

function gateTex(color) {
  return canvasTex(256, 512, (ctx) => {
    const x0 = 22, x1 = 234, base = 512, spring = 276, r = (x1 - x0) / 2;
    ctx.save();
    const g = ctx.createLinearGradient(0, base, 0, spring - r);
    g.addColorStop(0, rgba(color, 0.6)); g.addColorStop(1, rgba(color, 0.05));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x0, base); ctx.lineTo(x0, spring); ctx.arc(128, spring, r, Math.PI, 0); ctx.lineTo(x1, base); ctx.closePath(); ctx.fill();
    ctx.restore();
    neonStroke(ctx, color, 6, (c) => { c.moveTo(x0, base); c.lineTo(x0, spring); c.arc(128, spring, r, Math.PI, 0); c.lineTo(x1, base); });
    neonStroke(ctx, color, 3, (c) => { c.moveTo(x0 - 12, base); c.lineTo(x0 - 12, spring); c.arc(128, spring, r + 12, Math.PI, 0); c.lineTo(x1 + 12, base); });
  });
}

function hazardBand(ctx, y, W, h, color) {
  ctx.save();
  ctx.beginPath(); ctx.rect(0, y, W, h); ctx.clip();
  ctx.fillStyle = rgba(color, 0.8);
  for (let x = -40; x < W + 40; x += 2 * h) { ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + h, y); ctx.lineTo(x + 2 * h, y); ctx.lineTo(x + h, y + h); ctx.fill(); }
  ctx.restore();
}

function fenceTex(color) {
  return canvasTex(2048, 128, (ctx, W, H) => {
    hazardBand(ctx, 0, W, 18, color);
    hazardBand(ctx, H - 18, W, 18, color);
    const msg = 'LOT REZERVAT  ·  THE NEXT APP MOVES IN HERE  ·  BD. VIBE 5';
    neonText(ctx, msg, W * 0.25, H / 2 + 3, { size: 62, color, font: F_COND, weight: 600, track: 3, maxW: W * 0.45 });
    neonText(ctx, msg, W * 0.75, H / 2 + 3, { size: 62, color, font: F_COND, weight: 600, track: 3, maxW: W * 0.45 });
  });
}

function plateTex() {
  return canvasTex(512, 128, (ctx, W, H) => {
    ctx.fillStyle = '#163f99'; ctx.beginPath(); roundRectPath(ctx, 4, 4, W - 8, H - 8, 14); ctx.fill();
    ctx.strokeStyle = '#dfe8ff'; ctx.lineWidth = 5; ctx.beginPath(); roundRectPath(ctx, 12, 12, W - 24, H - 24, 10); ctx.stroke();
    ctx.fillStyle = '#f2f6ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    setFont(ctx, 46, F_BODY, 600, 0); ctx.fillText('Bulevardul VIBE', W / 2, 54);
    setFont(ctx, 22, F_MONO, 400, 2); ctx.fillText('SECTOR 7', W / 2, 96);
  });
}

function kioskTex() {
  return canvasTex(512, 256, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(255,214,236,0.55)'); g.addColorStop(1, 'rgba(255,150,200,0.25)');
    ctx.fillStyle = g; ctx.fillRect(8, 8, W - 16, H - 16);
    const R = rng(7);
    for (let s = 0; s < 3; s++) {
      const y = 70 + s * 64;
      ctx.fillStyle = 'rgba(40,20,50,0.9)'; ctx.fillRect(8, y, W - 16, 6);
      for (let x = 18; x < W - 24; x += 14 + R() * 10) {
        const hh = 18 + R() * 26;
        ctx.fillStyle = ['#ff2a6d', '#f3e600', '#33f0ff', '#ff8fd8', '#9cff6b', '#ffffff'][Math.floor(R() * 6)];
        ctx.globalAlpha = 0.75; ctx.fillRect(x, y - hh, 9, hh); ctx.globalAlpha = 1;
      }
    }
    ctx.fillStyle = 'rgba(20,12,28,0.95)'; ctx.fillRect(0, 0, W, 8); ctx.fillRect(0, H - 8, W, 8); ctx.fillRect(W / 2 - 3, 0, 6, H);
  });
}

function tramSideTex() {
  return canvasTex(1024, 128, (ctx, W, H) => {
    ctx.fillStyle = '#1a1626'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#f3e600'; ctx.fillRect(0, H - 22, W, 6);
    ctx.fillStyle = '#2c2440'; ctx.fillRect(0, 10, W, 4);
    let x = 26;
    for (let i = 0; i < 22; i++) {
      if (i % 5 === 2) { ctx.fillStyle = '#3a3050'; ctx.fillRect(x, 24, 34, 80); x += 46; continue; }
      const g = ctx.createLinearGradient(0, 24, 0, 84);
      g.addColorStop(0, '#b86a92'); g.addColorStop(1, '#8a3d6c');
      ctx.fillStyle = g; ctx.fillRect(x, 24, 34, 58);
      x += 44;
    }
    setFont(ctx, 30, F_COND, 600, 1); ctx.fillStyle = '#fff38a'; ctx.textBaseline = 'middle'; ctx.fillText('41', W - 54, 100);
  }, { bg: '#1a1626' });
}

function tramFrontTex() {
  return canvasTex(256, 256, (ctx, W, H) => {
    ctx.fillStyle = '#1a1626'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#0d0a14'; ctx.fillRect(24, 20, W - 48, 44);
    neonText(ctx, '41  VIBE CITY', W / 2, 43, { size: 30, color: '#f3e600', font: F_COND, weight: 600, glow: false, core: '#fff38a' });
    const g = ctx.createLinearGradient(0, 74, 0, 170);
    g.addColorStop(0, '#3a2650'); g.addColorStop(1, '#a8507e');
    ctx.fillStyle = g; ctx.fillRect(30, 74, W - 60, 96);
    ctx.fillStyle = '#f3e600'; ctx.fillRect(0, H - 40, W, 6);
  }, { bg: '#1a1626' });
}

function trainSideTex() {
  return canvasTex(1024, 128, (ctx, W, H) => {
    ctx.fillStyle = '#16121f'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ff2a6d'; ctx.fillRect(0, H - 26, W, 5);
    ctx.fillStyle = '#33f0ff'; ctx.fillRect(0, 14, W, 3);
    let x = 20;
    for (let i = 0; i < 16; i++) {
      const g = ctx.createLinearGradient(0, 30, 0, 92);
      g.addColorStop(0, '#9fdbe6'); g.addColorStop(1, '#4fa8c0');
      ctx.fillStyle = i % 4 === 3 ? '#2a2238' : g;
      ctx.fillRect(x, 30, 48, 62); x += 63;
    }
  }, { bg: '#16121f' });
}

function doorGlowTex(color) {
  return canvasTex(64, 128, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, H, 0, 0);
    g.addColorStop(0, mixWhite(color, 0.5)); g.addColorStop(0.55, color); g.addColorStop(1, rgba(color, 0.15));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  });
}

// ---------------------------------------------------------------------------
// Street screens: portrait ads with a glitch cut between them
// ---------------------------------------------------------------------------
function barcode(ctx, x, y, w, h, color, seed) {
  const R = rng(seed);
  ctx.fillStyle = color;
  for (let px = x; px < x + w;) { const bw = 1 + Math.floor(R() * 3); if (R() > 0.4) ctx.fillRect(px, y, bw, h); px += bw + 1; }
}

function paintAd(ctx, W, H, ad, glitch) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const C = ad.color, u = W / 384;
  const solid = ad.style === 'solid';
  if (solid) { ctx.fillStyle = rgba(C, 0.8); ctx.beginPath(); chamferPath(ctx, 14 * u, 14 * u, W - 28 * u, H - 28 * u, 24 * u); ctx.fill(); }
  neonStroke(ctx, C, 3 * u, (c) => chamferPath(c, 8 * u, 8 * u, W - 16 * u, H - 16 * u, 28 * u));
  const ink = solid ? '#07060d' : C;
  // kicker tab
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  setFont(ctx, 22 * u, F_HEAD, 700, 3 * u);
  const kw = Math.min(ctx.measureText(ad.kicker).width, W - 110 * u);
  if (solid) { ctx.fillStyle = '#07060d'; ctx.fillRect(30 * u, 34 * u, kw + 24 * u, 34 * u); ctx.fillStyle = C; }
  else { ctx.fillStyle = C; ctx.fillRect(30 * u, 34 * u, kw + 24 * u, 34 * u); ctx.fillStyle = '#07060d'; }
  fitFont(ctx, ad.kicker, 22 * u, F_HEAD, 700, 3 * u, W - 110 * u);
  ctx.fillText(ad.kicker, 42 * u, 52 * u);
  barcode(ctx, W - 76 * u, 38 * u, 46 * u, 26 * u, solid ? '#07060d' : rgba(C, 0.7), ad.kicker.length * 7);
  // headline
  const lines = ad.big.split('\n');
  const maxW = (ad.jp ? W - 120 * u : W - 64 * u);
  let size = 96 * u;
  ctx.textAlign = 'left';
  for (const l of lines) size = Math.min(size, fitFont(ctx, l, 96 * u, F_HEAD, 800, 1 * u, maxW));
  const lh = size * 0.98;
  let y = 128 * u + size * 0.5;
  for (const l of lines) {
    if (solid) { setFont(ctx, size, F_HEAD, 800, 1 * u); ctx.fillStyle = ink; ctx.fillText(l, 32 * u, y); }
    else neonText(ctx, l, 32 * u, y, { size, color: C, font: F_HEAD, weight: 800, track: 1 * u, align: 'left' });
    y += lh;
  }
  // poker card
  if (ad.style === 'card') {
    const cw = 120 * u, ch = 176 * u, cx = W / 2 - cw / 2, cy = y + 6 * u;
    neonStroke(ctx, C, 4 * u, (c) => roundRectPath(c, cx, cy, cw, ch, 14 * u));
    neonText(ctx, ad.card, W / 2, cy + ch / 2 + 6 * u, { size: 110 * u, color: '#ffffff', font: F_HEAD, weight: 800, core: '#ffffff' });
    y = cy + ch + 34 * u;
  } else y += 12 * u;
  // small line
  ctx.textAlign = 'left';
  if (solid) { setFont(ctx, 20 * u, F_MONO, 600, 2 * u); ctx.fillStyle = ink; fitFont(ctx, ad.small, 20 * u, F_MONO, 600, 2 * u, maxW); ctx.fillText(ad.small, 32 * u, y); }
  else neonText(ctx, ad.small, 32 * u, y, { size: 20 * u, color: mixWhite(C, 0.3), font: F_MONO, weight: 600, track: 2 * u, align: 'left', maxW, glow: false });
  // Japanese down the right edge
  if (ad.jp) stackText(ctx, ad.jp, W - 50 * u, 110 * u, H - 120 * u, { color: C, font: F_JP, maxSize: 64 * u });
  // footer
  ctx.fillStyle = solid ? '#07060d' : C;
  ctx.fillRect(32 * u, H - 86 * u, W - 64 * u, 2 * u);
  ctx.textAlign = 'left';
  setFont(ctx, 26 * u, F_MONO, 600, 1 * u);
  ctx.fillStyle = solid ? '#07060d' : mixWhite(C, 0.35);
  fitFont(ctx, ad.foot + '  ↗', 26 * u, F_MONO, 600, 1 * u, W - 64 * u);
  ctx.fillText(ad.foot + '  ↗', 32 * u, H - 52 * u);
  // scanlines
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let sy = 0; sy < H; sy += 4) ctx.fillRect(0, sy, W, 1);
  // glitch cut: torn slices and colour bars
  if (glitch) {
    const R = rng((Math.random() * 1e9) | 0);
    for (let k = 0; k < 7; k++) {
      const sy = Math.floor(R() * H), sh = 6 + Math.floor(R() * 40), dx = Math.floor((R() - 0.5) * 90 * u);
      ctx.drawImage(ctx.canvas, 0, sy, W, sh, dx, sy, W, sh);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 4; k++) { ctx.fillStyle = k % 2 ? 'rgba(51,240,255,0.5)' : 'rgba(255,42,109,0.5)'; ctx.fillRect(0, R() * H, W, 3 + R() * 10); }
    ctx.globalCompositeOperation = 'source-over';
  }
}

function billboard(ads, start, W = 384, H = 576) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = MAX_ANISO;
  const B = { tex, k: start % ads.length, glitch: false };
  B.draw = () => { paintAd(ctx, W, H, ads[B.k], B.glitch); tex.needsUpdate = true; };
  B.next = () => { B.k = (B.k + 1) % ads.length; };
  B.draw();
  PAINTERS.push(B.draw);
  return B;
}

// ---------------------------------------------------------------------------
// Hologram art: drawn white on black and tinted in the shader
// ---------------------------------------------------------------------------
function tickerTex(text) {
  return canvasTex(2048, 128, (ctx, W, H) => {
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.6; ctx.fillRect(0, 8, W, 3); ctx.fillRect(0, H - 11, W, 3); ctx.globalAlpha = 1;
    setFont(ctx, 70, F_HEAD, 700, 6);
    const unit = ctx.measureText(text).width;
    const n = Math.max(1, Math.round(W / unit));
    ctx.save();
    ctx.scale(W / (n * unit), 1);
    for (let k = 0; k < n; k++) neonText(ctx, text, k * unit, H / 2 + 2, { size: 70, color: '#ffffff', font: F_HEAD, weight: 700, track: 6, align: 'left', core: '#ffffff' });
    ctx.restore();
  }, { wrap: true });
}

function holoCardTex() {
  return canvasTex(256, 384, (ctx, W, H) => {
    neonStroke(ctx, '#ffffff', 5, (c) => roundRectPath(c, 14, 14, W - 28, H - 28, 22));
    neonStroke(ctx, '#ffffff', 2, (c) => roundRectPath(c, 32, 32, W - 64, H - 64, 14));
    neonText(ctx, '5', W / 2, H / 2 - 6, { size: 200, color: '#ffffff', font: F_HEAD, weight: 800, core: '#ffffff' });
    neonText(ctx, 'STORY POINTS', W / 2, H / 2 + 112, { size: 19, color: '#ffffff', font: F_MONO, weight: 600, track: 3 });
    neonText(ctx, '5', 56, 62, { size: 34, color: '#ffffff', font: F_HEAD, weight: 700 });
    ctx.save(); ctx.translate(W - 56, H - 62); ctx.rotate(Math.PI);
    neonText(ctx, '5', 0, 0, { size: 34, color: '#ffffff', font: F_HEAD, weight: 700 });
    ctx.restore();
  });
}

function holoShieldTex() {
  return canvasTex(256, 320, (ctx, W) => {
    const cx = W / 2;
    neonStroke(ctx, '#ffffff', 6, (c) => {
      c.moveTo(cx - 100, 24); c.lineTo(cx + 100, 24); c.lineTo(cx + 100, 140);
      c.quadraticCurveTo(cx + 94, 238, cx, 296); c.quadraticCurveTo(cx - 94, 238, cx - 100, 140); c.closePath();
    });
    neonStroke(ctx, '#ffffff', 5, (c) => {
      c.moveTo(cx - 56, 70); c.lineTo(cx + 56, 210); c.moveTo(cx + 56, 70); c.lineTo(cx - 56, 210);
      c.moveTo(cx - 74, 180); c.lineTo(cx - 34, 220); c.moveTo(cx + 74, 180); c.lineTo(cx + 34, 220);
    });
    neonText(ctx, 'K9TS', cx, 252, { size: 40, color: '#ffffff', font: F_HEAD, weight: 800, track: 4 });
  });
}

function holoLotTex() {
  return canvasTex(512, 160, (ctx, W, H) => {
    hazardBand(ctx, 6, W, 16, '#ffffff');
    hazardBand(ctx, H - 22, W, 16, '#ffffff');
    neonText(ctx, 'NEXT APP', W / 2, 66, { size: 70, color: '#ffffff', font: F_HEAD, weight: 800, track: 8, maxW: W - 40 });
    neonText(ctx, 'LOT REZERVAT · BD. VIBE 5', W / 2, 114, { size: 24, color: '#ffffff', font: F_MONO, weight: 600, track: 3, maxW: W - 40 });
  });
}

// Tileable value-noise texture for the cloud deck.
function smogTex() {
  const N = 256, img = new Uint8ClampedArray(N * N * 4);
  const R = rng(99);
  const octs = [4, 8, 16, 32, 64].map((g) => ({ g, v: Array.from({ length: g * g }, R) }));
  const sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0, amp = 0.5, tot = 0;
    for (const o of octs) {
      const fx = (x / N) * o.g, fy = (y / N) * o.g;
      const ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
      const at = (a, b) => o.v[((b % o.g) * o.g) + (a % o.g)];
      const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
      v += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty);
      tot += amp; amp *= 0.55;
    }
    const k = (y * N + x) * 4, val = Math.round((v / tot) * 255);
    img[k] = img[k + 1] = img[k + 2] = val; img[k + 3] = 255;
  }
  const c = document.createElement('canvas'); c.width = c.height = N;
  c.getContext('2d').putImageData(new ImageData(img, N, N), 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

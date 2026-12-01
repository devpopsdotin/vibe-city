// ============================================================================
// GLSL. The look: flat two-tone cel light (pink key from the west, cyan fill
// from the east), ink outlines on every building edge, and a colour haze that
// dissolves distance into the sky. Glowing (additive) things fade to black.
// ============================================================================
const GLSL_HASH = `
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y); }
`;

const GLSL_HAZE = `
uniform vec3 uHazeLo;
uniform vec3 uHazeHi;
uniform vec3 uHazeN;
uniform float uFogD;
vec3 hazeCol(vec3 d){
  float north = clamp(-d.z * 0.5 + 0.5, 0.0, 1.0);
  vec3 h = mix(uHazeHi, uHazeN, north * north);
  return mix(h, uHazeLo, smoothstep(-0.02, 0.55, -d.y));
}
float fogAmt(float dist, float wy){
  float f = 1.0 - exp(-dist * uFogD);
  return f * (1.0 - 0.45 * smoothstep(40.0, 520.0, wy));
}
`;

// ---------------------------------------------------------------- sky
const SKY_VS = `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FS = `
uniform float uTime;
uniform vec3 uMoonDir;
varying vec3 vDir;
${GLSL_HASH}
${GLSL_HAZE}
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * vnoise(p); p = p * 2.07 + vec2(17.3, 9.1); a *= 0.5; } return v; }
float cloudAt(vec3 d){
  vec2 cp = d.xz / (max(d.y, 0.0) + 0.07);
  return fbm(cp * 0.45 + vec2(uTime * 0.005, uTime * 0.002));
}
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  float north = clamp(-d.z * 0.5 + 0.5, 0.0, 1.0);
  vec3 hor = mix(uHazeHi, uHazeN, north * north);
  vec3 c = mix(hor, vec3(0.13, 0.04, 0.24), smoothstep(0.0, 0.26, y));
  c = mix(c, vec3(0.024, 0.014, 0.075), smoothstep(0.2, 0.8, y));
  c += vec3(1.0, 0.45, 0.32) * exp(-abs(y) * 34.0) * 0.42 * north * north;
  c = mix(c, uHazeLo, smoothstep(0.0, 0.3, -y));
  // stars
  vec2 sp = vec2(atan(d.x, -d.z), asin(clamp(y, -1.0, 1.0))) * 150.0;
  vec2 si = floor(sp); vec2 sf = fract(sp) - 0.5;
  float sh = h12(si);
  float star = step(0.986, sh) * (1.0 - smoothstep(0.05, 0.22, length(sf))) * smoothstep(0.16, 0.45, y);
  c += vec3(0.9, 0.86, 1.0) * star * (0.55 + 0.45 * sin(uTime * 1.7 + sh * 50.0));
  // moon, cel-shaded in two tones
  float md = dot(d, uMoonDir);
  float ang = acos(clamp(md, -1.0, 1.0));
  float R = 0.045;
  float aw = fwidth(ang) + 1e-5;
  float disc = 1.0 - smoothstep(R - aw, R + aw, ang);
  vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
  vec3 my = cross(uMoonDir, mx);
  vec2 mp = vec2(dot(d, mx), dot(d, my)) / R;
  float cr = vnoise(mp * 2.6 + 3.0) * 0.6 + vnoise(mp * 6.0 + 1.0) * 0.4;
  vec3 moon = vec3(1.0, 0.95, 0.98) * (0.84 + 0.16 * step(0.55, cr));
  moon *= mix(0.74, 1.0, step(-0.3, mp.x * 0.8 + mp.y * 0.6));
  c += vec3(1.0, 0.55, 0.85) * exp(-max(ang - R, 0.0) * 20.0) * 0.24 * (1.0 - disc);
  c = mix(c, moon, disc);
  // flat anime clouds with a pink underside lit by the city
  if (y > 0.012) {
    float band = smoothstep(0.02, 0.09, y) * (1.0 - smoothstep(0.3, 0.52, y));
    float n = cloudAt(d);
    float nb = cloudAt(normalize(d - vec3(0.0, 0.009, 0.0)));
    float th = 0.56;
    float w = fwidth(n) * 0.8 + 1e-4;
    float body = smoothstep(th - w, th + w, n);
    float under = body * (1.0 - smoothstep(th - w, th + w, nb));
    vec3 cBody = mix(vec3(0.075, 0.025, 0.14), vec3(0.17, 0.05, 0.23), north);
    vec3 cLit = mix(vec3(0.55, 0.2, 0.6), vec3(1.0, 0.52, 0.6), north);
    c = mix(c, cBody, body * band * 0.95);
    c = mix(c, cLit, under * band);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

// ---------------------------------------------------------------- ground
const GROUND_VS = `
varying vec3 vWorld;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const GROUND_FS = `
uniform float uTime;
uniform float uStreet;
uniform float uAerial;
uniform vec4 uSpots[8];
uniform vec3 uSpotCols[8];
varying vec3 vWorld;
${GLSL_HASH}
${GLSL_HAZE}
float lineAA(float d, float w){ float fw = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - fw, w + fw, d); }
vec3 traffic(float along, float off, float hw, float seed){
  float side = off < 0.0 ? -1.0 : 1.0;
  float lo = abs(off) - hw * 0.45;
  float px = fwidth(off);
  float lane = exp(-lo * lo / max(1.6, px * px * 2.5));
  float t = along * side + uTime * 15.0;
  float cell = floor(t / 24.0);
  float s = fract(t / 24.0);
  float present = step(0.38, h12(vec2(cell, seed * 3.1 + side * 7.0)));
  float car = smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.06, 0.42, s));
  vec3 col = side > 0.0 ? vec3(1.0, 0.16, 0.24) : vec3(1.0, 0.93, 0.78);
  return col * car * present * lane;
}
void main(){
  vec2 p = vWorld.xz;
  float ix = floor(p.x / 90.0 + 0.5);
  float iz = floor(p.y / 90.0 + 0.5);
  float ox = p.x - ix * 90.0;
  float oz = p.y - iz * 90.0;
  float isAve = 1.0 - step(0.5, abs(ix));
  float hwx = mix(10.0, 18.0, isAve);
  float ax = abs(ox);
  float onNS = 1.0 - step(hwx, ax);
  float onEW = 1.0 - step(10.0, abs(oz));
  float plaza = step(abs(p.x), 70.0) * step(190.0, p.y) * step(p.y, 350.0);
  float road = max(max(onNS, onEW), plaza);
  vec3 col = mix(vec3(0.034, 0.026, 0.06), vec3(0.05, 0.04, 0.085), road);
  float swNS = onNS * step(hwx - 4.0, ax) * (1.0 - onEW);
  float swEW = onEW * step(6.0, abs(oz)) * (1.0 - onNS);
  col = mix(col, vec3(0.085, 0.068, 0.13), max(swNS, swEW) * (1.0 - plaza));
  float curb = lineAA(abs(ax - (hwx - 4.0)), 0.09) * onNS * (1.0 - onEW) + lineAA(abs(abs(oz) - 6.0), 0.09) * onEW * (1.0 - onNS);
  col = mix(col, vec3(0.01, 0.004, 0.025), clamp(curb, 0.0, 1.0) * (1.0 - plaza) * 0.85);

  float ave = isAve * onNS;
  float median = ave * (1.0 - step(4.5, ax));
  col = mix(col, vec3(0.07, 0.058, 0.1), median);
  vec2 tl = abs(fract(p / 1.6) - 0.5);
  col -= 0.012 * median * step(0.44, max(tl.x, tl.y));
  float rails = lineAA(abs(ax - 5.28), 0.05) + lineAA(abs(ax - 6.72), 0.05);
  col += vec3(0.5, 0.45, 0.65) * rails * ave * (0.35 + 0.65 * uStreet);
  float dash = step(fract(p.y / 9.0), 0.5);
  col += vec3(0.5) * lineAA(abs(ax - 10.75), 0.08) * dash * ave * (1.0 - plaza) * 0.35;
  col += vec3(0.8, 0.72, 0.1) * lineAA(abs(ax - 7.6), 0.07) * ave * (1.0 - plaza) * 0.35;
  float notAve = 1.0 - isAve;
  col += vec3(0.5, 0.45, 0.2) * lineAA(ax, 0.08) * step(fract(p.y / 8.0), 0.5) * onNS * notAve * (1.0 - onEW) * 0.25;
  col += vec3(0.5, 0.45, 0.2) * lineAA(abs(oz), 0.08) * step(fract(p.x / 8.0), 0.5) * onEW * (1.0 - onNS) * 0.25;
  float zebra = ave * step(11.0, abs(oz)) * (1.0 - step(14.5, abs(oz))) * (1.0 - step(14.0, ax)) * (1.0 - plaza);
  col = mix(col, vec3(0.27, 0.24, 0.32), zebra * step(0.5, fract(p.x / 1.3)) * 0.8);

  float r = length(p - vec2(0.0, 270.0));
  float rr = abs(mod(r, 8.0) - 4.0);
  col += vec3(0.02) * (1.0 - smoothstep(3.75, 3.95 + fwidth(r), rr)) * plaza;
  col += vec3(0.12, 0.75, 0.8) * lineAA(abs(r - 10.0), 0.22) * plaza * 0.8;

  float lzNS = p.y - 30.0 * floor(p.y / 30.0 + 0.5);
  float dNS = ax - (hwx - 1.6);
  float poolNS = exp(-(dNS * dNS + lzNS * lzNS) / 70.0) * step(ax, hwx + 4.0);
  float lxEW = p.x - 30.0 * floor(p.x / 30.0 + 0.5);
  float dEW = abs(oz) - 8.4;
  float poolEW = exp(-(dEW * dEW + lxEW * lxEW) / 70.0) * step(abs(oz), 14.0) * (1.0 - isAve * onNS);
  col += vec3(1.0, 0.46, 0.26) * (poolNS + poolEW) * (0.5 + 0.35 * uStreet);
  col += vec3(0.42, 0.08, 0.3) * ave * uAerial * 0.22;
  col += vec3(0.012, 0.008, 0.02) * uStreet * road;

  for (int i = 0; i < 8; i++) {
    vec2 dd = p - uSpots[i].xy;
    col += uSpotCols[i] * uSpots[i].w * exp(-dot(dd, dd) / (uSpots[i].z * uSpots[i].z));
  }
  vec3 tr = traffic(p.y, ox, hwx, ix) * onNS + traffic(p.x, oz, 10.0, iz + 50.0) * onEW * (1.0 - onNS);
  col += tr * uAerial * (1.0 - plaza);

  // wet asphalt mirrors the pink sky
  float wet = smoothstep(0.5, 0.78, vnoise(p * 0.09) * 0.7 + vnoise(p * 0.37) * 0.3);
  col *= mix(1.0, 0.68, wet * uStreet);
  col += mix(uHazeHi, uHazeN, 0.65) * 0.2 * wet * uStreet;
  // grazing angles turn the wet road into a mirror of the sky
  vec3 Vn = normalize(vWorld - cameraPosition);
  float graze = pow(1.0 - clamp(-Vn.y, 0.0, 1.0), 5.0);
  col = mix(col, hazeCol(vec3(Vn.x, -Vn.y, Vn.z)) * 0.9, graze * uStreet * (0.3 + 0.45 * wet) * (1.0 - plaza * 0.5));

  vec3 V = vWorld - cameraPosition;
  float dist = length(V);
  col = mix(col, hazeCol(V / dist), fogAmt(dist, 0.0));
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- buildings
// kinds: 0 tower · 1 plain (roof clutter, decks, pillars) · 2 landmark (tinted windows)
//        3 glass curtain wall · 4 stone with arrow slits · 5 shopfront · 6 bare concrete · 7 arcology
const BUILD_VS = `
attribute vec4 aInfo;
attribute vec3 aTint;
varying vec3 vLocal;
varying vec3 vSize;
varying vec3 vNrm;
varying vec3 vNrmW;
varying vec4 vInfo;
varying vec3 vTint;
varying vec3 vWorld;
void main(){
  vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vLocal = position;
  vNrm = normal;
  vNrmW = normalize(mat3(instanceMatrix) * normal);
  vInfo = aInfo;
  vTint = aTint;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const BUILD_FS = `
uniform vec3 uKey;
uniform vec3 uKeyCol;
uniform vec3 uFillCol;
uniform float uPx;
varying vec3 vLocal;
varying vec3 vSize;
varying vec3 vNrm;
varying vec3 vNrmW;
varying vec4 vInfo;
varying vec3 vTint;
varying vec3 vWorld;
${GLSL_HASH}
${GLSL_HAZE}
vec3 winCol(float h){
  if (h < 0.42) return vec3(1.0, 0.76, 0.48);
  if (h < 0.66) return vec3(0.5, 0.94, 1.0);
  if (h < 0.83) return vec3(1.0, 0.42, 0.72);
  if (h < 0.94) return vec3(1.0, 0.9, 0.42);
  return vec3(0.72, 0.52, 1.0);
}
float boxMask(vec2 uv, vec2 lo, vec2 hi, vec2 aa){
  vec2 a = smoothstep(lo - aa, lo + aa, uv) * (1.0 - smoothstep(hi - aa, hi + aa, uv));
  return a.x * a.y;
}
void main(){
  float seed = vInfo.x;
  float kind = vInfo.y;
  float litR = vInfo.z;
  bool tinted = kind > 1.5 && kind < 4.5;
  bool plain = (kind > 0.5 && kind < 1.5) || (kind > 5.5 && kind < 6.5);
  bool stone = kind > 3.5 && kind < 4.5;
  bool glassK = kind > 2.5 && kind < 3.5;
  bool mega = kind > 6.5;
  float hb = h11(seed * 91.7);
  vec3 alb = hb < 0.38 ? vec3(0.17, 0.12, 0.31) : (hb < 0.66 ? vec3(0.11, 0.14, 0.31) : (hb < 0.86 ? vec3(0.21, 0.11, 0.27) : vec3(0.1, 0.19, 0.27)));
  if (stone) alb = vec3(0.21, 0.16, 0.32);
  if (kind > 5.5 && kind < 6.5) alb = vec3(0.32, 0.29, 0.36);
  if (mega) alb = vec3(0.13, 0.1, 0.26);
  if (tinted) alb = mix(alb, vTint * 0.4, 0.2);
  vec3 n = vNrm;
  vec3 col;
  float edgeD;
  float facePx;
  if (abs(n.y) > 0.5) {
    vec2 rp = vec2(vLocal.x * vSize.x, vLocal.z * vSize.z);
    vec2 hs = 0.5 * vec2(vSize.x, vSize.z);
    edgeD = min(hs.x - abs(rp.x), hs.y - abs(rp.y));
    vec2 mpp = fwidth(rp);
    facePx = min(vSize.x, vSize.z) / max(max(mpp.x, mpp.y), 1e-4);
    col = alb * 1.05 + uKeyCol * 0.05;
    vec2 rc = floor(rp / 5.0), rf = fract(rp / 5.0);
    float sk = step(0.86, h12(rc + seed * 41.0)) * step(0.3, rf.x) * step(rf.x, 0.7) * step(0.3, rf.y) * step(rf.y, 0.7);
    col = mix(col, winCol(h12(rc * 2.1 + seed)) * 0.8, sk * step(1.2, edgeD));
    float rimOn = tinted || mega ? 1.0 : step(0.62, h11(seed * 13.1));
    vec3 rimC = tinted || mega ? vTint : winCol(h11(seed * 5.3) * 0.999);
    float rim = 1.0 - smoothstep(0.35, 0.8, edgeD);
    col = mix(col, rimC * 1.1, rim * rimOn * 0.9);
    if (plain) col = alb * 0.95;
  } else {
    bool sideX = abs(n.x) > 0.5;
    vec2 f = sideX ? vec2(vLocal.z * vSize.z, vLocal.y * vSize.y) : vec2(vLocal.x * vSize.x, vLocal.y * vSize.y);
    float faceW = sideX ? vSize.z : vSize.x;
    f.x += faceW * 0.5;
    float y = f.y;
    edgeD = min(min(f.x, faceW - f.x), min(y, vSize.y - y));
    vec2 mpp = fwidth(f);
    facePx = min(faceW, vSize.y) / max(max(mpp.x, mpp.y), 1e-4);
    float face = sideX ? (n.x > 0.0 ? 1.0 : 2.0) : (n.z > 0.0 ? 3.0 : 4.0);
    float ndl = dot(normalize(vNrmW.xz), uKey.xz);
    float keyB = step(0.35, ndl);
    float fillB = step(0.35, -ndl);
    vec3 wall = alb * 0.46;
    wall = mix(wall, alb * 0.95 + uKeyCol * 0.24, keyB);
    wall = mix(wall, alb * 0.72 + uFillCol * 0.13, fillB);
    wall *= mix(0.6, 1.1, smoothstep(0.0, 180.0, vWorld.y));
    float style = h11(seed * 7.7 + 0.3);
    vec2 cell = vec2(3.0, 3.6);
    vec2 lo = vec2(0.24, 0.3), hi = vec2(0.76, 0.82);
    float ribbon = 0.0;
    if (style > 0.55 && style < 0.8) { cell = vec2(2.1, 3.6); lo = vec2(0.14, 0.32); hi = vec2(0.86, 0.8); }
    else if (style >= 0.8) { cell = vec2(6.0, 3.6); lo = vec2(0.03, 0.36); hi = vec2(0.97, 0.78); ribbon = 1.0; }
    if (glassK) { cell = vec2(1.7, 3.7); lo = vec2(0.06, 0.1); hi = vec2(0.94, 0.94); ribbon = 0.0; }
    if (stone) { cell = vec2(4.6, 6.0); lo = vec2(0.45, 0.25); hi = vec2(0.55, 0.75); ribbon = 0.0; }
    if (mega) { cell = vec2(1.6, 2.6); lo = vec2(0.18, 0.25); hi = vec2(0.82, 0.8); ribbon = 0.0; }
    cell.x = faceW / max(1.0, floor(faceW / cell.x));
    vec2 g = f / cell;
    vec2 id = floor(g);
    vec2 uv = fract(g);
    float hsh = h12(id + vec2(face * 37.0, seed * 211.0));
    float lit = step(1.0 - litR, hsh);
    vec3 wc = winCol(h12(id * 1.37 + seed * 17.0));
    if (tinted) wc = mix(wc, vTint, 0.55);
    float bright = (0.45 + 0.85 * h12(id + seed * 3.0 + 7.0)) * (0.85 + 0.3 * uv.y);
    vec2 fw = fwidth(g);
    float far = smoothstep(0.32, 0.85, max(fw.x, fw.y));
    float m = boxMask(uv, lo, hi, fw * 1.2);
    if (ribbon > 0.5) m *= mix(1.0, step(0.07, fract(f.x / 1.5)), 1.0 - far);
    vec3 glass = mix(vec3(0.025, 0.03, 0.075), vec3(0.09, 0.045, 0.14), uv.y) + uKeyCol * 0.06 * keyB;
    if (glassK) {
      float s = fract((f.x + y * 0.75) / 34.0 + seed);
      glass += vec3(0.45, 0.75, 1.0) * 0.22 * smoothstep(0.0, 0.015, s) * (1.0 - smoothstep(0.05, 0.075, s));
    }
    vec3 near = mix(wall, mix(glass, wc * bright, lit), m);
    float area = (hi.x - lo.x) * (hi.y - lo.y);
    vec3 avgWin = tinted ? mix(vec3(0.85, 0.65, 0.6), vTint, 0.55) : vec3(0.82, 0.62, 0.62);
    vec3 farC = mix(wall, avgWin * 0.6 * litR + glass * (1.0 - litR), area);
    col = mix(near, farC, far);
    if (plain) col = wall;
    if (mega) {
      float spine = abs(fract(f.x / 24.0) - 0.5) * 24.0;
      col = mix(col, vTint * 1.15, (1.0 - smoothstep(0.35, 0.7, spine)) * step(0.45, h11(floor(f.x / 24.0) + seed * 9.0)));
      float bd = abs(fract(y / 64.0) - 0.5) * 64.0;
      col = mix(col, vTint, (1.0 - smoothstep(0.5, 1.0, bd)) * 0.75);
    }
    if (vInfo.w > 0.5 && y < 4.3 && !plain && !stone && !mega) {
      float seg = floor(f.x / 6.0);
      float shp = h12(vec2(seg, seed * 51.0 + face));
      vec3 sc = winCol(h11(seg * 3.7 + seed * 9.0));
      float gl = smoothstep(0.3, 0.6, y) * (1.0 - smoothstep(3.4, 3.8, y));
      col = mix(col, sc * (0.45 + 0.6 * shp), step(0.35, shp) * gl * (1.0 - far * 0.5));
      if (kind > 4.5 && kind < 5.5) col = mix(col, vTint * 0.9 + vec3(0.1), gl);
    }
    col += vec3(1.0, 0.3, 0.5) * 0.12 * exp(-vWorld.y / 8.0);
    float crown = smoothstep(0.94, 1.0, vLocal.y) * step(80.0, vSize.y);
    col += (tinted || mega ? vTint : uKeyCol) * crown * 0.25;
  }
  // ink outlines: a constant screen width, fading out once a face is only a few pixels big
  float pxD = edgeD / max(fwidth(edgeD), 1e-4);
  float inkW = 1.05 * uPx;
  float ink = (1.0 - smoothstep(inkW - 0.5 * uPx, inkW + 0.5 * uPx, pxD)) * smoothstep(5.0, 18.0, facePx);
  col = mix(col, vec3(0.02, 0.01, 0.045), ink * 0.9);
  vec3 V = vWorld - cameraPosition;
  float dist = length(V);
  col = mix(col, hazeCol(V / dist), fogAmt(dist, vWorld.y));
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- neon tubes
const TUBE_VS = `
attribute vec3 aColor;
varying vec3 vColor;
varying vec3 vWorld;
void main(){
  vColor = aColor;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const TUBE_FS = `
varying vec3 vColor;
varying vec3 vWorld;
${GLSL_HAZE}
void main(){
  vec3 V = vWorld - cameraPosition;
  float dist = length(V);
  vec3 c = mix(vColor * 1.3, hazeCol(V / dist), fogAmt(dist, vWorld.y) * 0.85);
  gl_FragColor = vec4(c, 1.0);
}`;

// ---------------------------------------------------------------- additive signs and screens
const SIGN_VS = `
varying vec2 vUv;
varying vec3 vWorld;
void main(){
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const SIGN_FS = `
uniform sampler2D map;
uniform float uGain;
varying vec2 vUv;
varying vec3 vWorld;
${GLSL_HAZE}
void main(){
  vec3 c = texture2D(map, vUv).rgb * uGain;
  float dist = length(vWorld - cameraPosition);
  gl_FragColor = vec4(c * (1.0 - fogAmt(dist, vWorld.y)), 1.0);
}`;

// Holograms: scanlines, tearing and flicker over a tinted white-on-black texture.
const HOLO_FS = `
uniform sampler2D map;
uniform vec3 uColor;
uniform float uTime;
uniform float uGain;
uniform vec2 uRepeat;
uniform vec2 uScroll;
varying vec2 vUv;
varying vec3 vWorld;
${GLSL_HASH}
${GLSL_HAZE}
void main(){
  vec2 uv = vUv * uRepeat + uScroll * uTime;
  float band = floor(vUv.y * 40.0);
  uv.x += step(0.95, h12(vec2(band, floor(uTime * 9.0)))) * 0.025;
  vec3 t = texture2D(map, uv).rgb;
  float scan = 0.6 + 0.4 * step(0.5, fract(vUv.y * 80.0 - uTime * 1.4));
  float flick = 0.86 + 0.14 * sin(uTime * 29.0) * sin(uTime * 6.7);
  vec3 c = (t * uColor + t * t * 0.35) * scan * flick * uGain;
  float dist = length(vWorld - cameraPosition);
  gl_FragColor = vec4(c * (1.0 - fogAmt(dist, vWorld.y)), 1.0);
}`;

// ---------------------------------------------------------------- point lights as star glints
const GLOW_VS = `
attribute vec3 aColor;
attribute float aSize;
attribute vec2 aBlink;
uniform float uTime;
uniform float uScale;
uniform float uFogD;
varying vec3 vColor;
varying float vA;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = max(-mv.z, 0.1);
  float on = 1.0;
  if (aBlink.x > 0.0) on = step(0.55, fract(uTime * aBlink.x + aBlink.y));
  if (aBlink.x < 0.0) on = 0.75 + 0.25 * sin(uTime * 9.0 + aBlink.y * 6.28) * sin(uTime * 13.7 + aBlink.y * 3.0);
  vA = on * exp(-depth * uFogD * 0.9);
  vColor = aColor;
  gl_PointSize = clamp(aSize * uScale / depth * 1.7, 3.0, 128.0);
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FS = `
varying vec3 vColor;
varying float vA;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  float core = exp(-r2 * 28.0);
  float halo = exp(-r2 * 5.0) * 0.28;
  float rx = exp(-abs(c.y) * 75.0) * (1.0 - smoothstep(0.04, 0.5, abs(c.x)));
  float ry = exp(-abs(c.x) * 75.0) * (1.0 - smoothstep(0.04, 0.5, abs(c.y)));
  float a = core * 1.4 + halo + (rx + ry) * 0.6;
  gl_FragColor = vec4((vColor * a + vec3(core * 0.5)) * vA, 1.0);
}`;

const BEAM_VS = `
varying float vH;
varying vec3 vN;
varying vec3 vV;
varying float vDepth;
void main(){
  vH = uv.y;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  vec4 mv = viewMatrix * wp;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const BEAM_FS = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uFogD;
varying float vH;
varying vec3 vN;
varying vec3 vV;
varying float vDepth;
void main(){
  float fres = abs(dot(normalize(vN), normalize(vV)));
  float a = pow(fres, 2.0) * pow(1.0 - vH, 1.7) * uOpacity;
  gl_FragColor = vec4(uColor * a * exp(-vDepth * uFogD * 0.5), 1.0);
}`;

const CAR_VS = `
attribute vec4 aLane;
attribute vec2 aMove;
uniform float uTime;
uniform float uFogD;
varying float vT;
varying float vVis;
void main(){
  float L = 2600.0;
  float s = mod(aMove.y + uTime * aMove.x, L) - L * 0.5;
  vec3 lp = position * vec3(1.4, 0.7, 11.0);
  vT = position.z + 0.5;
  lp.z *= aLane.w;
  vec3 wp;
  if (aLane.x < 0.5) wp = vec3(lp.z + s * aLane.w, lp.y + aLane.z, lp.x + aLane.y);
  else wp = vec3(lp.x + aLane.y, lp.y + aLane.z, lp.z + s * aLane.w - 600.0);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vVis = exp(-(-mv.z) * uFogD * 0.7);
  gl_Position = projectionMatrix * mv;
}`;
const CAR_FS = `
varying float vT;
varying float vVis;
void main(){
  vec3 c = mix(vec3(1.0, 0.12, 0.3), vec3(1.0, 0.96, 0.88), smoothstep(0.78, 0.95, vT));
  float a = mix(0.12, 1.0, pow(vT, 3.0));
  gl_FragColor = vec4(c * a * vVis * 1.2, 1.0);
}`;

const STREAK_VS = `
attribute vec3 aOrigin;
attribute vec3 aColor;
attribute vec2 aDims;
uniform vec3 uCam;
uniform float uFogD;
varying vec2 vUV;
varying vec3 vColor;
varying float vVis;
void main(){
  vec2 o = aOrigin.xy;
  vec2 to = uCam.xz - o;
  float dist = length(to);
  vec2 dir = to / max(dist, 0.001);
  vec2 perp = vec2(-dir.y, dir.x);
  float len = min(aDims.y, dist * 0.85);
  vec2 xz = o + perp * position.x * aDims.x + dir * position.y * len;
  vec4 mv = viewMatrix * vec4(xz.x, 0.04, xz.y, 1.0);
  gl_Position = projectionMatrix * mv;
  vUV = position.xy;
  vColor = aColor;
  vVis = exp(-(-mv.z) * uFogD);
}`;
const STREAK_FS = `
uniform float uStreet;
uniform float uTime;
varying vec2 vUV;
varying vec3 vColor;
varying float vVis;
void main(){
  float a = pow(1.0 - vUV.y, 1.4) * (1.0 - pow(abs(vUV.x) * 2.0, 2.0));
  a *= 0.7 + 0.3 * sin(vUV.y * 46.0 + uTime * 2.2);
  gl_FragColor = vec4(vColor * a * vVis * uStreet * 0.85, 1.0);
}`;

const RAIN_VS = `
attribute vec3 aSeed;
attribute float aEnd;
uniform vec3 uCam;
uniform float uTime;
uniform float uRain;
varying float vA;
void main(){
  vec3 box = vec3(60.0, 40.0, 60.0);
  vec3 p;
  p.xz = mod(aSeed.xz * box.xz - uCam.xz, box.xz) - box.xz * 0.5 + uCam.xz;
  p.y = uCam.y + mod(aSeed.y * box.y - uTime * 26.0, box.y) - box.y * 0.5;
  p.y -= aEnd * 1.4;
  p.x += aEnd * 0.22;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(p - uCam);
  vA = uRain * (1.0 - smoothstep(8.0, 30.0, d)) * (0.55 - aEnd * 0.35);
}`;
const RAIN_FS = `
varying float vA;
void main(){ gl_FragColor = vec4(vec3(0.72, 0.82, 1.0) * vA, 1.0); }`;

// Cloud deck: hard-edged anime cloud shapes, lit rims around shaded cores.
const SMOG_VS = `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SMOG_FS = `
uniform sampler2D map;
uniform vec2 uOff;
uniform float uOpacity;
uniform float uScale;
uniform float uTh;
varying vec2 vUv;
void main(){
  vec2 wpos = vec2((vUv.x - 0.5) * 2600.0, -250.0 - (vUv.y - 0.5) * 2600.0);
  float hole = smoothstep(240.0, 520.0, length(wpos - vec2(0.0, -180.0)));
  float n = texture2D(map, vUv * uScale + uOff).r;
  float n2 = texture2D(map, vUv * uScale * 2.3 - uOff * 1.7).r;
  float d = n * 0.7 + n2 * 0.3;
  float w = fwidth(d) + 0.002;
  float body = smoothstep(uTh - w, uTh + w, d);
  float core = smoothstep(uTh + 0.06 - w, uTh + 0.06 + w, d);
  float e = smoothstep(0.0, 0.2, vUv.x) * (1.0 - smoothstep(0.8, 1.0, vUv.x)) * smoothstep(0.0, 0.2, vUv.y) * (1.0 - smoothstep(0.8, 1.0, vUv.y));
  vec3 c = mix(vec3(0.58, 0.27, 0.62), vec3(0.15, 0.065, 0.26), core);
  gl_FragColor = vec4(c, body * uOpacity * e * hole);
}`;

// ---------------------------------------------------------------- post-processing
const QUAD_VS = `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// 4 bilinear taps = an exact 4x4 box downsample; the soft threshold keeps only what glows.
const BRIGHT_FS = `
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tDiffuse, vUv + uTexel * vec2(1.0, -1.0)).rgb
         + texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tDiffuse, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(uThreshold, uThreshold + 0.3, l), 1.0);
}`;
const BLUR_FS = `
uniform sampler2D tDiffuse;
uniform vec2 uDir;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
  c += texture2D(tDiffuse, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tDiffuse, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tDiffuse, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tDiffuse, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;
const COMP_FS = `
uniform sampler2D tScene;
uniform sampler2D tB1;
uniform sampler2D tB2;
uniform float uTime;
uniform float uGlitch;
uniform float uBloom;
uniform float uPx;
uniform float uAberr;
uniform float uTone;
uniform float uClean; // 1 = capture: bloom only, no aberration/screentone/scanlines/grain/vignette
varying vec2 vUv;
float hh(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main(){
  vec2 uv = vUv;
  float g = uGlitch;
  float tk = floor(uTime * 18.0);
  if (g > 0.001) {
    float row = floor(uv.y * 30.0);
    float on = step(1.0 - g * 0.55, hh(vec2(row, tk)));
    uv.x += (hh(vec2(row * 1.7, tk + 3.0)) - 0.5) * 0.16 * g * on;
    uv.y += (hh(vec2(tk, 9.0)) - 0.5) * 0.008 * g;
  }
  vec2 dc = uv - 0.5;
  vec2 ab = dc * (uAberr + 0.024 * g) * (0.35 + dot(dc, dc) * 2.6) * (1.0 - uClean);
  vec3 col;
  col.r = texture2D(tScene, uv + ab).r;
  col.g = texture2D(tScene, uv).g;
  col.b = texture2D(tScene, uv - ab).b;
  col += (texture2D(tB1, uv).rgb * 0.75 + texture2D(tB2, uv).rgb * 1.1) * uBloom;
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = max(mix(vec3(l), col, 1.16), vec3(0.0));
  col += vec3(0.012, 0.004, 0.03) * (1.0 - smoothstep(0.0, 0.25, l));
  // screentone: a fine 45-degree dot grid printed into the mid-darks
  vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * (gl_FragCoord.xy / uPx) / 3.6;
  float dotd = length(fract(q) - 0.5);
  float tone = smoothstep(0.03, 0.08, l) * (1.0 - smoothstep(0.16, 0.34, l));
  float fx = 1.0 - uClean;
  col *= 1.0 - uTone * tone * (1.0 - smoothstep(0.2, 0.3, dotd)) * 0.32 * fx;
  col *= 1.0 - fx * (0.025 - 0.025 * sin(gl_FragCoord.y / uPx * 3.14159));
  col += (hh(gl_FragCoord.xy + fract(uTime * 7.3) * 431.0) - 0.5) * 0.028 * fx;
  vec2 vv = dc * vec2(1.0, 1.15);
  col *= 1.0 - smoothstep(0.2, 0.75, dot(vv, vv) * 1.7) * 0.5 * fx;
  if (g > 0.001) {
    float bar = step(0.985 - g * 0.05, hh(vec2(floor(uv.y * 90.0), tk)));
    vec3 bc = mix(vec3(0.2, 0.95, 1.0), vec3(1.0, 0.16, 0.42), step(0.5, hh(vec2(tk, 2.0))));
    col = mix(col, bc, bar * g);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

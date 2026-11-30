// ============================================================================
// Procedural soundscape (Web Audio, no samples): wind up high, rain and a slow
// synth pad at street level, muffled indoors, a data blip when you walk in.
// Starts only from a tap.
// ============================================================================
const Sound = (() => {
  let ctx = null, master, rainG, windG, padG, padF, muffle, noiseBuf, on = false, lastSet = 0;
  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 18000;
    master = ctx.createGain(); master.gain.value = 0;
    muffle.connect(master).connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
    }
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(); return s; };
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1300;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000;
    rainG = ctx.createGain(); rainG.gain.value = 0;
    noise().connect(hp).connect(lp).connect(rainG).connect(muffle);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.8;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    lfo.frequency.value = 0.07; lfoG.gain.value = 170; lfo.connect(lfoG).connect(bp.frequency); lfo.start();
    windG = ctx.createGain(); windG.gain.value = 0;
    noise().connect(bp).connect(windG).connect(muffle);
    padF = ctx.createBiquadFilter(); padF.type = 'lowpass'; padF.frequency.value = 650; padF.Q.value = 0.7;
    padG = ctx.createGain(); padG.gain.value = 0;
    padF.connect(padG).connect(muffle);
    [110, 164.81, 246.94, 261.63, 329.63].forEach((f, i) => {
      [-7, 7].forEach((det) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det + i * 1.3;
        const g = ctx.createGain(); g.gain.value = 0.032; o.connect(g).connect(padF); o.start();
      });
    });
    const lfo2 = ctx.createOscillator(), lfo2G = ctx.createGain();
    lfo2.frequency.value = 0.045; lfo2G.gain.value = 280; lfo2.connect(lfo2G).connect(padF.frequency); lfo2.start();
    return true;
  }
  function set(alt, inside, now) {
    if (!ctx || !on || now - lastSet < 0.2) return;
    lastSet = now;
    const t = ctx.currentTime, low = clamp(1 - alt / 160, 0, 1);
    rainG.gain.setTargetAtTime(0.6 * low, t, 0.4);
    windG.gain.setTargetAtTime(0.55 * clamp(alt / 650, 0, 1), t, 0.6);
    padG.gain.setTargetAtTime(0.32 + 0.22 * low, t, 0.8);
    muffle.frequency.setTargetAtTime(inside ? 900 : 18000, t, 0.25);
  }
  // A short burst of filtered noise and two square chirps for the jack-in glitch.
  function blip() {
    if (!ctx || !on) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + 0.32);
    [880, 1320].forEach((hz, i) => {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = hz;
      const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, t + i * 0.07); og.gain.exponentialRampToValueAtTime(0.08, t + i * 0.07 + 0.01); og.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.07 + 0.06);
      o.connect(og).connect(master); o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.08);
    });
  }
  function toggle() {
    if (!ctx && !build()) return false;
    on = !on;
    if (ctx.state === 'suspended') ctx.resume();
    master.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.3);
    lastSet = 0;
    return on;
  }
  return { toggle, set, blip, get on() { return on; } };
})();

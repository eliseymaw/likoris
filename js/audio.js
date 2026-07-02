/* ══════════════════════════════════════════════════════════
   ЛИКОРИС · звук
   Полностью процедурный эмбиент: ни одного аудиофайла.
   Дождь, сердце, пэд, далёкое пианино, поезда, мерцание.
   ══════════════════════════════════════════════════════════ */

window.Sound = (function () {

  let ctx = null;
  let started = false;
  let muted = false;

  let master, reverb, reverbWet;
  let rainGain, padGain, shimmerGain;
  let sharedNoise; // один буфер шума на все звуки — без аллокаций в рантайме

  // уровни, управляемые прокруткой
  const mix = { heart: 1, rain: 0, pad: 0, piano: 0, train: 0, shimmer: 0 };

  const RAMP = 0.8; // секунды на плавное изменение громкости

  /* ---------- утилиты ---------- */

  function ramp(param, value, t) {
    param.cancelScheduledValues(ctx.currentTime);
    param.setValueAtTime(param.value, ctx.currentTime);
    param.linearRampToValueAtTime(value, ctx.currentTime + (t || RAMP));
  }

  function noiseBuffer(seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function impulseResponse(seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  /* ---------- слои ---------- */

  function buildRain() {
    const src = ctx.createBufferSource();
    src.buffer = sharedNoise;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500;
    lp.Q.value = 0.4;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 300;

    // медленное «дыхание» ливня
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoAmp = ctx.createGain();
    lfoAmp.gain.value = 350;
    lfo.connect(lfoAmp).connect(lp.frequency);
    lfo.start();

    rainGain = ctx.createGain();
    rainGain.gain.value = 0;

    src.connect(hp).connect(lp).connect(rainGain).connect(master);
    rainGain.connect(reverb);
    src.start();
  }

  function buildPad() {
    padGain = ctx.createGain();
    padGain.gain.value = 0;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoAmp = ctx.createGain();
    lfoAmp.gain.value = 70;
    lfo.connect(lfoAmp).connect(lp.frequency);
    lfo.start();

    [
      { f: 55.0,  type: 'sine',     g: 0.5 },   // A1
      { f: 82.41, type: 'triangle', g: 0.28 },  // E2
      { f: 110.3, type: 'sine',     g: 0.3 },   // A2, слегка расстроен
      { f: 164.8, type: 'sine',     g: 0.12 },  // E3
    ].forEach(v => {
      const o = ctx.createOscillator();
      o.type = v.type;
      o.frequency.value = v.f;
      const g = ctx.createGain();
      g.gain.value = v.g;
      o.connect(g).connect(lp);
      o.start();
    });

    lp.connect(padGain).connect(master);
    padGain.connect(reverb);
  }

  function buildShimmer() {
    shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0;
    [880, 1318.5].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.6 : 0.35;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.11 + i * 0.07;
      const la = ctx.createGain();
      la.gain.value = 0.3;
      lfo.connect(la).connect(g.gain);
      o.connect(g).connect(shimmerGain);
      o.start();
      lfo.start();
    });
    shimmerGain.connect(reverb);
    shimmerGain.connect(master);
  }

  /* ---------- события ---------- */

  function thump(t, vol) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(58, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.35);
  }

  function heartbeatLoop() {
    if (!started) return;
    const v = mix.heart * 0.5;
    if (v > 0.01 && !muted && !document.hidden) {
      const t = ctx.currentTime + 0.05;
      thump(t, v);
      thump(t + 0.36, v * 0.6);
    }
    setTimeout(heartbeatLoop, 1150);
  }

  const NOTES = [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25]; // ля-минор
  let lastNote = -1;

  function pianoNote() {
    let idx;
    do { idx = Math.floor(Math.random() * NOTES.length); } while (idx === lastNote);
    lastNote = idx;
    const f = NOTES[idx];
    const t = ctx.currentTime + 0.02;
    const vol = 0.09 * mix.piano;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.8);

    [1, 2, 3].forEach((h, i) => {
      const o = ctx.createOscillator();
      o.frequency.value = f * h * (1 + (Math.random() - 0.5) * 0.0015);
      const og = ctx.createGain();
      og.gain.value = [1, 0.32, 0.1][i];
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + 4);
    });

    lp.connect(g);
    g.connect(reverb);
    g.connect(master);
  }

  function pianoLoop() {
    if (!started) return;
    if (mix.piano > 0.05 && !muted && !document.hidden) pianoNote();
    setTimeout(pianoLoop, 6000 + Math.random() * 9000);
  }

  function trainPass() {
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = sharedNoise;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 95;
    lp.Q.value = 1.2;
    const g = ctx.createGain();
    const vol = 0.11 * mix.train;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 4);
    g.gain.setValueAtTime(vol, t + 7);
    g.gain.linearRampToValueAtTime(0.0001, t + 13);
    src.connect(lp).connect(g).connect(master);
    g.connect(reverb);
    src.start(t);
    src.stop(t + 14);
  }

  function trainLoop() {
    if (!started) return;
    if (mix.train > 0.05 && !muted && !document.hidden) trainPass();
    setTimeout(trainLoop, 26000 + Math.random() * 30000);
  }

  // хруст стекла: щелчок из шума + хрустальные отзвуки + низкий удар
  function crack(intensity) {
    if (!started || muted) return;
    const t0 = ctx.currentTime + 0.01;

    const src = ctx.createBufferSource();
    src.buffer = sharedNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200 + Math.random() * 2600;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.45 * intensity, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.10 + 0.06 * intensity);
    src.connect(bp).connect(g);
    g.connect(master);
    g.connect(reverb);
    src.start(t0, Math.random() * 7);
    src.stop(t0 + 0.3);

    const n = 2 + Math.round(3 * intensity);
    for (let i = 0; i < n; i++) {
      const f = 1800 + Math.random() * 6800;
      const ts = t0 + Math.random() * 0.05;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f, ts);
      o.frequency.exponentialRampToValueAtTime(f * 0.97, ts + 0.4);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, ts);
      og.gain.linearRampToValueAtTime((0.03 + Math.random() * 0.06) * intensity, ts + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, ts + 0.18 + Math.random() * 0.35);
      o.connect(og);
      og.connect(master);
      og.connect(reverb);
      o.start(ts);
      o.stop(ts + 0.7);
    }

    if (intensity > 0.7) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(110, t0);
      o.frequency.exponentialRampToValueAtTime(46, t0 + 0.28);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.linearRampToValueAtTime(0.32 * intensity, t0 + 0.012);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
      o.connect(og).connect(master);
      o.start(t0);
      o.stop(t0 + 0.6);
    }
  }

  // далёкий гром: перекатывающийся шум через опускающийся фильтр
  function thunder(intensity) {
    if (!started || muted) return;
    const t0 = ctx.currentTime + 0.02;
    const src = ctx.createBufferSource();
    src.buffer = sharedNoise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(150, t0);
    lp.frequency.exponentialRampToValueAtTime(52, t0 + 3.5);
    lp.Q.value = 1.1;
    const g = ctx.createGain();
    const v = 0.15 * intensity;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(v, t0 + 0.5);
    g.gain.linearRampToValueAtTime(v * 0.45, t0 + 1.6);
    g.gain.linearRampToValueAtTime(v * 0.7, t0 + 2.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 5.5);
    src.connect(lp).connect(g);
    g.connect(master);
    g.connect(reverb);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + 6);
  }

  // капля: мягкий отклик мира на прикосновение
  function droplet() {
    if (!started || muted) return;
    const t0 = ctx.currentTime + 0.01;
    const f = 520 + Math.random() * 260;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f, t0);
    o.frequency.exponentialRampToValueAtTime(f * 0.94, t0 + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.045, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
    o.connect(g);
    g.connect(reverb);
    g.connect(master);
    o.start(t0);
    o.stop(t0 + 0.8);
  }

  /* ---------- публичное ---------- */

  function init() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    started = true;

    sharedNoise = noiseBuffer(8);

    // в скрытой вкладке звук мягко уходит, при возврате — возвращается
    document.addEventListener('visibilitychange', () => {
      if (!started) return;
      if (document.hidden) ramp(master.gain, 0.0001, 0.6);
      else if (!muted) ramp(master.gain, 0.85, 1.2);
    });

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22;
    comp.ratio.value = 8;
    comp.connect(ctx.destination);

    master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(comp);

    reverb = ctx.createConvolver();
    reverb.buffer = impulseResponse(3.2, 2.7);
    reverbWet = ctx.createGain();
    reverbWet.gain.value = 0.5;
    reverb.connect(reverbWet).connect(master);

    buildRain();
    buildPad();
    buildShimmer();

    ramp(master.gain, 0.85, 3);

    heartbeatLoop();
    setTimeout(pianoLoop, 4000);
    setTimeout(trainLoop, 12000);
  }

  function apply() {
    if (!started || muted) return;
    ramp(rainGain.gain, 0.30 * mix.rain);
    ramp(padGain.gain, 0.13 * mix.pad);
    ramp(shimmerGain.gain, 0.035 * mix.shimmer);
  }

  const sstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const gauss = (x, c, w) => Math.exp(-((x - c) * (x - c)) / (2 * w * w));

  function setProgress(p) {
    mix.heart   = (1 - sstep(0.04, 0.15, p)) + gauss(p, 0.945, 0.045) * 0.55;
    mix.rain    = sstep(0.16, 0.26, p) * (1 - sstep(0.64, 0.80, p));
    mix.pad     = sstep(0.06, 0.19, p) * (1 - sstep(0.85, 0.94, p));
    mix.piano   = sstep(0.25, 0.36, p) * (1 - sstep(0.70, 0.82, p));
    mix.train   = Math.min(1, gauss(p, 0.30, 0.09) + gauss(p, 0.52, 0.08));
    mix.shimmer = gauss(p, 0.82, 0.05);
    apply();
  }

  function toggleMute() {
    if (!started) { init(); return false; }
    muted = !muted;
    ramp(master.gain, muted ? 0.0001 : 0.85, 0.6);
    if (!muted) apply();
    return muted;
  }

  return { init, setProgress, toggleMute, crack, thunder, droplet, get started() { return started; } };
})();

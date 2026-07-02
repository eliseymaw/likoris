/* ══════════════════════════════════════════════════════════
   ЛИКОРИС · стекло
   Физика разлома: точка удара, радиальные лучи с фрактальной
   зазубренностью, концентрические кольца, зона дробления,
   грани-осколки, пыль, преломление света, вспышка.
   ══════════════════════════════════════════════════════════ */

window.Glass = (function () {

  // локальный прогресс сцены (q: рост трещин 0→1, a: общая видимость)
  const P = { q: 0, a: 1 };

  let cv, ctx, W, H, DPR;
  let cracks = [];     // { pts, cum, total, w0, w1, birth, grow, gen, lastLen, tipGlow }
  let panes = [];      // грани между трещинами
  let speckles = [];   // крошка у точки удара
  let sparkles = [];   // блики на изломах
  const dust = [];     // стеклянная пыль
  const DUST_MAX = 260;

  let impact = { x: 0, y: 0 };
  let maxR = 0;
  let flashV = 0;
  let lastQ = 0;
  let wasDrawn = false;
  let resizeTimer = null;

  const IMPACT_Q = 0.06;
  const RING_Q = [0.24, 0.46, 0.68];
  const thresholds = [
    { q: IMPACT_Q,  power: 1.0 },
    { q: RING_Q[0], power: 0.55 },
    { q: RING_Q[1], power: 0.62 },
    { q: RING_Q[2], power: 0.5 },
    { q: 0.85,      power: 0.4 },
  ];

  const api = { P, onBurst: null };

  /* ─────────── геометрия разлома ─────────── */

  // луч с многомасштабной зазубренностью: общий изгиб + дрожь + редкие изломы
  function jaggedRay(x, y, ang, len) {
    const pts = [{ x, y }];
    let a = ang, traveled = 0;
    const drift = (Math.random() - 0.5) * 0.16;
    while (traveled < len) {
      const step = 7 + Math.random() * 12;
      a += drift * (step / 40) + (Math.random() - 0.5) * 0.22;
      if (Math.random() < 0.07) a += (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.4);
      x += Math.cos(a) * step;
      y += Math.sin(a) * step;
      traveled += step;
      pts.push({ x, y });
    }
    return pts;
  }

  // рваная дуга кольцевой трещины
  function ringArc(cx, cy, r, a0, a1) {
    const pts = [];
    const steps = Math.max(5, Math.floor(Math.abs(a1 - a0) * r / 13));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = a0 + (a1 - a0) * t;
      const rr = r + Math.sin(t * 6.3 + r * 0.05) * 4 + (Math.random() - 0.5) * 8;
      pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
    }
    return pts;
  }

  function addCrack(pts, w0, w1, birth, grow, gen) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    }
    const c = { pts, cum, total: cum[cum.length - 1], w0, w1, birth, grow, gen, lastLen: 0 };
    cracks.push(c);
    return c;
  }

  function branchFrom(parent, birthShift, depth) {
    const n = parent.pts.length;
    const t0 = 0.2 + Math.random() * 0.6;
    const idx = Math.max(1, Math.floor(t0 * (n - 1)));
    const p = parent.pts[idx];
    const prev = parent.pts[idx - 1];
    const baseA = Math.atan2(p.y - prev.y, p.x - prev.x);
    const dir = baseA + (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6);
    const len = parent.total * (0.14 + Math.random() * 0.28);
    if (len < 18) return;
    const c = addCrack(
      jaggedRay(p.x, p.y, dir, len),
      parent.w0 * 0.45, parent.w1 * 0.6,
      parent.birth + birthShift + t0 * 0.1 + Math.random() * 0.06,
      0.05 + Math.random() * 0.03,
      depth
    );
    if (depth < 2 && Math.random() < 0.5) branchFrom(c, 0.04, depth + 1);
  }

  function generate() {
    cracks = [];
    panes = [];
    speckles = [];
    sparkles = [];
    dust.length = 0;

    impact.x = W * 0.5 + (Math.random() - 0.5) * W * 0.08;
    impact.y = H * 0.40 + (Math.random() - 0.5) * H * 0.05;
    maxR = Math.hypot(Math.max(impact.x, W - impact.x), Math.max(impact.y, H - impact.y));

    // радиальные лучи от точки удара
    const M = 12 + (Math.random() * 3 | 0);
    const radials = [];
    for (let i = 0; i < M; i++) {
      const a = (i / M) * Math.PI * 2 + (Math.random() - 0.5) * (Math.PI / M) * 0.9;
      const len = maxR * (0.55 + Math.random() * 0.5);
      const c = addCrack(
        jaggedRay(impact.x, impact.y, a, len),
        2.8, 0.25,
        IMPACT_Q + Math.random() * 0.045,
        0.05 + Math.random() * 0.04,
        0
      );
      radials.push({ a, c });
      const nb = 1 + (Math.random() * 3 | 0);
      for (let b = 0; b < nb; b++) branchFrom(c, 0.05, 1);
    }

    // концентрические кольца между лучами (паутина)
    const ringR = [0.10, 0.19, 0.33, 0.52].map(f => f * maxR);
    const ringBirth = [RING_Q[0], RING_Q[0] + 0.1, RING_Q[1], RING_Q[2]];
    ringR.forEach((r, ri) => {
      for (let i = 0; i < M; i++) {
        if (Math.random() < 0.13) continue; // разорванные сегменты
        let a0 = radials[i].a;
        let a1 = i + 1 < M ? radials[i + 1].a : radials[0].a + Math.PI * 2;
        a0 += (Math.random() - 0.5) * 0.06;
        a1 += (Math.random() - 0.5) * 0.06;
        addCrack(
          ringArc(impact.x, impact.y, r * (0.92 + Math.random() * 0.16), a0, a1),
          1.6, 0.7,
          ringBirth[ri] + (Math.random() - 0.5) * 0.06,
          0.045 + Math.random() * 0.025,
          1
        );
      }
    });

    // зона дробления: густые микротрещины у удара
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * ringR[0] * 0.85;
      addCrack(
        jaggedRay(impact.x + Math.cos(a) * d, impact.y + Math.sin(a) * d,
          Math.random() * Math.PI * 2, 14 + Math.random() * 34),
        0.8, 0.2,
        IMPACT_Q + Math.random() * 0.22,
        0.05,
        2
      );
    }

    // поздние длинные дотрещины к краям
    for (let i = 0; i < 6; i++) {
      const rad = radials[(Math.random() * M) | 0];
      branchFrom(rad.c, 0.72 + Math.random() * 0.08, 1);
    }

    // грани-осколки: треугольные «панели», по-разному ловящие свет
    for (let i = 0; i < M; i++) {
      const a0 = radials[i].a;
      const a1 = i + 1 < M ? radials[i + 1].a : radials[0].a + Math.PI * 2;
      const r = ringR[1] * (0.95 + Math.random() * 0.15);
      panes.push({
        x1: impact.x + Math.cos(a0) * r, y1: impact.y + Math.sin(a0) * r,
        x2: impact.x + Math.cos(a1) * r, y2: impact.y + Math.sin(a1) * r,
        light: Math.random() < 0.55,
        alpha: 0.015 + Math.random() * 0.035,
        ph: Math.random() * Math.PI * 2,
      });
    }

    // крошка у точки удара
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.pow(Math.random(), 1.6) * 30;
      speckles.push({
        x: impact.x + Math.cos(a) * d, y: impact.y + Math.sin(a) * d,
        r: 0.4 + Math.random() * 1.1,
        ph: Math.random() * Math.PI * 2,
      });
    }

    // блики на изломах
    cracks.forEach((c, ci) => {
      if (c.total < 70) return;
      const n = 1 + (Math.random() * 2 | 0);
      for (let i = 0; i < n; i++) {
        const v = 1 + (Math.random() * Math.random() * (c.pts.length - 2) | 0);
        sparkles.push({ ci, v, ph: Math.random() * Math.PI * 2, size: 2 + Math.random() * 3 });
      }
    });
  }

  /* ─────────── отрисовка ─────────── */

  const easeOut = f => 1 - Math.pow(1 - f, 3);

  // видимая часть трещины при прогрессе q; возвращает точки и долю роста
  function visiblePts(c, q) {
    const f0 = (q - c.birth) / c.grow;
    if (f0 <= 0) return null;
    const f = f0 >= 1 ? 1 : easeOut(f0);
    const target = c.total * f;
    const pts = [c.pts[0]];
    for (let i = 1; i < c.pts.length; i++) {
      if (c.cum[i] <= target) { pts.push(c.pts[i]); continue; }
      const seg = c.cum[i] - c.cum[i - 1];
      const t = (target - c.cum[i - 1]) / seg;
      pts.push({
        x: c.pts[i - 1].x + (c.pts[i].x - c.pts[i - 1].x) * t,
        y: c.pts[i - 1].y + (c.pts[i].y - c.pts[i - 1].y) * t,
      });
      break;
    }
    return pts.length > 1 ? { pts, f, len: target } : null;
  }

  function strokePath(pts, dx, dy) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x + dx, pts[0].y + dy);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x + dx, pts[i].y + dy);
    ctx.stroke();
  }

  function spawnDust(x, y, amount) {
    for (let i = 0; i < amount; i++) {
      if (dust.length >= DUST_MAX) return;
      dust.push({
        x, y,
        vx: (Math.random() - 0.5) * 46,
        vy: 15 + Math.random() * 60,
        life: 0.7 + Math.random() * 0.9,
        age: 0,
        r: 0.4 + Math.random() * 1.1,
      });
    }
  }

  function draw(dt, time) {
    const q = P.q, A = P.a;

    // всплески: рост пересёк порог — вспышка, дрожь, звук
    if (q > lastQ && A > 0.3) {
      let power = 0;
      for (const th of thresholds) {
        if (lastQ < th.q && q >= th.q) power = Math.max(power, th.power);
      }
      if (power > 0) {
        flashV = Math.max(flashV, power);
        if (api.onBurst) api.onBurst(power);
      }
    }
    lastQ = q;
    flashV *= Math.exp(-dt * 4.2);

    if (A <= 0.01 || q <= 0.005) {
      if (wasDrawn) { ctx.clearRect(0, 0, W, H); wasDrawn = false; }
      return;
    }
    wasDrawn = true;
    ctx.clearRect(0, 0, W, H);

    // предчувствие: точка напряжения перед ударом
    if (q < IMPACT_Q) {
      const t = q / IMPACT_Q;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(210,225,250,${0.5 * t * A * (0.6 + 0.4 * Math.sin(time * 6))})`;
      ctx.beginPath();
      ctx.arc(impact.x, impact.y, 1 + 2.2 * t, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      return;
    }

    /* грани-осколки: панели, по-разному ловящие свет */
    const paneIn = Math.min(1, Math.max(0, (q - RING_Q[1]) / 0.12));
    if (paneIn > 0) {
      ctx.globalCompositeOperation = 'source-over';
      for (const p of panes) {
        const breathe = 0.65 + 0.35 * Math.sin(time * 0.4 + p.ph);
        const a = p.alpha * paneIn * A * breathe;
        ctx.fillStyle = p.light ? `rgba(190,205,235,${a})` : `rgba(2,4,14,${a * 1.6})`;
        ctx.beginPath();
        ctx.moveTo(impact.x, impact.y);
        ctx.lineTo(p.x1, p.y1);
        ctx.lineTo(p.x2, p.y2);
        ctx.closePath();
        ctx.fill();
      }
    }

    /* трещины: тень → гало → преломление → яркая сердцевина */
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const c of cracks) {
      const vis = visiblePts(c, q);
      if (!vis) { c.lastLen = 0; continue; }
      const { pts, f, len } = vis;
      const wAvg = (c.w0 + c.w1) / 2;

      // пыль из растущего кончика
      if (len > c.lastLen + 3 && dust.length < DUST_MAX) {
        const tip = pts[pts.length - 1];
        spawnDust(tip.x, tip.y, 1 + (Math.random() * 2 | 0));
      }
      c.lastLen = len;

      // тёмная кромка (объём излома)
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `rgba(0,0,8,${0.38 * A})`;
      ctx.lineWidth = wAvg * 2.3;
      strokePath(pts, 1, 1.3);

      ctx.globalCompositeOperation = 'lighter';

      // широкое мягкое гало — только у крупных трещин, микро не видно
      if (c.gen < 2) {
        ctx.strokeStyle = `rgba(150,180,225,${0.06 * A})`;
        ctx.lineWidth = wAvg * 6;
        strokePath(pts, 0, 0);
      }

      // хроматическое преломление — только на полном качестве
      if (ql === 2) {
        ctx.lineWidth = Math.max(0.6, wAvg * 1.3);
        ctx.strokeStyle = `rgba(255,70,90,${0.09 * A})`;
        strokePath(pts, 0.9, 0);
        ctx.strokeStyle = `rgba(90,150,255,${0.09 * A})`;
        strokePath(pts, -0.9, 0);
      }

      // сердцевина: сужается и гаснет к кончику; пары сегментов одним штрихом
      for (let i = 1; i < pts.length; i += 2) {
        const iEnd = Math.min(i + 1, pts.length - 1);
        const s = c.cum[Math.min(iEnd, c.cum.length - 1)] / c.total;
        ctx.lineWidth = Math.max(0.3, c.w0 + (c.w1 - c.w0) * s);
        ctx.strokeStyle = `rgba(228,238,252,${(0.8 - 0.5 * s) * A})`;
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        if (iEnd > i) ctx.lineTo(pts[iEnd].x, pts[iEnd].y);
        ctx.stroke();
      }

      // светящийся фронт растущей трещины
      if (f < 1) {
        const tip = pts[pts.length - 1];
        ctx.fillStyle = `rgba(235,244,255,${0.8 * A})`;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 1.6 + c.w0 * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /* зона дробления у точки удара */
    const crush = Math.min(1, (q - IMPACT_Q) / 0.1);
    if (crush > 0) {
      const grd = ctx.createRadialGradient(impact.x, impact.y, 0, impact.x, impact.y, 34);
      grd.addColorStop(0, `rgba(225,236,252,${0.5 * crush * A})`);
      grd.addColorStop(0.4, `rgba(190,208,240,${0.16 * crush * A})`);
      grd.addColorStop(1, 'rgba(190,208,240,0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(impact.x, impact.y, 34, 0, Math.PI * 2);
      ctx.fill();

      for (const s of speckles) {
        const tw = 0.45 + 0.55 * Math.sin(time * 2.6 + s.ph);
        ctx.fillStyle = `rgba(230,240,252,${0.55 * crush * A * tw})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /* блики на изломах */
    for (const sp of sparkles) {
      const c = cracks[sp.ci];
      const vis = c.cum[sp.v] <= c.total * Math.min(1, easeOut(Math.max(0, (q - c.birth) / c.grow)));
      if (!vis) continue;
      const p = c.pts[sp.v];
      const tw = Math.max(0, Math.sin(time * 2.2 + sp.ph));
      const a = 0.55 * A * tw * tw;
      if (a < 0.02) continue;
      ctx.strokeStyle = `rgba(240,246,255,${a})`;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(p.x - sp.size * tw, p.y);
      ctx.lineTo(p.x + sp.size * tw, p.y);
      ctx.moveTo(p.x, p.y - sp.size * tw);
      ctx.lineTo(p.x, p.y + sp.size * tw);
      ctx.stroke();
    }

    /* стеклянная пыль */
    for (let i = dust.length - 1; i >= 0; i--) {
      const d = dust[i];
      d.age += dt;
      if (d.age >= d.life) { dust.splice(i, 1); continue; }
      d.vy += 320 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      const a = (1 - d.age / d.life) * 0.6 * A;
      ctx.fillStyle = `rgba(215,228,248,${a})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }

    /* вспышка в момент раскола */
    if (flashV > 0.01) {
      const grd = ctx.createRadialGradient(impact.x, impact.y, 0, impact.x, impact.y, maxR * 0.9);
      grd.addColorStop(0, `rgba(235,242,255,${0.5 * flashV * A})`);
      grd.addColorStop(0.35, `rgba(200,215,245,${0.18 * flashV * A})`);
      grd.addColorStop(1, 'rgba(200,215,245,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.globalCompositeOperation = 'source-over';
  }

  /* ─────────── публичное ─────────── */

  let dprCap = 1.5;
  let ql = 2;

  function resize() {
    DPR = Math.min(window.devicePixelRatio, dprCap);
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = W * DPR;
    cv.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  api.init = function () {
    cv = document.getElementById('glass');
    ctx = cv.getContext('2d');
    resize();
    generate();
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { resize(); generate(); }, 250);
    });
  };

  api.update = function (dt, time) {
    if (!ctx) return;
    draw(Math.min(dt, 0.05), time);
  };

  // адаптивное качество: разрешение слоя и число проходов отрисовки
  api.setQuality = function (level) {
    ql = level;
    dprCap = [1, 1.25, 1.5][level];
    if (ctx) resize();
  };

  return api;
})();

/* ══════════════════════════════════════════════════════════
   ЛИКОРИС · мир
   Частицы на GPU-шейдере (мерцание, разброс размеров, дрожь —
   бесплатно для CPU), реалистичные формы: зонтик ликориса,
   человек в полный рост, сколопендры с волной ног.
   ══════════════════════════════════════════════════════════ */

window.World = (function () {

  const MOBILE = window.innerWidth < 768;
  const N = MOBILE ? 2800 : 5600;
  const SAMPLE = 448; // разрешение растеризации форм
  const SIDES = [1, -1];

  let renderer, scene, camera, points, geometry, material;
  let positions;
  let shapes = {};
  let keyframes = [];
  let progress = 0;
  let rotY = 0;
  let mouseX = 0, mouseY = 0;
  let glDrawn = false;

  // живая физика
  let stir = 0;
  let wind = 0;
  const pulseN = { x: 0, y: 0 };
  let pulseS = 0;

  // адаптивное качество
  let qLevel = 2;
  let activeN = N;
  let dropFactor = 1;

  /* ─────────── генерация форм ─────────── */

  function randomBox(w, h, d) {
    const a = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      a[i * 3]     = (Math.random() - 0.5) * w;
      a[i * 3 + 1] = (Math.random() - 0.5) * h;
      a[i * 3 + 2] = (Math.random() - 0.5) * d;
    }
    return a;
  }

  function sphereShell(r, jitter) {
    const a = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const rr = r * (1 + (Math.random() - 0.5) * jitter);
      a[i * 3]     = s * Math.cos(t) * rr;
      a[i * 3 + 1] = u * rr;
      a[i * 3 + 2] = s * Math.sin(t) * rr;
    }
    return a;
  }

  function clumps(count, spread, sigma) {
    const centers = [];
    for (let c = 0; c < count; c++) {
      centers.push([
        (Math.random() - 0.5) * spread,
        (Math.random() - 0.5) * spread * 0.7,
        (Math.random() - 0.5) * 3,
      ]);
    }
    const a = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const c = centers[i % count];
      const g = () => (Math.random() + Math.random() + Math.random() - 1.5) * sigma;
      a[i * 3]     = c[0] + g();
      a[i * 3 + 1] = c[1] + g();
      a[i * 3 + 2] = c[2] + g() * 0.5;
    }
    return a;
  }

  function sampleDrawing(draw, scale, depth, yShift, scatter) {
    scatter = scatter == null ? 0.04 : scatter;
    const S = SAMPLE;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.clearRect(0, 0, S, S);
    g.fillStyle = g.strokeStyle = '#fff';
    g.lineCap = g.lineJoin = 'round';
    draw(g, S);
    const data = g.getImageData(0, 0, S, S).data;
    const px = [];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        if (data[(y * S + x) * 4 + 3] > 90) px.push(x, y);
      }
    }
    const a = new Float32Array(N * 3);
    const total = px.length / 2;
    for (let i = 0; i < N; i++) {
      const k = (Math.random() * total | 0) * 2;
      a[i * 3]     = (px[k] / S - 0.5) * scale + (Math.random() - 0.5) * scatter * scale;
      a[i * 3 + 1] = (0.5 - px[k + 1] / S) * scale + (yShift || 0) + (Math.random() - 0.5) * scatter * scale;
      a[i * 3 + 2] = (Math.random() - 0.5) * depth;
    }
    return a;
  }

  // Lycoris radiata: зонтик из шести цветков на вершине стебля,
  // узкие лепестки с S-образным завитком назад, длинные дуги тычинок
  function drawLily(g, S) {
    const cx = S * 0.5, top = S * 0.38;

    g.lineWidth = S * 0.011;
    g.beginPath();
    g.moveTo(cx, top + S * 0.05);
    g.quadraticCurveTo(cx - S * 0.04, top + S * 0.32, cx - S * 0.015, S * 0.97);
    g.stroke();

    const F = 5;
    for (let f = 0; f < F; f++) {
      const fa = (f / F) * Math.PI * 2 - Math.PI * 0.5 + 0.3; // цветки вокруг вершины, ни один не смотрит строго вниз
      const fx = cx + Math.cos(fa) * S * 0.09;
      const fy = top + Math.sin(fa) * S * 0.06;

      // узкие лепестки с сильным завитком назад
      for (let p = 0; p < 5; p++) {
        const pa = fa + (p - 2) * 0.30;
        const len = S * (0.125 + (p % 2) * 0.025);
        const ca = Math.cos(pa), sa = Math.sin(pa);
        const m1x = fx + ca * len * 0.85 - sa * len * 0.14;
        const m1y = fy + sa * len * 0.85 + ca * len * 0.14;
        const tx = fx + ca * len * 0.45 - sa * len * 0.72;
        const ty = fy + sa * len * 0.45 + ca * len * 0.72;
        g.lineWidth = S * 0.010;
        g.beginPath();
        g.moveTo(fx, fy);
        g.quadraticCurveTo(fx + ca * len * 0.55, fy + sa * len * 0.55, m1x, m1y);
        g.quadraticCurveTo(fx + ca * len * 1.05 - sa * len * 0.5, fy + sa * len * 1.05 + ca * len * 0.5, tx, ty);
        g.stroke();
        g.lineWidth = S * 0.005;
        g.beginPath();
        g.moveTo(fx, fy);
        g.quadraticCurveTo(fx + ca * len * 0.6, fy + sa * len * 0.6, m1x, m1y);
        g.stroke();
      }

      // длинные тычинки-«усы» — фирменный нимб ликориса
      for (let st = 0; st < 7; st++) {
        const sa2 = fa + (st - 3) * 0.15;
        const slen = S * (0.26 + (st % 3) * 0.035);
        const ca = Math.cos(sa2), sn = Math.sin(sa2);
        const tx = fx + ca * slen - sn * slen * 0.24;
        const ty = fy + sn * slen + ca * slen * 0.24 - S * 0.02;
        g.lineWidth = S * 0.004;
        g.beginPath();
        g.moveTo(fx, fy);
        g.quadraticCurveTo(fx + ca * slen * 0.6, fy + sn * slen * 0.6 - S * 0.015, tx, ty);
        g.stroke();
        g.beginPath();
        g.arc(tx, ty, S * 0.0075, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // человек в полный рост: голова чуть склонена, руки свободно
  // висят, ноги в лёгкой стойке — пропорции 1:7
  function drawSilhouette(g, S) {
    const u = S / 100;
    const cx = S * 0.5;

    g.beginPath();
    g.ellipse(cx - 0.6 * u, 13.5 * u, 5.1 * u, 6.1 * u, -0.1, 0, Math.PI * 2);
    g.fill();

    g.beginPath();
    g.moveTo(cx - 1.9 * u, 18 * u);
    g.lineTo(cx + 1.7 * u, 18 * u);
    g.lineTo(cx + 1.5 * u, 23 * u);
    g.lineTo(cx - 1.7 * u, 23 * u);
    g.closePath();
    g.fill();

    g.beginPath();
    g.moveTo(cx - 11.3 * u, 26 * u);
    g.bezierCurveTo(cx - 12 * u, 36 * u, cx - 8.6 * u, 44 * u, cx - 8.2 * u, 56 * u);
    g.lineTo(cx + 8.2 * u, 56 * u);
    g.bezierCurveTo(cx + 8.6 * u, 44 * u, cx + 12 * u, 36 * u, cx + 11.3 * u, 26 * u);
    g.bezierCurveTo(cx + 5 * u, 22.6 * u, cx - 5 * u, 22.6 * u, cx - 11.3 * u, 26 * u);
    g.closePath();
    g.fill();

    g.lineCap = 'round';
    for (const s of SIDES) {
      g.lineWidth = 3.4 * u;
      g.beginPath();
      g.moveTo(cx + s * 10.4 * u, 27 * u);
      g.quadraticCurveTo(cx + s * 13.6 * u, 38 * u, cx + s * 12.6 * u, 47.5 * u);
      g.stroke();
      g.lineWidth = 2.5 * u;
      g.beginPath();
      g.moveTo(cx + s * 12.6 * u, 47.5 * u);
      g.quadraticCurveTo(cx + s * 12.3 * u, 53 * u, cx + s * 11.6 * u, 58 * u);
      g.stroke();
      g.beginPath();
      g.ellipse(cx + s * 11.4 * u, 60.5 * u, 1.5 * u, 2.4 * u, s * 0.15, 0, Math.PI * 2);
      g.fill();

      g.lineWidth = 5 * u;
      g.beginPath();
      g.moveTo(cx + s * 4.4 * u, 57 * u);
      g.quadraticCurveTo(cx + s * 4.9 * u, 68 * u, cx + s * 4.3 * u, 78 * u);
      g.stroke();
      g.lineWidth = 3.4 * u;
      g.beginPath();
      g.moveTo(cx + s * 4.3 * u, 78 * u);
      g.quadraticCurveTo(cx + s * 4.5 * u, 86 * u, cx + s * 4.7 * u, 93.5 * u);
      g.stroke();
      g.beginPath();
      g.ellipse(cx + s * 5.8 * u, 95.3 * u, 3 * u, 1.3 * u, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  function buildShapes() {
    shapes.dust   = randomBox(16, 9, 8);
    shapes.gather = sphereShell(2.6, 0.5);
    shapes.lily   = sampleDrawing(drawLily, 7.4, 0.6, 0.9, 0.016);
    shapes.drift  = randomBox(18, 11, 10);
    shapes.clumps = clumps(7, 11, 1.1);
    shapes.stars  = sphereShell(7.5, 0.45);
    shapes.figure = sampleDrawing(drawSilhouette, 9.4, 0.5, -0.2);
    shapes.ascend = (() => {
      const a = new Float32Array(shapes.figure);
      for (let i = 0; i < N; i++) {
        a[i * 3]     += (Math.random() - 0.5) * 6;
        a[i * 3 + 1] += 5 + Math.random() * 6;
        a[i * 3 + 2] += (Math.random() - 0.5) * 4;
      }
      return a;
    })();
    shapes.embers = (() => {
      const a = randomBox(7, 4, 4);
      for (let i = 0; i < N; i++) a[i * 3 + 1] -= 1.5;
      return a;
    })();
  }

  /* ─────────── three.js: частицы на шейдере ─────────── */

  const VERT = `
    attribute float aScale;
    attribute float aPhase;
    uniform float uTime;
    uniform float uSize;
    uniform float uScale;
    uniform float uJitter;
    varying float vTw;
    void main() {
      vec3 p = position;
      float w1 = sin(uTime * 0.6 + aPhase);
      float w2 = cos(uTime * 0.45 + aPhase * 1.7);
      p.x += w1 * uJitter * 0.35;
      p.y += w2 * uJitter * 0.3;
      p.z += w1 * uJitter * 0.2;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vTw = 0.72 + 0.28 * sin(uTime * 1.9 + aPhase * 3.1);
      gl_PointSize = uSize * aScale * uScale / -mv.z;
      gl_Position = projectionMatrix * mv;
    }`;

  const FRAG = `
    uniform vec3 uColor;
    uniform float uOpacity;
    varying float vTw;
    void main() {
      vec2 uv = gl_PointCoord - 0.5;
      float d = length(uv) * 2.0;
      float a = smoothstep(1.0, 0.0, d);
      a *= a;
      gl_FragColor = vec4(uColor, a * uOpacity * vTw);
    }`;

  function initGL() {
    const canvas = document.getElementById('webgl');
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
    // мягким свечениям ретина не нужна: DPR 1.5 неотличим, пикселей вдвое меньше
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.z = 10;

    buildShapes();

    positions = new Float32Array(shapes.dust);
    const scales = new Float32Array(N);
    const phasesAttr = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const r = Math.random();
      scales[i] = 0.6 + r * r * 1.5; // немного крупных ярких — как настоящие звёзды
      phasesAttr[i] = Math.random() * Math.PI * 2;
    }

    geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phasesAttr, 1));

    material = new THREE.ShaderMaterial({
      uniforms: {
        uTime:    { value: 0 },
        uSize:    { value: 0.055 },
        uScale:   { value: renderer.domElement.height * 0.5 },
        uJitter:  { value: 0.45 },
        uColor:   { value: new THREE.Color('#23242c') },
        uOpacity: { value: 0.3 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    points = new THREE.Points(geometry, material);
    scene.add(points);

    window.addEventListener('pointermove', e => {
      mouseX = (e.clientX / window.innerWidth - 0.5);
      mouseY = (e.clientY / window.innerHeight - 0.5);
    }, { passive: true });
  }

  /* ─────────── ключевые кадры ─────────── */

  function setKeyframes(list) {
    keyframes = list
      .map(k => Object.assign({}, k, { colorObj: new THREE.Color(k.color) }))
      .sort((a, b) => a.p - b.p);
  }

  const smooth = t => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;

  function updateGL(dt, time) {
    if (!points || keyframes.length < 2) return;

    let i = 0;
    while (i < keyframes.length - 2 && progress > keyframes[i + 1].p) i++;
    const A = keyframes[i], B = keyframes[i + 1];
    const span = Math.max(B.p - A.p, 1e-5);
    const t = smooth(Math.min(1, Math.max(0, (progress - A.p) / span)));

    // частицы невидимы — не считаем и не рендерим
    const op = lerp(A.opacity, B.opacity, t);
    if (op < 0.005) {
      pulseS *= Math.exp(-dt * 3.4);
      if (glDrawn) { renderer.clear(); glDrawn = false; }
      return;
    }
    glDrawn = true;

    const sa = shapes[A.shape], sb = shapes[B.shape];
    const ease = 1 - Math.exp(-dt * (3.2 + stir * 2));

    // курсор и клик в мировых координатах
    const halfH = Math.tan(camera.fov * Math.PI / 360) * camera.position.z;
    const halfW = halfH * camera.aspect;
    const cosR = Math.cos(rotY), sinR = Math.sin(rotY);
    const cwx = mouseX * 2 * halfW;
    const cy = -mouseY * 2 * halfH;
    const cx = cwx * cosR, cz = -cwx * sinR;
    const pwx = pulseN.x * 2 * halfW;
    const py = -pulseN.y * 2 * halfH;
    const px = pwx * cosR, pz = -pwx * sinR;

    const CR = 2.1, CR2 = CR * CR, cf = 2.2 * dt;
    const PR = 2.5 + (1 - pulseS) * 2.5, PR2 = PR * PR;
    const pf = 10 * pulseS * dt;
    const hasPulse = pulseS > 0.02;

    for (let j = 0; j < activeN; j++) {
      const j3 = j * 3;
      const tx = lerp(sa[j3], sb[j3], t);
      const ty = lerp(sa[j3 + 1], sb[j3 + 1], t);
      const tz = lerp(sa[j3 + 2], sb[j3 + 2], t);
      let X = positions[j3] + (tx - positions[j3]) * ease;
      let Y = positions[j3 + 1] + (ty - positions[j3 + 1]) * ease;
      let Z = positions[j3 + 2] + (tz - positions[j3 + 2]) * ease;

      let dx = X - cx, dy = Y - cy, dz = Z - cz;
      let d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < CR2 && d2 > 1e-4) {
        const d = Math.sqrt(d2);
        const push = (1 - d / CR) * cf / d;
        X += dx * push; Y += dy * push; Z += dz * push;
      }
      if (hasPulse) {
        dx = X - px; dy = Y - py; dz = Z - pz;
        d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < PR2 && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          const push = (1 - d / PR) * pf / d;
          X += dx * push; Y += dy * push; Z += dz * push;
        }
      }

      positions[j3] = X;
      positions[j3 + 1] = Y;
      positions[j3 + 2] = Z;
    }
    geometry.attributes.position.needsUpdate = true;
    pulseS *= Math.exp(-dt * 3.4);

    const un = material.uniforms;
    un.uTime.value = time;
    un.uJitter.value = lerp(A.jitter, B.jitter, t) * (1 + stir * 2.4);
    un.uSize.value = lerp(A.size, B.size, t);
    un.uOpacity.value = op;
    un.uColor.value.copy(A.colorObj).lerp(B.colorObj, t);

    const spin = lerp(A.spin, B.spin, t);
    rotY += spin * dt;
    const align = t < 0.5 ? A.align : B.align;
    if (align) rotY *= Math.pow(0.2, dt);
    points.rotation.y = rotY;
    points.rotation.z = Math.sin(time * 0.22) * 0.02 + wind * 0.03;

    camera.position.x += (mouseX * 0.9 - camera.position.x) * 0.03;
    camera.position.y += (-mouseY * 0.6 - camera.position.y) * 0.03;
    camera.lookAt(0, 0, 0);

    renderer.render(scene, camera);
  }

  /* ─────────── 2D-атмосфера ─────────── */

  const P = { rain: 0, dir: 1, petals: 0, creature: 0, morph: 0, stars: 0, embers: 0 };

  let actx, acv, W, H, DPR2;
  const drops = [];
  const petals = [];
  const creatures = [];
  const ripples = [];
  const meteors = [];
  const embers = [];
  const DROPS_MAX = MOBILE ? 110 : 240;
  let meteorTimer = 4;
  const BUCKET_A = [0.07, 0.13, 0.2];
  const SEG_SPACING = 6;   // шаг позвоночника сколопендры
  const SEG_COUNT = 26;

  function initAtmo() {
    acv = document.getElementById('atmo');
    actx = acv.getContext('2d');
    resizeAtmo();

    for (let i = 0; i < DROPS_MAX; i++) {
      drops.push({
        x: Math.random() * W,
        y: Math.random() * H,
        len: 9 + Math.random() * 16,
        sp: 520 + Math.random() * 480,
      });
    }
    for (let i = 0; i < 16; i++) {
      petals.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 3 + Math.random() * 5,
        ph: Math.random() * Math.PI * 2,
        sp: 26 + Math.random() * 30,
      });
    }
    const CRN = MOBILE ? 4 : 6;
    for (let i = 0; i < CRN; i++) {
      creatures.push({
        x: Math.random() * W,
        y: Math.random() * H,
        a: Math.random() * Math.PI * 2,
        sp: 70 + Math.random() * 50,
        seed: Math.random() * 100,
        pts: [],
      });
    }
    for (let i = 0; i < 42; i++) {
      embers.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vy: 14 + Math.random() * 30,
        ph: Math.random() * Math.PI * 2,
        r: 0.7 + Math.random() * 1.1,
        warm: Math.random() < 0.6,
      });
    }
  }

  function resizeAtmo() {
    const cap = [1, 1.25, 1.5][qLevel];
    DPR2 = Math.min(window.devicePixelRatio, cap);
    W = window.innerWidth;
    H = window.innerHeight;
    acv.width = W * DPR2;
    acv.height = H * DPR2;
    actx.setTransform(DPR2, 0, 0, DPR2, 0, 0);
  }

  let atmoDrawn = false;

  // сколопендра: сегменты по позвоночнику, метахрональная волна ног,
  // усики, движение рывками; при morph→1 растворяется в линию памяти
  function drawCreature(c, dt, time, morph, baseA) {
    const mpx = (mouseX + 0.5) * W;
    const mpy = (mouseY + 0.5) * H;

    c.a += (Math.sin(time * 0.7 + c.seed) * 0.9 + Math.sin(time * 0.33 + c.seed * 2.3) * 0.6) * dt * 1.6;

    // страх бежит от взгляда
    const fdx = c.x - mpx, fdy = c.y - mpy;
    const fd2 = fdx * fdx + fdy * fdy;
    if (fd2 < 48400 && fd2 > 1) {
      const fd = Math.sqrt(fd2);
      const desired = Math.atan2(fdy, fdx);
      let diff = desired - c.a;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      c.a += diff * Math.min(1, dt * 4) * (1 - fd / 220);
    }

    // движение рывками, как у настоящей: разгон — пауза — разгон
    const surge = 0.45 + 0.75 * Math.max(0, Math.sin(time * 0.9 + c.seed * 3));
    const v = c.sp * surge * (1 + morph * 0.6);
    c.x += Math.cos(c.a) * v * dt;
    c.y += Math.sin(c.a) * v * dt;

    const off = 110;
    if (c.x < -off || c.x > W + off || c.y < -off || c.y > H + off) {
      c.x = Math.random() * W;
      c.y = Math.random() * H;
      c.pts.length = 0;
    }

    // позвоночник с фиксированным шагом — тело держит форму
    if (!c.pts.length ||
        Math.hypot(c.x - c.pts[0].x, c.y - c.pts[0].y) >= SEG_SPACING) {
      c.pts.unshift({ x: c.x, y: c.y });
      if (c.pts.length > SEG_COUNT) c.pts.pop();
    }
    const pts = c.pts;
    if (pts.length < 5) return;

    if (morph < 0.98) {
      const segA = (1 - morph) * baseA;

      // мягкая подсветка под телом — силуэт читается на чёрном
      actx.strokeStyle = `rgba(150,42,42,${0.12 * segA})`;
      actx.lineWidth = 11 * (1 - morph * 0.5);
      actx.lineCap = 'round';
      actx.beginPath();
      actx.moveTo(pts[0].x, pts[0].y);
      for (let s = 1; s < pts.length; s++) actx.lineTo(pts[s].x, pts[s].y);
      actx.stroke();

      for (let s = 1; s < pts.length; s++) {
        const p = pts[s], prev = pts[s - 1];
        let dirx = prev.x - p.x, diry = prev.y - p.y;
        const dl = Math.hypot(dirx, diry) || 1;
        dirx /= dl; diry /= dl;
        const nx = -diry, ny = dirx;
        const k = s / pts.length;
        const wBody = (4.4 * (1 - k * 0.62) + 0.7) * (1 - morph * 0.5);

        // ноги: волна пробегает вдоль тела
        if (s % 2 === 0 && s > 1 && s < pts.length - 1) {
          const wave = Math.sin(time * 11 - s * 0.65 + c.seed * 2);
          const legLen = (7.5 + 2 * (1 - k)) * (1 - morph);
          actx.lineWidth = 1.1;
          actx.strokeStyle = `rgba(172,64,50,${0.65 * segA * (1 - k * 0.4)})`;
          for (const sgn of SIDES) {
            const fx = p.x + nx * sgn * (wBody + legLen) + dirx * wave * 5;
            const fy = p.y + ny * sgn * (wBody + legLen) + diry * wave * 5;
            actx.beginPath();
            actx.moveTo(p.x + nx * sgn * wBody * 0.7, p.y + ny * sgn * wBody * 0.7);
            actx.quadraticCurveTo(
              p.x + nx * sgn * (wBody + legLen * 0.5) - dirx * 2,
              p.y + ny * sgn * (wBody + legLen * 0.5) - diry * 2,
              fx, fy
            );
            actx.stroke();
          }
        }

        // сегмент: тёмный хитин + светлая спинная полоса
        actx.fillStyle = `rgba(88,20,26,${(0.8 - k * 0.35) * segA})`;
        actx.beginPath();
        actx.arc(p.x, p.y, wBody, 0, Math.PI * 2);
        actx.fill();
        actx.fillStyle = `rgba(196,74,64,${0.4 * segA * (1 - k)})`;
        actx.beginPath();
        actx.arc(p.x, p.y, wBody * 0.42, 0, Math.PI * 2);
        actx.fill();
      }

      // голова и усики
      const hd = pts[0], nk = pts[1];
      let hx = hd.x - nk.x, hy = hd.y - nk.y;
      const hl = Math.hypot(hx, hy) || 1;
      hx /= hl; hy /= hl;
      const headR = 5.4 * (1 - morph * 0.55);
      actx.fillStyle = `rgba(70,14,20,${0.9 * segA})`;
      actx.beginPath();
      actx.arc(hd.x + hx * 2, hd.y + hy * 2, headR, 0, Math.PI * 2);
      actx.fill();
      actx.lineWidth = 1;
      actx.strokeStyle = `rgba(160,54,46,${0.75 * segA})`;
      for (const sgn of SIDES) {
        const wig = Math.sin(time * 6 + c.seed + sgn) * 0.2;
        const aa = Math.atan2(hy, hx) + sgn * (0.45 + wig);
        actx.beginPath();
        actx.moveTo(hd.x + hx * 3, hd.y + hy * 3);
        actx.quadraticCurveTo(
          hd.x + Math.cos(aa) * 9, hd.y + Math.sin(aa) * 9,
          hd.x + Math.cos(aa + sgn * 0.3) * 16, hd.y + Math.sin(aa + sgn * 0.3) * 16
        );
        actx.stroke();
      }
    }

    if (morph > 0.15) {
      const lineA = morph * baseA;
      actx.strokeStyle = `rgba(190,200,220,${0.3 * lineA})`;
      actx.lineWidth = 1.1;
      actx.beginPath();
      actx.moveTo(pts[0].x, pts[0].y);
      for (let s = 1; s < pts.length - 1; s++) {
        const q = pts[s], n = pts[s + 1];
        actx.quadraticCurveTo(q.x, q.y, (q.x + n.x) / 2, (q.y + n.y) / 2);
      }
      actx.stroke();
    }
  }

  function updateAtmo(dt, time) {
    const idle = P.rain < 0.01 && P.petals < 0.01 && P.creature < 0.01 &&
                 P.stars < 0.01 && P.embers < 0.01 && !ripples.length && !meteors.length;
    if (idle) {
      if (atmoDrawn) { actx.clearRect(0, 0, W, H); atmoDrawn = false; }
      return;
    }
    atmoDrawn = true;
    actx.clearRect(0, 0, W, H);

    if (P.rain > 0.01) {
      const count = Math.floor(DROPS_MAX * P.rain * dropFactor);
      const slant = 0.07 + wind * 0.4;
      actx.lineWidth = 1;
      actx.lineCap = 'round';
      for (let b = 0; b < 3; b++) {
        actx.strokeStyle = `rgba(168,188,214,${BUCKET_A[b] * P.rain})`;
        actx.beginPath();
        for (let i = b; i < count; i += 3) {
          const d = drops[i];
          d.y += d.sp * dt * P.dir;
          d.x += d.sp * dt * slant;
          if (P.dir > 0 && d.y > H + 30) { d.y = -30; d.x = Math.random() * W; }
          if (P.dir < 0 && d.y < -30)    { d.y = H + 30; d.x = Math.random() * W; }
          if (d.x > W + 20) d.x = -20;
          if (d.x < -20) d.x = W + 20;
          actx.moveTo(d.x, d.y);
          actx.lineTo(d.x - d.len * slant, d.y - d.len * P.dir);
        }
        actx.stroke();
      }
    }

    if (P.petals > 0.01) {
      actx.lineWidth = 1.6;
      actx.strokeStyle = `rgba(213,39,60,${0.35 * P.petals})`;
      for (const pt of petals) {
        pt.y += pt.sp * dt;
        pt.x += Math.sin(time * 0.8 + pt.ph) * 24 * dt + wind * 60 * dt;
        if (pt.y > H + 12) { pt.y = -12; pt.x = Math.random() * W; }
        const tilt = Math.sin(time * 1.1 + pt.ph);
        actx.beginPath();
        actx.ellipse(pt.x, pt.y, pt.r, pt.r * 0.38, tilt, 0, Math.PI * 2);
        actx.stroke();
      }
    }

    if (P.creature > 0.01) {
      for (const c of creatures) drawCreature(c, dt, time, P.morph, P.creature);
    }

    actx.globalCompositeOperation = 'lighter';

    if (P.stars > 0.3) {
      meteorTimer -= dt;
      if (meteorTimer <= 0) {
        meteorTimer = 6 + Math.random() * 9;
        const a = Math.PI * (0.12 + Math.random() * 0.12);
        const sp = 700 + Math.random() * 400;
        meteors.push({
          x: W * (0.05 + Math.random() * 0.6),
          y: H * (0.04 + Math.random() * 0.22),
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          age: 0,
          life: 0.7 + Math.random() * 0.5,
        });
      }
    }
    for (let i = meteors.length - 1; i >= 0; i--) {
      const mt = meteors[i];
      mt.age += dt;
      if (mt.age >= mt.life) { meteors.splice(i, 1); continue; }
      mt.x += mt.vx * dt;
      mt.y += mt.vy * dt;
      const a = Math.sin((mt.age / mt.life) * Math.PI) * 0.8;
      const spd = Math.hypot(mt.vx, mt.vy);
      const tx = mt.vx / spd, ty = mt.vy / spd;
      for (let s = 0; s < 3; s++) {
        const L0 = 40 * s, L1 = 40 * (s + 1);
        actx.strokeStyle = `rgba(220,232,252,${a * (1 - s * 0.32)})`;
        actx.lineWidth = 1.3 - s * 0.35;
        actx.beginPath();
        actx.moveTo(mt.x - tx * L0, mt.y - ty * L0);
        actx.lineTo(mt.x - tx * L1, mt.y - ty * L1);
        actx.stroke();
      }
      actx.fillStyle = `rgba(240,246,255,${a})`;
      actx.beginPath();
      actx.arc(mt.x, mt.y, 1.6, 0, Math.PI * 2);
      actx.fill();
    }

    if (P.embers > 0.02) {
      for (const e of embers) {
        e.y -= e.vy * dt;
        e.x += Math.sin(time * 0.7 + e.ph) * 14 * dt;
        if (e.y < -10) { e.y = H + 10; e.x = Math.random() * W; }
        const tw = 0.5 + 0.5 * Math.sin(time * 2.2 + e.ph * 3);
        const a = 0.5 * P.embers * tw;
        actx.fillStyle = e.warm
          ? `rgba(216,150,82,${a})`
          : `rgba(213,66,66,${a * 0.85})`;
        actx.beginPath();
        actx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        actx.fill();
      }
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.age += dt;
      if (rp.age >= rp.life) { ripples.splice(i, 1); continue; }
      const k = rp.age / rp.life;
      const ek = 1 - Math.pow(1 - k, 3);
      const alpha = (1 - k) * 0.35;
      actx.lineWidth = 1.2;
      actx.strokeStyle = `rgba(205,220,244,${alpha})`;
      actx.beginPath();
      actx.arc(rp.x, rp.y, ek * 110, 0, Math.PI * 2);
      actx.stroke();
      actx.strokeStyle = `rgba(213,39,60,${alpha * 0.55})`;
      actx.beginPath();
      actx.arc(rp.x, rp.y, ek * 74, 0, Math.PI * 2);
      actx.stroke();
    }

    actx.globalCompositeOperation = 'source-over';
  }

  /* ─────────── публичное ─────────── */

  let resizeTimer = null;

  function init() {
    initGL();
    initAtmo();
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        renderer.setSize(window.innerWidth, window.innerHeight);
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        material.uniforms.uScale.value = renderer.domElement.height * 0.5;
        resizeAtmo();
      }, 150);
    });
  }

  function update(dt, time) {
    dt = Math.min(dt, 0.05);
    updateGL(dt, time);
    updateAtmo(dt, time);
  }

  function poke(pxx, pyy) {
    pulseN.x = pxx / window.innerWidth - 0.5;
    pulseN.y = pyy / window.innerHeight - 0.5;
    pulseS = 1;
    ripples.push({ x: pxx, y: pyy, age: 0, life: 0.9 });
  }

  function setMotion(s, w) {
    stir = s;
    wind = w;
  }

  function setQuality(level) {
    qLevel = level;
    const f = [0.45, 0.7, 1][level];
    activeN = Math.floor(N * f);
    dropFactor = f;
    if (geometry) geometry.setDrawRange(0, activeN);
    if (renderer) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, [1, 1.25, 1.5][level]));
      renderer.setSize(window.innerWidth, window.innerHeight);
      material.uniforms.uScale.value = renderer.domElement.height * 0.5;
    }
    resizeAtmo();
  }

  return {
    init,
    update,
    setKeyframes,
    setProgress(p) { progress = p; },
    poke,
    setMotion,
    setQuality,
    params: P,
  };
})();

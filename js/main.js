/* ══════════════════════════════════════════════════════════
   ЛИКОРИС · режиссура
   Lenis + GSAP ScrollTrigger. Мир дышит, чувствует курсор,
   скорость руки и прикосновения. Качество — адаптивное.
   ══════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  // Движение — содержание этого сайта, и вход за явным кликом,
  // поэтому системный prefers-reduced-motion не выключает историю,
  // а лишь приглушает качество; статичная версия — по ?static.
  const urlq = new URLSearchParams(location.search);
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const libsOk = window.gsap && window.ScrollTrigger && window.Lenis && window.THREE;
  const reduced = urlq.has('static') || !libsOk;

  const preloader = document.getElementById('preloader');

  // деградация без потери содержания: текст просто виден
  if (reduced || !libsOk) {
    document.body.classList.add('reduced');
    document.body.classList.remove('locked');
    const hide = () => { preloader.style.display = 'none'; };
    preloader.addEventListener('click', hide);
    preloader.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') hide(); });
    if (!libsOk) hide();
    return;
  }

  gsap.registerPlugin(ScrollTrigger);

  const FINE_POINTER = window.matchMedia('(pointer: fine)').matches;

  /* ─────────── плавный скролл ─────────── */

  const lenis = new Lenis({ duration: 1.7, smoothWheel: true });
  lenis.stop();
  lenis.on('scroll', ScrollTrigger.update);

  /* ─────────── мир ─────────── */

  World.init();
  Glass.init();
  const P = World.params;

  /* ─────────── живой цикл: скорость, курсор, молнии, качество ─────────── */

  let entered = false;
  let time = 0;

  // инерционный перекос текста от скорости прокрутки.
  // Перекашиваются только контенты видимых сцен: слой всего #story
  // высотой в 17 000px браузеру пришлось бы тайлить и перерисовывать.
  const activeSkews = new Set();
  let lastSkew = 0;

  // курсор-присутствие
  const cursorEl = document.getElementById('cursor');
  const cursorX = gsap.quickSetter(cursorEl, 'x', 'px');
  const cursorY = gsap.quickSetter(cursorEl, 'y', 'px');
  let mx = window.innerWidth / 2, my = window.innerHeight / 2;
  let cx = mx, cy = my;

  // наклон осколков к руке
  const shardTilt = [];
  document.querySelectorAll('.shard').forEach((sh, i) => {
    shardTilt.push({
      rx: gsap.quickTo(sh, 'rotationX', { duration: 0.9, ease: 'power2.out' }),
      ry: gsap.quickTo(sh, 'rotationY', { duration: 0.9, ease: 'power2.out' }),
      f: 0.7 + (i % 3) * 0.35,
    });
  });

  if (FINE_POINTER) {
    window.addEventListener('pointermove', e => {
      mx = e.clientX;
      my = e.clientY;
      const nx = mx / window.innerWidth - 0.5;
      const ny = my / window.innerHeight - 0.5;
      for (const s of shardTilt) {
        s.rx(-ny * 7 * s.f);
        s.ry(nx * 10 * s.f);
      }
    }, { passive: true });
  }

  // далёкие молнии в дождливых сценах
  let nextFlash = 7;
  function lightningStrike() {
    gsap.timeline()
      .to('#lightning', { opacity: 0.28, duration: 0.07, ease: 'none' })
      .to('#lightning', { opacity: 0.07, duration: 0.09, ease: 'none' })
      .to('#lightning', { opacity: 0.24, duration: 0.06, ease: 'none' })
      .to('#lightning', { opacity: 0, duration: 0.6, ease: 'power2.out' });
    setTimeout(() => Sound.thunder(0.5 + Math.random() * 0.5), 900 + Math.random() * 1900);
  }

  // адаптивное качество: следим за FPS, при нехватке — снижаем
  let qLevel = 2, fpsAcc = 0, fpsFrames = 0;

  function applyQuality() {
    World.setQuality(qLevel);
    Glass.setQuality(qLevel);
    document.body.classList.toggle('mid-fx', qLevel <= 1);
    document.body.classList.toggle('low-fx', qLevel === 0);
  }

  gsap.ticker.add((t, dtMs) => {
    lenis.raf(t * 1000);
    const dt = Math.min(dtMs / 1000, 0.05);
    time += dt;

    // физика скорости: взбалтывание частиц, ветер, перекос текста
    const v = lenis.velocity || 0;
    World.setMotion(Math.min(1, Math.abs(v) / 50), Math.max(-1, Math.min(1, v / 70)));
    const sk = Math.max(-1.8, Math.min(1.8, v * 0.04));
    if (qLevel > 0 && Math.abs(sk - lastSkew) > 0.02) {
      lastSkew = sk;
      activeSkews.forEach(fn => fn(sk));
    }

    World.update(dt, time);
    Glass.update(dt, time);

    // след курсора с мягким отставанием
    if (FINE_POINTER && entered) {
      cx += (mx - cx) * Math.min(1, dt * 9);
      cy += (my - cy) * Math.min(1, dt * 9);
      cursorX(cx);
      cursorY(cy);
    }

    // молния, когда идёт дождь
    if (entered && time > nextFlash) {
      nextFlash = time + 9 + Math.random() * 14;
      if (P.rain > 0.45) lightningStrike();
    }

    // регулятор качества (скрытая вкладка и лаг-спайки — не показатель)
    if (entered && !document.hidden && dtMs < 100) {
      fpsAcc += dt;
      fpsFrames++;
      if (fpsAcc >= 1.5) {
        const fps = fpsFrames / fpsAcc;
        fpsAcc = 0;
        fpsFrames = 0;
        if (fps < 50 && qLevel > 0) {
          qLevel--;
          applyQuality();
        }
      }
    }
  });
  gsap.ticker.lagSmoothing(0);

  /* ─────────── прикосновение к миру ─────────── */

  window.addEventListener('pointerdown', e => {
    if (!entered) return;
    if (e.target.closest('button') || e.target.closest('#preloader')) return;
    World.poke(e.clientX, e.clientY);
    Sound.droplet();
    if (FINE_POINTER) {
      gsap.fromTo(cursorEl, { scale: 1.8 }, { scale: 1, duration: 0.8, ease: 'elastic.out(1, 0.45)' });
    }
  }, { passive: true });

  /* ─────────── ключевые кадры частиц ─────────── */

  function sceneP(id, frac) {
    const el = document.getElementById(id);
    const doc = document.documentElement.scrollHeight - window.innerHeight;
    const v = (el.offsetTop + el.offsetHeight * (frac == null ? 0.5 : frac) - window.innerHeight * 0.5) / doc;
    return Math.min(1, Math.max(0, v));
  }

  function buildKeyframes() {
    World.setKeyframes([
      { p: 0,                          shape: 'dust',   color: '#23242c', size: 0.055, opacity: 0.30, jitter: 0.45, spin: 0.03,  align: false },
      { p: sceneP('s-epigraph'),       shape: 'gather', color: '#58202b', size: 0.06,  opacity: 0.40, jitter: 0.35, spin: 0.06,  align: false },
      { p: sceneP('s-lily'),           shape: 'lily',   color: '#e0344a', size: 0.085, opacity: 0.85, jitter: 0.10, spin: 0,     align: true  },
      { p: sceneP('s-rain', 0.75),     shape: 'drift',  color: '#33404f', size: 0.05,  opacity: 0.28, jitter: 0.55, spin: 0.02,  align: false },
      { p: sceneP('s-memory'),         shape: 'clumps', color: '#9aa3b5', size: 0.055, opacity: 0.38, jitter: 0.30, spin: 0.04,  align: false },
      { p: sceneP('s-crack'),          shape: 'clumps', color: '#8892a6', size: 0.05,  opacity: 0.34, jitter: 1.25, spin: 0.05,  align: false },
      { p: sceneP('s-fear'),           shape: 'drift',  color: '#451018', size: 0.05,  opacity: 0.24, jitter: 0.50, spin: 0.02,  align: false },
      { p: sceneP('s-cosmos', 0.3),    shape: 'stars',  color: '#e6ecf8', size: 0.075, opacity: 0.95, jitter: 0.20, spin: 0.05,  align: false },
      { p: sceneP('s-cosmos', 0.85),   shape: 'figure', color: '#eef2fb', size: 0.068, opacity: 1.0,  jitter: 0.06, spin: 0,     align: true  },
      { p: sceneP('s-time'),           shape: 'figure', color: '#dde4f2', size: 0.062, opacity: 0.95, jitter: 0.08, spin: -0.45, align: false },
      { p: sceneP('s-alone'),          shape: 'figure', color: '#bcc4d4', size: 0.055, opacity: 0.65, jitter: 0.05, spin: 0,     align: true  },
      { p: sceneP('s-light', 0.7),     shape: 'ascend', color: '#ffffff', size: 0.07,  opacity: 0.0,  jitter: 0.60, spin: 0,     align: false },
      { p: sceneP('s-silence'),        shape: 'dust',   color: '#1a1a20', size: 0.04,  opacity: 0.0,  jitter: 0.40, spin: 0.02,  align: false },
      { p: sceneP('s-final'),          shape: 'embers', color: '#7a2230', size: 0.05,  opacity: 0.22, jitter: 0.50, spin: 0.02,  align: false },
      { p: 1,                          shape: 'embers', color: '#7a2230', size: 0.05,  opacity: 0.22, jitter: 0.50, spin: 0.02,  align: false },
    ]);
  }

  /* ─────────── глобальный прогресс ─────────── */

  const progressFill = document.getElementById('progress-fill');
  let lastSoundP = -1;

  ScrollTrigger.create({
    trigger: document.body,
    start: 0,
    end: () => document.documentElement.scrollHeight - window.innerHeight,
    onUpdate(self) {
      World.setProgress(self.progress);
      progressFill.style.transform = `scaleY(${self.progress})`;
      // аудио-граф не дёргаем на каждый пиксель скролла
      if (Math.abs(self.progress - lastSoundP) > 0.004) {
        lastSoundP = self.progress;
        Sound.setProgress(self.progress);
      }
    },
  });

  /* ─────────── текст: слова оживают по одному ─────────── */

  // оборачивает каждое слово в span, сохраняя <br>, <em> и неразрывные пробелы
  function splitWords(el) {
    const walk = node => {
      [...node.childNodes].forEach(ch => {
        if (ch.nodeType === 3) {
          const frag = document.createDocumentFragment();
          ch.textContent.split(/( +)/).forEach(part => {
            if (!part) return;
            if (/^ +$/.test(part)) {
              frag.appendChild(document.createTextNode(' '));
            } else {
              const s = document.createElement('span');
              s.className = 'w';
              s.textContent = part;
              frag.appendChild(s);
            }
          });
          ch.replaceWith(frag);
        } else if (ch.nodeType === 1 && ch.tagName !== 'BR') {
          walk(ch);
        }
      });
    };
    walk(el);
    return el.querySelectorAll('.w');
  }

  // на мобильных blur в ревилах слишком дорог — обходимся движением;
  // при системном «уменьшить движение» стартуем со среднего качества
  const LITE = window.innerWidth < 768;
  if (LITE || (prefersReduced && !urlq.has('motion'))) {
    qLevel = 1;
    applyQuality();
  }

  // честно предложить тихую версию тем, у кого анимации приглушены
  if (prefersReduced) {
    const note = document.createElement('p');
    note.className = 'pre-quiet';
    note.innerHTML = 'в вашей системе анимации приглушены&nbsp;— <a href="?static">есть тихая версия</a>';
    note.addEventListener('click', e => e.stopPropagation());
    preloader.querySelector('.pre-inner').appendChild(note);
  }

  gsap.utils.toArray('.scene').forEach(scene => {
    const els = scene.querySelectorAll('[data-anim]');
    if (!els.length) return;

    const rest = [];
    els.forEach(el => {
      if (el.tagName === 'H2') {
        const words = splitWords(el);
        gsap.set(el, { opacity: 1 });
        gsap.fromTo(words,
          LITE
            ? { opacity: 0, y: '0.5em' }
            : { opacity: 0, y: '0.65em', rotate: () => gsap.utils.random(-3.5, 3.5) },
          {
            opacity: 1, y: 0, rotate: 0,
            stagger: 0.05, ease: 'none',
            scrollTrigger: { trigger: scene, start: 'top 75%', end: 'top 22%', scrub: true },
          });
        // blur на контейнере: одна фильтр-поверхность вместо дюжины
        if (!LITE) {
          gsap.fromTo(el, { filter: 'blur(8px)' }, {
            filter: 'blur(0px)', ease: 'none',
            scrollTrigger: { trigger: scene, start: 'top 75%', end: 'top 40%', scrub: true },
          });
        }
      } else {
        rest.push(el);
      }
    });

    if (rest.length) {
      gsap.fromTo(rest,
        LITE ? { opacity: 0, y: 44 } : { opacity: 0, y: 60, filter: 'blur(12px)' },
        Object.assign(
          LITE ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, filter: 'blur(0px)' },
          {
            stagger: 0.14, ease: 'none',
            scrollTrigger: { trigger: scene, start: 'top 70%', end: 'top 26%', scrub: true },
          }));
    }

    gsap.to(els, Object.assign(
      LITE ? { opacity: 0, y: -44 } : { opacity: 0, y: -60, filter: 'blur(10px)' },
      {
        stagger: 0.08, ease: 'none', immediateRender: false,
        scrollTrigger: { trigger: scene, start: 'bottom 78%', end: 'bottom 30%', scrub: true },
      }));

    // идл-дыхание и перекос контента; спят, пока сцена за экраном
    const content = scene.querySelector('.content');
    if (content) {
      const float = gsap.to(content, {
        y: '+=9',
        duration: 3.2 + Math.random() * 2.4,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
        delay: -Math.random() * 3,
        paused: true,
      });
      const skewSet = gsap.quickTo(content, 'skewY', { duration: 0.5, ease: 'power2.out' });
      ScrollTrigger.create({
        trigger: scene,
        start: 'top bottom',
        end: 'bottom top',
        onToggle: self => {
          float.paused(!self.isActive);
          if (self.isActive) {
            activeSkews.add(skewSet);
          } else {
            activeSkews.delete(skewSet);
            skewSet(0);
          }
        },
      });
    }
  });

  /* ─────────── атмосфера ─────────── */

  function param(prop, from, to, trigger, start, end) {
    gsap.fromTo(P, { [prop]: from }, {
      [prop]: to, ease: 'none', immediateRender: false,
      scrollTrigger: { trigger, start, end, scrub: true },
    });
  }

  // лепестки: осыпаются с ликориса, тают под дождём
  param('petals', 0, 1,   '#s-lily',  'top 60%',    'center center');
  param('petals', 1, 0,   '#s-rain',  'center 60%', 'bottom 60%');

  // дождь: начинается, стоит стеной, стихает к звёздам
  param('rain', 0, 1,     '#s-rain',   'top 85%',   'center 55%');
  param('rain', 1, 0.35,  '#s-fear',   'top 80%',   'center center');
  param('rain', 0.35, 0,  '#s-cosmos', 'top bottom','top 35%');

  // время назад: дождь поднимается вверх
  param('rain', 0, 0.5,   '#s-time',  'top 80%',    'center 60%');
  param('dir',  1, -1,    '#s-time',  'top 95%',    'top 55%');
  param('rain', 0.5, 0,   '#s-time',  'center 40%', 'bottom 70%');
  param('dir', -1, 1,     '#s-alone', 'top 60%',    'center center');

  // сколопендры → линии памяти
  param('creature', 0, 1, '#s-fear',  'top 75%',    'top 25%');
  param('morph',    0, 1, '#s-fear',  '25% 60%',    '75% 45%');
  param('creature', 1, 0, '#s-fear',  'bottom 85%', 'bottom 40%');
  gsap.set(P, { morph: 0, scrollTrigger: { trigger: '#s-cosmos', start: 'top 30%' } });

  // падающие звёзды в космосе
  param('stars', 0, 1,    '#s-cosmos', 'top 70%',   'top 30%');
  param('stars', 1, 0,    '#s-time',   'top 90%',   'top 45%');

  // тёплые угли в финале
  param('embers', 0, 1,   '#s-final',  'top 75%',   'center 60%');

  /* ─────────── город, луна, свет, пульс ─────────── */

  (function buildCity() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 1200 300');
    svg.setAttribute('preserveAspectRatio', 'xMidYMax slice');
    let x = -20;
    while (x < 1220) {
      const w = 28 + Math.random() * 66;
      const h = 55 + Math.random() * 200;
      const b = document.createElementNS(ns, 'rect');
      b.setAttribute('x', x);
      b.setAttribute('y', 300 - h);
      b.setAttribute('width', w);
      b.setAttribute('height', h);
      b.setAttribute('fill', '#0a0d13');
      svg.appendChild(b);
      const wins = Math.floor(Math.random() * 5);
      for (let i = 0; i < wins; i++) {
        const win = document.createElementNS(ns, 'rect');
        win.setAttribute('x', x + 4 + Math.random() * (w - 10));
        win.setAttribute('y', 300 - h + 8 + Math.random() * (h - 20));
        win.setAttribute('width', 2.5);
        win.setAttribute('height', 3.5);
        win.setAttribute('fill', Math.random() < 0.25 ? 'rgba(213,70,80,0.5)' : 'rgba(210,190,140,0.35)');
        svg.appendChild(win);
      }
      x += w + 2 + Math.random() * 14;
    }
    document.getElementById('cityscape').prepend(svg);
  })();

  const city = document.getElementById('cityscape');
  gsap.fromTo(city, { opacity: 0 }, { opacity: 1, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-rain', start: 'top 80%', end: 'center center', scrub: true } });
  gsap.to(city, { opacity: 0, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-fear', start: 'top 70%', end: 'center center', scrub: true } });

  const moon = document.getElementById('moon');
  gsap.fromTo(moon, { opacity: 0 }, { opacity: 0.85, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-alone', start: 'top 75%', end: 'top 25%', scrub: true } });
  gsap.to(moon, { opacity: 0, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-light', start: 'top 90%', end: 'top 45%', scrub: true } });

  const whiteout = document.getElementById('whiteout');
  gsap.fromTo(whiteout, { opacity: 0 }, { opacity: 1, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-light', start: 'top 70%', end: 'center 55%', scrub: true } });
  gsap.to(whiteout, { opacity: 0, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-silence', start: 'top 80%', end: 'center 60%', scrub: true } });

  // пульс сердца гаснет, когда история начинается
  gsap.to('#heart-glow', { opacity: 0, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-epigraph', start: 'top 85%', end: 'top 30%', scrub: true } });

  /* ─────────── осколки: параллакс ─────────── */

  document.querySelectorAll('.shard').forEach(sh => {
    const speed = parseFloat(sh.dataset.speed) || 1;
    gsap.fromTo(sh,
      { y: 160 * speed, opacity: 0, rotate: -2 * speed },
      {
        y: -160 * speed, opacity: 1, rotate: 2 * speed, ease: 'none',
        scrollTrigger: { trigger: '#s-memory', start: 'top bottom', end: 'bottom top', scrub: true },
      });
  });

  /* ─────────── стекло: раскол мира ─────────── */

  gsap.fromTo(Glass.P, { q: 0 }, { q: 1, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-crack', start: 'top 70%', end: 'center 28%', scrub: true } });
  gsap.fromTo(Glass.P, { a: 1 }, { a: 0, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-crack', start: 'bottom 82%', end: 'bottom 38%', scrub: true } });

  const shakeTargets = ['.world', '#s-crack .content'];
  let shakeTl = null;
  function worldShake(power) {
    if (shakeTl) shakeTl.kill();
    shakeTl = gsap.timeline();
    const steps = 7;
    for (let i = 0; i < steps; i++) {
      const d = 11 * power * (1 - i / steps);
      shakeTl.to(shakeTargets, {
        x: (Math.random() * 2 - 1) * d,
        y: (Math.random() * 2 - 1) * d,
        duration: 0.05, ease: 'sine.inOut',
      });
    }
    shakeTl.to(shakeTargets, { x: 0, y: 0, duration: 0.2, ease: 'power2.out' });
  }

  const caEl = document.querySelector('#s-crack .ca');
  const CA_BASE = '0.018em 0 0.02em rgba(213,39,60,0.35), -0.018em 0 0.02em rgba(46,96,168,0.32)';
  let caTween = null;
  function caPulse(power) {
    if (!caEl) return;
    if (caTween) caTween.kill();
    caTween = gsap.fromTo(caEl,
      { textShadow: `${0.1 * power}em 0 0.03em rgba(213,39,60,0.6), ${-0.1 * power}em 0 0.03em rgba(46,96,168,0.55)` },
      { textShadow: CA_BASE, duration: 0.9, ease: 'power3.out' });
  }

  Glass.onBurst = power => {
    worldShake(power);
    caPulse(power);
    if (Sound.crack) Sound.crack(power);
  };

  /* ─────────── время назад: стрелки ─────────── */

  gsap.to('#hand-m', { rotation: -1080, transformOrigin: 'bottom center', ease: 'none',
    scrollTrigger: { trigger: '#s-time', start: 'top bottom', end: 'bottom top', scrub: true } });
  gsap.to('#hand-h', { rotation: -240, transformOrigin: 'bottom center', ease: 'none',
    scrollTrigger: { trigger: '#s-time', start: 'top bottom', end: 'bottom top', scrub: true } });
  gsap.fromTo('.dial-face', { opacity: 0 }, { opacity: 0.8, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-time', start: 'top 75%', end: 'top 30%', scrub: true } });
  gsap.to('.dial-face', { opacity: 0, ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '#s-time', start: 'bottom 80%', end: 'bottom 40%', scrub: true } });

  /* ─────────── вход ─────────── */

  buildKeyframes();
  ScrollTrigger.addEventListener('refresh', buildKeyframes);
  ScrollTrigger.refresh();

  const hint = document.getElementById('hint');

  function enter() {
    if (entered) return;
    entered = true;
    Sound.init();
    document.body.classList.remove('locked');
    if (FINE_POINTER) document.body.classList.add('cursor-on');
    lenis.start();
    ScrollTrigger.refresh();
    gsap.to(preloader, {
      opacity: 0, duration: 2.2, ease: 'power2.inOut',
      onComplete: () => { preloader.style.display = 'none'; },
    });
    gsap.to(hint, { autoAlpha: 1, duration: 2, delay: 2.4 });
  }

  preloader.addEventListener('click', enter);
  preloader.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') enter(); });

  let hintGone = false;
  lenis.on('scroll', e => {
    if (!hintGone && e.scroll > window.innerHeight * 0.25) {
      hintGone = true;
      gsap.to(hint, { autoAlpha: 0, duration: 1.5, overwrite: true });
    }
  });

  /* ─────────── звук: выключатель ─────────── */

  const audioBtn = document.getElementById('audio-toggle');
  audioBtn.addEventListener('click', () => {
    const muted = Sound.toggleMute();
    audioBtn.classList.toggle('muted', muted);
    audioBtn.setAttribute('aria-pressed', String(!muted));
    audioBtn.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
  });

  /* ─────────── вернуться в начало ─────────── */

  document.getElementById('return-top').addEventListener('click', () => {
    lenis.scrollTo(0, { duration: 6, easing: t => 1 - Math.pow(1 - t, 4) });
  });

})();

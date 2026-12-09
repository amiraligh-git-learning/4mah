/* ==========================================================================
   A Little Universe for Mahshid
   Vanilla JS, no dependencies.

   Modules (in order): helpers · Sky (canvas) · Ambient (generative music) ·
   Music (toggle) · Intro · Reveals · Letter · Stars · Wish · boot
   ========================================================================== */
(() => {
  'use strict';

  /* ----------------------------------------------------------------------
     CONFIG
     To use your own song, drop a file into assets/audio/ and set the path:
       const MUSIC_FILE = 'assets/audio/music.mp3';
     Leave it empty to use the built-in soft generative ambience instead.
     ---------------------------------------------------------------------- */
  const MUSIC_FILE = '';

  /* ---------- Helpers ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motionQuery.matches;

  /** Wrap every word of an element in .line > .word (for masked text reveals). */
  function splitWords(root) {
    let index = 0;
    const walk = (node, extra) => {
      Array.from(node.childNodes).forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          const frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) {
              frag.appendChild(document.createTextNode(' '));
              return;
            }
            const line = document.createElement('span');
            line.className = 'line';
            const word = document.createElement('span');
            word.className = 'word' + (extra ? ' ' + extra : '');
            word.style.setProperty('--i', String(index++));
            word.textContent = part;
            line.appendChild(word);
            frag.appendChild(line);
          });
          child.replaceWith(frag);
        } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== 'BR') {
          walk(child, child.classList.contains('name') ? 'name' : extra);
        }
      });
    };
    walk(root, '');
  }

  /** Same idea for the letter: plain inline-block word spans, indexed for a gradual write-in. */
  function wrapLetterWords(root) {
    let index = 0;
    const walk = (node) => {
      Array.from(node.childNodes).forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          const frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) {
              frag.appendChild(document.createTextNode(' '));
              return;
            }
            const w = document.createElement('span');
            w.className = 'w';
            w.style.setProperty('--i', String(index++));
            w.textContent = part;
            frag.appendChild(w);
          });
          child.replaceWith(frag);
        } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== 'BR' && !child.matches('svg')) {
          walk(child);
        }
      });
    };
    walk(root);
    return index;
  }

  /* ==========================================================================
     SKY: one fixed canvas for stars, shooting stars, motes, petals and bursts.
     Star positions are normalised, so resizing never reseeds the sky.
     ========================================================================== */
  const Sky = (() => {
    const canvas = $('#sky');
    const ctx = canvas.getContext('2d');
    const TAU = Math.PI * 2;
    const TINTS = ['rgb(255,255,255)', 'rgb(226,214,255)', 'rgb(255,226,238)', 'rgb(255,240,206)'];

    let W = 0, H = 0, DPR = 1;
    let stars = [], motes = [], petals = [], shooters = [], bursts = [];
    let running = false, last = 0, t = 0;
    let petalTarget = 4, mode = 'intro', shootTimer = null;
    let lite = false, perfFrames = 0, perfTime = 0;
    const sprites = {};

    /* --- sprites (pre-rendered once, drawn many times) --- */
    function glowSprite(rgb, size = 64) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grd.addColorStop(0, `rgba(${rgb},1)`);
      grd.addColorStop(0.25, `rgba(${rgb},0.45)`);
      grd.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = grd;
      g.fillRect(0, 0, size, size);
      return c;
    }

    function petalSprite(top, bottom) {
      const s = 48;
      const c = document.createElement('canvas');
      c.width = c.height = s;
      const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 3, 0, 45);
      grd.addColorStop(0, top);
      grd.addColorStop(1, bottom);
      g.beginPath();
      g.moveTo(24, 3);
      g.bezierCurveTo(40, 10, 40, 34, 24, 45);
      g.bezierCurveTo(8, 34, 8, 10, 24, 3);
      g.closePath();
      g.fillStyle = grd;
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(24, 8);
      g.lineTo(24, 38);
      g.stroke();
      return c;
    }

    function buildSprites() {
      sprites.glow = [
        glowSprite('255,255,255'),
        glowSprite('205,184,255'),
        glowSprite('255,198,220'),
        glowSprite('255,233,184'),
      ];
      sprites.petal = [
        petalSprite('#ffe3ee', '#f4a6c9'),
        petalSprite('#efe6ff', '#b79cf2'),
        petalSprite('#fff7fa', '#f0d2e2'),
      ];
    }

    /* --- seeding --- */
    function seedStars() {
      const count = Math.round(Math.min(190, Math.max(70, (W * H) / 5500)));
      stars = Array.from({ length: count }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: rand(0.4, 1.5),
        a: rand(0.35, 1),
        sp: rand(0.6, 2.2),
        ph: rand(0, TAU),
        col: pick(TINTS),
        big: Math.random() < 0.07,
        tint: Math.floor(rand(0, 4)),
      }));
    }

    function seedMotes() {
      const count = W < 600 ? 26 : 44;
      motes = Array.from({ length: count }, () => ({
        x: rand(0, W),
        y: rand(0, H),
        vy: -rand(4, 14),
        sw: rand(0.2, 0.7),
        ph: rand(0, TAU),
        size: rand(5, 14),
        a: rand(0.12, 0.45),
        spr: Math.floor(rand(1, 4)),
      }));
    }

    function newPetal(initial) {
      return {
        x: rand(0, W),
        y: initial ? rand(-H * 0.2, H) : rand(-H * 0.5, -30),
        vy: rand(18, 38),
        vx: rand(-8, 12),
        sw: rand(0.5, 1.2),
        amp: rand(14, 34),
        ph: rand(0, TAU),
        rot: rand(0, TAU),
        vr: rand(-0.7, 0.7),
        flip: rand(0, TAU),
        vf: rand(0.8, 2),
        size: rand(0.38, 0.72),
        alpha: rand(0.55, 0.85),
        spr: Math.floor(rand(0, 3)),
        age: 0,
      };
    }

    function fillPetals() {
      while (petals.length < petalTarget) petals.push(newPetal(petals.length < 2));
    }

    /* --- sizing --- */
    function resize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      // Ignore small height changes (mobile browser bars) so nothing jumps or reseeds.
      if (canvas.width && w === W && Math.abs(h - H) < 160) return;
      W = w;
      H = h;
      DPR = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      if (!stars.length) seedStars();
      if (!motes.length) seedMotes();
      if (!running) drawStatic();
    }

    /* --- drawing --- */
    function drawStars(count) {
      for (let i = 0; i < count; i++) {
        const s = stars[i];
        const tw = reduced ? 0.8 : 0.6 + 0.4 * Math.sin(t * s.sp + s.ph);
        ctx.globalAlpha = s.a * tw;
        ctx.fillStyle = s.col;
        ctx.beginPath();
        ctx.arc(s.x * W, s.y * H, s.r, 0, TAU);
        ctx.fill();
        if (s.big) {
          const size = s.r * 11;
          ctx.globalAlpha = s.a * tw * 0.55;
          ctx.drawImage(sprites.glow[s.tint], s.x * W - size, s.y * H - size, size * 2, size * 2);
        }
      }
    }

    function drawStatic() {
      if (!sprites.glow) buildSprites();
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      drawStars(stars.length);
      ctx.globalAlpha = 1;
    }

    function draw(dt) {
      ctx.clearRect(0, 0, W, H);

      // stars
      drawStars(lite ? Math.ceil(stars.length * 0.6) : stars.length);

      // motes + bursts glow additively
      ctx.globalCompositeOperation = 'lighter';
      const moteCount = lite ? Math.ceil(motes.length * 0.5) : motes.length;
      for (let i = 0; i < moteCount; i++) {
        const m = motes[i];
        m.y += m.vy * dt;
        m.x += Math.sin(t * m.sw + m.ph) * 6 * dt;
        if (m.y < -20) { m.y = H + 20; m.x = rand(0, W); }
        ctx.globalAlpha = m.a * (0.6 + 0.4 * Math.sin(t * 0.9 + m.ph));
        ctx.drawImage(sprites.glow[m.spr], m.x - m.size, m.y - m.size, m.size * 2, m.size * 2);
      }

      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.life -= dt;
        if (b.life <= 0) { bursts.splice(i, 1); continue; }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vx *= 0.985;
        b.vy = b.vy * 0.985 - 6 * dt;
        ctx.globalAlpha = Math.min(1, b.life / b.max) * 0.9;
        ctx.drawImage(sprites.glow[b.spr], b.x - b.size, b.y - b.size, b.size * 2, b.size * 2);
      }
      ctx.globalCompositeOperation = 'source-over';

      // petals
      fillPetals();
      for (let i = petals.length - 1; i >= 0; i--) {
        const p = petals[i];
        p.age += dt;
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(t * p.sw + p.ph) * p.amp) * dt;
        p.rot += p.vr * dt;
        p.flip += p.vf * dt;
        if (p.y > H + 40 || p.x < -60 || p.x > W + 60) {
          if (petals.length > petalTarget) { petals.splice(i, 1); continue; }
          petals[i] = newPetal(false);
          continue;
        }
        const fade = Math.min(1, p.age / 2);
        ctx.save();
        ctx.globalAlpha = p.alpha * fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(p.size * Math.max(0.28, Math.abs(Math.cos(p.flip))), p.size);
        ctx.drawImage(sprites.petal[p.spr], -24, -24, 48, 48);
        ctx.restore();
      }

      // shooting stars
      for (let i = shooters.length - 1; i >= 0; i--) {
        const s = shooters[i];
        s.age += dt;
        if (s.age >= s.life) { shooters.splice(i, 1); continue; }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const a = Math.sin(Math.PI * (s.age / s.life));
        const tx = s.x - (s.vx / s.speed) * s.len;
        const ty = s.y - (s.vy / s.speed) * s.len;
        const grd = ctx.createLinearGradient(s.x, s.y, tx, ty);
        grd.addColorStop(0, `rgba(255,255,255,${a})`);
        grd.addColorStop(0.35, `rgba(205,184,255,${a * 0.5})`);
        grd.addColorStop(1, 'rgba(205,184,255,0)');
        ctx.globalAlpha = 1;
        ctx.strokeStyle = grd;
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.globalAlpha = a;
        ctx.drawImage(sprites.glow[0], s.x - 9, s.y - 9, 18, 18);
      }
      ctx.globalAlpha = 1;
    }

    function frame(ts) {
      if (!running) return;
      const dt = Math.min(0.05, (ts - last) / 1000 || 0.016);
      last = ts;
      t += dt;

      // If the device struggles, quietly thin out the effects once.
      if (!lite) {
        perfFrames++;
        perfTime += dt;
        if (perfFrames >= 120) {
          if (perfTime / perfFrames > 0.026) {
            lite = true;
            petalTarget = Math.min(petalTarget, 6);
          }
          perfFrames = 0;
          perfTime = 0;
        }
      }

      draw(dt);
      requestAnimationFrame(frame);
    }

    /* --- public API --- */
    function shoot() {
      if (reduced || !sprites.glow) return;
      const angle = rand(0.35, 0.6);
      const speed = rand(620, 900);
      shooters.push({
        x: rand(W * 0.4, W * 1.02),
        y: rand(-10, H * 0.35),
        vx: -Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed,
        len: rand(140, 220),
        age: 0,
        life: rand(0.9, 1.3),
      });
    }

    function burst(x, y, count = 18) {
      if (reduced || !sprites.glow) return;
      for (let i = 0; i < count; i++) {
        const a = rand(0, TAU);
        const sp = rand(40, 150);
        const life = rand(0.9, 1.7);
        bursts.push({
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life, max: life,
          size: rand(5, 13),
          spr: Math.floor(rand(0, 4)),
        });
      }
    }

    function scheduleShoot() {
      clearTimeout(shootTimer);
      if (reduced) return;
      const [min, max] = mode === 'main' ? [5000, 11000] : [9000, 16000];
      shootTimer = setTimeout(() => {
        if (!document.hidden) shoot();
        scheduleShoot();
      }, rand(min, max));
    }

    function startLoop() {
      if (running || reduced) return;
      running = true;
      last = performance.now();
      requestAnimationFrame(frame);
    }

    function stopLoop() {
      running = false;
      clearTimeout(shootTimer);
      shooters = [];
      bursts = [];
      petals = [];
      drawStatic();
    }

    function init() {
      buildSprites();
      resize();
      window.addEventListener('resize', resize, { passive: true });
      if (reduced) {
        drawStatic();
      } else {
        fillPetals();
        startLoop();
        scheduleShoot();
      }
    }

    /** Called when the visitor enters the main experience: more petals, livelier sky. */
    function enterMain() {
      mode = 'main';
      petalTarget = lite ? 6 : W < 600 ? 9 : 14;
      scheduleShoot();
      if (!reduced) setTimeout(shoot, 900);
    }

    function setReduced(value) {
      reduced = value;
      if (reduced) {
        stopLoop();
      } else {
        fillPetals();
        startLoop();
        scheduleShoot();
      }
    }

    return { init, enterMain, shoot, burst, setReduced };
  })();

  /* ==========================================================================
     AMBIENT: a soft generative pad used when no music file is configured.
     ========================================================================== */
  const Ambient = (() => {
    const CHORDS = [
      [48, 60, 64, 67, 71], // Cmaj7
      [45, 57, 60, 64, 67], // Am7
      [41, 57, 60, 64, 69], // Fmaj
      [43, 59, 62, 64, 67], // G6
    ];
    const SPARKLE = [72, 74, 76, 79, 81, 84];
    const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

    let ac = null, master = null, bus = null;
    let chordTimer = null, sparkleTimer = null, on = false, idx = 0;

    function build() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('Web Audio is not supported');
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0;
      master.connect(ac.destination);

      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2200;
      lp.Q.value = 0.3;
      bus = ac.createGain();
      bus.connect(lp);
      lp.connect(master);

      // a gentle echo for space
      const delay = ac.createDelay(2);
      delay.delayTime.value = 0.42;
      const feedback = ac.createGain();
      feedback.gain.value = 0.45;
      const tone = ac.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 1500;
      lp.connect(delay);
      delay.connect(tone);
      tone.connect(feedback);
      feedback.connect(delay);
      tone.connect(master);
    }

    function voice(freq, start, dur, peak, type, attack) {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = (Math.random() - 0.5) * 10;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + attack);
      gain.gain.linearRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(start);
      osc.stop(start + dur + 0.1);
    }

    function chord() {
      const now = ac.currentTime + 0.05;
      CHORDS[idx % CHORDS.length].forEach((m) => {
        voice(hz(m), now, 9.5, 0.035, 'sine', 2.4);
        voice(hz(m) * 1.002, now, 9.5, 0.02, 'triangle', 2.8);
      });
      idx++;
    }

    function sparkle() {
      if (!on) return;
      voice(hz(pick(SPARKLE)), ac.currentTime + 0.02, 3.2, 0.045, 'sine', 0.03);
      sparkleTimer = setTimeout(sparkle, rand(2200, 6000));
    }

    async function start() {
      if (!ac) build();
      await ac.resume();
      on = true;
      master.gain.cancelScheduledValues(ac.currentTime);
      master.gain.setTargetAtTime(0.55, ac.currentTime, 0.8);
      chord();
      chordTimer = setInterval(chord, 8000);
      sparkleTimer = setTimeout(sparkle, 2500);
    }

    function stop() {
      on = false;
      clearInterval(chordTimer);
      clearTimeout(sparkleTimer);
      if (!ac) return;
      master.gain.cancelScheduledValues(ac.currentTime);
      master.gain.setTargetAtTime(0, ac.currentTime, 0.35);
      setTimeout(() => { if (!on && ac) ac.suspend(); }, 1500);
    }

    return { start, stop };
  })();

  /* ==========================================================================
     MUSIC: toggle button. Never autoplays. Works with or without a file.
     ========================================================================== */
  const Music = (() => {
    const btn = $('#music');
    let playing = false, audio = null, usingFile = false, busy = false;

    function paint() {
      btn.setAttribute('aria-pressed', String(playing));
      btn.setAttribute('aria-label', playing ? 'Pause background music' : 'Play background music');
      btn.classList.toggle('is-playing', playing);
    }

    async function play() {
      if (MUSIC_FILE) {
        try {
          if (!audio) {
            audio = new Audio();
            audio.loop = true;
            audio.preload = 'none';
            audio.volume = 0.7;
            audio.src = MUSIC_FILE;
          }
          await audio.play();
          usingFile = true;
          playing = true;
          paint();
          return;
        } catch (err) {
          audio = null;
          usingFile = false; // file missing or blocked: fall back to ambience
        }
      }
      try {
        await Ambient.start();
        playing = true;
      } catch (err) {
        playing = false;
        btn.disabled = true;
        btn.title = 'Music is not available in this browser';
      }
      paint();
    }

    function pause() {
      if (usingFile && audio) audio.pause();
      else Ambient.stop();
      playing = false;
      paint();
    }

    function init() {
      btn.addEventListener('click', async () => {
        if (busy) return;
        busy = true;
        try {
          if (playing) pause();
          else await play();
        } finally {
          busy = false;
        }
      });
    }

    return { init };
  })();

  /* ==========================================================================
     REVEALS: scroll-triggered fade / word reveals (started after the intro).
     ========================================================================== */
  function settleButtons(scope) {
    // Once a button has faded in, drop its reveal delay so hover feels instant.
    $$('.btn.reveal', scope).forEach((btn) => {
      const done = (e) => {
        if (e.propertyName !== 'opacity') return;
        btn.classList.add('is-settled');
        btn.removeEventListener('transitionend', done);
      };
      btn.addEventListener('transitionend', done);
    });
  }

  function initReveals() {
    const targets = $$('main .reveal, main .split');
    settleButtons($('main'));
    if (reduced || !('IntersectionObserver' in window)) {
      targets.forEach((el) => el.classList.add('in-view', 'is-settled'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('in-view');
          io.unobserve(entry.target);
        });
      },
      { threshold: 0.2, rootMargin: '0px 0px -6% 0px' }
    );
    targets.forEach((el) => io.observe(el));
  }

  /* ==========================================================================
     INTRO
     ========================================================================== */
  const Intro = (() => {
    const intro = $('#intro');
    const main = $('#main');
    const startBtn = $('#start');
    let started = false;

    function play() {
      const items = $$('.reveal, .split', intro);
      settleButtons(intro);
      requestAnimationFrame(() => items.forEach((el) => el.classList.add('in-view')));
    }

    async function begin() {
      if (started) return;
      started = true;
      startBtn.disabled = true;

      intro.classList.add('is-leaving');
      document.documentElement.classList.remove('is-locked');
      main.removeAttribute('inert');
      document.body.classList.add('is-started');
      window.scrollTo(0, 0);

      Sky.enterMain();
      initReveals();

      await wait(reduced ? 0 : 1700);
      intro.hidden = true;
      main.focus({ preventScroll: true });
    }

    function init() {
      main.setAttribute('inert', '');
      splitWords($('.intro__title'));
      $$('main .split').forEach(splitWords);
      startBtn.addEventListener('click', begin);

      // Wait briefly for fonts so the opening lines don't jump.
      const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      Promise.race([fonts, wait(1800)]).then(play);
    }

    return { init };
  })();

  /* ==========================================================================
     LETTER
     ========================================================================== */
  const Letter = (() => {
    const stage = $('#letter-stage');
    const envelope = $('#envelope');
    const card = $('#letter-card');
    const wrap = $('#letter-wrap');
    const reread = $('#reread');
    let opened = false;

    function writeIn() {
      card.classList.add('is-writing');
    }

    function scrollToLetter() {
      const rect = wrap.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.4 || rect.top < 0) {
        wrap.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      }
    }

    async function open() {
      if (opened) return;
      opened = true;
      envelope.classList.add('is-open');
      envelope.setAttribute('aria-expanded', 'true');
      envelope.disabled = true;

      const r = envelope.getBoundingClientRect();
      Sky.burst(r.left + r.width / 2, r.top + r.height / 2, 22);

      await wait(reduced ? 0 : 1700);
      stage.classList.add('is-fading');
      await wait(reduced ? 0 : 600);
      stage.classList.add('is-reading');

      await wait(reduced ? 0 : 900);
      writeIn();
      card.focus({ preventScroll: true });
      await wait(reduced ? 0 : 400);
      scrollToLetter();

      await wait(reduced ? 0 : 900);
      stage.classList.add('is-settled');
    }

    async function replay() {
      card.classList.add('no-anim');
      card.classList.remove('is-writing');
      void card.offsetWidth; // flush so the reset is instant
      card.classList.remove('no-anim');
      await wait(60);
      writeIn();
    }

    function init() {
      wrapLetterWords(card);
      envelope.addEventListener('click', open);
      reread.addEventListener('click', replay);
    }

    return { init };
  })();

  /* ==========================================================================
     STARS
     ========================================================================== */
  const Stars = (() => {
    const card = $('#sky-card');
    const buttons = $$('.star', card);
    const lines = $$('.constellation line', card);
    const message = $('#star-message');
    const counter = $('#star-found');
    const found = new Set();
    let swapTimer = null;

    message.classList.add('is-hint');

    function say(text) {
      clearTimeout(swapTimer);
      message.classList.add('is-swapping');
      swapTimer = setTimeout(() => {
        message.textContent = text;
        message.classList.remove('is-hint');
        message.classList.remove('is-swapping');
      }, reduced ? 0 : 280);
    }

    function updateLines() {
      lines.forEach((line) => {
        const a = Number(line.dataset.a);
        const b = Number(line.dataset.b);
        line.classList.toggle('is-lit', found.has(a) && found.has(b));
      });
    }

    function onStar(btn, index) {
      btn.classList.add('is-lit');
      btn.classList.remove('is-pulse');
      void btn.offsetWidth;
      btn.classList.add('is-pulse');
      btn.setAttribute('aria-label', `Star ${index + 1} of ${buttons.length}, found`);

      found.add(index);
      counter.textContent = String(found.size);
      updateLines();
      say(btn.dataset.msg);

      const r = btn.getBoundingClientRect();
      Sky.burst(r.left + r.width / 2, r.top + r.height / 2, 14);

      if (found.size === buttons.length && !card.classList.contains('is-complete')) {
        card.classList.add('is-complete');
        setTimeout(() => Sky.shoot(), 500);
      }
    }

    function init() {
      buttons.forEach((btn, i) => btn.addEventListener('click', () => onStar(btn, i)));
    }

    return { init };
  })();

  /* ==========================================================================
     WISH
     ========================================================================== */
  const Wish = (() => {
    const btn = $('#send-wish');
    const label = $('#send-wish-label');
    let sent = false;

    function init() {
      btn.addEventListener('click', () => {
        const r = btn.getBoundingClientRect();
        Sky.burst(r.left + r.width / 2, r.top + r.height / 2, 26);
        [0, 350, 800].forEach((delay) => setTimeout(() => Sky.shoot(), delay));
        if (!sent) {
          sent = true;
          label.textContent = 'Your wish is on its way';
        }
      });
    }

    return { init };
  })();

  /* ==========================================================================
     BOOT
     ========================================================================== */
  function boot() {
    Sky.init();
    Music.init();
    Intro.init();
    Letter.init();
    Stars.init();
    Wish.init();

    const onMotionChange = (e) => Sky.setReduced(e.matches);
    if (motionQuery.addEventListener) {
      motionQuery.addEventListener('change', (e) => { reduced = e.matches; onMotionChange(e); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

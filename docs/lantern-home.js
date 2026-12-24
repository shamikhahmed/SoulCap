/* The lantern you hold. Home and welcome share this one scene.
 * Hold: it fills with light while you breathe in. Let go: it empties while you breathe out.
 * A quick tap, Enter, or a screen reader's activate runs one whole breath unaided.
 * Nothing here is stored. Plain ES5, no network, no dependencies.
 *
 *   var scene = LanternHome.mount(el, { inhale: 5, exhale: 7, still: false, dark: false,
 *                                       onFull: fn, onEmpty: fn });
 *   scene.land      where the caller puts its own words
 *   scene.pause() / scene.resume() / scene.keepLit() / scene.set({..}) / scene.destroy()
 */
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var uid = 0;

  /* ── Sky ─────────────────────────────────────────────────────────────────
     hour, five colours from overhead to horizon, the ground, unlit paper, stars.
     The ground stays dark at every hour so the words on it always read. */
  var SKIES = [
    { h: 0,    s: ['#0B0D24', '#12143A', '#1A1D4A', '#262B5E', '#35386E'], land: '#090A1C', paper: '#7C74A6', stars: 1 },
    { h: 4.8,  s: ['#0E1030', '#171A48', '#262A60', '#3D3D78', '#5C5289'], land: '#0C0D24', paper: '#857CAD', stars: 0.8 },
    { h: 6.4,  s: ['#2A2F66', '#5B5A96', '#A9789F', '#E79A86', '#F9CFA0'], land: '#1D1A3C', paper: '#B9A5BF', stars: 0.1 },
    { h: 9,    s: ['#4478B2', '#6F9FCB', '#A3C4DB', '#D2DDD6', '#F3E4C4'], land: '#1C3654', paper: '#E3D9D8', stars: 0 },
    { h: 15,   s: ['#3F73AE', '#6A9BC9', '#9CC0DA', '#C9DAD9', '#F0E6CC'], land: '#1C3654', paper: '#E3D9D8', stars: 0 },
    { h: 17.2, s: ['#3C5E99', '#7284B4', '#B79CB4', '#EDB08F', '#F8CE93'], land: '#1E2A52', paper: '#D3C2CB', stars: 0 },
    { h: 18.8, s: ['#1C1E45', '#33305F', '#7F4E86', '#D9777A', '#F6B26B'], land: '#15163A', paper: '#A392B8', stars: 0.25 },
    { h: 20.4, s: ['#12143A', '#1C1E45', '#33305F', '#5A416F', '#8A5478'], land: '#0E0F2A', paper: '#8A80AF', stars: 0.8 },
    { h: 22,   s: ['#0B0D24', '#12143A', '#1A1D4A', '#262B5E', '#35386E'], land: '#090A1C', paper: '#7C74A6', stars: 1 },
    { h: 24,   s: ['#0B0D24', '#12143A', '#1A1D4A', '#262B5E', '#35386E'], land: '#090A1C', paper: '#7C74A6', stars: 1 }
  ];

  function rgb(hex) {
    return [parseInt(hex.substr(1, 2), 16), parseInt(hex.substr(3, 2), 16), parseInt(hex.substr(5, 2), 16)];
  }
  function mix(a, b, k) {
    var x = rgb(a), y = rgb(b), out = '#', i, n;
    for (i = 0; i < 3; i++) {
      n = Math.round(x[i] + (y[i] - x[i]) * k).toString(16);
      out += n.length < 2 ? '0' + n : n;
    }
    return out;
  }
  function skyAt(hour, dark) {
    var h = ((hour % 24) + 24) % 24, i = 0, a, b, k, out;
    while (SKIES[i + 1].h <= h) i++;
    a = SKIES[i]; b = SKIES[i + 1];
    k = (h - a.h) / (b.h - a.h);
    out = {
      stops: a.s.map(function (c, n) { return mix(c, b.s[n], k); }),
      land: mix(a.land, b.land, k),
      paper: mix(a.paper, b.paper, k),
      stars: a.stars + (b.stars - a.stars) * k
    };
    /* A dark theme keeps the real hour, seen through dusk. */
    if (dark) {
      out.stops = out.stops.map(function (c, n) { return mix(c, '#12143A', 0.5 - n * 0.05); });
      out.land = mix(out.land, '#0B0C22', 0.6);
      out.paper = mix(out.paper, '#5B5480', 0.35);
    }
    return out;
  }

  /* ── Lantern geometry, in a 300 x 330 box ───────────────────────────────── */
  var TOP = 34, TALL = 250, WIDE = 122, CX = 150;
  function halfWidth(u) { return WIDE * Math.pow(Math.sin(Math.PI * (0.05 + u * 0.9)), 0.52); }
  function bodyPath() {
    var left = [], right = [], i, u, y, w;
    for (i = 0; i <= 40; i++) {
      u = i / 40; y = (TOP + u * TALL).toFixed(1); w = halfWidth(u);
      right.push((CX + w).toFixed(1) + ' ' + y);
      left.unshift((CX - w).toFixed(1) + ' ' + y);
    }
    return 'M' + right.join('L') + 'L' + left.join('L') + 'Z';
  }
  function ribPath() {
    /* Bamboo hoops, seen a little from below: each sags less near the middle. */
    var d = '', i, u, y, w, sag;
    for (i = 1; i < 15; i++) {
      u = i / 15 + Math.sin(i * 2.7) * 0.0025;
      y = TOP + u * TALL; w = halfWidth(u); sag = 5 + (0.62 - u) * 17;
      d += 'M' + (CX - w).toFixed(1) + ' ' + y.toFixed(1) + 'Q' + CX + ' ' + (y - sag).toFixed(1) + ' ' + (CX + w).toFixed(1) + ' ' + y.toFixed(1);
    }
    return d;
  }

  function node(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(n);
    return n;
  }
  function html(tag, cls, parent) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (parent) parent.appendChild(n);
    return n;
  }

  function drawLantern(parent) {
    var id = 'lh' + (++uid);
    var svg = node('svg', { viewBox: '0 0 300 330', 'class': 'lh-lantern', 'aria-hidden': 'true', focusable: 'false' }, parent);
    var defs = node('defs', {}, svg);
    var g;

    node('path', { d: bodyPath() }, node('clipPath', { id: id + 'c' }, defs));

    g = node('radialGradient', { id: id + 'halo' }, defs);
    [[0, 0.62], [0.42, 0.3], [0.72, 0.08], [1, 0]].forEach(function (o) {
      node('stop', { offset: o[0], 'stop-color': '#FFD08A', 'stop-opacity': o[1] }, g);
    });
    g = node('radialGradient', { id: id + 'lit', gradientUnits: 'userSpaceOnUse', cx: 150, cy: 182, r: 150 }, defs);
    [[0, '#FFF9E8'], [0.3, '#FFEBC0'], [0.66, '#FFCB85'], [1, '#EE9A5C']].forEach(function (o) {
      node('stop', { offset: o[0], 'stop-color': o[1] }, g);
    });
    g = node('linearGradient', { id: id + 'turn' }, defs);
    [[0, 0.4], [0.16, 0.2], [0.36, 0.05], [0.5, 0], [0.66, 0.05], [0.84, 0.2], [1, 0.44]].forEach(function (o) {
      node('stop', { offset: o[0], 'stop-color': '#1C1238', 'stop-opacity': o[1] }, g);
    });
    /* The light line: white below it, clear above, with a soft edge. */
    g = node('linearGradient', { id: id + 'rise', x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    [[0, 0], [0.22, 1], [1, 1]].forEach(function (o) {
      node('stop', { offset: o[0], 'stop-color': '#fff', 'stop-opacity': o[1] }, g);
    });
    var rise = node('rect', { x: 0, y: 300, width: 300, height: 420, fill: 'url(#' + id + 'rise)' },
      node('mask', { id: id + 'm', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 300, height: 330 }, defs));

    var halo = node('circle', { cx: 150, cy: 162, r: 290, fill: 'url(#' + id + 'halo)', 'class': 'lh-halo' }, svg);
    var hang = node('g', { 'class': 'lh-hang' }, svg);
    node('path', { d: 'M150-1400V22', 'class': 'lh-cord' }, hang);
    var body = node('g', { 'class': 'lh-body' }, hang);
    node('path', { d: 'M150 288v24', 'class': 'lh-cord' }, body);
    node('circle', { cx: 150, cy: 316, r: 5.5, 'class': 'lh-wood' }, body);
    var paper = node('g', { 'clip-path': 'url(#' + id + 'c)' }, body);
    node('rect', { width: 300, height: 330, 'class': 'lh-paper' }, paper);
    var litHold = node('g', { mask: 'url(#' + id + 'm)' }, paper);
    var lit = node('rect', { width: 300, height: 330, fill: 'url(#' + id + 'lit)', opacity: 0 }, litHold);
    var turn = node('rect', { x: 28, width: 244, height: 330, fill: 'url(#' + id + 'turn)' }, paper);
    node('path', { d: ribPath(), 'class': 'lh-ribs' }, paper);
    node('path', { d: 'M103 38Q150 28 197 38L193 27Q150 17 107 27Z', 'class': 'lh-wood' }, body);
    node('path', { d: 'M103 280Q150 270 197 280L193 291Q150 281 107 291Z', 'class': 'lh-wood' }, body);

    return {
      svg: svg,
      paint: function (level, still) {
        var l = level;
        halo.setAttribute('opacity', (l * 0.95).toFixed(3));
        lit.setAttribute('opacity', (still ? l : Math.min(1, 0.35 + l * 0.65) * Math.min(1, l * 12)).toFixed(3));
        rise.setAttribute('y', still ? -140 : (292 - l * 385).toFixed(1));
        turn.setAttribute('opacity', (1 - l * 0.62).toFixed(3));
        body.setAttribute('transform', still ? '' :
          'translate(150 160) scale(' + (1 + l * 0.04).toFixed(4) + ' ' + (1 + l * 0.025).toFixed(4) + ') translate(-150 -160)');
      }
    };
  }

  /* Easing that is the same curve in both directions, so letting go halfway never jumps. */
  function ease(p) { return 0.5 - Math.cos(Math.PI * p) / 2; }

  function mount(host, options) {
    var o = {}, k;
    for (k in options || {}) if (Object.prototype.hasOwnProperty.call(options, k)) o[k] = options[k];
    o.inhale = o.inhale || 5; o.exhale = o.exhale || 7;
    var words = {
      rest: 'Hold the lantern and breathe in',
      inhale: 'Breathe in', full: 'Let go, and breathe out', exhale: 'Breathe out',
      label: 'Lantern. Hold while you breathe in, let go to breathe out. Or press once for a whole breath.'
    };
    for (k in o.words || {}) if (Object.prototype.hasOwnProperty.call(o.words, k)) words[k] = o.words[k];

    var root = html('div', 'lh');
    var sky = html('div', 'lh-sky', root);
    var stars = html('div', 'lh-stars', sky);
    var hold = html('button', 'lh-hold', sky);
    var land = html('div', 'lh-land', root);
    var glow = html('div', 'lh-ground', land);
    var hint = html('p', 'lh-hint', land);
    hold.type = 'button';
    hold.setAttribute('aria-label', words.label);
    hint.setAttribute('role', 'status');
    hint.setAttribute('aria-live', 'polite');
    glow.setAttribute('aria-hidden', 'true');
    stars.setAttribute('aria-hidden', 'true');
    var art = drawLantern(hold);
    var ridge = node('svg', { viewBox: '0 0 400 40', preserveAspectRatio: 'none', 'class': 'lh-ridge', 'aria-hidden': 'true' });
    node('path', { d: 'M0 40V24C46 10 84 8 132 17C190 28 226 30 276 19C322 9 360 8 400 16V40Z' }, ridge);
    land.insertBefore(ridge, glow);
    host.appendChild(root);

    var i, st;
    for (i = 0; i < 26; i++) {
      st = html('i', '', stars);
      st.style.left = ((i * 61.8 + 7) % 100).toFixed(1) + '%';
      st.style.top = ((i * i * 7.3 + 5) % 58).toFixed(1) + '%';
      st.style.opacity = (0.35 + ((i * 37) % 60) / 100).toFixed(2);
    }

    /* p is how far through a breath in we are, 0 to 1. */
    var p = 0, held = false, auto = false, lit = false, awake = true, done = false;
    var raf = 0, last = 0, downAt = 0, lastPress = 0, skyTimer = 0, pointer = null;
    var phase = '';

    function still() { return !!(typeof o.still === 'function' ? o.still() : o.still); }
    function say(next) {
      if (phase === next) return;
      phase = next;
      root.setAttribute('data-phase', next);
      hint.textContent = next === 'rest' ? (done ? '' : words.rest) : next === 'lit' ? '' : words[next];
    }
    function paint() { art.paint(ease(p), still()); glow.style.opacity = ease(p).toFixed(3); }
    function paintSky() {
      var d = o.now ? o.now() : new Date();
      var s = skyAt(d.getHours() + d.getMinutes() / 60, typeof o.dark === 'function' ? o.dark() : o.dark);
      sky.style.background = 'linear-gradient(' + s.stops.map(function (c, n) { return c + ' ' + [0, 30, 58, 82, 100][n] + '%'; }).join(',') + ')';
      root.style.setProperty('--lh-land', s.land);
      root.style.setProperty('--lh-paper', s.paper);
      root.style.setProperty('--lh-top', s.stops[0]);
      stars.style.opacity = s.stars.toFixed(2);
      if (o.onSky) o.onSky(s);
    }
    function step(now) {
      raf = 0;
      if (!awake) return;
      /* A slow or sleeping page picks up where it left off; it never leaps ahead. */
      var dt = last ? Math.min(0.06, (now - last) / 1000) : 0.016;
      last = now;
      var up = held || auto || lit;
      if (up) {
        if (p < 1) { p = Math.min(1, p + dt / o.inhale); say('inhale'); if (p === 1 && !lit) reachedFull(); }
        up = held || auto || lit;
      } else if (p > 0) {
        p = Math.max(0, p - dt / o.exhale); say('exhale');
        if (p === 0) { done = done || full; full = false; say('rest'); if (o.onEmpty) o.onEmpty(); }
      }
      paint();
      if ((up && p < 1) || (!up && p > 0)) run(); else last = 0;
    }
    var full = false;
    function reachedFull() {
      full = true;
      if (o.onFull) o.onFull();
      if (lit) { say('lit'); return; }
      if (auto) { auto = false; if (!held) return; }
      say('full');
    }
    function run() { if (!raf && awake) raf = requestAnimationFrame(step); }
    function press() {
      if (held || lit) return;
      held = true; auto = false; downAt = Date.now();
      root.classList.add('is-held');
      if (p >= 1) say('full'); else say('inhale');
      run();
    }
    /* cut: the press was interrupted, so it must not count as a tap. */
    function release(cut) {
      if (!held) return;
      held = false; lastPress = Date.now();
      root.classList.remove('is-held');
      if (!cut && Date.now() - downAt < 260 && p < 1) auto = true;
      run();
    }
    function interrupted() { auto = false; release(true); pointer = null; run(); }
    function whole() { if (lit || held) return; auto = true; run(); }

    function onDown(e) {
      if (e.button) return;
      hold.classList.add('by-touch'); /* no focus ring for a finger */
      e.preventDefault();
      try { hold.focus({ preventScroll: true }); } catch (err) {}
      if (pointer !== null) return;
      pointer = e.pointerId;
      try { hold.setPointerCapture(e.pointerId); } catch (err2) {}
      press();
    }
    function onUp(e) { if (e.pointerId === pointer) { pointer = null; release(false); } }
    function onLost(e) { if (e.pointerId === pointer) { pointer = null; release(true); } }
    function onKeyDown(e) {
      hold.classList.remove('by-touch');
      if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); if (!e.repeat) press(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) whole(); }
    }
    function onKeyUp(e) { if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); release(false); } }
    /* Screen readers send a click with no press before it. */
    function onClick(e) { e.preventDefault(); if (Date.now() - lastPress > 500) whole(); }
    function onHide() { if (document.hidden) interrupted(); else { last = 0; paintSky(); run(); } }
    function stop(e) { e.preventDefault(); }

    hold.addEventListener('pointerdown', onDown);
    hold.addEventListener('pointerup', onUp);
    hold.addEventListener('pointercancel', onLost);
    hold.addEventListener('lostpointercapture', onLost);
    hold.addEventListener('keydown', onKeyDown);
    hold.addEventListener('keyup', onKeyUp);
    hold.addEventListener('click', onClick);
    hold.addEventListener('contextmenu', stop);
    hold.addEventListener('dragstart', stop);
    hold.addEventListener('blur', function () { hold.classList.remove('by-touch'); interrupted(); });
    window.addEventListener('blur', interrupted);
    document.addEventListener('visibilitychange', onHide);
    skyTimer = setInterval(paintSky, 60000);

    paintSky(); paint(); say('rest');

    return {
      root: root, land: land, hold: hold,
      level: function () { return ease(p); },
      phase: function () { return phase; },
      keepLit: function () { lit = true; auto = held = false; root.classList.remove('is-held'); say(p < 1 ? 'inhale' : 'lit'); run(); },
      set: function (next) { for (var n in next) if (Object.prototype.hasOwnProperty.call(next, n)) o[n] = next[n]; paintSky(); paint(); },
      pause: function () { awake = false; held = auto = false; pointer = null; root.classList.remove('is-held'); if (raf) cancelAnimationFrame(raf); raf = 0; if (!lit) p = 0; full = false; say(lit ? 'lit' : 'rest'); paint(); },
      resume: function () { if (awake) return; awake = true; last = 0; paintSky(); },
      destroy: function () {
        awake = false; if (raf) cancelAnimationFrame(raf); clearInterval(skyTimer);
        window.removeEventListener('blur', interrupted);
        document.removeEventListener('visibilitychange', onHide);
        if (root.parentNode) root.parentNode.removeChild(root);
      }
    };
  }

  window.LanternHome = { mount: mount, skyAt: skyAt };
})();

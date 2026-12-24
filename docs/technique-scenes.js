/* SoulCap technique scenes: one drawn, slowly moving scene for each technique in data.js.
 *
 *   var scene = TechniqueScene.mount(element, 'feet-floor', { pace: 1.35, reducedMotion: false });
 *   scene.setStep(2);                    // follow the written steps
 *   scene.setPhase('Hold', 4);           // or follow a breath: phase label, real seconds
 *   scene.pause(); scene.resume(); scene.destroy();
 *
 * The one rule in every picture: lamp light falls on whatever the step asks you to notice.
 * Pictures are hidden from screen readers, because the written step already says everything.
 * One animation frame loop per scene, no timers, no storage, no requests.
 */
(function (global) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var uid = 0;
  var FRAME_MS = 30;         // slow movement does not need more, and it spares the battery
  var STEP_SECS = 2.8;       // how long a scene takes to move from one step to the next
  var BREATH = [['in', 4.5], ['out', 6.5], ['empty', 1.5]];

  /* ── Small maths ───────────────────────────────────────────────────────── */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function ease(k) { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }
  function seg(v, a, b) { return ease((v - a) / (b - a)); }
  function wave(t, period, shift) { return Math.sin((t / period + (shift || 0)) * Math.PI * 2); }
  function n1(v) { return Math.round(v * 10) / 10; }

  /* ── Drawing helpers. `paint` is a colour name, or '~name' for a gradient ─ */
  function Pen(svg, id) { this.svg = svg; this.id = id; this.at = svg; }
  Pen.prototype = {
    node: function (tag, attrs, parent) {
      var n = document.createElementNS(NS, tag), k;
      for (k in attrs) if (attrs.hasOwnProperty(k)) n.setAttribute(k, attrs[k]);
      (parent || this.at).appendChild(n);
      return n;
    },
    url: function (name) { return 'url(#' + this.id + name + ')'; },
    paint: function (n, paint) {
      n.style.fill = paint.charAt(0) === '~' ? this.url(paint.slice(1)) : 'var(--ts-' + paint + ')';
      return n;
    },
    group: function (parent) { return this.node('g', {}, parent); },
    // Draw everything inside fn into a new group.
    into: function (fn, parent) {
      var g = this.group(parent), was = this.at;
      this.at = g; fn.call(this, g); this.at = was;
      return g;
    },
    path: function (d, paint) { return this.paint(this.node('path', { d: d }), paint); },
    line: function (d, paint, width) {
      var n = this.node('path', { d: d, 'data-s': '', 'stroke-width': width });
      n.style.stroke = 'var(--ts-' + paint + ')';
      return n;
    },
    circle: function (x, y, r, paint) { return this.paint(this.node('circle', { cx: x, cy: y, r: r }), paint); },
    oval: function (x, y, rx, ry, paint) { return this.paint(this.node('ellipse', { cx: x, cy: y, rx: rx, ry: ry }), paint); },
    box: function (x, y, w, h, r, paint) { return this.paint(this.node('rect', { x: x, y: y, width: w, height: h, rx: r }), paint); },
    floor: function (y) { return this.box(-400, y, 1200, 420, 0, 'floor'); },
    pool: function (x, y, rx, ry) { return this.oval(x, y, rx, ry, '~light'); },
    clip: function (name, fn) {
      var c = this.node('clipPath', { id: this.id + name }, this.svg.firstChild), was = this.at;
      this.at = c; fn.call(this); this.at = was;
      return this.url(name);
    }
  };
  function op(n, v) { n.style.opacity = Math.round(clamp(v, 0, 1) * 1000) / 1000; }
  function put(n, x, y, s, r) {
    n.setAttribute('transform', 'translate(' + (Math.round(x * 100) / 100) + ' ' + (Math.round(y * 100) / 100) + ')' +
      (r ? ' rotate(' + (Math.round(r * 100) / 100) + ')' : '') + (s === undefined || s === 1 ? '' : ' scale(' + (Math.round(s * 1000) / 1000) + ')'));
  }
  function turn(n, deg, x, y) { n.setAttribute('transform', 'rotate(' + (Math.round(deg * 100) / 100) + ' ' + x + ' ' + y + ')'); }
  function set(n, attrs) { for (var k in attrs) if (attrs.hasOwnProperty(k)) n.setAttribute(k, attrs[k]); }
  // A line that can be drawn on slowly: reveal(node, 0..1)
  function drawable(n) { n.setAttribute('pathLength', 100); n.setAttribute('stroke-dasharray', '0 200'); return n; }
  function reveal(n, k) { k = clamp(k, 0, 1); n.setAttribute('stroke-dasharray', n1(k * 100) + ' 200'); op(n, k > 0.004 ? 1 : 0); }

  function defs(pen) {
    var d = pen.node('defs', {}, pen.svg);
    function stops(n, list) {
      list.forEach(function (s) {
        var st = pen.node('stop', { offset: s[0] }, n);
        st.style.stopColor = 'var(--ts-' + s[1] + ')';
        if (s[2] !== undefined) st.style.stopOpacity = s[2];
      });
    }
    function radial(name, list, attrs) { attrs = attrs || {}; attrs.id = pen.id + name; stops(pen.node('radialGradient', attrs, d), list); }
    function linear(name, list, x2, y2) { stops(pen.node('linearGradient', { id: pen.id + name, x1: 0, y1: 0, x2: x2, y2: y2 }, d), list); }
    linear('wall', [[0, 'wall'], [1, 'floor']], 0, 1);
    radial('lamp', [[0, 'lamp-core'], [0.55, 'lamp'], [1, 'lamp-deep']], { cx: 0.5, cy: 0.56, r: 0.62 });
    radial('light', [[0, 'light', 0.62], [0.45, 'light', 0.26], [1, 'light', 0]]);
    radial('spot', [[0, 'lamp', 1], [0.42, 'lamp', 0.85], [1, 'lamp', 0]]);
    radial('core', [[0, 'lamp-core', 0.75], [1, 'lamp-core', 0]]);
    linear('beam', [[0, 'light', 0.6], [1, 'light', 0]], 0, 1);
    linear('paper', [[0, 'paper'], [1, 'paper-shade']], 0.5, 1);
    linear('cold', [[0, 'cold'], [1, 'cold-shade']], 0.4, 1);
    linear('water', [[0, 'cold-shade'], [1, 'water']], 0, 1);
    linear('near', [[0, 'near'], [1, 'body']], 0.2, 1);
    linear('dusk', [[0, 'far'], [1, 'mid']], 0, 1);
  }

  /* ── Things that appear in more than one scene ─────────────────────────── */
  // Open hand, fingers up, palm centre at 0,0. About 58 wide and 115 tall. curl 0..1 shortens the fingers.
  function hand(pen, arm, back) {
    var skin = back ? 'palm' : 'hand'; // on a chest the hand has to stand out from the body, not from the room
    var tips = [[-19, -6, -25, -47], [-6.4, -9, -8, -59], [6.6, -8, 9, -54], [19, -4, 25, -38]];
    return pen.into(function () {
      pen.line('M-1,40 C0,70 2,90 4,' + (arm || 130), skin, 31);
      pen.path('M-26,-8 C-31,16 -25,44 -13,53 L13,53 C25,44 29,18 26,-6 Z', skin);
      pen.line('M-17,31 C-30,24 -38,12 -45,-4', skin, 15.5);
      tips.forEach(function (f, i) {
        pen.line('M' + f[0] + ',' + f[1] + ' Q' + ((f[0] + f[2]) / 2 + (i < 2 ? 1 : -1)) + ',' + ((f[1] + f[3]) / 2) + ' ' + f[2] + ',' + f[3], skin, i === 3 ? 12 : 13.4);
      });
      pen.line('M-13,-9 L-15,-26 M0,-11 L0.4,-31 M13,-9 L15,-25', back ? 'palm-line' : 'hand-line', 1.6);
      if (!back) pen.line('M-20,20 C-11,16 -6,24 -7,38', 'hand-line', 1.6);
    });
  }
  // Neck, shoulders and chest, cropped by the frame. A person, never a face.
  function torso(pen) {
    return pen.into(function () {
      pen.path('M126,-10 L126,34 C126,56 104,64 76,74 C38,88 22,124 16,186 L6,330 L314,330 L304,186 C298,124 282,88 244,74 C216,64 194,56 194,34 L194,-10 Z', 'body');
      pen.path('M126,-10 L126,34 C126,46 119,54 108,60 C124,92 196,92 212,60 C201,54 194,46 194,34 L194,-10 Z', 'palm');
    });
  }
  function moon(pen, x, y, r) { return pen.circle(x, y, r, '~lamp'); }
  // Paper lantern hung from 0,0 (top of its cap). About 2*rx wide.
  function lantern(pen, rx, ry, paint) {
    return pen.into(function () {
      pen.box(-rx * 0.36, 0, rx * 0.72, rx * 0.15, rx * 0.06, 'near');
      pen.path(lanternShape(rx, ry), paint || '~lamp');
      for (var i = 1; i < 6; i++) {
        var u = i / 6, y = rx * 0.13 + ry * 2 * u, w = rx * lanternWidth(u);
        pen.line('M' + n1(-w) + ',' + n1(y) + ' Q0,' + n1(y + rx * 0.1) + ' ' + n1(w) + ',' + n1(y), 'lamp-deep', Math.max(0.9, rx * 0.022)).style.opacity = 0.42;
      }
      pen.box(-rx * 0.3, rx * 0.1 + ry * 2, rx * 0.6, rx * 0.13, rx * 0.06, 'near');
    });
  }
  function lanternWidth(u) { return Math.pow(Math.sin(Math.PI * (0.13 + u * 0.74)), 0.62); }
  function lanternShape(rx, ry) {
    var d = '', i, u, y, side, pts = [];
    for (i = 0; i <= 16; i++) { u = i / 16; pts.push([rx * lanternWidth(u), rx * 0.13 + ry * 2 * u]); }
    for (i = 0; i <= 16; i++) d += (i ? 'L' : 'M') + n1(pts[i][0]) + ',' + n1(pts[i][1]);
    for (i = 16; i >= 0; i--) d += 'L' + n1(-pts[i][0]) + ',' + n1(pts[i][1]);
    return d + 'Z';
  }
  function cube(pen) { // ice, centre 0,0, about 52 across
    return pen.into(function () {
      pen.path('M0,-27 L25,-13 L25,14 L0,28 L-25,14 L-25,-13 Z', 'cold-shade');
      pen.path('M0,-27 L25,-13 L0,1 L-25,-13 Z', 'cold');
      pen.path('M-25,-13 L0,1 L0,28 L-25,14 Z', 'paper-shade');
      pen.line('M0,-27 L25,-13 L25,14 L0,28 L-25,14 L-25,-13 Z M-25,-13 L0,1 L25,-13 M0,1 L0,28', 'cold', 3.4);
    });
  }
  function drop(pen, s) { return pen.path('M0,' + (-9 * s) + ' C' + (3 * s) + ',' + (-3 * s) + ' ' + (6 * s) + ',0 ' + (6 * s) + ',' + (4 * s) + ' A' + (6 * s) + ' ' + (6 * s) + ' 0 0 1 ' + (-6 * s) + ',' + (4 * s) + ' C' + (-6 * s) + ',0 ' + (-3 * s) + ',' + (-3 * s) + ' 0,' + (-9 * s) + ' Z', 'cold'); }
  function cup(pen, paint) { // sits on 0,0, about 60 wide
    return pen.into(function () {
      pen.line('M24,-34 C46,-36 46,-10 20,-12', paint === '~lamp' ? 'lamp-deep' : 'near', 6);
      pen.path('M-29,-46 L29,-46 C29,-18 20,0 8,0 L-8,0 C-20,0 -29,-18 -29,-46 Z', paint || '~near');
      pen.oval(0, -46, 29, 6, 'near');
      pen.oval(0, -45.5, 24, 4, 'deep');
    });
  }
  function ringSet(pen, n, x, y, flat, paint) { // rings that open outward slowly, like water
    var list = [], i;
    for (i = 0; i < n; i++) { var e = pen.node('ellipse', { cx: x, cy: y, 'data-s': '', 'stroke-width': 2 }); e.style.stroke = 'var(--ts-' + paint + ')'; list.push(e); }
    return function (t, period, from, to, strength, cx, cy) {
      list.forEach(function (e, i) {
        var k = (((t / period + (i + 0.45) / n) % 1) + 1) % 1, r = lerp(from, to, k);
        set(e, { rx: n1(r), ry: n1(r * flat) });
        if (cx !== undefined) set(e, { cx: n1(cx), cy: n1(cy) });
        op(e, strength * Math.sin(Math.PI * k));
      });
    };
  }

  /* ── Scenes ────────────────────────────────────────────────────────────────
   * draw(pen) returns frame(s). s.p = this step's values, eased; s.t = slow clock;
   * s.b = breath 0 (empty) to 1 (full); s.kind and s.q = breath phase and its progress.
   * Each step lists only what differs from `base`. ph = one breath phase to show, dur = seconds to get there. */
  var SCENES = {};

  SCENES['lantern'] = {
    base: {}, steps: [{}],
    draw: function (pen) {
      pen.floor(264);
      var pool = pen.pool(160, 282, 128, 26), halo = pen.pool(160, 154, 150, 150);
      var all = pen.into(function () { pen.line('M160,-10 L160,70', 'near', 2.4); put(lantern(pen, 62, 72), 160, 68); });
      return function (s) { turn(all, wave(s.t, 13) * 1.3, 160, -40); op(pool, 0.6 + s.b * 0.3); op(halo, 0.4 + s.b * 0.25); };
    }
  };

  // A folding lantern: it opens with the breath in, the small sniff lifts the last fold, and it settles down again.
  SCENES['physiological-sigh'] = {
    cycle: [['in', 4], ['sip', 1.6], ['out', 7.5], ['empty', 1.5]], run: 3,
    base: {}, steps: [{ ph: 'in' }, { ph: 'sip' }, { ph: 'out' }, { stillAt: 0.9 }, { stillAt: 0.45 }],
    draw: function (pen) {
      pen.floor(272);
      var pool = pen.pool(160, 284, 130, 24), halo = pen.pool(160, 170, 140, 140);
      pen.line('M160,-10 L160,54', 'near', 2.4);
      var body = pen.path('M0,0', '~lamp'), ribs = pen.line('M0,0', 'lamp-deep', 1.8), i;
      op(ribs, 0.55);
      pen.box(134, 50, 52, 12, 5, 'near');
      var foot = pen.box(138, 0, 44, 11, 5, 'near');
      var N = 9;
      return function (s) {
        var H = lerp(52, 182, s.b), top = 60, d = '', r = '', w = [], y;
        for (i = 0; i <= N; i++) w.push(34 + 44 * Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * i / N)), 0.8));
        function yy(i) { return top + H * i / N; }
        d = 'M' + n1(160 - w[0]) + ',' + top + ' L' + n1(160 + w[0]) + ',' + top;
        for (i = 1; i <= N; i++) d += ' Q' + n1(160 + Math.max(w[i], w[i - 1]) + 7) + ',' + n1((yy(i) + yy(i - 1)) / 2) + ' ' + n1(160 + w[i]) + ',' + n1(yy(i));
        d += ' L' + n1(160 - w[N]) + ',' + n1(yy(N));
        for (i = N - 1; i >= 0; i--) d += ' Q' + n1(160 - Math.max(w[i], w[i + 1]) - 7) + ',' + n1((yy(i) + yy(i + 1)) / 2) + ' ' + n1(160 - w[i]) + ',' + n1(yy(i));
        for (i = 1; i < N; i++) { y = yy(i); r += 'M' + n1(160 - w[i]) + ',' + n1(y) + ' Q160,' + n1(y + 5 * s.b + 2) + ' ' + n1(160 + w[i]) + ',' + n1(y) + ' '; }
        body.setAttribute('d', d + 'Z'); ribs.setAttribute('d', r);
        foot.setAttribute('y', n1(top + H - 2));
        op(pool, 0.35 + s.b * 0.5); op(halo, 0.12 + s.b * 0.42);
      };
    }
  };

  // The square: light walks one side for each count, and the paper window in the middle fills and empties.
  SCENES['box-breathing'] = {
    cycle: [['in', 4], ['hold', 4], ['out', 4], ['empty', 4]], run: 5,
    base: { all: 0 }, steps: [{ p: { all: 1 }, ph: 'rest' }, { ph: 'in' }, { ph: 'hold' }, { ph: 'out' }, { ph: 'empty' }, {}],
    draw: function (pen) {
      var L = 62, R = 258, c = 30, sides = [], halo = pen.pool(160, 160, 150, 150);
      var whole = 'M' + (L + 8.8) + ',' + (R - 8.8) + ' A30 30 0 0 1 ' + L + ',' + (R - c) + ' L' + L + ',' + (L + c) + ' A30 30 0 0 1 ' + (L + c) + ',' + L +
        ' L' + (R - c) + ',' + L + ' A30 30 0 0 1 ' + R + ',' + (L + c) + ' L' + R + ',' + (R - c) + ' A30 30 0 0 1 ' + (R - c) + ',' + R + ' L' + (L + c) + ',' + R + ' A30 30 0 0 1 ' + (L + 8.8) + ',' + (R - 8.8);
      pen.line(whole, 'mid', 11);
      for (var i = 0; i < 4; i++) sides.push(set2(pen.line(whole, 'mark', 11), i));
      function set2(n, i) { n.setAttribute('pathLength', 400); n.setAttribute('stroke-dashoffset', -i * 100); n.style.strokeLinecap = 'butt'; return n; }
      var pane = pen.into(function () {
        pen.box(-76, -76, 152, 152, 22, '~lamp');
        pen.line('M0,-74 L0,74 M-74,0 L74,0', 'lamp-deep', 2).style.opacity = 0.4;
      });
      var bead = pen.into(function () { pen.circle(0, 0, 26, '~light'); pen.circle(0, 0, 11.5, 'lamp-core'); });
      var ORDER = { 'in': 0, hold: 1, out: 2, empty: 3 };
      function along(u) { // point on the rounded square, u 0..4, starting at the bottom-left corner
        var side = Math.floor(u) % 4, k = u - Math.floor(u), len = R - L, a = Math.PI / 4 * c, flat = len - 2 * c, d = k * (flat + 2 * a), x, y, th;
        if (d < a) { th = d / c; x = c - c * Math.sin(Math.PI / 4 + th); y = c - c * Math.cos(Math.PI / 4 + th); }
        else if (d < a + flat) { x = 0; y = c + d - a; }
        else { th = (d - a - flat) / c; x = c - c * Math.cos(th); y = len - c + c * Math.sin(th); }
        // now travelling "up" the left side: x = inset, y = distance climbed
        if (side === 0) return [L + x, R - y];
        if (side === 1) return [L + y, L + x];
        if (side === 2) return [R - x, L + y];
        return [R - y, R - x];
      }
      return function (s) {
        var now = ORDER[s.kind], q = now === undefined ? 1 : s.q, pt;
        sides.forEach(function (n, i) {
          var k = now === undefined ? 1 : i < now ? 1 : i === now ? q : 0;
          var o = now === undefined ? 0.5 : i === now ? 1 : i < now ? 0.45 : 0;
          if (now === 0 && i > 0) { k = 1; o = 0.45 * (1 - clamp(q * 3, 0, 1)); } // last round fades as the next begins
          n.setAttribute('stroke-dasharray', n1(k * 100) + ' 500'); op(n, k > 0.005 ? o : 0);
        });
        pt = along(now === undefined ? 0 : now + Math.min(q, 0.9999));
        put(bead, pt[0], pt[1]); op(bead, now === undefined ? 0.85 : 1);
        put(pane, 160, 160, lerp(0.34, 0.92, s.b)); op(pane, 0.5 + 0.5 * s.b); op(halo, s.b * 0.5);
      };
    }
  };

  // Moonrise over water: up on the breath in, it waits on the hold, and goes down slowly.
  SCENES['four-seven-eight'] = {
    cycle: [['in', 4], ['hold', 7], ['out', 8]], run: 3,
    base: {}, steps: [{ ph: 'in', stillAt: 0.8 }, { ph: 'hold' }, { ph: 'out' }, {}, { ph: 'rest' }],
    draw: function (pen) {
      var clip = pen.clip('sky', function () { pen.box(0, 0, 320, 214, 0, 'wall'); }), strips = [], i;
      var sky = pen.group(); sky.setAttribute('clip-path', clip);
      var halo, disc, held; // a thin ring stays round the moon for as long as the breath is held
      pen.into(function () {
        halo = pen.pool(0, 0, 130, 130); disc = moon(pen, 0, 0, 43); held = pen.line('M-58,0 A58 58 0 1 1 58,0 A58 58 0 1 1 -58,0', 'mark', 2.5);
        pen.path('M-10,214 C40,176 92,184 128,214 Z', 'far'); pen.path('M190,214 C226,166 290,170 340,214 Z', 'far');
      }, sky);
      pen.box(0, 214, 320, 110, 0, 'mid');
      for (i = 0; i < 6; i++) strips.push(pen.line('M0,0', 'lamp', 5 - i * 0.35));
      return function (s) {
        var y = lerp(250, 92, s.b);
        set(disc, { cx: 160, cy: n1(y) }); set(halo, { cx: 160, cy: n1(y) }); op(halo, 0.25 + 0.6 * s.b);
        put(held, 160, y); op(held, s.kind === 'hold' ? 0.7 * Math.min(1, s.q * 5) : s.kind === 'out' ? 0.7 * Math.max(0, 1 - s.q * 6) : 0);
        strips.forEach(function (n, i) {
          var w = (12 + i * 8 + 5 * wave(s.t, 9, i * 0.27)) * (0.4 + s.b * 0.6), yy = 228 + i * 14, x = 160 + wave(s.t, 14, i * 0.31) * 3;
          n.setAttribute('d', 'M' + n1(x - w) + ',' + yy + ' L' + n1(x + w) + ',' + yy); op(n, (0.15 + s.b * 0.7) * (1 - i * 0.12));
        });
      };
    }
  };

  // A basin, water, two cupped hands, a cold cloth, then still water holding the light.
  SCENES['cold-water'] = {
    base: { flow: 0, hands: 0, cloth: 0, calm: 0, rip: 0.4 },
    steps: [{ p: { flow: 1, rip: 0.8 } }, { p: { hands: 1, rip: 0.7 }, dur: 4 }, { p: { hands: 1, cloth: 1, rip: 0.1 }, dur: 4 }, { ph: 'out', p: { rip: 1 } }, { p: { calm: 1, rip: 0.2 } }],
    draw: function (pen) {
      var halo = pen.pool(160, 206, 170, 90);
      var tap = pen.line('M262,34 L262,62 M300,48 L184,48 Q160,48 160,72 L160,86', 'near', 15);
      pen.path('M44,212 L276,212 C272,262 232,296 160,296 C88,296 48,262 44,212 Z', '~near');
      pen.oval(160, 212, 116, 25, 'near'); pen.oval(160, 213, 105, 20, '~water');
      var glint = pen.oval(160, 214, 46, 8, 'lamp'), rings = ringSet(pen, 3, 160, 213, 0.19, 'cold');
      var stream = pen.box(154.5, 84, 11, 130, 5, '~cold'), run = pen.line('M160,92 L160,208', 'cold', 3); run.setAttribute('stroke-dasharray', '16 34');
      var pool = pen.oval(0, 0, 58, 11, '~cold');
      var hands = pen.into(function () { [-1, 1].forEach(function (m) {
        pen.into(function () { // one hand seen from the side, scooping; the other is its mirror
          pen.path('M-250,260 C-190,110 -124,34 -76,4 C-70,-4 -68,-10 -64,-16 C-58,-23 -48,-19 -49,-11 L-50,-6 C-38,6 -18,12 1,13 L1,45 C-22,46 -44,42 -60,40 C-92,58 -126,120 -150,260 Z', 'hand');
          pen.line('M-46,-4 C-34,10 -18,16 -2,17 M-54,10 C-40,24 -20,28 -2,28 M-56,24 C-40,35 -20,38 -2,38', 'hand-line', 1.8);
        }).setAttribute('transform', 'scale(' + m + ' 1)');
      }); });
      var drips = [drop(pen, 1), drop(pen, 0.8), drop(pen, 0.9)];
      var cloth = pen.into(function () {
        pen.path('M-52,-30 C-30,-40 30,-42 50,-30 C60,-20 58,0 46,8 C24,16 -28,16 -46,8 C-60,0 -62,-20 -52,-30 Z', '~cold');
        pen.path('M-55,-14 C-28,-3 30,-3 55,-15 C57,-4 54,3 46,8 C24,16 -28,16 -46,8 C-56,2 -58,-6 -55,-14 Z', 'cold-shade').style.opacity = 0.55;
        pen.line('M-34,-26 C-14,-32 16,-32 34,-27', 'cold-shade', 2);
      });
      return function (s) {
        var p = s.p, y = lerp(330, 128, p.hands) + wave(s.t, 9) * 2.5, wet = p.hands * (1 - p.cloth);
        op(tap, 0.5 + 0.5 * p.flow - 0.2 * p.hands); op(stream, p.flow * 0.8); op(run, p.flow * 0.9); run.setAttribute('stroke-dashoffset', n1(-s.t * 22 % 50));
        rings(s.t, 8, 14, 98, 0.85 * p.rip); op(glint, 0.9 * p.calm); op(halo, 0.15 + 0.85 * p.calm);
        glint.setAttribute('rx', n1(46 + wave(s.t, 9) * 5));
        put(pool, 160, y + 2); op(pool, wet); put(hands, 160, y); op(hands, seg(p.hands, 0, 0.3));
        drips.forEach(function (d, i) { var k = (s.t / 5 + i * 0.33 + 0.4) % 1; put(d, 140 + i * 20, y + 54 + k * k * 34); op(d, p.hands * (1 - 0.6 * p.cloth) * Math.sin(Math.PI * k)); });
        put(cloth, 160, y - 2 - (1 - p.cloth) * 40); op(cloth, p.cloth);
      };
    }
  };

  // Ice in one palm, carried across to the other, then set down.
  SCENES['ice-hold'] = {
    base: { x: 0, up: 1, down: 0, cold: 0.3, drip: 0 },
    steps: [{}, { p: { cold: 1, drip: 0.6 } }, { p: { x: 1, cold: 0.6, drip: 1 }, dur: 4.5 }, { p: { x: 1, cold: 0.8, drip: 0.6 }, ph: 'out' }, { p: { x: 0.5, up: 0, down: 1, cold: 0 }, dur: 4 }],
    draw: function (pen) {
      var halo = pen.pool(160, 206, 160, 120);
      var plate = pen.into(function () { pen.oval(160, 238, 66, 14, 'mid'); pen.oval(160, 234, 66, 13, 'near'); pen.oval(160, 233, 48, 8, 'body'); });
      var A = hand(pen, 170), B = pen.group(); pen.at = B; hand(pen, 170).setAttribute('transform', 'scale(-1 1)'); pen.at = pen.svg;
      var rings = ringSet(pen, 2, 0, 0, 1, 'cold'), dr = drop(pen, 0.9), ice = cube(pen);
      return function (s) {
        var p = s.p, lift = Math.sin(Math.PI * clamp(p.x, 0, 1)) * 34 * p.up, x = lerp(92, 228, p.x), y = lerp(158 - lift, 212, p.down) + wave(s.t, 10);
        var f = wave(s.t, 10);
        put(A, 92, lerp(410, 156, p.up) + f, 1.22, -4); put(B, 228, lerp(410, 156, p.up) + f, 1.22, 4);
        op(A, lerp(1, 0.55, seg(p.x, 0.3, 0.9))); op(B, lerp(0.55, 1, seg(p.x, 0.1, 0.7)));
        put(ice, x, y, lerp(1, 0.86, p.down));
        rings(s.t, 9, 30, 62, 0.7 * p.cold, x, y);
        var k = (s.t / 6 + 0.5) % 1; put(dr, x + 4, y + 30 + k * k * 60); op(dr, p.drip * Math.sin(Math.PI * k));
        op(plate, p.down); op(halo, 0.15 + 0.75 * p.down);
      };
    }
  };

  // Strings that carry one low note. The note lives in the chest and throat.
  SCENES['humming'] = {
    base: { amp: 0, wide: 0.3, chest: 0, many: 0.2 },
    steps: [{ ph: 'in' }, { p: { amp: 0.7, wide: 0.45, many: 0.4 } }, { p: { amp: 1, wide: 1, many: 1 }, dur: 5 }, { p: { amp: 0.8, wide: 0.34, many: 1, chest: 1 } }, { p: { amp: 0.8, wide: 0.8, many: 1, chest: 0.5 } }],
    draw: function (pen) {
      var body = torso(pen), halo = pen.pool(160, 160, 130, 110), base = [], lit = [], i;
      var fade = pen.node('linearGradient', { id: pen.id + 'note', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 320, y2: 0 }, pen.svg.firstChild); // the note thins out at both ends
      [[0, 0], [0.3, 1], [0.7, 1], [1, 0]].forEach(function (q) { var n = pen.node('stop', { offset: q[0] }, fade); n.style.stopColor = 'var(--ts-mark)'; n.style.stopOpacity = q[1]; });
      for (i = 0; i < 5; i++) { base.push(pen.line('M0,0', 'near', 2)); lit.push(pen.line('M0,0', 'lamp', 4.6 - Math.abs(i - 2) * 0.7)); lit[i].style.stroke = pen.url('note'); }
      return function (s) {
        var p = s.p, loud = p.amp * (s.still ? 0.9 : lerp(0.25, 1, s.kind === 'out' ? Math.sin(Math.PI * clamp(s.q, 0.12, 1) * 0.92) : s.kind === 'in' ? 0.12 : 0.05));
        op(body, p.chest); op(halo, 0.1 + 0.6 * loud); set(fade, { x1: n1(lerp(96, -120, p.wide)), x2: n1(lerp(224, 440, p.wide)) });
        for (var i = 0; i < 5; i++) {
          var y = lerp(160 + (i - 2) * 34, 150 + (i - 2) * 30, p.chest), d = '', x, env, e2 = 1 - Math.abs(i - 2) * 0.22;
          for (x = -8; x <= 328; x += 8) {
            env = Math.exp(-Math.pow((x - 160) / lerp(40, 240, p.wide), 2));
            d += (x < 0 ? 'M' : 'L') + x + ',' + n1(y + Math.sin(x / 19 - s.t * 1.15 + i * 0.55 + 0.6) * 13 * env * loud * e2);
          }
          base[i].setAttribute('d', d); lit[i].setAttribute('d', d); op(base[i], 0.55 * (1 - p.chest * 0.75));
          op(lit[i], (i === 2 ? 1 : p.many * 0.75) * clamp(loud * 1.6 + 0.08, 0, 1));
        }
      };
    }
  };

  // Soft strands, feet at the bottom and head at the top. A band pulls one part tight, then it lets go, spreads and warms.
  SCENES['pmr'] = {
    base: { t0: 0, t1: 0, t2: 0, t3: 0, t4: 0, t5: 0, r0: 0, r1: 0, r2: 0, r3: 0, r4: 0, r5: 0 },
    steps: [{ p: { t0: 1 }, dur: 3.5 }, { p: { r0: 1 }, dur: 4.5 }, { p: { r0: 1, t1: 1 }, dur: 3.5, then: { p: { r0: 1, r1: 1 }, after: 6, dur: 4 } },
      { p: { r0: 1, r1: 1, r2: 1, r3: 1, t4: 1 }, dur: 10, then: { p: { r0: 1, r1: 1, r2: 1, r3: 1, r4: 1, r5: 1 }, after: 12, dur: 6 } },
      { p: { t0: 1, t1: 1, t2: 1, t3: 1, t4: 1, t5: 1 }, dur: 3.5, then: { p: { r0: 1, r1: 1, r2: 1, r3: 1, r4: 1, r5: 1 }, after: 6, dur: 4.5 } },
      { p: { r0: 0.8, r1: 0.8, r2: 0.8, r3: 0.8, r4: 0.8, r5: 0.8 }, dur: 5 }],
    draw: function (pen) {
      var N = 9, i, dim = [], lit = [], cords = [], halo = pen.pool(160, 160, 130, 176), stops = [];
      var grad = pen.node('linearGradient', { id: pen.id + 'loose', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 312, x2: 0, y2: 8 }, pen.svg.firstChild);
      for (i = 0; i < 6; i++) { stops.push(pen.node('stop', { offset: (i + 0.5) / 6 }, grad)); stops[i].style.stopColor = 'var(--ts-mark)'; }
      for (i = 0; i < N; i++) { dim.push(pen.line('M0,0', i % 2 ? 'near' : 'hand-line', 7)); lit.push(pen.line('M0,0', 'lamp', 7)); lit[i].style.stroke = pen.url('loose'); }
      for (i = 0; i < 6; i++) cords.push(pen.line('M0,0', 'cold-shade', 5));
      return function (s) {
        var p = s.p, spread = [], sum = 0, k, y, u, a, b, w, d;
        for (k = 0; k < 6; k++) { spread.push(9.4 - 4.6 * p['t' + k] + (5.4 + 0.9 * s.b) * p['r' + k]); stops[k].style.stopOpacity = p['r' + k]; sum += p['r' + k]; }
        function at(y) { // width of the bundle at a height, smooth between the six parts
          u = clamp((312 - y) / 304 * 6 - 0.5, -0.5, 5.5); a = clamp(Math.floor(u), 0, 5); b = clamp(a + 1, 0, 5);
          w = lerp(spread[a], spread[b], ease(u - a)); return w * (0.8 + 0.22 * Math.sin(Math.PI * clamp((312 - y) / 304, 0, 1)));
        }
        for (i = 0; i < N; i++) {
          d = ''; for (y = 336; y >= -16; y -= 8) d += (d ? 'L' : 'M') + n1(160 + (i - 4) * at(y) + wave(s.t, 15, y / 700) * 2.2) + ',' + y;
          dim[i].setAttribute('d', d); lit[i].setAttribute('d', d);
        }
        cords.forEach(function (c, i) { var cy = 312 - (i + 0.5) / 6 * 304, x = 4 * at(cy) + 7; c.setAttribute('d', 'M' + n1(160 - x) + ',' + n1(cy) + ' Q160,' + n1(cy + 7) + ' ' + n1(160 + x) + ',' + n1(cy)); op(c, p['t' + i]); });
        op(halo, sum / 6 * 0.6);
      };
    }
  };

  // A small light climbs a stair that keeps coming, then stops and lets its breath settle.
  SCENES['burst-movement'] = {
    base: { go: 0, rest: 0, warm: 0.4 },
    steps: [{}, { p: { go: 0.45, warm: 0.7 } }, { p: { go: 0.62, warm: 1 } }, { p: { rest: 1, warm: 0.7 }, dur: 4 }, { p: { rest: 0.35, warm: 0.6 } }],
    draw: function (pen) {
      var W = 64, H = 36, back = pen.path('M0,0', 'far'), stair = pen.path('M0,0', '~near'), edge = pen.line('M0,0', 'mid', 3), at = 0;
      var rings = ringSet(pen, 3, 160, 146, 1, 'lamp'), pool = pen.pool(160, 180, 60, 14);
      var ball = pen.into(function () { pen.circle(0, 0, 62, '~light'); pen.circle(0, 0, 24, '~lamp'); });
      function stairs(off, dx, dy) {
        var d = 'M-140,400', i, x, y;
        for (i = -3; i < 6; i++) { x = 128 + (i - off) * W + dx; y = 180 - (i - off) * H + dy; d += ' L' + n1(x) + ',' + n1(y + H) + ' L' + n1(x) + ',' + n1(y); }
        return d + ' L480,' + n1(y) + ' L480,400 Z';
      }
      return function (s) {
        at += s.dt * s.p.go; var f = at % 1, slide = s.still ? s.p.go * 0.8 : ease(clamp((f - 0.15) / 0.7, 0, 1));
        stair.setAttribute('d', stairs(slide, 0, 0)); back.setAttribute('d', stairs(slide * 0.5, -40, -74));
        edge.setAttribute('d', stairs(slide, 0, 0)); op(edge, 0.5);
        put(ball, 160, 155 - Math.sin(Math.PI * slide) * 20 - s.p.rest * s.b * 3, 1 + s.p.rest * (s.b - 0.5) * 0.1);
        op(pool, s.p.warm); rings(s.t, 11, 26, 96, 0.55 * s.p.rest);
      };
    }
  };

  // One thing for each sense, with small lights that count down: five, four, three, two, one.
  SCENES['grounding-54321'] = {
    base: { a: 0, b: 0, c: 0, d: 0, e: 0, n: 5, all: 0 },
    steps: [{ p: { a: 1, n: 5 } }, { p: { b: 1, n: 4 } }, { p: { c: 1, n: 3 } }, { p: { d: 1, n: 2 } }, { p: { e: 1, n: 1 } }, { p: { all: 1, n: 0 }, dur: 4 }],
    draw: function (pen) {
      pen.floor(226); var halo = pen.pool(160, 160, 160, 130), pool = pen.pool(160, 232, 110, 18), things = [], beads = [], i, steam, bell;
      things.push(pen.into(function () { // see: a window with the moon
        pen.box(-58, -152, 116, 152, 14, 'near'); pen.box(-49, -143, 98, 134, 8, 'far'); pen.circle(18, -98, 20, '~lamp');
        pen.path('M-49,-40 C-24,-62 12,-58 49,-34 L49,-17 Q49,-9 41,-9 L-41,-9 Q-49,-9 -49,-17 Z', 'mid'); pen.line('M0,-143 L0,-9 M-49,-76 L49,-76', 'near', 5);
      }));
      things.push(pen.into(function () { // feel: a folded blanket
        pen.box(-74, -34, 148, 34, 15, '~near'); pen.box(-70, -64, 140, 33, 15, 'lamp'); pen.box(-66, -92, 132, 31, 14, '~near');
        pen.line('M-50,-47 L-50,-41 M-34,-50 L-34,-44 M-18,-51 L-18,-45 M-2,-51 L-2,-45 M14,-51 L14,-45 M30,-50 L30,-44 M46,-48 L46,-42', 'lamp-deep', 2.4);
      }));
      things.push(pen.into(function () { // hear: a hanging bell
        pen.line('M0,-172 L0,-128', 'near', 3);
        bell = pen.into(function () { pen.circle(0, -34, 9, 'lamp-deep'); pen.path('M-12,-128 C-12,-136 12,-136 12,-128 C36,-120 38,-92 40,-66 C41,-54 50,-50 54,-42 L-54,-42 C-50,-50 -41,-54 -40,-66 C-38,-92 -36,-120 -12,-128 Z', '~lamp'); });
      }));
      things.push(pen.into(function () { // smell: a sprig in a jar
        pen.line('M0,-46 C-2,-86 2,-120 12,-150 M-1,-84 C-14,-98 -24,-104 -34,-108 M2,-104 C14,-112 24,-116 34,-116', 'near', 3.4);
        [[-37, -110, 60], [-20, -100, 40], [37, -117, -60], [21, -112, -35], [13, -153, -8], [-3, -128, 30], [16, -132, -40]].forEach(function (l) { put(pen.path('M0,0 C-10,-8 -9,-22 0,-30 C9,-22 10,-8 0,0 Z', 'lamp'), l[0], l[1], 0.9, -l[2]); });
        pen.path('M-20,-58 L20,-58 C18,-46 32,-40 32,-20 C32,-4 22,0 0,0 C-22,0 -32,-4 -32,-20 C-32,-40 -18,-46 -20,-58 Z', '~paper');
      }));
      things.push(pen.into(function () { // taste: a warm cup
        put(cup(pen, '~lamp'), 0, 0, 1.55); steam = [pen.line('M0,0', 'paper', 4), pen.line('M0,0', 'paper', 4)];
      }));
      for (i = 0; i < 5; i++) beads.push([pen.circle(112 + i * 24, 280, 6.5, 'mid'), pen.circle(112 + i * 24, 280, 6.5, 'mark')]);
      return function (s) {
        var p = s.p;
        ['a', 'b', 'c', 'd', 'e'].forEach(function (k, i) {
          var home = [52, 112, 172, 222, 272][i], sc = [0.52, 0.42, 0.5, 0.56, 0.42][i], v = p[k];
          put(things[i], lerp(160, home, p.all), 226 + (1 - Math.max(v, p.all)) * 8, lerp(1, sc, p.all)); op(things[i], Math.max(seg(v, 0.45, 1), seg(p.all, 0.45, 1)));
        });
        turn(bell, wave(s.t, 7) * 3, 0, -132);
        steam.forEach(function (n, i) { var x = i * 20 - 14, w = wave(s.t, 8, i * 0.4) * 5; n.setAttribute('d', 'M' + x + ',-86 C' + n1(x + 8 + w) + ',-98 ' + n1(x - 8 + w) + ',-110 ' + n1(x + w) + ',-124'); op(n, 0.4 + 0.15 * wave(s.t, 9, i * 0.3)); });
        beads.forEach(function (b, i) { op(b[1], clamp(p.n - i, 0, 1)); op(b[0], (1 - p.all) * (1 - clamp(p.n - i, 0, 1))); });
        op(halo, 0.25 + 0.4 * p.all); op(pool, 0.7);
      };
    }
  };

  // A cut lemon. The sharp part lights first, the whole slice answers, then it fades.
  SCENES['sour-anchor'] = {
    base: { near: 0, hot: 0, pull: 0, fade: 0, back: 1 },
    steps: [{}, { p: { near: 1, back: 0 }, dur: 4 }, { p: { near: 1, hot: 1, back: 0 } }, { p: { near: 1, hot: 0.6, pull: 1, back: 0 } }, { p: { near: 0.7, fade: 1, back: 0 }, dur: 6 }],
    draw: function (pen) {
      pen.floor(236); var halo = pen.pool(160, 160, 160, 150), pool = pen.pool(170, 250, 130, 22), segs = [], N = 9, spark, i;
      var whole = pen.into(function () {
        pen.path('M-64,0 C-62,-34 -34,-52 0,-52 C32,-52 56,-36 64,-10 C72,-6 76,-2 76,2 C74,8 68,10 62,12 C52,36 30,48 0,48 C-36,48 -62,32 -64,0 Z', '~lamp');
        pen.path('M-60,-14 C-84,-34 -104,-30 -114,-14 C-96,-2 -76,-2 -60,-14 Z', 'near');
        pen.line('M-60,-14 C-80,-20 -94,-20 -108,-15', 'body', 2);
      });
      var slice = pen.into(function () {
        pen.circle(0, 0, 84, 'yellow'); pen.circle(0, 0, 77, 'lemon-pith');
        for (i = 0; i < N; i++) {
          var a = 360 / N * i, g = pen.into(function () { pen.path('M0,-12 C3,-14 15,-44 18.5,-57 C20,-65 14,-68.5 0,-69 C-14,-68.5 -20,-65 -18.5,-57 C-15,-44 -3,-14 0,-12 Z', 'lemon'); });
          var h = pen.into(function () { pen.path('M0,-12 C3,-14 15,-44 18.5,-57 C20,-65 14,-68.5 0,-69 C-14,-68.5 -20,-65 -18.5,-57 C-15,-44 -3,-14 0,-12 Z', 'lamp-deep'); pen.line('M-9,-54 L-3,-30 M9,-54 L3,-30', 'lamp-core', 2.2); }, g);
          g.setAttribute('transform', 'rotate(' + a + ')'); segs.push([g, h, a]);
        }
      });
      return function (s) {
        var p = s.p, z = lerp(0.62, 1.32, p.near);
        put(whole, 116, 190); op(whole, p.back); put(slice, lerp(224, 160, p.near), lerp(206, 160, p.near), z, lerp(-14, 6, p.near)); op(slice, 1 - 0.25 * p.fade);
        segs.forEach(function (g, i) {
          var pull = p.pull * (0.5 + 0.5 * wave(s.t, 7, i * 0.04 + 0.25)), sc = 1 - 0.12 * pull;
          g[0].setAttribute('transform', 'rotate(' + g[2] + ') scale(' + n1(sc * 100) / 100 + ')');
          op(g[1], p.hot * (i === 1 ? 1 : p.pull * 0.6) * (1 - p.fade));
        });
        op(halo, 0.2 + 0.7 * p.hot); op(pool, 0.6 * p.back);
      };
    }
  };

  // Five surfaces to touch: knitted, grained, speckled, woven, smooth.
  SCENES['texture-focus'] = {
    base: { a: 0, b: 0, c: 0, d: 0, e: 0, words: 0, warm: 0 },
    steps: [{ p: { a: 0.25, b: 0.25, c: 0.25, d: 0.25, e: 0.25 } }, { p: { a: 1 } }, { p: { a: 1, words: 1 } }, { p: { b: 1 } }, { p: { a: 0.8, b: 0.8, c: 0.8, d: 0.8, e: 0.8, warm: 1 }, dur: 4 }],
    draw: function (pen) {
      var halo = pen.pool(160, 160, 170, 160), at = [[102, 100], [220, 98], [62, 220], [160, 216], [258, 220]], size = [104, 104, 88, 88, 88], tiles = [], beads = [], i, x, y;
      var inks = [
        function (c) { var d = ''; for (y = -36; y <= 36; y += 14) for (x = -36; x <= 36; x += 18) d += 'M' + (x - 6) + ',' + (y - 5) + ' L' + x + ',' + (y + 4) + ' L' + (x + 6) + ',' + (y - 5) + ' '; return pen.line(d, c, 4.4); },
        function (c) { return pen.line('M-42,-30 C-14,-40 16,-22 42,-32 M-42,-14 C-20,-20 -10,-14 0,-12 C16,-8 26,-14 42,-15 M-42,4 C-26,2 -20,-2 -8,2 C6,8 24,4 42,2 M-42,20 C-14,14 14,28 42,18 M-42,35 C-12,32 14,40 42,33', c, 2.8); },
        function (c) { var d = ''; [[-30, -26], [-8, -32], [18, -24], [32, -8], [-20, -8], [4, -8], [-34, 10], [-6, 12], [20, 10], [-20, 30], [6, 32], [30, 28]].forEach(function (q, i) { d += 'M' + q[0] + ',' + q[1] + ' l' + (i % 3 ? 1.5 : 4) + ',' + (i % 2) + ' '; }); return pen.line(d, c, 6); },
        function (c) { var d = ''; for (y = 0; y < 5; y++) for (x = 0; x < 5; x++) d += (x + y) % 2 ? 'M' + (x * 17 - 40) + ',' + (y * 17 - 34) + ' h12 ' : 'M' + (x * 17 - 34) + ',' + (y * 17 - 40) + ' v12 '; return pen.line(d, c, 5); },
        function (c) { return pen.line('M-24,-30 C-34,-24 -36,-12 -36,2', c, 5); }];
      at.forEach(function (q, i) {
        tiles.push(pen.into(function (g) {
          pen.box(-50, -50, 100, 100, 26, i === 4 ? '~near' : 'near'); inks[i]('mid');
          g._lit = pen.into(function () { pen.box(-50, -50, 100, 100, 26, '~lamp'); inks[i]('near'); });
        }));
      });
      for (i = 0; i < 3; i++) beads.push(pen.circle(80 + i * 22, 164, 5.5, 'mark'));
      return function (s) {
        ['a', 'b', 'c', 'd', 'e'].forEach(function (k, i) {
          var v = s.p[k]; put(tiles[i], at[i][0], at[i][1] - v * 4, size[i] / 100 * (1 + 0.05 * v), [-4, 3, 3, -3, 5][i] + wave(s.t, 14, i * 0.2) * 0.5);
          op(tiles[i]._lit, v * 0.96);
        });
        beads.forEach(function (b, i) { op(b, seg(s.p.words, i * 0.28, 0.4 + i * 0.28)); }); op(halo, s.p.warm * 0.6 + 0.12);
      };
    }
  };

  // A tall glass. One sip, and the cold goes down.
  SCENES['cold-sip'] = {
    base: { level: 1, tilt: 0, go: 0, warm: 0.2 },
    steps: [{}, { p: { tilt: 1, level: 0.86 }, dur: 4 }, { p: { go: 1, level: 0.78 }, dur: 6 }, { p: { level: 0.7, warm: 0.4 }, ph: 'out' }, { p: { level: 0.14, warm: 1 }, dur: 9 }],
    draw: function (pen) {
      pen.floor(262); var halo = pen.pool(160, 200, 160, 140), pool = pen.pool(160, 270, 120, 20), clip, water, top, drops = [], orb, trail;
      clip = pen.clip('glass', function () { pen.path('M-50,-184 L50,-184 L40,-10 Q39,0 29,0 L-29,0 Q-39,0 -40,-10 Z', 'cold'); });
      var glass = pen.into(function () {
        pen.path('M-56,-196 L56,-196 L45,-4 Q44,8 32,8 L-32,8 Q-44,8 -45,-4 Z', 'mid').style.opacity = 0.75;
        var inner = pen.into(function () { water = pen.box(-90, -170, 180, 400, 0, '~water'); top = pen.oval(0, -170, 52, 7, 'cold'); trail = drawable(pen.line('M0,-160 L0,-14', 'cold', 3)); orb = pen.circle(0, 0, 9, 'cold'); });
        inner.setAttribute('clip-path', clip);
        pen.line('M-56,-196 L-45,-4 Q-44,8 -32,8 L32,8 Q44,8 45,-4 L56,-196', 'cold', 4); pen.line('M-38,-172 L-31,-44', 'cold', 5).style.opacity = 0.5;
        [[-20, -120, 1], [24, -92, 0.8], [6, -54, 0.9], [32, -140, 0.7], [-10, -26, 0.7]].forEach(function (q) { var d = drop(pen, 0.55 * q[2]); d._at = q; drops.push(d); });
      });
      return function (s) {
        var p = s.p, a = p.tilt * 13, y = lerp(-8, -168, p.level);
        put(glass, 160 - p.tilt * 8, 254 - p.tilt * 20, 1, a);
        set(water, { y: n1(y), transform: 'rotate(' + n1(-a) + ' 0 ' + n1(y) + ')' }); set(top, { cy: n1(y), transform: 'rotate(' + n1(-a) + ' 0 ' + n1(y) + ')', ry: n1(6 + wave(s.t, 7) * 0.8) });
        reveal(trail, p.go); trail.style.opacity = 0.5 * Math.sin(Math.PI * clamp(p.go, 0, 1) * 0.86);
        set(orb, { cy: n1(lerp(y + 8, -20, p.go)) }); op(orb, seg(p.go, 0, 0.1));
        drops.forEach(function (d, i) { put(d, d._at[0], d._at[1] + 5 * (0.5 + 0.5 * wave(s.t, 17, i * 0.2))); op(d, 0.8 - p.warm * 0.4); });
        op(halo, p.warm * 0.7); op(pool, 0.2 + p.warm * 0.7);
      };
    }
  };

  // Two feet, seen from above. The floor lights where it holds you.
  SCENES['feet-floor'] = {
    base: { press: 0, back: 0, heel: 0, ball: 0, toes: 0 },
    steps: [{ p: { back: 0.1 } }, { p: { press: 1, back: 0.3 } }, { p: { press: 0.6, back: 1 }, dur: 5 }, { p: { press: 0.6, back: 0.35, heel: 1, ball: 1, toes: 1 }, dur: 12 }, { p: { press: 0.7, back: 0.8 }, ph: 'out' }],
    draw: function (pen) {
      var feet; pen.box(0, 0, 320, 320, 0, 'floor');
      pen.line('M0,64 H320 M0,128 H320 M0,192 H320 M0,256 H320 M96,0 V64 M230,64 V128 M60,128 V192 M262,192 V256 M120,256 V320', 'far', 2.4);
      var light = pen.into(function () { pen.pool(96, 164, 112, 156); pen.pool(224, 164, 112, 156); });
      function foot() {
        var toes = [[-19, -84, 12.5, 15], [2, -89, 8.6, 11.5], [18, -83, 7.6, 10.4], [31, -73, 6.8, 9.2], [41, -61, 6, 8.2]];
        var d = 'M-6,86 C-28,86 -32,62 -29,40 C-27,18 -20,8 -26,-16 C-32,-40 -36,-54 -29,-66 C-18,-80 26,-74 40,-52 C48,-36 38,-10 33,12 C30,30 30,44 27,58 C23,76 12,86 -6,86 Z';
        return pen.into(function (g) {
          g._sh = pen.into(function () { pen.path(d, 'deep'); toes.forEach(function (t) { pen.oval(t[0], t[1], t[2], t[3], 'deep'); }); });
          g._top = pen.into(function () {
            pen.path(d, 'hand'); toes.forEach(function (t) { pen.oval(t[0], t[1], t[2], t[3], 'hand'); });
            g._heel = pen.oval(-2, 58, 27, 27, '~lamp'); g._ball = pen.oval(3, -42, 38, 24, '~lamp');
            g._toes = pen.into(function () { toes.forEach(function (t) { pen.oval(t[0], t[1], t[2], t[3], '~lamp'); }); });
          });
        });
      }
      feet = [foot(), foot()];
      return function (s) {
        var p = s.p, z = 1.12 - 0.03 * p.press + 0.004 * wave(s.t, 9);
        feet.forEach(function (f, i) {
          var m = i ? 1 : -1;
          f.setAttribute('transform', 'translate(' + (160 + m * 62) + ' 170) rotate(' + m * 6 + ') scale(' + m * n1(z * 100) / 100 + ' ' + n1(z * 100) / 100 + ')');
          put(f._sh, m * 5 * (1 - p.press * 0.6), 9 * (1 - p.press * 0.6)); op(f._sh, 0.28 + 0.14 * p.press);
          op(f._heel, seg(p.heel, 0, 0.35) * (1 - 0.45 * seg(p.ball, 0.35, 0.7))); op(f._ball, seg(p.ball, 0.33, 0.68) * (1 - 0.45 * seg(p.toes, 0.7, 1))); op(f._toes, seg(p.toes, 0.66, 1));
        });
        op(light, p.back * (0.8 + 0.2 * s.b));
      };
    }
  };

  // Turn slowly through a quiet room: window, chair, plant, door.
  SCENES['orient-room'] = {
    base: { x: 150, z: 0.62, win: 0.2, door: 0.2, things: 0, all: 0 },
    steps: [{ p: { x: -14, z: 1, win: 1 }, dur: 6 }, { p: { x: 310, z: 1, door: 1 }, dur: 9 }, { p: { win: 1, door: 1 }, dur: 6 }, { p: { things: 1 }, dur: 5 }, { p: { all: 1, win: 0.6, door: 0.6, things: 0.6 }, dur: 5 }],
    draw: function (pen) {
      var win, door, lit = [], room = pen.into(function () {
        pen.floor(236); pen.line('M-400,236 H800', 'far', 3);
        pen.box(36, 42, 120, 136, 14, 'near'); pen.box(45, 51, 102, 118, 8, 'far'); pen.circle(110, 92, 17, '~lamp'); pen.path('M45,140 C70,118 110,122 147,142 L147,161 Q147,169 139,169 L53,169 Q45,169 45,161 Z', 'mid');
        win = pen.pool(96, 110, 120, 120); pen.line('M96,51 V169 M45,110 H147', 'near', 5);
        lit.push(pen.pool(232, 200, 74, 74));
        pen.line('M206,248 L210,204 M262,248 L258,204 M212,208 L204,132', 'near', 8); pen.box(196, 124, 20, 72, 9, 'body'); pen.box(198, 192, 72, 17, 8, 'lamp');
        lit.push(pen.pool(330, 200, 70, 80));
        pen.path('M310,210 L352,210 L346,250 L316,250 Z', 'paper-shade');
        [[-34, 0.9], [-12, 1.15], [12, 1.1], [34, 0.85]].forEach(function (l) { put(pen.path('M0,0 C-16,-24 -13,-56 0,-76 C13,-56 16,-24 0,0 Z', 'near'), 331, 212, l[1], l[0]); });
        pen.box(406, 62, 104, 176, 12, 'near'); pen.box(415, 71, 86, 167, 7, 'mid'); door = pen.box(415, 71, 86, 167, 7, '~lamp'); pen.path('M430,71 L494,71 Q501,71 501,78 L501,238 L430,226 Z', 'body'); pen.circle(442, 154, 4.5, 'lamp');
        lit.push(pen.pool(376, 262, 120, 16)); pen.oval(290, 268, 104, 15, 'mid'); pen.oval(290, 268, 76, 10, 'body');
      });
      var warm = pen.pool(160, 190, 200, 170);
      return function (s) {
        var p = s.p, z = p.z; room.setAttribute('transform', 'translate(' + n1(160 - (p.x + 122) * z) + ' ' + n1(lerp(26, 0, seg(z, 0.62, 1)) + (1 - z) * 100) + ') scale(' + Math.round(z * 1000) / 1000 + ')');
        op(win, p.win); op(door, 0.25 + 0.75 * p.door); lit.forEach(function (n, i) { op(n, p.things * (0.9 + 0.1 * wave(s.t, 9, i / 3))); }); op(warm, p.all * 0.6);
      };
    }
  };

  // Lanterns on a line. Each colour lights when you name it.
  SCENES['name-colours'] = {
    base: { a: 0, b: 0, c: 0, d: 0, e: 0 },
    steps: [{ p: { a: 1 } }, { p: { a: 0.35, b: 1, c: 1 }, dur: 5 }, { p: { a: 0.35, b: 0.35, c: 0.35, d: 1 } }, { p: { a: 0.6, b: 0.6, c: 0.6, d: 0.6, e: 1 } }, { p: { a: 1, b: 1, c: 1, d: 1, e: 1 }, dur: 5 }],
    draw: function (pen) {
      pen.path('M-10,284 C70,250 150,262 210,274 C260,282 300,268 340,256 L340,340 L-10,340 Z', 'floor');
      pen.line('M-10,44 C80,96 240,96 330,40', 'near', 2.6);
      var at = [[42, 67], [100, 85], [161, 91], [222, 84], [280, 65]], len = [36, 92, 20, 96, 34], hue = ['red', 'blue', 'green', 'yellow', 'plum'], all = [];
      at.forEach(function (q, i) {
        all.push(pen.into(function (g) {
          pen.line('M0,-2 L0,' + len[i], 'near', 2);
          put(lantern(pen, 32, 38, 'mid'), 0, len[i]); g._lit = pen.into(function () { put(lantern(pen, 32, 38, hue[i]), 0, len[i]); pen.oval(0, len[i] + 44, 24, 34, '~core'); });
        }));
      });
      return function (s) { ['a', 'b', 'c', 'd', 'e'].forEach(function (k, i) { var g = all[i]; put(g, at[i][0], at[i][1], 1, wave(s.t, 11 + i, i * 0.23) * 1.6); op(g._lit, s.p[k]); }); };
    }
  };

  // A counting frame. Seven beads cross for each answer.
  SCENES['count-backwards'] = {
    base: { a: 0, b: 0, c: 0, d: 0, warm: 0 },
    steps: [{}, { p: { a: 7 }, dur: 9, flat: 1 }, { p: { a: 7, b: 7 }, dur: 9, flat: 1 }, { p: { a: 7, b: 7, c: 7 }, dur: 9, flat: 1 }, { p: { a: 7, b: 7, c: 7, d: 7, warm: 1 }, dur: 9, flat: 1 }],
    draw: function (pen) {
      var halo = pen.pool(160, 160, 180, 160), rows = [[], [], [], []], i, j;
      pen.box(28, 52, 264, 216, 30, 'near'); pen.box(42, 66, 236, 188, 18, 'far');
      for (i = 0; i < 4; i++) { pen.line('M42,' + (92 + i * 45.5) + ' H278', 'mid', 4); for (j = 0; j < 7; j++) rows[i].push([pen.oval(0, 92 + i * 45.5, 9.4, 15.5, 'body'), pen.oval(0, 92 + i * 45.5, 9.4, 15.5, '~lamp')]); }
      return function (s) {
        ['a', 'b', 'c', 'd'].forEach(function (k, i) {
          rows[i].forEach(function (b, j) { var m = ease(s.p[k] - (6 - j)), x = lerp(56 + j * 18.4, 264 - (6 - j) * 18.4, m); b[0].setAttribute('cx', n1(x)); b[1].setAttribute('cx', n1(x)); op(b[1], m); });
        });
        op(halo, 0.1 + 0.7 * s.p.warm);
      };
    }
  };

  // A cabinet of small drawers. Each opens on five of something.
  SCENES['categories-game'] = {
    base: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 },
    steps: [{ p: { a: 1 } }, { p: { d: 1 } }, { p: { e: 1 } }, { p: { b: 1 } }, { p: { a: 1, d: 1, f: 1 }, dur: 4 }],
    draw: function (pen) {
      var halo = pen.pool(160, 160, 180, 170), rows = []; pen.floor(286);
      pen.box(36, 26, 248, 262, 22, 'near'); pen.box(54, 284, 24, 18, 5, 'near'); pen.box(242, 284, 24, 18, 5, 'near');
      var shapes = [function (x) { return pen.circle(x, 0, 7.5, 'lamp'); }, function (x) { return pen.box(x - 7, -8, 14, 16, 4, 'lamp'); }, function (x) { return pen.path('M' + x + ',9 C' + (x - 11) + ',2 ' + (x - 7) + ',-11 ' + x + ',-13 C' + (x + 7) + ',-11 ' + (x + 11) + ',2 ' + x + ',9 Z', 'lamp'); }];
      for (var i = 0; i < 6; i++) (function (i) {
        var x = i % 2 ? 166 : 50, y = 40 + Math.floor(i / 2) * 80;
        rows.push(pen.into(function (g) {
          pen.box(x, y, 104, 72, 12, 'deep'); g._glow = pen.pool(x + 52, y + 24, 66, 36);
          g._five = pen.into(function () { for (var k = 0; k < 5; k++) shapes[i % 3](-38 + k * 19); }); put(g._five, x + 52, y + 24);
          g._front = pen.into(function () { pen.box(x, y, 104, 72, 12, 'body'); pen.box(x + 38, y + 14, 28, 8, 4, 'lamp-deep'); }); g._y = y;
          g.setAttribute('clip-path', pen.clip('dr' + i, function () { pen.box(x, y, 104, 72, 12, 'deep'); }));
        }));
      }(i));
      return function (s) { ['a', 'b', 'c', 'd', 'e', 'f'].forEach(function (k, i) { var v = s.p[k], g = rows[i]; g._front.setAttribute('transform', 'translate(0 ' + n1(v * 42) + ')'); op(g._five, seg(v, 0.35, 1)); op(g._glow, v * (0.85 + 0.15 * wave(s.t, 9))); }); op(halo, 0.3); };
    }
  };

  // Twenty-six stones winding in toward the moon. One may stay dark.
  SCENES['alphabet-game'] = {
    base: { k: 0, moon: 0.45 },
    steps: [{}, { p: { k: 3 }, dur: 6, flat: 1 }, { p: { k: 9 }, dur: 9, flat: 1 }, { p: { k: 26, moon: 1 }, dur: 24, flat: 1 }],
    draw: function (pen) {
      var halo = pen.pool(160, 160, 120, 120), stones = [], i, m;
      m = pen.into(function () { pen.path('M10,-34 A35 35 0 1 0 34,12 A28 28 0 0 1 10,-34 Z', '~lamp'); });
      for (i = 0; i < 26; i++) { var u = i / 25, a = -2.2 + Math.pow(u, 0.86) * Math.PI * 3.7, r = lerp(138, 62, u), x = 160 + Math.cos(a) * r, y = 160 + Math.sin(a) * r, z = lerp(11.5, 5.4, u); stones.push([pen.circle(n1(x), n1(y), n1(z), 'near'), pen.circle(n1(x), n1(y), n1(z), 'mark')]); }
      return function (s) { stones.forEach(function (n, i) { op(n[0], 0.75); op(n[1], i === 6 ? 0 : ease(s.p.k - i) * lerp(1, 0.55, clamp((s.p.k - i - 2) / 12, 0, 1))); }); put(m, 158, 162, 1, wave(s.t, 16) * 2 - 8); op(m, s.p.moon); op(halo, s.p.moon * 0.6); };
    }
  };

  // Arms crossed over the chest, each hand taking a slow turn.
  SCENES['butterfly-hug'] = {
    base: { fold: 1, tap: 0, warm: 0.2 },
    steps: [{}, { p: { tap: 1, warm: 0.5 } }, { p: { tap: 1, warm: 0.6 } }, { p: { tap: 0.7, warm: 0.9 } }, { p: { tap: 0, warm: 1 } }],
    draw: function (pen) {
      var all = torso(pen), pools = [pen.pool(78, 112, 66, 58), pen.pool(242, 112, 66, 58)], arms = [];
      [1, -1].forEach(function (m) {
        arms.push(pen.into(function (g) {
          g._m = m;
          g._in = pen.into(function () {
            pen.line('M250,292 C214,262 160,214 120,164', 'deep', 47).style.opacity = 0.28;
            g._hand = pen.into(function () { hand(pen, 58, true).setAttribute('transform', 'rotate(-42) scale(-1.04 1.04)'); });
            pen.line('M262,318 C214,262 158,206 116,156', 'near', 42);
          });
        }));
      });
      var chest = pen.pool(160, 196, 120, 110);
      return function (s) {
        var beat = wave(s.t, 3.6), lift = s.b * 2.2;
        all.setAttribute('transform', 'translate(0 ' + n1(-lift) + ')');
        arms.forEach(function (g, i) {
          var up = s.p.tap * Math.max(0, i ? beat : -beat), press = s.p.tap * Math.max(0, i ? -beat : beat);
          g.setAttribute('transform', g._m === 1 ? 'translate(0 ' + n1(-lift) + ')' : 'translate(320 ' + n1(-lift) + ') scale(-1 1)');
          put(g._hand, 92 - up * 3, 128 - up * 7, 1, up * 7); op(pools[i], 0.25 + 0.75 * press * s.p.tap + 0.35 * (1 - s.p.tap));
        });
        op(chest, s.p.warm * 0.55);
      };
    }
  };

  // One hand resting on the chest, warmth spreading from under it.
  SCENES['hand-on-heart'] = {
    base: { here: 1, warm: 0.15, wide: 0.5, rise: 0.4 },
    steps: [{}, { p: { warm: 1, wide: 0.75 }, dur: 5 }, { p: { warm: 0.7, wide: 0.75, rise: 1 } }, { p: { warm: 1, wide: 1.25, rise: 0.7 }, dur: 5 }, { p: { warm: 0.9, wide: 1, rise: 0.9 } }],
    draw: function (pen) {
      var body = torso(pen), pool = pen.pool(0, 0, 128, 118), arm = pen.into(function () {
        pen.line('M330,300 C286,286 246,254 206,214', 'deep', 52).style.opacity = 0.25;
        hand(pen, 74, true).setAttribute('transform', 'translate(164 166) rotate(-52) scale(-1.28 1.28)');
        pen.line('M344,294 C292,280 250,246 212,208', 'near', 48);
      });
      return function (s) {
        var up = s.b * 7 * s.p.rise;
        body.setAttribute('transform', 'translate(160 ' + n1(200 - up) + ') scale(' + n1((1 + s.b * 0.022 * s.p.rise) * 1000) / 1000 + ') translate(-160 -200)');
        put(arm, 0, -up); put(pool, 150, 162 - up, s.p.wide * (0.94 + 0.12 * s.b)); op(pool, s.p.warm);
      };
    }
  };

  // A bowl with a crack. Others have them too. The crack is filled with light, not hidden.
  SCENES['self-compassion-break'] = {
    base: { others: 0, warm: 0, mend: 0, full: 0 },
    steps: [{}, { p: { others: 1 }, dur: 4 }, { p: { others: 0.7, warm: 1 } }, { p: { others: 0.7, warm: 0.7, mend: 0.55 }, dur: 8 }, { p: { others: 0.7, warm: 1, mend: 1, full: 1 }, dur: 8 }],
    draw: function (pen) {
      pen.floor(232); var pool = pen.pool(160, 246, 140, 26), halo = pen.pool(160, 170, 150, 120);
      var D = 'M-8,-94 L-22,-72 L-6,-58 L-20,-36 L-4,-22 L-12,-4', E = 'M-6,-58 L16,-48 L30,-54 M-20,-36 L-42,-32';
      function bowl(big) {
        return pen.into(function (g) {
          pen.box(-24, -8, 48, 12, 5, 'body');
          pen.path('M-88,-96 L88,-96 C88,-40 52,-2 20,-2 L-20,-2 C-52,-2 -88,-40 -88,-96 Z', '~near');
          pen.oval(0, -96, 88, 15, 'near'); pen.oval(0, -95, 79, 11, 'deep'); g._in = pen.oval(0, -95, 79, 11, '~lamp');
          pen.line(D + ' ' + E, 'deep', big ? 3.4 : 5);
          if (big) g._gold = [drawable(pen.line(D, 'lamp', 5)), drawable(pen.line('M-6,-58 L16,-48 L30,-54', 'lamp', 4)), drawable(pen.line('M-20,-36 L-42,-32', 'lamp', 4))];
        });
      }
      var L = bowl(), R = bowl(), main = bowl(true); op(L._in, 0); op(R._in, 0);
      return function (s) {
        var p = s.p;
        put(L, 48, 222, 0.42); put(R, 272, 222, 0.42); op(L, p.others); op(R, p.others);
        put(main, 160, 246, lerp(1.06, 0.82, seg(p.others, 0, 0.6)));
        reveal(main._gold[0], p.mend * 1.25); reveal(main._gold[1], (p.mend - 0.4) * 2.2); reveal(main._gold[2], (p.mend - 0.6) * 3);
        op(main._in, p.full * (0.8 + 0.2 * s.b)); op(pool, 0.15 + 0.7 * p.warm); op(halo, p.warm * 0.3 + p.full * 0.5);
      };
    }
  };

  // A rocking chair by a window.
  SCENES['rocking'] = {
    base: { sway: 0, warm: 0.3 },
    steps: [{}, { p: { sway: 0.55, warm: 0.5 } }, { p: { sway: 1, warm: 0.6 }, dur: 6 }, { p: { sway: 0.85, warm: 0.9 } }, { p: { sway: 0, warm: 1 }, dur: 10 }],
    draw: function (pen) {
      pen.floor(256); pen.box(28, 30, 84, 100, 14, 'near'); pen.box(36, 38, 68, 84, 8, 'far'); moon(pen, 86, 64, 11); pen.line('M70,38 V122 M36,80 H104', 'near', 4);
      var halo = pen.pool(182, 180, 140, 120), pool = pen.pool(180, 264, 120, 16), chair = pen.into(function () {
        pen.line('M-86,-15 Q-4,22 92,-22', 'near', 9);
        pen.line('M-44,-2 L-36,-66 M46,-2 L42,-66', 'near', 8);
        pen.line('M-40,-66 L-64,-176', 'near', 9); pen.line('M52,-104 L50,-66 M-50,-108 C-20,-114 20,-112 56,-106', 'near', 8);
        pen.path('M-56,-178 C-68,-180 -76,-172 -73,-160 L-54,-78 C-52,-68 -44,-62 -34,-62 L46,-62 C56,-62 58,-78 46,-80 L-30,-82 L-50,-168 C-51,-174 -52,-177 -56,-178 Z', 'body');
        pen.path('M-30,-88 C-8,-94 22,-90 44,-84 C54,-82 56,-74 55,-64 L57,-34 C57,-26 50,-24 44,-27 C34,-31 24,-29 12,-26 C4,-24 -4,-28 -5,-36 L-8,-60 C-18,-62 -28,-64 -33,-72 C-37,-80 -36,-86 -30,-88 Z', '~lamp');
        pen.line('M-4,-60 C16,-62 36,-62 54,-58 M0,-41 C18,-45 38,-45 55,-41', 'lamp-deep', 2);
      });
      return function (s) { var a = wave(s.t, 7.5, s.still ? 0.12 : 0) * 5.6 * s.p.sway; put(chair, 192 + a * 1.7, 258, 1.04, a); op(halo, s.p.warm * 0.55); op(pool, 0.2 + s.p.warm * 0.5); };
    }
  };

  // An open archway. The place outside gains detail with each sense.
  SCENES['safe-place'] = {
    base: { see: 0, hear: 0, warm: 0, smell: 0, open: 0.8 },
    steps: [{}, { p: { see: 1, open: 1 }, dur: 5 }, { p: { see: 1, hear: 1, open: 1 } }, { p: { see: 1, hear: 0.6, warm: 1, open: 1 }, dur: 5 }, { p: { see: 1, hear: 0.6, warm: 0.7, smell: 1, open: 1 } }, { p: { see: 1, hear: 0.8, warm: 1, smell: 1, open: 1 } }],
    draw: function (pen) {
      var arch = 'M58,286 L58,150 C58,88 102,42 160,42 C218,42 262,88 262,150 L262,286 Z', clip = pen.clip('arch', function () { pen.path(arch, 'far'); });
      var out = pen.group(), sun, house, tree, rip = [], fl = [], halo, i; out.setAttribute('clip-path', clip);
      pen.into(function () {
        pen.box(40, 30, 240, 270, 0, '~dusk'); halo = pen.pool(160, 176, 190, 150); sun = pen.circle(196, 122, 22, '~lamp');
        pen.path('M40,190 C80,140 120,150 156,178 C190,146 236,144 290,186 L290,240 L40,240 Z', 'body');
        house = pen.into(function () { pen.path('M92,196 L92,172 L112,156 L132,172 L132,196 Z', 'near'); pen.box(106, 176, 12, 14, 3, 'lamp'); });
        tree = pen.into(function () { pen.line('M224,200 L224,160', 'near', 5); pen.path('M224,176 C200,176 196,148 208,136 C208,116 240,116 240,136 C252,148 248,176 224,176 Z', 'near'); });
        pen.path('M40,204 C90,190 230,192 290,206 L290,300 L40,300 Z', 'water');
        for (i = 0; i < 5; i++) rip.push(pen.line('M0,0', 'cold', 2.6));
        pen.path('M40,262 C100,244 150,268 200,262 C240,258 262,250 290,254 L290,300 L40,300 Z', 'body');
      }, out);
      for (i = 0; i < 7; i++) fl.push(pen.into(function () { var h = [30, 42, 26, 38, 30, 44, 28][i]; pen.line('M0,0 C-2,-12 2,-20 0,' + -h, 'near', 2.6); pen.circle(0, -h, 6, 'lamp'); pen.circle(-5, -h + 9, 3.4, 'lamp'); pen.circle(5, -h + 12, 3, 'lamp'); }));
      pen.line(arch.replace(' Z', ''), 'near', 13); pen.floor(286);
      var spill = pen.path('M66,286 L254,286 L300,340 L20,340 Z', 'light');
      return function (s) {
        var p = s.p; op(out, p.open); op(house, p.see); op(tree, 0.25 + 0.75 * p.see); turn(tree, wave(s.t, 11) * 1.4 * p.hear, 224, 200);
        op(sun, 0.4 + 0.6 * p.see); op(halo, 0.2 + 0.8 * p.warm); op(spill, 0.04 + 0.24 * p.warm);
        rip.forEach(function (n, i) { var x = [104, 176, 220, 130, 186][i] + wave(s.t, 13, i * 0.2) * 7, y = 212 + i * 9, w = 15 + i * 3 + wave(s.t, 9, i * 0.3) * 4; n.setAttribute('d', 'M' + n1(x - w) + ',' + y + ' Q' + n1(x) + ',' + (y - 2) + ' ' + n1(x + w) + ',' + y); op(n, 0.15 + 0.7 * p.hear); });
        fl.forEach(function (f, i) { put(f, [82, 97, 112, 198, 211, 224, 237][i], 286, lerp(0.4, 1.25, p.smell), wave(s.t, 10, i * 0.13) * 4); op(f, p.smell); });
      };
    }
  };

  // A strong box: open it, put the thought in, close it, set it on a shelf.
  SCENES['container'] = {
    base: { lid: 0, hang: 0, thing: 0, drop: 0, latch: 0, away: 0, key: 0 },
    steps: [{}, { p: { hang: 1 } }, { p: { hang: 1, thing: 1, drop: 0.5 }, dur: 5, then: { p: { hang: 1, thing: 1, drop: 1 }, after: 6, dur: 6 } }, { p: { hang: 1, lid: 1, thing: 1, drop: 1, latch: 1 }, dur: 5 }, { p: { hang: 1, lid: 1, thing: 1, drop: 1, latch: 1, away: 1 }, dur: 6 }, { p: { hang: 1, lid: 1, thing: 1, drop: 1, latch: 1, away: 1, key: 1 }, dur: 4 }],
    draw: function (pen) {
      pen.floor(272); var board = pen.into(function () { pen.box(150, 142, 194, 12, 5, 'near'); pen.line('M186,154 V176 M290,154 V176', 'near', 6); });
      var halo = pen.pool(160, 200, 150, 120), shelf = pen.pool(238, 118, 80, 70), lid, front, thing, latch;
      var box = pen.into(function () {
        pen.path('M-78,-92 L78,-92 L70,-108 L-70,-108 Z', 'body'); pen.path('M-70,-93 L70,-93 L64,-104 L-64,-104 Z', 'deep');
        thing = pen.into(function () { pen.circle(0, 0, 44, '~light'); pen.path('M-20,-8 C-22,-22 -6,-26 4,-20 C16,-24 26,-12 20,-2 C26,10 14,22 2,18 C-10,24 -24,14 -20,2 Z', 'paper'); pen.line('M-9,-9 C-3,-13 3,-7 8,-11 M-10,3 C-4,-1 4,7 11,1', 'paper-shade', 2.4); });
        front = pen.into(function () { pen.box(-80, -94, 160, 96, 13, '~near'); pen.line('M-48,-90 V-2 M48,-90 V-2', 'body', 11); });
        lid = pen.into(function () { pen.box(-87, -27, 174, 29, 12, 'near'); pen.line('M-48,-24 V-2 M48,-24 V-2', 'body', 11); });
        latch = pen.into(function () { pen.box(-13, -104, 26, 34, 8, '~lamp'); pen.circle(0, -88, 3.4, 'deep'); pen.line('M0,-88 V-80', 'deep', 3); });
      });
      return function (s) {
        var p = s.p, a = p.away;
        put(box, lerp(160, 238, a), lerp(258, 142, a) - Math.sin(Math.PI * a) * 14, lerp(1, 0.5, a));
        put(thing, 0, lerp(-172, -64, ease(p.drop)) + (1 - p.drop) * wave(s.t, 9) * 2, 1); op(thing, seg(p.thing, 0, 0.35) * (1 - seg(p.drop, 0.9, 1)));
        put(lid, lerp(18, 0, p.lid), lerp(-150, -92, p.lid) - p.thing * (1 - p.lid) * 44, 1, lerp(-11, 0, p.lid)); op(lid, p.hang);
        op(board, seg(a, 0, 0.5)); op(latch, seg(p.latch, 0.65, 1)); op(halo, 0.35 * (1 - a) + 0.12); op(shelf, p.key * (0.7 + 0.2 * s.b)); op(box, lerp(1, 0.72, a * (1 - p.key)));
      };
    }
  };

  // Someone lying down, seen from above. A band of light passes from head to feet.
  SCENES['body-scan'] = {
    base: { y: 160, band: 0, all: 0.15 },
    steps: [{}, { p: { y: 56, band: 1, all: 0 } }, { p: { y: 104, band: 1, all: 0 }, dur: 8 }, { p: { y: 164, band: 1, all: 0 }, dur: 8 }, { p: { y: 256, band: 1, all: 0 }, dur: 10 }, { p: { y: 170, band: 0, all: 0.8 }, dur: 5 }],
    draw: function (pen) {
      pen.box(48, 10, 224, 330, 36, 'mid'); pen.box(92, 22, 136, 70, 28, 'near');
      function figure(c) {
        pen.oval(160, 57, 18.5, 23, c); pen.line('M160,76 V94', c, 17);
        pen.path('M160,88 C184,90 199,96 200,112 C200,134 190,146 188,166 C187,180 193,192 193,208 C192,232 186,240 185,256 C184,268 182,278 184,288 C190,296 188,303 180,302 C172,301 169,294 169,286 C168,264 166,238 160,214 C154,238 152,264 151,286 C151,294 148,301 140,302 C132,303 130,296 136,288 C138,278 136,268 135,256 C134,240 128,232 127,208 C127,192 133,180 132,166 C130,146 120,134 120,112 C121,96 136,90 160,88 Z', c);
        pen.line('M192,108 C206,130 210,154 214,188 M128,108 C114,130 110,154 106,188', c, 15);
      }
      figure('palm');
      var m = pen.node('mask', { id: pen.id + 'fig', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 320, height: 320 }, pen.svg.firstChild), was = pen.at;
      pen.at = m; figure('cold'); pen.at = was;
      Array.prototype.forEach.call(m.childNodes, function (n) { if (n.hasAttribute('data-s')) n.style.stroke = '#fff'; else n.style.fill = '#fff'; });
      var lit = pen.group(); lit.setAttribute('mask', pen.url('fig')); var band, whole;
      pen.into(function () { whole = pen.box(0, 0, 320, 320, 0, 'lamp'); band = pen.into(function () { pen.oval(0, 0, 190, 56, '~spot'); }); }, lit);
      var soft = pen.pool(0, 0, 120, 52);
      return function (s) { var y = s.p.y + wave(s.t, 13) * 5 * s.p.band; put(band, 160, y); op(band, s.p.band); op(whole, s.p.all * (0.85 + 0.15 * s.b)); put(soft, 160, y); op(soft, s.p.band * 0.4); };
    }
  };

  // A bedroom and the room next door. The lamp moves, then the bed is ready again.
  SCENES['stimulus-control'] = {
    base: { door: 0, bed: 0.3, lamp: 0, book: 0, moon: 0 },
    steps: [{ p: { door: 0.5, bed: 0.9 } }, { p: { door: 1, bed: 0, lamp: 0.75 }, dur: 5 }, { p: { door: 1, bed: 0, lamp: 0.9, book: 1 } }, { p: { door: 1, bed: 0, lamp: 0.4, book: 1, moon: 0.7 }, dur: 7 }, { p: { door: 0.25, bed: 1, moon: 1 }, dur: 6 }, { p: { door: 0.7, bed: 0.7, lamp: 0.5, moon: 1 }, dur: 5 }],
    draw: function (pen) {
      pen.floor(248); pen.box(28, 48, 84, 96, 12, 'near'); pen.box(35, 55, 70, 82, 7, 'far');
      var clip = pen.clip('win', function () { pen.box(35, 55, 70, 82, 7, 'far'); }), sky = pen.group(), m; sky.setAttribute('clip-path', clip); pen.into(function () { m = moon(pen, 70, 96, 13); }, sky); pen.line('M70,55 V137', 'near', 4);
      pen.box(194, 62, 102, 188, 10, 'near'); pen.box(203, 71, 84, 179, 5, 'deep');
      var spill = pen.path('M203,250 L287,250 L256,330 L96,330 Z', 'light');
      var room = pen.group(); room.setAttribute('clip-path', pen.clip('door', function () { pen.box(203, 71, 84, 179, 5, 'far'); })); var glow, shade, book;
      pen.into(function () {
        pen.box(203, 71, 84, 179, 0, 'mid'); pen.box(203, 232, 84, 30, 0, 'body'); glow = pen.pool(250, 134, 90, 100);
        pen.line('M250,152 V190', 'near', 5); pen.box(218, 190, 62, 9, 4, 'near'); pen.line('M226,199 V234 M272,199 V234', 'near', 5);
        pen.path('M236,118 L264,118 L276,152 L224,152 Z', 'body'); shade = pen.path('M236,118 L264,118 L276,152 L224,152 Z', '~lamp');
        book = pen.into(function () { pen.box(222, 182, 30, 8, 2.5, 'paper'); pen.box(225, 175, 26, 7, 2.5, 'paper-shade'); });
      }, room);
      var leaf = pen.path('M0,0', 'body');
      var bedLight = pen.pool(92, 214, 120, 66);
      pen.line('M20,262 V184 M164,262 V226', 'near', 9); pen.box(18, 214, 150, 34, 12, 'near'); pen.box(26, 194, 52, 28, 13, '~paper');
      pen.path('M66,214 C82,196 110,204 130,202 C156,200 168,210 168,224 L168,240 L62,240 Z', 'hand-line');
      var warm = pen.path('M66,214 C82,196 110,204 130,202 C156,200 168,210 168,224 L168,240 L62,240 Z', '~lamp');
      return function (s) {
        var p = s.p, w = lerp(84, 17, p.door);
        leaf.setAttribute('d', 'M287,71 L' + n1(287 - w) + ',' + n1(71 + (84 - w) * 0.1) + ' L' + n1(287 - w) + ',' + n1(250 + (84 - w) * 0.12) + ' L287,250 Z');
        op(shade, p.lamp); op(glow, p.lamp); op(book, p.book); op(spill, 0.03 + 0.26 * p.lamp * p.door); op(bedLight, p.bed * 0.6); op(warm, p.bed * (0.75 + 0.1 * s.b));
        set(m, { cx: n1(lerp(58, 82, p.moon)), cy: n1(lerp(118, 76, p.moon)) });
      };
    }
  };

  // The same few things in the same order, while the lamp goes down.
  SCENES['wind-down'] = {
    base: { lamp: 1, clock: 0, book: 0, bath: 0, night: 0 },
    steps: [{ p: { clock: 1 } }, { p: { lamp: 0.42, night: 0.4 }, dur: 6 }, { p: { lamp: 0.42, book: 1, night: 0.5 } }, { p: { lamp: 0.36, bath: 1, night: 0.7 } }, { p: { lamp: 0.28, clock: 0.6, book: 0.6, bath: 0.6, night: 1 }, dur: 5 }],
    draw: function (pen) {
      pen.floor(276); var halo = pen.pool(92, 140, 150, 150), hands, i, writ;
      var clock = pen.into(function (g) {
        pen.circle(226, 82, 41, 'near'); pen.circle(226, 82, 33, '~paper'); g._l = pen.circle(226, 82, 33, '~lamp');
        for (i = 0; i < 12; i++) turn(pen.line('M226,54 v' + (i % 3 ? 2 : 5), 'near', 2), i * 30, 226, 82); hands = [pen.line('M226,82 V64', 'deep', 4), pen.line('M226,82 V58', 'deep', 2.6)]; pen.circle(226, 82, 3.4, 'deep');
      });
      pen.box(24, 214, 272, 15, 6, 'near'); pen.line('M46,229 V276 M274,229 V276', 'near', 9);
      var pool = pen.pool(92, 214, 100, 14);
      pen.line('M84,132 V204', 'near', 7); pen.box(60, 203, 48, 11, 5, 'near'); pen.path('M62,76 L106,76 L128,136 L40,136 Z', 'body'); var shade = pen.path('M62,76 L106,76 L128,136 L40,136 Z', '~lamp');
      var book = pen.into(function (g) { pen.path('M132,212 L144,176 L206,176 L200,212 Z', '~paper'); g._l = pen.path('M132,212 L144,176 L206,176 L200,212 Z', 'lamp'); g._w = [drawable(pen.line('M152,186 H196', 'near', 2.6)), drawable(pen.line('M149,195 H193', 'near', 2.6)), drawable(pen.line('M146,204 H176', 'near', 2.6))]; });
      var bath = pen.into(function (g) { pen.box(218, 196, 64, 18, 9, 'hand-line'); pen.box(221, 179, 58, 17, 8.5, 'paper-shade'); pen.box(224, 163, 52, 16, 8, 'hand-line'); g._l = pen.into(function () { pen.box(218, 196, 64, 18, 9, 'lamp-deep'); pen.box(221, 179, 58, 17, 8.5, 'lamp-core'); pen.box(224, 163, 52, 16, 8, 'lamp'); }); });
      return function (s) {
        var p = s.p; op(shade, 0.18 + 0.82 * p.lamp); op(halo, p.lamp); op(pool, p.lamp * 0.8); op(clock._l, p.clock * 0.9); op(book._l, p.book * 0.85); op(bath._l, p.bath);
        turn(hands[0], lerp(270, 312, p.night), 226, 82); turn(hands[1], lerp(0, 150, p.night), 226, 82);
        book._w.forEach(function (n, i) { reveal(n, p.book * 3 - i); });
      };
    }
  };

  // The worry becomes a note, and the note gets a place in tomorrow.
  SCENES['worry-postponement'] = {
    base: { write: 0, cal: 0, go: 0, tug: 0, dawn: 0 },
    steps: [{ p: { write: 1 }, dur: 6 }, { p: { write: 1, cal: 1 }, dur: 4 }, { p: { write: 1, cal: 1, go: 1 }, dur: 6 }, { p: { write: 1, cal: 1, go: 1, tug: 1 } }, { p: { write: 1, cal: 1, go: 1, dawn: 1 }, dur: 5 }],
    draw: function (pen) {
      var halo = pen.pool(160, 160, 170, 160), cells = [], X = [66, 113, 160, 207, 254], Y = [104, 153, 202, 251], tr, sq;
      var cal = pen.into(function () {
        pen.box(30, 36, 260, 254, 26, 'near'); pen.box(42, 74, 236, 204, 16, 'far'); pen.line('M92,24 V48 M228,24 V48', 'hand-line', 9);
        Y.forEach(function (y, r) { X.forEach(function (x, c) { cells.push(pen.box(x - 19, y - 20, 38, 40, 9, r * 5 + c < 11 ? 'body' : 'mid')); }); });
        sq = pen.into(function () { pen.pool(160, 202, 74, 74); pen.box(139, 180, 42, 44, 10, '~lamp'); });
      });
      var ring = pen.line('M0,0', 'lamp', 2.4), mote = pen.circle(0, 0, 10, 'hand-line');
      var note = pen.into(function (g) {
        pen.path('M-66,-54 L48,-54 L66,-36 L66,54 L-66,54 Z', '~paper'); pen.path('M48,-54 L66,-36 L48,-36 Z', 'paper-shade');
        g._w = drawable(pen.line('M-46,2 C-38,-12 -32,14 -24,0 C-16,-12 -10,12 -2,0 C6,-10 12,10 20,0 C28,-10 34,8 46,-2', 'near', 5));
      });
      return function (s) {
        var p = s.p, k = p.go, a;
        op(cal, p.cal); put(cal, 0, (1 - p.cal) * 10); op(sq, p.cal * (0.75 + 0.25 * p.dawn)); reveal(note._w, p.write);
        put(note, 160, lerp(lerp(160, 122, p.cal), 202, k), lerp(lerp(1.35, 0.92, p.cal), 0.235, k), lerp(-3, 0, k)); op(note, 1);
        a = s.t / 15 * Math.PI * 2 + 0.7; var r = 84 + 20 * wave(s.t, 11); put(mote, 160 + Math.cos(a) * r, 202 + Math.sin(a) * r * 0.62); op(mote, p.tug * 0.9);
        ring.setAttribute('d', 'M134,184 Q134,175 143,175 L177,175 Q186,175 186,184 L186,220 Q186,229 177,229 L143,229 Q134,229 134,220 Z'); op(ring, p.tug * (0.6 + 0.4 * s.b)); op(halo, 0.2 + 0.6 * p.dawn);
      };
    }
  };

  // A balance. The thought weighs one side down until the other side is given its share.
  SCENES['thought-record'] = {
    base: { l: 0, r: 0, tilt: 0, warm: 0.2, fact: 0, big: 1 },
    steps: [{ p: { fact: 1 } }, { p: { l: 1, tilt: 0.45 }, dur: 4 }, { p: { l: 1, tilt: 1 }, dur: 5 }, { p: { l: 3, tilt: 1 }, dur: 5 }, { p: { l: 3, r: 2, tilt: 0.35 }, dur: 7 }, { p: { l: 3, r: 3, tilt: 0, warm: 0.8 }, dur: 6 }, { p: { l: 3, r: 3, tilt: -0.12, warm: 1, big: 0.72 }, dur: 6 }],
    draw: function (pen) {
      pen.floor(268); var halo = pen.pool(160, 120, 170, 130), pool = pen.pool(160, 272, 120, 18);
      pen.path('M118,270 C120,254 146,254 152,240 L156,96 L164,96 L168,240 C174,254 200,254 202,270 Z', '~near'); pen.circle(160, 82, 13, 'near'); var hub = pen.circle(160, 82, 9.5, '~lamp');
      var beam = pen.into(function () { pen.path('M-108,-3 C-60,-13 60,-13 108,-3 L108,5 C60,2 -60,2 -108,5 Z', 'near'); }), fact = pen.pool(160, 82, 60, 60);
      function pan(light) {
        return pen.into(function (g) {
          pen.line('M0,0 L-40,84 M0,0 L40,84', 'hand-line', 2.2); g._s = [];
          g._s.push(pen.into(function () { if (light) { pen.circle(0, 0, 40, '~light'); pen.circle(0, 0, 18, '~lamp'); } else pen.path('M-24,17 C-32,4 -22,-20 -4,-20 C16,-22 30,-6 24,17 Z', 'body'); }));
          [-1, 1].forEach(function (m) { g._s.push(light ? pen.circle(m * 27, 0, 9.5, '~lamp') : pen.path('M' + (m * 27 - 9) + ',9 C' + (m * 27 - 13) + ',-2 ' + (m * 27 - 4) + ',-9 ' + (m * 27 + 1) + ',-8 C' + (m * 27 + 10) + ',-8 ' + (m * 27 + 12) + ',4 ' + (m * 27 + 8) + ',9 Z', 'hand-line')); });
          pen.path('M-48,83 L48,83 C44,102 24,108 0,108 C-24,108 -44,102 -48,83 Z', 'near');
        });
      }
      var L = pan(false), R = pan(true);
      return function (s) {
        var p = s.p, a = -(p.tilt * 13 + wave(s.t, 9) * 0.7), rad = a * Math.PI / 180, dx = Math.cos(rad) * 106, dy = Math.sin(rad) * 106;
        put(beam, 160, 82, 1, a); put(L, 160 - dx, 84 - dy, 1); put(R, 160 + dx, 84 + dy, 1);
        function fill(g, n, big) { g._s.forEach(function (o, i) { var k = seg(n - i, 0, 1); put(o, 0, (i ? 74 : 65) - (1 - k) * 26 + (i ? 0 : (1 - big) * 16), i ? 1 : big); op(o, k); }); }
        fill(L, p.l, p.big); fill(R, p.r, 1); op(fact, p.fact); op(hub, 0.4 + 0.6 * p.fact + p.warm * 0.4); op(halo, p.warm * 0.7); op(pool, 0.2 + 0.6 * p.warm);
      };
    }
  };

  // The thought fills everything, then sits in a frame, then in a frame inside a room.
  SCENES['defusion'] = {
    base: { z: 1, f1: 0, f2: 0, f3: 0, warm: 0 },
    steps: [{}, { p: { z: 0.66, f1: 1, warm: 0.25 }, dur: 5 }, { p: { z: 0.6, f1: 1, warm: 0.4 } }, { p: { z: 0.42, f1: 1, f2: 1, warm: 0.65 }, dur: 5 }, { p: { z: 0.27, f1: 1, f2: 1, f3: 1, warm: 1 }, dur: 6 }],
    draw: function (pen) {
      var halo = pen.pool(160, 150, 200, 190), frames = [], i;
      for (i = 0; i < 3; i++) frames.push(pen.into(function (g) { g._o = pen.node('path', { d: 'M0,0' }); pen.paint(g._o, ['far', 'floor', 'floor'][i]); g._l = pen.line('M0,0', ['mark', 'hand-line', 'near'][i], 5); }));
      frames.reverse().forEach(function (f) { pen.svg.appendChild(f); }); frames.reverse();
      var blot = pen.into(function () { pen.path('M-104,-34 C-118,-92 -62,-124 -18,-108 C28,-136 98,-108 104,-52 C138,-16 122,62 72,78 C44,122 -34,118 -58,88 C-116,86 -138,16 -104,-34 Z', '~near'); pen.line('M-58,-40 C-44,-54 -32,-26 -18,-40 C-4,-54 8,-26 22,-40 C36,-52 46,-30 58,-40 M-64,0 C-50,-14 -38,14 -24,0 C-10,-14 2,14 16,0 C30,-12 40,10 62,0 M-46,40 C-32,26 -20,54 -6,40 C8,28 18,50 34,40', 'paper-shade', 6); });
      function rr(h, r) { var a = n1(160 - h), b = n1(160 + h); return 'M' + n1(160 - h + r) + ',' + a + ' H' + n1(160 + h - r) + ' Q' + b + ',' + a + ' ' + b + ',' + n1(160 - h + r) + ' V' + n1(160 + h - r) + ' Q' + b + ',' + b + ' ' + n1(160 + h - r) + ',' + b + ' H' + n1(160 - h + r) + ' Q' + a + ',' + b + ' ' + a + ',' + n1(160 + h - r) + ' V' + n1(160 - h + r) + ' Q' + a + ',' + a + ' ' + n1(160 - h + r) + ',' + a + ' Z'; }
      return function (s) {
        var p = s.p, z = p.z * (1 + 0.012 * wave(s.t, 11)); put(blot, 160, 160, z * 1.22, wave(s.t, 17) * 1.5);
        frames.forEach(function (f, i) { var h = p.z * [150, 226, 392][i] + [18, 14, 26][i], d = rr(h, 24 + i * 6), k = p['f' + (i + 1)]; f._o.setAttribute('d', d); f._l.setAttribute('d', d); op(f, k); });
        op(halo, p.warm * 0.8);
      };
    }
  };

  // A path that forks: one way has a first step, the other opens onto quiet water.
  SCENES['worry-vs-problem'] = {
    base: { x: 160, y: 276, fork: 0, step: 0, lake: 0, boat: 0 },
    steps: [{}, { p: { y: 206, fork: 1 }, dur: 4 }, { p: { x: 112, y: 160, step: 1 }, dur: 6 }, { p: { x: 226, y: 142, lake: 1 }, dur: 7 }, { p: { x: 240, y: 118, lake: 1, boat: 1 }, dur: 6 }],
    draw: function (pen) {
      pen.path('M-10,96 C40,70 96,72 140,92 C190,66 260,60 340,88 L340,340 L-10,340 Z', 'far');
      pen.path('M-10,126 C80,112 240,112 340,126 L340,340 L-10,340 Z', 'floor');
      var lake = pen.into(function () { pen.oval(246, 124, 86, 21, 'water'); }), rings = ringSet(pen, 3, 244, 124, 0.24, 'cold');
      pen.path('M96,340 C112,280 128,246 134,220 C132,196 104,170 72,142 L92,138 C122,156 146,172 162,186 C176,172 194,158 214,144 L238,148 C214,168 192,196 190,220 C194,246 212,280 232,340 Z', 'mid');
      pen.line('M161,150 V128', 'near', 5); pen.path('M161,136 C140,136 138,112 148,102 C150,84 172,84 174,102 C184,112 182,136 161,136 Z', 'body');
      var glowL = pen.pool(118, 170, 62, 44), glowR = pen.pool(202, 170, 62, 44);
      var stairLight = pen.pool(84, 122, 84, 66), stair = pen.into(function () {
        [[0, 64, 'body'], [1, 83, 'near'], [2, 102, 'body'], [3, 121, 'near']].forEach(function (q) { pen.box(6 + q[0] * 26, q[1], 27, 142 - q[1], 4, q[2]); });
      }), first = pen.box(84, 121, 27, 21, 4, '~lamp');
      var boat = pen.path('M-24,8 C-14,12 14,12 24,8 C20,22 12,25 0,25 C-12,25 -20,22 -24,8 Z', 'near'), light = pen.into(function () { pen.circle(0, 0, 46, '~light'); pen.circle(0, 0, 14, '~lamp'); });
      return function (s) {
        var p = s.p, bob = wave(s.t, 9) * 2 * p.boat; op(stair, 0.55 + 0.45 * p.step); op(first, p.step); op(stairLight, p.step * 0.9); op(lake, 0.5 + 0.5 * p.lake);
        rings(s.t, 10, 24, 80, p.boat * 0.8 + p.lake * 0.25); op(glowL, p.fork); op(glowR, p.fork);
        put(light, p.x, p.y + bob, lerp(1.25, 0.9, seg(276 - p.y, 0, 150))); put(boat, p.x, p.y + 4 + bob); op(boat, p.boat);
      };
    }
  };

  // Shoes, then the door, then a quiet road that passes at walking pace.
  SCENES['ten-minute-walk'] = {
    base: { shoes: 0, door: 0, road: 0, go: 0, end: 0, on: 0 },
    steps: [{ p: { shoes: 1 } }, { p: { door: 1 }, dur: 4 }, { p: { road: 1, go: 1 }, dur: 4 }, { p: { road: 1, go: 0.7, on: 1 }, dur: 5 }, { p: { road: 1, go: 0, end: 1, on: 1 }, dur: 7 }],
    draw: function (pen) {
      var at = 0, i, far, trees = [], hills, lamp;
      var road = pen.into(function () {
        moon(pen, 58, 66, 19); hills = pen.path('M-200,226 C-120,160 -60,170 0,206 C60,160 130,166 190,204 C250,164 330,168 400,206 C460,160 530,166 590,204 L590,250 L-200,250 Z', 'far');
        for (i = 0; i < 6; i++) trees.push(pen.into(function () { pen.line('M0,0 V-52', 'near', 6); var h = [104, 78, 122, 92, 112, 84][i], w = [25, 28, 22, 30, 24, 26][i]; pen.path('M0,' + -h * 1.18 + ' C' + w * 1.1 + ',' + -h + ' ' + w * 1.2 + ',-34 0,-30 C' + -w * 1.2 + ',-34 ' + -w * 1.1 + ',' + -h + ' 0,' + -h * 1.18 + ' Z', i % 2 ? 'mid' : 'body'); }));
        pen.box(-20, 236, 360, 110, 0, 'mid'); pen.box(-20, 236, 360, 5, 0, 'near').style.opacity = 0.5;
        lamp = pen.into(function () { pen.pool(0, 34, 130, 24); pen.circle(0, -124, 60, '~light'); pen.line('M0,34 V-104', 'near', 7); pen.box(-14, -138, 28, 34, 10, '~lamp'); pen.path('M-20,-138 L20,-138 L10,-150 L-10,-150 Z', 'near'); });
      });
      var carry = pen.into(function () { pen.pool(0, 62, 92, 16); pen.circle(0, 0, 58, '~light'); pen.line('M0,-34 V-22', 'near', 2.4); put(lantern(pen, 17, 19), 0, -22); });
      var door = pen.into(function () {
        pen.floor(262); pen.pool(178, 170, 130, 130); pen.box(94, 44, 134, 220, 14, 'near'); pen.box(106, 56, 110, 208, 6, '~dusk'); pen.circle(186, 98, 13, '~lamp'); pen.path('M106,196 C136,170 180,172 216,190 L216,264 L106,264 Z', 'body'); pen.path('M136,264 C138,240 176,226 158,204 C154,198 158,191 164,186 L170,186 C166,192 166,196 172,202 C196,224 184,240 196,264 Z', 'paper-shade');
        pen.path('M106,56 L62,70 L62,284 L106,264 Z', 'body'); pen.circle(72, 176, 4.6, 'lamp'); pen.path('M106,264 L216,264 L262,330 L92,330 Z', 'light').style.opacity = 0.2;
      });
      function shoe(paint) { return pen.into(function () { pen.path('M-58,-50 C-46,-56 -30,-56 -20,-50 C-12,-34 6,-24 30,-20 C52,-16 62,-8 62,6 L-60,6 C-64,-14 -62,-36 -58,-50 Z', paint); pen.path('M-61,4 L63,4 C65,14 62,18 54,18 L-54,18 C-62,18 -63,12 -61,4 Z', 'paper'); pen.line('M-14,-38 L-2,-46 M-2,-31 L10,-40 M12,-25 L22,-34', 'paper', 3.6); pen.path('M-58,-50 C-46,-56 -30,-56 -20,-50 L-24,-42 C-34,-47 -46,-47 -56,-42 Z', 'deep'); }); }
      var shoes = pen.into(function () { pen.floor(216); pen.pool(160, 214, 160, 60); pen.box(48, 212, 224, 26, 13, 'mid'); put(shoe('body'), 190, 196, 1.05); put(shoe('near'), 136, 212, 1.18); });
      return function (s) {
        var p = s.p; at += s.dt * 17 * p.go;
        op(shoes, seg(p.shoes, 0.35, 1)); op(door, seg(p.door, 0.35, 1)); op(road, seg(p.road, 0.3, 1)); op(carry, seg(p.road, 0.3, 1));
        hills.setAttribute('transform', 'translate(' + n1(-((at * 0.12) % 390)) + ' 0)');
        trees.forEach(function (g, i) { var x = (((i * 92 + 14 - at - p.on * 46) % 552) + 552) % 552 - 90; put(g, x, 238); op(g, 0.95); });
        put(carry, 124, 206 - Math.abs(wave(at / 17, 4.4)) * 3); put(lamp, 240 + (1 - p.end) * 160, 236); op(lamp, p.end);
      };
    }
  };

  // A large plant shrinks to a seed. The seed is small enough to start, and then it grows.
  SCENES['behavioural-activation'] = {
    base: { ghost: 0, big: 1, seed: 0, grow: 0, sun: 0 },
    steps: [{ p: { ghost: 1 } }, { p: { ghost: 0.7, big: 0.14, seed: 0.5 }, dur: 6 }, { p: { ghost: 0, big: 0.14, seed: 1 } }, { p: { big: 0.14, seed: 1, sun: 1 }, dur: 5 }, { p: { big: 0.14, seed: 0.3, grow: 1, sun: 1 }, dur: 9 }],
    draw: function (pen) {
      pen.floor(280); var halo = pen.pool(160, 180, 160, 130), pool = pen.pool(160, 286, 120, 16), sun = pen.into(function () { pen.circle(0, 0, 60, '~light'); pen.circle(0, 0, 21, '~lamp'); });
      var leaf = 'M0,0 C-20,-16 -20,-46 0,-66 C20,-46 20,-16 0,0 Z';
      var big = pen.into(function () { pen.line('M0,0 C-4,-60 4,-110 0,-168', 'near', 6); [[0, -164, 0, 1], [-1, -118, -58, 1], [1, -118, 58, 1], [-2, -76, -72, 1.05], [0, -76, 72, 1.05], [-1, -34, -82, 0.8], [0, -34, 82, 0.8]].forEach(function (l) { put(pen.path(leaf, 'body'), l[0], l[1], l[3], l[2]); }); });
      var stem = drawable(pen.line('M160,216 C158,190 164,166 160,132', 'hand-line', 5.5)), leaves = [[160, 166, -58], [161, 156, 58], [160, 134, -8]].map(function (q) { var g = pen.into(function () { pen.path(leaf, '~lamp'); pen.line('M0,-6 V-46', 'lamp-deep', 1.8); }); g._q = q; return g; });
      var seed = pen.into(function () { pen.circle(0, 0, 40, '~light'); pen.oval(0, 0, 13, 8.5, '~lamp').setAttribute('transform', 'rotate(-24)'); pen.line('M-6,1 C-2,-3 3,-4 7,-4', 'lamp-deep', 1.8); });
      pen.path('M108,218 L212,218 L198,274 Q196,282 186,282 L134,282 Q124,282 122,274 Z', '~near'); pen.box(100, 206, 120, 20, 9, 'near'); pen.box(110, 206, 100, 6, 3, 'body');
      return function (s) {
        var p = s.p; put(big, 160, lerp(212, 206, 1 - p.big), lerp(0.1, 0.94, p.big), wave(s.t, 13) * 1.2); op(big, p.ghost * 0.85);
        put(seed, 160, lerp(198, 214, p.grow), lerp(0.7, 1.15, p.seed)); op(seed, p.seed); reveal(stem, p.grow * 1.4);
        leaves.forEach(function (g, i) { var k = seg(p.grow, 0.42 + i * 0.14, 0.74 + i * 0.13); put(g, g._q[0], g._q[1], 0.05 + 0.78 * k, g._q[2] + wave(s.t, 11, i * 0.2) * 2); op(g, k); });
        put(sun, lerp(34, 70, p.sun), lerp(130, 74, p.sun)); op(sun, p.sun); op(halo, 0.15 + p.sun * 0.35); op(pool, 0.2 + p.sun * 0.5);
      };
    }
  };

  // A lantern behind a folding screen. It was sliding out of sight; it comes the other way instead.
  SCENES['opposite-action'] = {
    base: { x: 160, way: 0, open: 0, warm: 0.2 },
    steps: [{ p: { x: 126 }, dur: 6 }, { p: { x: 132, warm: 0.35 } }, { p: { x: 132, way: 1, warm: 0.35 }, dur: 4 }, { p: { x: 198, warm: 0.65 }, dur: 6 }, { p: { x: 222, open: 1, warm: 1 }, dur: 7 }],
    draw: function (pen) {
      pen.floor(256); var halo = pen.pool(0, 0, 160, 150), pool = pen.pool(0, 0, 96, 16), way = drawable(pen.line('M136,286 H262 M262,286 l-15,-9 M262,286 l-15,9', 'mark', 4));
      var lan = pen.into(function () { pen.line('M0,-150 V0', 'near', 2.4); put(lantern(pen, 44, 52), 0, 0); }), panels = [], i;
      for (i = 0; i < 3; i++) panels.push([pen.path('M0,0', i === 1 ? 'body' : 'near'), pen.path('M0,0', i === 1 ? 'mid' : 'body')]);
      return function (s) {
        var p = s.p, w = lerp(48, 25, p.open), x0 = 10; put(lan, p.x, 118, 1, wave(s.t, 11) * 1.4); put(halo, p.x, 170); op(halo, 0.25 + 0.6 * p.warm); put(pool, p.x, 262); op(pool, 0.35 + 0.6 * p.warm);
        panels.forEach(function (q, i) {
          var a = x0 + i * w, b = a + w, ya = i % 2 ? 72 : 60, yb = i % 2 ? 60 : 72, za = i % 2 ? 268 : 280, zb = i % 2 ? 280 : 268;
          q[0].setAttribute('d', 'M' + n1(a) + ',' + ya + ' L' + n1(b) + ',' + yb + ' L' + n1(b) + ',' + zb + ' L' + n1(a) + ',' + za + ' Z');
          var m = w * 0.16; q[1].setAttribute('d', 'M' + n1(a + m) + ',' + (ya + 14) + ' L' + n1(b - m) + ',' + (yb + 14) + ' L' + n1(b - m) + ',' + (zb - 18) + ' L' + n1(a + m) + ',' + (za - 18) + ' Z');
        });
        reveal(way, p.way); op(way, p.way * 0.9);
      };
    }
  };

  // Two houses across a valley at night. A small light goes over, and a window answers.
  SCENES['reach-out'] = {
    base: { mine: 0.6, pick: 0, note: 0, fly: 0, theirs: 0, arc: 0 },
    steps: [{ p: { mine: 0.7, pick: 1 }, dur: 4 }, { p: { mine: 1 } }, { p: { mine: 1, note: 1 } }, { p: { mine: 1, note: 1, fly: 1, arc: 1 }, dur: 9 }, { p: { mine: 1, theirs: 1, fly: 1, arc: 0.6 }, dur: 5 }],
    draw: function (pen) {
      [[60, 48], [122, 28], [196, 58], [262, 34], [292, 84]].forEach(function (q) { pen.circle(q[0], q[1], 1.8, 'hand-line'); });
      pen.path('M-10,250 C70,190 110,236 160,250 C210,226 250,170 340,190 L340,340 L-10,340 Z', 'far');
      function house(paint) { return pen.into(function (g) { pen.pool(0, -36, 84, 74).style.opacity = 0; g._h = g.lastChild; pen.path('M-46,0 L-46,-52 L0,-88 L46,-52 L46,0 Z', paint); pen.path('M-56,-48 L0,-94 L56,-48 L50,-42 L0,-82 L-50,-42 Z', 'near'); pen.box(-17, -48, 34, 36, 7, 'deep'); g._w = pen.box(-17, -48, 34, 36, 7, '~lamp'); pen.line('M0,-48 V-12 M-17,-30 H17', paint, 3.4); }); }
      var A = house('body'), B = house('body'); put(A, 74, 262, 1.12); put(B, 256, 212, 0.82);
      pen.path('M-10,268 C60,240 110,262 170,280 C230,290 290,270 340,276 L340,340 L-10,340 Z', 'floor');
      var arc = drawable(pen.line('M74,220 C104,96 206,82 256,186', 'mark', 2.6)), note = pen.into(function () { pen.circle(0, 0, 40, '~light'); pen.path('M-17,-12 L17,-12 L17,12 L-17,12 Z', 'paper'); pen.line('M-17,-12 L0,3 L17,-12', 'paper-shade', 2.6); });
      return function (s) {
        var p = s.p, k = ease(p.fly), u = 1 - k, x = u * u * u * 74 + 3 * u * u * k * 104 + 3 * u * k * k * 206 + k * k * k * 256, y = u * u * u * 220 + 3 * u * u * k * 96 + 3 * u * k * k * 82 + k * k * k * 186;
        op(A._w, p.mine); op(A._h, p.mine * 0.9); op(B._w, p.theirs); op(B._h, Math.max(p.theirs, p.pick * 0.7)); arc.setAttribute('stroke-dasharray', n1(100 * k) + ' 200'); op(arc, k > 0.01 ? p.arc * 0.55 : 0);
        put(note, x, y - 4 + wave(s.t, 8) * 1.6, lerp(0.6, 1, seg(p.note, 0, 1)) * lerp(1, 0.62, seg(k, 0.55, 1))); op(note, p.note * (1 - seg(p.theirs, 0, 0.6)));
      };
    }
  };

  // A long table under three lamps. Your cup is one of several.
  SCENES['sit-near-people'] = {
    base: { place: 0.5, book: 0, others: 0.2, mine: 0, steam: 0.3 },
    steps: [{ p: { place: 1, others: 0.55 } }, { p: { place: 0.8, book: 1, mine: 1, others: 0.3 } }, { p: { place: 0.8, book: 0.7, mine: 1, others: 0.9 } }, { p: { place: 0.8, book: 0.7, mine: 0.9, others: 0.9, steam: 1 } }, { p: { place: 1, book: 0.7, mine: 1, others: 1, steam: 0.7 } }],
    draw: function (pen) {
      var lamps = [], i;
      [52, 160, 268].forEach(function (x, i) { lamps.push(pen.into(function (g) { g._b = pen.path('M' + (x - 26) + ',92 L' + (x + 26) + ',92 L' + (x + 66) + ',214 L' + (x - 66) + ',214 Z', '~beam'); pen.line('M' + x + ',-10 V62', 'near', 2.6); pen.path('M' + (x - 28) + ',92 C' + (x - 26) + ',70 ' + (x - 12) + ',60 ' + x + ',60 C' + (x + 12) + ',60 ' + (x + 26) + ',70 ' + (x + 28) + ',92 Z', 'near'); pen.oval(x, 92, 28, 5, 'body'); g._l = pen.oval(x, 92, 25, 4.4, 'lamp'); })); });
      [58, 262].forEach(function (x) { pen.line('M' + (x - 24) + ',300 V148 M' + (x + 24) + ',300 V148', 'body', 7); pen.box(x - 32, 142, 64, 46, 14, 'body'); });
      pen.line('M52,232 V330 M268,232 V330', 'near', 11); pen.box(-14, 214, 348, 20, 8, '~near'); pen.box(-14, 212, 348, 6, 3, 'near');
      var cups = [[34, 0.62], [84, 0.7], [226, 0.68], [284, 0.62]].map(function (q) { return pen.into(function (g) { put(cup(pen, 'body'), q[0], 212, q[1]); g._l = pen.into(function () { put(cup(pen, 'paper-shade'), q[0], 212, q[1]); }); g._q = q; g._s = pen.line('M0,0', 'paper', 2.8); }); });
      var mine = pen.into(function (g) { put(cup(pen, '~near'), 160, 212, 0.84); g._l = pen.into(function () { put(cup(pen, '~lamp'), 160, 212, 0.84); }); g._q = [160, 0.84]; g._s = pen.line('M0,0', 'paper', 3.2); });
      var book = pen.into(function () { pen.box(103, 199, 37, 13, 3.5, 'lamp-deep'); pen.box(107, 202.5, 33, 6, 1, 'paper'); });
      return function (s) {
        var p = s.p; lamps.forEach(function (g, i) { op(g._l, p.place); op(g._b, p.place * (i === 1 ? 0.7 : 0.45)); });
        cups.concat([mine]).forEach(function (g, i) { var me = i === 4, x = g._q[0], z = g._q[1], y = 212 - 52 * z, w = wave(s.t, 9, i * 0.21) * 4; op(g._l, me ? p.mine : p.others * 0.75); g._s.setAttribute('d', 'M' + x + ',' + n1(y) + ' C' + n1(x + 6 + w) + ',' + n1(y - 9) + ' ' + n1(x - 6 + w) + ',' + n1(y - 17) + ' ' + n1(x + w) + ',' + n1(y - 27)); op(g._s, p.steam * (me ? p.mine : p.others) * 0.55); });
        op(book, p.book);
      };
    }
  };

  // A compass. Three directions matter; the needle turns to the one that has had least.
  SCENES['values-check'] = {
    base: { a: 0, b: 0, c: 0, fa: 0, fb: 0, fc: 0, turn: 0},
    steps: [{ p: { a: 1, b: 1, c: 1, turn: 8 }, dur: 4 }, { p: { a: 1, b: 1, c: 1, fa: 0.85, fb: 0.6, fc: 0.18, turn: 8 }, dur: 6 }, { p: { a: 0.35, b: 0.35, c: 1, fa: 0.85, fb: 0.6, fc: 0.18, turn: 236 }, dur: 9 }, { p: { a: 0.35, b: 0.35, c: 1, fa: 0.85, fb: 0.6, fc: 0.34, turn: 236 }, dur: 5 }, { p: { a: 0.7, b: 0.7, c: 1, fa: 0.85, fb: 0.6, fc: 0.42, turn: 236 } }],
    draw: function (pen) {
      var halo = pen.pool(160, 160, 176, 176), i, dirs = [], A = [8, 122, 236]; pen.circle(160, 160, 128, 'near'); pen.circle(160, 160, 114, 'far');
      for (i = 0; i < 24; i++) turn(pen.line('M160,' + (i % 6 ? 57 : 60) + ' v' + (i % 6 ? 3 : 8), 'mid', 3), i * 15, 160, 160);
      A.forEach(function (a) { dirs.push(pen.into(function (g) {
        pen.line('M116,73.5 A97 97 0 0 1 204,73.5', 'mid', 13); g._f = pen.line('M116,73.5 A97 97 0 0 1 204,73.5', 'mark', 13); g._f.setAttribute('pathLength', 100);
        pen.circle(160, 32, 22, '~light'); g._d = pen.circle(160, 40, 6.5, 'lamp-core'); turn(g, a, 160, 160); })); });
      var needle = pen.into(function () { pen.path('M0,-74 C7,-42 13,-14 13,0 L-13,0 C-13,-14 -7,-42 0,-74 Z', '~lamp'); pen.path('M0,74 C7,42 13,14 13,0 L-13,0 C-13,14 -7,42 0,74 Z', 'body'); pen.circle(0, 0, 9, 'near'); pen.circle(0, 0, 3.6, 'far'); });
      return function (s) {
        var p = s.p; [p.a, p.b, p.c].forEach(function (v, i) { op(dirs[i], 0.3 + 0.7 * v); op(dirs[i]._d, v); var f = [p.fa, p.fb, p.fc][i]; dirs[i]._f.setAttribute('stroke-dasharray', n1(f * 100) + ' 200'); op(dirs[i]._f, f > 0.01 ? 1 : 0); });
        put(needle, 160, 160, 1, p.turn + wave(s.t, 10) * 2.2); op(halo, 0.3);
      };
    }
  };

  // A swell on dark water. It rises, it is watched, it passes. The lantern stays afloat.
  SCENES['urge-surfing'] = {
    base: { h: 10, w: 90, warm: 0.4 },
    steps: [{ p: { h: 26, w: 60 }, dur: 5 }, { p: { h: 48, w: 74, warm: 0.6 }, dur: 6 }, { p: { h: 72, w: 108, warm: 0.6 }, dur: 7 }, { p: { h: 88, w: 116, warm: 0.8 }, dur: 7 }, { p: { h: 14, w: 170, warm: 1 }, dur: 14 }],
    draw: function (pen) {
      var back = pen.path('M0,0', 'far'), halo = pen.pool(0, 0, 130, 120);
      var boat = pen.into(function () { put(lantern(pen, 20, 23), 0, -55); pen.path('M-42,-10 C-20,-4 20,-4 42,-10 C36,12 22,18 0,18 C-22,18 -36,12 -42,-10 Z', 'near'); });
      var front = pen.path('M0,0', '~near'), crest = pen.line('M0,0', 'cold', 3), low = pen.path('M0,0', 'mid');
      function sea(base, h, w, t, k, amp) { var d = '', x; for (x = -10; x <= 330; x += 10) d += (x < 0 ? 'M' : 'L') + x + ',' + n1(base - h * Math.exp(-Math.pow((x - 160 - k) / w, 2)) - amp * Math.sin(x / 34 - t * 0.7 + k)); return d; }
      return function (s) {
        var p = s.p, drift = wave(s.t, 17) * 12, a = 5, f = sea(228, p.h, p.w, s.t, drift, a), x = 160, y = 228 - p.h * Math.exp(-Math.pow((x - 160 - drift) / p.w, 2)) - a * Math.sin(x / 34 - s.t * 0.7 + drift);
        var y2 = 228 - p.h * Math.exp(-Math.pow((x + 10 - 160 - drift) / p.w, 2)) - a * Math.sin((x + 10) / 34 - s.t * 0.7 + drift);
        front.setAttribute('d', f + ' L330,340 L-10,340 Z'); crest.setAttribute('d', f); op(crest, 0.35); back.setAttribute('d', sea(206, p.h * 0.55, p.w * 1.3, s.t * 0.7, -drift - 40, 5) + ' L330,340 L-10,340 Z');
        low.setAttribute('d', sea(276, p.h * 0.3, p.w * 1.4, s.t * 1.1, drift + 50, 6) + ' L330,340 L-10,340 Z');
        put(boat, x, y - 4, 1, Math.atan2(y2 - y, 10) * 40); put(halo, x, y - 40); op(halo, 0.3 + 0.6 * p.warm);
      };
    }
  };

  /* ── Engine ────────────────────────────────────────────────────────────── */
  var KINDS = { 'in': 1, hold: 1, out: 1, empty: 1, sip: 1, rest: 1 };
  // Accepts the app's own labels ("Long breath out through your mouth") as well as the short names.
  function phaseKind(name) {
    var s = String(name || '').toLowerCase();
    if (KINDS[s]) return s;
    if (/empty/.test(s)) return 'empty';
    if (/hold|pause|wait/.test(s)) return 'hold';
    if (/sip|sniff|top/.test(s)) return 'sip';
    if (/\bout\b|exhale/.test(s)) return 'out';
    if (/\bin\b|inhale/.test(s)) return 'in';
    return 'hold';
  }
  function has(id) { return id !== 'lantern' && SCENES.hasOwnProperty(id); }
  function wantsStill(opts) {
    if (typeof opts.reducedMotion === 'boolean') return opts.reducedMotion;
    return document.documentElement.getAttribute('data-motion') === 'still' ||
      !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function mount(host, id, opts) {
    opts = opts || {};
    var def = SCENES[has(id) ? id : 'lantern'], still = wantsStill(opts);
    var pace = clamp(typeof opts.pace === 'number' && opts.pace > 0 ? opts.pace : 1, 0.5, 4);
    var root = document.createElement('div'), svg = document.createElementNS(NS, 'svg'), pen = new Pen(svg, 'ts' + (++uid) + '-');
    root.className = 'ts-scene'; root.setAttribute('aria-hidden', 'true'); root.setAttribute('data-scene', has(id) ? id : 'lantern');
    svg.setAttribute('viewBox', '0 0 320 320'); svg.setAttribute('focusable', 'false');
    root.appendChild(svg); defs(pen); pen.box(0, 0, 320, 320, 0, '~wall');
    var draw = def.draw(pen);
    host.appendChild(root);

    var dead = false, paused = false, frame = 0, last = 0, clock = 0, everShown = false, waited = 0;
    var step = 0, now = {}, from = {}, to = {}, moveAt = 0, moveFor = 1, flat = false, next = null;
    var kind = 'rest', q = 1, breath = 0.35, breathFrom = 0.35, breathTo = 0.35, phaseAt = 0, phaseFor = 1, auto = null, autoAt = 0, led = false;
    var two = (def.cycle || []).some(function (c) { return c[0] === 'sip'; });
    copy(def.base, now); copy(def.base, from); copy(def.base, to);

    function copy(a, b) { for (var k in a) if (a.hasOwnProperty(k)) b[k] = a[k]; return b; }
    // `clock` is real seconds with pauses taken out. Slow-clock time is clock / pace.
    function moveTo(target, secs, isFlat) {
      copy(now, from); copy(def.base, to); copy(target || {}, to);
      moveAt = clock; moveFor = secs * pace; flat = !!isFlat;
      if (still || paused) { copy(to, now); moveFor = 0; }
    }
    function level(k) { return k === 'in' ? (two ? 0.8 : 1) : k === 'sip' ? 1 : k === 'out' || k === 'empty' ? 0 : k === 'rest' ? 0.35 : breath; }
    function startPhase(k, secs) {
      kind = k; breathFrom = breath; breathTo = level(k); phaseAt = clock; phaseFor = Math.max(0.05, secs); q = 0;
      if (still) { breath = breathTo = k === 'hold' ? 1 : level(k); q = 1; }
    }
    function autoPhase() { var c = auto[autoAt % auto.length]; startPhase(c[0], c[1] * pace); }

    function advance(dt) {
      var k;
      clock += dt;
      if (moveFor > 0) {
        k = clamp((clock - moveAt) / moveFor, 0, 1); if (!flat) k = ease(k);
        for (var n in to) if (to.hasOwnProperty(n)) now[n] = lerp(from[n], to[n], k);
        if (k >= 1) moveFor = 0;
      }
      if (next && clock - next.at >= next.after * pace) { k = next; next = null; moveTo(k.p, k.dur || STEP_SECS); }
      q = clamp((clock - phaseAt) / phaseFor, 0, 1);
      breath = lerp(breathFrom, breathTo, ease(q));
      if (q >= 1 && auto) { autoAt++; autoPhase(); }
    }
    function paint(dt) { draw({ p: now, t: still ? 0 : clock / pace, dt: dt / pace, b: breath, kind: kind, q: q, still: still }); }

    function tick(stamp) {
      frame = 0;
      if (dead || paused || still) return;
      // The app often empties a panel without telling us. Off the page means stop.
      if (root.isConnected) everShown = true; else if (everShown || waited++ > 600) return;
      if (stamp - last >= FRAME_MS) {
        var dt = last ? (stamp - last) / 1000 : 0;
        last = stamp; advance(Math.min(dt, 60)); paint(Math.min(dt, 0.1));
      }
      frame = global.requestAnimationFrame(tick);
    }
    function wake() {
      if (dead) return;
      if (still || paused) { paint(0); return; }
      waited = 0;
      if (!frame) { last = 0; frame = global.requestAnimationFrame(tick); }
    }

    function setStep(i) {
      if (dead) return;
      i = clamp(Math.floor(Number(i) || 0), 0, def.steps.length - 1);
      var st = def.steps[i]; step = i; led = false;
      moveTo(st.p, st.dur || STEP_SECS, st.flat);
      next = st.then && !still ? { p: st.then.p, after: st.then.after, dur: st.then.dur, at: clock } : null;
      if (st.ph) { // show this one part of the breath, then stay there
        auto = null;
        if (st.ph === 'in') breath = 0;
        if (st.ph === 'out') breath = 1;
        if (st.ph === 'hold') breath = 1;
        if (st.ph === 'sip') breath = 0.8;
        if (st.ph === 'empty') breath = 0;
        var secs = 4; (def.cycle || BREATH).forEach(function (c) { if (c[0] === st.ph) secs = c[1]; });
        startPhase(st.ph, secs * pace);
        if (still && st.stillAt) breath = st.stillAt;
        if (!def.cycle) { auto = [[st.ph, secs]].concat(st.ph === 'out' ? [['empty', 1.5], ['in', 4.5]] : [['out', 6.5], ['empty', 1.5]]); autoAt = 0; }
      } else {
        auto = def.cycle || BREATH; autoAt = 0;
        if (still) { auto = null; kind = 'rest'; q = 1; breath = st.stillAt || 0.62; } else autoPhase();
      }
      root.setAttribute('data-step', i); wake();
    }
    function setPhase(name, seconds) {
      if (dead) return;
      auto = null; next = null;
      if (!led) { led = true; moveTo(def.steps[def.run || 0].p, STEP_SECS); }
      startPhase(phaseKind(name), typeof seconds === 'number' && seconds > 0 ? seconds : 4);
      root.setAttribute('data-phase', kind); wake();
    }
    function pause() {
      if (dead || paused) return;
      paused = true; if (frame) global.cancelAnimationFrame(frame); frame = 0;
    }
    function resume() { if (dead || !paused) return; paused = false; wake(); }
    function destroy() {
      if (dead) return;
      dead = true; if (frame) global.cancelAnimationFrame(frame); frame = 0; auto = next = draw = null;
      if (root.parentNode) root.parentNode.removeChild(root);
    }

    // The first picture is already in place; it does not animate in from nothing.
    copy(def.base, now); copy(def.steps[0].p || {}, now);
    setStep(0); paint(0);
    return { setStep: setStep, setPhase: setPhase, pause: pause, resume: resume, destroy: destroy };
  }

  var ids = Object.keys(SCENES).filter(has);
  global.TechniqueScene = { mount: mount, has: has, ids: ids, stepCount: function (id) { return has(id) ? SCENES[id].steps.length : 1; } };
}(window));

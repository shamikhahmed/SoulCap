/* SoulCap feelings wheel: eight broad feelings, then closer words.
 *
 *   var wheel = FeelingsWheel.mount(element, {
 *     value: { core: 'Joy', word: 'hopeful' },          // or a word on its own, or nothing
 *     onChange: function (v) { v.core; v.word; }        // word is the broad feeling itself until a closer one is chosen
 *   });
 *   wheel.setValue('lonely'); wheel.getValue(); wheel.showList(true); wheel.destroy();
 *
 * The words come from EMOTION_WHEEL in data.js, so there is one list to look after.
 * Labels are real buttons on top of a drawn wheel. Nothing is stored and nothing is sent.
 */
(function (global) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var LABELS = {
    broad: 'Which feeling is closest?',
    closer: 'Is one of these closer?',
    broadGroup: 'Eight broad feelings',
    closerGroup: 'Closer words for {core}',
    back: 'All feelings',
    chosen: 'You chose: {word}',
    chosenCloser: 'You chose: {word} ({core})',
    asList: 'Show as a list',
    asWheel: 'Show as a wheel'
  };

  function el(tag, attrs, kids) {
    var n = document.createElement(tag), k;
    for (k in attrs || {}) if (attrs.hasOwnProperty(k)) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'onclick') n.addEventListener('click', attrs[k]);
      else n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function svg(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag), k;
    for (k in attrs) if (attrs.hasOwnProperty(k)) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function fill(text, v) { return text.replace('{core}', v.core).replace('{word}', v.word); }
  // Angles in turns, clockwise from the top.
  function point(turns, r) { var a = turns * Math.PI * 2; return [160 + Math.sin(a) * r, 160 - Math.cos(a) * r]; }
  function arc(from, to, inner, outer) {
    var a = point(from, outer), b = point(to, outer), c = point(to, inner), d = point(from, inner), big = to - from > 0.5 ? 1 : 0;
    function p(q) { return q[0].toFixed(2) + ',' + q[1].toFixed(2); }
    return 'M' + p(a) + ' A' + outer + ' ' + outer + ' 0 ' + big + ' 1 ' + p(b) + ' L' + p(c) + ' A' + inner + ' ' + inner + ' 0 ' + big + ' 0 ' + p(d) + ' Z';
  }

  function mount(host, opts) {
    opts = opts || {};
    var data = opts.feelings || global.EMOTION_WHEEL || [], say = {}, k;
    for (k in LABELS) say[k] = (opts.labels && opts.labels[k]) || LABELS[k];
    var value = null, open = -1, list = opts.view === 'list', dead = false;

    var ask = el('p', { 'class': 'fw-ask' });
    var stage = el('div', { 'class': 'fw-stage', role: 'group' });
    var rows = el('div', { 'class': 'fw-list' });
    var chosen = el('p', { 'class': 'fw-chosen', role: 'status' });
    var toggle = el('button', { type: 'button', onclick: function () { showList(!list); toggle.focus({ preventScroll: true }); } });
    var root = el('div', { 'class': 'fw' }, [ask, stage, rows, chosen, el('div', { 'class': 'fw-view' }, [toggle])]);

    function find(v) {
      var word = v && typeof v === 'object' ? (v.word || v.core) : v, core = v && typeof v === 'object' ? v.core : null, hit = null;
      if (!word) return null;
      data.forEach(function (g) {
        if (hit || (core && g.core !== core)) return;
        if (g.core === word || g.words.indexOf(word) !== -1) hit = { core: g.core, word: word };
      });
      return hit;
    }
    function indexOf(core) { for (var i = 0; i < data.length; i++) if (data[i].core === core) return i; return -1; }
    function choose(core, word) {
      value = { core: core, word: word };
      showChosen();
      if (typeof opts.onChange === 'function') opts.onChange({ core: core, word: word });
    }
    function showChosen() {
      chosen.textContent = !value ? '' : fill(value.word === value.core ? say.chosen : say.chosenCloser, value);
    }

    /* The wheel: `items` are the wedges; open is -1 for the broad feelings, or the index of the one opened. */
    // Four wide wedges are turned to sit on the diagonals, where long words have the most room.
    function drawWheel(focusOn) {
      var broad = open === -1, group = data[open], items = broad ? data.map(function (g) { return g.core; }) : group.words;
      var pic = svg('svg', { viewBox: '0 0 320 320', 'aria-hidden': 'true', focusable: 'false' }), n = items.length, outer = broad ? 154 : 140, lean = n === 4 ? 0.5 : 0, wedges = [], buttons = [];
      clear(stage); stage.classList.remove('fw-enter'); void stage.offsetWidth; stage.classList.add('fw-enter');
      stage.setAttribute('aria-label', broad ? say.broadGroup : say.closerGroup.replace('{core}', group.core));
      ask.textContent = broad ? say.broad : say.closer;
      if (!broad) data.forEach(function (g, i) { // the eight feelings stay visible as a thin outer ring
        var r = svg('path', { d: arc((i - 0.5) / data.length, (i + 0.5) / data.length, 146, 156), 'class': 'fw-ring' + (i === open ? ' is-on' : '') }, pic);
        r.style.fill = 'var(--fw-' + (i % 8) + ')';
      });
      items.forEach(function (word, i) {
        var w = svg('path', { d: arc((i - 0.5 + lean) / n, (i + 0.5 + lean) / n, 46, outer), 'class': 'fw-wedge' }, pic);
        w.style.fill = 'var(--fw-' + ((broad ? i : open) % 8) + ')';
        w.addEventListener('click', function () { buttons[i].click(); });
        wedges.push(w);
      });
      svg('circle', { cx: 160, cy: 160, r: 43, 'class': 'fw-hub' }, pic);
      if (broad) [14, 28].forEach(function (r) { svg('circle', { cx: 160, cy: 160, r: r, 'class': 'fw-rib' }, pic); });
      stage.appendChild(pic);

      function isOn(word) { return !!value && (broad ? value.core === word : value.core === group.core && value.word === word); }
      function mark() {
        items.forEach(function (word, i) {
          buttons[i].setAttribute('aria-pressed', isOn(word) ? 'true' : 'false');
          wedges[i].setAttribute('class', 'fw-wedge' + (isOn(word) ? ' is-on' : ''));
          if (isOn(word)) pic.insertBefore(wedges[i], pic.querySelector('.fw-hub')); // its outline sits above its neighbours
        });
      }
      items.forEach(function (word, i) {
        var at = point((i + lean) / n, broad ? (word.length > 9 ? 116 : 106) : lean ? 89 : 97); // where each word has the most room
        var b = el('button', { type: 'button', text: word, style: 'left:' + (at[0] / 3.2).toFixed(2) + '%;top:' + (at[1] / 3.2).toFixed(2) + '%', onclick: function () {
          if (broad) { open = i; if (!value || value.core !== word) choose(word, word); drawWheel('first'); }
          else { choose(group.core, isOn(word) ? group.core : word); mark(); }
        } });
        buttons.push(b); stage.appendChild(b);
      });
      if (!broad) {
        var back = el('button', { type: 'button', 'class': 'fw-back', style: 'left:50%;top:50%', onclick: goBack });
        var icon = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, back);
        svg('path', { d: 'M14.5 6 8.5 12l6 6' }, icon);
        back.appendChild(el('span', { text: say.back }));
        stage.appendChild(back);
      }
      mark();
      if (focusOn === 'first') { // land on the word already chosen, or the first one
        k = 0; items.forEach(function (w, i) { if (isOn(w)) k = i; });
        buttons[k].focus({ preventScroll: true });
      } else if (typeof focusOn === 'number' && buttons[focusOn]) buttons[focusOn].focus({ preventScroll: true });
    }
    function goBack() { var was = open; open = -1; drawWheel(was); }

    stage.addEventListener('keydown', function (e) {
      var all = Array.prototype.slice.call(stage.querySelectorAll('button:not(.fw-back)')), at = all.indexOf(document.activeElement), to = -1;
      if (e.key === 'Escape' && open !== -1) { e.preventDefault(); e.stopPropagation(); goBack(); return; }
      if (at === -1) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (at + 1) % all.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = (at - 1 + all.length) % all.length;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = all.length - 1;
      if (to !== -1) { e.preventDefault(); all[to].focus({ preventScroll: true }); }
    });

    /* The list: the same words and the same choice, all in view. */
    function drawList() {
      var marks = [];
      clear(rows); ask.textContent = say.broad;
      function mark() { marks.forEach(function (m) { m.b.setAttribute('aria-pressed', value && value.core === m.core && value.word === m.word ? 'true' : 'false'); }); }
      function button(core, word, cls) {
        var b = el('button', { type: 'button', text: word, onclick: function () {
          var again = value && value.core === core && value.word === word;
          choose(core, again ? core : word); open = indexOf(core); mark();
        } });
        if (cls) b.className = cls;
        marks.push({ b: b, core: core, word: word });
        return b;
      }
      data.forEach(function (g, i) {
        var box = el('div', { 'class': 'fw-group', role: 'group', 'aria-label': g.core }, [
          button(g.core, g.core, 'fw-core'),
          el('div', { 'class': 'fw-words' }, g.words.map(function (w) { return button(g.core, w); }))
        ]);
        box.style.background = 'var(--fw-' + (i % 8) + ')';
        rows.appendChild(box);
      });
      mark();
    }

    function draw() {
      stage.hidden = list; rows.hidden = !list;
      toggle.textContent = list ? say.asWheel : say.asList;
      if (list) { clear(stage); drawList(); } else { clear(rows); drawWheel(); }
      showChosen();
    }
    function showList(on) { if (dead || list === !!on) return; list = !!on; draw(); }
    function setValue(v) { if (dead) return; value = find(v); open = value ? indexOf(value.core) : -1; draw(); }
    function destroy() { if (dead) return; dead = true; if (root.parentNode) root.parentNode.removeChild(root); clear(root); }

    host.appendChild(root);
    setValue(opts.value);
    return { setValue: setValue, getValue: function () { return value ? { core: value.core, word: value.word } : null; }, showList: showList, destroy: destroy };
  }

  global.FeelingsWheel = { mount: mount };
}(window));

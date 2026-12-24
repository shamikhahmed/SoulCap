import { test, expect, Page } from '@playwright/test';

/* Technique scenes and the feelings wheel, tested on their own through
 * docs/scenes-preview.html, then connected to the app at the end. */

const LONG = 90_000;

async function open(page: Page, query = 'only=scenes&id=none') {
  await page.goto('/scenes-preview.html?' + query, { waitUntil: 'load' });
  await page.waitForFunction(() => !!(window as any).preview);
}

/** Counts every animation frame, timer and interval that is still waiting to run. */
async function countWork(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    const live = { frames: new Set<number>(), timers: new Set<any>(), fired: 0 };
    w.__live = live;
    const raf = w.requestAnimationFrame.bind(w), caf = w.cancelAnimationFrame.bind(w);
    w.requestAnimationFrame = (fn: any) => {
      const id = raf((t: number) => { live.frames.delete(id); live.fired++; fn(t); });
      live.frames.add(id);
      return id;
    };
    w.cancelAnimationFrame = (id: number) => { live.frames.delete(id); caf(id); };
    const st = w.setTimeout.bind(w), ct = w.clearTimeout.bind(w), si = w.setInterval.bind(w), ci = w.clearInterval.bind(w);
    w.setTimeout = (fn: any, ms: number, ...a: any[]) => {
      const id = st(() => { live.timers.delete(id); fn(...a); }, ms);
      live.timers.add(id);
      return id;
    };
    w.clearTimeout = (id: any) => { live.timers.delete(id); ct(id); };
    w.setInterval = (fn: any, ms: number, ...a: any[]) => { const id = si(fn, ms, ...a); live.timers.add(id); return id; };
    w.clearInterval = (id: any) => { live.timers.delete(id); ci(id); };
  });
}

/** Removes the preview's own cards and wheel, leaving an empty host. */
async function bare(page: Page) {
  await open(page);
  await page.evaluate(() => {
    const w = window as any;
    w.preview.cards().forEach((c: any) => c.end());
    w.preview.wheel().destroy();
    document.body.innerHTML = '<div id="host" style="width:280px"></div>';
  });
}

test.describe('Technique scenes', () => {
  test('every technique has its own scene with one picture per step', async ({ page }) => {
    await bare(page);
    const r = await page.evaluate(() => {
      const w = window as any, S = (0, eval)('SKILLS');
      return {
        skills: S.map((s: any) => s.id).sort(), scenes: w.TechniqueScene.ids.slice().sort(),
        steps: S.map((s: any) => [s.id, s.steps.length]), drawn: S.map((s: any) => [s.id, w.TechniqueScene.stepCount(s.id)])
      };
    });
    expect(r.skills.length).toBe(38);
    expect(r.scenes).toEqual(r.skills);
    expect(r.drawn).toEqual(r.steps);
  });

  test('every still step is a different, finished drawing', async ({ page }) => {
    test.setTimeout(LONG);
    await bare(page);
    const bad = await page.evaluate(() => {
      const w = window as any, host = document.getElementById('host')!, out: string[] = [];
      (0, eval)('SKILLS').forEach((s: any) => {
        const scene = w.TechniqueScene.mount(host, s.id, { pace: 1, reducedMotion: true }), seen: string[] = [];
        s.steps.forEach((_: string, i: number) => {
          scene.setStep(i);
          const html = host.querySelector('svg')!.innerHTML;
          if (/NaN|undefined|Infinity/.test(html)) out.push(s.id + ' ' + i + ' has a broken number');
          if (seen.indexOf(html) !== -1) out.push(s.id + ' ' + i + ' repeats an earlier step');
          seen.push(html);
        });
        scene.destroy();
      });
      return out;
    });
    expect(bad).toEqual([]);
  });

  test('every path is well formed', async ({ page }) => {
    test.setTimeout(LONG);
    const errors: string[] = [];
    // The browser reports a malformed path in the console and then draws only part of it.
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await bare(page);
    await page.evaluate(() => {
      const w = window as any, host = document.getElementById('host')!;
      (0, eval)('SKILLS').forEach((s: any) => {
        const scene = w.TechniqueScene.mount(host, s.id, { reducedMotion: true });
        s.steps.forEach((_: string, i: number) => scene.setStep(i));
        scene.destroy();
      });
    });
    await page.waitForTimeout(200);
    expect(errors).toEqual([]);
  });

  test('an unknown technique gets the quiet lantern', async ({ page }) => {
    await bare(page);
    const r = await page.evaluate(() => {
      const w = window as any, host = document.getElementById('host')!;
      return ['no-such-thing', '', undefined, 'constructor', 'lantern'].map((id) => {
        const s = w.TechniqueScene.mount(host, id, { reducedMotion: true }), root = host.querySelector('.ts-scene')!;
        s.setStep(99); s.setStep(-4); s.setPhase('in', 4);
        const got = root.getAttribute('data-scene') + ':' + (root.querySelectorAll('path').length > 3) + ':' + w.TechniqueScene.has(id);
        s.destroy();
        return got;
      });
    });
    expect(r).toEqual(Array(5).fill('lantern:true:false'));
  });

  test('reduced motion is still, and asks for no frames', async ({ page }) => {
    test.setTimeout(LONG);
    await countWork(page);
    await bare(page);
    const r = await page.evaluate(async () => {
      const w = window as any, host = document.getElementById('host')!, moved: string[] = [], before = w.__live.frames.size;
      const all = (0, eval)('SKILLS').map((s: any) => {
        const box = host.appendChild(document.createElement('div')), scene = w.TechniqueScene.mount(box, s.id, { pace: 1, reducedMotion: true });
        scene.setStep(1);
        return { id: s.id, box, scene, was: box.innerHTML };
      });
      const asked = w.__live.frames.size - before;
      await new Promise((r) => setTimeout(r, 600));
      all.forEach((a: any) => { if (a.box.innerHTML !== a.was) moved.push(a.id); a.scene.destroy(); });
      return { asked, moved };
    });
    expect(r).toEqual({ asked: 0, moved: [] });
  });

  test('the device setting for reduced motion is followed when none is given', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await countWork(page);
    await bare(page);
    expect(await page.evaluate(() => {
      const w = window as any, n = w.__live.frames.size;
      const s = w.TechniqueScene.mount(document.getElementById('host'), 'box-breathing', {});
      const asked = w.__live.frames.size - n; s.destroy(); return asked;
    })).toBe(0);
  });

  test('nothing keeps running after destroy, for every scene', async ({ page }) => {
    test.setTimeout(LONG);
    await countWork(page);
    await bare(page);
    const r = await page.evaluate(async () => {
      const w = window as any, host = document.getElementById('host')!, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      await wait(100);
      const idle = w.__live.frames.size;
      const all = (0, eval)('SKILLS').concat([{ id: 'unknown' }]).map((s: any) => w.TechniqueScene.mount(host, s.id, { pace: 1, reducedMotion: false }));
      await wait(200);
      const running = w.__live.frames.size - idle;
      const roots = Array.from(host.children);
      all.forEach((s: any) => s.destroy());
      const left = w.__live.frames.size - idle, was = roots.map((x) => x.innerHTML), fired = w.__live.fired;
      // Late calls from a runner that is closing must not wake anything.
      all.forEach((s: any) => { s.setStep(1); s.setPhase('in', 4); s.pause(); s.resume(); s.destroy(); });
      await wait(500);
      return { running, left, children: host.children.length, firedAfter: w.__live.fired - fired, timers: w.__live.timers.size, changed: roots.filter((x, i) => x.innerHTML !== was[i]).length };
    });
    expect(r).toEqual({ running: 39, left: 0, children: 0, firedAfter: 0, timers: 0, changed: 0 });
  });

  test('a scene whose panel is emptied without destroy also stops', async ({ page }) => {
    await countWork(page);
    await bare(page);
    const left = await page.evaluate(async () => {
      const w = window as any, host = document.getElementById('host')!;
      w.TechniqueScene.mount(host, 'humming', { reducedMotion: false });
      await new Promise((r) => setTimeout(r, 150));
      host.innerHTML = '';
      await new Promise((r) => setTimeout(r, 200));
      return w.__live.frames.size;
    });
    expect(left).toBe(0);
  });

  test('pause holds the picture and resume carries on from it', async ({ page }) => {
    await countWork(page);
    await bare(page);
    const r = await page.evaluate(async () => {
      const w = window as any, host = document.getElementById('host')!, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const s = w.TechniqueScene.mount(host, 'box-breathing', { pace: 1, reducedMotion: false });
      s.setPhase('Breathe in', 4); await wait(400);
      s.pause(); const a = host.innerHTML, frames = w.__live.frames.size; await wait(400); const b = host.innerHTML;
      s.resume(); await wait(400); const c = host.innerHTML; s.destroy();
      return { heldStill: a === b, frames, movesAgain: b !== c };
    });
    expect(r).toEqual({ heldStill: true, frames: 0, movesAgain: true });
  });

  test("every breath label in the app is understood", async ({ page }) => {
    await bare(page);
    const r = await page.evaluate(() => {
      const w = window as any, host = document.getElementById('host')!, out: string[][] = [];
      (0, eval)('SKILLS').filter((s: any) => s.pattern).forEach((s: any) => {
        const scene = w.TechniqueScene.mount(host, s.id, { reducedMotion: true });
        s.pattern.phases.forEach((ph: any) => { scene.setPhase(ph.label, ph.secs); out.push([s.id, ph.label, host.querySelector('.ts-scene')!.getAttribute('data-phase')!]); });
        scene.destroy();
      });
      return out;
    });
    expect(r.length).toBeGreaterThan(8);
    for (const [, label, kind] of r) {
      const l = label.toLowerCase();
      if (/hold/.test(l)) expect(['hold', 'empty'], label).toContain(kind);
      else if (/out/.test(l)) expect(kind, label).toBe('out');
      else expect(['in', 'sip'], label).toContain(kind);
    }
  });

  test('a phase takes exactly the seconds it is given, then waits', async ({ page }) => {
    await page.clock.install();
    await bare(page);
    // The size of the paper square follows the breath. The clock is moved by hand.
    const size = () => page.evaluate(() => Array.from(document.querySelectorAll('.ts-scene svg g')).reduce((n, g) => n + g.getBoundingClientRect().width, 0));
    await page.evaluate(() => { const w = window as any; w.s = w.TechniqueScene.mount(document.getElementById('host'), 'box-breathing', { pace: 1, reducedMotion: false }); w.s.setPhase('empty', 0.1); });
    await page.clock.runFor(3000);
    const empty = await size();
    await page.evaluate(() => (window as any).s.setPhase('in', 8));
    await page.clock.runFor(4000);
    const half = await size();
    await page.clock.runFor(4200);
    const full = await size();
    await page.clock.runFor(4000);
    const later = await size();
    expect(full).toBeGreaterThan(empty + 20);
    expect((half - empty) / (full - empty)).toBeGreaterThan(0.35);
    expect((half - empty) / (full - empty)).toBeLessThan(0.65);
    expect(Math.abs(later - full)).toBeLessThan(2);
  });

  test('scenes are hidden from screen readers, carry no words and cannot take focus', async ({ page }) => {
    await bare(page);
    const bad = await page.evaluate(() => {
      const w = window as any, host = document.getElementById('host')!, out: string[] = [];
      w.TechniqueScene.ids.forEach((id: string) => {
        const s = w.TechniqueScene.mount(host, id, { reducedMotion: true }), root = host.firstElementChild!;
        if (root.getAttribute('aria-hidden') !== 'true' || root.querySelector('text,a,button,[tabindex],image,use[href^="http"]') || root.textContent!.trim()) out.push(id);
        s.destroy();
      });
      return out;
    });
    expect(bad).toEqual([]);
  });
});

test.describe('Feelings wheel', () => {
  test('shows the eight broad feelings, then exactly the app\'s closer words', async ({ page }) => {
    await bare(page);
    const r = await page.evaluate(() => {
      const w = window as any, host = document.getElementById('host')!, data = (0, eval)('EMOTION_WHEEL'), words = () => Array.from(host.querySelectorAll('.fw-stage button:not(.fw-back)')).map((b) => b.textContent);
      const wheel = w.FeelingsWheel.mount(host, {}), broad = words(), closer: any = {};
      data.forEach((g: any, i: number) => {
        (host.querySelectorAll('.fw-stage button')[i] as HTMLElement).click(); closer[g.core] = words();
        (host.querySelector('.fw-back') as HTMLElement).click();
      });
      wheel.showList(true);
      const list = Array.from(host.querySelectorAll('.fw-list .fw-group')).map((g) => ({ core: g.querySelector('.fw-core')!.textContent, words: Array.from(g.querySelectorAll('.fw-words button')).map((b) => b.textContent) }));
      return { data, broad, closer, list };
    });
    expect(r.broad).toHaveLength(8);
    expect(r.broad).toEqual(r.data.map((g: any) => g.core));
    for (const g of r.data) expect(r.closer[g.core]).toEqual(g.words);
    expect(r.list).toEqual(r.data);
  });

  test('works from the keyboard and tells the app each choice', async ({ page }) => {
    await bare(page);
    await page.evaluate(() => {
      const w = window as any; w.got = [];
      w.wheel = w.FeelingsWheel.mount(document.getElementById('host'), { onChange: (v: any) => w.got.push(v.core + '/' + v.word) });
    });
    const focused = () => page.evaluate(() => document.activeElement!.textContent);
    await page.getByRole('button', { name: 'Joy' }).focus();
    await page.keyboard.press('ArrowRight'); expect(await focused()).toBe('Trust');
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); expect(await focused()).toBe('Anticipation');
    await page.keyboard.press('Home'); expect(await focused()).toBe('Joy');
    await page.keyboard.press('Enter'); expect(await focused()).toBe('content');
    await expect(page.getByRole('group', { name: 'Closer words for Joy' })).toBeVisible();
    await page.keyboard.press('End'); expect(await focused()).toBe('relieved');
    await page.keyboard.press('Space');
    await expect(page.getByRole('status')).toHaveText('You chose: relieved (Joy)');
    await expect(page.getByRole('button', { name: 'relieved' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape'); expect(await focused()).toBe('Joy');
    await expect(page.getByRole('button', { name: 'Joy' })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => (window as any).got)).toEqual(['Joy/Joy', 'Joy/relieved']);
  });

  test('works by pressing the coloured wedge itself, and back again', async ({ page }) => {
    await bare(page);
    await page.evaluate(() => { (window as any).wheel = (window as any).FeelingsWheel.mount(document.getElementById('host'), {}); });
    const box = (await page.locator('.fw-stage').boundingBox())!;
    // Near the rim of the Fear wedge, well away from its label.
    await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.5 + 18);
    await expect(page.getByRole('status')).toHaveText('You chose: Fear');
    await page.getByRole('button', { name: 'scared' }).click();
    expect(await page.evaluate(() => (window as any).wheel.getValue())).toEqual({ core: 'Fear', word: 'scared' });
    await page.getByRole('button', { name: 'All feelings' }).click();
    await expect(page.getByRole('button', { name: 'Surprise' })).toBeVisible();
  });

  test('the list and the wheel share one choice, and destroy leaves nothing', async ({ page }) => {
    await countWork(page);
    await bare(page);
    await page.evaluate(() => { const w = window as any; w.n = 0; w.wheel = w.FeelingsWheel.mount(document.getElementById('host'), { value: 'lonely', onChange: () => w.n++ }); });
    await expect(page.getByRole('button', { name: 'lonely' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Show as a list' }).click();
    await expect(page.getByRole('button', { name: 'Show as a wheel' })).toBeFocused();
    await expect(page.locator('.fw-stage')).toBeHidden();
    await expect(page.getByRole('button', { name: 'lonely' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'tense' }).click();
    await page.getByRole('button', { name: 'Show as a wheel' }).click();
    await expect(page.getByRole('button', { name: 'tense' })).toHaveAttribute('aria-pressed', 'true');
    const r = await page.evaluate(() => {
      const w = window as any, v = w.wheel, calls = w.n;
      v.setValue({ core: 'Joy', word: 'glad' }); const set = v.getValue();
      v.setValue('not a feeling'); const none = v.getValue();
      v.destroy(); v.destroy(); v.setValue('low'); v.showList(true);
      return { calls, silent: w.n === calls, set, none, left: document.getElementById('host')!.childNodes.length, frames: w.__live.frames.size, timers: w.__live.timers.size };
    });
    expect(r).toEqual({ calls: 1, silent: true, set: { core: 'Joy', word: 'glad' }, none: null, left: 0, frames: 0, timers: 0 });
  });

  for (const [theme, width] of [['light', 320], ['dark', 320], ['light', 390], ['dark', 390]] as [string, number][]) {
    test(`words fit, buttons are big enough and text is clear: ${theme}, ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, `only=wheel&theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      const bad = await page.evaluate(() => {
        const out: string[] = [], wheel = (window as any).preview.wheel(), data = (0, eval)('EMOTION_WHEEL');
        const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const rgb = (c: string) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return Array.from(cv.getImageData(0, 0, 1, 1).data); };
        const lum = (c: number[]) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
        const ratio = (a: string, b: string) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const behind = (n: Element | null): string => { while (n) { const c = getComputedStyle(n).backgroundColor; if (rgb(c)[3] === 255) return c; n = n.parentElement; } return 'rgb(255,255,255)'; };
        const size = (b: Element, where: string) => { const r = b.getBoundingClientRect(); if (r.width < 47.9 || r.height < 47.9) out.push(`${where} "${b.textContent}" is ${r.width.toFixed(0)}x${r.height.toFixed(0)}`); if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`${where} "${b.textContent}" leaves the screen`); };
        const ink = (b: Element) => { const g = document.createRange(); g.selectNodeContents(b); return Array.from(g.getClientRects()).filter((r) => r.width > 1); };
        const text = (n: Element, bg: string, where: string) => { const c = ratio(getComputedStyle(n).color, bg); if (c < 4.5) out.push(`${where} "${n.textContent}" contrast ${c.toFixed(2)}`); };
        const level = (where: string) => {
          const stage = document.querySelector('.fw-stage')!, svg = stage.querySelector('svg')!, m = (svg as any).getScreenCTM().inverse();
          const wedges = Array.from(stage.querySelectorAll('.fw-wedge')) as SVGPathElement[], buttons = Array.from(stage.querySelectorAll('button:not(.fw-back)'));
          const rects = buttons.map((b) => b.getBoundingClientRect());
          buttons.forEach((b, i) => {
            size(b, where);
            const mid = new DOMPoint(rects[i].x + rects[i].width / 2, rects[i].y + rects[i].height / 2).matrixTransform(m);
            const own = wedges.find((w) => w.isPointInFill(mid as any));
            if (!own) { out.push(`${where} "${b.textContent}" sits on no wedge`); return; }
            text(b, getComputedStyle(own).fill, where);
            ink(b).forEach((r) => { // the letters themselves, without the line's spare height
              const pad = r.height * 0.28;
              [[r.left, r.top + pad], [r.right, r.top + pad], [r.left, r.bottom - pad], [r.right, r.bottom - pad]].forEach(([x, y]) => {
                if (!own.isPointInFill(new DOMPoint(x, y).matrixTransform(m) as any)) out.push(`${where} "${b.textContent}" crosses its wedge`);
              });
            });
          });
          const back = stage.querySelector('.fw-back');
          if (back) { size(back, where); text(back, getComputedStyle(stage.querySelector('.fw-hub')!).fill, where); }
        };
        ['.fw-ask', '.fw-view button'].forEach((s) => text(document.querySelector(s)!, behind(document.querySelector(s)), 'around'));
        size(document.querySelector('.fw-view button')!, 'around');
        level('broad');
        data.forEach((g: any) => {
          wheel.setValue({ core: g.core, word: g.words[0] }); level(g.core);
          text(document.querySelector('.fw-chosen')!, behind(document.querySelector('.fw-chosen')), 'chosen');
        });
        wheel.showList(true);
        document.querySelectorAll('.fw-list button').forEach((b) => { size(b, 'list'); text(b, behind(b), 'list'); });
        if (document.documentElement.scrollWidth > innerWidth) out.push('the page scrolls sideways');
        return out;
      });
      expect(bad).toEqual([]);
    });
  }
});

test.describe('Kept to itself', () => {
  test('no outside requests, nothing stored, no errors', async ({ page, baseURL }) => {
    const outside: string[] = [], errors: string[] = [];
    page.on('request', (r) => { if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, 'theme=dark');
    await page.locator('.fw-stage button').first().click();
    await page.getByRole('button', { name: 'Next' }).first().click();
    await page.getByRole('button', { name: 'Follow the breath' }).first().click();
    await page.waitForTimeout(500);
    const kept = await page.evaluate(async () => ({ local: localStorage.length, session: sessionStorage.length, cookie: document.cookie, dbs: (await indexedDB.databases()).length }));
    expect({ outside, errors, kept }).toEqual({ outside: [], errors: [], kept: { local: 0, session: 0, cookie: '', dbs: 0 } });
  });

  test('the review page is not linked from the app', async ({ request }) => {
    for (const f of ['index.html', 'app.js', 'sw.js', 'manifest.json', 'manifest.webmanifest']) {
      const r = await request.get('/' + f);
      if (r.ok()) expect(await r.text(), f).not.toContain('scenes-preview');
    }
  });
});

test.describe('Connected to the app', () => {
  test.beforeEach(async ({ page }) => {
    await countWork(page);
    await page.goto('/?demo=1&tab=now', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => (window as any).__APP_READY__ === true && !!(window as any).__soulcap, null, { timeout: 30000 });
    await page.evaluate(() => document.getElementById('splash')?.remove());
  });

  test('a technique shows its scene, follows the steps, and closing removes it', async ({ page }) => {
    await page.evaluate(() => (window as any).__soulcap.startSkill('feet-floor', true));
    const scene = page.locator('#runner .ts-scene');
    await expect(scene).toHaveAttribute('data-scene', 'feet-floor');
    await expect(scene).toHaveAttribute('data-step', '0');
    await page.locator('#runActions').getByRole('button', { name: 'Next' }).click();
    await expect(scene).toHaveAttribute('data-step', '1');
    // The step survives a change of pace, and there is still only one scene.
    await page.locator('#runActions').getByRole('button', { name: 'Brisk' }).click();
    await expect(scene).toHaveCount(1);
    await expect(scene).toHaveAttribute('data-step', '1');
    await page.locator('#runActions').getByRole('button', { name: /Stop/ }).click();
    await expect(scene).toHaveCount(0);
  });

  test('no words sit on the moving picture', async ({ page }) => {
    await page.evaluate(() => (window as any).__soulcap.startSkill('feet-floor', true));
    await expect(page.locator('#runOrbCount')).toHaveText(/\d/);
    await expect(async () => {
      const r = await page.evaluate(() => {
        const b = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        return { scene: b('#runner .ts-scene').bottom, count: b('#runOrbCount').top, countEnd: b('#runOrbCount').bottom, text: b('#runText').top };
      });
      expect(r.count).toBeGreaterThanOrEqual(r.scene);
      expect(r.text).toBeGreaterThanOrEqual(r.countEnd - 1);
    }).toPass({ timeout: 5000 });
  });

  test('paced breathing leads the scene, and pause holds it', async ({ page }) => {
    await page.evaluate(() => (window as any).__soulcap.startSkill('box-breathing', true));
    await page.locator('#runActions').getByRole('button', { name: 'Begin' }).click();
    const scene = page.locator('#runner .ts-scene');
    await expect(scene).toHaveAttribute('data-phase', 'in');
    await page.locator('#runActions').getByRole('button', { name: 'Pause' }).click();
    const held = await scene.innerHTML();
    await page.waitForTimeout(400);
    expect(await scene.innerHTML()).toBe(held);
    await page.locator('#runActions').getByRole('button', { name: 'Resume' }).click();
    await expect.poll(() => scene.innerHTML()).not.toBe(held);
    await expect(scene).toHaveAttribute('data-phase', 'hold', { timeout: 9000 });
    await page.locator('#runActions').getByRole('button', { name: 'End' }).click();
    await expect(scene).toHaveCount(0);
  });

  test('a note from the wheel is saved in the same shape as before', async ({ page }) => {
    await page.evaluate(() => (window as any).__soulcap.galleryOpen('emotion'));
    await page.locator('.fw-stage').getByRole('button', { name: 'Fear' }).click();
    await page.locator('.fw-stage').getByRole('button', { name: 'on edge' }).click();
    await page.getByRole('button', { name: 'Keep this note' }).click();
    const note = await page.evaluate(() => (window as any).__soulcap.getState().emotionNotes.slice(-1)[0]);
    expect(note).toEqual({ t: expect.any(Number), core: 'Fear', word: 'on edge', note: '', suds: null });
  });

  test('both parts are kept for offline use', async ({ request }) => {
    const sw = await (await request.get('/sw.js')).text();
    for (const f of ['technique-scenes.js', 'technique-scenes.css', 'feelings-wheel.js', 'feelings-wheel.css']) {
      expect(sw).toContain(`'${f}'`);
      expect((await request.get('/' + f)).ok()).toBe(true);
    }
  });
});

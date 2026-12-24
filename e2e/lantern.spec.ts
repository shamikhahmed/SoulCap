import { test, expect, type Page } from '@playwright/test';

/* The lantern, the welcome, the way around, the on-device suggestions and the
 * material still waiting for a therapist. */

async function ready(page: Page) {
  await page.waitForFunction(() => (window as any).__APP_READY__ === true, null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const s = document.getElementById('splash');
    return !s || s.classList.contains('gone') || s.hidden || getComputedStyle(s).visibility === 'hidden';
  });
}
async function home(page: Page) {
  await page.goto('/?demo=1', { waitUntil: 'domcontentloaded' });
  await ready(page);
  await expect(page.locator('#view-home.on .lh-hold')).toBeVisible();
}
/** A lantern of our own beside the app, with short breaths and a readable level. */
async function mount(page: Page, opts: Record<string, unknown> = {}) {
  await home(page);
  await page.evaluate((o) => {
    document.body.innerHTML = '<div id="t" style="position:fixed;inset:0;height:100vh"></div>';
    const w = window as any;
    w.counts = { full: 0, empty: 0 };
    w.L = w.LanternHome.mount(document.getElementById('t'), Object.assign({
      inhale: 0.8, exhale: 0.8,
      onFull: () => { w.counts.full++; }, onEmpty: () => { w.counts.empty++; }
    }, o));
    w.log = [];
    (function tick() { w.log.push(w.L.level()); requestAnimationFrame(tick); })();
  }, opts);
}
const level = (page: Page) => page.evaluate(() => (window as any).L.level() as number);
const phase = (page: Page) => page.evaluate(() => (window as any).L.phase() as string);
const biggestStep = (page: Page) => page.evaluate(() => {
  const l = (window as any).log as number[];
  return l.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - l[i - 1])) : 0), 0);
});
async function pointer(page: Page, type: string, id = 7) {
  await page.evaluate(([t, i]) => {
    document.querySelector('.lh-hold')!.dispatchEvent(new PointerEvent(t as string, {
      pointerId: i as number, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, button: 0
    }));
  }, [type, id] as const);
}
async function mouseDown(page: Page) {
  const b = (await page.locator('.lh-hold').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
}

test.describe('The lantern', () => {
  test('holding fills it, letting go empties it', async ({ page }) => {
    await mount(page);
    expect(await phase(page)).toBe('rest');
    await mouseDown(page);
    await expect.poll(() => phase(page)).toBe('inhale');
    await expect.poll(() => phase(page)).toBe('full');
    expect(await level(page)).toBe(1);
    await expect(page.locator('.lh-hint')).toHaveText('Let go, and breathe out');
    await page.waitForTimeout(400);
    expect(await level(page), 'stays lit while held').toBe(1);
    await page.mouse.up();
    await expect.poll(() => phase(page)).toBe('exhale');
    await expect.poll(() => phase(page)).toBe('rest');
    expect(await level(page)).toBe(0);
    expect(await page.evaluate(() => (window as any).counts)).toEqual({ full: 1, empty: 1 });
  });

  test('letting go halfway turns round smoothly, without a jump', async ({ page }) => {
    await mount(page, { inhale: 2, exhale: 2 });
    await mouseDown(page);
    await expect.poll(() => level(page)).toBeGreaterThan(0.35);
    await page.mouse.up();
    await expect.poll(() => phase(page)).toBe('exhale');
    await expect.poll(() => level(page)).toBe(0);
    expect(await biggestStep(page)).toBeLessThan(0.12);
    expect(await page.evaluate(() => (window as any).counts.full)).toBe(0);
  });

  test('pressing again while it empties carries on from where it was', async ({ page }) => {
    await mount(page, { inhale: 1, exhale: 3 });
    await mouseDown(page);
    await expect.poll(() => phase(page)).toBe('full');
    await page.mouse.up();
    await expect.poll(() => level(page)).toBeLessThan(0.8);
    await page.mouse.down();
    await expect.poll(() => phase(page)).toBe('full');
    await page.mouse.up();
    expect(await biggestStep(page)).toBeLessThan(0.2);
  });

  for (const cut of ['pointercancel', 'lostpointercapture', 'blur', 'hidden'] as const) {
    test(`an interrupted hold empties and never sticks (${cut})`, async ({ page }) => {
      await mount(page, { inhale: 3 });
      await pointer(page, 'pointerdown');
      await expect.poll(() => level(page)).toBeGreaterThan(0.02);
      if (cut === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      else if (cut === 'hidden') {
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
          document.dispatchEvent(new Event('visibilitychange'));
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
          document.dispatchEvent(new Event('visibilitychange'));
        });
      } else await pointer(page, cut);
      await expect.poll(() => phase(page)).toBe('rest');
      expect(await level(page)).toBe(0);
      await expect(page.locator('.lh')).not.toHaveClass(/is-held/);
      // It still works afterwards.
      await pointer(page, 'pointerdown', 8);
      await expect.poll(() => phase(page)).toBe('inhale');
      await pointer(page, 'pointerup', 8);
    });
  }

  test('a second finger does not end the first one’s breath', async ({ page }) => {
    await mount(page);
    await pointer(page, 'pointerdown', 7);
    await pointer(page, 'pointerdown', 9);
    await pointer(page, 'pointerup', 9);
    await expect.poll(() => phase(page)).toBe('full');
    await pointer(page, 'pointerup', 7);
    await expect.poll(() => phase(page)).toBe('rest');
  });

  test('Space holds, and Enter gives one whole breath', async ({ page }) => {
    await mount(page);
    await page.locator('.lh-hold').focus();
    await page.keyboard.down('Space');
    await expect.poll(() => phase(page)).toBe('full');
    await page.waitForTimeout(300);
    expect(await level(page)).toBe(1);
    await page.keyboard.up('Space');
    await expect.poll(() => phase(page)).toBe('rest');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as any).counts)).toEqual({ full: 2, empty: 2 });
  });

  test('a quick tap, or a screen reader’s activate, breathes unaided', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => (document.querySelector('.lh-hold') as HTMLElement).click());
    await expect.poll(() => page.evaluate(() => (window as any).counts)).toEqual({ full: 1, empty: 1 });
    await page.waitForTimeout(550);
    await page.locator('.lh-hold').click();
    await expect.poll(() => page.evaluate(() => (window as any).counts)).toEqual({ full: 2, empty: 2 });
  });

  test('it has a name, spoken cues and a visible keyboard focus', async ({ page }) => {
    await home(page);
    const b = page.locator('#view-home .lh-hold');
    await expect(b).toHaveAttribute('aria-label', /Hold while you breathe in/);
    await expect(page.locator('#view-home .lh-hint')).toHaveAttribute('role', 'status');
    await page.keyboard.press('Tab');
    await b.focus();
    const ring = await b.evaluate((n) => {
      const own = getComputedStyle(n), svg = getComputedStyle(n.querySelector('svg')!), after = getComputedStyle(n, '::after');
      return [own.outlineStyle, svg.outlineStyle, after.outlineStyle].some((s) => s !== 'none') ||
        own.boxShadow !== 'none' || after.boxShadow !== 'none' || after.borderStyle !== 'none';
    });
    expect(ring).toBe(true);
  });

  test('with reduced motion only the brightness changes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await home(page);
    const read = () => page.evaluate(() => {
      const root = document.querySelector('#view-home .lh-lantern')!;
      return {
        moves: [
          root.querySelector('.lh-body')!.getAttribute('transform') || '',
          root.querySelector('mask rect')!.getAttribute('y'),
          getComputedStyle(root.querySelector('.lh-hang')!).animationName,
          getComputedStyle(document.querySelector('#view-home .lh-hold')!).transform
        ],
        halo: Number(root.querySelector('.lh-halo')!.getAttribute('opacity'))
      };
    });
    const before = await read();
    await mouseDown(page);
    await page.waitForTimeout(1800);
    const during = await read();
    await page.mouse.up();
    expect(during.moves).toEqual(before.moves);
    expect(during.halo).toBeGreaterThan(before.halo + 0.05);
  });

  test('leaving mid-breath leaves nothing stuck, and home still works after', async ({ page }) => {
    await home(page);
    await pointer(page, 'pointerdown');
    await page.waitForTimeout(300);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await expect(page.locator('#view-calm.on')).toBeVisible();
    await page.locator('#goHome').click();
    await expect(page.locator('#view-home .lh')).toHaveAttribute('data-phase', 'rest');
    await page.locator('#view-home .lh-hold').click();
    await expect(page.locator('#view-home .lh')).toHaveAttribute('data-phase', 'inhale');
  });

  test('the sky follows the person’s own clock, and dusk uses the reference colours', async ({ page }) => {
    await home(page);
    const r = await page.evaluate(() => {
      const at = (window as any).LanternHome.skyAt;
      return { dusk: at(18.8, false).stops, skies: [2, 6.4, 12, 18.8, 23].map((h) => at(h, false).stops.join()), wrap: at(24, false).stops.join() === at(0, false).stops.join() };
    });
    expect(r.dusk.map((c: string) => c.toUpperCase())).toEqual(['#1C1E45', '#33305F', '#7F4E86', '#D9777A', '#F6B26B']);
    expect(new Set(r.skies).size).toBeGreaterThanOrEqual(4);
    expect(r.wrap).toBe(true);
  });

  test('words on the ground stay readable at every hour, light and dark', async ({ page }) => {
    await home(page);
    const worst = await page.evaluate(() => {
      const lum = (h: string) => {
        const c = [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255).map((s) => (s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      let text = 99, help = 99;
      for (let h = 0; h < 24; h += 0.25) for (const d of [false, true]) {
        const land = (window as any).LanternHome.skyAt(h, d).land;
        text = Math.min(text, ratio('#FFF3E2', land)); help = Math.min(help, ratio('#FFC9A8', land));
      }
      return { text, help };
    });
    expect(worst.text).toBeGreaterThanOrEqual(7);
    expect(worst.help).toBeGreaterThanOrEqual(7);
  });
});

test.describe('Welcome', () => {
  test('a press the moment it appears is not lost', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('splash')!.classList.contains('gone'));
    await mouseDown(page);
    await expect(page.locator('#view-welcome .lh')).toHaveAttribute('data-phase', 'inhale');
    await page.mouse.up();
  });

  test('one held breath lights it and opens the way, in under ten seconds', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    const start = Date.now();
    await mouseDown(page);
    await expect(page.locator('#view-onboarding.on')).toBeVisible({ timeout: 9000 });
    await page.mouse.up();
    expect(Date.now() - start).toBeLessThan(10000);
    await expect(page.locator('#view-onboarding .lh')).toHaveAttribute('data-phase', 'lit');
    await page.getByRole('button', { name: /I.?m 18 or over/ }).click();
    await expect(page.locator('#view-home.on')).toBeVisible();
    // It does not come back.
    await page.reload();
    await ready(page);
    await expect(page.locator('#view-home.on')).toBeVisible();
  });

  test('it can be skipped at once, and help is there first', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await expect(page.locator('#view-welcome').getByRole('button', { name: 'I need help now' })).toBeVisible();
    await page.getByRole('button', { name: 'Go straight in' }).click();
    await expect(page.locator('#view-onboarding')).toContainText('Are you 18 or over?');
  });
});

test.describe('Finding things', () => {
  for (const [width, height] of [[390, 844], [320, 568], [820, 1180], [1440, 900]] as const) {
    test(`home is the lantern, three words and help at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await home(page);
      const words = page.locator('#tabs button:visible');
      await expect(words).toHaveText(['Journal', 'My people', 'Calm']);
      const all = [page.locator('#view-home .lh-hold'), words.nth(0), words.nth(1), words.nth(2), page.locator('#view-home .lh-help')];
      for (const one of all) {
        await expect(one).toBeInViewport({ ratio: 1 });
        expect((await one.boundingBox())!.height).toBeGreaterThanOrEqual(47.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await expect(page.locator('#view-home')).not.toContainText(/Good (morning|afternoon|evening)/);
      await page.locator('#view-home .lh-help').click();
      await expect(page.locator('#panic.on')).toBeVisible();
    });
  }

  test('help answers a press even while a page is still changing', async ({ page }) => {
    await home(page);
    for (const tab of ['calm', 'journal', 'map']) {
      await page.evaluate((t) => (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click(), tab);
      await page.locator(`#view-${tab}.on`).waitFor();
      const b = (await page.locator('#barHelp').boundingBox())!;
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await expect(page.locator('#panic.on')).toBeVisible();
      await page.locator('#panicExit').click();
    }
  });

  for (const [width, height] of [[320, 568], [390, 844], [1440, 900]] as const) {
    test(`on help, the way out stays at the bottom and hides nothing at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await home(page);
      await page.locator('#view-home .lh-help').click();
      await expect(page.locator('#panic.on')).toBeVisible();
      await page.waitForTimeout(500);
      const read = () => page.evaluate(() => {
        const p = document.getElementById('panic')!, out = document.getElementById('panicExit')!.getBoundingClientRect();
        return { top: p.scrollTop, outBottom: out.bottom, outTop: out.top, last: document.getElementById('panicLinks')!.getBoundingClientRect().bottom };
      });
      const first = await read();
      expect(first.top, 'opens at the top').toBe(0);
      expect(first.outBottom).toBeLessThanOrEqual(height);
      expect(first.outBottom, 'pinned low').toBeGreaterThan(height - 60);
      await page.evaluate(() => { document.getElementById('panic')!.scrollTop = 1e6; });
      const end = await read();
      expect(end.last, 'the last line is clear of the button').toBeLessThanOrEqual(end.outTop);
    });
  }

  test('someone new sees one page at a time, even after an empty people map', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await page.getByRole('button', { name: 'Go straight in' }).click();
    await page.getByRole('button', { name: /I.?m 18 or over/ }).click();
    for (const tab of ['map', 'me', 'journal', 'map', 'calm']) {
      await page.evaluate((t) => (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click(), tab);
      await page.locator(`#view-${tab}.on`).waitFor();
      expect(await page.locator('#views > .view:visible').count(), tab).toBe(1);
    }
  });

  test('larger text never makes the three words smaller', async ({ page }) => {
    await home(page);
    const size = () => page.locator('#tabs button:visible span').first().evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
    const usual = await size();
    await page.evaluate(() => document.documentElement.setAttribute('data-text', 'large'));
    expect(await size()).toBeGreaterThanOrEqual(usual);
  });

  test('every feature opens in two taps: Calm, then its name', async ({ page }) => {
    test.setTimeout(120000);
    await home(page);
    await page.locator('#tabs button[data-tab="calm"]').click();
    await expect(page.locator('#view-calm .every-word').first()).toBeVisible();
    const names = await page.locator('#view-calm .every-word').allTextContents();
    expect(names.length).toBeGreaterThanOrEqual(25);
    expect(new Set(names).size, 'no two the same').toBe(names.length);
    for (let i = 0; i < names.length; i++) {
      await page.evaluate(() => { (window as any).__soulcap.galleryReset(); (window as any).__soulcap.galleryOpen('tab', 'calm'); });
      const before = await page.evaluate(() => (document.querySelector('#view-calm') as HTMLElement).innerText);
      await page.locator('#view-calm .every-word').nth(i).click();
      await expect.poll(() => page.evaluate((b) => {
        const on = (s: string) => !!document.querySelector(s + '.on');
        const calm = document.querySelector('#view-calm') as HTMLElement;
        return on('#subview') || on('#sheet') || on('#runner') || !calm.classList.contains('on') || calm.innerText !== b;
      }, before), { message: names[i] }).toBe(true);
      if (await page.locator('#view-calm.on').count() === 0) await page.locator('#goHome').click();
      // Library and supports are sections of Calm; put it back.
      await page.goto('/?demo=1&tab=calm', { waitUntil: 'domcontentloaded' });
      await ready(page);
    }
  });

  test('the typeface is bundled with its licence', async ({ page, request }) => {
    await home(page);
    expect(await page.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px Nunito')))).toBe(true);
    const lic = await request.get('/vendor/fonts/OFL.txt');
    expect(lic.ok()).toBe(true);
    expect(await lic.text()).toContain('SIL OPEN FONT LICENSE');
  });
});

/* Made-up people. Times are local, as the app reads them. */
const DAY = 86400000;
function runs(id: string, hour: number, answers: (boolean | null)[]) {
  const d = new Date(2030, 0, 20, hour, 10).getTime();
  return answers.map((helpful, i) => ({ id, t: d - (i + 1) * DAY, helpful }));
}
test.describe('Suggestions that learn on the phone', () => {
  const weigh = (page: Page, given: Record<string, unknown>, hour: number) => page.evaluate(([g, h]) =>
    (window as any).SoulSuggest.weigh(Object.assign({ checkins: [] }, g, { now: new Date(2030, 0, 20, h as number, 0) })), [given, hour] as const);

  test('Ada: what helped at night is preferred at night only, and it says why', async ({ page }) => {
    await home(page);
    const r = runs('humming', 23, [true, true, true]);
    const night = await weigh(page, { id: 'humming', runs: r }, 23);
    const noon = await weigh(page, { id: 'humming', runs: r }, 13);
    expect(night.score).toBeGreaterThan(1);
    expect(night.why).toEqual(['it helped on 3 of 3 nights']);
    expect(noon.score).toBe(0);
    expect(noon.why).toEqual([]);
  });

  test('Ben: one good evening is not called a pattern', async ({ page }) => {
    await home(page);
    const r = await weigh(page, { id: 'humming', runs: runs('humming', 19, [true]) }, 19);
    expect(r).toMatchObject({ score: 0, why: [] });
    // Unanswered runs teach nothing either way.
    expect(await weigh(page, { id: 'humming', runs: runs('humming', 19, [null, null, null]) }, 19)).toMatchObject({ score: 0, unhelpful: false });
  });

  test('Chi: something that did not help goes down, and is never praised', async ({ page }) => {
    await home(page);
    const r = await weigh(page, { id: 'humming', runs: runs('humming', 9, [false, false, true, false]) }, 9);
    expect(r.score).toBeLessThan(0);
    expect(r.unhelpful).toBe(true);
    expect(r.why).toEqual([]);
  });

  test('Dov: what helped after the same feeling counts', async ({ page }) => {
    await home(page);
    const rs = runs('humming', 8, [true, true]);
    const checkins = rs.map((x) => ({ t: x.t - 600000, state: 'Wired' }));
    const same = await weigh(page, { id: 'humming', runs: rs, checkins, feeling: 'Wired' }, 15);
    const other = await weigh(page, { id: 'humming', runs: rs, checkins, feeling: 'Heavy' }, 15);
    expect(same.why).toEqual(['it helped before when you felt wired']);
    expect(other.score).toBe(0);
  });

  test('the pull is capped below a need just stated', async ({ page }) => {
    await home(page);
    const rs = runs('humming', 20, Array(60).fill(true));
    const r = await weigh(page, { id: 'humming', runs: rs, feeling: 'Wired', checkins: rs.map((x) => ({ t: x.t - 1000, state: 'Wired' })) }, 20);
    expect(r.score).toBeLessThanOrEqual(3);
  });

  test('Eve: trauma caution wins over anything learned', async ({ page }) => {
    await home(page);
    const picked = await page.evaluate(() => {
      const api = (window as any).__soulcap, s = api.getState(), now = Date.now();
      s.history.trauma = 'yes';
      s.favourites = ['body-scan'];
      s.skillRuns = Array.from({ length: 20 }, (_, i) => ({ id: 'body-scan', t: now - (i + 5) * 86400000, helpful: true }));
      return api.suggestSkill().skill;
    });
    expect(picked.id).not.toBe('body-scan');
    expect(picked.traumaCaution).toBeFalsy();
  });

  test('learning reads what is stored and adds nothing to it', async ({ page }) => {
    await home(page);
    const [a, b] = await page.evaluate(() => {
      const api = (window as any).__soulcap;
      const before = JSON.stringify(api.getState());
      api.suggestSkill(); api.suggestSkill();
      return [before, JSON.stringify(api.getState())];
    });
    expect(b).toBe(a);
  });
});

test.describe('Material waiting for a therapist', () => {
  test('is complete, sourced, and labelled', async ({ page }) => {
    await home(page);
    const r = await page.evaluate(() => {
      const w = window as any, R = w.SoulReview, live = w.__soulcap.skillIds as string[];
      const linked = (x: any) => x.sources.length > 0 && x.sources.every((s: any) => s.title.length > 10 && /^https:\/\//.test(s.url));
      return {
        exercises: live.length + R.exercises.length, articles: w.ARTICLES.length + R.articles.length, cases: R.cases.length,
        bad: R.exercises.filter((x: any) => !linked(x) || x.steps.length < 4 || !x.mechanism || !x.blurb).map((x: any) => x.id)
          .concat(R.articles.filter((x: any) => !linked(x) || !x.support || !x.skillIds.every((i: string) => live.includes(i))).map((x: any) => x.id))
          .concat(R.cases.filter((x: any) => x.label !== 'Example, not a real person' || !x.invented).map((x: any) => x.id)),
        approved: R.exercises.concat(R.articles, R.cases).filter((x: any) => x.reviewed !== false).length,
        text: JSON.stringify([R.exercises, R.articles, R.cases])
      };
    });
    expect(r.exercises).toBe(60);
    expect(r.articles).toBe(40);
    expect(r.cases).toBe(30);
    expect(r.bad).toEqual([]);
    expect(r.approved).toBe(0);
    expect(r.text).not.toMatch(/you have (depression|anxiety|ptsd|ocd)|will cure|guarantee|proven to/i);
    expect(r.text).not.toMatch(/helpline is|\b(116 ?123|988|999|911|112)\b/);
  });

  test('is nowhere in the app until it is approved, and then it is', async ({ page }) => {
    await home(page);
    const seen = await page.evaluate(() => {
      const w = window as any, R = w.SoulReview, ids = new Set(w.__soulcap.skillIds.concat(w.ARTICLES.map((a: any) => a.id), w.STORIES.map((s: any) => s.id)));
      return R.exercises.concat(R.articles, R.cases).filter((x: any) => ids.has(x.id)).length;
    });
    expect(seen).toBe(0);
    // Approve one of each, as the owner would in the file.
    await page.route('**/data-review.js*', async (route) => {
      const body = (await (await route.fetch()).text())
        .replace(/('nhsWork'), F\)/, '$1, T)').replace(/('sigh berks'), F\)/, '$1, T)').replace(/(fourth floor\.'), F\)/, '$1, T)');
      await route.fulfill({ body, contentType: 'text/javascript' });
    });
    await page.goto('/?demo=1&tab=calm', { waitUntil: 'domcontentloaded' });
    await ready(page);
    const now = await page.evaluate(() => {
      const w = window as any;
      return [w.SKILLS.filter((s: any) => s.reviewed).map((s: any) => s.id), w.ARTICLES.filter((a: any) => a.reviewed).map((a: any) => a.id), w.STORIES.filter((s: any) => s.label).map((s: any) => s.label)];
    });
    expect(now).toEqual([['belly-breathing'], ['longer-out-breath'], ['Example, not a real person']]);
  });
});

test.describe('Every page and form', () => {
  test('long pages open at their top', async ({ page }) => {
    await home(page);
    for (const kind of ['article', 'experience', 'distortions', 'timeline', 'patterns', 'checkin-detail', 'settings', 'stories', 'safety-plan']) {
      await page.evaluate((k) => {
        const api = (window as unknown as { __soulcap: { galleryReset(): void; galleryOpen(k: string): void } }).__soulcap;
        api.galleryReset(); api.galleryOpen(k);
      }, kind);
      await page.waitForTimeout(150);
      const top = await page.evaluate(() => Math.max(...['subview', 'subviewBody', 'sheet', 'sheetPanel'].map((id) => document.getElementById(id)?.scrollTop ?? 0)));
      expect(top, kind).toBe(0);
    }
  });

  test('a button that cannot go on yet says what it needs', async ({ page }) => {
    await home(page);
    const open = (k: string) => page.evaluate((kind) => {
      const api = (window as unknown as { __soulcap: { galleryReset(): void; galleryOpen(k: string): void } }).__soulcap;
      api.galleryReset(); api.galleryOpen(kind);
    }, k);
    for (const [kind, button, words] of [
      ['add-person', 'Add', 'Add a name'], ['park-thought', 'Park it', 'Give it a few words'], ['path', 'Continue', 'Pick the one'],
      ['reframe', 'Keep this reframe', 'kinder line first'], ['emotion', 'Keep this note', 'Pick a feeling first'],
    ] as const) {
      await open(kind);
      await page.locator('#sheet.on, #subview.on').getByRole('button', { name: button, exact: true }).click();
      await expect(page.locator('.needs').filter({ hasText: words }), kind).toBeVisible();
    }
  });

  test('every live technique, article and experience has a source to open, or says there is none', async ({ page }) => {
    await home(page);
    const bad = await page.evaluate(() => {
      const w = window as unknown as Record<string, { id: string }[]> & { SoulReview: { links(id: string): { title: string; url: string }[] | null } };
      return [...w.SKILLS, ...w.ARTICLES, ...w.EXPERIENCES].filter((x) => {
        const l = w.SoulReview.links(x.id);
        return !l || l.some((s) => !s.title || !/^https:\/\//.test(s.url));
      }).map((x) => x.id);
    });
    expect(bad).toEqual([]);
    await page.evaluate(() => (window as unknown as { __soulcap: { galleryOpen(k: string, a: string): void } }).__soulcap.galleryOpen('skill', 'pmr'));
    const link = page.locator('.source-link').first();
    await expect(link).toHaveAttribute('rel', /noopener/);
    await expect(link).toHaveAttribute('href', /^https:/);
  });
});

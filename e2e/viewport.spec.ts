import { test, expect, type Page } from '@playwright/test';

/** Same seed path as safety.spec — demo ready then dismiss splash. */
async function seedDemo(page: Page) {
  await page.goto('/?demo=1&tab=now', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () =>
      !!(window as any).__soulcap &&
      ((window as any).__APP_READY__ === true ||
        document.documentElement.dataset.appReady === 'true'),
    null,
    { timeout: 30000 },
  );
  await page.evaluate(() => {
    const s = document.getElementById('splash');
    if (!s) return;
    s.classList.add('gone');
    s.setAttribute('hidden', '');
    s.style.visibility = 'hidden';
    s.style.opacity = '0';
    s.style.pointerEvents = 'none';
  });
  await expect(page.locator('#lampbar')).toBeVisible({ timeout: 10000 });
}

const SIZES = [[320, 568], [390, 844], [820, 1180], [1280, 900], [1440, 900]];

test.describe('SoulCap viewport contract', () => {
  // One seed — resize in-page so we don't re-boot the catalog on every case.
  test('no tab bar; help and the way home stay in reach and nothing overflows', async ({ page }) => {
    test.setTimeout(90000);
    await seedDemo(page);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      for (const tab of ['home', 'now', 'calm', 'journal', 'map', 'me']) {
        await page.evaluate((t) => (document.querySelector(t === 'home' ? '#goHome' : `#tabs button[data-tab="${t}"]`) as HTMLElement).click(), tab);
        await page.locator(`#view-${tab}.on`).waitFor();
        await page.waitForTimeout(200);
        const r = await page.evaluate((atHome) => {
          const helpButton = document.querySelector(atHome ? '#view-home .lh-help' : '#barHelp')!;
          const view = document.querySelector('.view.on') as HTMLElement;
          const scroller = view.scrollHeight > view.clientHeight ? view : document.documentElement;
          
          scroller.scrollTop = scroller.scrollHeight;
          const help = helpButton.getBoundingClientRect(), home = document.getElementById('goHome')!.getBoundingClientRect();
          const hit = document.elementFromPoint(help.left + help.width / 2, help.top + help.height / 2);
          return {
            after: help.top, right: help.right, h: help.height, homeH: home.height, homeShown: home.width > 0,
            hit: !!hit && helpButton.contains(hit),
            overflow: document.documentElement.scrollWidth - innerWidth,
            words: document.getElementById('tabs')!.getClientRects().length
          };
        }, tab === 'home');
        const at = `${tab} ${width}x${height}`;
        expect(r.hit, `${at}: help can be pressed after scrolling`).toBe(true);
        expect(r.after, `${at}: help on screen`).toBeGreaterThanOrEqual(0);
        expect(r.right, `${at}: help inside the width`).toBeLessThanOrEqual(width);
        expect(r.h, `${at}: help tap height`).toBeGreaterThanOrEqual(47.5);
        if (tab !== 'home') expect(r.homeH, `${at}: way home tap height`).toBeGreaterThanOrEqual(47.5);
        expect(r.overflow, `${at}: sideways overflow`).toBeLessThanOrEqual(0);
        if (tab !== 'home') expect(r.words, `${at}: no tab bar`).toBe(0);
      }
    }
  });
});

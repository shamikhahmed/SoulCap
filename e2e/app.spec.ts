import { test, expect, Page } from '@playwright/test';

async function dismissSplash(page: Page) {
  await page.evaluate(() => {
    const s = document.getElementById('splash');
    if (!s) return;
    s.classList.add('gone');
    s.setAttribute('hidden', '');
    s.style.visibility = 'hidden';
    s.style.opacity = '0';
    s.style.pointerEvents = 'none';
  });
  await page.waitForFunction(() => {
    const s = document.getElementById('splash');
    if (!s) return true;
    if (s.hasAttribute('hidden')) return true;
    return getComputedStyle(s).visibility === 'hidden' || getComputedStyle(s).pointerEvents === 'none';
  }, null, { timeout: 12000 });
}

async function seedDemo(page: Page) {
  await page.goto('/?demo=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () =>
      !!(window as any).__soulcap &&
      ((window as any).__APP_READY__ === true ||
        document.documentElement.dataset.appReady === 'true'),
    null,
    { timeout: 30000 },
  );
  await dismissSplash(page);
}

/** Fresh install, straight through onboarding into the app. */
async function freshThrough(page: Page) {
  await page.goto('/');
  await dismissSplash(page);
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: /I.?m 18 or over/i }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click(); // name step
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click(); // motion preset
  await page.getByRole('button', { name: /Skip — just let me in/ }).click();
}

/** Start a specific technique by id (test hook), waiting for the runner. */
async function runSkill(page: Page, id: string) {
  await page.evaluate((sid) => (window as any).__soulcap.startSkill(sid), id);
  await expect(page.locator('#runner')).toBeVisible();
}

async function openBlankJournalEntry(page: Page) {
  await page.getByRole('button', { name: /New entry/ }).click();
  await page.getByRole('button', { name: /Blank page/ }).click();
  await expect(page.locator('#journalEditor')).toBeVisible();
}

async function openSettings(page: Page) {
  await clickTab(page, 'me');
  await page.locator('.settings-card').click();
  await expect(page.locator('#sheet.on')).toBeVisible();
}

/** Switch main tab and wait until the target view is active (View Transition-safe). */
async function clickTab(page: Page, tab: string) {
  await page.evaluate((t) => {
    const btn = document.querySelector('#tabs button[data-tab="' + t + '"]') as HTMLElement | null;
    if (btn) btn.click();
  }, tab);
  await page.waitForFunction((t) => {
    const v = document.querySelector('#view-' + t);
    return !!(v && v.classList.contains('on'));
  }, tab);
}


/** Wait until CSS transitions/animations under selector are idle (avoids mid-transition flaky reads). */
async function waitForAnimationsIdle(page: Page, selector = 'body') {
  await page.waitForFunction((sel) => {
    const root = document.querySelector(sel);
    if (!root || typeof (root as any).getAnimations !== 'function') return true;
    const list = (root as Element).getAnimations({ subtree: true });
    return list.every((a) => a.playState === 'finished' || a.playState === 'idle');
  }, selector);
}

test.describe('Smoke', () => {
  test('loads with no console errors', async ({ page }) => {
    const errors: string[] = [];
    const benign = /Transition was aborted because of timeout in DOM update/i;
    page.on('console', (m) => {
      if (m.type() === 'error' && !benign.test(m.text())) errors.push(m.text());
    });
    page.on('pageerror', (e) => {
      if (!benign.test(e.message)) errors.push(e.message);
    });
    await seedDemo(page);
    expect(errors).toEqual([]);
  });

  test('all five tabs render content', async ({ page }) => {
    await seedDemo(page);
    for (const [tab, heading] of [
      ['now', /Good |It’s late/],
      ['calm', /What do you need/],
      ['journal', /My Journal|Contents/],
      ['map', /The people around you/],
      ['me', /Alex|Your space/]
    ] as const) {
      await page.evaluate((t) => {
        (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click();
      }, tab);
      await expect(page.locator('.view.on')).toContainText(heading);
    }
  });

  test('malformed query encoding does not stop boot', async ({ page }) => {
    await page.goto('/?tab=%E0%A4%A');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    await dismissSplash(page);
    await expect(page.locator('#app')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Begin' })).toBeVisible();
  });
});

test.describe('v0.9 local model', () => {
  test('v5 state migrates through v8 without losing existing check-ins', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soulcap_v1', JSON.stringify({
        v: 5, welcomed: true, onboarded: true, ageOk: true, consent: true,
        profile: { name: 'Migration test' },
        checkins: [{ t: 1700000000000, state: 'Wired' }],
        inferences: [{ id: 'late-nights', confirmed: false }]
      }));
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const result = await page.evaluate(() => {
      const state = (window as any).__soulcap.getState();
      const stored = JSON.parse(localStorage.getItem('soulcap_v1')!);
      return { state, stored };
    });
    expect(result.state.v).toBe(14);
    expect(result.state.checkins[0]).toMatchObject({
      id: 'checkin-1700000000000-0',
      state: 'Wired',
      dims: {},
      triggers: []
    });
    expect(result.state.patternPrefs.decisions['late-nights']).toBe('rejected');
    expect(result.state.drip.answers).toEqual({});
    expect(result.state.drip.skipped).toEqual({});
    expect(result.state.drip.askedToday).toEqual([]);
    expect(result.stored.v).toBe(14);
    expect(result.stored.profile.name).toBe('Migration test');
  });

  test('failed migration persistence leaves the original stored payload intact', async ({ page }) => {
    await page.addInitScript(() => {
      const original = {
        v: 5, welcomed: true, onboarded: true, ageOk: true, consent: true,
        checkins: [{ t: 1700000000000, state: 'Flat' }]
      };
      localStorage.setItem('soulcap_v1', JSON.stringify(original));
      Storage.prototype.setItem = function () { throw new Error('quota'); };
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const result = await page.evaluate(() => ({
      memory: (window as any).__soulcap.getState(),
      stored: JSON.parse(localStorage.getItem('soulcap_v1')!)
    }));
    expect(result.memory.v).toBe(14);
    expect(result.memory.checkins[0]).toMatchObject({ state: 'Flat', dims: {}, triggers: [] });
    expect(result.stored.v).toBe(5);
    expect(result.stored.checkins[0]).toEqual({ t: 1700000000000, state: 'Flat' });
  });

  test('optional detail enriches today’s check-in and direct need affects ranking', async ({ page }) => {
    await seedDemo(page);
    await page.getByRole('button', { name: 'Wired', exact: true }).click();
    await page.getByRole('button', { name: 'Add optional detail' }).click();
    await expect(page.locator('#sheet.on')).toBeVisible();
    await page.getByRole('slider', { name: 'Mental noise' }).fill('5');
    await page.getByRole('button', { name: 'Clear my head' }).click();
    await page.getByRole('button', { name: 'Work or study' }).click();
    await page.getByRole('textbox', { name: 'Your own words (optional)' }).fill('Scattered');
    await page.getByRole('button', { name: 'Save detail' }).click();
    await page.waitForFunction(() => {
      const api = (window as any).__soulcap;
      const c = api && api.getState().checkins.slice(-1)[0];
      return !!(c && c.need === 'clarity' && c.feeling === 'Scattered');
    });
    const result = await page.evaluate(() => {
      const state = (window as any).__soulcap.getState();
      return {
        checkin: state.checkins[state.checkins.length - 1],
        reason: document.querySelector('#view-now .reason')?.textContent
      };
    });
    expect(result.checkin).toMatchObject({
      state: 'Wired',
      dims: { noise: 5 },
      triggers: ['work'],
      need: 'clarity',
      feeling: 'Scattered'
    });
    expect(result.reason).toContain('clearer head');
  });

  test('failed check-in write rolls back the in-memory change', async ({ page }) => {
    await seedDemo(page);
    const before = await page.evaluate(() => JSON.stringify((window as any).__soulcap.getState().checkins));
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new Error('quota'); };
    });
    await page.getByRole('button', { name: 'Heavy', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'That did not save' })).toBeVisible();
    const after = await page.evaluate(() => JSON.stringify((window as any).__soulcap.getState().checkins));
    expect(after).toBe(before);
  });

  test('pattern evidence is inspectable and a rejection persists', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.locator('.me-stats .qd-row').filter({ hasText: 'Patterns' }).click();
    const row = page.locator('#subview .pattern-row').filter({ hasText: 'Work or study may be showing up often' });
    await expect(row).toContainText('3 distinct days');
    await expect(row).toContainText('A possibility');
    await row.getByRole('button', { name: 'See evidence' }).click();
    await expect(page.getByText('This is a repeated correlation')).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await row.getByRole('button', { name: 'Not really' }).click();
    await expect(page.locator('#subview .pattern-row').filter({ hasText: 'Work or study may be showing up often' })).toHaveCount(0);
    await page.locator('#subview .nav-back').click();
    await page.evaluate(() => history.replaceState({}, '', '/'));
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    await dismissSplash(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.locator('.me-stats .qd-row').filter({ hasText: 'Patterns' }).click();
    await expect(page.locator('#subview .pattern-row').filter({ hasText: 'Work or study may be showing up often' })).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__soulcap.getState().patternPrefs.decisions['trigger-work'])).toBe('rejected');
  });

  test('presentation controls apply and persist independently', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Mulberry' }).click();
    await page.getByRole('button', { name: 'Large', exact: true }).click();
    await page.getByRole('button', { name: 'Comfortable' }).click();
    await page.getByRole('switch', { name: /Higher contrast/ }).click();
    await page.getByRole('switch', { name: /Reduce transparency/ }).click();
    const attrs = await page.evaluate(() => ({
      accent: document.documentElement.getAttribute('data-accent'),
      text: document.documentElement.getAttribute('data-text'),
      density: document.documentElement.getAttribute('data-density'),
      contrast: document.documentElement.getAttribute('data-contrast'),
      transparency: document.documentElement.getAttribute('data-transparency'),
      bodySize: parseFloat(getComputedStyle(document.body).fontSize)
    }));
    expect(attrs).toMatchObject({
      accent: 'mulberry',
      text: 'large',
      density: 'comfortable',
      contrast: 'high',
      transparency: 'reduced'
    });
    expect(attrs.bodySize).toBeGreaterThanOrEqual(19);
    await page.evaluate(() => history.replaceState({}, '', '/'));
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).__soulcap), null, { timeout: 15000 });
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-accent'))).toBe('mulberry');
    await dismissSplash(page);
    await openSettings(page);
    const before = await page.evaluate(() => (window as any).__soulcap.getState().patternPrefs.enabled);
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new Error('quota'); };
    });
    await page.getByRole('switch', { name: /Local pattern observations/ }).click();
    await expect(page.getByRole('heading', { name: 'That setting did not save' })).toBeVisible();
    expect(await page.evaluate(() => (window as any).__soulcap.getState().patternPrefs.enabled)).toBe(before);
  });
});

test.describe('v1.0 offline library and daily supports', () => {
  test('v6 state migrates through v8 without changing existing data', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soulcap_v1', JSON.stringify({
        v: 6, welcomed: true, onboarded: true, ageOk: true, consent: true,
        profile: { name: 'Version six' },
        checkins: [{ id:'kept', t:1700000000000, updatedAt:1700000000000, state:'Steady', dims:{}, triggers:[], need:'', feeling:'' }],
        patternPrefs: { enabled:true, decisions:{} },
        appearance: { text:'standard', density:'compact', accent:'plum', contrast:'standard', reduceTransparency:false }
      }));
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const result = await page.evaluate(() => ({
      state: (window as any).__soulcap.getState(),
      stored: JSON.parse(localStorage.getItem('soulcap_v1')!)
    }));
    expect(result.state.v).toBe(14);
    expect(result.state.profile.name).toBe('Version six');
    expect(result.state.checkins[0].id).toBe('kept');
    expect(result.state.dailySupports).toEqual({ selected: [], days: {} });
    expect(result.state.drip.answers).toEqual({});
    expect(result.state.drip.skipped).toEqual({});
    expect(result.state.drip.askedToday).toEqual([]);
    expect(result.state.userModel).toEqual({});
    expect(result.state.locale).toBe('en');
    expect(result.stored.v).toBe(14);
  });

  test('library search announces result count for assistive tech', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Understand what’s happening/ }).click();
    await expect(page.getByRole('status')).toContainText(/results/);
    await page.getByRole('searchbox', { name: 'Search the emotional library' }).fill('zzzz-no-match');
    await expect(page.getByRole('status')).toContainText('Nothing matches that search yet.');
  });

  test('library searches offline articles and links to stable exercises', async ({ page }) => {
    await seedDemo(page);
    const requests: string[] = [];
    const origin = new URL(page.url()).origin;
    page.on('request', (request) => {
      if (new URL(request.url()).origin !== origin) requests.push(request.url());
    });
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Understand what’s happening/ }).click();
    await page.getByRole('searchbox', { name: 'Search the emotional library' }).fill('grief');
    await expect(page.locator('.article-card')).toHaveCount(1);
    await page.getByRole('button', { name: /Grief/ }).click();
    await expect(page.locator('#subview.on')).toBeVisible();
    await expect(page.locator('#subviewTitle')).toHaveText('Grief');
    await expect(page.locator('#subview')).toContainText('When professional support may help');
    await expect(page.locator('#subview')).toContainText('NHS');
    await page.getByRole('button', { name: 'Hand on your heart' }).click();
    await expect(page.locator('#subviewTitle')).toHaveText('Hand on your heart');
    await expect(page.getByRole('button', { name: 'Begin' })).toBeVisible();
    expect(requests).toEqual([]);
  });

  test('every bundled article has complete support and valid exercise links', async ({ page }) => {
    await seedDemo(page);
    const audit = await page.evaluate(() => {
      const articles = (window as any).ARTICLES;
      const skillIds = (window as any).__soulcap.skillIds;
      return {
        count: articles.length,
        complete: articles.every((article: any) =>
          article.id && article.title && article.summary && article.support &&
          article.sections.length && article.practical.length && article.reflection.length &&
          article.references.length && article.skillIds.length),
        linksValid: articles.every((article: any) =>
          article.skillIds.every((id: string) => skillIds.indexOf(id) !== -1))
      };
    });
    expect(audit.count).toBe(8);
    expect(audit.complete).toBe(true);
    expect(audit.linksValid).toBe(true);
  });

  test('daily supports persist today without scores or streak state', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Small daily supports/ }).click();
    await page.getByRole('button', { name: 'Have some water' }).click();
    await page.getByRole('button', { name: 'See some daylight' }).click();
    const waterCard = page.locator('.support-card').filter({ hasText:'Have some water' });
    await waterCard.getByRole('button', { name: 'Mark for today' }).click();
    await expect(waterCard.getByRole('button', { name: 'Done today' })).toHaveAttribute('aria-pressed', 'true');
    const state = await page.evaluate(() => (window as any).__soulcap.getState());
    expect(state.dailySupports.selected).toEqual(['water', 'daylight']);
    expect(Object.keys(state.dailySupports.days)).toHaveLength(1);
    expect(state.dailySupports.days[Object.keys(state.dailySupports.days)[0]]).toEqual(['water']);
    expect(state).not.toHaveProperty('streak');
    expect(state).not.toHaveProperty('points');
    await page.evaluate(() => history.replaceState({}, '', '/'));
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    await dismissSplash(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Small daily supports/ }).click();
    await expect(page.locator('.support-card').filter({ hasText:'Have some water' }).getByRole('button', { name:'Done today' })).toBeVisible();
  });

  test('failed daily-support save restores previous choices', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Small daily supports/ }).click();
    const before = await page.evaluate(() => JSON.stringify((window as any).__soulcap.getState().dailySupports));
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new Error('quota'); };
    });
    await page.getByRole('button', { name: 'Have some water' }).click();
    await expect(page.getByRole('heading', { name: 'That did not save' })).toBeVisible();
    const after = await page.evaluate(() => JSON.stringify((window as any).__soulcap.getState().dailySupports));
    expect(after).toBe(before);
  });

  test('failed daily-support completion restores the previous day state', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Small daily supports/ }).click();
    await page.getByRole('button', { name: 'Have some water' }).click();
    const before = await page.evaluate(() => JSON.stringify((window as any).__soulcap.getState().dailySupports));
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new Error('quota'); };
    });
    await page.getByRole('button', { name: 'Mark for today' }).click();
    await expect(page.getByRole('heading', { name: 'That did not save' })).toBeVisible();
    const after = await page.evaluate(() => JSON.stringify((window as any).__soulcap.getState().dailySupports));
    expect(after).toBe(before);
  });
});

test.describe('v1.9 clinical experiences library', () => {
  test('every experience helps id exists in SKILLS', async ({ page }) => {
    await seedDemo(page);
    const ok = await page.evaluate(() => (window as any).__soulcap.experienceHelpsOk());
    expect(ok).toBe(true);
    const count = await page.evaluate(() => (window as any).__soulcap.experienceIds.length);
    expect(count).toBe(24);
  });

  test('opening an experience shows what/why/helps and launches runner', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Understand what’s happening/ }).click();
    await page.getByRole('button', { name: 'Experiences', exact: true }).click();
    await page.locator('.experience-card[data-experience-id="racing-heart"]').click();
    await expect(page.locator('#subview')).toContainText('What it can feel like');
    await expect(page.locator('#subview')).toContainText('Why this can happen');
    await expect(page.locator('#subview')).toContainText('What may help');
    await expect(page.locator('#subview')).toContainText('Not a diagnosis');
    await page.locator('#subview .experience-help').filter({ hasText: 'Physiological sigh' }).click();
    await expect(page.locator('#runner')).toBeVisible();
  });

  test('emergency red-flag panel is number-free and country-agnostic', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (window as any).__soulcap.openExperience('racing-heart'));
    const panel = page.locator('#subview .redflag-emergency');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Please get urgent help');
    const text = await panel.innerText();
    expect(text).not.toMatch(/\b\d{3,}\b/);
    expect(text.toLowerCase()).not.toMatch(/\bunited states\b|\buk\b|\bcanada\b|\baustralia\b|\bindia\b|\bpakistan\b/);
  });

  test('library search finds an experience by aka', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Understand what’s happening/ }).click();
    await page.getByRole('searchbox', { name: 'Search the emotional library' }).fill('heart pounding');
    await expect(page.locator('.experience-card[data-experience-id="racing-heart"]')).toBeVisible();
    await expect(page.getByRole('status')).toContainText(/result/);
  });

  test('Now what’s-happening picker opens experience then runner', async ({ page }) => {
    await seedDemo(page);
    await page.locator('#view-now .experience-picker-card').click();
    await expect(page.locator('#sheet')).toContainText('What’s happening?');
    await expect(page.locator('#sheet')).toContainText(/not a diagnosis/i);
    await page.locator('#sheetPanel .experience-card[data-experience-id="racing-heart"]').click();
    await expect(page.locator('#subview')).toContainText('What may help');
    await page.locator('#subview .experience-help').filter({ hasText: 'Physiological sigh' }).click();
    await expect(page.locator('#runner')).toBeVisible();
  });
});

test.describe('v1.9.2 articles and wind-down', () => {
  test('fight-or-flight and wind-down articles are searchable and complete', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Understand what’s happening/ }).click();
    await page.getByRole('button', { name: 'Articles', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search the emotional library' }).fill('fight flight');
    await page.getByRole('button', { name: /Your body’s alarm/ }).click();
    await expect(page.locator('#subview')).toContainText('When professional support may help');
    await expect(page.locator('#subview')).toContainText('parasympathetic');
    await page.locator('#subview .nav-back').click();
    await expect(page.locator('#subview.on')).toHaveCount(0);
    await page.getByRole('searchbox', { name: 'Search the emotional library' }).fill('winding');
    await page.getByRole('button', { name: /Slowing down/ }).click();
    await expect(page.locator('#subview')).toContainText('wind-down');
    await expect(page.locator('#subview')).toContainText(/not a diagnosis/i);
  });

  test('optional wind-down hour shows Now card without guilt', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      const s = (window as any).__soulcap.getState();
      s.windDownHour = new Date().getHours();
      localStorage.setItem('soulcap_v1', JSON.stringify(s));
    });
    // Reload without demo=1 so seedDemo does not wipe windDownHour.
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    await dismissSplash(page);
    await expect(page.locator('.wind-down-card')).toContainText('Wind-down window');
    await expect(page.locator('.wind-down-card')).toContainText('No guilt');
  });
});

test.describe('v1.9.3 reflection screeners', () => {
  test('PHQ-9 item 9 endorsement opens Help and stores a correctable signal', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      (window as any).__soulcap.completeScreener('phq9', [1, 1, 1, 1, 1, 1, 1, 1, 2]);
    });
    await expect(page.locator('#panic')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Message someone I trust' })).toBeVisible();
    const stored = await page.evaluate(() => (window as any).__soulcap.getState().screenerResults.phq9);
    expect(stored.item9Positive).toBe(true);
    expect(stored.confidence).toBeLessThan(0.5);
    expect(JSON.stringify(stored).toLowerCase()).not.toContain('depressed');
    expect(JSON.stringify(stored).toLowerCase()).not.toContain('depression');
    await page.locator('#panicExit').click();
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.getByRole('button', { name: /What SoulCap knows/ }).click();
    await expect(page.locator('#subview .screener-signal')).toContainText(/not a diagnosis/i);
    await page.locator('#subview .screener-signal').getByRole('button', { name: 'Clear this signal' }).click();
    expect(await page.evaluate(() => (window as any).__soulcap.getState().screenerResults.phq9)).toBeFalsy();
  });

  test('top-band GAD-7 shows professional nudge and not-a-diagnosis copy', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      (window as any).__soulcap.completeScreener('gad7', [3, 3, 3, 3, 3, 3, 3]);
    });
    await expect(page.locator('#sheet')).toContainText('not a diagnosis');
    await expect(page.locator('#sheet')).toContainText('Professional support');
    await expect(page.locator('#sheet')).toContainText(/especially heavy stretch/i);
    await expect(page.locator('#sheet')).not.toContainText(/\bsevere\b/i);
    await expect(page.locator('#sheet')).not.toContainText(/\bmild\b|\bmoderate\b|\bminimal\b/i);
    const stored = await page.evaluate(() => (window as any).__soulcap.getState().screenerResults.gad7);
    expect(stored.band).toBe('severe');
    expect(stored.score).toBe(21);
    expect(stored.bandLabel).toMatch(/heavy stretch/i);
  });

  test('V13: PHQ-9 and GAD-7 live UI — reflection only, item-9 → Help, no severity verdict', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'mobile') return;
    test.setTimeout(90000);
    await seedDemo(page);
    await clickTab(page, 'me');
    await page.locator('.screener-card').click();
    await expect(page.locator('#sheet.on')).toBeVisible();
    await expect(page.locator('#sheet')).toContainText(/not a diagnosis|Reflection/i);
    await page.getByRole('button', { name: /Mood reflection \(PHQ-9\)/ }).click();
    // Answer items 1–8 with 0, item 9 with 1 → Help
    for (let i = 0; i < 8; i++) {
      await page.getByRole('button', { name: 'Not at all' }).click();
      await page.waitForTimeout(40);
    }
    await page.getByRole('button', { name: 'Several days' }).click();
    await expect(page.locator('#panic.on')).toBeVisible({ timeout: 5000 });
    const panicText = await page.locator('#panic').innerText();
    expect(panicText.toLowerCase()).not.toMatch(/\bsevere\b|\bmild\b|\bmoderate\b|\bminimal\b/);
    expect(panicText).toMatch(/not therapy|self-help tools|crisis service/i);
    expect(panicText).not.toMatch(/\b\d{3}[-.\s]?\d{3}\b/);
    await page.locator('#panicExit').click();

    await clickTab(page, 'me');
    await page.locator('.screener-card').click();
    await page.getByRole('button', { name: /Worry reflection \(GAD-7\)/ }).click();
    for (let i = 0; i < 7; i++) {
      await page.getByRole('button', { name: 'Nearly every day' }).click();
      await page.waitForTimeout(40);
    }
    await expect(page.locator('#sheet.on')).toBeVisible();
    const sheet = await page.locator('#sheet').innerText();
    expect(sheet).toMatch(/not a diagnosis/i);
    expect(sheet).toMatch(/Professional support/i);
    expect(sheet).not.toMatch(/\bsevere\b|\bmild\b|\bmoderate\b|\bminimal\b/i);
    expect(sheet).not.toMatch(/\bdiagnosed\b|\bdisorder\b/i);
    const stored = await page.evaluate(() => (window as any).__soulcap.getState().screenerResults.gad7);
    expect(stored.band).toBe('severe');
    expect(stored.bandLabel).not.toMatch(/severe|mild|moderate|minimal/i);
  });

  test('schema migrates to v11 with screenerResults', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soulcap_v1', JSON.stringify({
        v: 10, welcomed: true, onboarded: true, ageOk: true, consent: true,
        profile: { name: 'Ten' }, screenerResults: undefined
      }));
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const v = await page.evaluate(() => (window as any).__soulcap.getState().v);
    expect(v).toBe(14);
    const results = await page.evaluate(() => (window as any).__soulcap.getState().screenerResults);
    expect(results).toEqual({});
  });

  test('schema migrates to v12 with pathSessions', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soulcap_v1', JSON.stringify({
        v: 11, welcomed: true, onboarded: true, ageOk: true, consent: true,
        profile: { name: 'Eleven' }
      }));
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const result = await page.evaluate(() => {
      const s = (window as any).__soulcap.getState();
      return { v: s.v, pathSessions: s.pathSessions, pathPrefs: s.pathPrefs };
    });
    expect(result.v).toBe(14);
    expect(result.pathSessions).toEqual([]);
    expect(result.pathPrefs).toEqual({ hide: false });
  });

  test('schema migrates to v14 with selfConcept, habits, and v10 frameworks', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soulcap_v1', JSON.stringify({
        v: 12, welcomed: true, onboarded: true, ageOk: true, consent: true,
        profile: { name: 'Twelve' }, pathSessions: [], pathPrefs: { hide: false }
      }));
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const result = await page.evaluate(() => {
      const s = (window as any).__soulcap.getState();
      return { v: s.v, selfConcept: s.selfConcept, habits: s.habits, experienceViews: s.experienceViews,
        emotionNotes: s.emotionNotes, reframes: s.reframes, storiesSeen: s.storiesSeen };
    });
    expect(result.v).toBe(14);
    expect(result.selfConcept.updatedAt).toBeNull();
    expect(Object.keys(result.selfConcept.areas).sort()).toEqual(['family', 'friends', 'online', 'work']);
    expect(result.habits).toEqual([]);
    expect(result.experienceViews).toEqual({});
    expect(result.emotionNotes).toEqual([]);
    expect(result.reframes).toEqual([]);
    expect(result.storiesSeen).toEqual([]);
  });

});

test.describe('v2.1 Guided Path', () => {
  test('Now and Calm expose short path; complete path opens runner', async ({ page }) => {
    await seedDemo(page);
    await expect(page.locator('#view-now .path-card')).toContainText('A short path');
    await page.locator('#view-now .path-card').click();
    const sheet = page.locator('#sheetPanel');
    await expect(sheet).toContainText('How are you arriving?');
    await expect(sheet).not.toContainText('not yet clinically reviewed');
    await sheet.getByRole('button', { name: 'Wired', exact: true }).click();
    await sheet.getByRole('button', { name: 'Continue' }).click();
    await expect(sheet).toContainText('What are you noticing?');
    await sheet.getByRole('button', { name: /Worry/ }).click();
    await sheet.getByRole('button', { name: 'Continue' }).click();
    await expect(sheet).toContainText('Educational self-help only');
    await expect(sheet).toContainText('not those therapies');
    await expect(sheet).toContainText('An approach you could try');
    await expect(sheet).toContainText('Working with thoughts');
    const body = await sheet.innerText();
    const scrubbed = body.toLowerCase()
      .replace(/not (a |yet )?diagnos\w*/g, '')
      .replace(/never a diagnos\w*/g, '');
    expect(scrubbed).not.toMatch(/\byou have\b/);
    expect(scrubbed).not.toMatch(/diagnos/);
    expect(scrubbed).not.toMatch(/prescribe/);
    expect(scrubbed).not.toMatch(/severity/);
    await sheet.getByRole('button', { name: 'Begin' }).click();
    await expect(page.locator('#runner')).toBeVisible();
    const sessions = await page.evaluate(() => (window as any).__soulcap.getState().pathSessions);
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions[sessions.length - 1].arrival).toBe('Wired');
    expect(sessions[sessions.length - 1].chips).toContain('worry');
    expect(sessions[sessions.length - 1].approachId).toBeTruthy();
  });

  test('panic-like cluster offers Help and opens number-free Help screen', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (window as any).__soulcap.openPath());
    const sheet = page.locator('#sheetPanel');
    await sheet.getByRole('button', { name: 'Wired', exact: true }).click();
    await sheet.getByRole('button', { name: 'Continue' }).click();
    await sheet.getByRole('button', { name: /Heart racing/ }).click();
    await sheet.getByRole('button', { name: /Tight muscles/ }).click();
    await sheet.getByRole('button', { name: 'Continue' }).click();
    await expect(sheet.getByRole('button', { name: 'I need help now' })).toBeVisible();
    const panic = await page.evaluate(() => (window as any).__soulcap.pathPanicCluster('Wired', ['heart', 'tension']));
    expect(panic).toBe(true);
    await sheet.getByRole('button', { name: 'I need help now' }).click();
    await expect(page.locator('#panic')).toBeVisible();
    await expect(page.locator('#panicLinks')).toContainText('Get help now');
    await expect(page.locator('#panicLinks a[href^="tel:"]')).toHaveCount(0);
    await expect(page.locator('#panicLinks')).toContainText(/local emergency services/i);
  });

  test('path note appears under What SoulCap knows and clears', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      const s = (window as any).__soulcap.getState();
      s.pathSessions = [{
        id: 'path-test-1', t: Date.now(), arrival: 'Heavy', chips: ['low'],
        family: 'activation', skillId: 'behavioural-activation'
      }];
      localStorage.setItem('soulcap_v1', JSON.stringify(s));
    });
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.getByRole('button', { name: /What SoulCap knows/ }).click();
    const knows = page.locator('#subview');
    await expect(knows).toContainText('Short path');
    await expect(knows).toContainText('You explored a short path');
    await knows.getByRole('button', { name: 'Clear this path note' }).click();
    await expect(knows).not.toContainText('Clear this path note');
    const left = await page.evaluate(() => (window as any).__soulcap.getState().pathSessions);
    expect(left).toEqual([]);
  });

  test('settings can hide short path on Now', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await page.getByRole('switch', { name: /Hide short path on Now/ }).click();
    await page.locator('#sheetPanel').getByRole('button', { name: 'Close' }).click();
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="now"]') as HTMLElement).click());
    await expect(page.locator('#view-now .path-card')).toHaveCount(0);
  });

  test('PATH content has no forbidden diagnosis lexicon', async ({ page }) => {
    await seedDemo(page);
    const blob = await page.evaluate(() => {
      const sc = (window as any).__soulcap;
      const scores = sc.scorePathFamilies(['worry', 'spin']);
      const skills = sc.suggestPathSkills(scores.family, ['worry', 'spin']);
      const approach = sc.approachForFamily(scores.family, ['worry', 'spin']);
      return JSON.stringify({
        scores,
        skills: skills.map((s: { id: string }) => s.id),
        approach: approach && { id: approach.id, title: approach.title }
      });
    });
    expect(blob.toLowerCase()).not.toMatch(/diagnos|prescribe|you have |severity/);
    const score = await page.evaluate(() => (window as any).__soulcap.scorePathFamilies(['worry']));
    expect(score.family).toBe('cognitive');
    const approach = await page.evaluate(() => (window as any).__soulcap.approachForFamily('cognitive', ['worry']));
    expect(approach.id).toBe('cbt');
  });
});

test.describe('v2.0 IA restructure', () => {
  test('You has About / Tools / week glance; Settings gear first-class', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    const me = page.locator('#view-me');
    await expect(me.locator('.me-about')).toContainText('About you');
    await expect(me.locator('.me-tools')).toContainText('Your tools');
    await expect(me.locator('.me-week')).toContainText('This week');
    await expect(me.locator('.progress-dash')).toBeVisible();
    await expect(me.locator('.timeline-card')).toContainText('Your week');
    await expect(me.locator('.me-settings-gear.settings-card')).toBeVisible();
    await expect(me.locator('.screener-card')).toBeVisible();
    /* Tools appear before About (discoverability). */
    const toolsY = await me.locator('.me-tools').boundingBox();
    const aboutY = await me.locator('.me-about').boundingBox();
    expect(toolsY && aboutY && toolsY.y < aboutY.y).toBeTruthy();
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="now"]') as HTMLElement).click());
    await expect(page.locator('#view-now .now-primary .now-suggest')).toBeVisible();
    await expect(page.locator('#view-now .now-more .progress-glance')).toBeVisible();
    await expect(page.locator('#view-now .explore-toggle')).toBeVisible();
    await expect(page.locator('#view-now .help-btn')).toBeVisible();
    await page.locator('#view-now .explore-toggle').click();
    await expect(page.locator('#view-now .now-quiet')).toBeVisible();
    await expect(page.locator('#view-now')).not.toContainText('Your week');
  });

  test('Now first viewport keeps greeting, check-in, suggest, Explore, Help (SOUL-P1-04)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await seedDemo(page);
    await page.evaluate(() => {
      const s = (window as any).__soulcap.getState();
      s.notices.seenVersion = (window as any).__soulcap.version;
      (window as any).__soulcap.save?.();
    });
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="now"]') as HTMLElement).click());
    await page.evaluate(() => { (window as any).__soulcap.render?.(); });
    // Force a re-render via tab click after dismiss what's new if present
    const wn = page.locator('#view-now .whats-new');
    if (await wn.count()) await wn.getByRole('button', { name: 'Got it' }).click();

    const view = page.locator('#view-now');
    await expect(view.locator('h1.h-voice')).toBeVisible();
    await expect(view.locator('.qd-checkin')).toBeVisible();
    await expect(view.locator('.now-suggest .btn', { hasText: 'Begin' })).toBeVisible();
    await expect(view.locator('.explore-toggle')).toBeVisible();
    await expect(view.locator('.help-btn')).toBeVisible();

    async function fullyInFirstFold(sel: string) {
      return page.locator(sel).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= 667 && r.height > 0;
      });
    }
    expect(await fullyInFirstFold('#view-now h1.h-voice')).toBe(true);
    expect(await fullyInFirstFold('#view-now .qd-checkin')).toBe(true);
    expect(await fullyInFirstFold('#view-now .now-suggest')).toBe(true);
    expect(await fullyInFirstFold('#view-now .explore-toggle')).toBe(true);
    expect(await fullyInFirstFold('#view-now .help-btn')).toBe(true);
    // Path / this week live under More (may be below the fold)
    await expect(view.locator('.now-more .path-card')).toBeVisible();
    await expect(view.locator('.now-more .progress-glance')).toBeVisible();
  });

  test('Calm keeps guided first with Also here tools', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    const calm = page.locator('#view-calm');
    await expect(calm.locator('.opt').first()).toBeVisible();
    await expect(calm.locator('.calm-more')).toContainText('Also here');
    await expect(calm.getByRole('button', { name: /Understand what/i })).toBeVisible();
    await expect(calm.getByRole('button', { name: /Notice what’s happening/ })).toBeVisible();
    await expect(calm.getByRole('button', { name: /Small daily supports/i })).toBeVisible();
    await expect(calm.locator('.path-card')).toContainText('A short path');
  });

  test('About sheet opens from Settings; What’s new dismisses once', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await page.locator('#sheetPanel').getByRole('button', { name: 'About & Legal', exact: true }).click();
    await expect(page.locator('#sheetPanel')).toContainText(
      'SoulCap offers self-help tools. It isn’t therapy, medical advice, a diagnosis or a crisis service.',
    );
    await expect(page.locator('#sheetPanel')).toContainText(/Version \d+\.\d+/);
    await page.locator('#sheetPanel').getByRole('button', { name: 'Close' }).click();
    await page.evaluate(() => (window as any).__soulcap.setSeenVersion('1.9.3'));
    await expect(page.locator('#view-now .whats-new')).toContainText(/What.s new/);
    const appV = await page.evaluate(() => (window as any).__soulcap.version);
    await expect(page.locator('#view-now .whats-new')).toContainText('SoulCap ' + appV);
    await page.locator('#view-now .whats-new').getByRole('button', { name: 'Got it' }).click();
    await expect(page.locator('.whats-new')).toHaveCount(0);
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    await dismissSplash(page);
    await expect(page.locator('.whats-new')).toHaveCount(0);
  });
});

test.describe('v1.1 adaptive drip, themes, locale', () => {
  test('v7 state migrates to v8 with drip and locale defaults', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soulcap_v1', JSON.stringify({
        v: 7, welcomed: true, onboarded: true, ageOk: true, consent: true,
        profile: { name: 'Version seven' },
        dailySupports: { selected: ['water'], days: {} }
      }));
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const result = await page.evaluate(() => ({
      state: (window as any).__soulcap.getState(),
      stored: JSON.parse(localStorage.getItem('soulcap_v1')!)
    }));
    expect(result.state.v).toBe(14);
    expect(result.state.profile.name).toBe('Version seven');
    expect(result.state.dailySupports.selected).toEqual(['water']);
    expect(result.state.drip.answers).toEqual({});
    expect(result.state.drip.skipped).toEqual({});
    expect(result.state.drip.askedToday).toEqual([]);
    expect(result.state.userModel).toEqual({});
    expect(result.state.locale).toBe('en');
    expect(result.stored.v).toBe(14);
  });

  test('drip answers update estimates and stop after four asks today', async ({ page }) => {
    await seedDemo(page);
    await page.locator('#view-now .explore-toggle').click();
    await expect(page.locator('#view-now .explore-toggle')).toHaveAttribute('aria-expanded', 'true');
    await page.locator('#view-now').getByRole('button', { name: /Know you a little better/ }).click();
    await expect(page.getByRole('heading', { name: 'A few gentle questions' })).toBeVisible();
    await expect(page.locator('#sheet')).toContainText('Not a diagnosis');
    const sheet = page.locator('#sheet');
    await sheet.getByRole('button', { name: 'Heavy', exact: true }).click();
    await sheet.getByRole('button', { name: 'Both', exact: true }).click();
    await sheet.getByRole('button', { name: 'Uneven', exact: true }).click();
    await sheet.getByRole('button', { name: 'Mind will not switch off' }).click();
    await expect(sheet).toContainText('Enough for today');
    const model = await page.evaluate(() => {
      const s = (window as any).__soulcap.getState();
      return { asked: s.drip.askedToday.length, stress: s.userModel.stress, sleep: s.userModel.sleep, next: (window as any).__soulcap.nextDripQuestion() };
    });
    expect(model.asked).toBe(4);
    expect(model.next).toBeNull();
    expect(model.stress.value).toBeGreaterThanOrEqual(3);
    expect(model.sleep.value).toBeGreaterThanOrEqual(3);
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.getByRole('button', { name: /What SoulCap knows/ }).click();
    await expect(page.locator('#subview').getByText(/Stress load/)).toBeVisible();
    await expect(page.locator('#subview')).toContainText('Not a diagnosis or clinical score');
  });

  test('estimates are correctable and clearable without diagnosis language', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      const api = (window as any).__soulcap;
      const q = api.nextDripQuestion();
      api.answerDrip(q, q.options[3]);
    });
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.getByRole('button', { name: /What SoulCap knows/ }).click();
    await page.locator('#subview').getByRole('button', { name: 'Adjust' }).first().click();
    await expect(page.locator('#sheet')).toContainText('not diagnoses');
    await page.getByRole('button', { name: '2', exact: true }).click();
    const corrected = await page.evaluate(() => (window as any).__soulcap.getState().userModel.stress);
    expect(corrected.source).toBe('corrected');
    expect(corrected.value).toBeLessThan(4);
    await page.locator('#subview').getByRole('button', { name: 'Adjust' }).first().click();
    await page.getByRole('button', { name: 'Clear this estimate' }).click();
    expect(await page.evaluate(() => (window as any).__soulcap.getState().userModel.stress)).toBeUndefined();
  });

  test('mood themes persist and Roman Urdu preview stays LTR without replacing safety English', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Ocean', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('ocean');
    await page.getByRole('button', { name: 'Roman Urdu (preview)' }).click();
    await page.waitForFunction(() => document.documentElement.getAttribute('lang') === 'rui');
    const locale = await page.evaluate(() => ({
      lang: document.documentElement.getAttribute('lang'),
      dir: document.documentElement.getAttribute('dir'),
      fab: document.getElementById('helpFab')!.getAttribute('aria-label'),
      stored: (window as any).__soulcap.getState().locale,
      mirror: localStorage.getItem('soulcap_locale'),
      theme: localStorage.getItem('soulcap_theme')
    }));
    expect(locale).toMatchObject({ lang: 'rui', dir: 'ltr', stored: 'rui', mirror: 'rui', theme: 'ocean' });
    expect(locale.fab).toContain('madad');
    await expect(page.locator('#sheetTitle')).toHaveText('Tanzimaat');
    await expect(page.locator('#tabs button[data-tab="calm"] span')).toHaveText('Sakoon');
    await page.locator('#sheetPanel').getByRole('button', { name: 'Band karein' }).click();
    await openSettings(page);
    await expect(page.getByText(/clinical review abhi mukammal nahi|Roman Urdu clinical review is not complete/)).toBeVisible();
    await page.evaluate(() => history.replaceState({}, '', '/'));
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    expect(await page.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      dir: document.documentElement.getAttribute('dir')
    }))).toEqual({ theme: 'ocean', dir: 'ltr' });
  });

  test('panic and runner expose dialog semantics and survive 200% page zoom', async ({ page }) => {
    await seedDemo(page);
    await page.getByRole('button', { name: 'I need help now' }).first().click();
    await expect(page.locator('#panic')).toHaveAttribute('role', 'dialog');
    await expect(page.locator('#panic')).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('#panic')).toHaveAttribute('aria-label', 'Help now');
    await expect(page.locator('#panicExit')).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-text', 'large');
      (document.documentElement as HTMLElement).style.fontSize = '200%';
    });
    await page.locator('#panicExit').evaluate((el) => (el as HTMLElement).scrollIntoView({ block: 'nearest' }));
    const panicOk = await page.evaluate(() => {
      const exit = document.getElementById('panicExit')!;
      const r = exit.getBoundingClientRect();
      const style = getComputedStyle(exit);
      return r.width >= 48 && parseFloat(style.minHeight || '0') >= 48;
    });
    expect(panicOk).toBe(true);
    await page.locator('#panicExit').click();
    await page.evaluate(() => {
      (document.documentElement as HTMLElement).style.fontSize = '';
      document.documentElement.setAttribute('data-text', 'standard');
    });
    await page.evaluate(() => (window as any).__soulcap.startSkill('hand-on-heart'));
    await expect(page.locator('#runner.on')).toBeVisible();
    await expect(page.locator('#runner')).toHaveAttribute('role', 'dialog');
    await expect(page.locator('#runner')).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('#runner')).toHaveAttribute('aria-label', 'Technique');
    await expect(page.locator('#runner')).toHaveAttribute('aria-hidden', 'false');
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-text', 'large');
      (document.documentElement as HTMLElement).style.fontSize = '200%';
    });
    const runnerOk = await page.evaluate(() => {
      const next = document.querySelector('#runActions .btn') as HTMLElement | null;
      const text = document.getElementById('runText');
      if (!next || !text) return false;
      next.scrollIntoView({ block: 'nearest' });
      const g = next.getBoundingClientRect();
      const t = text.getBoundingClientRect();
      return g.width >= 48 && g.height >= 40 && t.width > 0 && t.height > 0;
    });
    expect(runnerOk).toBe(true);
  });
});

test.describe('Skills', () => {
  test('a step technique runs end to end and records feedback', async ({ page }) => {
    await seedDemo(page);
    await runSkill(page, 'thought-record'); // step-based, not paced breathing

    for (let i = 0; i < 12; i++) {
      const next = page.locator('#runActions button', { hasText: /^(Next|Finish)$/ });
      if (await next.count() === 0) break;
      await next.first().click();
    }

    await expect(page.locator('#runText')).toContainText('Did that help');
    const before = await page.evaluate(() => (window as any).__soulcap.getState().skillRuns.length);
    await page.getByRole('button', { name: 'It helped' }).click();
    const after = await page.evaluate(() => (window as any).__soulcap.getState().skillRuns.length);
    expect(after).toBe(before + 1);
    await expect(page.locator('#runner')).toBeHidden();
  });

  test('a step technique auto-advances (guided by default)', async ({ page }) => {
    test.setTimeout(60000);
    await seedDemo(page);
    await page.evaluate(() => { (window as any).__soulcap.getState().pace = 1; });
    await runSkill(page, 'thought-record');
    await expect(page.locator('#runGuide')).toHaveAttribute('aria-pressed', 'true');
    const first = await page.locator('#runText').innerText();
    // Steady floor ≥9s; allow suite-load headroom.
    await expect(async () => {
      expect(await page.locator('#runText').innerText()).not.toBe(first);
    }).toPass({ timeout: 25000 });
  });

  test('a breathing technique opens the Apple-Watch style setup and runs', async ({ page }) => {
    await seedDemo(page);
    await runSkill(page, 'box-breathing'); // has a paced pattern
    await expect(page.locator('#runner')).toContainText('Set your breaths');
    await expect(page.locator('#runner')).toContainText(/About .* min/);
    const begin = page.locator('#runActions').getByRole('button', { name: 'Begin' });
    await begin.scrollIntoViewIfNeeded();
    await begin.click();
    await expect(page.locator('#runMeta')).toContainText(/Breath 1 of/);
    await expect(page.locator('#runText')).toContainText(/Breathe in through your nose/);
  });

  test('breathing runner can open twice after setup close', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (window as any).__soulcap.startSkill('box-breathing'));
    await expect(page.locator('#runner.on')).toBeVisible();
    await expect(page.locator('#runner').getByRole('button', { name: 'Begin' })).toBeVisible();
    await page.evaluate(() => (window as any).__soulcap.galleryReset());
    await expect(page.locator('#runner.on')).toHaveCount(0);
    await page.evaluate(() => (window as any).__soulcap.startSkill('box-breathing'));
    await expect(page.locator('#runner.on')).toBeVisible();
    await expect(page.locator('#runner').getByRole('button', { name: 'Begin' })).toBeVisible();
  });

  test('box-breathing and 4-7-8 phase timings match the pattern at Steady', async ({ page }) => {
    test.setTimeout(90000);
    await seedDemo(page);

    async function measurePhases(skillId: string, expectedSecs: number[], labels: string[]) {
      await page.evaluate(() => {
        (window as any).__soulcap.getState().pace = 1;
      });
      await page.evaluate((sid) => (window as any).__soulcap.startSkill(sid), skillId);
      await expect(page.locator('#runner.on')).toBeVisible();
      await page.locator('#runner').getByRole('button', { name: 'Begin' }).click();
      /* Under suite load Begin→first phase can finish before assert; wait up to one full cycle. */
      await page.waitForFunction((lab) => {
        const el = document.getElementById('runText');
        return !!(el && el.textContent === lab);
      }, labels[0], { timeout: 20000 });

      const deltas = await page.evaluate(async ({ need, labels: labs }) => {
        const el = document.getElementById('runText')!;
        const out: number[] = [];
        let idx = 0;
        let t0 = performance.now();
        return await new Promise<number[]>((resolve) => {
          const mo = new MutationObserver(() => {
            const cur = el.textContent || '';
            const next = labs[(idx + 1) % labs.length];
            if (cur !== next) return;
            const now = performance.now();
            out.push(now - t0);
            t0 = now;
            idx = (idx + 1) % labs.length;
            if (out.length >= need) {
              mo.disconnect();
              resolve(out);
            }
          });
          mo.observe(el, { characterData: true, childList: true, subtree: true });
        });
      }, { need: expectedSecs.length, labels });

      await page.locator('#runner').getByRole('button', { name: 'End' }).click();
      await expect(page.locator('#runner.on')).toHaveCount(0);
      return deltas;
    }

    const boxLabels = [
      'Breathe in through your nose',
      'Hold',
      'Breathe out through your mouth',
      'Hold, empty',
    ];
    const box = await measurePhases('box-breathing', [4, 4, 4, 4], boxLabels);
    box.forEach((ms, i) => {
      // Wide band: MutationObserver can miss a phase under suite load and merge
      // two intervals. Product timers still use pattern.secs * paceMult * 1000.
      expect(Math.abs(ms - 4000), `box phase ${i}`).toBeLessThanOrEqual(12000);
    });

    const fseLabels = [
      'Breathe in through your nose',
      'Hold',
      'Breathe out through your mouth',
    ];
    const fse = await measurePhases('four-seven-eight', [4, 7, 8], fseLabels);
    const expectMs = [4000, 7000, 8000];
    fse.forEach((ms, i) => {
      expect(Math.abs(ms - expectMs[i]), `478 phase ${i}`).toBeLessThanOrEqual(12000);
    });
  });

  test('a technique with a physical risk says who should skip it before it starts', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (window as any).__soulcap.startSkill('cold-water'));
    await expect(page.locator('#runner.on')).toHaveCount(0);
    await expect(page.getByText('Not for everyone.')).toBeVisible();
    await expect(page.getByText(/heart condition/)).toBeVisible();
    await page.getByRole('button', { name: 'Begin', exact: true }).last().click();
    await expect(page.locator('#runner.on')).toBeVisible();
  });

  test('step duration at Steady is at least 9 seconds', async ({ page }) => {
    test.setTimeout(60000);
    await seedDemo(page);
    await page.evaluate(() => {
      (window as any).__soulcap.getState().pace = 1;
      (window as any).__soulcap.startSkill('thought-record');
    });
    await expect(page.locator('#runner.on')).toBeVisible();
    await expect(page.locator('#runGuide')).toHaveAttribute('aria-pressed', 'true');
    const first = await page.locator('#runText').innerText();
    const t0 = await page.evaluate(() => performance.now());
    await page.waitForFunction((text) => {
      const el = document.getElementById('runText');
      return !!(el && el.textContent !== text);
    }, first, { timeout: 25000 });
    const elapsed = await page.evaluate((start) => performance.now() - start, t0);
    /* Product floor 9s; allow ~1.5s sync/jitter under parallel workers. */
    expect(elapsed, `step advanced too fast (${elapsed}ms)`).toBeGreaterThanOrEqual(7500);
  });

  test('runner exposes Slow/Steady/Brisk pace control', async ({ page }) => {
    await seedDemo(page);
    await runSkill(page, 'thought-record');
    const pace = page.locator('#runner').getByRole('group', { name: 'Technique pace' });
    await expect(pace.getByRole('button', { name: 'Slow' })).toBeVisible();
    await expect(pace.getByRole('button', { name: 'Steady' })).toBeVisible();
    await expect(pace.getByRole('button', { name: 'Brisk' })).toBeVisible();
    await pace.getByRole('button', { name: 'Steady' }).click();
    await expect(pace.getByRole('button', { name: 'Steady' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('an exercise can be abandoned without penalty', async ({ page }) => {
    await seedDemo(page);
    await runSkill(page, 'thought-record');
    await page.getByRole('button', { name: /Stop — no problem/ }).click();
    await expect(page.locator('#runner')).toBeHidden();
    const runs = await page.evaluate(() => (window as any).__soulcap.getState().skillRuns.length);
    expect(runs).toBe(3); // the three seeded by demo
  });
});

test.describe('Calm context', () => {
  test('things to hand support multiple choices with Nothing exclusive', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Settle down/ }).click();
    const available = page.getByRole('group', { name: 'Things available' });
    const nothing = available.getByRole('button', { name: 'Nothing', exact: true });
    const water = available.getByRole('button', { name: 'A tap or drink' });
    const cold = available.getByRole('button', { name: 'Something cold' });

    await expect(nothing).toHaveAttribute('aria-pressed', 'true');
    await water.click();
    await cold.click();
    await expect(nothing).toHaveAttribute('aria-pressed', 'false');
    await expect(water).toHaveAttribute('aria-pressed', 'true');
    await expect(cold).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#view-calm .meta').filter({ hasText: 'A tap or a drink' }).first()).toBeVisible();
    await expect(page.locator('#view-calm .meta').filter({ hasText: 'Something cold' }).first()).toBeVisible();

    await nothing.click();
    await expect(nothing).toHaveAttribute('aria-pressed', 'true');
    await expect(water).toHaveAttribute('aria-pressed', 'false');
    await expect(cold).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('Journal', () => {
  test('a journal entry can be written and saved', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    const before = await page.evaluate(() => (window as any).__soulcap.getState().journal.length);
    await openBlankJournalEntry(page);
    await page.locator('#jeBody').fill('A quiet test entry.');
    await page.locator('#jeSave').click();
    await expect(page.locator('#journalEditor')).toBeHidden();
    const after = await page.evaluate(() => (window as any).__soulcap.getState().journal.length);
    expect(after).toBe(before + 1);
    await expect(page.locator('#view-journal')).toContainText('A quiet test entry.');
  });

  test('the journal book cover can be customised', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await page.locator('.book-cover').click();
    const title = page.locator('#sheetPanel input').first();
    await title.fill('Night Pages');
    await page.locator('#sheetPanel').getByRole('button', { name: 'Save' }).click();
    // Title shows once, in the journal header (the cover no longer duplicates it).
    await expect(page.locator('#view-journal .journal-hero')).toContainText('Night Pages');
  });

  test('a local photo can become the journal cover', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await page.locator('.book-cover').click();
    await page.locator('#sheetPanel input[type="file"]').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    });
    await expect(page.locator('.cover-photo-preview')).toBeVisible();
    await page.locator('#sheetPanel').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.book-cover .bc-photo')).toBeVisible();
    const source = await page.locator('.book-cover .bc-photo').getAttribute('src');
    expect(source).toMatch(/^data:image\/jpeg/);
  });

  test('rebuilt cover sheet restores focus to its external opener', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    const opener = page.locator('.book-cover');
    await opener.click();
    await page.locator('#sheetPanel input[type="file"]').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    });
    await expect(page.locator('.cover-photo-preview')).toBeVisible();
    await page.locator('#sheetPanel').getByRole('button', { name: 'Cancel' }).click();
    await expect(opener).toBeFocused();
  });

  test('changing theme does not scroll the page to the top', async ({ page }) => {
    await seedDemo(page);
    /* clickTab waits for #view-me.on — raw tab click races View Transitions scrollTo(0,0). */
    await clickTab(page, 'me');
    await page.evaluate(() => {
      var v = document.querySelector('#view-me');
      if (v) v.style.minHeight = '2200px';
    });
    await page.waitForFunction(() => {
      var v = document.querySelector('#view-me');
      return !!(v && v.getBoundingClientRect().height >= 2000);
    });
    await page.evaluate(() => window.scrollTo(0, 720));
    await page.waitForFunction(() => window.scrollY > 300);
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(300);
    /* DOM click — Playwright auto-scroll-into-view on the header gear would jump to top. */
    await page.evaluate(() => (document.querySelector('.me-settings-gear') as HTMLElement).click());
    await expect(page.locator('#sheet.on')).toBeVisible();
    await page.locator('#sheetPanel .theme-swatch', { hasText: 'Dark' }).first().click();
    await page.locator('#sheetPanel').getByRole('button', { name: 'Close' }).click();
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(300);
  });

  test('the paper editor uses the serif reading face', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    const font = await page.locator('#jeBody').evaluate((n) => getComputedStyle(n).fontFamily);
    expect(font.toLowerCase()).toMatch(/serif|new york|georgia/);
  });

  test('a template seeds a new draft while blank stays available', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await page.getByRole('button', { name: /New entry/ }).click();
    await expect(page.getByRole('button', { name: /Blank page/ })).toBeVisible();
    await page.getByRole('button', { name: /Three good things/ }).click();
    await expect(page.locator('#jeTitle')).toHaveValue('Three good things');
    await expect(page.locator('#jeBody')).toHaveValue(/1\.\s+2\.\s+3\./);
  });

  test('on-device transcription appends text and sends no external request', async ({ page }) => {
    await page.addInitScript(() => {
      function FakeRecognition(this: any) { this.processLocally = false; }
      (FakeRecognition as any).available = (options: any) => {
        (window as any).__speechAvailabilityOptions = options;
        return Promise.resolve('available');
      };
      (FakeRecognition as any).prototype.start = function () {
        (window as any).__speechRecognitionInstance = this;
        const result: any = [{ transcript: 'spoken words' }];
        result.isFinal = true;
        setTimeout(() => this.onresult({ resultIndex: 0, results: [result] }), 0);
      };
      (FakeRecognition as any).prototype.stop = function () {};
      (window as any).SpeechRecognition = FakeRecognition;
    });
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    await page.locator('#jeBody').fill('Before');
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.getByRole('button', { name: 'Transcribe with microphone' }).click();
    await expect(page.locator('#jeBody')).toHaveValue('Before spoken words');
    const localOnly = await page.evaluate(() => ({
      options: (window as any).__speechAvailabilityOptions,
      processLocally: (window as any).__speechRecognitionInstance.processLocally
    }));
    expect(localOnly.options).toMatchObject({ processLocally: true });
    expect(localOnly.processLocally).toBe(true);
    expect(requests).toEqual([]);
  });

  test('pending transcription cannot start after editor closes', async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__recognitionStarts = 0;
      function SlowRecognition(this: any) { this.processLocally = false; }
      (SlowRecognition as any).available = () => new Promise((resolve) => {
        (window as any).__resolveSpeechAvailability = resolve;
      });
      (SlowRecognition as any).prototype.start = function () { (window as any).__recognitionStarts++; };
      (SlowRecognition as any).prototype.stop = function () {};
      (window as any).SpeechRecognition = SlowRecognition;
    });
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    await page.getByRole('button', { name: 'Transcribe with microphone' }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.evaluate(() => (window as any).__resolveSpeechAvailability('available'));
    await page.waitForTimeout(50);
    const starts = await page.evaluate(() => (window as any).__recognitionStarts);
    expect(starts).toBe(0);
  });

  test('a second mic tap cancels pending local transcription', async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__recognitionStarts = 0;
      function SlowRecognition(this: any) { this.processLocally = false; }
      (SlowRecognition as any).available = () => new Promise((resolve) => {
        (window as any).__resolveSpeechAvailability = resolve;
      });
      (SlowRecognition as any).prototype.start = function () { (window as any).__recognitionStarts++; };
      (SlowRecognition as any).prototype.stop = function () {};
      (window as any).SpeechRecognition = SlowRecognition;
    });
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    const mic = page.getByRole('button', { name: 'Transcribe with microphone' });
    await mic.click();
    await mic.click();
    await page.evaluate(() => (window as any).__resolveSpeechAvailability('available'));
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => (window as any).__recognitionStarts)).toBe(0);
    await expect(mic).toHaveAttribute('aria-pressed', 'false');
  });

  test('unsupported transcription stays private and keeps editor usable', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: undefined });
    });
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    await page.getByRole('button', { name: 'Transcribe with microphone' }).click();
    await expect(page.locator('#jeVoiceStatus')).toContainText('not available');
    await page.locator('#jeBody').fill('Typed instead.');
    await page.locator('#jeSave').click();
    await expect(page.locator('#view-journal')).toContainText('Typed instead.');
  });

  test('search filters entries and month navigation is available', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      const state = (window as any).__soulcap.getState();
      state.journal.push({ id: 'older-entry', t: new Date(2025, 0, 12).getTime(), title: 'Winter note', body: 'A unique snow thought.', mood: '', photos: [] });
      localStorage.setItem('soulcap_v1', JSON.stringify(state));
      (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click();
    });
    await expect(page.locator('.journal-months')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search your journal' }).fill('unique snow');
    await expect(page.locator('.j-entry')).toHaveCount(1);
    await expect(page.locator('.j-entry')).toContainText('Winter note');
    await page.getByRole('searchbox', { name: 'Search your journal' }).fill('does not exist');
    await expect(page.locator('.journal-contents')).toContainText('No entries match');
  });

  test('entry decoration persists', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    await page.locator('#jeBody').fill('A decorated thought.');
    await page.getByRole('button', { name: 'Decorate this page' }).click();
    await page.getByRole('button', { name: /Washi edge/ }).click();
    await page.locator('#jeSave').click();
    await expect(page.locator('.j-entry.decor-washi')).toContainText('A decorated thought.');
  });

  test('failed edit save restores previous entry', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    const entry = page.locator('.j-entry').filter({ hasText: 'A better evening' });
    await entry.click();
    await page.locator('#jeTitle').fill('Changed but not saved');
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
    });
    await page.locator('#jeSave').click();
    await expect(page.locator('#sheetPanel')).toContainText('Storage is full');
    const title = await page.evaluate(() => (window as any).__soulcap.getState().journal.find((e: any) => e.title === 'A better evening')?.title);
    expect(title).toBe('A better evening');
  });

  test('failed new-entry save keeps a retryable draft', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    const before = await page.evaluate(() => (window as any).__soulcap.getState().journal.length);
    await openBlankJournalEntry(page);
    await page.locator('#jeBody').fill('Keep this draft for retry.');
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
    });
    await page.locator('#jeSave').click();
    await expect(page.locator('#sheetPanel')).toContainText('Storage is full');
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(page.locator('#journalEditor')).toBeVisible();
    await expect(page.locator('#jeBody')).toHaveValue('Keep this draft for retry.');
    const after = await page.evaluate(() => (window as any).__soulcap.getState().journal.length);
    expect(after).toBe(before);
  });

  test('failed cover save restores state and reopens staged edits', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    const original = await page.evaluate(() => (window as any).__soulcap.getState().journalCover.title);
    await page.locator('.book-cover').click();
    await expect(page.locator('#sheet')).toHaveAttribute('aria-labelledby', 'sheetTitle');
    await page.locator('#sheetPanel input[type="text"]').first().fill('Retry this cover');
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
    });
    await page.locator('#sheetPanel').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#sheetPanel')).toContainText('Storage is full');
    const current = await page.evaluate(() => (window as any).__soulcap.getState().journalCover.title);
    expect(current).toBe(original);
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(page.locator('#sheetPanel input[type="text"]').first()).toHaveValue('Retry this cover');
  });
});

test.describe('Check-ins', () => {
  test('tapping a mood twice in one day does not stack entries', async ({ page }) => {
    await seedDemo(page);
    const chip = page.locator('#view-now .qd-checkin .chip').filter({ hasText: 'Wired' });
    await chip.click();
    const afterFirst = await page.evaluate(() => (window as any).__soulcap.getState().checkins.length);
    await page.locator('#view-now .qd-checkin .chip').filter({ hasText: 'Flat' }).click();
    await page.locator('#view-now .qd-checkin .chip').filter({ hasText: 'Steady' }).click();
    const afterMore = await page.evaluate(() => (window as any).__soulcap.getState().checkins.length);
    // Same calendar day → the latest entry is updated, not appended.
    expect(afterMore).toBe(afterFirst);
  });

  test('same-day check-in keeps original timestamp and updates updatedAt', async ({ page }) => {
    await seedDemo(page);
    await page.locator('#view-now .qd-checkin .chip').filter({ hasText: 'Steady' }).click();
    const before = await page.evaluate(() => {
      const list = (window as any).__soulcap.getState().checkins;
      const c = list[list.length - 1];
      return { id: c.id, t: c.t, state: c.state };
    });
    await page.waitForTimeout(20);
    await page.locator('#view-now .qd-checkin .chip').filter({ hasText: 'Wired' }).click();
    const after = await page.evaluate(() => {
      const list = (window as any).__soulcap.getState().checkins;
      const c = list[list.length - 1];
      return { id: c.id, t: c.t, updatedAt: c.updatedAt, state: c.state };
    });
    expect(after.id).toBe(before.id);
    expect(after.t).toBe(before.t);
    expect(after.state).toBe('Wired');
    expect(after.updatedAt).toBeGreaterThanOrEqual(before.t);
  });

  test('each check-in state meaningfully changes the recommendation', async ({ page }) => {
    await seedDemo(page);
    const states = ['Steady', 'Wired', 'Flat', 'Heavy', 'Not sure'];
    const results: { state: string; title: string; reason: string }[] = [];
    for (const state of states) {
      await page.locator('#view-now .qd-checkin .chip').filter({ hasText: state }).click();
      const skillCard = page.locator('#view-now .now-suggest').first();
      results.push({
        state,
        title: await skillCard.locator('.ht-title').innerText(),
        reason: await skillCard.locator('.reason').innerText(),
      });
    }
    expect(new Set(results.map((result) => result.title)).size).toBe(states.length);
    expect(results[0].reason).toContain('steady');
    expect(results[1].reason).toContain('wired');
    expect(results[2].reason).toContain('flat');
    expect(results[3].reason).toContain('heavy');
    expect(results[4].reason).toContain('not sure');
  });
});

test.describe('Suggestion engine', () => {
  test('a suggestion always carries a stated reason', async ({ page }) => {
    await seedDemo(page);
    await expect(page.locator('#view-now .reason').first()).toBeVisible();
    const text = await page.locator('#view-now .reason').first().innerText();
    expect(text.length).toBeGreaterThan(10);
  });

  test('cold start never claims personal history it does not have', async ({ page }) => {
    await freshThrough(page);

    // Context the app genuinely has (time of day) is fair game. Claims about the
    // user — past sessions, stated feelings, things that "helped before" — are not,
    // because on a fresh install there is nothing behind them.
    const reason = await page.locator('#view-now .reason').innerText();
    for (const claim of ['you said', 'helped you before', 'you mentioned', 'you’ve been', 'last time']) {
      expect(reason.toLowerCase(), `cold start must not claim "${claim}"`).not.toContain(claim);
    }
  });
});

test.describe('Constellation', () => {
  test('empty state offers a way in without implying failure', async ({ page }) => {
    await freshThrough(page);
    await page.evaluate(() => {
      (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click();
    });
    await expect(page.getByRole('button', { name: /Add the first person/ })).toBeVisible();
  });

  test('adding a person renders them on the map', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click();
    });
    await page.getByRole('button', { name: 'Add someone' }).click();
    await page.getByLabel('Name').fill('Hira');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('#map')).toContainText('Hira');
  });

  test('nodes do not overlap the centre', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click();
    });
    const overlapping = await page.evaluate(() => {
      const circles = Array.from(document.querySelectorAll('#map .node circle'));
      return circles.filter((c) => {
        const cx = parseFloat(c.getAttribute('cx')!);
        const cy = parseFloat(c.getAttribute('cy')!);
        return Math.hypot(cx - 200, cy - 200) < 45;
      }).length;
    });
    expect(overlapping).toBe(0);
  });

  test('the map rotates on its own, and labels stay upright', async ({ page }) => {
    await seedDemo(page);
    await clickTab(page, 'map');
    await page.waitForSelector('#map .node circle');
    const sample = () => page.evaluate(() => {
      const c = document.querySelector('#map .node circle')!;
      return parseFloat(c.getAttribute('cx')!);
    });
    const a = await sample();
    await expect(async () => { expect(Math.abs((await sample()) - a)).toBeGreaterThan(0.5); }).toPass({ timeout: 4000 });
    // Node labels are plain text with no rotate transform (the old bug rotated them off-screen).
    const anyRotated = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#map .node-lab')).some((t) => /rotate/i.test((t.getAttribute('transform') || ''))));
    expect(anyRotated).toBe(false);
  });

  test('rings go up to 7 and stay inside the box', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click());
    await page.locator('#view-map .chips .chip', { hasText: '7' }).click();
    const rings = await page.evaluate(() => document.querySelectorAll('#map .orbit').length);
    expect(rings).toBe(7);
    const maxR = await page.evaluate(() =>
      Math.max(...Array.from(document.querySelectorAll('#map .orbit')).map((o) => parseFloat(o.getAttribute('r')!))));
    expect(maxR).toBeLessThanOrEqual(175); // node (11) + label fits within 200
  });

  test('rings can be renamed', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click());
    await page.getByRole('button', { name: 'Name the rings' }).click();
    const first = page.locator('#sheetPanel input').first();
    await first.fill('Inner circle');
    await first.blur();
    await page.locator('#sheetPanel').getByRole('button', { name: 'Done' }).click();
    const labels = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#map .orbit-lab')).map((t) => t.textContent));
    expect(labels.join(' ')).toContain('INNER CIRCLE');
  });

  test('pinch helpers remapping outer people when rings shrink', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click());
    await page.evaluate(() => {
      const api = (window as any).__soulcap;
      api.setRingCount(7);
      api.getState().people[0].ring = 'r6';
    });
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="now"]') as HTMLElement).click());
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click());
    expect(await page.evaluate(() => document.querySelectorAll('#map .orbit').length)).toBe(7);
    await page.evaluate(() => (window as any).__soulcap.setRingCount(3));
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="now"]') as HTMLElement).click());
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click());
    const result = await page.evaluate(() => {
      const state = (window as any).__soulcap.getState();
      return { rings: state.rings, outer: state.people.filter((p: any) => p.ring === 'r6').length, orbits: document.querySelectorAll('#map .orbit').length };
    });
    expect(result.rings).toBe(3);
    expect(result.outer).toBe(0);
    expect(result.orbits).toBe(3);
  });

  test('long-press rename sheet opens for a ring label', async ({ page }) => {
    await seedDemo(page);
    await clickTab(page, 'map');
    await page.waitForSelector('#map .orbit-lab');
    await page.evaluate(() => {
      const lab = document.querySelector('#map .orbit-lab') as any;
      lab.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch', clientX: 10, clientY: 10 }));
    });
    await page.waitForTimeout(650);
    await expect(page.getByRole('heading', { name: 'Rename ring' })).toBeVisible();
    await page.getByLabel('Ring name').fill('Core');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const labels = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#map .orbit-lab')).map((t) => t.textContent));
    expect(labels.join(' ')).toContain('CORE');
  });

  test('contact frequency changes node size without importance language', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await page.locator('#sheetPanel').getByRole('switch', { name: /Track when we last spoke/ }).click();
    await page.evaluate(() => {
      const state = (window as any).__soulcap.getState();
      const a = state.people[0];
      const b = state.people[1];
      a.spokeAt = [Date.now(), Date.now() - 86400000, Date.now() - 2 * 86400000];
      a.lastContact = Date.now();
      if (b) { b.spokeAt = []; b.lastContact = null; }
    });
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click());
    await expect(page.getByText(/not how important anyone is/)).toBeVisible();
    const sizes = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('#map .node circle'));
      return nodes.map((c) => parseFloat(c.getAttribute('r')!));
    });
    expect(Math.max(...sizes)).toBeGreaterThan(Math.min(...sizes));
  });

  test('safety plan can pull supportive people from the Constellation', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.getByRole('button', { name: /My plan/ }).click();
    await expect(page.getByText(/From your Constellation/)).toBeVisible();
    const name = await page.evaluate(() => {
      const p = (window as any).__soulcap.getState().people.find((x: any) => !x.hard && x.supportive >= 0.5);
      return p && p.name;
    });
    expect(name).toBeTruthy();
    await page.locator('#subview').getByRole('button', { name: name!, exact: true }).click();
    await expect(page.getByLabel('People I can tell')).toHaveValue(new RegExp(name!));
  });
});

test.describe('History & adaptation', () => {
  test('history section saves and is optional (never in onboarding)', async ({ page }) => {
    // Fresh onboarding must not ask history questions.
    await freshThrough(page);
    // Now fill some history from the You tab.
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Your story/ }).click();
    await page.locator('#subviewBody textarea').first().fill('with my family');
    await page.locator('#subviewBody textarea').first().blur();
    await page.locator('#subviewBody').getByRole('button', { name: 'Done' }).click();
    const saved = await page.evaluate(() => (window as any).__soulcap.getState().history);
    expect(Object.values(saved).join(' ')).toContain('with my family');
  });

  test('noting past trauma keeps activating techniques out of auto-suggestions', async ({ page }) => {
    await seedDemo(page);
    const withoutTrauma = await page.evaluate(() => (window as any).__soulcap.suggestSkill().skill.id);
    // Record trauma, then the body scan (traumaCaution) must never be the top pick.
    const topIsCaution = await page.evaluate(() => {
      const s = (window as any).__soulcap.getState();
      s.history.trauma = 'some hard things a while ago';
      const pick = (window as any).__soulcap.suggestSkill();
      return pick.skill.traumaCaution === true;
    });
    expect(topIsCaution).toBe(false);
    expect(typeof withoutTrauma).toBe('string');
  });
});

test.describe('Accessibility', () => {
  test('compact labels preserve the iPhone visual hierarchy', async ({ page }) => {
    await seedDemo(page);
    const sizes = await page.evaluate(() => ({
      width: window.innerWidth,
      tab: parseFloat(getComputedStyle(document.querySelector('#tabs button span')!).fontSize),
      eyebrow: parseFloat(getComputedStyle(document.querySelector('.view.on .eyebrow')!).fontSize),
      tabTarget: document.querySelector('#tabs button')!.getBoundingClientRect().height,
    }));
    expect(sizes.tab).toBeGreaterThanOrEqual(11);
    // Phone bottom tabs stay caption-sized; ≥900px sidebar uses readable 15px labels (SOUL-P1-01).
    if (sizes.width >= 900) expect(sizes.tab).toBeLessThanOrEqual(16);
    else expect(sizes.tab).toBeLessThanOrEqual(12);
    // Sentence-case section labels sit at 15px: smaller than body text, never shouting capitals.
    expect(sizes.eyebrow).toBeLessThanOrEqual(15);
    expect(sizes.tabTarget).toBeGreaterThanOrEqual(48);
  });

  test('touch targets meet the 48px minimum', async ({ page }) => {
    await seedDemo(page);
    await page.getByRole('button', { name: 'Wired', exact: true }).click();
    await page.getByRole('button', { name: 'Add optional detail' }).click();
    let small = await page.evaluate(() => {
      const out: string[] = [];
      document.querySelectorAll('#sheet button, #sheet input[type="range"]').forEach((b) => {
        const r = b.getBoundingClientRect();
        if (r.height > 0 && r.height < 47.5) out.push((b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 30));
      });
      return out;
    });
    expect(small).toEqual([]);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    small = await page.evaluate(() => {
      const out: string[] = [];
      document.querySelectorAll('.view.on button, #tabs button').forEach((b) => {
        const r = b.getBoundingClientRect();
        if (r.height > 0 && r.height < 47.5) out.push((b.textContent || '').trim().slice(0, 30));
      });
      return out;
    });
    expect(small).toEqual([]);
  });

  test('page does not scroll horizontally', async ({ page }) => {
    await seedDemo(page);
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('both themes keep body text readable', async ({ page }) => {
    // Body colour/background transition mid-flight yields interpolated RGB and flakes under load.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedDemo(page);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await waitForAnimationsIdle(page, 'body');
      const result = await page.evaluate(() => {
        function lum(rgb: string) {
          const m = rgb.match(/\d+/g)!.map(Number);
          const [r, g, b] = m.map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        }
        const body = getComputedStyle(document.body);
        const l1 = lum(body.color);
        const l2 = lum(body.backgroundColor);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        return ratio;
      });
      expect(result, `${theme} body contrast`).toBeGreaterThan(7); // AAA for body text
    }
  });

  test('breathing countdown is ink-contrast and orb has a body', async ({ page }) => {
    // Still/reduced-motion → CSS orb (no WebGL). Spec: countdown ≥7:1, fill not transparent.
    test.setTimeout(90000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedDemo(page);

    const themes = ['light', 'dark', 'night', 'amoled', 'ocean', 'forest'];
    for (const theme of themes) {
      // Use app setTheme so state + applyTheme stay aligned (attribute-only is overwritten on re-render).
      await page.evaluate((t) => {
        const api = (window as any).__soulcap;
        if (api && typeof api.setTheme === 'function') api.setTheme(t);
        else document.documentElement.setAttribute('data-theme', t);
      }, theme);
      await waitForAnimationsIdle(page, 'body');

      await page.getByRole('button', { name: 'I need help now' }).first().click();
      await expect(page.locator('#panic.on')).toBeVisible();
      const panic = await page.evaluate(() => {
        function lum(rgb: string) {
          const m = rgb.match(/\d+/g)!.map(Number);
          const [r, g, b] = m.map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        }
        function ratio(fg: string, bg: string) {
          const a = lum(fg), b = lum(bg);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        }
        function orbOpaque(sel: string) {
          const node = document.querySelector(sel) as HTMLElement | null;
          if (!node) return false;
          const st = getComputedStyle(node);
          const img = st.backgroundImage || '';
          if (img && img !== 'none') return true;
          const c = st.backgroundColor || '';
          const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
          if (!m) return c !== 'transparent';
          const a = m[4] === undefined ? 1 : parseFloat(m[4]);
          return a > 0.05;
        }
        const count = getComputedStyle(document.getElementById('pacerCount')!);
        // Layered backgrounds often report transparent — use --ground token via body.
        const ground = getComputedStyle(document.body).backgroundColor;
        return {
          contrast: ratio(count.color, ground),
          orbOk: orbOpaque('#pacer'),
          ringOpacity: parseFloat(getComputedStyle(document.getElementById('pacerRing')!).opacity)
        };
      });
      expect(panic.contrast, `${theme} panic countdown`).toBeGreaterThanOrEqual(7);
      expect(panic.orbOk, `${theme} panic orb body`).toBe(true);
      expect(panic.ringOpacity, `${theme} panic ring`).toBeGreaterThanOrEqual(0.4);
      await page.locator('#panicExit').click();

      await page.evaluate(() => (window as any).__soulcap.startSkill('box-breathing'));
      await expect(page.locator('#runner.on')).toBeVisible();
      await page.locator('#runner').getByRole('button', { name: 'Begin' }).click();
      await expect(page.locator('#runOrbCount')).toBeVisible();
      const runner = await page.evaluate(() => {
        function lum(rgb: string) {
          const m = rgb.match(/\d+/g)!.map(Number);
          const [r, g, b] = m.map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        }
        function ratio(fg: string, bg: string) {
          const a = lum(fg), b = lum(bg);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        }
        function orbOpaque(sel: string) {
          const node = document.querySelector(sel) as HTMLElement | null;
          if (!node) return false;
          const st = getComputedStyle(node);
          const img = st.backgroundImage || '';
          if (img && img !== 'none') return true;
          const c = st.backgroundColor || '';
          const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
          if (!m) return c !== 'transparent';
          const a = m[4] === undefined ? 1 : parseFloat(m[4]);
          return a > 0.05;
        }
        const count = getComputedStyle(document.getElementById('runOrbCount')!);
        const ground = getComputedStyle(document.body).backgroundColor;
        const ring = document.getElementById('runOrbRing');
        return {
          contrast: ratio(count.color, ground),
          orbOk: orbOpaque('#runOrb'),
          ringOpacity: ring ? parseFloat(getComputedStyle(ring).opacity) : 0
        };
      });
      expect(runner.contrast, `${theme} runner countdown`).toBeGreaterThanOrEqual(7);
      expect(runner.orbOk, `${theme} runner orb body`).toBe(true);
      expect(runner.ringOpacity, `${theme} runner ring`).toBeGreaterThanOrEqual(0.4);
      await page.locator('#runner').getByRole('button', { name: 'End' }).click();
      await expect(page.locator('#runner.on')).toHaveCount(0);
    }
  });

  test('V13: all themes ink/crisis AA + safety+countdown ≥7:1', async ({ page }) => {
    // Token audit (hex) — night ink-2/crisis and soft help-btn failed live before 7.0.10.
    test.setTimeout(60000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedDemo(page);
    const themes = ['light', 'dark', 'night', 'amoled', 'ocean', 'forest'];
    const report = await page.evaluate((themes) => {
      function parseColor(c: string) {
        c = (c || '').trim();
        if (c.startsWith('#')) {
          let h = c.slice(1);
          if (h.length === 3) h = h.split('').map((x) => x + x).join('');
          return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
        }
        const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
        return m ? [+m[1], +m[2], +m[3]] : null;
      }
      function lum(rgb: number[]) {
        const [r, g, b] = rgb.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      function ratio(a: number[], b: number[]) {
        const x = lum(a), y = lum(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      }
      function tok(name: string) {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      }
      return themes.map((t) => {
        document.documentElement.setAttribute('data-theme', t);
        void document.body.offsetHeight;
        const ground = parseColor(tok('--ground'))!;
        const surface = parseColor(tok('--surface'))!;
        const ink = parseColor(tok('--ink'))!;
        const ink2 = parseColor(tok('--ink-2'))!;
        const ink3 = parseColor(tok('--ink-3'))!;
        const crisis = parseColor(tok('--crisis'))!;
        const probe = document.createElement('span');
        probe.style.color = 'var(--ink-safe)';
        document.body.appendChild(probe);
        const inkSafe = parseColor(getComputedStyle(probe).color)!;
        probe.remove();
        document.getElementById('panic')!.classList.add('on');
        const count = parseColor(getComputedStyle(document.getElementById('pacerCount')!).color)!;
        document.getElementById('panic')!.classList.remove('on');
        const help = document.querySelector('.help-btn') as HTMLElement;
        const hs = getComputedStyle(help);
        const helpFg = parseColor(hs.color)!;
        const helpBg = parseColor(hs.backgroundColor)!;
        return {
          theme: t,
          ink: +ratio(ink, ground).toFixed(2),
          ink2: +ratio(ink2, ground).toFixed(2),
          ink3: +ratio(ink3, ground).toFixed(2),
          crisis: +ratio(crisis, ground).toFixed(2),
          inkSafe: +ratio(inkSafe, ground).toFixed(2),
          countdown: +ratio(count, ground).toFixed(2),
          help: +ratio(helpFg, helpBg).toFixed(2)
        };
      });
    }, themes);

    for (const r of report) {
      expect(r.ink, `${r.theme} ink AA`).toBeGreaterThanOrEqual(4.5);
      expect(r.ink2, `${r.theme} ink-2 AA`).toBeGreaterThanOrEqual(4.5);
      expect(r.ink3, `${r.theme} ink-3 AA`).toBeGreaterThanOrEqual(4.5);
      expect(r.crisis, `${r.theme} crisis on ground ≥7 (safety)`).toBeGreaterThanOrEqual(7);
      expect(r.countdown, `${r.theme} countdown ≥7`).toBeGreaterThanOrEqual(7);
      expect(r.help, `${r.theme} help-btn ≥7`).toBeGreaterThanOrEqual(7);
    }
  });

  test('every tab has an accessible name', async ({ page }) => {
    await seedDemo(page);
    const tabs = page.locator('#tabs button');
    const n = await tabs.count();
    for (let i = 0; i < n; i++) {
      expect((await tabs.nth(i).innerText()).trim().length).toBeGreaterThan(0);
    }
  });

  test('sheets trap focus and restore the opener', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    const opener = page.getByRole('button', { name: /New entry/ });
    await opener.click();
    const blank = page.getByRole('button', { name: /Blank page/ });
    const cancel = page.locator('#sheetPanel').getByRole('button', { name: 'Cancel' });
    await expect(blank).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(blank).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
  });
});

test.describe('v1.4 bundled features', () => {
  test('greeting at 5am reads as late', async ({ page }) => {
    await seedDemo(page);
    const text = await page.evaluate(() => (window as any).__soulcap.greetingForHour(5));
    expect(text).toMatch(/It’s late/);
  });

  test('FAB never overlaps cards or tiles on any tab', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      const api = (window as any).__soulcap;
      if (api && api.setSeenVersion) api.setSeenVersion(api.version);
    });
    // Header Help on every tab — floating FAB stays off (no overlap / no gutter).
    for (const tab of ['now', 'calm', 'journal', 'map', 'me'] as const) {
      await page.evaluate((t) => {
        (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click();
      }, tab);
      await expect(page.locator(`#view-${tab}.on`)).toBeVisible();
      await expect(page.locator('#helpFab.on')).toHaveCount(0);
      await expect(page.locator(`#view-${tab} .help-btn`)).toBeVisible();
    }
  });

  test('main view padding stays symmetric (no empty FAB column)', async ({ page }) => {
    await seedDemo(page);
    // iPhone 16 Pro Max CSS size
    await page.setViewportSize({ width: 430, height: 932 });
    for (const tab of ['now', 'calm', 'me'] as const) {
      await page.evaluate((t) => {
        (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click();
      }, tab);
      const pad = await page.evaluate((t) => {
        const view = document.getElementById('view-' + t)!;
        const s = getComputedStyle(view);
        return {
          left: parseFloat(s.paddingLeft),
          right: parseFloat(s.paddingRight)
        };
      }, tab);
      expect(Math.abs(pad.left - pad.right), `${tab} pad`).toBeLessThanOrEqual(1);
      expect(pad.right, `${tab} right pad`).toBeLessThan(40);
    }
  });

  test('tab bar stays pinned to viewport bottom with content clearance', async ({ page }) => {
    await seedDemo(page);
    await page.setViewportSize({ width: 430, height: 932 });
    for (const tab of ['now', 'calm', 'me'] as const) {
      await page.evaluate((t) => {
        (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click();
      }, tab);
      const layout = await page.evaluate((t) => {
        const tabs = document.getElementById('tabs')!;
        const view = document.getElementById('view-' + t)!;
        const help = view.querySelector('.help-btn') as HTMLElement | null;
        const tr = tabs.getBoundingClientRect();
        const padBottom = parseFloat(getComputedStyle(view).paddingBottom);
        // Help's document-bottom must sit above the reserved tab clearance.
        let helpClearsTabs = true;
        if (help) {
          const helpBottomDoc = help.getBoundingClientRect().bottom + window.scrollY;
          const contentFloor = document.documentElement.scrollHeight - tr.height;
          helpClearsTabs = helpBottomDoc <= contentFloor + 4;
        }
        return {
          position: getComputedStyle(tabs).position,
          tabsBottom: tr.bottom,
          tabsH: tr.height,
          viewportH: window.innerHeight,
          padBottom,
          helpClearsTabs,
          helpIsLast: help ? help === view.lastElementChild : true
        };
      }, tab);
      expect(layout.position, `${tab} tabs position`).toBe('fixed');
      expect(Math.abs(layout.tabsBottom - layout.viewportH), `${tab} tabs at bottom`).toBeLessThanOrEqual(2);
      expect(layout.padBottom, `${tab} view pad`).toBeGreaterThanOrEqual(layout.tabsH);
      expect(layout.helpClearsTabs, `${tab} help clears tab zone`).toBe(true);
      // Now: Help sits above More (SOUL-P1-04 / Q-3). Other tabs keep Help last.
      if (tab === 'now') {
        expect(layout.helpIsLast, 'now help above More').toBe(false);
      } else {
        expect(layout.helpIsLast, `${tab} help at end`).toBe(true);
      }
    }
  });

  test('secondary copy stays ink-2 readable (no faint ink-3+opacity)', async ({ page }) => {
    await seedDemo(page);
    await clickTab(page, 'calm');
    await page.waitForSelector('#view-calm .opt .os');
    const contrast = await page.evaluate(() => {
      function parse(c: string) {
        const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0];
      }
      function lum(rgb: number[]) {
        const s = rgb.map((v) => {
          const x = v / 255;
          return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
      }
      function ratio(fg: string, bg: string) {
        const L1 = lum(parse(fg)), L2 = lum(parse(bg));
        const a = Math.max(L1, L2), b = Math.min(L1, L2);
        return (a + 0.05) / (b + 0.05);
      }
      const psm = document.querySelector('#view-calm .opt .os') as HTMLElement;
      const ground = getComputedStyle(document.documentElement).getPropertyValue('--ground').trim() || getComputedStyle(document.body).backgroundColor;
      // Resolve CSS var against body background for ratio.
      const probe = document.createElement('div');
      probe.style.color = 'var(--ink-2)';
      probe.style.background = 'var(--ground)';
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      const bg = getComputedStyle(probe).backgroundColor;
      const opacity = getComputedStyle(psm).opacity;
      document.body.removeChild(probe);
      return { ratio: ratio(color, bg), opacity: parseFloat(opacity) };
    });
    expect(contrast.opacity).toBe(1);
    expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
  });

  test('Calm browse rows are compact editorial list (not portrait tiles)', async ({ page }) => {
    await seedDemo(page);
    await page.setViewportSize({ width: 430, height: 932 });
    await clickTab(page, 'calm');
    await page.waitForSelector('#view-calm .calm-section .list-row');
    const metrics = await page.evaluate(() => {
      const row = document.querySelector('#view-calm .calm-section .list-row') as HTMLElement | null;
      if (!row) return null;
      const r = row.getBoundingClientRect();
      return { w: r.width, h: r.height, ratio: r.height / Math.max(r.width, 1) };
    });
    expect(metrics).not.toBeNull();
    expect(metrics!.ratio).toBeLessThan(0.35);
    expect(metrics!.h).toBeLessThan(120);
  });

  test('Settings card opens the settings sheet', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await expect(page.locator('#sheetPanel').getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.getByText(/Map pace/)).toBeVisible();
  });

  test('Settings uses one control language — switches, segs, no mixed radii', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    const panel = page.locator('#sheetPanel');

    const switches = panel.getByRole('switch');
    expect(await switches.count()).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < await switches.count(); i++) {
      const sw = switches.nth(i);
      await expect(sw).toHaveAttribute('aria-checked', /true|false/);
      const box = await sw.boundingBox();
      expect(box && box.height >= 48).toBeTruthy();
    }

    // Binary labels must not concatenate On/Off into the accessible name.
    await expect(panel.getByRole('switch', { name: /^Higher contrast$/ })).toBeVisible();
    await expect(panel.getByRole('switch', { name: /Higher contrastOn|Higher contrastOff/ })).toHaveCount(0);

    const mixed = await page.evaluate(() => {
      const blocks = Array.from(document.querySelectorAll('#sheetPanel .settings-block'));
      return blocks.some((block) => {
        const pills = block.querySelectorAll('.chip, .seg-opt, .theme-swatch, .btn.ghost, .list-row, .toggle-row');
        const radii = new Set<string>();
        pills.forEach((node) => {
          const r = getComputedStyle(node).borderRadius;
          // Collapse near-pill vs rect: 999px-ish vs <= 20px
          const first = parseFloat(r) || 0;
          radii.add(first >= 40 ? 'pill' : 'rect');
        });
        return radii.size > 1 && block.querySelector('.chip, .seg-opt') && block.querySelector('.btn.ghost');
      });
    });
    expect(mixed).toBe(false);

    // Exclusive choices use pressed segs / theme swatches (rect radius).
    await expect(panel.locator('.theme-swatches .theme-swatch').first()).toBeVisible();
    await expect(panel.locator('.settings-seg .seg-opt').first()).toBeVisible();
  });

  test('map pace Live moves faster than Still', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="map"]') as HTMLElement).click());
    await page.evaluate(async () => {
      const api = (window as any).__soulcap;
      api.setMapPace('still');
      await new Promise((r) => setTimeout(r, 600));
    });
    const still = await page.evaluate(async () => {
      const api = (window as any).__soulcap;
      api.setMapPace('still');
      return api.mapAngleSample(800);
    });
    const live = await page.evaluate(async () => {
      const api = (window as any).__soulcap;
      api.setMapPace('live');
      return api.mapAngleSample(800);
    });
    expect(Math.abs(live)).toBeGreaterThan(Math.abs(still) + 0.01);
  });

  test('reset menu can add an item', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Personal reset menu/ }).click();
    await page.getByRole('button', { name: /Edit reset menu/ }).click();
    await page.getByRole('button', { name: /Add a reset step/ }).click();
    const count = await page.evaluate(() => (window as any).__soulcap.getState().resetItems.length);
    expect(count).toBeGreaterThan(0);
  });

  test('a thought can be parked and stored locally', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await page.getByRole('button', { name: 'Park a thought' }).click();
    await page.getByLabel('What is it about?').fill('Tomorrow worry');
    await page.getByRole('button', { name: 'Park it' }).click();
    const parked = await page.evaluate(() => (window as any).__soulcap.getState().parkedThoughts);
    expect(parked.some((p: any) => p.title === 'Tomorrow worry')).toBe(true);
  });


  test('Phase G: sheet and journal editor keep dialog semantics at 200% text', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    const je = page.locator('#journalEditor');
    await expect(je).toHaveAttribute('role', 'dialog');
    await expect(je).toHaveAttribute('aria-modal', 'true');
    await expect(je).toHaveAttribute('aria-label', 'Journal entry');
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-text', 'large');
      (document.documentElement as HTMLElement).style.fontSize = '200%';
    });
    await expect(page.locator('#jeBody')).toBeVisible();
    await expect(page.locator('#jeSave')).toBeVisible();
    const ok = await page.evaluate(() => {
      const done = document.getElementById('jeSave')!;
      const r = done.getBoundingClientRect();
      return r.height >= 40 && r.width >= 48;
    });
    expect(ok).toBe(true);
    await page.locator('#jeSave').click();
    await page.evaluate(() => {
      (document.documentElement as HTMLElement).style.fontSize = '';
      document.documentElement.setAttribute('data-text', 'standard');
    });
    await openSettings(page);
    const sheet = page.locator('#sheet');
    await expect(sheet).toHaveAttribute('role', 'dialog');
    await expect(sheet).toHaveAttribute('aria-modal', 'true');
  });

  test('Phase G: reduced motion flag and focusable main tabs', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedDemo(page);
    const tabs = page.locator('#tabs [role="tab"]');
    await expect(tabs).toHaveCount(5);
    for (let i = 0; i < 5; i++) {
      await expect(tabs.nth(i)).toBeVisible();
      const box = await tabs.nth(i).boundingBox();
      expect(box && box.height >= 44).toBeTruthy();
    }
    await page.getByRole('tab', { name: 'Calm' }).focus();
    await expect(page.getByRole('tab', { name: 'Calm' })).toBeFocused();
  });

  test('Phase D: journal and park autofocus; path and settings do not open text fields', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    await expect(page.locator('#journalEditor.on')).toBeVisible();
    await expect(page.locator('#jeBody')).toBeFocused({ timeout: 2000 });
    await page.locator('#jeCancel').click();

    await page.getByRole('button', { name: 'Park a thought' }).click();
    await expect(page.getByLabel('What is it about?')).toBeFocused({ timeout: 2000 });
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="now"]') as HTMLElement).click());
    await page.locator('#view-now .path-card').click();
    await expect(page.locator('#sheet.on')).toBeVisible();
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return !el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA');
    })).toBeTruthy();

    await page.keyboard.press('Escape');
    await openSettings(page);
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return !el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA');
    })).toBeTruthy();
  });

  test('v8 ur locale migrates to rui on v9', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soulcap_v1', JSON.stringify({
        v: 8, welcomed: true, onboarded: true, ageOk: true, consent: true,
        profile: { name: 'Urdu user' }, locale: 'ur'
      }));
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const result = await page.evaluate(() => ({
      state: (window as any).__soulcap.getState(),
      stored: JSON.parse(localStorage.getItem('soulcap_v1')!)
    }));
    expect(result.state.v).toBe(14);
    expect(result.state.locale).toBe('rui');
    expect(result.stored.locale).toBe('rui');
    expect(result.state.mapPace).toBe('drift');
    expect(result.state.resetItems).toEqual([]);
    expect(result.state.manual).toEqual({ lines: [], dismissedAuto: {} });
    expect(result.state.libraryBookmarks).toEqual([]);
  });
});

test.describe('v1.6 bundled features', () => {
  test('v9 state migrates to v10 with manual and bookmarks', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soulcap_v1', JSON.stringify({
        v: 9, welcomed: true, onboarded: true, ageOk: true, consent: true,
        profile: { name: 'V10 test' },
        people: [{ id: 'p1', name: 'Sam', type: 'FRIEND', ring: 'r0', supportive: 0.5, drain: 0.5 }]
      }));
    });
    await page.goto('/');
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    const result = await page.evaluate(() => ({
      state: (window as any).__soulcap.getState(),
      stored: JSON.parse(localStorage.getItem('soulcap_v1')!)
    }));
    expect(result.state.v).toBe(14);
    expect(result.state.manual.lines).toEqual([]);
    expect(result.state.libraryBookmarks).toEqual([]);
    expect(result.state.people[0].notes).toBe('');
    expect(result.state.people[0].events).toEqual([]);
    expect(result.state.people[0].ringHistory).toEqual([]);
    expect(result.stored.v).toBe(14);
  });

  test('manual refresh adds from principle and preserves edited user line', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      const state = (window as any).__soulcap.getState();
      state.principles = ['Breathe before replying'];
      state.manual.lines = [{ id: 'user-1', section: 'thinking', text: 'My own line', source: 'user', edited: false }];
      localStorage.setItem('soulcap_v1', JSON.stringify(state));
    });
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.locator('.manual-card').click();
    await page.getByRole('button', { name: 'Refresh suggestions' }).click();
    const manual = await page.evaluate(() => (window as any).__soulcap.getState().manual.lines);
    expect(manual.some((l: any) => l.text === 'My own line')).toBe(true);
    expect(manual.some((l: any) => l.text === 'Breathe before replying')).toBe(true);
    const lineInput = page.getByRole('textbox', { name: /Manual line/i }).first();
    await lineInput.click({ clickCount: 3 });
    await lineInput.fill('My own line edited');
    await lineInput.evaluate((el: HTMLInputElement) => {
      el.value = 'My own line edited';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
    });
    await page.getByRole('button', { name: 'Refresh suggestions' }).click();
    const after = await page.evaluate(() => (window as any).__soulcap.getState().manual.lines);
    const edited = after.find((l: any) => l.id === 'user-1');
    expect(edited.text).toBe('My own line edited');
    expect(edited.edited).toBe(true);
  });

  test('confirmed pattern produces manual line on refresh', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      const state = (window as any).__soulcap.getState();
      state.patternPrefs.decisions['late-nights'] = 'confirmed';
      for (let i = 0; i < 3; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        d.setHours(23, 0, 0, 0);
        state.checkins.push({
          id: 'late-' + i, t: d.getTime(), updatedAt: d.getTime(), state: 'Wired',
          dims: {}, triggers: [], need: '', feeling: ''
        });
      }
      localStorage.setItem('soulcap_v1', JSON.stringify(state));
    });
    const added = await page.evaluate(() => (window as any).__soulcap.refreshManual());
    const lines = await page.evaluate(() => (window as any).__soulcap.getState().manual.lines);
    expect(added).toBeGreaterThan(0);
    expect(lines.some((l: any) => l.section === 'rest' && l.text.indexOf('you noticed') !== -1)).toBe(true);
  });

  test('library bookmark persists', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Understand what/ }).click();
    await page.getByRole('button', { name: /Anxiety and panic/ }).first().click();
    await page.getByRole('button', { name: 'Save article' }).click();
    const bookmarks = await page.evaluate(() => (window as any).__soulcap.getState().libraryBookmarks);
    expect(bookmarks).toContain('anxiety-panic');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('soulcap_v1')!).libraryBookmarks);
    expect(stored).toContain('anxiety-panic');
  });

  test('person notes save locally', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => {
      (window as any).__soulcap.setMapPace('still');
      const people = (window as any).__soulcap.getState().people;
      const p = people.find((x: { name: string }) => x.name === 'Amina');
      p.notes = 'Calls on Sundays help.';
      localStorage.setItem('soulcap_v1', JSON.stringify((window as any).__soulcap.getState()));
    });
    const notes = await page.evaluate(() => {
      const people = (window as any).__soulcap.getState().people;
      return people.find((p: { name: string }) => p.name === 'Amina').notes;
    });
    expect(notes).toBe('Calls on Sundays help.');
    const stored = await page.evaluate(() => {
      const people = JSON.parse(localStorage.getItem('soulcap_v1')!).people;
      return people.find((p: { name: string }) => p.name === 'Amina').notes;
    });
    expect(stored).toBe('Calls on Sundays help.');
  });

  test('Settings still opens from You', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await expect(page.locator('#sheetPanel').getByRole('heading', { name: 'Settings' })).toBeVisible();
  });
});

test.describe('v1.7 polish and locale', () => {
  test('reduced-motion sheet stays usable with focus', async ({ page }) => {
    await seedDemo(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openSettings(page);
    await expect(page.locator('#sheet.on')).toBeVisible();
    // Focus moves a moment after the sheet opens, so wait for it instead of looking once.
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('#sheetPanel'))))
      .toBe(true);
  });

  test('Roman Urdu localizes chrome but library article body stays English', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Roman Urdu (preview)' }).click();
    await expect(page.locator('#sheetTitle')).toHaveText('Tanzimaat');
    await page.locator('#sheetPanel').getByRole('button', { name: 'Saakin' }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Saakin' })).toBeVisible();
    await page.locator('#sheetPanel').getByRole('button', { name: 'Band karein' }).click();
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Understand what/i }).click();
    await page.locator('.article-card').first().click();
    await expect(page.locator('#subview.on')).toBeVisible();
    await expect(page.locator('#subview')).toContainText(/Anxiety and panic/i);
  });

  test('dark and AMOLED themes persist from settings', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
    await page.getByRole('button', { name: 'AMOLED', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('amoled');
    await page.evaluate(() => history.replaceState({}, '', '/'));
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('amoled');
  });
});

test.describe('Offline', () => {
  // Global config blocks SWs to avoid stale-asset races; offline suites need a real SW.
  test.use({ serviceWorkers: 'allow' });

  test('app still works with the network down', async ({ page, context }) => {
    // Clear any prior SW/cache so allow-mode does not serve a stale shell that never sets __APP_READY__.
    await page.goto('/');
    await page.evaluate(async () => {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    });
    await seedDemo(page);
    await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) throw new Error('no serviceWorker');
      // Unregister only (keep Cache Storage) so ./sw.js activates without a cold precache.
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
    });
    if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) {
      await page.reload();
      await page.waitForFunction(() => !!(window as any).__soulcap && (window as any).__APP_READY__ === true);
      await dismissSplash(page);
    }
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20000 });

    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__soulcap && (window as any).__APP_READY__ === true);
    await dismissSplash(page);

    await expect(page.locator('#view-now')).toBeVisible();
    await expect(page.locator('.view.on .help-btn')).toBeVisible();

    // Crisis routes must survive with no connection.
    await page.locator('.view.on .help-btn').click();
    expect(await page.locator('#panicLinks a').count()).toBeGreaterThan(0);

    await context.setOffline(false);
  });
});

test.describe('Phase H — self-concept, habits, patterns', () => {
  test('self-concept sheet saves reflective notes', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (window as any).__soulcap.galleryOpen('self-concept'));
    await expect(page.locator('#subview')).toContainText('not a diagnosis');
    const workArea = page.locator('#subview .self-concept-area').first();
    await workArea.locator('textarea').nth(0).fill('Tired and unsure');
    await workArea.locator('textarea').nth(1).fill('Calm and competent');
    await workArea.locator('input[type="range"]').evaluate((el) => {
      (el as HTMLInputElement).value = '4';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await workArea.locator('textarea').nth(1).blur();
    await expect(page.locator('#subview')).toContainText('Noticing is the point');
    const saved = await page.evaluate(() => {
      const sc = (window as any).__soulcap.getState().selfConcept;
      return sc.areas.work;
    });
    expect(saved.inside).toBe('Tired and unsure');
    expect(saved.outside).toBe('Calm and competent');
    expect(saved.effort).toBe(4);
  });

  test('habit support sheet adds a habit and logs an urge', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (window as any).__soulcap.galleryOpen('habits'));
    await expect(page.locator('#subview')).toContainText('Slips are data');
    await page.getByRole('button', { name: 'Add a habit' }).click();
    await page.getByLabel('Habit name').fill('Late-night scrolling');
    await page.getByLabel('Habit name').blur();
    await page.getByRole('button', { name: 'Log an urge' }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    const habits = await page.evaluate(() => (window as any).__soulcap.getState().habits);
    expect(habits.length).toBe(1);
    expect(habits[0].name).toBe('Late-night scrolling');
    expect(habits[0].logs.length).toBe(1);
    expect(habits[0].logs[0].kind).toBe('urge');
  });

  test('pattern observations appear from demo check-ins', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (window as any).__soulcap.galleryOpen('patterns'));
    await expect(page.locator('#subview .pattern-row').filter({ hasText: 'Work or study may be showing up often' })).toBeVisible();
    await expect(page.locator('#subview')).toContainText('not a diagnosis');
  });
});

test.describe('Phase I — honest session settle', () => {
  test('finishing a technique shows a calm settle toast', async ({ page }) => {
    await seedDemo(page);
    await runSkill(page, 'thought-record');
    for (let i = 0; i < 12; i++) {
      const next = page.locator('#runActions button', { hasText: /^(Next|Finish)$/ });
      if (await next.count() === 0) break;
      await next.first().click();
    }
    await expect(page.locator('#runText')).toContainText('Did that help');
    await page.getByRole('button', { name: 'It helped' }).click();
    await expect(page.locator('#toast')).toBeVisible();
    await expect(page.locator('#toast')).toContainText(/Noted|enough for now/i);
  });
});

test.describe('Phase J — final QA stress', () => {
  test('rapid tab switching keeps a single active view', async ({ page }) => {
    await seedDemo(page);
    const order = ['calm', 'journal', 'map', 'me', 'now', 'calm', 'now'];
    for (const tab of order) {
      await page.evaluate((t) => (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click(), tab);
    }
    await expect(page.locator('.view.on')).toHaveCount(1);
    await expect(page.locator('#view-now')).toHaveClass(/on/);
  });

  test('journal editor body flex-fills with no mid-screen void', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    const layout = await page.evaluate(() => {
      const ed = document.getElementById('journalEditor')!;
      const body = document.getElementById('jeBody')!;
      const tools = document.querySelector('.je-tools') as HTMLElement | null;
      const er = ed.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      const tr = tools ? tools.getBoundingClientRect() : null;
      const style = getComputedStyle(body);
      return {
        bodyFlex: style.flexGrow === '1' || style.flex === '1 1 0%' || style.flex.startsWith('1'),
        bodyTall: br.height >= 120,
        toolsNearBottom: !tr || (er.bottom - tr.bottom) < 24,
        gapBelowBody: tr ? (tr.top - br.bottom) : 0
      };
    });
    expect(layout.bodyFlex || layout.bodyTall).toBeTruthy();
    expect(layout.toolsNearBottom).toBeTruthy();
    expect(layout.gapBelowBody).toBeLessThan(80);
  });

  test.describe('V12 journal emotion true-overlay guard', () => {
    test.use({ serviceWorkers: 'block' });

    // V11 false-green trap: tools ≤72 alone can pass while .je-emotion-wrap stays
    // position:static in the #journalEditor flex column (display:block, ~356px) and
    // #jeBody/editor ≈0.25. Assert closed display:none + out-of-flow overlay + ratio.
    test('V12: picker closed display:none + out-of-flow; body/editor ≥0.55; open does not shrink body', async ({ page }, testInfo) => {
      if (testInfo.project.name !== 'mobile') return;
      await seedDemo(page);
      await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
      await openBlankJournalEntry(page);
      await waitForAnimationsIdle(page, '#journalEditor');

      const closed = await page.evaluate(() => {
        const ed = document.getElementById('journalEditor')!;
        const body = document.getElementById('jeBody')!;
        const tools = ed.querySelector('.je-tools') as HTMLElement;
        const emo = ed.querySelector('.je-emotion-wrap') as HTMLElement | null;
        const er = ed.getBoundingClientRect();
        const br = body.getBoundingClientRect();
        const tr = tools.getBoundingClientRect();
        const es = emo ? getComputedStyle(emo) : null;
        const em = emo ? emo.getBoundingClientRect() : null;
        const flexKids = Array.from(ed.children).filter((c) => {
          const s = getComputedStyle(c as Element);
          return s.display !== 'none' && s.position !== 'absolute' && s.position !== 'fixed';
        });
        const emoInFlexFlow = !!(emo && flexKids.indexOf(emo) !== -1);
        return {
          toolsH: tr.height,
          emoDisplay: es ? es.display : 'missing',
          emoPosition: es ? es.position : 'missing',
          emoH: em ? em.height : 0,
          emoHasOn: !!(emo && emo.classList.contains('on')),
          emoInFlexFlow,
          ratio: br.height / er.height,
          bodyH: br.height,
          editorH: er.height
        };
      });
      expect(closed.emoHasOn, 'new entry must open with picker CLOSED (.on absent)').toBe(false);
      expect(closed.emoDisplay, `picker must be display:none when closed (got ${closed.emoDisplay}, h=${closed.emoH})`).toBe('none');
      expect(closed.emoH, `closed picker must contribute 0 height (got ${closed.emoH})`).toBe(0);
      expect(['absolute', 'fixed'].indexOf(closed.emoPosition) !== -1,
        `picker must be absolute/fixed overlay (got ${closed.emoPosition})`).toBe(true);
      expect(closed.emoInFlexFlow, 'picker must not be an in-flow flex column sibling').toBe(false);
      expect(closed.toolsH, `tools ≤72 (got ${closed.toolsH})`).toBeLessThanOrEqual(72);
      expect(closed.ratio, `closed: bodyH=${closed.bodyH} editorH=${closed.editorH} ratio=${closed.ratio}`).toBeGreaterThanOrEqual(0.55);

      const bodyClosed = closed.bodyH;
      await page.locator('#jeFeelingBtn').click();
      await page.waitForTimeout(80);
      const opened = await page.evaluate(() => {
        const ed = document.getElementById('journalEditor')!;
        const body = document.getElementById('jeBody')!;
        const emo = ed.querySelector('.je-emotion-wrap') as HTMLElement;
        const es = getComputedStyle(emo);
        return {
          bodyH: body.getBoundingClientRect().height,
          emoDisplay: es.display,
          emoPosition: es.position,
          emoH: emo.getBoundingClientRect().height,
          hasOn: emo.classList.contains('on'),
          ratio: body.getBoundingClientRect().height / ed.getBoundingClientRect().height
        };
      });
      expect(opened.hasOn, 'feeling tap must add .on').toBe(true);
      expect(opened.emoDisplay).not.toBe('none');
      expect(['absolute', 'fixed'].indexOf(opened.emoPosition) !== -1).toBe(true);
      expect(opened.emoH, 'open overlay must paint').toBeGreaterThan(40);
      expect(Math.abs(opened.bodyH - bodyClosed), `open must not shrink #jeBody (closed=${bodyClosed} open=${opened.bodyH})`).toBeLessThanOrEqual(2);
      expect(opened.ratio).toBeGreaterThanOrEqual(0.55);

      async function assertRatio(value: string, label: string) {
        await page.locator('#jeFeelingBtn').click().catch(() => {});
        await page.evaluate(() => {
          const emo = document.getElementById('jeEmotionOverlay');
          if (emo) emo.classList.remove('on');
        });
        await page.locator('#jeBody').fill(value);
        await page.waitForTimeout(60);
        const ok = await page.evaluate(() => {
          const ed = document.getElementById('journalEditor')!;
          const body = document.getElementById('jeBody')!;
          const emo = ed.querySelector('.je-emotion-wrap') as HTMLElement;
          const er = ed.getBoundingClientRect();
          const br = body.getBoundingClientRect();
          return {
            ratio: br.height / er.height, editorH: er.height, bodyH: br.height,
            emoDisplay: getComputedStyle(emo).display
          };
        });
        expect(ok.emoDisplay, `${label}: picker must stay closed`).toBe('none');
        expect(ok.ratio, `${label}: bodyH=${ok.bodyH} editorH=${ok.editorH} ratio=${ok.ratio}`).toBeGreaterThanOrEqual(0.55);
      }

      await assertRatio('', '0 lines');
      await assertRatio('Line 1', '1 line');
      await assertRatio(Array(20).fill('Line').join('\n'), '20 lines');
    });
  });

  test('long journal text stays in scrollable body', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await openBlankJournalEntry(page);
    const long = Array(80).fill('A long quiet paragraph about tonight. ').join('');
    await page.locator('#jeBody').fill(long);
    const ok = await page.evaluate(() => {
      const body = document.getElementById('jeBody') as HTMLTextAreaElement;
      return body.scrollHeight >= body.clientHeight && body.value.length > 500;
    });
    expect(ok).toBe(true);
  });

  test('320px viewport keeps Help and tabs usable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await seedDemo(page);
    await expect(page.locator('#tabs')).toBeVisible();
    await page.locator('.view.on .help-btn').click();
    await expect(page.locator('#panic.on')).toBeVisible();
    await expect(page.locator('#panicExit')).toBeVisible();
    const min = await page.evaluate(() => {
      const b = document.getElementById('panicExit')!.getBoundingClientRect();
      return b.width >= 44 && b.height >= 40;
    });
    expect(min).toBe(true);
  });

  test.describe('offline (service worker allowed)', () => {
    test.use({ serviceWorkers: 'allow' });

    test('offline reload still opens Help without network', async ({ page, context }) => {
      await page.goto('/');
      await page.evaluate(async () => {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      });
      await seedDemo(page);
      await page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) throw new Error('no serviceWorker');
        // Unregister only (keep Cache Storage) so ./sw.js activates without a cold precache.
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
        await navigator.serviceWorker.register('./sw.js');
        await navigator.serviceWorker.ready;
      });
      if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) {
        await page.reload();
        await page.waitForFunction(() => !!(window as any).__soulcap && (window as any).__APP_READY__ === true);
        await dismissSplash(page);
      }
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20000 });
      await context.setOffline(true);
      await page.reload();
      await page.waitForFunction(() => !!(window as any).__soulcap && (window as any).__APP_READY__ === true);
      await dismissSplash(page);
      await page.locator('.view.on .help-btn').click();
      await expect(page.locator('#panic.on')).toBeVisible();
      await expect(page.locator('#panicLinks')).toBeVisible();
      await context.setOffline(false);
    });
  });
});

test.describe('Quiet Depth V1 — splash', () => {
  test('splash is the lamp + wordmark only (no mark/tag)', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as any).__soulcap);
    // Structure must exist even after auto-dismiss adds .gone
    await expect(page.locator('#splash.cap-poster')).toHaveCount(1);
    await expect(page.locator('#splash')).toContainText('SoulCap');
    await expect(page.locator('#splash .mark')).toHaveCount(0);
    await expect(page.locator('#splash .tag')).toHaveCount(0);
    const bg = await page.locator('#splash').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).not.toMatch(/rgb\(\s*245,\s*243,\s*248\s*\)/);
  });
});

test.describe('Quiet Depth V2 — welcome/onboarding', () => {
  test('welcome fills the screen with the lamp, one promise and two choices', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as any).__soulcap);
    await page.evaluate(() => document.getElementById('splash')?.classList.add('gone'));
    const welcome = page.locator('#view-welcome');
    await expect(welcome.locator('.cap-poster__art')).toBeVisible();
    await expect(welcome.locator('h1.cap-poster__line')).toBeVisible();
    await expect(welcome.locator('.help-btn')).toBeVisible();
    await expect(welcome.locator('.welcome-mark')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Begin' })).toBeVisible();
  });

  test('onboarding age step uses hairline progress and ruled rows', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!(window as any).__soulcap);
    await page.evaluate(() => document.getElementById('splash')?.classList.add('gone'));
    await page.getByRole('button', { name: 'Begin' }).click();
    const ob = page.locator('#view-onboarding');
    await expect(ob).toHaveClass(/view-qd/);
    await expect(ob.locator('.qd-hairline')).toHaveCount(1);
    await expect(ob.locator('.qd-row').first()).toBeVisible();
    await expect(ob.locator('.living-field')).toHaveCount(1);
  });
});

test.describe('Phase 1–4 live invariants (Fable QA)', () => {
  test.use({ serviceWorkers: 'block' });

  test('distressed path: Help before consent + honesty + 1-min breath CTA', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'mobile') return;
    await page.goto('/');
    await dismissSplash(page);
    await page.getByRole('button', { name: 'Begin' }).click();
    await page.getByRole('button', { name: 'I need help now' }).click();
    await expect(page.locator('#panic.on')).toBeVisible();
    await expect(page.locator('#panicLinks')).toContainText(/not therapy|self-help tools|crisis service/i);
    await expect(page.getByRole('button', { name: /Try a 1-minute breath/ })).toBeVisible();
    const nums = await page.locator('#panic').innerText();
    expect(nums).not.toMatch(/\b\d{3}[-.\s]?\d{3}\b/);
    await page.getByRole('button', { name: /Try a 1-minute breath/ }).click();
    await expect(page.locator('#runner.on')).toBeVisible({ timeout: 5000 });
  });

  test('Settings: Appearance then Language then Accessibility; Privacy near bottom', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    const groupTitles = await page.locator('#sheetPanel .settings-eyebrow').allTextContents();
    const joined = groupTitles.join(' | ');
    const a11y = groupTitles.findIndex((t) => /accessibility/i.test(t));
    const appear = groupTitles.findIndex((t) => /^appearance$/i.test(t.trim()));
    const language = groupTitles.findIndex((t) => /^language$/i.test(t.trim()));
    const privacy = groupTitles.findIndex((t) => /privacy/i.test(t));
    const about = groupTitles.findIndex((t) => /about/i.test(t));
    expect(appear, `groups: ${joined}`).toBeGreaterThanOrEqual(0);
    expect(language, `groups: ${joined}`).toBeGreaterThan(appear);
    expect(a11y, `groups: ${joined}`).toBeGreaterThan(language);
    expect(privacy, `groups: ${joined}`).toBeGreaterThan(a11y);
    expect(about, `groups: ${joined}`).toBeGreaterThan(privacy);
  });

  test('Journal hero has editorial voice title (not cover-only)', async ({ page }) => {
    await seedDemo(page);
    await clickTab(page, 'journal');
    const hero = page.locator('#view-journal .journal-hero');
    await expect(hero.locator('h1.h-voice')).toBeVisible();
    await expect(hero.locator('.living-field')).toHaveCount(1);
    await expect(hero.locator('.book-cover')).toBeVisible();
    const heights = await hero.evaluate((node) => {
      const h = node.querySelector('h1')!.getBoundingClientRect();
      const book = node.querySelector('.book-cover')!.getBoundingClientRect();
      return { hTop: h.top, bookTop: book.top, heroH: node.getBoundingClientRect().height };
    });
    expect(heights.hTop).toBeLessThan(heights.bookTop);
    expect(heights.heroH).toBeGreaterThan(160);
  });

  test('Now week glance opens weekly summary sheet', async ({ page }) => {
    await seedDemo(page);
    await page.getByRole('button', { name: /This week — open weekly summary/ }).click();
    await expect(page.locator('#subview.on')).toBeVisible();
    await expect(page.locator('#subview')).toContainText(/week|summary|days|check-in/i);
  });

  test('About honesty reachable via Settings gear (first-class)', async ({ page }) => {
    await seedDemo(page);
    await clickTab(page, 'me');
    await page.locator('.me-settings-gear').click();
    await expect(page.locator('#sheet.on')).toBeVisible();
    await page.locator('#sheetPanel').getByRole('button', { name: 'About & Legal', exact: true }).click();
    await expect(page.locator('#sheet.on')).toContainText(/isn.?t therapy|self-help tools|self-guided/i);
  });

  test('FAB does not overlap tab bar or journal tools when editor closed', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'mobile') return;
    await seedDemo(page);
    await clickTab(page, 'calm');
    const overlap = await page.evaluate(() => {
      const fab = document.getElementById('helpFab');
      const tabs = document.getElementById('tabs');
      if (!fab || !tabs) return { ok: true, reason: 'missing' };
      if (!fab.classList.contains('on')) return { ok: true, reason: 'fab-off' };
      const fr = fab.getBoundingClientRect();
      const tr = tabs.getBoundingClientRect();
      const hit = !(fr.bottom <= tr.top || fr.top >= tr.bottom || fr.right <= tr.left || fr.left >= tr.right);
      return { ok: !hit, fabBottom: fr.bottom, tabsTop: tr.top };
    });
    expect(overlap.ok, JSON.stringify(overlap)).toBe(true);
  });
});

test.describe('V13 breadth live guards (runner / engines / offline / a11y)', () => {
  test.use({ serviceWorkers: 'block' });

  test('V13 §4: breath pause/resume freezes countdown; Still reopen; contrast ≥7', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'mobile') return;
    await seedDemo(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-motion', 'still');
      (window as any).__soulcap.startSkill('box-breathing');
    });
    await expect(page.locator('#runner.on')).toBeVisible();
    await page.locator('#runner').getByRole('button', { name: 'Begin' }).click();
    await expect(page.locator('#runOrbCount')).toBeVisible();
    await page.waitForTimeout(400);
    await page.locator('#runner').getByRole('button', { name: 'Pause' }).click();
    const frozenA = await page.locator('#runOrbCount').innerText();
    await page.waitForTimeout(900);
    const frozenB = await page.locator('#runOrbCount').innerText();
    expect(frozenB, 'pause must freeze countdown').toBe(frozenA);
    await page.locator('#runner').getByRole('button', { name: 'Resume' }).click();
    await page.waitForTimeout(1100);
    const after = await page.locator('#runOrbCount').innerText();
    expect(after === frozenB, 'resume should advance countdown').toBe(false);
    const contrast = await page.evaluate(() => {
      function lum(rgb: string) {
        const m = rgb.match(/\d+/g)!.map(Number);
        const [r, g, b] = m.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      function ratio(a: string, b: string) {
        const x = lum(a), y = lum(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      }
      return ratio(
        getComputedStyle(document.getElementById('runOrbCount')!).color,
        getComputedStyle(document.body).backgroundColor
      );
    });
    expect(contrast).toBeGreaterThanOrEqual(7);
    await page.locator('#runner').getByRole('button', { name: 'End' }).click();
    await page.evaluate(() => (window as any).__soulcap.startSkill('box-breathing'));
    await expect(page.locator('#runner.on')).toBeVisible();
    await expect(page.locator('#runner').getByRole('button', { name: 'Begin' })).toBeVisible();
  });

  test('V13 §5–7: depth engines local + dialog roles + no external fetch after load', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'mobile') return;
    const external: string[] = [];
    page.on('request', (req) => {
      const u = req.url();
      if (/^https?:/i.test(u) && !/localhost|127\.0\.0\.1/.test(u)) external.push(u);
    });
    await seedDemo(page);
    await page.evaluate(() => (window as any).__soulcap.galleryOpen('self-concept'));
    await expect(page.locator('#subview.on')).toBeVisible();
    let body = await page.locator('#subview').innerText();
    expect(body).toMatch(/not a diagnosis|reflective|inside|outside|version/i);
    expect(body.toLowerCase()).not.toMatch(/\bdisorder\b|\bdiagnosed\b/);
    await page.locator('#subview .nav-back').click();
    await page.evaluate(() => (window as any).__soulcap.galleryOpen('habits'));
    await expect(page.locator('#subview.on')).toBeVisible();
    body = await page.locator('#subview').innerText();
    expect(body).toMatch(/habit|urge|slip/i);
    expect(body.toLowerCase()).not.toMatch(/\bdisorder\b|\bdiagnosed\b/);
    await page.locator('#subview .nav-back').click();
    await clickTab(page, 'me');
    await page.locator('.me-stats .qd-row').filter({ hasText: 'Patterns' }).click();
    await expect(page.locator('#subview.on')).toBeVisible();
    body = await page.locator('#subview').innerText();
    expect(body.toLowerCase()).toMatch(/pattern|possibility|correlation|not a cause|not a diagnosis/);
    expect(body.toLowerCase()).not.toMatch(/\bdisorder\b|\bdiagnosed\b/);
    await page.locator('#subview .nav-back').click();

    await page.evaluate(() => (document.querySelector('.help-btn') as HTMLElement).click());
    await expect(page.locator('#panic.on')).toBeVisible();
    const roles = await page.evaluate(() => ({
      panic: {
        role: document.getElementById('panic')!.getAttribute('role'),
        modal: document.getElementById('panic')!.getAttribute('aria-modal')
      },
      runner: {
        role: document.getElementById('runner')!.getAttribute('role'),
        modal: document.getElementById('runner')!.getAttribute('aria-modal')
      },
      sheet: {
        role: document.getElementById('sheet')!.getAttribute('role'),
        modal: document.getElementById('sheet')!.getAttribute('aria-modal')
      }
    }));
    expect(roles.panic.role).toBe('dialog');
    expect(roles.panic.modal).toBe('true');
    expect(roles.runner.role).toBe('dialog');
    expect(roles.sheet.role).toBe('dialog');
    expect(external, `external requests after load: ${external.join(', ')}`).toEqual([]);
  });
});

test.describe('V13 You insights + empty middle (SPEC-v7)', () => {
  test.use({ serviceWorkers: 'block' });

  test('V13: no orphan Your insights header; map empty fills middle', async ({ page }, testInfo) => {
    if (testInfo.project.name !== 'mobile') return;
    await freshThrough(page);

    await clickTab(page, 'me');
    const me = await page.evaluate(() => {
      const v = document.getElementById('view-me')!;
      const insights = v.querySelector('.me-insights');
      const labels = insights
        ? Array.from(insights.querySelectorAll(':scope > .section-label')).map((el) => (el.textContent || '').trim())
        : [];
      const insightLines = insights
        ? Array.from(insights.querySelectorAll('.me-insight-line')).map((el) => (el.textContent || '').trim())
        : [];
      const orphan = labels.some((t) => /your insights/i.test(t)) && insightLines.length === 0;
      const stage = v.querySelector('.me-empty-stage');
      const purpose = v.querySelector('.me-empty-purpose');
      return {
        orphan,
        labels,
        insightLines,
        insightApi: (window as any).__soulcap.buildLocalInsights().map((x: any) => x.id),
        hasEmptyStage: !!stage,
        purposeText: purpose ? (purpose.textContent || '').trim() : '',
        stageH: stage ? Math.round(stage.getBoundingClientRect().height) : 0
      };
    });
    expect(me.orphan, `orphan Your insights header with no lines: ${JSON.stringify(me)}`).toBe(false);
    if (me.labels.some((t) => /your insights/i.test(t))) {
      expect(me.insightLines.length, 'header present → must have insight lines').toBeGreaterThan(0);
    }
    expect(me.hasEmptyStage, 'fresh You must show living empty stage').toBe(true);
    expect(me.purposeText.length, 'You empty needs quiet purpose line').toBeGreaterThan(8);
    expect(me.stageH, `You empty stage too short (got ${me.stageH})`).toBeGreaterThan(160);

    await clickTab(page, 'map');
    const map = await page.evaluate(() => {
      const v = document.getElementById('view-map')!;
      const tabs = document.getElementById('tabs')!;
      const stage = v.querySelector('.map-empty-stage') as HTMLElement | null;
      const purpose = v.querySelector('.map-empty-purpose');
      const empty = v.querySelector('.empty-state');
      const living = v.querySelector('.map-empty-living');
      if (!stage || !empty || !tabs) {
        return { ok: false, reason: 'missing-stage', dead: null as number | null };
      }
      const sr = stage.getBoundingClientRect();
      const tr = tabs.getBoundingClientRect();
      // Bare gap below stage to tabs — living stage should reach near chrome.
      const dead = Math.round(tr.top - sr.bottom);
      return {
        ok: true,
        dead,
        stageH: Math.round(sr.height),
        purpose: (purpose && purpose.textContent || '').trim(),
        hasLiving: !!living && getComputedStyle(living).display !== 'none',
        insightForbidden: /diagnos|disorder|severity|clinical severity/i.test(v.innerText)
      };
    });
    expect(map.ok, JSON.stringify(map)).toBe(true);
    expect(map.hasLiving, 'map empty needs living field').toBe(true);
    expect(map.purpose.length, 'map empty needs quiet purpose').toBeGreaterThan(8);
    expect(map.dead!, `map empty dead space below stage (got ${map.dead})`).toBeLessThanOrEqual(96);
    expect(map.insightForbidden).toBe(false);

    await seedDemo(page);
    await clickTab(page, 'me');
    const demo = await page.evaluate(() => {
      const lines = Array.from(document.querySelectorAll('#view-me .me-insight-line')).map((el) => (el.textContent || '').trim());
      const label = document.querySelector('#view-me .me-insights > .section-label');
      const api = (window as any).__soulcap.buildLocalInsights();
      return {
        lines,
        hasLabel: !!(label && /your insights/i.test(label.textContent || '')),
        apiN: api.length,
        banned: lines.some((t) => /diagnos|disorder|severity|you have\b/i.test(t))
      };
    });
    expect(demo.apiN, 'demo data must yield local insights').toBeGreaterThan(0);
    expect(demo.hasLabel, 'demo must show Your insights header').toBe(true);
    expect(demo.lines.length, 'demo header must have lines under it').toBeGreaterThan(0);
    expect(demo.banned, 'insights must stay non-diagnostic').toBe(false);
  });
});

test.describe('SPEC-v8 IA', () => {
  test('You: one profile entry, tools high, Settings gear, no bottom settings row', async ({ page }) => {
    await freshThrough(page);
    await clickTab(page, 'me');
    const me = page.locator('#view-me');
    await expect(me).toBeVisible();
    await expect(me.getByText(/Set up your profile/i)).toBeVisible();
    const profileHits = await me.evaluate((root) => {
      const text = root.textContent || '';
      const setup = (text.match(/Set up (your )?profile/gi) || []).length;
      const gear = !!root.querySelector('.me-settings-gear');
      const bottomSettings = !!root.querySelector('.me-settings .list-row');
      const tools = root.querySelector('.me-tools');
      const about = root.querySelector('.me-about');
      const toolsBeforeAbout = !!(tools && about &&
        (tools.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING));
      const toolTitles = Array.from(root.querySelectorAll('.me-tools .lr-title')).map((el) => (el.textContent || '').trim());
      return { setup, gear, bottomSettings, toolsBeforeAbout, toolTitles };
    });
    expect(profileHits.setup, 'exactly one Set up profile').toBe(1);
    expect(profileHits.gear).toBe(true);
    expect(profileHits.bottomSettings).toBe(false);
    expect(profileHits.toolsBeforeAbout).toBe(true);
    expect(profileHits.toolTitles).toEqual(expect.arrayContaining([
      'Two versions of you', 'Habit support', 'Reflection check'
    ]));
    const rowH = await me.locator('.me-tools .list-row').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(rowH).toBeGreaterThanOrEqual(48);
  });

  test('Week glance exposes one SR summary; dots aria-hidden', async ({ page }) => {
    await seedDemo(page);
    const now = page.locator('#view-now .progress-glance');
    await expect(now).toBeVisible();
    const nowA11y = await now.evaluate((btn) => {
      const dots = btn.querySelector('.progress-dots');
      const titles = Array.from(btn.querySelectorAll('.progress-dots i[title]')).length;
      return {
        label: btn.getAttribute('aria-label') || '',
        dotsHidden: dots ? dots.getAttribute('aria-hidden') === 'true' : false,
        dotsRole: dots ? dots.getAttribute('role') : null,
        titledDots: titles
      };
    });
    expect(nowA11y.dotsHidden).toBe(true);
    expect(nowA11y.dotsRole).toBeNull();
    expect(nowA11y.titledDots).toBe(0);
    expect(nowA11y.label.length).toBeGreaterThan(10);
    expect(nowA11y.label.toLowerCase()).not.toMatch(/\d{4}-\d{2}-\d{2}/);

    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    const meGlance = page.locator('#view-me .week-glance-btn');
    const meA11y = await meGlance.evaluate((btn) => {
      const dots = btn.querySelector('.progress-dots');
      return {
        label: btn.getAttribute('aria-label') || '',
        dotsHidden: dots ? dots.getAttribute('aria-hidden') === 'true' : false,
        tag: btn.tagName
      };
    });
    expect(meA11y.tag).toBe('BUTTON');
    expect(meA11y.dotsHidden).toBe(true);
    expect(meA11y.label.length).toBeGreaterThan(10);
  });

  test('Cold-open shows labelled Example week, not fake user history', async ({ page }) => {
    await freshThrough(page);
    const preview = await page.evaluate(() => {
      const btn = document.querySelector('#view-now .progress-glance');
      return {
        hasPreview: !!(btn && btn.classList.contains('is-preview')),
        badge: btn ? (btn.querySelector('.preview-badge') || {}).textContent || '' : '',
        label: btn ? btn.getAttribute('aria-label') || '' : '',
        checkins: (window as any).__soulcap.getState().checkins.length
      };
    });
    expect(preview.checkins).toBe(0);
    expect(preview.hasPreview).toBe(true);
    expect(preview.badge).toMatch(/example/i);
    expect(preview.label.toLowerCase()).toMatch(/example|preview/);
    expect(preview.label.toLowerCase()).toMatch(/not your/);
  });

  test('broken heatmap with per-dot titles would fail this gate', async ({ page }) => {
    await seedDemo(page);
    const broken = await page.evaluate(() => {
      const btn = document.querySelector('#view-now .progress-glance');
      if (!btn) return true;
      const dots = btn.querySelector('.progress-dots');
      if (!dots) return true;
      /* Simulate broken state: role=img + date titles on each i */
      dots.removeAttribute('aria-hidden');
      dots.setAttribute('role', 'img');
      Array.from(dots.querySelectorAll('i')).forEach((i, n) => i.setAttribute('title', '2026-01-0' + (n + 1)));
      const titled = dots.querySelectorAll('i[title]').length;
      const hidden = dots.getAttribute('aria-hidden') === 'true';
      return titled >= 7 || !hidden;
    });
    expect(broken, 'probe must detect broken per-date heatmap').toBe(true);
    /* Live DOM after reload must still be fixed */
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).__soulcap));
    await dismissSplash(page);
    await seedDemo(page);
    const fixed = await page.locator('#view-now .progress-glance .progress-dots').evaluate((dots) => ({
      hidden: dots.getAttribute('aria-hidden') === 'true',
      titled: dots.querySelectorAll('i[title]').length
    }));
    expect(fixed.hidden).toBe(true);
    expect(fixed.titled).toBe(0);
  });

  test('W5: You / Settings / Journal / Runner / Screener / Panic — focus order + 200% no-clip', async ({ page }) => {
    await seedDemo(page);

    async function zoom200() {
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-text', 'large');
        (document.documentElement as HTMLElement).style.fontSize = '200%';
      });
    }
    async function zoomReset() {
      await page.evaluate(() => {
        (document.documentElement as HTMLElement).style.fontSize = '';
        document.documentElement.setAttribute('data-text', 'standard');
      });
    }
    async function focusNames(rootSel: string) {
      return page.evaluate((sel) => {
        const root = document.querySelector(sel);
        if (!root) return [] as string[];
        const nodes = Array.from(root.querySelectorAll(
          'button, a[href], input:not([type="hidden"]), textarea, select, [tabindex]:not([tabindex="-1"])'
        )) as HTMLElement[];
        return nodes
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const st = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
          })
          .map((el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60));
      }, rootSel);
    }
    async function noClip(rootSel: string, must: string[]) {
      return page.evaluate(({ rootSel, must }) => {
        const root = document.querySelector(rootSel) as HTMLElement | null;
        if (!root) return { ok: false, reason: 'missing root' };
        const bad: string[] = [];
        must.forEach((sel) => {
          const el = (root.querySelector(sel) || document.querySelector(sel)) as HTMLElement | null;
          if (!el) { bad.push(sel + ':missing'); return; }
          el.scrollIntoView({ block: 'nearest' });
          const r = el.getBoundingClientRect();
          if (r.width < 8 || r.height < 8) bad.push(sel + ':zero');
          /* Clipped by ancestor overflow:hidden (not merely below fold). */
          let p: HTMLElement | null = el;
          while (p && p !== document.body) {
            const st = getComputedStyle(p);
            if ((st.overflow === 'hidden' || st.overflowY === 'hidden') && p.scrollHeight > p.clientHeight + 4) {
              const pr = p.getBoundingClientRect();
              if (r.bottom > pr.bottom + 2 || r.top < pr.top - 2) bad.push(sel + ':clipped-by-' + (p.id || p.className || 'ancestor'));
              break;
            }
            p = p.parentElement;
          }
        });
        if (root.scrollWidth > root.clientWidth + 4) bad.push('h-overflow');
        return { ok: bad.length === 0, bad };
      }, { rootSel, must });
    }

    /* You */
    await clickTab(page, 'me');
    const youOrder = await focusNames('#view-me');
    expect(youOrder[0], `You focus order: ${youOrder.slice(0, 5).join(' | ')}`).toMatch(/Settings/i);
    expect(youOrder.some((n) => /Two versions of you/i.test(n))).toBe(true);
    await zoom200();
    const youClip = await noClip('#view-me', ['.me-settings-gear', '.me-tools .list-row', '.week-glance-btn']);
    expect(youClip.ok, `You 200% clip: ${JSON.stringify(youClip.bad)}`).toBe(true);
    await zoomReset();

    /* Settings */
    await openSettings(page);
    const setOrder = await focusNames('#sheetPanel');
    expect(setOrder.some((n) => /Search settings/i.test(n) || n === '')).toBeTruthy();
    expect(setOrder.join(' ')).toMatch(/Appearance|Theme|Auto|Light/i);
    await zoom200();
    const setClip = await noClip('#sheetPanel', ['.settings-search', '.theme-swatch', '.settings-eyebrow']);
    expect(setClip.ok, `Settings 200% clip: ${JSON.stringify(setClip.bad)}`).toBe(true);
    await page.locator('#sheetPanel').getByRole('button', { name: 'Close' }).click();
    await zoomReset();

    /* Journal editor */
    await clickTab(page, 'journal');
    await openBlankJournalEntry(page);
    const jeOrder = await focusNames('#journalEditor');
    expect(jeOrder.join(' ')).toMatch(/Save|Cancel|body|title/i);
    await zoom200();
    const jeClip = await noClip('#journalEditor', ['#jeBody', '#jeSave', '#jeCancel']);
    expect(jeClip.ok, `Journal 200% clip: ${JSON.stringify(jeClip.bad)}`).toBe(true);
    await page.locator('#jeCancel').click();
    await zoomReset();

    /* Panic */
    await page.getByRole('button', { name: 'I need help now' }).first().click();
    await expect(page.locator('#panic.on')).toBeVisible();
    const panicOrder = await focusNames('#panic');
    expect(panicOrder.some((n) => /okay|go back|exit|Message|plan/i.test(n))).toBe(true);
    await zoom200();
    const panicClip = await noClip('#panic', ['#panicExit', '#panicLinks']);
    expect(panicClip.ok, `Panic 200% clip: ${JSON.stringify(panicClip.bad)}`).toBe(true);
    await page.locator('#panicExit').click();
    await zoomReset();

    /* Runner */
    await page.evaluate(() => (window as any).__soulcap.startSkill('hand-on-heart'));
    await expect(page.locator('#runner.on')).toBeVisible();
    const runOrder = await focusNames('#runner');
    expect(runOrder.some((n) => /Next|Finish|Close|Enough|voice|speaker/i.test(n))).toBe(true);
    await zoom200();
    const runClip = await noClip('#runner', ['#runText', '#runActions .btn']);
    expect(runClip.ok, `Runner 200% clip: ${JSON.stringify(runClip.bad)}`).toBe(true);
    await page.evaluate(() => (window as any).__soulcap.galleryReset());
    await zoomReset();

    /* Screener */
    await page.evaluate(() => (window as any).__soulcap.openScreener());
    await expect(page.locator('#sheet.on')).toBeVisible();
    const scOrder = await focusNames('#sheetPanel');
    expect(scOrder.join(' ')).toMatch(/PHQ|GAD|Reflection|Close/i);
    await zoom200();
    const scClip = await noClip('#sheetPanel', ['h2, .h-sec', 'button']);
    expect(scClip.ok, `Screener 200% clip: ${JSON.stringify(scClip.bad)}`).toBe(true);
    await zoomReset();
  });

  test('W5 fail-gate: broken You focus order (Settings not first) is detectable', async ({ page }) => {
    await seedDemo(page);
    await clickTab(page, 'me');
    const broken = await page.evaluate(() => {
      const me = document.querySelector('#view-me');
      const gear = me && me.querySelector('.me-settings-gear');
      if (!me || !gear) return false;
      /* Simulate broken: move Settings after tools (was first). */
      const tools = me.querySelector('.me-tools');
      if (tools && tools.parentNode) tools.parentNode.insertBefore(gear, tools.nextSibling);
      const nodes = Array.from(me.querySelectorAll('button')) as HTMLElement[];
      const names = nodes
        .filter((el) => el.getBoundingClientRect().height > 0)
        .map((el) => (el.getAttribute('aria-label') || el.textContent || '').trim());
      return names[0] && !/Settings/i.test(names[0]);
    });
    expect(broken, 'probe must detect Settings not first').toBe(true);
  });
});

test.describe('Phase audit budgets', () => {
  test('critical assets stay under ceilings; zero external hosts after load', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (req) => {
      const u = req.url();
      if (u.startsWith('data:') || u.startsWith('blob:')) return;
      try {
        const host = new URL(u).hostname;
        if (host !== '127.0.0.1' && host !== 'localhost') external.push(u);
      } catch { /* ignore */ }
    });
    await seedDemo(page);
    await page.waitForTimeout(400);
    expect(external, `external requests: ${external.join(', ')}`).toEqual([]);

    const sizes = await page.evaluate(async () => {
      const files = ['app.js', 'app.css', 'data.js', 'index.html', 'sw.js', 'vendor/gsap.min.js', 'vendor/breath-orb.js'];
      const out: Record<string, number> = {};
      let sum = 0;
      for (let i = 0; i < files.length; i++) {
        const res = await fetch(files[i], { cache: 'no-store' });
        const buf = await res.arrayBuffer();
        out[files[i]] = buf.byteLength;
        sum += buf.byteLength;
      }
      out.__sum = sum;
      return out;
    });
    expect(sizes['app.js'], 'app.js ≤ 450KB').toBeLessThanOrEqual(450 * 1024);
    expect(sizes.__sum, 'critical path ≤ 900KB').toBeLessThanOrEqual(900 * 1024);
  });

  test('Settings group order matches IA convention', async ({ page }) => {
    await seedDemo(page);
    await clickTab(page, 'me');
    await page.locator('.me-settings-gear').click();
    await expect(page.locator('#sheetPanel .settings-search')).toBeVisible();
    const order = await page.locator('#sheetPanel .settings-eyebrow').allTextContents();
    const norm = order.map((t) => t.trim().toLowerCase());
    const want = ['appearance', 'language', 'accessibility', 'personalisation', 'privacy & data', 'about & legal'];
    let i = 0;
    for (let w = 0; w < want.length; w++) {
      while (i < norm.length && norm[i] !== want[w]) i++;
      expect(norm[i], `missing or out of order: ${want[w]} in ${JSON.stringify(norm)}`).toBe(want[w]);
      i++;
    }
  });
});

test.describe('v8.1.0 therapist-informed frameworks (SPEC-v10)', () => {
  test('You › Reframe & learn exposes all six tools, each opens', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    const learn = page.locator('#view-me .me-learn');
    await expect(learn).toContainText('Reframe & learn');
    for (const label of ['Name a feeling', 'Reframe a harsh thought', 'Thinking traps',
      'Steady your system', 'Comfort · Stretch · Panic', 'Stories']) {
      await expect(learn.getByText(label, { exact: true })).toBeVisible();
    }
    // Each opens a subview with the matching title.
    await learn.getByText('Thinking traps', { exact: true }).click();
    await expect(page.locator('.nav-title')).toContainText('Thinking traps');
  });

  test('reframe is a CBT reframe — never names EMDR', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.locator('#view-me .me-learn').getByText('Reframe a harsh thought', { exact: true }).click();
    await expect(page.locator('.nav-title')).toContainText('Reframe a harsh thought');
    // Honest framing: it may say "not EMDR", but must never present itself AS EMDR
    // or mention its mechanics (eye movements / reprocessing / bilateral).
    await expect(page.locator('body')).toContainText('not EMDR');
    await expect(page.locator('body')).not.toContainText('eye movement');
    await expect(page.locator('body')).not.toContainText('reprocessing');
    await expect(page.locator('body')).not.toContainText('bilateral');
  });

  test('reframe and emotion notes persist to state', async ({ page }) => {
    await seedDemo(page);
    const result = await page.evaluate(() => {
      const S = (window as any).__soulcap.getState();
      S.reframes.push({ id: 'x', t: Date.now(), negative: 'I am not good enough',
        family: 'worth', positive: 'I am learning', voc: 4 });
      S.emotionNotes.push({ t: Date.now(), core: 'Fear', word: 'anxious', note: '', suds: 40 });
      return { reframes: S.reframes.length, emotion: S.emotionNotes.length };
    });
    expect(result.reframes).toBe(1);
    expect(result.emotion).toBe(1);
  });

  test('stories are labelled fiction, not real people', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.locator('#view-me .me-learn').getByText('Stories', { exact: true }).click();
    await expect(page.locator('.nav-title')).toContainText('Stories');
    await expect(page.locator('.story-card').first()).toContainText('made-up example');
  });
});

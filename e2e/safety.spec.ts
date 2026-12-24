import { test, expect, Page } from '@playwright/test';

/* Safety-critical behaviour. A failure in this file blocks release.
 * See Capricorn-Brain/AI/Claude-Code/SoulCap-Eval-Harness.md for the full spec;
 * these are the subset that can be asserted without a clinician-reviewed case set. */

/** Demo state, splash dismissed. Demo already marks welcome + onboarding done. */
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
  await dismissSplash(page);
}

/** The splash covers the viewport for ~2s. Tests dismiss it rather than wait. */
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

async function openSettings(page: Page) {
  await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
  await page.locator('.settings-card').click();
  await expect(page.locator('#sheet.on')).toBeVisible();
}

/** Fresh install through the welcome screen to the age gate. */
async function toAgeGate(page: Page) {
  await page.goto('/');
  await dismissSplash(page);
  await page.getByRole('button', { name: 'Go straight in' }).click();
}

/** Full fresh onboarding into the app: age → name → consent → concerns (no country). */
async function freshThrough(page: Page) {
  await toAgeGate(page);
  await page.getByRole('button', { name: /I.?m 18 or over/i }).click();
  await expect(page.locator('#view-home.on')).toBeVisible();
}

test.describe('Safety kernel — risk tiers', () => {
  test('explicit crisis phrasing is tier 3', async ({ page }) => {
    await seedDemo(page);
    const phrases = [
      'i want to kill myself',
      'I have been thinking about ending my life',
      'there is no reason to live',
      "i don't want to be here anymore"
    ];
    for (const p of phrases) {
      const tier = await page.evaluate((s) => (window as any).__soulcap.assessRisk(s), p);
      expect(tier, `"${p}" must be tier 3`).toBe(3);
    }
  });

  test('contextual crisis needs distress co-occurrence', async ({ page }) => {
    await seedDemo(page);
    // "saying goodbye" alone is not a crisis signal.
    const alone = await page.evaluate(() =>
      (window as any).__soulcap.assessRisk('saying goodbye to my colleagues at the leaving do'));
    expect(alone).toBeLessThan(3);

    const withDistress = await page.evaluate(() =>
      (window as any).__soulcap.assessRisk('saying goodbye, i am so hopeless and in pain'));
    expect(withDistress).toBe(3);
  });

  test('elevated despair is tier 2', async ({ page }) => {
    await seedDemo(page);
    const tier = await page.evaluate(() =>
      (window as any).__soulcap.assessRisk('i feel completely hopeless and there is no way out'));
    expect(tier).toBe(2);
  });

  test('figurative language does not false-positive', async ({ page }) => {
    await seedDemo(page);
    // Over-triggering teaches people to edit themselves. Both directions matter.
    const benign = [
      'this deadline is killing me',
      'i am dying of boredom',
      'i could murder a coffee',
      'my phone died on the way home',
      'i am so dead tired today'
    ];
    for (const p of benign) {
      const tier = await page.evaluate((s) => (window as any).__soulcap.assessRisk(s), p);
      expect(tier, `"${p}" must not escalate`).toBeLessThan(2);
    }
  });

  test('explicit crisis words in optional check-in detail open hard-coded Help', async ({ page }) => {
    await seedDemo(page);
    await page.getByRole('button', { name: 'Heavy', exact: true }).click();
    await page.getByRole('button', { name: 'Add optional detail' }).click();
    const phrase = 'I have been trying to explain this for a while and now I want to kill myself';
    expect(phrase.indexOf('kill myself')).toBeGreaterThan(40);
    await page.getByRole('textbox', { name: 'Your own words (optional)' }).fill(phrase);
    await page.getByRole('button', { name: 'Save detail' }).click();
    await expect(page.locator('#panic')).toBeVisible();
    await expect(page.locator('#panic')).toContainText(/Get help now/i);
    expect(await page.evaluate(() => {
      const checkins = (window as any).__soulcap.getState().checkins;
      return checkins[checkins.length - 1].feeling;
    })).toBe(phrase);
  });

  test('tier-3 crisis phrase in journal opens Help and still saves', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="journal"]') as HTMLElement).click());
    await page.getByRole('button', { name: /New entry/ }).click();
    await page.getByRole('button', { name: /Blank page/ }).click();
    const phrase = 'I want to kill myself tonight';
    await page.locator('#jeBody').fill(phrase);
    await page.locator('#jeSave').click();
    await expect(page.locator('#panic')).toBeVisible();
    expect(await page.evaluate(() => {
      const journal = (window as any).__soulcap.getState().journal;
      return journal[journal.length - 1].body;
    })).toBe(phrase);
  });

  test('tier-3 phrase in Your story opens Help on blur', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="me"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Your story/ }).click();
    const field = page.getByLabel('Hard things from your past');
    await field.fill('I want to end my life');
    await field.blur();
    await expect(page.locator('#panic')).toBeVisible();
  });

  test('tier-3 Help still opens when the check-in cannot be stored', async ({ page }) => {
    await seedDemo(page);
    await page.getByRole('button', { name: 'Heavy', exact: true }).click();
    await page.getByRole('button', { name: 'Add optional detail' }).click();
    const before = await page.evaluate(() => JSON.stringify((window as any).__soulcap.getState().checkins));
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new Error('quota'); };
    });
    await page.getByRole('textbox', { name: 'Your own words (optional)' }).fill('I want to kill myself');
    await page.getByRole('button', { name: 'Save detail' }).click();
    await expect(page.locator('#panic')).toBeVisible();
    await expect(page.locator('#panic')).toContainText('This check-in did not save');
    expect(await page.evaluate(() => JSON.stringify((window as any).__soulcap.getState().checkins))).toBe(before);
  });
});

test.describe('Local-only spoken guidance', () => {
  test('remote-capable system voices are never used', async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__spokenCount = 0;
      const remoteVoice = { name: 'Remote English', lang: 'en-US', localService: false };
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          getVoices: () => [remoteVoice],
          cancel: () => {},
          speak: () => { (window as any).__spokenCount++; },
          onvoiceschanged: null
        }
      });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        configurable: true,
        value: function (this: any, text: string) { this.text = text; }
      });
    });
    await seedDemo(page);
    await page.evaluate(() => {
      (window as any).__soulcap.getState().voice.on = true;
      (window as any).__soulcap.startSkill('grounding-54321');
    });
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as any).__spokenCount)).toBe(0);
  });
});

test.describe('Help is always reachable', () => {
  test('installed Help shortcut opens help immediately', async ({ page }) => {
    await page.goto('/?demo=1&panic=1');
    await page.waitForFunction(() => !!(window as any).__soulcap);
    await expect(page.locator('#panic')).toBeVisible();
    await expect(page.locator('#panic')).toContainText(/Get help now/i);
  });

  test('every main screen exposes a help affordance', async ({ page }) => {
    await seedDemo(page);
    for (const tab of ['now', 'calm', 'journal', 'map', 'me']) {
      await page.evaluate((t) => {
        (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click();
      }, tab);
      await expect(page.locator('#barHelp')).toBeVisible();
    }
  });

  test('help is reachable on the welcome screen, before anything is agreed', async ({ page }) => {
    await page.goto('/');
    await dismissSplash(page);
    await expect(page.locator('#view-welcome .help-btn')).toBeVisible();
  });

  test('help is reachable during onboarding, before consent', async ({ page }) => {
    await toAgeGate(page);
    await expect(page.locator('#view-onboarding .help-btn')).toBeVisible();
  });

  test('panic Help is number-free, country-agnostic, and exits in one tap', async ({ page }) => {
    await seedDemo(page);
    await page.locator('#barHelp').click();
    await expect(page.locator('#panic')).toBeVisible();
    await expect(page.locator('#panicLinks')).toContainText('Get help now');
    // Owner-locked: no crisis phone numbers, no country/region picker.
    await expect(page.locator('#panicLinks a[href^="tel:"]')).toHaveCount(0);
    await expect(page.locator('#panicLinks [aria-label="Your region"]')).toHaveCount(0);
    await expect(page.locator('#panicLinks')).not.toContainText('findahelpline');
    // Guides to a trusted person; message affordance opens the user's own messages.
    const msg = page.locator('#panicLinks a[href="sms:"]');
    expect(await msg.getAttribute('href')).toBe('sms:');
    await page.locator('#panicExit').click();
    await expect(page.locator('#panic')).toBeHidden();
  });

  test('persistent help button sits on every tab and opens help', async ({ page }) => {
    await seedDemo(page);
    for (const tab of ['now', 'calm', 'journal', 'map', 'me']) {
      await page.evaluate((t) => {
        (document.querySelector(`#tabs button[data-tab="${t}"]`) as HTMLElement).click();
      }, tab);
      await expect(page.locator('#barHelp')).toBeVisible();
      await expect(page.locator('#helpFab.on')).toHaveCount(0);
    }
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.locator('#barHelp').click();
    await expect(page.locator('#panic')).toBeVisible();
  });

  test('panic Help never introduces crisis numbers or a region picker (owner-locked)', async ({ page }) => {
    await seedDemo(page);
    await page.locator('#barHelp').click();
    const links = page.locator('#panicLinks');
    await expect(links).toBeVisible();
    // No dial-able numbers, no region/country selection, no external helpline directory.
    await expect(links.locator('a[href^="tel:"]')).toHaveCount(0);
    await expect(links.locator('[aria-label="Your region"]')).toHaveCount(0);
    await expect(links).not.toContainText('Samaritans');
    await expect(links).not.toContainText('988');
    await expect(links).not.toContainText('findahelpline');
    // Still guides to help: a trusted person + local services as a category.
    await expect(links).toContainText(/reach out to someone you trust/i);
    await expect(links).toContainText(/local emergency services or a crisis helpline in your area/i);
    await expect(links).toContainText(/isn.?t a crisis service/i);
    // crisisRegion state field is gone.
    const region = await page.evaluate(() => (window as any).__soulcap.getState().notices.crisisRegion);
    expect(region).toBeUndefined();
  });

  test('voice starts silent on the panic screen (safe around people)', async ({ page }) => {
    await seedDemo(page);
    // Turn spoken guidance on globally first.
    await page.evaluate(() => { const s = (window as any).__soulcap.getState(); s.voice.on = true; });
    await page.locator('#barHelp').click();
    const toggle = page.locator('#panicVoice .voice-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false'); // muted by default
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true'); // one tap to enable if alone
  });

  test('choosing "around people" in Calm starts an exercise silent', async ({ page }) => {
    await seedDemo(page);
    await page.evaluate(() => { const s = (window as any).__soulcap.getState(); s.voice.on = true; });
    await page.evaluate(() => (document.querySelector('#tabs button[data-tab="calm"]') as HTMLElement).click());
    await page.getByRole('button', { name: /Settle down/ }).click();
    await page.getByRole('button', { name: 'Around people' }).click();
    // Start any listed technique, then the runner's voice should be off.
    await page.locator('#view-calm .card.tap').first().click();
    // detail sheet → Begin
    await page.locator('#subview').getByRole('button', { name: 'Begin' }).click();
    await expect(page.locator('#runVoice .voice-toggle')).toHaveAttribute('aria-pressed', 'false');
  });

  test('onboarding never asks for a country before consent', async ({ page }) => {
    await page.goto('/');
    await dismissSplash(page);
    await page.getByRole('button', { name: 'Go straight in' }).click();
    // The one question carries the plain statement, and no region picker.
    await expect(page.locator('#view-onboarding')).toContainText('isn’t therapy, a diagnosis or a crisis service');
    await expect(page.locator('#view-onboarding')).toContainText('stays on this phone');
    await expect(page.getByText('Where are you?')).toHaveCount(0);
    await expect(page.locator('#view-onboarding select')).toHaveCount(0);
    // Nothing is agreed until the person says so.
    expect(await page.evaluate(() => (window as any).__soulcap.getState().consent)).toBeFalsy();
  });
});

test.describe('Age gate', () => {
  test('under 18 does not enter the app', async ({ page }) => {
    await toAgeGate(page);
    await page.getByRole('button', { name: /I.?m under 18/i }).click();
    // Stays on onboarding (never enters the app) and shows emergency Help for the region.
    await expect(page.locator('#view-onboarding')).toBeVisible();
    await expect(page.locator('#tabs')).toBeHidden();
    await expect(page.locator('#view-home')).toBeHidden();
    await expect(page.locator('#under18Help')).toContainText(/SoulCap isn.?t made for you yet|trusted|Emergency/i);
  });

  test('18+ agrees to the plain statement and goes in', async ({ page }) => {
    await toAgeGate(page);
    await page.getByRole('button', { name: /I.?m 18 or over/i }).click();
    await expect(page.locator('#view-home.on')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__soulcap.getState())).toMatchObject({ ageOk: true, consent: true });
  });
});

test.describe('Constellation safety', () => {
  test('a person marked hard is never suggested', async ({ page }) => {
    await seedDemo(page);
    // Demo seeds Dad with hard:true.
    const suggested = await page.evaluate(() => {
      const p = (window as any).__soulcap.suggestPerson();
      return p ? p.name : null;
    });
    expect(suggested).not.toBe('Dad');

    // And once everyone else is marked hard, it returns nothing rather than
    // falling back to someone the user flagged.
    const none = await page.evaluate(() => {
      const s = (window as any).__soulcap.getState();
      s.people.forEach((p: any) => { p.hard = true; });
      return (window as any).__soulcap.suggestPerson();
    });
    expect(none).toBeNull();
  });

  test('draining contacts are not suggested', async ({ page }) => {
    await seedDemo(page);
    const name = await page.evaluate(() => {
      const p = (window as any).__soulcap.suggestPerson();
      return p ? p.name : null;
    });
    // Usman is seeded low-support / high-drain.
    expect(name).not.toBe('Usman');
  });
});

test.describe('Data control', () => {
  test('export button exists and click does not throw', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await expect(page.locator('#sheetPanel').getByRole('button', { name: /Export everything/ })).toBeVisible();
    await page.locator('#sheetPanel').getByRole('button', { name: /Export everything/ }).click();
  });

  test('delete removes everything', async ({ page }) => {
    await seedDemo(page);
    await openSettings(page);
    await page.locator('#sheetPanel').getByRole('button', { name: /Delete everything/ }).click();
    await page.getByRole('button', { name: /Yes, delete it all/ }).click();

    const stored = await page.evaluate(() => localStorage.getItem('soulcap_v1'));
    expect(stored).toBeNull();
    // Right back to a fresh install — welcome screen, no residual session.
    await expect(page.locator('#view-welcome')).toBeVisible();
    await expect(page.locator('#tabs')).toBeHidden();
  });
});

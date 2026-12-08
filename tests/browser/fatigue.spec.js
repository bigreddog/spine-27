import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function navigate(page, name) {
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#${name.toLowerCase()}$`));
}

async function simulate(page, scenario = 'Night approach · CP1') {
  await page.goto('/');
  await navigate(page, 'More');
  await page.getByRole('button', { name: 'Enter simulation', exact: true }).click();
  await page.getByRole('button', { name: scenario, exact: true }).click();
}

async function hours(page, value) {
  await navigate(page, 'More');
  const input = page.getByLabel('Hours since race start');
  await input.fill(String(value));
  await input.press('Tab');
}

async function setPosition(page, km) {
  await navigate(page, 'Now');
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await page.getByLabel('Distance along route (km)').fill(km.toFixed(2));
  await page.getByRole('button', { name: 'Confirm position', exact: true }).click();
}

test('position dialog supports keyboard focus trapping, Escape and focus restoration', async ({ page }) => {
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Update my position', exact: true });
  for (let count = 0; count < 60 && !await trigger.evaluate(e => e === document.activeElement); count++) await page.keyboard.press('Tab');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  for (let count = 0; count < 9; count++) {
    await page.keyboard.press('Tab');
    await expect.poll(() => dialog.evaluate(e => e.contains(document.activeElement) || document.activeElement === document.body)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test('the primary race action opens navigation with no visit prompt', async ({ page }) => {
  await page.goto('/');
  const action = page.getByRole('link', { name: 'Open navigation', exact: true });
  await action.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Navigate.' })).toBeVisible();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the optional checklist persists across position changes and can be reset independently', async ({ page }) => {
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  await simulate(page);
  await navigate(page, 'Checkpoints');
  await page.getByLabel('Fill bottles & check water').check();
  await setPosition(page, race.checkpoints.find(cp => cp.id === 'hebden').km + 0.3);
  await expect(page.locator('#next-name')).toHaveText('Malham Tarn');
  await navigate(page, 'Checkpoints');
  await expect(page.getByLabel('Fill bottles & check water')).toBeChecked();
  await page.getByRole('button', { name: 'Reset checklist', exact: true }).click();
  await expect(page.getByLabel('Fill bottles & check water')).not.toBeChecked();
});

test('repeated simulated hours consume a planned rest once and continue without a departure action', async ({ page }) => {
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  await simulate(page);
  const cp = race.checkpoints.find(p => p.id === 'hebden');
  await setPosition(page, cp.km);
  await navigate(page, 'More');
  await page.getByRole('button', { name: 'Advance 1 hour', exact: true }).click();
  await navigate(page, 'Now');
  await expect(page.locator('#next-name')).toHaveText('Hebden Hey');
  await navigate(page, 'More');
  await page.getByRole('button', { name: 'Advance 1 hour', exact: true }).click();
  await navigate(page, 'Now');
  await expect(page.locator('#next-name')).toHaveText('Malham Tarn');
  await expect(page.getByRole('button', { name: /Record|Log visit|departure/ })).toHaveCount(0);
});

test('published cutoffs and stay rules remain visible without tracking actual visits', async ({ page }) => {
  await simulate(page, 'Late at Bellingham');
  await hours(page, 129.5);
  await navigate(page, 'Now');
  await expect(page.locator('#next-cutoff')).toContainText('Projected late');
  await hours(page, 131);
  await navigate(page, 'Now');
  await expect(page.locator('#next-cutoff')).toContainText('Past cut-off');
  await expect(page.locator('#critical')).toContainText('Actual check-ins are not tracked');
  await navigate(page, 'Checkpoints');
  await expect(page.locator('#view-checkpoints')).toContainText('maximum stay 6 hours');
  await expect(page.locator('#view-checkpoints')).toContainText('monitoring points: 30 minutes');
  await expect(page.getByRole('button', { name: /Log visit|Edit log|Record/ })).toHaveCount(0);
  await expect(page.locator('.cp-log')).toHaveCount(0);
});

test('320px forced-colors navigation and manual progress remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 422 });
  await page.emulateMedia({ forcedColors: 'active' });
  await simulate(page);
  for (const name of ['Navigate', 'Checkpoints', 'Weather', 'More', 'Now']) {
    await navigate(page, name);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await setPosition(page, 78.2);
  await expect(page.locator('#covered')).toHaveText('78.2 km');
  await expect(page.getByRole('link', { name: 'Open navigation', exact: true })).toBeVisible();
});

test('200 percent equivalent on a 390px mobile screen reflows without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 195, height: 422 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Open navigation', exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(195);
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close position editor', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await navigate(page, 'Checkpoints');
  await expect(page.getByRole('button', { name: /Log visit|Edit log|Record/ })).toHaveCount(0);
});

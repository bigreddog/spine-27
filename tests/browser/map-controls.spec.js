import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function openMap(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#navigate');
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
  await expect(page.locator('#map-elevation-chart svg')).toBeVisible();
}

test('native fullscreen targets only the Leaflet element and exits without losing the map', async ({ page }) => {
  await openMap(page);
  const original = await page.locator('#map').boundingBox();
  await page.getByRole('button', { name: 'Enter map fullscreen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('map');
  expect(await page.evaluate(() => document.fullscreenElement.contains(document.getElementById('map-elevation-title')))).toBe(false);
  expect(await page.evaluate(() => document.fullscreenElement.contains(document.querySelector('.map-toolbar')))).toBe(false);
  await expect(page.locator('.map-elevation')).toHaveAttribute('inert', '');
  const dimensions = await page.locator('#map').evaluate(e => ({ width: e.getBoundingClientRect().width, height: e.getBoundingClientRect().height, viewportWidth: innerWidth, viewportHeight: innerHeight }));
  expect(dimensions.width).toBeCloseTo(dimensions.viewportWidth, 0);
  expect(dimensions.height).toBeCloseTo(dimensions.viewportHeight, 0);
  await expect(page.getByRole('button', { name: 'Exit map fullscreen', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Exit map fullscreen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect.poll(async () => (await page.locator('#map').boundingBox()).height).toBeCloseTo(original.height, 0);
  await expect(page.locator('#map-elevation-chart svg')).toBeVisible();
  await expect(page.locator('.map-elevation')).not.toHaveAttribute('inert', '');
  await expect(page.getByRole('button', { name: 'Enter map fullscreen', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Enter map fullscreen', exact: true }).click();
  await page.goto('/#now');
  await expect(page.getByRole('heading', { name: 'Keep moving north.' })).toBeVisible();
  await expect(page.locator('#map')).not.toHaveClass(/map-immersive/);
  await expect(page.locator('.sidebar')).not.toHaveAttribute('inert', '');
});

test('map-only window fallback supports Escape, focus trapping and background restoration', async ({ page }) => {
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = undefined;
    Element.prototype.webkitRequestFullscreen = undefined;
  });
  await openMap(page);
  await page.getByRole('button', { name: 'Enter map fullscreen', exact: true }).click();
  await expect(page.locator('#map')).toHaveClass(/map-immersive/);
  await expect(page.locator('.map-elevation')).toHaveAttribute('inert', '');
  const box = await page.locator('#map').boundingBox();
  expect(box.x).toBeCloseTo(0, 0);
  expect(box.y).toBeCloseTo(0, 0);
  for (let n = 0; n < 12; n++) {
    await page.keyboard.press('Tab');
    expect(await page.locator('#map').evaluate(e => e.contains(document.activeElement))).toBe(true);
  }
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#map')).not.toHaveClass(/map-immersive/);
  await expect(page.locator('.map-elevation')).not.toHaveAttribute('inert', '');
  await expect(page.getByRole('link', { name: 'Now', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enter map fullscreen', exact: true })).toBeFocused();
});

test('map location toggle starts, follows and stops GPS in sync with the toolbar', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.364761, longitude: -1.813691, accuracy: 10 });
  await openMap(page);
  await page.getByRole('button', { name: 'Show current location', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop current location', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#gps-toggle')).toHaveText('Stop GPS');
  await expect(page.locator('#follow-toggle')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#map-location-status')).toContainText('GPS ±10 m');
  await expect.poll(async () => Number(await page.locator('#map-elevation-chart svg').getAttribute('data-visible-km'))).toBeLessThan(30);
  await page.getByRole('button', { name: 'Enter map fullscreen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('map');
  await page.getByRole('button', { name: 'Stop current location', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show current location', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#gps-toggle')).toHaveText('Start GPS');
  await expect(page.locator('#follow-toggle')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Exit map fullscreen', exact: true }).click();
  await expect(page.locator('#gps-status')).toContainText('GPS stopped');
  await page.getByRole('button', { name: 'Start GPS', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop current location', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('location permission errors are visible inside the fullscreen map', async ({ page, context }) => {
  await context.grantPermissions([]);
  await openMap(page);
  await page.getByRole('button', { name: 'Enter map fullscreen', exact: true }).click();
  await page.getByRole('button', { name: 'Show current location', exact: true }).click();
  await expect(page.locator('#map-location-status')).toContainText('GPS permission denied');
  await expect(page.locator('#map-location-status')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show current location', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Exit map fullscreen', exact: true }).click();
});

test('simulation disables real location requests but leaves map fullscreen available', async ({ page }) => {
  await page.goto('/#more');
  await page.getByRole('button', { name: 'Enter simulation', exact: true }).click();
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show current location', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Enter map fullscreen', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Enter map fullscreen', exact: true }).click();
  await expect(page.locator('#map-location-status')).toContainText('SIMULATION');
  await expect(page.locator('#map-location-status')).toBeVisible();
  await page.getByRole('button', { name: 'Exit map fullscreen', exact: true }).click();
});

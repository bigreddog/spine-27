import { test, expect } from '@playwright/test';

async function openMap(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#navigate');
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
  await expect(page.locator('#map-elevation-chart svg')).toBeVisible();
}

test('distance labels adapt to zoom and elevation follows the actual visible course', async ({ page }) => {
  await openMap(page);
  const chart = page.locator('#map-elevation-chart svg');
  const full = Number(await chart.getAttribute('data-visible-km'));
  const fullInterval = Number(await page.locator('#map-distance-status').getAttribute('data-interval-km'));
  expect(full).toBeGreaterThan(400);
  const checkpointList = page.getByRole('list', { name: 'Checkpoints on the elevation profile' });
  await expect(chart.locator('.elevation-checkpoint-marker')).toHaveCount(8);
  await expect(checkpointList).toContainText('CP 1 · Hebden Hey');
  await expect(checkpointList).toContainText('CP 1.5 · Malham Tarn');
  await expect(chart.locator('.elevation-food-marker')).toHaveCount(16);
  await expect.poll(() => page.locator('.course-distance-marker').count()).toBeGreaterThan(0);
  const captionsOverlapStations = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.course-distance-label')].map(e => e.getBoundingClientRect());
    const stations = [...document.querySelectorAll('#map .race-marker,#map .gpx-cluster')].map(e => e.getBoundingClientRect());
    return labels.some(a => stations.some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top));
  });
  expect(captionsOverlapStations).toBe(false);
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  await expect.poll(async () => Number(await chart.getAttribute('data-visible-km'))).toBeLessThan(full / 10);
  await expect(chart.locator('.elevation-checkpoint-marker')).toHaveCount(0);
  await expect(checkpointList).toHaveCount(0);
  await expect.poll(async () => Number(await page.locator('#map-distance-status').getAttribute('data-interval-km'))).toBeLessThan(fullInterval);
  await expect(page.locator('#map-elevation-summary')).toContainText('visible');
  await expect(page.locator('#map')).toHaveAttribute('data-crs', 'EPSG:3857');
  await page.getByRole('button', { name: 'Whole route', exact: true }).click();
  await expect.poll(async () => Number(await chart.getAttribute('data-visible-km'))).toBeCloseTo(full, 2);
  await expect(chart.locator('.elevation-checkpoint-marker')).toHaveCount(8);
});

test('panning away produces an honest empty profile and returning restores it', async ({ page }) => {
  await openMap(page);
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  const box = await page.locator('#map').boundingBox();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.45, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('#map-elevation-chart')).toContainText('No GPX track in this view');
  await expect(page.locator('.course-distance-marker')).toHaveCount(0);
  await page.getByRole('button', { name: 'Whole route', exact: true }).click();
  await expect(page.locator('#map-elevation-chart svg')).toBeVisible();
});

test('viewport elevation and distance labels work offline and respect distance units', async ({ page, context }) => {
  await openMap(page);
  await page.getByRole('link', { name: 'More', exact: true }).click();
  await expect(page.locator('#offline-status')).toContainText('Offline core ready');
  await page.getByRole('combobox', { name: 'Distance units', exact: true }).selectOption('mi');
  await page.getByRole('button', { name: 'Save race plan', exact: true }).click();
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await expect(page.locator('#map-distance-status')).toContainText('mi');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#map-elevation-chart svg')).toBeVisible();
  await expect(page.locator('#map-distance-status')).toContainText('mi');
  await expect(page.getByRole('list', { name: 'Checkpoints on the elevation profile' })).toContainText('CP 1 · Hebden Hey · 44.4 mi');
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  await expect(page.locator('#map-elevation-range')).toContainText('mi');
});

test('the out-and-back view plots disjoint visible sections without bridging off-screen terrain', async ({ page }) => {
  await openMap(page);
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await page.getByLabel('Distance along route (km)').fill('70.13');
  await page.getByRole('button', { name: 'Confirm position', exact: true }).click();
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  const chart = page.locator('#map-elevation-chart svg');
  await expect.poll(async () => Number(await chart.getAttribute('data-section-count'))).toBeGreaterThan(1);
  const count = Number(await chart.getAttribute('data-section-count'));
  await expect(chart.locator('.elevation-line')).toHaveCount(count);
  const span = Number(await chart.getAttribute('data-to-km')) - Number(await chart.getAttribute('data-from-km'));
  expect(Number(await chart.getAttribute('data-visible-km'))).toBeLessThan(span);
  await expect(page.locator('#map-elevation-summary')).toContainText('gaps are off-screen track');
});

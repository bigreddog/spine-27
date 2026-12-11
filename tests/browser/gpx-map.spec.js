import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { makeRoute, atDistance } from '../../js/core.js';

test('map shows race locations and food stops without changing race progress', async ({ page }) => {
  await page.goto('/#navigate');
  await expect(page.locator('#map-waypoint-status')).toContainText('10 race locations and 16 food stops');
  await expect(page.locator('#map-waypoint-status')).toContainText('route-planning points are hidden');
  await expect(page.locator('.gpx-routepoint')).toHaveCount(0);
  await expect.poll(async () => {
    const groups = await page.locator('.gpx-cluster-count').allTextContents();
    return groups.reduce((sum, value) => sum + Number(value), 0) + await page.locator('.race-marker, .food-marker').count();
  }).toBe(26);
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#covered')).toHaveText('0.0 km');
  await expect(page.locator('#course-mini circle')).toHaveCount(11);
  await expect(page.locator('#next-name')).toHaveText('Hebden Hey');
  await expect(page.locator('#next-food')).toContainText('Snoopy’s');
  await expect(page.locator('#elevation-profile .elevation-food-marker')).toHaveCount(3);
  await page.getByLabel('Elevation profile range').selectOption('full');
  await expect(page.locator('#elevation-profile .elevation-food-marker')).toHaveCount(16);
  await page.getByLabel('Elevation profile range').selectOption('20');
  await expect(page.locator('#elevation-profile .elevation-food-marker')).toHaveCount(0);
  await page.getByRole('link', { name: 'Checkpoints', exact: true }).click();
  await expect(page.locator('.checkpoint')).toHaveCount(10);
});

test('race-book marker keeps its supplied grid position rather than being snapped to the GPX', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  const point = race.waypoints.find(p => p.id === 'hawes');
  const km = Number(race.checkpoints.find(cp => cp.id === 'hawes').km.toFixed(2));
  const centre = atDistance(makeRoute(race.points), km);
  race.waypoints = [point];
  race.foodStops = [];
  await page.route('**/data/race.json', route => route.fulfill({ json: race }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await page.getByLabel('Distance along route (km)').fill(km.toFixed(2));
  await page.getByRole('button', { name: 'Confirm position', exact: true }).click();
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  const marker = await page.locator('.race-marker').boundingBox();
  const map = await page.locator('#map').boundingBox();
  const pixel = (lat, lon) => ({
    x: (lon + 180) / 360 * 2 ** 14 * 256,
    y: (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** 14 * 256,
  });
  const expected = pixel(point.lat, point.lon), start = pixel(centre.lat, centre.lon);
  expect(Math.abs(marker.x + marker.width / 2 - (map.x + map.width / 2 + expected.x - start.x))).toBeLessThan(2);
  expect(Math.abs(marker.y + marker.height / 2 - (map.y + map.height / 2 + expected.y - start.y))).toBeLessThan(2);
  await page.getByRole('button', { name: 'Race point: Hawes', exact: true }).click();
  await expect(page.locator('.leaflet-popup-content')).toContainText('Race-book grid: SD 868 897');
});

for (const [id, pointNumber, expectedCoordinates] of [
  ['hebden', 845, '53.743419, -2.009339'],
  ['malham', 1549, '54.088058, -2.163723'],
]) {
  test(`${id} marker identifies its corrected GPX location and superseded book reference`, async ({ page }) => {
    const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
    const point = race.waypoints.find(p => p.id === id);
    race.waypoints = [point];
    race.foodStops = [];
    await page.route('**/data/race.json', route => route.fulfill({ json: race }));
    await page.goto('/#navigate');
    await expect(page.locator('.race-marker.provisional')).toHaveCount(0);
    await page.getByRole('button', { name: `Race point: ${point.name}`, exact: true }).click();
    await expect(page.locator('.leaflet-popup-content')).toContainText(`GPX location · track point ${pointNumber}`);
    await expect(page.locator('.leaflet-popup-content')).toContainText(expectedCoordinates);
    await expect(page.locator('.leaflet-popup-content')).toContainText('superseded for this checkpoint');
  });
}

test('Byrness remains explicitly provisional because the PDF supplies no grid reference', async ({ page }) => {
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  race.waypoints = [race.waypoints.find(p => p.id === 'byrness')];
  race.foodStops = [];
  await page.route('**/data/race.json', route => route.fulfill({ json: race }));
  await page.goto('/#navigate');
  await expect(page.locator('.race-marker.provisional')).toHaveCount(1);
  await page.getByRole('button', { name: 'Race point: Byrness (provisional)', exact: true }).click();
  await expect(page.locator('.leaflet-popup-content')).toContainText('no grid reference supplied in the PDF');
  await expect(page.locator('.leaflet-popup-content')).toContainText('Provisional location');
});


test('food stop appears in the visible route profile and opens a map popup', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  const stop = race.foodStops[0];
  await page.goto('/#now');
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await page.getByLabel('Distance along route (km)').fill(stop.km.toFixed(2));
  await page.getByRole('button', { name: 'Confirm position', exact: true }).click();
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  await expect(page.locator('#map-elevation-chart .elevation-food-list')).toContainText(stop.name);
  await page.getByRole('button', { name: `Food stop: ${stop.name} (approximate)`, exact: true }).click();
  await expect(page.locator('.leaflet-popup-content')).toContainText(stop.source);
});


test('off-course food stops show the detour in Now, the elevation list and the map popup', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#now');
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await page.getByLabel('Distance along route (km)').fill('227');
  await page.getByRole('button', { name: 'Confirm position', exact: true }).click();
  await expect(page.locator('#next-food')).toContainText('Co-op, Middleton-in-Teesdale');
  const detour = '≈0.4 km off course (straight line)';
  await expect(page.locator('#next-food')).toContainText(detour);
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  await expect(page.locator('#map-elevation-chart .elevation-food-list')).toContainText(detour);
  await page.getByRole('button', { name: 'Food stop: Co-op, Middleton-in-Teesdale', exact: true }).click();
  await expect(page.locator('.leaflet-popup-content')).toContainText(detour);
});

import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import proj4 from 'proj4';
import { BNG } from '../../js/map-layers.js';

async function prepare(page, context, denied = false) {
  const image = await readFile(new URL('../../icons/icon-192.png', import.meta.url));
  const requests = [];
  await context.route('https://api.os.uk/maps/raster/v1/zxy/**', async route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname);
    if (denied && url.pathname.includes('Leisure_27700/7/')) {
      await route.fulfill({ status: 403, contentType: 'text/xml', body: '<ExceptionText>A Premium Plan is required to access Premium Data</ExceptionText>', headers: { 'access-control-allow-origin': '*' } });
    } else await route.fulfill({ contentType: 'image/png', body: image, headers: { 'access-control-allow-origin': '*', 'cache-control': 'public,max-age=3600' } });
  });
  await page.goto('/#more');
  await expect(page.locator('#offline-status')).toContainText('Offline core ready');
  await page.getByLabel('OS Data Hub browser API key', { exact: true }).fill('test-browser-key');
  await page.getByRole('button', { name: 'Save map settings', exact: true }).click();
  await expect(page.locator('#message')).toContainText('Map settings saved');
  return requests;
}

async function choose(page, value) {
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption(value);
  await expect(page.locator('#map')).toHaveAttribute('data-crs', value === 'os-leisure' ? 'EPSG:27700' : 'EPSG:3857');
}

test('OS styles switch across CRSs without losing course position, controls or marker alignment', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await prepare(page, context);
  await choose(page, 'os');
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  const projected = proj4('EPSG:4326', BNG.definition, [-1.813691, 53.364761]);
  for (const value of ['os-leisure', 'os-light', 'os-road', 'os', 'os-leisure', 'none']) {
    await choose(page, value);
    const label = value === 'os-leisure' ? 'Leisure_27700' : value === 'os-light' ? 'Light_3857' : value === 'os-road' ? 'Road_3857' : 'Outdoor_3857';
    if (value !== 'none') {
      const tiles = page.locator(`img.leaflet-tile-loaded[src*="${label}"]`);
      await expect.poll(() => tiles.count()).toBeGreaterThan(0);
      if (value === 'os-leisure') {
        const layout = await tiles.evaluateAll(images => images.map(image => {
          const box = image.getBoundingClientRect();
          return { src: image.src, x: box.x, y: box.y, width: box.width, height: box.height };
        }));
        const viewport = await page.locator('#map').boundingBox();
        const centres = layout.map(tile => {
          const [, z, x, y] = new URL(tile.src).pathname.match(/Leisure_27700\/(\d+)\/(\d+)\/(\d+)\.png/).map(Number);
          const resolution = BNG.resolutions[z];
          return { x: tile.x + (projected[0] - BNG.origin[0] - x * 256 * resolution) / resolution * tile.width / 256, y: tile.y + (BNG.origin[1] - projected[1] - y * 256 * resolution) / resolution * tile.height / 256 };
        });
        for (const centre of centres) {
          expect(Math.abs(centre.x - (viewport.x + viewport.width / 2))).toBeLessThan(3);
          expect(Math.abs(centre.y - (viewport.y + viewport.height / 2))).toBeLessThan(3);
        }
      }
    }
    await expect(page.locator('.leaflet-control-zoom')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Enter map fullscreen', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Show current location', exact: true })).toHaveCount(1);
    await expect(page.locator('#map-waypoint-status')).toContainText('10 race locations and 16 food stops');
    await expect(page.locator('.cp-marker')).toHaveCount(0);
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.locator('#map-elevation-chart svg')).toBeVisible();
    await expect.poll(async () => Number(await page.locator('#map-elevation-chart svg').getAttribute('data-visible-km'))).toBeGreaterThan(0);
    await expect.poll(async () => Number(await page.locator('#map-elevation-chart svg').getAttribute('data-visible-km'))).toBeLessThan(30);
  }
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#covered')).toHaveText('0.0 km');
  expect(errors).toEqual([]);
});

test('OS access check surfaces denied Leisure detail without silently selecting another map', async ({ page, context }) => {
  await prepare(page, context, true);
  await page.getByRole('button', { name: 'Check OS key & Leisure access', exact: true }).click();
  await expect(page.locator('#os-access-status')).toContainText('Outdoor: available');
  await expect(page.locator('#os-access-status')).toContainText('Leisure detail: Premium Plan required (HTTP 403)');
  await choose(page, 'os-leisure');
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  await expect(page.locator('#tile-status')).toContainText('Premium Plan required');
  await expect(page.getByRole('combobox', { name: 'Map', exact: true })).toHaveValue('os-leisure');
  await expect(page.locator('#map')).toHaveAttribute('data-crs', 'EPSG:27700');
});

test('Leisure projection assets and route are available after an offline reload', async ({ page, context }) => {
  await prepare(page, context);
  await choose(page, 'os-leisure');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#map')).toHaveAttribute('data-crs', 'EPSG:27700');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('#map-waypoint-status')).toContainText('10 race locations and 16 food stops');
  await expect(page.locator('.cp-marker')).toHaveCount(0);
  await choose(page, 'none');
  await expect(page.locator('#tile-status')).toContainText('Route only');
});

test('unreadable OS error responses explain CORS and Premium requirements without inventing an HTTP status', async ({ page, context }) => {
  await prepare(page, context);
  await context.route('https://api.os.uk/maps/raster/v1/zxy/Leisure_27700/**', route => route.abort('failed'));
  await choose(page, 'os-leisure');
  await page.getByRole('button', { name: 'My course position', exact: true }).click();
  await expect(page.locator('#tile-status')).toContainText('network/CORS');
  await expect(page.locator('#tile-status')).toContainText('Premium Plan');
  await expect(page.locator('#tile-status')).not.toContainText('HTTP 403');
  await expect(page.getByRole('combobox', { name: 'Map', exact: true })).toHaveValue('os-leisure');
});

import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const customHost = 'tiles.example.test';
const customTemplate = `https://${customHost}/{z}/{x}/{y}.png`;
const providerPattern = /https:\/\/(tiles\.example\.test|[^/]*tile\.openstreetmap\.org)\//;

async function prepare(page, context) {
  const image = await readFile(new URL('../../icons/icon-192.png', import.meta.url));
  const network = { offline: false, custom: [], osm: [] };
  await context.route(providerPattern, async route => {
    const request = route.request();
    const requests = new URL(request.url()).hostname === customHost
      ? network.custom : network.osm;
    requests.push({ url: request.url(), worker: !!request.serviceWorker() });
    if (network.offline) return route.abort('internetdisconnected');
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: image,
      headers: {
        'access-control-allow-origin': '*',
        'cache-control': 'public,max-age=3600',
      },
    });
  });
  await page.goto('/');
  await page.getByRole('link', { name: /More/ }).click();
  await expect(page.getByText(/^Offline core ready:/)).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  return network;
}

async function saveSettings(page, { permission, attribution = 'Integration tile provider' }) {
  await page.getByRole('link', { name: /More/ }).click();
  await page.getByLabel('Custom EPSG:3857 XYZ tile URL').fill(customTemplate);
  await page.getByLabel('Custom provider attribution (plain text)').fill(attribution);
  await page.getByRole('checkbox', { name: /My provider explicitly permits/ })
    .setChecked(permission);
  await page.getByRole('button', { name: 'Save map settings', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /Map settings saved/ }))
    .toBeVisible();
}

async function selectLayer(page, label = 'Custom licensed tiles') {
  await page.getByRole('link', { name: /Navigate/ }).click();
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption({ label });
}

async function loadedTiles(page, host = customHost, zoom = null) {
  const tiles = page.locator(zoom === null ? `img.leaflet-tile[src*="${host}"]` : `img.leaflet-tile[src^="https://${host}/${zoom}/"]`);
  await expect.poll(() => tiles.count()).toBeGreaterThan(0);
  await expect.poll(() => tiles.evaluateAll(images =>
    images.filter(image => !image.complete || image.naturalWidth === 0)
      .map(image => image.src),
  )).toEqual([]);
  return tiles.evaluateAll(images => images.map(image => image.src).sort());
}

async function savedCount(page) {
  await page.getByRole('button', { name: 'Check saved tiles', exact: true }).click();
  const coverage = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'Offline map coverage' }),
  });
  await expect(coverage).toContainText(/\d+ permitted visited tiles saved/);
  return Number((await coverage.innerText()).match(/(\d+) permitted visited tiles saved/)[1]);
}

async function cachedProviderUrls(page, host) {
  return page.evaluate(async providerHost => {
    const urls = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (new URL(request.url).hostname.endsWith(providerHost)) urls.push(request.url);
      }
    }
    return urls.sort();
  }, host);
}

test('only visited custom tiles are saved and survive an offline reload', async ({ page, context }) => {
  const network = await prepare(page, context);
  await saveSettings(page, { permission: true });
  expect(network.custom).toHaveLength(0);
  await selectLayer(page);
  const visited = await loadedTiles(page);
  await expect.poll(() => savedCount(page)).toBeGreaterThan(0);
  expect(network.custom.some(request => request.worker)).toBe(true);
  expect([...new Set(network.custom.map(request => request.url))].sort()).toEqual(visited);
  expect(await cachedProviderUrls(page, customHost)).toEqual(visited);

  network.offline = true;
  await context.setOffline(true);
  const workerResponses = [];
  page.on('response', response => {
    if (new URL(response.url()).hostname === customHost) {
      workerResponses.push(response.fromServiceWorker());
    }
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Navigate.', exact: true })).toBeVisible();
  expect.soft(await cachedProviderUrls(page, customHost)).toEqual(visited);
  expect(await loadedTiles(page)).toEqual(visited);
  expect(workerResponses.length).toBeGreaterThan(0);
  expect(workerResponses.every(Boolean)).toBe(true);
  expect(await savedCount(page)).toBe(visited.length);
});

test('cached tiles survive worker termination without reloading or reconfiguring the page', async ({ page, context }) => {
  const network = await prepare(page, context);
  await saveSettings(page, { permission: true });
  await selectLayer(page);
  const visited = await loadedTiles(page);
  await expect.poll(() => cachedProviderUrls(page, customHost)).toEqual(visited);
  const originalZoom = Number(new URL(visited[0]).pathname.split('/')[1]);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.locator(`img.leaflet-tile[src^="https://${customHost}/${originalZoom}/"]`)).toHaveCount(0);
  await loadedTiles(page);
  const allSaved = await cachedProviderUrls(page, customHost);

  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const versions = new Map();
  const stopped = new Set();
  cdp.on('ServiceWorker.workerVersionUpdated', event => {
    for (const version of event.versions) {
      versions.set(version.versionId, version);
      if (version.runningStatus === 'stopped') stopped.add(version.versionId);
    }
  });
  await cdp.send('ServiceWorker.enable');
  await expect.poll(() => [...versions.values()].some(version =>
    version.scriptURL.startsWith('http://127.0.0.1:4173/')
      && version.runningStatus === 'running',
  )).toBe(true);
  const versionId = [...versions.values()].find(version =>
    version.scriptURL.startsWith('http://127.0.0.1:4173/')
      && version.runningStatus === 'running',
  ).versionId;
  await cdp.send('ServiceWorker.stopAllWorkers');
  await expect.poll(() => stopped.has(versionId)).toBe(true);

  network.offline = true;
  // Provider requests are aborted by the context route; setOffline hangs on a stopped worker target.
  const cachedResponses = new Set();
  page.on('response', response => {
    if (visited.includes(response.url()) && response.fromServiceWorker() && response.ok()) {
      cachedResponses.add(response.url());
    }
  });
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(page.locator('#map .leaflet-zoom-anim')).toHaveCount(0);
  await expect.poll(() => versions.get(versionId)?.runningStatus).toBe('running');
  const returned = await loadedTiles(page, customHost, originalZoom);
  expect(returned.length).toBeGreaterThan(0);
  expect(returned.every(url => visited.includes(url))).toBe(true);
  await expect.poll(() => [...cachedResponses].sort()).toEqual(returned);
  expect(await cachedProviderUrls(page, customHost)).toEqual(allSaved);
  expect(await savedCount(page)).toBe(allSaved.length);
  await cdp.detach();
});

test('custom caching requires consent and disabling it clears saved tiles', async ({ page, context }) => {
  const network = await prepare(page, context);
  await expect(page.getByRole('checkbox', { name: /My provider explicitly permits/ }))
    .not.toBeChecked();
  await saveSettings(page, { permission: false });
  await selectLayer(page);
  await loadedTiles(page);
  expect(await savedCount(page)).toBe(0);
  expect(await cachedProviderUrls(page, customHost)).toEqual([]);

  await saveSettings(page, { permission: true });
  await selectLayer(page, 'Offline route only');
  await selectLayer(page);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await loadedTiles(page);
  await expect.poll(() => savedCount(page)).toBeGreaterThan(0);
  expect(network.custom.some(request => request.worker)).toBe(true);
  await saveSettings(page, { permission: false });
  await selectLayer(page);
  await loadedTiles(page);
  await expect.poll(() => savedCount(page)).toBe(0);
  expect(await cachedProviderUrls(page, customHost)).toEqual([]);
});

test('custom attribution is text and OSM standard tiles are never persistently cached', async ({ page, context }) => {
  const network = await prepare(page, context);
  const attribution = '<img src=x onerror="document.body.dataset.tileInjection=1">Tile provider';
  await saveSettings(page, { permission: true, attribution });
  await selectLayer(page);
  await loadedTiles(page);
  const map = page.getByRole('region', { name: 'Interactive race route map' });
  await expect(map).toContainText(attribution);
  await expect(map.locator('.leaflet-control-attribution img')).toHaveCount(0);
  expect(await page.locator('body').getAttribute('data-tile-injection')).toBeNull();
  await expect.poll(() => savedCount(page)).toBeGreaterThan(0);

  await selectLayer(page, 'OpenStreetMap · online');
  await loadedTiles(page, 'tile.openstreetmap.org');
  await page.getByRole('button', { name: 'Clear saved tiles', exact: true }).click();
  await expect.poll(() => savedCount(page)).toBe(0);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await loadedTiles(page, 'tile.openstreetmap.org');
  expect(network.osm.length).toBeGreaterThan(0);
  expect(await savedCount(page)).toBe(0);
  expect(await cachedProviderUrls(page, 'tile.openstreetmap.org')).toEqual([]);
});

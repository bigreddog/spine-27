import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { makeRoute, atDistance } from '../../js/core.js';
import { initialRace } from '../../js/store.js';

test('checkpoint guidance advances from position without any visit controls or prompts', async ({ page }) => {
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Log checkpoint|Record arrival|Record departure/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open navigation', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await page.getByLabel('Distance along route (km)').fill((race.checkpoints.find(cp => cp.id === 'hebden').km + 0.3).toFixed(2));
  await page.getByRole('button', { name: 'Confirm position', exact: true }).click();
  await expect(page.locator('#next-name')).toHaveText('Malham Tarn');
  await page.getByRole('link', { name: 'Checkpoints', exact: true }).click();
  await expect(page.getByRole('button', { name: /Log visit|Edit log|Record/ })).toHaveCount(0);
  await expect(page.locator('#log-dialog,[data-log],.cp-log')).toHaveCount(0);
  await expect(page.locator('.checkpoint').nth(1)).toContainText('Behind current progress');
  await expect(page.locator('.checkpoint').nth(1)).not.toContainText('without a logged arrival');
});

test('GPS passing a station changes the next checkpoint without recording a visit', async ({ page, context }) => {
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  const cp = race.checkpoints.find(p => p.id === 'malham');
  const fix = atDistance(makeRoute(race.points), cp.km + 0.4);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: fix.lat, longitude: fix.lon, accuracy: 10 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await page.getByLabel('Distance along route (km)').fill((cp.km + 0.22).toFixed(2));
  await page.getByRole('button', { name: 'Confirm position', exact: true }).click();
  await expect(page.locator('#next-name')).toHaveText('Malham Tarn');
  await page.getByRole('link', { name: 'Open navigation', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
  await page.getByRole('button', { name: 'Start GPS', exact: true }).click();
  await expect(page.locator('#gps-status')).toContainText('GPS ±10 m');
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-name')).toHaveText('Hawes');
});

test('rounded manual finish distance completes the route without a finish-record action', async ({ page }) => {
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Update my position', exact: true }).click();
  await page.getByLabel('Distance along route (km)').fill(race.checkpoints.at(-1).km.toFixed(2));
  await page.getByRole('button', { name: 'Confirm position', exact: true }).click();
  await expect(page.locator('#next-name')).toHaveText('Route complete.');
  await expect(page.locator('#progress-percent')).toHaveText('100%');
  await expect(page.locator('#remaining')).toHaveText('0.0 km');
  await expect(page.getByRole('button', { name: /Record|Log/ })).toHaveCount(0);
});

test('legacy backup visits are ignored and excluded from subsequent exports', async ({ page }) => {
  const race = JSON.parse(await readFile(new URL('../../data/race.json', import.meta.url), 'utf8'));
  const legacy = initialRace();
  legacy.km = race.checkpoints.find(cp => cp.id === 'hebden').km + 0.3;
  legacy.settings.speed = 5.1;
  legacy.logs = { hebden: { arrival: Date.parse(legacy.start) + 10 * 3600000 } };
  await page.goto('/#more');
  await expect(page.getByRole('heading', { name: 'Prepare & adjust.' })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#import').setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, race: legacy })) });
  await expect(page.locator('#message')).toContainText('backup restored');
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-name')).toHaveText('Malham Tarn');
  await page.getByRole('link', { name: 'More', exact: true }).click();
  const promise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export real race backup', exact: true }).click();
  const backup = JSON.parse(await readFile(await (await promise).path(), 'utf8'));
  expect(backup.race).not.toHaveProperty('logs');
  expect(backup.race.km).toBe(legacy.km);
  expect(backup.race.settings.speed).toBe(5.1);
});

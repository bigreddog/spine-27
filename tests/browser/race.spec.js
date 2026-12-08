import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

async function load(page) {
  await page.goto('/');
  await expect(page.locator('#next-distance')).not.toHaveText('—');
}
async function more(page) {
  await page.getByRole('link', { name: 'More', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Prepare & adjust.' })).toBeVisible();
}
async function simulate(page, scenario) {
  await more(page);
  await page.getByRole('button', { name: 'Enter simulation', exact: true }).click();
  if (scenario) await page.getByRole('button', { name: scenario, exact: true }).click();
}

test('real race, manual progress and reload persist without marking checkpoints visited', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await load(page);
  await expect(page.locator('#next-name')).toHaveText('Hebden Hey');
  await page.getByRole('button', { name: 'Update my position' }).click();
  await page.getByLabel('Distance along route (km)').fill('42.5');
  await page.getByRole('button', { name: 'Confirm position' }).click();
  await expect(page.locator('#covered')).toHaveText('42.5 km');
  await page.reload();
  await expect(page.locator('#covered')).toHaveText('42.5 km');
  await page.getByRole('link', { name: 'Checkpoints', exact: true }).click();
  await expect(page.locator('.cp-log')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('simulation night approach and progress never mutate the real race', async ({ page }) => {
  await load(page);
  await simulate(page, 'Night approach · CP1');
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-distance')).toHaveText('5.0');
  await expect(page.locator('#simulation-banner')).toBeVisible();
  await more(page);
  await page.getByRole('button', { name: 'Advance 1 hour', exact: true }).click();
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect.poll(async () => Number(await page.locator('#next-distance').textContent())).toBeLessThan(5);
  await expect(page.getByRole('link', { name: 'Open navigation', exact: true })).toBeVisible();
  await page.locator('#exit-simulation').click();
  await expect(page.locator('#covered')).toHaveText('0.0 km');
  await page.reload();
  await expect(page.locator('#mode-label')).toHaveText('REAL RACE');
  await expect(page.locator('#covered')).toHaveText('0.0 km');
});

test('late cutoff and reaching the course end are unambiguous without check-ins', async ({ page }) => {
  await load(page);
  await simulate(page, 'Late at Bellingham');
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-name')).toHaveText('Bellingham');
  await expect(page.locator('#critical')).toContainText('cut-off has passed');
  await expect(page.locator('#next-cutoff')).toContainText('Past cut-off');
  await more(page);
  await page.getByRole('button', { name: 'Final kilometres', exact: true }).click();
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-name')).toHaveText('Kirk Yetholm');
  await expect(page.locator('#next-distance')).toHaveText('4.0');
  await more(page);
  await page.locator('#sim-progress').focus();
  await page.locator('#sim-progress').press('End');
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-name')).toHaveText('Route complete.');
  await expect(page.locator('#progress-percent')).toHaveText('100%');
});

test('ETA recalculates for pace, rest and miles, with separate CP1 cutoffs', async ({ page }) => {
  await load(page);
  const initial = await page.locator('#next-duration').textContent();
  await more(page);
  await page.getByLabel('Flat-ground speed (km/h)').fill('3');
  await page.getByRole('combobox', { name: 'Distance units', exact: true }).selectOption('mi');
  await page.getByRole('button', { name: 'Save race plan', exact: true }).click();
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-duration')).not.toHaveText(initial);
  await expect(page.locator('#next-unit')).toHaveText('mi to go');
  await expect(page.locator('#next-cutoff')).toContainText('leave by');
  await page.getByRole('link', { name: 'Checkpoints', exact: true }).click();
  await expect(page.locator('.checkpoint').nth(1)).toContainText('20h / leave by');
  await expect(page.locator('.checkpoint').nth(1)).toContainText('22h');
});

test('offline shell reloads including Leaflet route, weather and race book', async ({ page, context }) => {
  await load(page);
  await more(page);
  await expect(page.locator('#offline-status')).toContainText('Offline core ready', { timeout: 30000 });
  await page.reload();
  await expect(page.locator('#offline-status')).toContainText('Offline core ready');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#connection')).toHaveText('OFFLINE');
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-distance')).toHaveText('71.4');
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('link', { name: 'Weather', exact: true }).click();
  await expect(page.locator('.weather-card')).toHaveCount(3);
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const cache = await caches.open(names.find(name => name.endsWith('-core')));
    const response = await cache.match(new URL('winterspine27_racepack_v44-pdf.pdf', location.href));
    return response?.status;
  });
  expect(cached).toBe(200);
});

test('GPS permission denial, poor accuracy and off-course fixes hold progress', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.364761, longitude: -1.813691, accuracy: 10 });
  await load(page);
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
  await page.getByRole('button', { name: 'Start GPS', exact: true }).click();
  await expect(page.locator('#gps-status')).toContainText('GPS ±10 m');
  await page.getByRole('button', { name: 'Follow off', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Follow on', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await context.setGeolocation({ latitude: 53.38, longitude: -1.79, accuracy: 10 });
  await expect(page.locator('#gps-status')).toContainText('OFF ROUTE');
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#covered')).toHaveText('0.0 km');
  await page.getByRole('link', { name: 'Navigate', exact: true }).click();
  await context.setGeolocation({ latitude: 53.364761, longitude: -1.813691, accuracy: 300 });
  await expect(page.locator('#gps-status')).toContainText('Poor GPS accuracy');
  await page.getByRole('button', { name: 'Stop GPS', exact: true }).click();
  await context.clearPermissions();
  await context.grantPermissions([]);
  await page.getByRole('button', { name: 'Start GPS', exact: true }).click();
  await expect(page.locator('#gps-status')).toContainText(/denied|timed out/);
});

test('forecast has no invented race weather and handles preview, hazards and outage', async ({ page }) => {
  let requested = 0;
  await page.route('https://api.open-meteo.com/**', async request => {
    requested++;
    const now = new Date();
    now.setUTCMinutes(0, 0, 0);
    const times = Array.from({ length: 60 }, (_, i) => now.getTime() / 1000 + i * 3600);
    const values = value => times.map(() => value);
    await request.fulfill({ json: [1, 2, 3].map(() => ({ elevation: 500, hourly: { time: times, temperature_2m: values(-3), apparent_temperature: values(-10), precipitation: values(1), wind_speed_10m: values(35), wind_gusts_10m: values(70), weather_code: values(73), visibility: values(500), snowfall: values(.5) } })) });
  });
  await load(page);
  await page.getByRole('link', { name: 'Weather', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh forecasts', exact: true }).click();
  await expect(page.locator('#weather-status')).toContainText('outside the seven-day');
  expect(requested).toBe(0);
  await page.getByLabel('Live preview from today').check();
  await page.getByRole('button', { name: 'Refresh forecasts', exact: true }).click();
  await expect(page.locator('#weather-status')).toContainText('3/3');
  await expect(page.locator('#weather-status')).toContainText('LIVE PREVIEW');
  await expect(page.locator('.weather-temp').first()).toHaveText('-3.0°C');
  await expect(page.locator('.weather-card').first()).toContainText('Severe wind chill');
  await page.route('https://api.open-meteo.com/**', request => request.abort('internetdisconnected'));
  await page.getByRole('button', { name: 'Refresh forecasts', exact: true }).click();
  await expect(page.locator('#weather-status')).toContainText('failed');
  await expect(page.locator('.weather-card').first()).toContainText('Saved forecast');
});

test('invalid backup is rejected; real backup survives simulation and excludes mapping keys', async ({ page }) => {
  await load(page);
  await more(page);
  await page.locator('#import').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"version":1,"race":{"km":-9}}') });
  await expect(page.locator('#message')).toContainText('not restored');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export real race backup' }).click();
  const download = await downloadPromise;
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.race.km).toBe(0);
  expect(backup.race).not.toHaveProperty('logs');
  expect(backup).not.toHaveProperty('osKey');
  await page.getByRole('button', { name: 'Enter simulation', exact: true }).click();
  await page.getByRole('button', { name: 'Final kilometres', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#import').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.locator('#mode-label')).toHaveText('REAL RACE');
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#covered')).toHaveText('0.0 km');
});

test('all views fit 320/768/1024/1440 screens and meet automated WCAG AA checks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await load(page);
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const view of ['now', 'navigate', 'checkpoints', 'weather', 'more']) {
      await page.goto(`/#${view}`);
      await expect(page.locator('#next-distance')).not.toHaveText('—');
      if (view === 'navigate') await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
      const dimensions = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: innerWidth }));
      expect(dimensions.page, `${view} overflows at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
    }
  }
  for (const theme of ['dark', 'light']) {
    for (const view of ['now', 'navigate', 'checkpoints', 'weather', 'more']) {
      await page.goto(`/#${view}`);
      if (view === 'navigate') await page.getByRole('combobox', { name: 'Map', exact: true }).selectOption('none');
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations, `${theme}/${view}: ${JSON.stringify(result.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })))}`).toEqual([]);
    }
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to light theme' }).click();
  }
});

test('checkpoint correction follows GPX distance, rejects crossed ordering and stays isolated in simulation', async ({ page }) => {
  await load(page);
  await simulate(page);
  await page.getByText('Correct a confirmed checkpoint position', { exact: true }).click();
  await page.getByLabel('Confirmed cumulative route km').fill('75');
  await page.getByLabel('Source / reason').fill('Playtest official update');
  await page.getByRole('button', { name: 'Save position correction', exact: true }).click();
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-distance')).toHaveText('75.0');
  await more(page);
  await page.getByLabel('Confirmed cumulative route km').fill('200');
  await page.getByRole('button', { name: 'Save position correction', exact: true }).click();
  await expect(page.locator('#message')).toContainText('station order');
  await page.locator('#exit-simulation').click();
  await page.getByRole('link', { name: 'Now', exact: true }).click();
  await expect(page.locator('#next-distance')).toHaveText('71.4');
});

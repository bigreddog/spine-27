import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialRace, validateBackup, correctedCheckpoints } from '../js/store.js';
import { forecastTargets, extractForecast, forecastAge, validateSnapshot } from '../js/weather.js';
import { makeRoute } from '../js/core.js';

const route = makeRoute([[54, -2, 0], [55, -2, 500]]);
const cps = [{ id: 'a', km: 20, type: 'checkpoint' }, { id: 'finish', km: route.totalKm, type: 'finish' }];

test('race states have independent checklists and no visit records', () => {
  const a = initialRace(), b = initialRace();
  a.checks.push('water');
  assert.equal(Object.hasOwn(a, 'logs'), false);
  assert.deepEqual(b.checks, []);
});

test('backup validation rejects impossible distances, invalid dates and unknown correction IDs', () => {
  const backup = { version: 1, race: initialRace() };
  assert.doesNotThrow(() => validateBackup(backup, route.totalKm, cps));
  assert.throws(() => validateBackup({ ...backup, race: { ...backup.race, km: 10000 } }, route.totalKm, cps), /distance/i);
  assert.throws(() => validateBackup({ ...backup, race: { ...backup.race, corrections: { typo: { km: 20, reason: 'Wrong checkpoint' } } } }, route.totalKm, cps), /checkpoint/i);
  assert.throws(() => validateBackup({ ...backup, race: { ...backup.race, start: 'bad' } }, route.totalKm, cps), /start/i);
});

test('legacy backup visit records are discarded while progress and settings are preserved', () => {
  const race = { ...initialRace(), km: 25, logs: { a: { arrival: 1, departure: 2 } } };
  const restored = validateBackup({ version: 1, race }, route.totalKm, cps);
  assert.equal(restored.km, 25);
  assert.deepEqual(restored.settings, race.settings);
  assert.equal(Object.hasOwn(restored, 'logs'), false);
});

test('checkpoint correction rejects crossed station order and preserves source coordinate', () => {
  const out = correctedCheckpoints(cps, { a: { km: 21, reason: 'Official update' } }, route.totalKm);
  assert.equal(out[0].km, 21);
  assert.equal(out[0].corrected, true);
  assert.throws(() => correctedCheckpoints(cps, { a: { km: route.totalKm + 2, reason: 'bad' } }, route.totalKm), /order|distance/i);
});

test('forecast positions use ETA and are capped at finish with exact 12/24/36-hour times', () => {
  const state = initialRace();
  const now = Date.parse('2027-01-10T08:00Z');
  const targets = forecastTargets(route, cps, state, now);
  assert.deepEqual(targets.map(t => t.hours), [12, 24, 36]);
  assert.equal(targets[0].time, now + 12 * 3600000);
  assert.ok(targets[0].km < targets[1].km);
  assert.equal(targets[2].km, route.totalKm);
});

test('missing forecast hours or null weather are unavailable, never zero degrees', () => {
  const target = { time: 3600000 };
  const base = { hourly: { time: [3600], temperature_2m: [null], apparent_temperature: [0], precipitation: [0], wind_speed_10m: [2], wind_gusts_10m: [3], weather_code: [0], visibility: [10000], snowfall: [0] } };
  assert.equal(extractForecast(base, target).available, false);
  base.hourly.temperature_2m[0] = -2;
  assert.equal(extractForecast(base, target).temperature, -2);
  assert.equal(extractForecast(base, { time: 20 * 3600000 }).available, false);
});

test('saved weather has explicit stale and expired states', () => {
  assert.equal(forecastAge(0, 3600000), 'Saved forecast');
  assert.equal(forecastAge(0, 4 * 3600000), 'Stale forecast');
  assert.equal(forecastAge(0, 13 * 3600000), 'Expired forecast');
});

test('corrupted saved readings cannot crash the app or be rendered as valid forecasts', () => {
  const state = initialRace(), now = Date.now();
  const cards = forecastTargets(route, cps, state, now).map(target => ({ target, weather: { available: false, reason: 'No forecast' } }));
  assert.doesNotThrow(() => validateSnapshot({ fetched: now, mode: 'real-preview', cards }));
  cards[0].weather = { available: true, temperature: 'cold' };
  assert.throws(() => validateSnapshot({ fetched: now, mode: 'real-preview', cards }), /forecast/i);
  assert.throws(() => validateSnapshot({ fetched: Number.MAX_VALUE, mode: 'real-preview', cards }), /forecast/i);
});

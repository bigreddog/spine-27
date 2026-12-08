import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute, atDistance, projectPosition, travelHours, arrivalHours, predictPosition, nextCheckpoint, cutoffStatus, gpsQuality, validateSettings } from '../js/core.js';

const route = makeRoute([[54, -2, 100], [54.01, -2, 200], [54.02, -2, 100]]);
const settings = { speed: 4, climbRate: 600, fatigue: 1, rest: 60, monitorRest: 10 };
const checkpoints = [
  { id: 'a', km: 1, type: 'checkpoint', cutoff: 20 },
  { id: 'b', km: 2, type: 'monitor', cutoff: 30 },
];

test('route distances and ascent are cumulative and interpolate at endpoints', () => {
  assert.ok(route.totalKm > 2.2 && route.totalKm < 2.3);
  assert.equal(route.ascent, 100);
  assert.equal(atDistance(route, -1).km, 0);
  assert.equal(atDistance(route, 99).km, route.totalKm);
  assert.ok(Math.abs(atDistance(route, route.totalKm / 2).ele - 200) < 0.01);
});

test('terrain costs more time than flat terrain and fatigue increases ETA', () => {
  const flat = makeRoute([[54, -2, 100], [54.01, -2, 100]]);
  const hill = makeRoute([[54, -2, 100], [54.01, -2, 400]]);
  assert.ok(travelHours(hill, 0, hill.totalKm, settings) > travelHours(flat, 0, flat.totalKm, settings));
  assert.equal(travelHours(hill, 1, 0, settings), 0);
  assert.ok(travelHours(hill, 0, 1, { ...settings, fatigue: 1.5 }) > travelHours(hill, 0, 1, settings));
});

test('arrival includes intermediate rests but not the destination rest', () => {
  const moving = travelHours(route, 0, 2, settings);
  assert.ok(Math.abs(arrivalHours(route, 0, 2, settings, checkpoints) - moving - 1) < 0.001);
  assert.equal(arrivalHours(route, 0, 1, settings, checkpoints), travelHours(route, 0, 1, settings));
});

test('planned stops behind the current position are excluded without a visit record', () => {
  const moving = travelHours(route, 1.3, 2, settings);
  assert.equal(arrivalHours(route, 1.3, 2, settings, checkpoints), moving);
  assert.equal(predictPosition(route, 1, 0.25, settings, checkpoints), 1);
});

test('prediction respects a checkpoint rest and does not go beyond finish', () => {
  const reach = travelHours(route, 0, 1, settings);
  assert.ok(Math.abs(predictPosition(route, 0, reach + 0.5, settings, checkpoints) - 1) < 0.01);
  assert.ok(predictPosition(route, 0, reach + 1.1, settings, checkpoints) > 1);
  assert.equal(predictPosition(route, 0, 200, settings, checkpoints), route.totalKm);
});

test('GPS projects onto a segment, detects off-route and ambiguous out-and-back', () => {
  const p = projectPosition(route, 54.005, -2);
  assert.ok(p.offMetres < 1);
  assert.ok(Math.abs(p.km - route.totalKm / 4) < 0.01);
  assert.ok(projectPosition(route, 54.005, -1.99).offMetres > 500);
  const loop = makeRoute([[54, -2, 0], [54.05, -2, 0], [54, -2, 0]]);
  assert.equal(projectPosition(loop, 54.01, -2).ambiguous, true);
  assert.equal(projectPosition(loop, 54.01, -2, 1).ambiguous, false);
});

test('next checkpoint follows progress with a 250 m buffer and needs no check-in', () => {
  assert.equal(nextCheckpoint(checkpoints, 1.1).id, 'a');
  assert.equal(nextCheckpoint(checkpoints, 1.3).id, 'b');
  assert.equal(nextCheckpoint(checkpoints, 3), null);
  const finish = { id: 'finish', km: route.totalKm, type: 'finish' };
  const course = [checkpoints[0], finish];
  assert.equal(nextCheckpoint(course, route.totalKm - 0.01).id, 'finish');
  assert.equal(nextCheckpoint(course, route.totalKm), null);
  assert.equal(nextCheckpoint([...checkpoints, finish], route.totalKm), null);
});

test('cutoff reports missed vs tight vs buffer, without treating zero as absent', () => {
  assert.equal(cutoffStatus(20, 21).label, 'Past cut-off');
  assert.equal(cutoffStatus(20, 19.5).label, 'Tight buffer');
  assert.equal(cutoffStatus(20, 15).label, 'Within cut-off');
  assert.equal(cutoffStatus(null, 15).label, 'No published cut-off');
  assert.equal(cutoffStatus(0, 1).label, 'Past cut-off');
});

test('GPS does not present inaccurate, stale or future fixes as usable', () => {
  assert.equal(gpsQuality({ accuracy: 10, timestamp: 100000 }, 100000).usable, true);
  assert.equal(gpsQuality({ accuracy: 200, timestamp: 100000 }, 100000).usable, false);
  assert.equal(gpsQuality({ accuracy: 10, timestamp: 1 }, 1000000).usable, false);
  assert.equal(gpsQuality({ accuracy: 10, timestamp: 200000 }, 100000).usable, false);
});

test('settings reject nonfinite and impossible pace inputs', () => {
  assert.throws(() => validateSettings({ ...settings, speed: 0 }), /speed/i);
  assert.throws(() => validateSettings({ ...settings, climbRate: NaN }), /climb/i);
  assert.throws(() => validateSettings({ ...settings, rest: -5 }), /rest/i);
  assert.doesNotThrow(() => validateSettings(settings));
});

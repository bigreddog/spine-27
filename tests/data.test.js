import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { makeRoute, atDistance } from '../js/core.js';
import { parseGpx } from '../scripts/gpx.mjs';

test('generated navigation preserves every supplied GPX coordinate without scaling or simplification', async () => {
  const [gpx, json] = await Promise.all([
    readFile(new URL('../t327542071_27winterfullspine.gpx', import.meta.url), 'utf8'),
    readFile(new URL('../data/race.json', import.meta.url), 'utf8'),
  ]);
  const source = [...gpx.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)">\s*<ele>([^<]+)<\/ele>/g)]
    .map(match => [Number(match[1]), Number(match[2]), Math.round(Number(match[3]) * 10) / 10]);
  const data = JSON.parse(json);
  assert.deepEqual(data.points, source);
  const route = makeRoute(data.points);
  assert.equal(data.checkpoints.at(-1).km, route.totalKm);
  data.checkpoints.forEach((cp, i) => {
    assert.ok(cp.km >= 0 && cp.km <= route.totalKm);
    if (i) assert.ok(cp.km > data.checkpoints[i - 1].km);
    const point = atDistance(route, cp.km);
    assert.ok(Number.isFinite(point.lat) && Number.isFinite(point.lon));
  });

  assert.equal(data.checkpoints.find(cp => cp.id === 'hebden').approximate, false);
  assert.equal(data.checkpoints.find(cp => cp.id === 'byrness').approximate, true);
});

test('map markers contain only the race aid stations, controls, start and finish', async () => {
  const data = JSON.parse(await readFile(new URL('../data/race.json', import.meta.url), 'utf8'));
  assert.deepEqual(data.waypoints.map(p => p.id), [
    'start', 'hebden', 'malham', 'hawes', 'langdon', 'dufton', 'alston', 'bellingham', 'byrness', 'finish',
  ]);
  assert.equal(data.waypoints.filter(p => p.type === 'checkpoint').length, 5);
  assert.equal(data.waypoints.filter(p => p.type === 'monitor').length, 3);
  for (const point of data.waypoints) {
    const station = data.checkpoints.find(cp => cp.id === point.id);
    assert.equal(point.lat, station.lat);
    assert.equal(point.lon, station.lon);
    assert.equal(point.grid, station.grid);
    assert.equal(point.number, station.number);
    assert.equal(point.approximate, station.approximate);
    assert.ok(['gpx', 'race-book', 'approximate-village'].includes(point.source));
  }
});

test('CP1 uses the GPX out-and-back turnaround and CP1.5 uses the earlier marked waypoint', async () => {
  const data = JSON.parse(await readFile(new URL('../data/race.json', import.meta.url), 'utf8'));
  const route = makeRoute(data.points);
  for (const [id, index, coordinates] of [
    ['hebden', 844, [53.743419, -2.009339]],
    ['malham', 1548, [54.088058, -2.163723]],
  ]) {
    const cp = data.checkpoints.find(p => p.id === id);
    const marker = data.waypoints.find(p => p.id === id);
    assert.deepEqual([cp.lat, cp.lon], coordinates);
    assert.equal(cp.km, route.points[index].km);
    assert.equal(cp.gpxTrackIndex, index);
    assert.equal(cp.source, 'gpx');
    assert.equal(cp.approximate, false);
    assert.equal(cp.grid, null);
    assert.ok(cp.bookGrid);
    assert.deepEqual([marker.lat, marker.lon, marker.gpxTrackIndex], [...coordinates, index]);
    assert.equal(marker.source, 'gpx');
  }
  assert.ok(data.checkpoints.find(p => p.id === 'hebden').km < 72);
  assert.ok(data.checkpoints.find(p => p.id === 'malham').km < 133);
  const [before, turn, after] = [route.points[843], route.points[844], route.points[845]];
  const incoming = [turn.lat - before.lat, (turn.lon - before.lon) * Math.cos(turn.lat * Math.PI / 180)];
  const outgoing = [after.lat - turn.lat, (after.lon - turn.lon) * Math.cos(turn.lat * Math.PI / 180)];
  assert.ok((incoming[0] * outgoing[0] + incoming[1] * outgoing[1]) / (Math.hypot(...incoming) * Math.hypot(...outgoing)) < -0.95);
  const raw = parseGpx(await readFile(new URL('../t327542071_27winterfullspine.gpx', import.meta.url), 'utf8'));
  assert.equal(raw.waypoints.find(p => p.source === 'outdooractive-track').trackIndex, 1548);
});

test('food stops are ordered GPX projections and independent of race controls', async () => {
  const data = JSON.parse(await readFile(new URL('../data/race.json', import.meta.url), 'utf8'));
  const route = makeRoute(data.points);
  assert.deepEqual(data.foodStops.map(stop => stop.id), [
    'snoopys', 'nickys', 'white-house', 'hare-and-hounds', 'gargrave-coop', 'malham-village',
    'crown-horton', 'hawes-chippie', 'keartons', 'tan-hill', 'middleton-coop', 'post-box-pantry',
    'annies', 'greenhead-hotel', 'twice-brewed', 'horneystead',
  ]);
  let previousKm = 0;
  for (const stop of data.foodStops) {
    assert.ok(stop.km > previousKm && stop.km < route.totalKm);
    assert.equal(stop.ele, atDistance(route, stop.km).ele);
    assert.ok(stop.offsetMetres < 800);
    assert.ok(stop.source);
    assert.ok(!data.checkpoints.some(cp => cp.id === stop.id));
    previousKm = stop.km;
  }
  assert.deepEqual(data.foodStops.filter(stop => stop.offsetMetres >= 250).map(stop => stop.id), [
    'middleton-coop', 'greenhead-hotel', 'twice-brewed',
  ]);
  assert.ok(data.foodStops.find(stop => stop.id === 'malham-village').km < data.checkpoints.find(cp => cp.id === 'malham').km);
});

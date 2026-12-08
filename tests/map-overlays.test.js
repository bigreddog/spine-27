import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute, atDistance } from '../js/core.js';
import { visibleRouteSections, distanceInterval, visibleDistanceMarkers } from '../js/map-overlays.js';

const project = p => ({ x: p.lon * 10000, y: p.lat * 10000 });

test('visible elevation clips a crossing segment even when both source vertices are off-screen', () => {
  const route = makeRoute([[0.005, -0.005, 100], [0.005, 0.015, 300]]);
  const sections = visibleRouteSections(route, project, 100, 100);
  assert.equal(sections.length, 1);
  assert.ok(Math.abs(sections[0][0].km - route.totalKm / 4) < 1e-8);
  assert.ok(Math.abs(sections[0].at(-1).km - route.totalKm * 3 / 4) < 1e-8);
  assert.ok(Math.abs(sections[0][0].ele - 150) < 1e-8);
  assert.ok(Math.abs(sections[0].at(-1).ele - 250) < 1e-8);
});

test('separate visible passes stay separate rather than including off-screen connecting terrain', () => {
  const route = makeRoute([[0.005, 0.002, 100], [0.005, 0.015, 200], [0.02, 0.015, 300], [0.02, 0.008, 400], [0.005, 0.008, 500]]);
  const sections = visibleRouteSections(route, project, 100, 100);
  assert.equal(sections.length, 2);
  assert.ok(sections[0].at(-1).km < sections[1][0].km);
  const visibleKm = sections.reduce((sum, section) => sum + section.at(-1).km - section[0].km, 0);
  assert.ok(visibleKm < sections.at(-1).at(-1).km - sections[0][0].km);
  assert.ok(Math.abs(project(sections[0].at(-1)).x - 100) < 1e-8);
  assert.ok(Math.abs(project(sections[1][0]).y - 100) < 1e-8);
});

test('an off-route or zero-sized viewport does not invent an elevation profile', () => {
  const route = makeRoute([[0.02, 0.02, 100], [0.03, 0.03, 300]]);
  assert.deepEqual(visibleRouteSections(route, project, 100, 100), []);
  assert.deepEqual(visibleRouteSections(route, project, 0, 100), []);
});

test('distance ticks use 5 km at a useful map scale and adapt at closer/wider zooms', () => {
  assert.equal(distanceInterval(30, 'km'), 5);
  assert.ok(distanceInterval(3, 'km') < 5);
  assert.ok(distanceInterval(600, 'km') > 5);
  const milesKm = distanceInterval(30, 'mi');
  assert.ok([1, 2, 5, 10].some(step => Math.abs(milesKm / 1.609344 - step) < 1e-8));
});

test('course-distance markers stay anchored to Edale rather than restarting at the viewport edge', () => {
  const route = makeRoute([[54, 0, 100], [54, 0.4, 200]]);
  const sections = [[atDistance(route, 6), atDistance(route, 18.9)]];
  const markers = visibleDistanceMarkers(route, sections, 5, p => ({ x: p.km * 20, y: 50 }));
  assert.deepEqual(markers.map(p => p.km), [10, 15]);
  for (const point of markers) assert.equal(point.lon, atDistance(route, point.km).lon);
});

test('overlapping labels are omitted without moving their source coordinates', () => {
  const route = makeRoute([[54, 0, 100], [54, 0.4, 200]]);
  const sections = [[atDistance(route, 0), atDistance(route, 20)]];
  const markers = visibleDistanceMarkers(route, sections, 5, () => ({ x: 50, y: 50 }));
  assert.equal(markers.length, 1);
  assert.equal(markers[0].km, 5);
  assert.equal(markers[0].lon, atDistance(route, 5).lon);
});

test('distance captions avoid station icons while their ticks remain at the true course position', () => {
  const route = makeRoute([[54, 0, 100], [54, 0.4, 200]]);
  const sections = [[atDistance(route, 0), atDistance(route, 20)]];
  const markers = visibleDistanceMarkers(route, sections, 5, () => ({ x: 70, y: 75 }), {
    width: 300, height: 150, exclusions: [{ left: 50, top: 50, right: 98, bottom: 98 }],
  });
  assert.equal(markers.length, 1);
  assert.ok(markers[0].labelOffset.x >= 36);
  assert.equal(markers[0].lon, atDistance(route, 5).lon);
});

test('nearby distinct milestones remain visible when their captions can be placed apart', () => {
  const route = makeRoute([[54, 0, 100], [54, 0.4, 200]]);
  const sections = [[atDistance(route, 0), atDistance(route, 20)]];
  const markers = visibleDistanceMarkers(route, sections, 5, p => ({ x: p.km * 10, y: 75 }), { width: 400, height: 200 });
  assert.deepEqual(markers.map(p => p.km), [5, 10, 15, 20]);
});

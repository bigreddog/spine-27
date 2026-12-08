import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGpx } from '../scripts/gpx.mjs';

test('standard GPX waypoints retain their exact coordinates without promoting unmarked track labels', () => {
  const parsed = parseGpx(`<gpx xmlns="http://www.topografix.com/GPX/1/1">
    <wpt lon="-2.04123" lat="53.76123"><name>Hall &amp; rescue point</name><ele>213</ele><desc>Original position</desc></wpt>
    <trk><trkseg><trkpt lat="53" lon="-2"><ele>100</ele><name>Checkpoint-looking track label</name></trkpt>
    <trkpt lat="54" lon="-2"><ele>200</ele></trkpt></trkseg></trk></gpx>`);
  assert.equal(parsed.waypoints.length, 1);
  assert.equal(parsed.waypoints[0].lat, 53.76123);
  assert.equal(parsed.waypoints[0].lon, -2.04123);
  assert.equal(parsed.waypoints[0].name, 'Hall & rescue point');
  assert.equal(parsed.waypoints[0].description, 'Original position');
  assert.deepEqual(parsed.points, [[53, -2, 100], [54, -2, 200]]);
});

test('Outdooractive route points are recognised from symbol or namespaced location type without duplication', () => {
  const parsed = parseGpx(`<g:gpx xmlns:g="http://www.topografix.com/GPX/1/1" xmlns:oa="http://www.outdooractive.com/GPX/Extensions/1" xmlns:other="https://other.example/">
    <g:trk><g:trkseg>
      <g:trkpt lat="54.088058" lon="-2.163723"><g:ele>371.55709</g:ele><g:name>54.100000,-2.200000</g:name><g:sym>waypointFlagComb</g:sym><g:extensions><oa:locType>inputWayPoint</oa:locType></g:extensions></g:trkpt>
      <g:trkpt lat="54.164040" lon="-2.272707"><g:ele>380</g:ele><g:name>Named route point</g:name><g:extensions><oa:locType>inputWayPoint</oa:locType></g:extensions></g:trkpt>
      <g:trkpt lat="54.164041" lon="-2.272708"><g:ele>381</g:ele><g:sym>waypointFlagComb</g:sym></g:trkpt>
      <g:trkpt lat="54.164042" lon="-2.272709"><g:ele>382</g:ele><g:extensions><oa:mapZoom>17</oa:mapZoom></g:extensions></g:trkpt>
      <g:trkpt lat="54.164043" lon="-2.272710"><g:ele>383</g:ele><g:extensions><other:locType>inputWayPoint</other:locType></g:extensions></g:trkpt>
    </g:trkseg></g:trk>
  </g:gpx>`);
  assert.equal(parsed.waypoints.length, 3);
  assert.deepEqual(parsed.waypoints.map(p => p.trackIndex), [0, 1, 2]);
  assert.ok(parsed.waypoints.every(p => p.source === 'outdooractive-track'));
  assert.equal(parsed.waypoints[0].lat, 54.088058);
  assert.equal(parsed.waypoints[0].lon, -2.163723);
  assert.equal(parsed.waypoints[0].sourceName, '54.100000,-2.200000');
  assert.equal(parsed.waypoints[0].name, 'Outdooractive route point 1');
  assert.equal(parsed.waypoints[1].name, 'Named route point');
});

test('track points without waypoints do not create inferred station pins', () => {
  const parsed = parseGpx('<gpx><trk><trkseg><trkpt lat="53" lon="-2"><ele>1</ele></trkpt><trkpt lat="54" lon="-2"><ele>2</ele></trkpt></trkseg></trk></gpx>');
  assert.deepEqual(parsed.waypoints, []);
});

test('malformed coordinates and missing route elevations are rejected instead of guessed', () => {
  assert.throws(() => parseGpx('<gpx><wpt lat="bad" lon="-2"/></gpx>'), /coordinate/i);
  assert.throws(() => parseGpx('<gpx><trk><trkseg><trkpt lat="53" lon="-2"/></trkseg></trk></gpx>'), /elevation/i);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import proj4 from 'proj4';
import { tileConfiguration, BNG, zoomForResolution, osProbeTiles } from '../js/map-layers.js';

const config = { osKey: 'test-browser-key', cacheAllowed: false };

test('OS styles select the correct documented endpoint and require a key', () => {
  for (const [id, endpoint, crs] of [
    ['os', 'Outdoor_3857', 'EPSG:3857'],
    ['os-road', 'Road_3857', 'EPSG:3857'],
    ['os-light', 'Light_3857', 'EPSG:3857'],
    ['os-leisure', 'Leisure_27700', 'EPSG:27700'],
  ]) {
    const layer = tileConfiguration(config, id);
    assert.ok(layer.url.includes(`/zxy/${endpoint}/`));
    assert.equal(layer.crs, crs);
    assert.equal(layer.cacheAllowed, false);
    assert.throws(() => tileConfiguration({ osKey: '' }, id), /key/i);
  }
  assert.throws(() => tileConfiguration(config, 'not-a-layer'), /layer/i);
});

test('BNG projection and tile origin put the Edale GPX start in the correct OS tile', () => {
  const [easting, northing] = proj4('EPSG:4326', BNG.definition, [-1.813691, 53.364761]);
  assert.ok(Math.abs(easting - 412429) < 150);
  assert.ok(Math.abs(northing - 385334) < 150);
  const resolution = BNG.resolutions[7];
  assert.equal(Math.floor((easting - BNG.origin[0]) / (256 * resolution)), 363);
  assert.equal(Math.floor((BNG.origin[1] - northing) / (256 * resolution)), 552);
  const restored = proj4(BNG.definition, 'EPSG:4326', [easting, northing]);
  assert.ok(Math.abs(restored[0] + 1.813691) < 0.00002);
  assert.ok(Math.abs(restored[1] - 53.364761) < 0.00002);
});

test('projection switches preserve ground scale instead of copying incompatible zoom numbers', () => {
  const bng = tileConfiguration(config, 'os-leisure');
  const mercator = tileConfiguration(config, 'os');
  assert.equal(zoomForResolution(bng, 7, 54), 7);
  const mercatorZoom = zoomForResolution(mercator, 7, 54);
  assert.ok(mercatorZoom >= 13 && mercatorZoom <= 14);
  assert.equal(zoomForResolution(bng, 0.01, 54), 9);
  assert.equal(zoomForResolution(bng, 100000, 54), 0);
});

test('key probes request only two representative tiles and do not enable caching', () => {
  const probes = osProbeTiles('test-browser-key', { lat: 53.364761, lon: -1.813691 }, proj4);
  assert.equal(probes.length, 2);
  assert.ok(probes[0].url.includes('/Outdoor_3857/14/'));
  assert.ok(probes[1].url.includes('/Leisure_27700/7/363/552.png'));
  for (const p of probes) assert.equal(new URL(p.url).origin, 'https://api.os.uk');
});

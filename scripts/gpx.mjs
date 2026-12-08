import { DOMParser } from '@xmldom/xmldom';

export function parseGpx(xml) {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('GPX must not contain a DTD.');
  const document = new DOMParser({ onError: () => { throw new Error('Invalid GPX XML.'); } }).parseFromString(xml, 'application/xml');
  if (document.documentElement?.localName !== 'gpx') throw new Error('Expected a GPX document.');
  const nodes = name => Array.from(document.getElementsByTagNameNS('*', name));
  const child = (node, name) => Array.from(node.childNodes).find(p => p.nodeType === 1 && p.localName === name)?.textContent?.trim() || '';
  function coordinate(node) {
    const lat = Number(node.getAttribute('lat')), lon = Number(node.getAttribute('lon'));
    if (!node.hasAttribute('lat') || !node.hasAttribute('lon') || !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) throw new Error('Invalid GPX coordinate.');
    return { lat, lon };
  }
  const trackNodes = nodes('trkpt');
  const points = trackNodes.map(node => {
    const { lat, lon } = coordinate(node), raw = child(node, 'ele'), elevation = Number(raw);
    if (!raw || !Number.isFinite(elevation)) throw new Error('Missing or invalid GPX track elevation.');
    return [lat, lon, Math.round(elevation * 10) / 10];
  });
  function waypoint(node, id, fallback, source) {
    const elevation = child(node, 'ele');
    if (elevation && !Number.isFinite(Number(elevation))) throw new Error('Invalid GPX waypoint elevation.');
    const sourceName = child(node, 'name');
    const coordinateName = /^[+-]?\d+(?:\.\d+)?\s*,\s*[+-]?\d+(?:\.\d+)?$/.test(sourceName);
    const name = sourceName && !(source === 'outdooractive-track' && coordinateName) ? sourceName : fallback;
    return { id, ...coordinate(node), name, sourceName, source, description: child(node, 'desc'), symbol: child(node, 'sym'), ele: elevation ? Number(elevation) : null };
  }
  const waypoints = nodes('wpt').map((node, i) => waypoint(node, `gpx-${i + 1}`, `Waypoint ${i + 1}`, 'gpx-waypoint'));
  let routePointCount = 0;
  trackNodes.forEach((node, trackIndex) => {
    const marked = child(node, 'sym') === 'waypointFlagComb' ||
      Array.from(node.getElementsByTagNameNS('http://www.outdooractive.com/GPX/Extensions/1', 'locType')).some(p => p.textContent?.trim() === 'inputWayPoint');
    if (!marked) return;
    routePointCount++;
    waypoints.push({ ...waypoint(node, `gpx-track-${trackIndex + 1}`, `Outdooractive route point ${routePointCount}`, 'outdooractive-track'), trackIndex });
  });
  return { points, waypoints };
}

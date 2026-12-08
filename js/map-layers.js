import { clamp } from './core.js';

// OS WMTS capabilities: https://docs.os.uk/os-apis/accessing-os-apis/os-maps-api/technical-specification/wmts
export const BNG = {
  definition: '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.060,0.1502,0.247,0.8421,-20.4894 +units=m +no_defs',
  origin: [-238375, 1376256],
  resolutions: Array.from({ length: 10 }, (_, z) => 896 / 2 ** z),
  bounds: [[-238375, -229376], [908505, 1376256]],
};

export const MAP_LAYERS = {
  none: { name: 'Offline route only', crs: 'EPSG:3857', guide: 'Your full GPX without a background map. No map network requests.' },
  osm: { name: 'OpenStreetMap', crs: 'EPSG:3857', guide: 'Community street and path mapping. Online; standard OSM tiles are not added to the persistent cache.' },
  os: { name: 'OS Outdoor', style: 'Outdoor_3857', crs: 'EPSG:3857', guide: 'Paths, terrain and landscape detail. Web Mercator; zooms 17–20 require Premium data access.' },
  'os-light': { name: 'OS Light', style: 'Light_3857', crs: 'EPSG:3857', guide: 'A quieter, pale basemap that makes the race route easier to pick out. Zooms 17–20 require Premium data access.' },
  'os-road': { name: 'OS Road', style: 'Road_3857', crs: 'EPSG:3857', guide: 'Roads, settlements and access points. Web Mercator; zooms 17–20 require Premium data access.' },
  'os-leisure': { name: 'OS Leisure', style: 'Leisure_27700', crs: 'EPSG:27700', guide: 'OS paper-map style in British National Grid. Landranger 1:50,000 at zooms 5–6; Explorer 1:25,000 at 7–9. Detailed tiles require OS Premium access; an OS Maps app subscription is not an API entitlement.' },
  custom: { name: 'Custom map', crs: 'EPSG:3857', guide: 'Your licensed HTTPS XYZ provider. Outdooractive requires its own mapping agreement/key; an Outdooractive GPX or an OS key does not grant tile access.' },
};

export function tileConfiguration(config, id) {
  if (!Object.hasOwn(MAP_LAYERS, id)) throw new Error('Unknown map layer.');
  if (id === 'none') return null;
  const layer = MAP_LAYERS[id];
  if (layer.style) {
    if (typeof config.osKey !== 'string' || !config.osKey.trim()) throw new Error('Add your OS Data Hub browser key in More → Map settings first.');
    return {
      ...layer, id, os: true, url: `https://api.os.uk/maps/raster/v1/zxy/${layer.style}/{z}/{x}/{y}.png?key=${encodeURIComponent(config.osKey.trim())}`,
      attribution: `© Crown copyright and database rights ${new Date().getFullYear()} OS`,
      minZoom: id === 'os-leisure' ? 0 : 7, maxZoom: id === 'os-leisure' ? 9 : 20,
      cacheAllowed: config.cacheAllowed === true,
    };
  }
  if (id === 'custom') {
    const url = new URL(config.tileUrl);
    if (url.protocol !== 'https:' || url.username || url.password || !['{z}', '{x}', '{y}'].every(part => config.tileUrl.includes(part)) || !config.attribution?.trim()) {
      throw new Error('Custom tiles require an HTTPS XYZ URL and plain-text provider attribution.');
    }
    if (/(\.|^)tile\.openstreetmap\.org$/.test(url.hostname)) throw new Error('Use the dedicated OpenStreetMap layer; it does not permit this persistent tile cache.');
    return { ...layer, id, url: config.tileUrl, attribution: config.attribution, maxZoom: 19, minZoom: 0, cacheAllowed: config.cacheAllowed === true };
  }
  return { ...layer, id, url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors', maxZoom: 19, minZoom: 0, cacheAllowed: false };
}

export function zoomForResolution(layer, metresPerPixel, latitude) {
  const resolutionAtZero = layer?.crs === 'EPSG:27700' ? BNG.resolutions[0] : 156543.03392804097 * Math.cos(latitude * Math.PI / 180);
  return clamp(Math.round(Math.log2(resolutionAtZero / metresPerPixel)), layer?.minZoom ?? 0, layer?.maxZoom ?? 19);
}

export function osProbeTiles(key, position, project) {
  if (typeof key !== 'string' || !key.trim()) throw new Error('Enter an OS Data Hub browser key first.');
  const [easting, northing] = project('EPSG:4326', BNG.definition, [position.lon, position.lat]);
  const mercatorX = Math.floor((position.lon + 180) / 360 * 2 ** 14);
  const mercatorY = Math.floor((1 - Math.asinh(Math.tan(position.lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** 14);
  return [
    { label: 'Outdoor', style: 'Outdoor_3857', z: 14, x: mercatorX, y: mercatorY },
    { label: 'Leisure detail', style: 'Leisure_27700', z: 7, x: Math.floor((easting - BNG.origin[0]) / (7 * 256)), y: Math.floor((BNG.origin[1] - northing) / (7 * 256)) },
  ].map(p => ({ label: p.label, url: `https://api.os.uk/maps/raster/v1/zxy/${p.style}/${p.z}/${p.x}/${p.y}.png?key=${encodeURIComponent(key.trim())}` }));
}

export async function osAccessMessage(response) {
  if (response.ok && response.headers.get('content-type')?.startsWith('image/')) return 'available';
  if (response.status === 403 && (await response.text()).includes('A Premium Plan is required')) return 'Premium Plan required (HTTP 403)';
  if (response.status === 401) return 'key rejected (HTTP 401)';
  if (response.status === 403) return 'access denied — check project/domain permissions (HTTP 403)';
  if (response.status === 429) return 'rate limit or quota reached (HTTP 429)';
  return `unavailable (HTTP ${response.status})`;
}

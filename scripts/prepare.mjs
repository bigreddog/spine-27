import { mkdir, cp } from 'node:fs/promises';
import './make-icons.mjs';

await mkdir('vendor/leaflet', { recursive: true });
for (const name of ['leaflet.js', 'leaflet.css', 'images']) {
  await cp(`node_modules/leaflet/dist/${name}`, `vendor/leaflet/${name}`, { recursive: true });
}
await cp('node_modules/leaflet/LICENSE', 'vendor/leaflet/LICENSE');
await mkdir('vendor/markercluster', { recursive: true });
for (const name of ['leaflet.markercluster.js', 'MarkerCluster.css']) {
  await cp(`node_modules/leaflet.markercluster/dist/${name}`, `vendor/markercluster/${name}`);
}
await cp('node_modules/leaflet.markercluster/MIT-LICENCE.txt', 'vendor/markercluster/LICENSE');
await mkdir('vendor/projection', { recursive: true });
await cp('node_modules/proj4/dist/proj4.js', 'vendor/projection/proj4.js');
await cp('node_modules/proj4/LICENSE.md', 'vendor/projection/proj4-LICENSE.md');
await cp('node_modules/proj4leaflet/src/proj4leaflet.js', 'vendor/projection/proj4leaflet.js');
await cp('node_modules/proj4leaflet/LICENSE', 'vendor/projection/proj4leaflet-LICENSE');

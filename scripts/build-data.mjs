import { readFile, mkdir, writeFile } from 'node:fs/promises';
import proj4 from 'proj4';
import { atDistance, makeRoute, projectPosition } from '../js/core.js';
import { BNG } from '../js/map-layers.js';
import { parseGpx } from './gpx.mjs';

const gpx = await readFile('t327542071_27winterfullspine.gpx', 'utf8');
const { points, waypoints: gpxWaypoints } = parseGpx(gpx);
const route = makeRoute(points);
const bng = BNG.definition;
const gpxLocations = {
  hebden: { lat: 53.743419, lon: -2.009339, detail: 'GPX out-and-back spur turnaround (updated CP1)' },
  malham: { lat: 54.088058, lon: -2.163723, detail: 'Monitoring point · first point of the GPX waypoint pair' },
};
const entries = [
  ['start', 'S', 'Edale', 'Edale Village Hall', 'start', 'SK 123 853', 412350, 385350, null, null],
  ['hebden', '1', 'Hebden Hey', 'Heybeden Hey Scout Centre (race-book spelling)', 'checkpoint', 'SD 979 291', 397950, 429150, 20, 22],
  ['malham', '1.5', 'Malham Tarn', 'Monitoring point', 'monitor', 'SD 893 672', 389350, 467250, 48, null],
  ['hawes', '2', 'Hawes', 'Hawes YHA', 'checkpoint', 'SD 868 897', 386850, 489750, 60, null],
  ['langdon', '3', 'Langdon Beck', 'Middleton-in-Teesdale · Langdon Beck YHA', 'checkpoint', 'NY 860 304', 386050, 530450, 84, null],
  ['dufton', '3.5', 'Dufton', 'Dufton Village Hall', 'monitor', 'NY 687 251', 368750, 525150, null, null],
  ['alston', '4', 'Alston', 'Alston YHA', 'checkpoint', 'NY 717 461', 371750, 546150, 110, null],
  ['bellingham', '5', 'Bellingham', 'Brown Rigg Lodges', 'checkpoint', 'NY 833 826', 383350, 582650, 130, null],
  ['byrness', '5.5', 'Byrness', 'Byrness Village Hall · approximate route position', 'monitor', null, 376550, 602650, 140, null],
  ['finish', 'F', 'Kirk Yetholm', 'Border Hotel', 'finish', 'NT 827 282', 382750, 628250, 156, null],
];
const checkpoints = entries.map(([id, number, name, detail, type, grid, e, n, cutoff, departureCutoff]) => {
  const anchor = gpxLocations[id];
  if (anchor) {
    const index = points.findIndex(p => p[0] === anchor.lat && p[1] === anchor.lon);
    if (index < 0) throw new Error(`Verified GPX checkpoint anchor missing: ${id}. Review the updated route before rebuilding.`);
    if (id === 'malham' && !gpxWaypoints.some(p => p.trackIndex === index)) throw new Error('CP1.5 anchor is no longer a marked GPX waypoint.');
    const point = route.points[index];
    return {
      id, number, name, detail: anchor.detail, type, grid: null, bookGrid: grid,
      lat: point.lat, lon: point.lon, km: point.km, ele: point.ele, cutoff, departureCutoff,
      offsetMetres: 0, approximate: false, source: 'gpx', gpxTrackIndex: index,
    };
  }
  const [lon, lat] = proj4(bng, 'EPSG:4326', [e, n]);
  const projection = projectPosition(route, lat, lon);
  const km = type === 'start' ? 0 : type === 'finish' ? route.totalKm : projection.km;
  return { id, number, name, detail, type, grid, lat, lon, km, cutoff, departureCutoff, offsetMetres: Math.round(projection.offMetres), approximate: !grid || projection.offMetres > 250, source: grid ? 'race-book' : 'approximate-village' };
});
for (let i = 1; i < checkpoints.length; i++) {
  if (checkpoints[i].km <= checkpoints[i - 1].km) throw new Error(`Checkpoint order invalid: ${checkpoints[i].id}`);
}
const waypoints = checkpoints.map(cp => ({
  id: cp.id, name: cp.name, number: cp.number, type: cp.type, description: cp.detail,
  lat: cp.lat, lon: cp.lon, ele: cp.ele ?? null, grid: cp.grid, approximate: cp.approximate,
  offsetMetres: cp.offsetMetres, source: cp.source, bookGrid: cp.bookGrid ?? null,
  gpxTrackIndex: cp.gpxTrackIndex ?? null,
}));
// Venue coordinates or explicitly labelled public map landmarks for informal stops.
// Reviewed detours have individual limits on their distance from the GPX.
const foodStops = [
  ['snoopys', 'Snoopy’s at Wessenden Head', 53.5622227, -1.8851430, 'Approximate location at the A635 lay-by near Wessenden Head', true],
  ['nickys', 'Nicky’s by the M62', 53.6297910, -2.0264966, 'Approximate location at the Pennine Way M62 footbridge', true],
  ['white-house', 'The White House, Blackstone Edge', 53.657534, -2.049105, 'OpenStreetMap pub, Halifax Road'],
  ['hare-and-hounds', 'Hare & Hounds, Lothersdale', 53.9098036, -2.0642412, 'OpenStreetMap pub, Dale End'],
  ['gargrave-coop', 'Gargrave Co-op', 53.9835008, -2.1042481, 'OpenStreetMap Co-op Food, High Street'],
  ['malham-village', 'Malham village', 54.0612719, -2.1529001, 'OpenStreetMap village centre', true],
  ['crown-horton', 'The Crown Hotel, Horton-in-Ribblesdale', 54.1500789, -2.2957829, 'OpenStreetMap pub on the Pennine Way'],
  ['hawes-chippie', 'The Chippie, Hawes', 54.3041395, -2.2001374, 'OpenStreetMap fish-and-chip shop, Market Place'],
  ['keartons', 'Keartons tearoom, Thwaite', 54.3794157, -2.1677743, 'OpenStreetMap Kearton GuestHouse'],
  ['tan-hill', 'Tan Hill Inn', 54.4556708, -2.1602853, 'OpenStreetMap Tan Hill Inn'],
  ['middleton-coop', 'Co-op, Middleton-in-Teesdale', 54.6237528, -2.0806508, 'OpenStreetMap Co-op Food, Chapel Row', false, 500],
  ['post-box-pantry', 'Post Box Pantry, Dufton', 54.6196168, -2.4831826, 'OpenStreetMap café, Wood Lane'],
  ['annies', 'Annie’s in Garrigill', 54.7688113, -2.3983588, 'Approximate location at the OpenStreetMap village centre', true],
  ['greenhead-hotel', 'Greenhead Hotel', 54.9817604, -2.5331444, 'OpenStreetMap Greenhead Hotel, Station Road', false, 700],
  ['twice-brewed', 'Twice Brewed Inn', 54.9958327, -2.3907105, 'OpenStreetMap Twice Brewed Inn, Once Brewed', false, 800],
  ['horneystead', 'Horneystead Farm', 55.0897448, -2.2917327, 'OpenStreetMap Horneystead farmyard'],
].map(([id, name, lat, lon, source, approximate = false, maxOffsetMetres = 250]) => {
  const { km, offMetres, ambiguous } = projectPosition(route, lat, lon);
  if (ambiguous || offMetres >= maxOffsetMetres) throw new Error(`Review the GPX association for food stop ${id}.`);
  return { id, name, lat, lon, source, approximate, km, ele: atDistance(route, km).ele, offsetMetres: Math.round(offMetres) };
}).sort((a, b) => a.km - b.km);
await mkdir('data', { recursive: true });
await writeFile('data/race.json', JSON.stringify({
  name: 'Winter Spine 2027', start: '2027-01-10T08:00:00Z', limitHours: 156,
  source: 'Supplied 27WinterFullSpine GPX (9 Dec 2026, including the approach diversion before Byrness) and race-pack route table, page 3 (v1, 22 Jan 2026).',
  checkpoints, points, waypoints, foodStops,
}));
console.table(checkpoints.map(cp => ({ station: cp.name, km: cp.km.toFixed(2), offset: cp.offsetMetres, cutoff: cp.cutoff })));
console.log(`${points.length} points · ${route.totalKm.toFixed(2)} km · ${Math.round(route.ascent)} m ascent (3 m elevation deadband)`);
console.log(`${waypoints.length} race-book aid/control/start/finish markers. Outdooractive route-planning markers are omitted; the GPX route is unchanged.`);

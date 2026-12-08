import { atDistance } from './core.js';

function clipSegment(a, b, width, height) {
  // Liang-Barsky clipping uses projected pixels, including for the rotated BNG grid.
  const dx = b.x - a.x, dy = b.y - a.y;
  let from = 0, to = 1;
  for (const [p, q] of [[-dx, a.x], [dx, width - a.x], [-dy, a.y], [dy, height - a.y]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const ratio = q / p;
      if (p < 0) from = Math.max(from, ratio);
      else to = Math.min(to, ratio);
      if (from > to) return null;
    }
  }
  return [from, to];
}

export function visibleRouteSections(route, project, width, height) {
  if (width <= 0 || height <= 0) return [];
  const sections = [];
  let current = null, previousPixel = project(route.points[0]);
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1], b = route.points[i], pixel = project(b);
    const clipped = clipSegment(previousPixel, pixel, width, height);
    previousPixel = pixel;
    if (!clipped) { current = null; continue; }
    const [from, to] = clipped;
    const start = from === 0 ? a : atDistance(route, a.km + (b.km - a.km) * from);
    const end = to === 1 ? b : atDistance(route, a.km + (b.km - a.km) * to);
    if (end.km - start.km <= 1e-9) continue;
    if (!current || Math.abs(current.at(-1).km - start.km) > 1e-7) {
      current = [start];
      sections.push(current);
    }
    current.push(end);
    if (to < 1) current = null;
  }
  return sections;
}

export function distanceInterval(metresPerPixel, units = 'km') {
  if (!Number.isFinite(metresPerPixel) || metresPerPixel <= 0) throw new Error('Map scale is unavailable.');
  const unitKm = units === 'mi' ? 1.609344 : 1;
  const target = metresPerPixel * 96 / (1000 * unitKm);
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].find(value => value >= target) ?? 100;
  return step * unitKm;
}

export function visibleDistanceMarkers(route, sections, intervalKm, project, { width = Infinity, height = Infinity, exclusions = [] } = {}) {
  const markers = [], occupied = [], labels = [];
  const overlaps = (a, b) => a.left < b.right + 4 && a.right + 4 > b.left && a.top < b.bottom + 4 && a.bottom + 4 > b.top;
  for (const section of sections) {
    const from = section[0].km, to = section.at(-1).km;
    for (let n = Math.max(1, Math.ceil((from - 1e-9) / intervalKm)); n * intervalKm <= to + 1e-9; n++) {
      const km = n * intervalKm;
      if (km >= route.totalKm) continue;
      const point = atDistance(route, km), pixel = project(point);
      if (occupied.some(p => Math.abs(p.x - pixel.x) < 12 && Math.abs(p.y - pixel.y) < 12)) continue;
      const positions = [{ x: 8, y: -12 }, { x: -80, y: -12 }, { x: 36, y: -12 }, { x: -108, y: -12 }, { x: -36, y: -60 }, { x: -36, y: 36 }];
      let chosen = null;
      for (const offset of positions) {
        const box = { left: pixel.x + offset.x, top: pixel.y + offset.y, right: pixel.x + offset.x + 72, bottom: pixel.y + offset.y + 24 };
        if (box.left < 4 || box.top < 4 || box.right > width - 4 || box.bottom > height - 4 || [...exclusions, ...labels].some(other => overlaps(box, other))) continue;
        chosen = offset; labels.push(box); break;
      }
      if (!chosen) continue;
      occupied.push(pixel);
      markers.push({ ...point, labelOffset: chosen });
    }
  }
  return markers;
}

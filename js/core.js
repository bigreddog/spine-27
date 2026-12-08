const R = 6371;
const rad = value => value * Math.PI / 180;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function haversine(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(clamp(h, 0, 1)));
}

export function makeRoute(raw) {
  if (!Array.isArray(raw) || raw.length < 2) throw new Error('Route needs at least two points.');
  let km = 0, up = 0, down = 0, anchor = raw[0][2];
  const points = raw.map((p, index) => {
    if (p.length < 3 || !p.every(Number.isFinite)) throw new Error('Invalid route coordinate.');
    if (index) {
      km += haversine(raw[index - 1], p);
      const difference = p[2] - anchor;
      if (Math.abs(difference) >= 3 || index === raw.length - 1) {
        up += Math.max(0, difference);
        down += Math.max(0, -difference);
        anchor = p[2];
      }
    }
    return { lat: p[0], lon: p[1], ele: p[2], km, up, down };
  });
  return { points, totalKm: km, ascent: up, descent: down };
}

export function atDistance(route, distance) {
  const km = clamp(distance, 0, route.totalKm);
  let low = 0, high = route.points.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (route.points[mid].km < km) low = mid + 1;
    else high = mid;
  }
  const b = route.points[low], a = route.points[Math.max(0, low - 1)];
  const t = b.km === a.km ? 0 : (km - a.km) / (b.km - a.km);
  return Object.fromEntries(['lat', 'lon', 'ele', 'up', 'down'].map(key => [key, a[key] + (b[key] - a[key]) * t]).concat([['km', km]]));
}

export function projectPosition(route, lat, lon, previousKm = null) {
  const cos = Math.cos(rad(lat));
  const candidates = [];
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1], b = route.points[i];
    const ax = (a.lon - lon) * cos, ay = a.lat - lat;
    const dx = (b.lon - a.lon) * cos, dy = b.lat - a.lat;
    const t = clamp(-(ax * dx + ay * dy) / (dx * dx + dy * dy || 1), 0, 1);
    candidates.push({ km: a.km + t * (b.km - a.km), offMetres: Math.hypot(ax + t * dx, ay + t * dy) * 111195 });
  }
  candidates.sort((a, b) => a.offMetres - b.offMetres);
  const closest = candidates[0];
  const near = candidates.filter(p => p.offMetres < closest.offMetres + 40);
  const chosen = previousKm === null ? closest : near.reduce((a, b) => Math.abs(a.km - previousKm) < Math.abs(b.km - previousKm) ? a : b);
  const ambiguous = near.some(p => Math.abs(p.km - chosen.km) > 2) &&
    (previousKm === null || Math.abs(chosen.km - previousKm) > 1);
  return { ...chosen, ambiguous };
}

export function validateSettings(settings) {
  for (const [key, min, max] of [['speed', 0.5, 12], ['climbRate', 100, 2000], ['fatigue', 1, 3], ['rest', 0, 360], ['monitorRest', 0, 30]]) {
    if (!Number.isFinite(settings[key]) || settings[key] < min || settings[key] > max) {
      throw new Error(`${key} must be between ${min} and ${max}.`);
    }
  }
  return settings;
}

export function travelHours(route, from, to, settings) {
  if (to <= from) return 0;
  const a = atDistance(route, from), b = atDistance(route, to);
  return ((b.km - a.km) / settings.speed + (b.up - a.up) / settings.climbRate + (b.down - a.down) / 6000) * settings.fatigue;
}

export function restHours(cp, settings) {
  if (cp.type === 'finish' || cp.type === 'start') return 0;
  return (cp.type === 'monitor' ? settings.monitorRest : settings.rest) / 60;
}

export function arrivalHours(route, from, to, settings, checkpoints) {
  return travelHours(route, from, to, settings) + checkpoints
    .filter(cp => cp.km >= from - 0.25 && cp.km < to - 0.01)
    .reduce((hours, cp) => hours + restHours(cp, settings), 0);
}

export function predictPosition(route, from, hours, settings, checkpoints) {
  let position = from, remaining = hours;
  for (const cp of checkpoints.filter(cp => cp.km >= from - 0.25)) {
    const target = Math.max(position, cp.km);
    const moving = travelHours(route, position, target, settings);
    if (remaining < moving) break;
    remaining -= moving;
    position = target;
    const rest = restHours(cp, settings);
    if (remaining <= rest) return position;
    remaining -= rest;
  }
  let low = position, high = route.totalKm;
  for (let i = 0; i < 32; i++) {
    const mid = (low + high) / 2;
    if (travelHours(route, position, mid, settings) <= remaining) low = mid;
    else high = mid;
  }
  return high;
}

export function nextCheckpoint(checkpoints, km) {
  const finish = checkpoints.find(cp => cp.type === 'finish');
  if (finish && km >= finish.km) return null;
  return checkpoints.find(cp => cp.type !== 'start' &&
    (cp.type === 'finish' ? km < cp.km : cp.km >= km - 0.25)) || null;
}

export function cutoffStatus(limit, elapsed) {
  if (limit === null || limit === undefined) return { label: 'No published cut-off', tone: 'neutral', buffer: null };
  const buffer = limit - elapsed;
  return { label: buffer < 0 ? 'Past cut-off' : buffer < 2 ? 'Tight buffer' : 'Within cut-off', tone: buffer < 0 ? 'danger' : buffer < 2 ? 'warning' : 'good', buffer };
}

export function gpsQuality(fix, now) {
  if (!fix) return { usable: false, text: 'GPS off' };
  const age = now - fix.timestamp;
  if (!Number.isFinite(age) || age < -10000 || age > 90000) return { usable: false, text: 'GPS stale · progress held' };
  if (!Number.isFinite(fix.accuracy) || fix.accuracy > 100) return { usable: false, text: 'Poor GPS accuracy · progress held' };
  return { usable: true, text: `GPS ±${Math.round(fix.accuracy)} m` };
}

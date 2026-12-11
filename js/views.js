import { atDistance, arrivalHours, travelHours, nextCheckpoint, cutoffStatus, clamp } from './core.js';
import { weatherDescription, forecastAge } from './weather.js';

export const $ = id => document.getElementById(id);
export const text = (id, value) => { $(id).textContent = value; };
export function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
}
export const timeLabel = ms => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
export function inputTime(ms) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
export function parseInputTime(value) {
  if (!/^\d{4}-01-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Use a valid January date; these inputs represent UK winter time (GMT).');
  const result = Date.parse(value + ':00Z');
  if (!Number.isFinite(result) || inputTime(result) !== value) throw new Error('Invalid date or time.');
  return result;
}
export function duration(hours) {
  const mins = Math.round(Math.abs(hours) * 60);
  return `${hours < 0 ? '−' : ''}${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}
export const distance = (km, units = 'km') => `${(units === 'mi' ? km / 1.609344 : km).toFixed(1)} ${units}`;
export const foodDetour = (stop, units) => stop.offsetMetres >= 250
  ? ` · ≈${distance(stop.offsetMetres / 1000, units)} off course (straight line)`
  : '';

function metric(parent, label, value) {
  const span = element('span', `${label} `);
  span.append(element('strong', value));
  parent.append(span);
}

export function renderDashboard(route, checkpoints, race, now, simulation, foodStops) {
  const start = Date.parse(race.start), base = Math.max(start, now), elapsed = (now - start) / 3600000;
  const cp = nextCheckpoint(checkpoints, race.km);
  const units = race.settings.units;
  text('race-clock', elapsed < 0 ? `Start: ${timeLabel(start)} · ${duration(-elapsed)} to go` : `Race elapsed ${duration(elapsed)} · ${timeLabel(now)} UK${simulation ? ' · simulated clock' : ''}`);
  text('covered', distance(race.km, units));
  text('remaining', distance(route.totalKm - race.km, units));
  text('progress-percent', `${Math.floor(race.km / route.totalKm * 100)}%`);
  $('race-progress').value = race.km / route.totalKm * 100;
  text('position-source', race.positionSource);
  const nextFood = foodStops.find(stop => stop.km >= race.km - .25);
  $('next-food').hidden = !nextFood;
  text('next-food', nextFood ? `Next food stop · ${nextFood.name} · ${nextFood.approximate ? '≈' : ''}${distance(Math.max(0, nextFood.km - race.km), units)} along the course${foodDetour(nextFood, units)}` : '');
  if (!cp) {
    const complete = race.km >= route.totalKm;
    text('next-name', complete ? 'Route complete.' : 'No upcoming checkpoint');
    text('next-kind', 'KIRK YETHOLM');
    text('next-detail', complete ? 'Kirk Yetholm · Border Hotel' : 'Check your current course position.');
    text('next-distance', '0.0'); text('next-unit', `${units} to go`);
    for (const id of ['next-ascent', 'next-duration', 'next-eta']) text(id, '—');
    text('next-cutoff', 'Register with the finish team. Rest, eat, and recover.');
    return null;
  }
  const remaining = Math.max(0, cp.km - race.km), moving = travelHours(route, race.km, cp.km, race.settings);
  const hours = arrivalHours(route, race.km, cp.km, race.settings, checkpoints);
  const eta = base + hours * 3600000;
  const status = cutoffStatus(cp.cutoff, (eta - start) / 3600000);
  const range = `${timeLabel(eta - moving * .15 * 3600000)} – ${timeLabel(eta + moving * .3 * 3600000)}`;
  text('next-kind', cp.type === 'monitor' ? `MONITOR ${cp.number}` : cp.type === 'finish' ? 'THE FINISH' : `CHECKPOINT ${cp.number}`);
  text('next-name', cp.name);
  text('next-detail', `${cp.approximate && !cp.corrected ? 'Provisional station position · ' : ''}${cp.detail}`);
  text('next-distance', `${cp.approximate && !cp.corrected ? '~' : ''}${(units === 'mi' ? remaining / 1.609344 : remaining).toFixed(1)}`);
  text('next-unit', `${units} to go`);
  text('next-ascent', `${Math.round(Math.max(0, atDistance(route, cp.km).up - atDistance(route, race.km).up)).toLocaleString('en-GB')} m`);
  text('next-duration', duration(moving));
  text('next-eta', timeLabel(eta));
  $('next-eta').title = `Planning range: ${range}`;
  $('next-cutoff').className = `cutoff-line ${status.tone}`;
  const cutoffLabel = status.buffer < 0 && now < start + cp.cutoff * 3600000 ? 'Projected late — adjust your plan' : status.label;
  text('next-cutoff', cp.cutoff == null ? 'No cut-off published in the supplied race book.' : `${cutoffLabel} · ${duration(status.buffer)} buffer · cut-off ${timeLabel(start + cp.cutoff * 3600000)}${cp.departureCutoff ? ` · leave by ${timeLabel(start + cp.departureCutoff * 3600000)}` : ''}`);
  return cp;
}

export function renderCheckpoints(route, checkpoints, race, now) {
  const list = $('checkpoint-list');
  list.replaceChildren();
  const next = nextCheckpoint(checkpoints, race.km), start = Date.parse(race.start);
  checkpoints.forEach((cp, index) => {
    const row = element('article', undefined, `checkpoint${cp.id === next?.id ? ' current' : ''}`);
    row.append(element('div', cp.number, 'cp-number'));
    const content = element('div');
    content.append(element('h2', cp.name), element('p', `${cp.detail}${cp.approximate && !cp.corrected ? ' · POSITION UNVERIFIED' : ''}${cp.corrected ? ' · user-corrected route distance' : ''}`, 'cp-subtitle'));
    const metrics = element('div', undefined, 'cp-data');
    metric(metrics, 'Course', distance(cp.km, race.settings.units));
    if (index) metric(metrics, 'Leg', distance(cp.km - checkpoints[index - 1].km, race.settings.units));
    const ahead = cp.type !== 'start' && (cp.type === 'finish' ? race.km < cp.km : cp.km >= race.km - .25);
    const hours = ahead ? arrivalHours(route, race.km, cp.km, race.settings, checkpoints) : 0;
    const eta = Math.max(now, start) + hours * 3600000;
    const moving = travelHours(route, race.km, cp.km, race.settings);
    if (ahead) metric(metrics, 'ETA', timeLabel(eta));
    content.append(metrics);
    if (cp.cutoff != null) {
      const state = cutoffStatus(cp.cutoff, (eta - start) / 3600000);
      const prefix = cp.departureCutoff ? 'Arrive by' : 'Race-book cut-off';
      content.append(element('p', `${prefix} ${timeLabel(start + cp.cutoff * 3600000)} · ${cp.cutoff}h${cp.departureCutoff ? ` / leave by ${timeLabel(start + cp.departureCutoff * 3600000)} · ${cp.departureCutoff}h` : ''}`, 'cp-subtitle'));
      const stateLabel = state.buffer < 0 && now < start + cp.cutoff * 3600000 ? 'Projected late' : state.label;
      if (ahead) content.append(element('p', `${stateLabel} · ${duration(state.buffer)} estimated buffer`, `cp-status ${state.tone}`));
    } else if (cp.type !== 'start') content.append(element('p', 'No cut-off published in supplied book.', 'cp-subtitle'));
    if (ahead) content.append(element('p', `Planning range ${timeLabel(eta - moving * .15 * 3600000)} – ${timeLabel(eta + moving * .3 * 3600000)}${cp.approximate && !cp.corrected ? ' · provisional station distance' : ''}`, 'micro'));
    if (!ahead && cp.type !== 'start') content.append(element('p', cp.type === 'finish' ? 'Route end at current progress' : 'Behind current progress', 'cp-status'));
    row.append(content);
    list.append(row);
  });
}

export function renderMini(route, waypoints, km) {
  const svg = $('course-mini');
  const lats = route.points.map(p => p.lat), lons = route.points.map(p => p.lon);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLon = Math.min(...lons), maxLon = Math.max(...lons);
  const x = p => 55 + (p.lon - minLon) / (maxLon - minLon) * 110;
  const y = p => 215 - (p.lat - minLat) / (maxLat - minLat) * 190;
  const path = route.points.filter((_, i) => i % 4 === 0 || i === route.points.length - 1).map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
  const point = atDistance(route, km);
  svg.innerHTML = `<path d="${path}" fill="none" stroke="var(--border)" stroke-width="5"/><path d="${path}" fill="none" stroke="var(--accent)" stroke-width="1.5" opacity=".8"/>${waypoints.map(p => `<circle cx="${x(p)}" cy="${y(p)}" r="3" fill="var(--bg)" stroke="var(--accent)" stroke-width="1.5"/>`).join('')}<circle cx="${x(point)}" cy="${y(point)}" r="7" fill="var(--accent)" stroke="var(--bg)" stroke-width="3"/><text x="135" y="16" fill="var(--muted)" font-size="9" font-family="monospace">KIRK YETHOLM</text><text x="135" y="230" fill="var(--muted)" font-size="9" font-family="monospace">EDALE</text><text x="225" y="40" fill="var(--muted)" font-size="10">N ↑</text>`;
}

export function renderProfile(route, checkpoints, race, foodStops) {
  const selection = $('profile-range').value;
  const cp = nextCheckpoint(checkpoints, race.km);
  const from = selection === 'full' ? 0 : race.km;
  const to = selection === 'full' ? route.totalKm : selection === '20' ? Math.min(route.totalKm, from + 20) : Math.max(from, cp?.km ?? route.totalKm);
  const start = atDistance(route, from), end = atDistance(route, to);
  const points = [start, ...route.points.filter(p => p.km > from && p.km < to), end];
  renderElevationChart($('elevation-profile'), [points], race.km, race.settings.units, 205, foodStops);
  text('profile-summary', `↑ ${Math.round(Math.max(0, end.up - start.up))} m / ↓ ${Math.round(Math.max(0, end.down - start.down))} m`);
}

export function renderElevationChart(container, sections, km, units, height, foodStops, checkpoints = []) {
  if (!sections.length) {
    container.replaceChildren(element('p', 'No GPX track in this view. Pan back to the course or choose Whole route.', 'micro empty-profile'));
    return null;
  }
  const points = sections.flat(), from = points[0].km, to = points.at(-1).km;
  const max = Math.max(100, Math.ceil(Math.max(...points.map(p => p.ele)) / 200) * 200);
  const width = Math.max(120, Math.round(container.getBoundingClientRect().width));
  const span = width - 58;
  const baseline = height - 35, top = 25;
  const x = p => 42 + (p.km - from) / (to - from || 1) * span;
  const y = p => baseline - clamp(p.ele / max, 0, 1) * (baseline - top);
  const up = sections.reduce((sum, section) => sum + section.at(-1).up - section[0].up, 0);
  const down = sections.reduce((sum, section) => sum + section.at(-1).down - section[0].down, 0);
  const visibleKm = sections.reduce((sum, section) => sum + section.at(-1).km - section[0].km, 0);
  const gradient = `${container.id}-fill`;
  const paths = sections.map(section => {
    const line = section.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
    return `<path d="${line}L${x(section.at(-1))},${baseline}L${x(section[0])},${baseline}Z" fill="url(#${gradient})"/><path class="elevation-line" d="${line}" fill="none" stroke="var(--accent)" stroke-width="2"/>`;
  }).join('');
  const grids = [0, max / 2, max].map(ele => `<line x1="42" x2="${width - 16}" y1="${y({ ele })}" y2="${y({ ele })}" stroke="var(--border)" stroke-dasharray="3 5"/><text x="0" y="${y({ ele }) + 4}" fill="var(--muted)" font-size="11">${ele}m</text>`).join('');
  const tickCount = width < 240 ? 2 : width < 400 ? 3 : 5;
  const ticks = Array.from({ length: tickCount }, (_, i) => {
    const fraction = i / (tickCount - 1), value = from + (to - from) * fraction;
    return `<text x="${42 + fraction * span}" y="${height - 11}" text-anchor="${i === 0 ? 'start' : i === tickCount - 1 ? 'end' : 'middle'}" fill="var(--muted)" font-size="11">${distance(value, units)}</text>`;
  }).join('');
  const contains = km => sections.some(section => km >= section[0].km && km <= section.at(-1).km);
  const visibleFood = foodStops.filter(stop => contains(stop.km));
  const foodMarkers = visibleFood.map(stop =>
    `<circle class="elevation-food-marker" cx="${x(stop)}" cy="${y(stop)}" r="5"/>`
  ).join('');
  const visibleCheckpoints = checkpoints.filter(cp => contains(cp.km));
  const checkpointMarkers = visibleCheckpoints.map(cp =>
    `<rect class="elevation-checkpoint-marker" x="${x(cp) - 6}" y="${y(cp) - 6}" width="12" height="12"/>`
  ).join('');
  const onScreen = contains(km);
  const markerX = x({ km });
  const marker = onScreen ? `<line x1="${markerX}" x2="${markerX}" y1="${top}" y2="${baseline + 2}" stroke="var(--warning)" stroke-dasharray="4 4"/>` : '';
  container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" data-from-km="${from}" data-to-km="${to}" data-visible-km="${visibleKm}" data-section-count="${sections.length}" aria-label="Elevation profile, ${distance(from, units)} to ${distance(to, units)}, ${distance(visibleKm, units)} visible in ${sections.length} section${sections.length === 1 ? '' : 's'}, ${Math.round(up)} metres of ascent"><defs><linearGradient id="${gradient}" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity=".3"/><stop offset="100%" stop-color="var(--accent)" stop-opacity=".03"/></linearGradient></defs>${grids}${paths}${marker}${foodMarkers}${checkpointMarkers}${ticks}</svg>`;
  if (visibleCheckpoints.length) {
    const list = element('ul', undefined, 'elevation-point-list elevation-checkpoint-list micro');
    list.setAttribute('aria-label', 'Checkpoints on the elevation profile');
    for (const cp of visibleCheckpoints) {
      list.append(element('li', `CP ${cp.number} · ${cp.name} · ${cp.approximate && !cp.corrected ? '≈' : ''}${distance(cp.km, units)}`));
    }
    container.append(list);
  }
  if (visibleFood.length) {
    const list = element('ul', undefined, 'elevation-point-list elevation-food-list micro');
    list.setAttribute('aria-label', 'Food stops on the elevation profile');
    for (const stop of visibleFood) {
      list.append(element('li', `${stop.name} · ${stop.approximate ? '≈' : ''}${distance(stop.km, units)}${foodDetour(stop, units)}`));
    }
    container.append(list);
  }
  return { from, to, visibleKm, up, down, count: sections.length };
}

export function renderWeather(targets, snapshot, now, units) {
  const cards = $('weather-cards');
  cards.replaceChildren();
  targets.forEach((target, i) => {
    const saved = snapshot?.cards?.[i];
    const usable = saved && Math.abs(saved.target.time - target.time) < 3600000 && Math.abs(saved.target.km - target.km) < 2;
    const reading = usable ? saved.weather : null;
    const card = element('article', undefined, 'weather-card');
    card.append(element('p', `+${target.hours} HOURS`, 'eyebrow'), element('h2', timeLabel(target.time)), element('p', `${distance(target.km, units)} into the course · GPX ${Math.round(target.ele)} m`, 'micro'));
    if (!reading?.available) {
      card.append(element('p', '—', 'weather-temp'), element('p', saved && !usable ? 'Plan or clock changed. Refresh this forecast.' : reading?.reason || 'Forecast not available for this time.', 'muted'));
    } else {
      card.append(element('p', `${reading.temperature.toFixed(1)}°C`, 'weather-temp'), element('p', weatherDescription(reading.code)));
      const dl = element('dl');
      for (const [label, value] of [['Feels like', `${reading.feels.toFixed(1)}°C`], ['Wind / gusts', `${Math.round(reading.wind)} / ${Math.round(reading.gusts)} km/h`], ['Precipitation', `${reading.rain} mm/h`], ['Snowfall', `${reading.snow} cm/h`], ['Visibility', `${(reading.visibility / 1000).toFixed(1)} km`], ['Model elevation', `${Math.round(reading.modelElevation ?? target.ele)} m`]]) {
        const row = element('div'); row.append(element('dt', label), element('dd', value)); dl.append(row);
      }
      card.append(dl);
      const hazards = [];
      if (reading.feels <= -5) hazards.push('Severe wind chill');
      if (reading.temperature <= 0) hazards.push('Freezing conditions');
      if (reading.gusts >= 60) hazards.push('Strong gusts');
      if (reading.visibility < 1000) hazards.push('Poor visibility');
      if (reading.snow > 0) hazards.push('Snow forecast');
      if (hazards.length) card.append(element('p', hazards.join(' · '), 'cp-status warning'));
      card.append(element('p', `${forecastAge(snapshot.fetched, now)} · downloaded ${timeLabel(snapshot.fetched)} · valid ${timeLabel(reading.validTime)}`, 'micro'));
    }
    cards.append(card);
  });
}

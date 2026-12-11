import { makeRoute, atDistance, projectPosition, gpsQuality, nextCheckpoint, validateSettings, predictPosition, clamp } from './core.js';
import { initialRace, validateBackup, correctedCheckpoints, readSaved, saveValue, RACE_KEY, MAP_KEY, WEATHER_KEY } from './store.js';
import { RaceMap, tileConfiguration } from './map.js';
import { MAP_LAYERS, osProbeTiles, osAccessMessage } from './map-layers.js';
import { forecastTargets, fetchForecasts, forecastAge, validateSnapshot } from './weather.js';
import { $, text, element, timeLabel, inputTime, parseInputTime, distance, renderDashboard, renderCheckpoints, renderMini, renderProfile, renderWeather } from './views.js';

let route, data, real = initialRace(), simulated = null, simHours = 0, map, activeView = 'now';
let mapConfig = { osKey: '', tileUrl: '', attribution: '', cacheAllowed: false, layer: 'osm' };
let weatherSnapshot = null, weatherRequest = null, fix = null, watch = null, lastAccepted = null, installPrompt = null;
let weatherMessage = '', restorationFailed = false;
let relocationRequired = false;
let routineSignature = null;
let simulationOrigin = { km: 0, hours: 0 };
const routine = ['Fill bottles & check water', 'Eat now & pack food', 'Check feet / change socks', 'Charge phone, watch & tracker', 'Check next leg & weather', 'Adjust layers / dry gloves', 'Brush teeth & basic hygiene', 'Set your own wake-up alarm'];
const current = () => simulated || real;
const now = () => simulated ? Date.parse(simulated.start) + simHours * 3600000 : Date.now();
const checkpoints = () => correctedCheckpoints(data.checkpoints, current().corrections, route.totalKm);

function resetSimulationOrigin() {
  if (simulated) simulationOrigin = { km: simulated.km, hours: simHours };
}

function notify(message, danger = false) {
  $('message').hidden = false;
  $('message').className = `notice message${danger ? ' danger' : ''}`;
  text('message', message);
  const dialog = document.querySelector('dialog[open]');
  if (dialog && danger) {
    let status = dialog.querySelector('.dialog-message');
    if (!status) { status = element('p', undefined, 'notice danger dialog-message'); status.setAttribute('role', 'alert'); dialog.querySelector('form').append(status); }
    status.textContent = message;
  }
}

function persistRace() {
  if (simulated) return;
  if (restorationFailed) { notify('Your saved data could not be restored. Changes are in memory only. Restore a valid backup or export this session before closing; the previous stored data has not been overwritten.', true); return; }
  try { saveValue(RACE_KEY, { version: 1, race: real }); }
  catch (error) { notify(`Race changes are in memory only; device storage failed (${error.message}). Export a backup before closing.`, true); }
}

function saveMap() {
  try { saveValue(MAP_KEY, mapConfig); }
  catch (error) { notify(`Map settings could not be saved (${error.message}). They apply only to this session.`, true); }
}

function targetContext() {
  const race = current();
  const preview = $('weather-preview').checked;
  const base = preview ? Date.now() : Math.max(now(), Date.parse(race.start));
  const mode = `${simulated ? 'simulation' : 'real'}-${preview ? 'preview' : 'race'}`;
  return { targets: forecastTargets(route, checkpoints(), race, base), mode };
}

function refreshViews() {
  const race = current(), cps = checkpoints(), clock = now();
  const racing = clock >= Date.parse(race.start);
  document.body.classList.toggle('racing', racing);
  if (racing) {
    $('data-warning').replaceChildren(document.createTextNode('CP1 and CP1.5 use the corrected GPX locations. Byrness remains provisional. '));
    const link = element('a', 'Source notes'); link.href = '#more'; $('data-warning').append(link);
  } else {
    $('data-warning').replaceChildren(document.createTextNode('GPX is authoritative (420.2 km). CP1 and CP1.5 use GPX locations, not the older book grids. Byrness remains provisional. '));
    const link = element('a', 'Verify source notes'); link.href = '#more'; $('data-warning').append(link);
  }
  renderDashboard(route, cps, race, clock, !!simulated, data.foodStops);
  renderMini(route, data.waypoints, race.km);
  renderProfile(route, cps, race, data.foodStops);
  renderCheckpoints(route, cps, race, clock);
  renderRoutine();
  const context = targetContext();
  renderWeather(context.targets, weatherSnapshot?.mode === context.mode ? weatherSnapshot : null, Date.now(), race.settings.units);
  text('weather-status', weatherMessage || (weatherSnapshot?.mode === context.mode ? `${forecastAge(weatherSnapshot.fetched, Date.now())} · downloaded ${timeLabel(weatherSnapshot.fetched)} · ${weatherSnapshot.cards.filter(card => card.weather.available).length}/3 forecast hours available. Positions/times must still match your plan. ${context.mode.endsWith('preview') ? 'LIVE PREVIEW — not a race-date forecast.' : 'Race-clock forecasts.'}` : 'No matching forecast saved. January forecasts are unavailable until within seven days. Live preview is clearly separate from race-date weather.'));
  text('footer-time', `${timeLabel(clock)} UK${simulated ? ' · simulation' : ''}`);
  $('simulation-banner').hidden = !simulated;
  document.body.dataset.simulation = String(!!simulated);
  text('mode-label', simulated ? 'SIMULATION' : 'REAL RACE');
  text('simulation-toggle', simulated ? 'Exit simulation' : 'Enter simulation');
  $('simulation-controls').disabled = !simulated;
  $('sim-progress').value = race.km / route.totalKm * 100;
  text('sim-distance', distance(race.km, race.settings.units));
  $('sim-hours').value = simHours;
  $('gps-toggle').disabled = !!simulated;
  syncLocationControls();
  updateGPSStatus();
  map?.update(race.km, !simulated && gpsQuality(fix, Date.now()).usable ? fix : null, !!simulated, race.settings.units);
  const elapsed = (clock - Date.parse(race.start)) / 3600000;
  const activeCp = nextCheckpoint(cps, race.km);
  const missed = activeCp?.cutoff != null && elapsed > activeCp.cutoff;
  $('critical').hidden = !missed;
  text('critical', missed ? `Published cut-off has passed for ${activeCp.name}. Actual check-ins are not tracked; check with race HQ. This app cannot authorise you to continue.` : '');
}

function renderRoutine() {
  const signature = current().checks.join(',');
  if (signature === routineSignature) return;
  routineSignature = signature;
  const container = $('routine');
  container.replaceChildren();
  routine.forEach((value, i) => {
    const label = element('label', undefined, 'check-label');
    const input = element('input');
    input.type = 'checkbox'; input.checked = current().checks.includes(String(i));
    input.addEventListener('change', () => {
      current().checks = current().checks.filter(v => v !== String(i));
      if (input.checked) current().checks.push(String(i));
      routineSignature = current().checks.join(',');
      persistRace();
    });
    label.append(input, document.createTextNode(value)); container.append(label);
  });
}

function populateForms() {
  const race = current(), form = $('plan-form');
  for (const [key, value] of Object.entries(race.settings)) form.elements.namedItem(key).value = value;
  form.elements.namedItem('start').value = inputTime(Date.parse(race.start));
  const mf = $('map-form');
  for (const key of ['osKey', 'tileUrl', 'attribution']) mf.elements.namedItem(key).value = mapConfig[key];
  mf.elements.namedItem('cacheAllowed').checked = mapConfig.cacheAllowed;
}

async function switchView() {
  const requested = location.hash.slice(1) || 'now';
  const view = ['now', 'navigate', 'checkpoints', 'weather', 'more'].includes(requested) ? requested : 'now';
  const changed = view !== activeView;
  activeView = view;
  if (view !== 'navigate') await map.controls.exitFullscreen();
  document.querySelectorAll('.view').forEach(section => { section.hidden = section.id !== `view-${view}`; });
  document.querySelectorAll('[data-view]').forEach(link => {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.title = `${view === 'now' ? 'Now' : view[0].toUpperCase() + view.slice(1)} — Spine / 27`;
  if (view === 'navigate') {
    try {
      const first = !map.map;
      map.init();
      if (first) await map.setLayer(mapConfig, mapConfig.layer);
      map.update(current().km, !simulated && gpsQuality(fix, Date.now()).usable ? fix : null, !!simulated, current().settings.units);
    } catch (error) { notify(error.message, true); }
  }
  if (view === 'more') populateForms();
  if (view === 'now') renderProfile(route, checkpoints(), current(), data.foodStops);
  if (changed) {
    $('main').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function syncLocationControls() {
  map?.controls.setLocationState(watch !== null, !!simulated);
}

function setGPSStatus(message, visible = watch !== null) {
  text('gps-status', message);
  map?.controls.setLocationStatus(message, visible);
}

function stopGPS() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null; fix = null; lastAccepted = null; relocationRequired = false;
  if (map) map.follow = false;
  text('gps-toggle', 'Start GPS');
  $('gps-toggle').setAttribute('aria-pressed', 'false');
  text('follow-toggle', 'Follow off');
  $('follow-toggle').setAttribute('aria-pressed', 'false');
  syncLocationControls();
  setGPSStatus('GPS off. Last course progress retained; tracking is off.', false);
  text('map-position', 'GPS off · saved course position retained');
}

function updateGPSStatus() {
  if (simulated) { setGPSStatus('SIMULATION: GPS is disabled. The map marker is simulated course progress.', false); return; }
  if (watch === null) return;
  const quality = gpsQuality(fix, Date.now());
  if (!quality.usable) { setGPSStatus(fix ? quality.text : 'Waiting for a GPS fix… progress held.'); return; }
  const projection = projectPosition(route, fix.lat, fix.lon, real.km);
  setGPSStatus(`${quality.text} · ${Math.round(projection.offMetres)} m from GPX${projection.offMetres > Math.max(100, fix.accuracy * 2) ? ' · OFF ROUTE — progress held' : projection.ambiguous ? ' · ambiguous route crossing — confirm manually' : ''}${relocationRequired ? ' · course progress held — confirm your course distance manually' : ''}`);
}

function startGPS() {
  if (simulated) return;
  if (watch !== null) { stopGPS(); setGPSStatus('GPS stopped. Last course progress retained; tracking is off.', false); refreshViews(); return; }
  if (!isSecureContext || !navigator.geolocation) {
    const message = 'GPS requires HTTPS and a browser with geolocation support.';
    notify(message, true); setGPSStatus(message, true); return;
  }
  text('gps-toggle', 'Stop GPS');
  $('gps-toggle').setAttribute('aria-pressed', 'true');
  setGPSStatus('Waiting for a GPS fix… progress held.', true);
  watch = navigator.geolocation.watchPosition(position => {
    fix = { lat: position.coords.latitude, lon: position.coords.longitude, accuracy: position.coords.accuracy, timestamp: position.timestamp };
    const quality = gpsQuality(fix, Date.now());
    if (!quality.usable) { refreshViews(); return; }
    const projected = projectPosition(route, fix.lat, fix.lon, real.km);
    if (!projected.ambiguous && projected.offMetres <= Math.max(100, fix.accuracy * 2)) {
      const previous = lastAccepted || { km: real.km, timestamp: fix.timestamp };
      const maximumMove = .3 + Math.max(0, fix.timestamp - previous.timestamp) / 3600000 * 20;
      if (Math.abs(projected.km - previous.km) <= maximumMove) {
        relocationRequired = false;
        real.km = clamp(projected.km, 0, route.totalKm);
        real.positionSource = `GPS course position · ${timeLabel(fix.timestamp)}`;
        lastAccepted = { km: real.km, timestamp: fix.timestamp };
        persistRace();
      } else {
        relocationRequired = true;
        notify(`GPS places you at ${distance(projected.km)} along the course, far from your saved progress. Use “Update my position” to confirm before GPS can relocate you.`, true);
      }
    }
    text('map-position', `${fix.lat.toFixed(5)}, ${fix.lon.toFixed(5)} · ±${Math.round(fix.accuracy)} m`);
    refreshViews();
  }, error => {
    if (error.code === 1) stopGPS();
    else fix = null;
    const message = error.code === 1 ? 'GPS permission denied. Enable location in browser settings or use manual progress.' : error.code === 2 ? 'GPS temporarily unavailable · progress held. Still watching for a recovery; move into the open or use manual progress.' : 'GPS timed out · progress held. Still watching for a recovery; use manual progress if needed.';
    notify(message, true);
    refreshViews();
    setGPSStatus(message, true);
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  syncLocationControls();
}

function toggleMapLocation() {
  const starting = watch === null;
  startGPS();
  if (starting && watch !== null) {
    map.follow = true;
    text('follow-toggle', 'Follow on');
    $('follow-toggle').setAttribute('aria-pressed', 'true');
  }
  syncLocationControls();
}

function toggleSimulation() {
  weatherRequest?.abort();
  weatherMessage = '';
  if (simulated) { simulated = null; stopGPS(); notify('Back to your real race. Simulation progress was discarded.'); }
  else {
    stopGPS();
    simulated = initialRace();
    simulated.settings = { ...real.settings };
    simulated.corrections = structuredClone(real.corrections);
    simulated.start = real.start; simHours = 0;
    simulated.positionSource = 'SIMULATED position · no live GPS';
    notify('Simulation active. Practice freely; your real position, settings and checklist are untouched.');
  }
  resetSimulationOrigin();
  populateForms(); refreshViews();
}

async function refreshForecast() {
  weatherRequest?.abort();
  const controller = new AbortController();
  weatherRequest = controller;
  const context = targetContext(), wall = Date.now();
  if (context.targets.some(p => p.time < wall - 3600000 || p.time > wall + 6 * 86400000)) {
    weatherMessage = 'Race-clock times are outside the seven-day live forecast horizon. No forecast requested. Enable live preview to inspect current weather instead; it is not January race weather.';
    refreshViews(); return;
  }
  $('weather-refresh').disabled = true;
  weatherMessage = 'Fetching course-position forecasts…';
  refreshViews();
  const timeout = setTimeout(() => controller.abort(new Error('Weather request timed out.')), 15000);
  try {
    const cards = await fetchForecasts(context.targets, controller.signal);
    if (context.mode !== targetContext().mode || controller !== weatherRequest) return;
    weatherSnapshot = { fetched: Date.now(), mode: context.mode, cards };
    try { saveValue(WEATHER_KEY, weatherSnapshot); }
    catch (error) { notify(`Forecast received, but cannot be saved for offline use (${error.message}).`, true); }
    weatherMessage = '';
  } catch (error) {
    if (controller === weatherRequest) weatherMessage = `Forecast update failed: ${error.message}. Any matching saved forecast below remains labelled with its original download time.`;
  } finally {
    clearTimeout(timeout);
    if (controller === weatherRequest) { $('weather-refresh').disabled = false; refreshViews(); }
  }
}

async function workerMessage(type) {
  const registration = await navigator.serviceWorker?.getRegistration();
  const worker = navigator.serviceWorker?.controller || registration?.active;
  if (!worker) throw new Error('Offline worker is not active yet. Open once online and reload.');
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timeout = setTimeout(() => { channel.port1.close(); reject(new Error('Offline worker did not respond. Reload online and retry.')); }, 4000);
    channel.port1.onmessage = event => { clearTimeout(timeout); channel.port1.close(); event.data.error ? reject(new Error(event.data.error)) : resolve(event.data); };
    worker.postMessage({ type }, [channel.port2]);
  });
}

function bindEvents() {
  window.addEventListener('hashchange', switchView);
  window.addEventListener('resize', () => { if (activeView === 'now') renderProfile(route, checkpoints(), current(), data.foodStops); });
  for (const name of ['online', 'offline']) window.addEventListener(name, connectionStatus);
  $('theme-toggle').addEventListener('click', () => {
    const light = document.body.classList.toggle('light');
    text('theme-toggle', light ? 'Night view' : 'Light view');
    $('theme-toggle').setAttribute('aria-label', light ? 'Switch to night theme' : 'Switch to light theme');
    try { localStorage.setItem('spine27-theme', light ? 'light' : 'dark'); } catch (error) { notify(`Theme cannot be saved: ${error.message}`, true); }
  });
  $('profile-range').addEventListener('change', () => renderProfile(route, checkpoints(), current(), data.foodStops));
  $('manual-open').addEventListener('click', () => { $('manual-dialog').querySelector('.dialog-message')?.remove(); $('manual-km').value = current().km.toFixed(2); $('manual-dialog').showModal(); });
  $('manual-form').addEventListener('submit', event => {
    event.preventDefault();
    const km = Number(new FormData(event.currentTarget).get('km'));
    const maxKm = Math.ceil(route.totalKm * 100) / 100;
    if (!Number.isFinite(km) || km < 0 || km > maxKm) { notify(`Course distance must be 0–${maxKm.toFixed(2)} km.`, true); return; }
    stopGPS(); current().km = Math.min(km, route.totalKm);
    current().positionSource = `${simulated ? 'SIMULATED' : 'Manual'} position · ${timeLabel(now())}`;
    resetSimulationOrigin();
    persistRace(); $('manual-dialog').close(); refreshViews();
    setGPSStatus('GPS off after manual position update. Restart GPS if needed.', false);
  });
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close).close()));
  $('routine-reset').addEventListener('click', () => { current().checks = []; persistRace(); renderRoutine(); });
  $('plan-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const values = new FormData(event.currentTarget);
      const settings = { units: values.get('units') };
      for (const key of ['speed', 'climbRate', 'fatigue', 'rest', 'monitorRest']) settings[key] = Number(values.get(key));
      validateSettings(settings);
      const start = new Date(parseInputTime(values.get('start'))).toISOString();
      const updated = validateBackup({ version: 1, race: { ...current(), settings, start } }, route.totalKm, data.checkpoints);
      updated.positionSource = current().positionSource;
      if (simulated) simulated = updated; else real = updated;
      resetSimulationOrigin();
      weatherMessage = ''; persistRace(); refreshViews(); notify('Race plan saved. ETAs and predicted weather positions have been recalculated.');
    } catch (error) { notify(error.message, true); }
  });
  $('map-form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const values = new FormData(event.currentTarget);
      const updated = { ...mapConfig, osKey: values.get('osKey').trim(), tileUrl: values.get('tileUrl').trim(), attribution: values.get('attribution').trim(), cacheAllowed: values.has('cacheAllowed') };
      if (updated.tileUrl) tileConfiguration(updated, 'custom');
      if (!updated.cacheAllowed || updated.tileUrl !== mapConfig.tileUrl || updated.osKey !== mapConfig.osKey) {
        if (navigator.serviceWorker?.controller) await workerMessage('CLEAR_TILES');
      }
      mapConfig = updated; saveMap();
      if (map.map) await map.setLayer(mapConfig, mapConfig.layer);
      notify('Map settings saved. Select the layer in Navigate. Only visited tiles can be cached, and only with the permission you confirmed.');
    } catch (error) { notify(`Map settings not applied: ${error.message}`, true); }
  });
  $('os-check-access').addEventListener('click', async () => {
    $('os-check-access').disabled = true;
    try {
      const key = $('map-form').elements.namedItem('osKey').value.trim();
      const probes = osProbeTiles(key, atDistance(route, current().km), globalThis.proj4);
      text('os-access-status', 'Checking two OS tiles at your course position…');
      const statuses = await Promise.all(probes.map(async probe => {
        try {
          const response = await fetch(probe.url, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
          return `${probe.label}: ${await osAccessMessage(response)}`;
        } catch { return `${probe.label}: request failed (connection/CORS/timeout)`; }
      }));
      text('os-access-status', statuses.join(' · ') + '. No tiles cached by this check; access does not establish offline licensing.');
    } catch (error) { text('os-access-status', error.message); }
    finally { $('os-check-access').disabled = false; }
  });
  $('map-layer').addEventListener('change', async event => {
    const selected = event.target.value;
    try {
      await map.setLayer(mapConfig, selected);
      if (event.target.value !== selected) return;
      mapConfig.layer = selected; saveMap();
      text('layer-description', MAP_LAYERS[selected].guide);
    }
    catch (error) {
      if (event.target.value !== selected) return;
      event.target.value = mapConfig.layer; notify(error.message, true);
    }
  });
  $('gps-toggle').addEventListener('click', startGPS);
  $('follow-toggle').addEventListener('click', () => {
    if (watch === null || !gpsQuality(fix, Date.now()).usable) { notify('Start GPS and wait for an accurate fix before enabling follow.', true); return; }
    map.follow = !map.follow;
    text('follow-toggle', `Follow ${map.follow ? 'on' : 'off'}`); $('follow-toggle').setAttribute('aria-pressed', String(map.follow));
    map.update(current().km, fix, false, current().settings.units);
  });
  $('fit-route').addEventListener('click', () => { map.follow = false; text('follow-toggle', 'Follow off'); $('follow-toggle').setAttribute('aria-pressed', 'false'); map.fit(); });
  $('focus-position').addEventListener('click', () => {
    map.follow = false; text('follow-toggle', 'Follow off'); $('follow-toggle').setAttribute('aria-pressed', 'false');
    map.focus(current().km);
  });
  $('simulation-toggle').addEventListener('click', toggleSimulation);
  $('exit-simulation').addEventListener('click', toggleSimulation);
  $('sim-progress').addEventListener('input', event => {
    if (!simulated) return;
    simulated.km = Number(event.target.value) / 100 * route.totalKm;
    simulated.positionSource = 'SIMULATED manual progress';
    resetSimulationOrigin();
    refreshViews();
  });
  $('sim-hours').addEventListener('change', event => {
    if (!simulated) return;
    const value = Number(event.target.value);
    if (!Number.isFinite(value) || value < 0 || value > 240) { notify('Simulation elapsed time must be 0–240 hours.', true); return; }
    simHours = value; resetSimulationOrigin(); refreshViews();
  });
  document.querySelectorAll('[data-scenario]').forEach(button => button.addEventListener('click', () => {
    if (!simulated) return;
    const cps = checkpoints(), scenario = button.dataset.scenario;
    if (scenario === 'night') { simulated.km = cps.find(cp => cp.id === 'hebden').km - 5; simHours = 17; }
    if (scenario === 'late') { simulated.km = cps.find(cp => cp.id === 'bellingham').km - 3; simHours = 131; }
    if (scenario === 'finish') { simulated.km = route.totalKm - 4; simHours = 149; }
    simulated.positionSource = `SIMULATED scenario · ${scenario}`;
    resetSimulationOrigin();
    refreshViews();
  }));
  $('sim-advance').addEventListener('click', () => {
    if (!simulated) return;
    simHours += 1;
    simulated.km = predictPosition(route, simulationOrigin.km, simHours - simulationOrigin.hours, simulated.settings, checkpoints());
    refreshViews();
  });
  $('weather-refresh').addEventListener('click', refreshForecast);
  $('weather-preview').addEventListener('change', () => { weatherRequest?.abort(); weatherMessage = ''; refreshViews(); });
  for (const [id, type] of [['cache-inspect', 'CACHE_STATUS'], ['cache-clear', 'CLEAR_TILES']]) $(id).addEventListener('click', async () => {
    try { const result = await workerMessage(type); text('cache-status', `${result.count} permitted visited tiles saved (maximum 400; seven-day expiry). This is not full-route coverage.`); }
    catch (error) { notify(error.message, true); }
  });
  $('correction-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const values = new FormData(event.currentTarget), id = values.get('checkpoint'), raw = values.get('km').trim();
      const corrections = structuredClone(current().corrections);
      if (!raw) delete corrections[id];
      else {
        const km = Number(raw), reason = values.get('reason').trim();
        if (!reason) throw new Error('Add the official source or reason for this correction.');
        corrections[id] = { km, reason };
      }
      correctedCheckpoints(data.checkpoints, corrections, route.totalKm);
      current().corrections = corrections; persistRace();
      resetSimulationOrigin();
      refreshViews();
      notify('Checkpoint course-distance correction saved. The original GPX line is unchanged.');
    } catch (error) { notify(error.message, true); }
  });
  $('export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ version: 1, exported: new Date().toISOString(), race: real }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), anchor = element('a');
    anchor.href = url; anchor.download = 'spine27-real-race-backup.json'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Real race backup exported. Map API keys and simulation data are not included.');
  });
  $('import').addEventListener('change', async event => {
    try {
      const file = event.target.files[0]; if (!file) return;
      if (file.size > 1000000) throw new Error('Backup is too large (maximum 1 MB).');
      const restored = validateBackup(JSON.parse(await file.text()), route.totalKm, data.checkpoints);
      if (!confirm('Replace your real race position, plan and checklist with this backup? Export your current race first if needed.')) return;
      stopGPS(); weatherRequest?.abort(); real = restored; simulated = null; restorationFailed = false; persistRace();
      populateForms(); refreshViews(); notify('Real race backup restored. Confirm your position before enabling GPS.');
    } catch (error) { notify(`Backup not restored: ${error.message}`, true); }
    finally { event.target.value = ''; }
  });
  $('persist').addEventListener('click', async () => {
    try {
      if (!navigator.storage?.persist) throw new Error('Durable storage is not supported in this browser.');
      const granted = await navigator.storage.persist();
      notify(granted ? 'Browser granted durable storage. Still keep an exported backup and independent navigation.' : 'Browser did not grant durable storage. Keep an exported backup; cached files may be evicted.');
    } catch (error) { notify(error.message, true); }
  });
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; $('install').hidden = false; });
  $('install').addEventListener('click', async () => { if (installPrompt) { await installPrompt.prompt(); installPrompt = null; $('install').hidden = true; } });
}

function connectionStatus() {
  text('connection', navigator.onLine ? 'ONLINE*' : 'OFFLINE');
  $('connection').title = 'Browser connectivity indicator only. Online does not guarantee tile or forecast availability.';
}

function waitForWorker(worker, states) {
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timer);
      worker.removeEventListener('statechange', check);
      if (error) reject(error);
      else resolve();
    };
    const check = () => {
      if (worker.state === 'redundant') finish(new Error('The new release could not be installed.'));
      else if (states.includes(worker.state)) finish();
    };
    const timer = setTimeout(() => finish(new Error('The update timed out. Try again when you have a stable connection.')), 45000);
    worker.addEventListener('statechange', check);
    check();
  });
}

function bindAppUpdates(registration) {
  const checkButton = $('check-update'), forceButton = $('force-update');
  async function update(force) {
    checkButton.disabled = forceButton.disabled = true;
    try {
      if (!registration.waiting) {
        if (!registration.installing) {
          if (!navigator.onLine) throw new Error('You’re offline. Connect to check for a new release.');
          text('update-status', 'Checking for updates…');
          await registration.update();
        }
        if (registration.installing) {
          text('update-status', 'Downloading the new release for offline use…');
          await waitForWorker(registration.installing, ['installed', 'activated']);
        }
      }
      const waiting = registration.waiting;
      if (!waiting) {
        text('update-status', 'You’re already on the latest release.');
      } else if (force) {
        text('update-status', 'Applying update and reloading…');
        waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
        await waitForWorker(waiting, ['activated']);
        location.reload();
        return;
      } else {
        text('update-status', 'Update ready. Close all app tabs and reopen, or choose Force update to apply it now.');
      }
    } catch (error) {
      text('update-status', `Could not update the app. ${error.message}`);
    }
    checkButton.disabled = forceButton.disabled = false;
  }
  checkButton.addEventListener('click', () => update(false));
  forceButton.addEventListener('click', () => update(true));
  checkButton.disabled = forceButton.disabled = false;
}

async function setupOffline() {
  if (!('serviceWorker' in navigator) || !isSecureContext) {
    text('offline-status', 'Offline installation unavailable. Serve this folder over HTTPS or localhost.');
    text('app-version', 'Unavailable');
    text('update-status', 'App updates require HTTPS or localhost and service worker support.');
    return;
  }
  try {
    let controlled = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (controlled && navigator.serviceWorker.controller) {
        location.reload();
        return;
      }
      controlled = !!navigator.serviceWorker.controller;
      const layer = map.tileSpec;
      map.configureWorker().then(() => {
        if (layer === map.tileSpec && layer?.cacheAllowed) map.tiles?.redraw();
      }).catch(error => notify(error.message, true));
    });
    navigator.serviceWorker.addEventListener('message', event => { if (event.data?.type === 'TILE_ERROR' && map.tileSpec?.cacheAllowed) text('tile-status', event.data.message); });
    const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    let timer;
    try {
      await Promise.race([navigator.serviceWorker.ready, new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Offline installation timed out. Stay online, reload and retry; the race book is about 10 MB.')), 45000);
      })]);
    } finally { clearTimeout(timer); }
    text('offline-status', 'Offline core ready: app, local Leaflet, full GPX-derived route, original GPX, checkpoints and race book saved. Forecasts need an explicit refresh; background map tiles are separate.');
    bindAppUpdates(registration);
    if (registration.waiting) text('update-status', 'Update ready. Close all app tabs and reopen, or choose Force update to apply it now.');
    try {
      const { version } = await workerMessage('APP_VERSION');
      text('app-version', version);
    } catch {
      text('app-version', 'Unavailable');
    }
  } catch (error) {
    text('offline-status', `Offline setup failed: ${error.message}. Do not rely on offline access until this is resolved.`);
    text('app-version', 'Unavailable');
    text('update-status', 'Reload online to enable app updates.');
  }
}

async function init() {
  const response = await fetch('./data/race.json');
  if (!response.ok) throw new Error(`Race data failed to load (HTTP ${response.status}). Open online once and retry.`);
  data = await response.json(); route = makeRoute(data.points);
  if (!Array.isArray(data.waypoints)) throw new Error('Race location data is missing. Run npm run setup and reload online.');
  data.foodStops ??= [];
  try {
    const saved = readSaved(RACE_KEY);
    if (saved) {
      real = validateBackup(saved, route.totalKm, data.checkpoints);
      if (Object.hasOwn(saved.race, 'logs')) persistRace();
    }
  }
  catch (error) { restorationFailed = true; notify(`Saved race could not be restored: ${error.message}. Showing a new in-memory session; stored data will not be overwritten. Restore a backup before continuing.`, true); }
  try {
    const saved = readSaved(MAP_KEY);
    if (saved) {
      if (!Object.hasOwn(MAP_LAYERS, saved.layer) || ['osKey', 'tileUrl', 'attribution'].some(key => typeof saved[key] !== 'string')) throw new Error('Invalid map configuration.');
      if (saved.layer !== 'none') tileConfiguration(saved, saved.layer);
      mapConfig = { ...saved, cacheAllowed: saved.cacheAllowed === true };
    }
  } catch (error) { notify(`Saved map settings are unavailable: ${error.message}. Route-only mode is active.`, true); }
  try {
    const saved = readSaved(WEATHER_KEY);
    if (saved) {
      weatherSnapshot = validateSnapshot(saved);
    }
    if (localStorage.getItem('spine27-theme') === 'light') { document.body.classList.add('light'); text('theme-toggle', 'Night view'); $('theme-toggle').setAttribute('aria-label', 'Switch to night theme'); }
  } catch (error) { notify(`Saved display / forecast could not be loaded: ${error.message}. Refresh weather when connected.`, true); }
  map = new RaceMap(route, data.waypoints, data.foodStops, checkpoints, (type, value) => {
    if (type === 'tiles') text('tile-status', value);
    if (type === 'follow') { text('follow-toggle', 'Follow off'); $('follow-toggle').setAttribute('aria-pressed', 'false'); }
    if (type === 'location-toggle') toggleMapLocation();
  });
  $('manual-km').max = Math.ceil(route.totalKm * 100) / 100;
  $('correction-form').elements.namedItem('km').max = route.totalKm;
  $('correction-cp').replaceChildren(...data.checkpoints.filter(cp => !['start', 'finish'].includes(cp.type)).map(cp => { const option = element('option', cp.name); option.value = cp.id; return option; }));
  text('source-description', `${data.source} The ten-site race-book list is retained. CP1 uses the GPX out-and-back turnaround; CP1.5 uses the earlier GPX marked waypoint. Their course distances come from those exact GPX points. Other sites use book grids, except the provisional Byrness village position.`);
  $('map-layer').value = mapConfig.layer;
  text('layer-description', MAP_LAYERS[mapConfig.layer].guide);
  const provisional = data.waypoints.filter(p => p.approximate).map(p => p.name);
  text('map-waypoint-status', `${data.waypoints.length} race locations and ${data.foodStops.length} food stops. Food availability and opening hours may vary. GPX route-planning points are hidden.${provisional.length ? ` Provisional locations: ${provisional.join(', ')}.` : ''} Count badges group nearby locations.`);
  bindEvents(); populateForms(); connectionStatus(); refreshViews(); switchView(); setupOffline();
  setInterval(() => { if (!document.hidden) refreshViews(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshViews(); });
}

init().catch(error => {
  $('critical').hidden = false;
  text('critical', `App could not start: ${error.message}. Reconnect and reload. Your original GPX and race book remain available in this folder.`);
  console.error(error);
});

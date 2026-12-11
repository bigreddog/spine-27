import { atDistance } from './core.js';
import { BNG, tileConfiguration, zoomForResolution, osAccessMessage } from './map-layers.js';
import { visibleRouteSections, distanceInterval, visibleDistanceMarkers } from './map-overlays.js';
import { distance, foodDetour, renderElevationChart } from './views.js';
import { MapPanelControls } from './map-controls.js';
export { tileConfiguration } from './map-layers.js';

export class RaceMap {
  constructor(route, waypoints, foodStops, getCheckpoints, report) {
    this.route = route;
    this.waypoints = waypoints;
    this.foodStops = foodStops;
    this.getCheckpoints = getCheckpoints;
    this.report = report;
    this.map = null;
    this.follow = false;
    this.units = 'km';
    this.viewportFrame = null;
    this.visibleSections = null;
    this.controls = new MapPanelControls(() => this.report('location-toggle'));
  }

  init(crsCode = 'EPSG:3857', view = null) {
    if (this.map) { this.map.invalidateSize(); this.scheduleViewportUpdate(); return; }
    if (!globalThis.L) throw new Error('Local Leaflet assets are unavailable. Run npm run setup, then reload online.');
    if (!L.markerClusterGroup) throw new Error('Local race marker assets are unavailable. Run npm run setup, then reload online.');
    let crs = L.CRS.EPSG3857;
    if (crsCode === 'EPSG:27700') {
      if (!L.Proj?.CRS) throw new Error('Local BNG projection assets are unavailable. Run npm run setup and reload online.');
      crs = new L.Proj.CRS('EPSG:27700', BNG.definition, { resolutions: BNG.resolutions, origin: BNG.origin, bounds: L.bounds(...BNG.bounds) });
    }
    this.crsCode = crsCode;
    const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.map = L.map('map', { crs, minZoom: 0, maxZoom: crsCode === 'EPSG:27700' ? 9 : 20, zoomControl: true, preferCanvas: true, zoomAnimation: motion, fadeAnimation: motion, markerZoomAnimation: motion }).setView(view?.center || [54.6, -2.15], view?.zoom ?? (crsCode === 'EPSG:27700' ? 0 : 7));
    this.map.getContainer().dataset.crs = crsCode;
    const distancePane = this.map.createPane('courseDistances');
    distancePane.style.zIndex = '450';
    distancePane.style.pointerEvents = 'none';
    this.distanceMarkers = L.layerGroup().addTo(this.map);
    const line = this.route.points.map(p => [p.lat, p.lon]);
    L.polyline(line, { color: '#173222', weight: 7, opacity: .9, interactive: false }).addTo(this.map);
    this.line = L.polyline(line, { color: '#c4e65e', weight: 3, opacity: 1 }).addTo(this.map);
    this.progressLine = L.polyline([], { color: '#e9b869', weight: 5 }).addTo(this.map);
    this.markers = L.markerClusterGroup({
      maxClusterRadius: 60, showCoverageOnHover: false, animate: motion,
      spiderfyDistanceMultiplier: 1.8, spiderLegPolylineOptions: { color: '#789544', weight: 1.5 },
      iconCreateFunction: cluster => {
        const count = cluster.getChildCount();
        return L.divIcon({ className: 'gpx-cluster', html: `<span class="gpx-cluster-label">${count} locations; zoom or expand</span><span class="gpx-cluster-count" aria-hidden="true">${count}</span>`, iconSize: [48, 48] });
      },
    }).addTo(this.map);
    this.markers.on('animationend spiderfied unspiderfied', () => this.scheduleViewportUpdate());
    this.drawWaypoints();
    this.map.on('dragstart', () => { if (this.follow) { this.follow = false; this.report('follow', false); } });
    this.map.on('moveend zoomend resize', () => this.scheduleViewportUpdate());
    L.control.scale({ imperial: true, metric: true }).addTo(this.map);
    this.controls.attach(this.map);
    this.resizeObserver?.disconnect();
    this.resizeObserver = new ResizeObserver(() => {
      if (this.map?.getContainer().clientWidth && this.map.getContainer().clientHeight) this.map.invalidateSize({ animate: false });
      this.scheduleViewportUpdate();
    });
    this.resizeObserver.observe(this.map.getContainer());
    if (!view) this.fit();
    this.scheduleViewportUpdate();
  }

  scheduleViewportUpdate() {
    if (this.viewportFrame !== null) cancelAnimationFrame(this.viewportFrame);
    this.viewportFrame = requestAnimationFrame(() => {
      this.viewportFrame = null;
      this.refreshViewport();
    });
  }

  refreshViewport() {
    if (!this.map || !this.map.getContainer().getBoundingClientRect().width) return;
    try {
      const size = this.map.getSize(), centre = size.divideBy(2);
      const project = point => this.map.latLngToContainerPoint([point.lat, point.lon]);
      this.visibleSections = visibleRouteSections(this.route, project, size.x, size.y);
      const metresPerPixel = this.map.distance(this.map.containerPointToLatLng(centre), this.map.containerPointToLatLng(centre.add([1, 0])));
      const interval = distanceInterval(metresPerPixel, this.units);
      const mapBox = this.map.getContainer().getBoundingClientRect();
      const exclusions = [...this.map.getContainer().querySelectorAll('.race-marker,.food-marker,.gpx-cluster,.leaflet-control')].map(icon => {
        const box = icon.getBoundingClientRect();
        return { left: box.left - mapBox.left, right: box.right - mapBox.left, top: box.top - mapBox.top, bottom: box.bottom - mapBox.top };
      });
      this.distanceMarkers.clearLayers();
      for (const point of visibleDistanceMarkers(this.route, this.visibleSections, interval, project, { width: size.x, height: size.y, exclusions })) {
        const content = document.createElement('span');
        const connector = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        connector.classList.add('course-distance-connector');
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        const { x, y } = point.labelOffset;
        const targetX = x > 0 ? x : x < -72 ? x + 72 : 0;
        const targetY = y === -12 ? 0 : y < 0 ? y + 24 : y;
        line.setAttribute('x1', '0'); line.setAttribute('y1', '0');
        line.setAttribute('x2', String(targetX)); line.setAttribute('y2', String(targetY));
        connector.append(line);
        const label = document.createElement('span');
        label.className = 'course-distance-label'; label.textContent = distance(point.km, this.units).replace('.0 ', ' ');
        label.style.left = `${point.labelOffset.x}px`; label.style.top = `${point.labelOffset.y}px`;
        content.append(connector, label);
        const marker = L.marker([point.lat, point.lon], {
          icon: L.divIcon({ className: 'course-distance-marker', html: content, iconSize: [1, 1], iconAnchor: [0, 0] }),
          keyboard: false, interactive: false, pane: 'courseDistances',
        }).addTo(this.distanceMarkers);
        marker.getElement().dataset.km = point.km;
        marker.getElement().setAttribute('aria-hidden', 'true');
      }
      const status = document.getElementById('map-distance-status');
      status.dataset.intervalKm = interval;
      status.textContent = this.visibleSections.length ? `Distance markers: ${distance(interval, this.units).replace('.0 ', ' ')} spacing from Edale; labels decluttered.` : 'Distance markers hidden — no GPX track in view.';
      this.renderVisibleProfile();
    } catch (error) {
      this.visibleSections = null;
      this.distanceMarkers.clearLayers();
      document.getElementById('map-distance-status').textContent = 'Distance markers unavailable.';
      document.getElementById('map-elevation-range').textContent = 'Unavailable';
      document.getElementById('map-elevation-summary').textContent = 'Choose Whole route to retry.';
      document.getElementById('map-elevation-chart').textContent = `Visible-route overlays unavailable: ${error.message}`;
    }
  }

  renderVisibleProfile() {
    if (!this.visibleSections) return;
    const checkpoints = this.getCheckpoints()
      .filter(cp => cp.type === 'checkpoint' || cp.type === 'monitor')
      .map(cp => ({ ...cp, ele: atDistance(this.route, cp.km).ele }));
    const stats = renderElevationChart(document.getElementById('map-elevation-chart'), this.visibleSections, this.km ?? 0, this.units, 160, this.foodStops, checkpoints);
    document.getElementById('map-elevation-range').textContent = stats ? `${distance(stats.from, this.units)} – ${distance(stats.to, this.units)}` : 'No visible course';
    document.getElementById('map-elevation-summary').textContent = stats ?
      `${distance(stats.visibleKm, this.units)} visible · ${stats.count} section${stats.count === 1 ? '' : 's'} · ↑ ${Math.round(stats.up)} m / ↓ ${Math.round(stats.down)} m${stats.count > 1 ? ' · gaps are off-screen track' : ''}` :
      'Pan back to the course to see its elevation.';
  }

  drawWaypoints() {
    if (!this.map) return;
    this.markers.clearLayers();
    const markers = this.waypoints.map(point => {
      const content = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `${point.number} · ${point.name}`;
      const detail = document.createElement('p');
      detail.textContent = point.source === 'gpx' ?
        `GPX location · track point ${point.gpxTrackIndex + 1} · ${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}` :
        point.grid ? `Race-book grid: ${point.grid} (100 m reference)` : 'Approximate village-area position — no grid reference supplied in the PDF.';
      content.append(title, detail);
      if (point.source === 'gpx' && point.bookGrid) {
        const previous = document.createElement('p');
        previous.textContent = `Earlier race-book grid ${point.bookGrid} is superseded for this checkpoint.`;
        content.append(previous);
      }
      if (point.approximate) {
        const warning = document.createElement('p');
        warning.textContent = point.grid ? `Provisional location: the race-book grid is ${point.offsetMetres.toLocaleString('en-GB')} m from the updated GPX. Confirm the current station with race HQ.` : 'Provisional location: confirm the hall with race HQ before navigating to it.';
        content.append(warning);
      }
      if (point.description) {
        const description = document.createElement('p'); description.textContent = point.description; content.append(description);
      }
      const badge = document.createElement('span'); badge.textContent = point.number;
      const label = `Race point: ${point.name}${point.approximate ? ' (provisional)' : ''}`;
      const marker = L.marker([point.lat, point.lon], {
        icon: L.divIcon({ className: `gpx-marker race-marker${point.approximate ? ' provisional' : ''}`, html: badge, iconSize: [28, 28] }),
        title: label,
      }).bindPopup(content);
      marker.on('add', () => marker.getElement().setAttribute('aria-label', label));
      return marker;
    });
    for (const stop of this.foodStops) {
      const label = `Food stop: ${stop.name}${stop.approximate ? ' (approximate)' : ''}`;
      const marker = L.marker([stop.lat, stop.lon], {
        icon: L.divIcon({ className: 'gpx-marker food-marker', html: 'F', iconSize: [32, 32] }),
        title: label,
      }).bindPopup(() => {
        const content = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = stop.name;
        const detail = document.createElement('p');
        detail.textContent = `Food stop · ${stop.approximate ? '≈' : ''}${distance(stop.km, this.units)} from Edale along the course${foodDetour(stop, this.units)}. ${stop.source}.`;
        content.append(title, detail);
        return content;
      });
      marker.on('add', () => marker.getElement().setAttribute('aria-label', label));
      markers.push(marker);
    }
    this.markers.addLayers(markers);
  }

  async setLayer(config, name) {
    const layer = tileConfiguration(config, name);
    const version = this.layerVersion = (this.layerVersion || 0) + 1;
    const crs = layer?.crs ?? 'EPSG:3857';
    if (this.crsCode !== crs) {
      if (crs === 'EPSG:27700' && !L.Proj?.CRS) throw new Error('BNG projection library is unavailable. Reload the app online.');
      const center = this.map.getCenter(), point = this.map.getSize().divideBy(2);
      const resolution = this.map.distance(this.map.containerPointToLatLng(point), this.map.containerPointToLatLng(point.add([1, 0])));
      const zoom = zoomForResolution(layer, resolution, center.lat);
      if (this.viewportFrame !== null) cancelAnimationFrame(this.viewportFrame);
      this.viewportFrame = null; this.visibleSections = null;
      this.map.remove(); this.map = null; this.tiles = null; this.position = null; this.accuracy = null;
      this.init(crs, { center, zoom });
    }
    if (this.tiles) { this.map.removeLayer(this.tiles); this.tiles = null; }
    if (this.branding) { this.map.removeControl(this.branding); this.branding = null; }
    this.map.setMinZoom(layer?.minZoom ?? 0).setMaxZoom(layer?.maxZoom ?? 19);
    this.tileSpec = layer;
    await this.configureWorker();
    if (version !== this.layerVersion) return;
    if (this.lastPosition) this.update(...this.lastPosition);
    if (!layer) { this.report('tiles', 'Route only · no background map'); return; }
    const attribution = document.createElement('span');
    attribution.textContent = layer.attribution;
    if (layer.os) {
      for (const [label, href] of [['Terms', 'https://osdatahub.os.uk/legal/termsConditions'], ['Report an error', 'https://www.ordnancesurvey.co.uk/contact-us']]) {
        const link = document.createElement('a'); link.textContent = label; link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
        attribution.append(' · ', link);
      }
      this.branding = L.control({ position: 'bottomleft' });
      this.branding.onAdd = () => {
        const link = L.DomUtil.create('a', 'os-branding');
        link.href = 'https://www.ordnancesurvey.co.uk/'; link.target = '_blank'; link.rel = 'noopener noreferrer';
        const image = document.createElement('img'); image.src = 'icons/os-api-logo.png'; image.width = 90; image.height = 24; image.alt = 'Ordnance Survey';
        link.append(image); L.DomEvent.disableClickPropagation(link); return link;
      };
      this.branding.addTo(this.map);
    }
    this.tiles = L.tileLayer(layer.url, { attribution: attribution.innerHTML, minZoom: layer.minZoom, maxZoom: layer.maxZoom, noWrap: true, crossOrigin: name !== 'osm', keepBuffer: 1, updateWhenIdle: true });
    let failed = false, batch = 0, checking = false;
    this.tiles.on('loading', () => {
      failed = false; checking = false; batch++;
      if (version === this.layerVersion) this.report('tiles', `Loading ${layer.name} tiles…`);
    });
    this.tiles.on('tileerror', async event => {
      if (version !== this.layerVersion) return;
      failed = true;
      this.report('tiles', `${layer.name} tiles unavailable · GPX still visible. Check connection, coverage, key and quota.`);
      if (!layer.os || checking) return;
      checking = true;
      const requestBatch = batch;
      try {
        const response = await fetch(event.tile.src, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) });
        const status = await osAccessMessage(response);
        if (version === this.layerVersion && requestBatch === batch) this.report('tiles', `${layer.name}: ${status}. GPX remains visible; no substitute map selected.`);
      } catch {
        if (version === this.layerVersion && requestBatch === batch) this.report('tiles', `${layer.name} unavailable; OS access check failed (network/CORS).${name === 'os-leisure' ? ' Detailed Leisure requires a Premium Plan; check your API entitlement.' : ''} GPX remains visible.`);
      }
    });
    this.tiles.on('load', () => { if (!failed && version === this.layerVersion) this.report('tiles', `${layer.name} · ${layer.cacheAllowed ? 'permitted visited-tile cache enabled' : 'no persistent tile cache'}`); });
    this.tiles.addTo(this.map);
    if (this.map.getZoom() < layer.minZoom) this.map.setZoom(layer.minZoom);
  }

  configureWorker() {
    const worker = navigator.serviceWorker?.controller;
    if (!worker) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => reject(new Error('Map cache configuration timed out. Reload online and retry.')), 5000);
      channel.port1.onmessage = event => {
        clearTimeout(timer);
        channel.port1.close();
        event.data.error ? reject(new Error(event.data.error)) : resolve();
      };
      worker.postMessage({ type: 'TILE_CONFIG', spec: this.tileSpec ? { template: this.tileSpec.url, allowed: this.tileSpec.cacheAllowed } : null }, [channel.port2]);
    });
  }

  update(km, fix, simulation, units = 'km') {
    const unitsChanged = this.units !== units;
    this.units = units;
    this.lastPosition = [km, fix, simulation, units];
    this.km = km;
    if (!this.map) return;
    const p = atDistance(this.route, km);
    const completed = this.route.points.filter(point => point.km < km).map(point => [point.lat, point.lon]);
    completed.push([p.lat, p.lon]);
    this.progressLine.setLatLngs(completed);
    const point = fix ? [fix.lat, fix.lon] : [p.lat, p.lon];
    if (!this.position) this.position = L.circleMarker(point, { color: '#fff', fillColor: '#0f6fad', fillOpacity: 1, weight: 3, radius: 8 }).addTo(this.map);
    this.position.setLatLng(point).bindTooltip(simulation ? 'Simulated course position' : fix ? 'GPS position — check accuracy' : 'Saved course position · GPS off');
    this.position.setStyle({ fillColor: simulation ? '#cc852d' : fix ? '#0f6fad' : '#6b7565' });
    if (fix) {
      if (!this.accuracy) this.accuracy = L.circle(point, { radius: fix.accuracy, color: '#559aca', weight: 1, fillOpacity: 0.1 }).addTo(this.map);
      this.accuracy.setLatLng(point).setRadius(fix.accuracy);
    } else if (this.accuracy) { this.map.removeLayer(this.accuracy); this.accuracy = null; }
    if (this.follow && fix) this.map.setView(point, Math.max(zoomForResolution(this.tileSpec, 7, point[0]), this.map.getZoom()), { animate: false });
    if (unitsChanged || !this.visibleSections) this.scheduleViewportUpdate();
    else if (this.viewportFrame === null) this.renderVisibleProfile();
  }

  fit() { this.map?.fitBounds(this.line.getBounds(), { padding: [28, 28], animate: false }); }
  focus(km) {
    const p = atDistance(this.route, km);
    this.map?.setView([p.lat, p.lon], zoomForResolution(this.tileSpec, 7, p.lat), { animate: false });
  }
}

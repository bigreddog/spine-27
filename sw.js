const VERSION = 'spine27-v1.2.5';
const CORE = `${VERSION}-core`;
const TILES = 'spine27-permitted-tiles-v1';
const POLICIES = 'spine27-tile-policies-v1';
const TILE_LIMIT = 400;
const MAX_AGE = 7 * 86400000;
const configurations = new Map();
const scopeURL = self.registration.scope;
const corePaths = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/core.js', './js/store.js', './js/views.js', './js/map.js', './js/map-layers.js', './js/map-overlays.js', './js/map-controls.js', './js/weather.js',
  './data/race.json', './vendor/leaflet/leaflet.js', './vendor/leaflet/leaflet.css',
  './vendor/markercluster/leaflet.markercluster.js', './vendor/markercluster/MarkerCluster.css',
  './vendor/leaflet/images/layers.png', './vendor/leaflet/images/layers-2x.png',
  './vendor/leaflet/images/marker-icon.png', './vendor/leaflet/images/marker-icon-2x.png', './vendor/leaflet/images/marker-shadow.png',
  './vendor/projection/proj4.js', './vendor/projection/proj4leaflet.js',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/os-api-logo.png',
  './t327542071_27winterfullspine.gpx', './winterspine27_racepack_v44-pdf.pdf',
];
const coreURLs = new Set(corePaths.map(path => new URL(path, scopeURL).href));
let tileQueue = Promise.resolve();
let tileGeneration = 0;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CORE).then(cache => cache.addAll(corePaths.map(path => new Request(new URL(path, scopeURL), { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('spine27-') && name.endsWith('-core') && name !== CORE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

function permitted(url, config) {
  if (!config?.allowed || !config.template || !config.template.startsWith('https://')) return false;
  const parsed = new URL(url);
  if (/(^|\.)tile\.openstreetmap\.org$/.test(parsed.hostname)) return false;
  const escaped = config.template.split(/(\{[zxy]\})/).map(part => /^\{[zxy]\}$/.test(part) ? '\\d+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
  return new RegExp(`^${escaped}$`).test(url);
}

function policyKey(clientId) {
  return new URL(`.tile-policy/${encodeURIComponent(clientId)}`, scopeURL);
}

async function tilePolicy(clientId) {
  if (configurations.has(clientId)) return configurations.get(clientId);
  const cache = await caches.open(POLICIES);
  const saved = await cache.match(policyKey(clientId));
  const spec = saved ? await saved.json() : null;
  configurations.set(clientId, spec);
  return spec;
}

async function tileResponse(request, clientId, generation) {
  const cache = await caches.open(TILES);
  const saved = await cache.match(request);
  const savedAge = Math.min(MAX_AGE, Number(saved?.headers.get('x-spine-max-age') || MAX_AGE));
  if (saved && Date.now() - Number(saved.headers.get('x-spine-saved-at') || 0) <= savedAge) return saved;
  if (saved) await cache.delete(request);
  const response = await fetch(request);
  const control = response.headers.get('cache-control') || '';
  if (response.ok && response.type !== 'opaque' && response.headers.get('content-type')?.startsWith('image/') && !/no-store|private|no-cache/i.test(control)) {
    const declared = control.match(/max-age=(\d+)/i);
    if (declared && Number(declared[1]) === 0) return response;
    const headers = new Headers(response.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    headers.set('x-spine-saved-at', String(Date.now()));
    headers.set('x-spine-max-age', String(declared ? Math.min(MAX_AGE, Number(declared[1]) * 1000) : MAX_AGE));
    const body = await response.clone().blob();
    tileQueue = tileQueue.then(async () => {
      if (generation !== tileGeneration) return;
      await cache.put(request, new Response(body, { status: 200, headers }));
      const keys = await cache.keys();
      for (const key of keys.slice(0, Math.max(0, keys.length - TILE_LIMIT))) await cache.delete(key);
    }).catch(async error => {
      const client = await self.clients.get(clientId);
      client?.postMessage({ type: 'TILE_ERROR', message: `Map tile loaded, but could not be saved for offline use: ${error.message}` });
    });
    await tileQueue;
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin && (coreURLs.has(url.href) || request.mode === 'navigate' && url.href.startsWith(scopeURL))) {
    event.respondWith((async () => {
      const cache = await caches.open(CORE);
      const match = await cache.match(request, { ignoreSearch: true });
      if (match) return match;
      try { return await fetch(request); }
      catch (error) {
        if (request.mode === 'navigate') return await cache.match(new URL('./index.html', scopeURL));
        throw error;
      }
    })());
    return;
  }
  if (request.destination === 'image' && url.origin !== self.location.origin) {
    let cacheAttempt = false;
    event.respondWith((async () => {
      const policy = await tilePolicy(event.clientId);
      if (!permitted(request.url, policy)) return fetch(request);
      cacheAttempt = true;
      return tileResponse(request, event.clientId, tileGeneration);
    })().catch(async error => {
      if (cacheAttempt && permitted(request.url, await tilePolicy(event.clientId))) {
        const client = await self.clients.get(event.clientId);
        client?.postMessage({ type: 'TILE_ERROR', message: `Visited-tile cache/network unavailable: ${error.message}` });
      }
      return Response.error();
    }));
  }
});

self.addEventListener('message', event => {
  const source = event.source;
  if (!source || !source.url?.startsWith(scopeURL)) return;
  if (event.data?.type === 'ACTIVATE_UPDATE') {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (event.data?.type === 'APP_VERSION') {
    event.ports[0]?.postMessage({ version: VERSION.replace('spine27-v', '') });
    return;
  }
  if (event.data?.type === 'TILE_CONFIG') {
    configurations.set(source.id, event.data.spec);
    event.waitUntil((async () => {
      const cache = await caches.open(POLICIES);
      await cache.put(new Request(policyKey(source.id)), new Response(JSON.stringify(event.data.spec)));
      const keys = await cache.keys();
      for (const key of keys.slice(0, Math.max(0, keys.length - 20))) await cache.delete(key);
      event.ports[0]?.postMessage({ configured: true });
    })().catch(error => event.ports[0]?.postMessage({ error: `Cannot persist tile permission: ${error.message}` })));
    return;
  }
  const reply = event.ports[0];
  if (!reply) return;
  if (event.data?.type === 'CLEAR_TILES') tileGeneration++;
  event.waitUntil((async () => {
    if (event.data?.type === 'CLEAR_TILES') {
      await tileQueue;
      await caches.delete(TILES);
      reply.postMessage({ count: 0 });
    } else if (event.data?.type === 'CACHE_STATUS') {
      const cache = await caches.open(TILES);
      for (const key of await cache.keys()) {
        const response = await cache.match(key);
        const maxAge = Math.min(MAX_AGE, Number(response.headers.get('x-spine-max-age') || MAX_AGE));
        if (Date.now() - Number(response.headers.get('x-spine-saved-at') || 0) > maxAge) await cache.delete(key);
      }
      reply.postMessage({ count: (await cache.keys()).length });
    }
  })().catch(error => reply.postMessage({ error: error.message })));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function worker() {
  const listeners = {}, entries = new Map(), policies = new Map(), messages = [];
  let activations = 0;
  let time = Date.now(), requests = 0, failWrites = false, cacheControl = 'public, max-age=60';
  const keyOf = request => typeof request === 'string' ? request : request.url || request.href;
  const cacheFor = store => ({
    match: async request => store.get(keyOf(request))?.clone(),
    put: async (request, response) => {
      if (failWrites) throw new Error('Storage quota exceeded');
      store.set(keyOf(request), response.clone());
    },
    delete: async request => store.delete(keyOf(request)),
    keys: async () => [...store.keys()].map(url => new Request(url)),
  });
  class Clock extends Date { static now() { return time; } }
  const context = vm.createContext({
    URL, Request, Response, Headers, Promise, Map, Set, console, Date: Clock,
    self: {
      registration: { scope: 'https://app.test/race/' }, location: { origin: 'https://app.test' },
      addEventListener: (name, fn) => { listeners[name] = fn; },
      skipWaiting: async () => { activations++; },
      clients: { get: async () => ({ postMessage: message => messages.push(message) }) },
    },
    caches: { open: async name => cacheFor(name.includes('policies') ? policies : entries), delete: async () => { entries.clear(); return true; } },
    fetch: async () => { requests++; return new Response('tile', { headers: { 'content-type': 'image/png', 'cache-control': cacheControl } }); },
  });
  vm.runInContext(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), context);
  const source = { id: 'client', url: 'https://app.test/race/' };
  const config = async (template, allowed = true) => {
    let pending;
    listeners.message({ source, ports: [], waitUntil: promise => { pending = promise; }, data: { type: 'TILE_CONFIG', spec: { template, allowed } } });
    await pending;
  };
  const request = async (url = 'https://tiles.test/7/60/45.png') => {
    const request = new Request(url);
    Object.defineProperty(request, 'destination', { value: 'image' });
    let response;
    listeners.fetch({ request, clientId: 'client', respondWith: value => { response = value; } });
    return response ? await response : null;
  };
  const message = async (type, client = source) => {
    let pending, response;
    const port = { postMessage: value => { response = value; } };
    listeners.message({ source: client, ports: [port], waitUntil: promise => { pending = promise; }, data: { type } });
    await pending;
    return response;
  };
  return { entries, messages, config, request, message, activations: () => activations, restart: () => vm.runInContext('configurations.clear()', context), advance: ms => { time += ms; }, count: () => requests, fail: () => { failWrites = true; }, control: value => { cacheControl = value; } };
}

test('worker reports its release and activates only on an explicit in-scope request', async () => {
  const w = await worker();
  const version = (await w.message('APP_VERSION')).version;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  await w.message('ACTIVATE_UPDATE', { url: 'https://app.test/other/' });
  assert.equal(w.activations(), 0);
  await w.message('ACTIVATE_UPDATE');
  assert.equal(w.activations(), 1);
});

test('tiles require permission and the exact provider template; OSM is never cached', async () => {
  const w = await worker();
  await w.config('https://tiles.test/{z}/{x}/{y}.png', false);
  assert.equal((await w.request()).status, 200);
  assert.equal(w.entries.size, 0);
  await w.config('https://tiles.test/{z}/{x}/{y}.png');
  await w.request('https://other.test/7/60/45.png');
  assert.equal(w.entries.size, 0);
  await w.request();
  assert.equal(w.entries.size, 1);
  await w.config('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  await w.request('https://tile.openstreetmap.org/7/60/45.png');
  assert.equal(w.entries.size, 1);
});

test('visited tiles respect provider max-age rather than living for seven days unconditionally', async () => {
  const w = await worker();
  await w.config('https://tiles.test/{z}/{x}/{y}.png');
  await w.request(); await w.request();
  assert.equal(w.count(), 1);
  w.advance(61000);
  await w.request();
  assert.equal(w.count(), 2);
});

test('no-store tiles are not persisted; quota errors preserve the network tile and notify the client', async () => {
  const w = await worker();
  await w.config('https://tiles.test/{z}/{x}/{y}.png');
  w.control('no-store');
  await w.request();
  assert.equal(w.entries.size, 0);
  w.control('public, max-age=60'); w.fail();
  assert.equal((await w.request()).status, 200);
  assert.equal(w.entries.size, 0);
  assert.match(w.messages[0].message, /quota/);
});

test('visited tile storage is bounded and evicts the oldest entries', async () => {
  const w = await worker();
  await w.config('https://tiles.test/{z}/{x}/{y}.png');
  for (let i = 0; i < 402; i++) await w.request(`https://tiles.test/10/${i}/45.png`);
  assert.equal(w.entries.size, 400);
  assert.equal(w.entries.has('https://tiles.test/10/0/45.png'), false);
  assert.equal(w.entries.has('https://tiles.test/10/401/45.png'), true);
});

test('permission policy survives worker memory loss without requiring a page reload', async () => {
  const w = await worker();
  await w.config('https://tiles.test/{z}/{x}/{y}.png');
  await w.request();
  w.restart();
  await w.request();
  assert.equal(w.count(), 1);
  assert.equal(w.entries.size, 1);
});

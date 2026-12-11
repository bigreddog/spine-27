# Spine / 27

Static, offline-first race companion for the 2027 Winter Spine. No server API,
account, build framework or cloud storage. HTML, CSS and native JavaScript modules;
Leaflet is bundled locally.

For product requirements, design decisions, architecture and agent extension
guidance, see [PRD.md](PRD.md).

## Run

```sh
npm ci
npm run setup
npm run dev
```

Open **http://127.0.0.1:4173**. Generated race data, map library and icons are
already included: production hosting needs no Node.js or build step.

Deploy `index.html`, `styles.css`, `js/`, `data/`, `vendor/`, `icons/`,
`manifest.webmanifest`, `sw.js`, and the two supplied GPX/PDF files together to an
HTTPS static host. Root and subdirectory hosting are supported. Do not deploy
`node_modules`, test output or development scripts. File URLs (`file://`) do not
support the required module fetching/service worker/geolocation features.

## Before the race

1. In **More**, set your own speed, ascent rate, fatigue multiplier and planned
   stops. Defaults are conservative assumptions, not your measured performance;
   the default plan can project a late CP1 arrival.
2. Verify checkpoint positions and cut-offs against the latest official updates.
   The supplied **GPX takes precedence** over the older race book. CP1 uses the
   identified out-and-back turnaround and CP1.5 uses the earlier marked waypoint
   pair. Byrness remains explicitly provisional. Enter officially confirmed
   cumulative-distance overrides under source notes if needed.
3. If using OS, enter an **OS Data Hub browser key**, restricted to your hosting
   domain. Choose **OS Outdoor**, **OS Light** or **OS Road** (Web Mercator),
   or **OS Leisure** (British National Grid). Leisure changes from overview
   mapping to Landranger 1:50,000 at zooms 5–6 and Explorer 1:25,000 at 7–9.
   Detailed mapping needs the appropriate OS Premium API entitlement; a consumer
   OS Maps subscription is not one. **Check OS key & Leisure access** probes two
   tiles and reports the actual response without silently substituting a layer.
   Keys are never bundled in the source.
4. Open online and wait for **More → Offline core ready**. The app caches its
   code, route, original GPX, race book and local Leaflet. Request durable storage,
   install from the browser menu (iPhone: Share → Add to Home Screen), then
   actually reload in aeroplane mode on the phone you will carry.
5. Refresh weather when useful, export a race backup, and rehearse in
   **Race simulator**. Simulation is disposable and never saves over real
   progress, settings or checklist. Reload exits simulation.

## During the race

- **Now:** next station, distance/ascent remaining, arrival estimate, cut-off
  buffer, upcoming food stop, elevation profile and manual course-distance correction. **Open
  navigation** is the primary action; there are no app arrival/departure prompts.
  The next checkpoint follows GPS/manual progress automatically, changing once
  you are 250 m past a station to allow for location noise.
- **Navigate:** GPX, completed route, race-book aid/control markers, GPS accuracy circle,
  follow toggle and off-route status. GPS starts only on request. Inaccurate
  (>100 m), stale (>90 s), ambiguous or off-route fixes hold progress. Large
  relocations require a manual course-distance confirmation. Transient GPS errors
  keep watching for recovery; denied permission stops tracking.
  **My course position** zooms to your saved progress without requiring GPS.
  The map's upper-right controls provide **fullscreen** and **current location**.
  Fullscreen targets only the Leaflet map: the elevation strip and page controls
  stay outside it. Use the exit button or Escape to return. Where native element
  fullscreen is unavailable, an explicitly labelled map-only window view is used;
  background controls are inert until it closes. The map resizes without losing
  your camera position. Native behavior follows the
  [Fullscreen API](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen).
  The location toggle starts GPS and follows the first accurate fix; toggling off
  stops GPS/follow and retains saved course progress. It mirrors the toolbar's GPS
  state, and location errors remain visible inside fullscreen. Simulation disables
  real location and keeps its simulation warning visible in fullscreen.
  Cumulative distance labels start at Edale, using 5 km spacing at normal map
  scales and finer/coarser intervals as you zoom. Labels respect your distance
  units and are decluttered without moving their source coordinates.
  The elevation strip immediately below the map follows the GPX actually visible
  in the viewport. It clips crossing segments at the screen edges, including when
  both original vertices are outside the view. Separate visible passes are plotted
  with gaps for off-screen terrain, not joined into an invented continuous profile.
  Checkpoints and monitoring points within the visible track are marked with
  squares and listed by number, name and course distance.
  Pan, zoom, resize, follow and switching map projections all refresh the strip;
  no visible track produces an explicit empty state. All of this works offline.
  OS Leisure uses grid north; Web Mercator layers use true north. Switching
  projections preserves geographical centre and approximate ground scale, not
  incompatible numerical zoom levels. The route has a dark outline for contrast.
  The map shows the PDF’s ten race locations alongside 16 food stops. Food
  stops also appear on the Now and Navigate elevation profiles where their
  projected route distances fall within the displayed track. Food locations
  are based on [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
  or nearby route landmarks. Approximate locations are labelled. Detours show
  the straight-line distance from the course.
  Opening hours and availability may vary.
  The 142 Outdooractive route-planning points are not displayed. The original GPX
  and every route coordinate remain unchanged.
  CP1 is at GPX track point 845 (53.743419, -2.009339), the out-and-back
  turnaround, at 71.44959 km. CP1.5 is at track point 1549 (54.088058, -2.163723),
  the first point in its marked waypoint pair, at 132.20492 km. Marker positions,
  leg distances, elevation totals and ETAs use those exact GPX points rather than
  the older book grids. Popups identify their GPX provenance.
  Other map locations retain the book grid references. Byrness stays amber and
  provisional because the PDF supplies no grid and its village-area position
  is approximate; confirm it with race HQ.
  Nearby race locations are grouped into count badges to avoid overlapping touch targets.
  Activate a badge to zoom in or expand the points with guide lines; stored
  source coordinates are unchanged. Clustering uses locally bundled
  [Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster/tree/v1.5.3),
  with its licence in `vendor/markercluster/LICENSE`.
- **Checkpoints:** leg and total distances, ETA planning ranges, absolute UK
  cut-offs and an optional resettable checklist. No visits or actual stop durations
  are recorded. “Behind current progress” describes position, not proof of a visit.
  You must still register with race staff. Main CP stays are limited to six hours;
  monitoring stops to 30 minutes.
- **Weather:** forecasts at predicted +12/+24/+36-hour course positions, including
  planned rests. Downloaded forecasts retain their time, position and freshness
  labels. Changed plans require refreshing. Before January enters the forecast
  horizon, use the explicitly labelled **live preview**, not fictitious race-date
  forecasts. Refresh shares three predicted course coordinates with Open-Meteo,
  not your mapping key.
- **More:** plan, day/night display, mapping, offline storage, source notes,
  simulation, export and validated backup restore.

All race times use **Europe/London**. Date-entry fields are explicitly January
UK winter time (GMT), regardless of the phone's timezone.

### App updates

**More → App updates** shows the installed version. **Check for updates**
downloads a new release when available. It takes effect after all app tabs
close. **Force update** checks and applies a ready release immediately,
reloading open app tabs and ending any active simulations.

### ETA assumptions

Moving hours = `(km / speed + ascent metres / climb rate + descent metres / 6000)
× fatigue multiplier`. Remaining planned rests at intermediate checkpoints are
added, but not the destination's rest. Stops behind current progress are excluded.
Actual waiting time is not measured or subtracted: a nearby station's full planned
allowance remains until progress passes its 250 m buffer. Set planned allowances
to zero before the race if you want moving-time-only estimates.

Ranges use −15% / +30% of moving time. They are **not statistical confidence
intervals** or a validated prediction model. Snow, bogs, darkness, navigation
mistakes, injury and changing fatigue can dominate these assumptions. Actual
measured speed is not silently fitted into your plan.

Existing saved progress and version 1 backups still load. Retired visit fields
are discarded without changing position, settings or checklist, and are not
included in new exports.

### On-demand map caching

There are no area downloads. The standard OSM layer uses normal browser HTTP
caching only; it is **never** added to the app's persistent tile cache.

OS/custom persistent storage is **off by default** and needs your explicit
confirmation that the provider permits it. Only visited, CORS-readable image
tiles matching the configured provider are eligible. Provider `no-store`,
`no-cache`, `private`, and `max-age=0` directives are respected. Expiry is the
shorter of provider max-age and seven days, capped at 400 tiles. Disabling caching
clears the app's saved tiles. Browser storage eviction remains possible.

A consumer OS Maps subscription does not establish an API/offline tile licence.
Keys in a static browser app are visible to the device user and tile provider;
never supply a secret server-side credential. Backups exclude map keys.

Outdooractive's [official API guidelines](https://developers.outdooractive.com/Overview/Guidelines.html)
require a separate purchased API licence and configured integration. An OS key
or Outdooractive-authored GPX does not grant map access. No undocumented
Outdooractive tile endpoint, example credential, remote SDK or tracking code is
included. The custom HTTPS XYZ option can be used if your own mapping agreement
supplies a compatible, authorised endpoint and required attribution.

## Sources and limitations

- `t327542071_27winterfullspine.gpx`: 4,628 points, exported 9 December 2026.
  The track includes the new CP1, the Bellingham diversion and the diversion
  just before Byrness. All
  navigation follows these original coordinates.
- Horizontal GPX distance is about **420.2 km / 261.1 miles**, not the race book's
  advertised 268 miles. No scaling is applied.
- Checkpoint rules come from page 3 of the supplied race book. CP1 has explicit
  20-hour arrival / 22-hour departure limits. Other entries say only “cut-off”;
  their arrival/departure meaning must be confirmed. Dufton has no published
  cut-off in that table. No missing rule is invented.
- CP1 and CP1.5 use the GPX source points identified above, with their cumulative
  distances read directly from the track. Those anchors must still exist when
  rebuilding; a missing anchor or unmarked CP1.5 point stops generation rather
  than silently falling back to an old book position. The original book grids
  are retained only as superseded provenance.
  Other course positions are nearest-track projections from 100 m book grid
  squares (Helmert OSGB36 → WGS84 conversion), not surveyed building entrances.
  Byrness uses an approximate village-area position because no grid is supplied.
- Elevation is supplied GPX elevation, with a 3 m deadband for cumulative ascent.
- [Leaflet 1.9.4 reference](https://leafletjs.com/reference-1.9.4.html),
  [OS Maps API](https://docs.os.uk/os-apis/accessing-os-apis/os-maps-api),
  [Open-Meteo forecast API](https://open-meteo.com/en/docs).
  Leaflet's licence is included in `vendor/leaflet/LICENSE`. Open-Meteo weather
  requires its displayed CC BY 4.0 attribution.
- BNG uses locally bundled [Proj4Leaflet](https://kartena.github.io/Proj4Leaflet/)
  and Proj4, with licences in `vendor/projection/`. Its origin/resolutions follow
  [OS WMTS capabilities](https://docs.os.uk/os-apis/accessing-os-apis/os-maps-api/technical-specification/wmts.md);
  raster zoom limits follow [OS layers and styles](https://docs.os.uk/os-apis/accessing-os-apis/os-maps-api/layers-and-styles.md).
  The local OS logo comes from the official
  [OS API branding download](https://osdatahub.os.uk/brandResources/os-maps-logo-maps.zip)
  and is displayed only on OS layers.

**Not a safety tracker or a replacement for required navigation equipment.**
It sends no tracking messages to race HQ, has no turn-by-turn instructions,
cannot guarantee offline map coverage, and cannot authorise continuing after a
cut-off. Mobile browsers may suspend GPS when backgrounded or the screen locks.
Keep independent navigation, power and official emergency procedures available.

## Verify

```sh
npm run lint
npm test
npm run test:browser
# or all checks:
npm run check
```

Browser tests use an isolated installed Google Chrome, never your daily profile.
If Chrome is unavailable, install Playwright Chromium and remove `channel:
'chrome'` from the test configuration. Unit tests use Node's built-in runner.
Browser scenarios cover real/simulated progress, checkpoint rests, missed
cut-offs, finish, GPS quality/permission failures, offline reload, weather
outages, backup validation, responsive layouts and automated axe AA checks.
Automated accessibility checks do not replace a real VoiceOver/iPhone field
test; no screen-reader or real-race safety certification is claimed.

To replace the route, retain the GPX filename or update `scripts/build-data.mjs`
and `sw.js`; verify checkpoint associations, regenerate with `npm run setup`,
and repeat the checks. Increment the service-worker `VERSION` whenever deploying
changed app/data assets. Updates wait for existing app tabs to close instead of
forcing a new version into an active race.

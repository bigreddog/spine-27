# Spine / 27 - Product requirements and design

**Status:** Implemented baseline, reviewed 8 December 2026.

This document records the current product, its design decisions and the constraints
another agent must preserve when extending it. It is not a proposal for a rewrite.
Use [README.md](README.md) for running, preparation and deployment instructions;
use the source and tests to confirm implementation details before changing them.

## 1. Purpose and user

Provide a personal race companion for the 2027 Winter Spine, from Edale to Kirk
Yetholm. The primary user is a runner who may be exhausted, sleep-deprived, wearing
gloves, low on battery and without reliable mobile coverage.

The app must answer quickly:

- Where am I on the supplied course?
- How far and how much climbing remain to the next aid/control point?
- What is my estimated arrival and the published cut-off?
- What terrain and weather lie ahead?

Success means useful, readable guidance with minimal interaction, not maximum
feature density. Normal race progress must not require data entry at each stop.

### Non-negotiable product constraints

1. Static HTML, CSS and JavaScript; no production backend, account or framework
   build step. Development dependencies must not become hosting requirements.
2. Read-mostly race operation. **Do not reintroduce visit logging, arrival/departure
   confirmations or mandatory app check-ins.** These were explicitly removed.
3. Keep the GPX course authoritative. Never alter it to fit advertised mileage,
   an older PDF grid reference or a preferred map appearance.
4. Show the ten official race locations below and the seven requested food stops.
   Omit route-planning flags.
5. Make uncertainty, stale GPS, missing weather and offline limitations explicit.
   Never invent a forecast, confirm an unobserved visit or silently change maps.
6. Preserve offline core functionality, high-contrast day/night views, accessible
   controls and large touch targets. Fullscreen means **the Leaflet map only**.
7. This is supplementary navigation, not a safety tracker or race-official system.
   It cannot contact race HQ, trigger a tracker SOS or authorise missing a cut-off.

## 2. User experience

| Screen | Job and current behavior |
| --- | --- |
| **Now** | Prioritise the next checkpoint: remaining distance/ascent, moving time, ETA, cut-off buffer and elevation. The main action opens navigation. GPS or optional manual course distance drives progress. |
| **Navigate** | GPX route, covered section, race locations, accuracy/position display, zoom-aware distance labels and a visible-track elevation strip. Includes map-only fullscreen and current-location toggles inside Leaflet. |
| **Checkpoints** | Show legs, cumulative distances, estimated arrival ranges and absolute UK cut-offs. Points behind the runner are labelled by progress, not claimed as visited. The checklist is optional and independently resettable. |
| **Weather** | On explicit refresh, fetch forecasts at predicted +12/+24/+36-hour course positions. Distinguish race-clock forecasts from today's live preview. Preserve download time, valid time and freshness. |
| **More** | Configure pace/rest/units/start and map provider, rehearse in isolated simulation, manage offline storage/backups and review source uncertainties. |

Navigation uses hash routes (`#now`, `#navigate`, `#checkpoints`, `#weather`,
`#more`), so no server-side route handling is required.

### Progress, not visit records

The next checkpoint changes automatically after course progress passes it by
250 m, providing a position-noise buffer. Reaching the GPX end completes the
displayed course without a finish-record action. This does not certify an official
finish or staff check-in. Published six-hour main-CP and 30-minute monitoring-point
stay limits remain guidance; actual stops are not timed.

Manual position updates stop GPS to avoid immediately overwriting the correction.
Large unexpected GPS relocations require a course-distance confirmation, not a
checkpoint visit confirmation.

## 3. Race data and precedence

### Source files

- `t327542071_27winterfullspine.gpx`: 4,628 track points, exported 9 December 2026.
  Its track description records the new CP1, the Bellingham diversion and
  the diversion just before Byrness.
- `winterspine27_racepack_v44-pdf.pdf`: race-book rules and ten-site list; route
  table on page 3. The booklet identifies itself as v1, updated 22 January 2026.
- `data/race.json`: generated app data, not a hand-maintained alternative source.

Horizontal GPX length is approximately **420.2 km / 261.1 miles**, rather than the
advertised 268 miles. Keep the original coordinates and unscaled course distance.
The app computes cumulative ascent/descent with a 3 m elevation deadband.

### Selected race locations and stable IDs

| ID | Number | Location | Type | Published elapsed cut-off |
| --- | --- | --- | --- | --- |
| `start` | S | Edale | Start | Race start |
| `hebden` | 1 | Hebden Hey, using the updated GPX CP1 position | Main CP | Arrive 20 h; leave 22 h |
| `malham` | 1.5 | Malham Tarn | Monitoring/control | 48 h |
| `hawes` | 2 | Hawes YHA | Main CP | 60 h |
| `langdon` | 3 | Langdon Beck YHA, book's Middleton-in-Teesdale entry | Main CP | 84 h |
| `dufton` | 3.5 | Dufton Village Hall | Monitoring/control | Not supplied |
| `alston` | 4 | Alston YHA | Main CP | 110 h |
| `bellingham` | 5 | Brown Rigg Lodges, Bellingham | Main CP | 130 h |
| `byrness` | 5.5 | Byrness Village Hall | Monitoring/control | 140 h |
| `finish` | F | Border Hotel, Kirk Yetholm | Finish | 156 h |

Preserve IDs: settings corrections and backups reference them. Other than CP1's
explicit arrival/departure distinction, the PDF says only "cut-off"; do not invent
an arrival-versus-departure interpretation or a missing Dufton deadline.

The default start is **10 January 2027 at 08:00 GMT**. Display times use
`Europe/London`. Date-entry fields explicitly represent January UK winter time,
independent of device timezone. The PDF's registration text incorrectly says 2026;
keep that discrepancy documented.

### Critical GPX location corrections

These are intentional corrections identified from the GPX, not guesses from PDF
distances. Display names remain compatible with the race-book list.

| Location | Exact GPX coordinate | Zero-based track index | Approximate course km |
| --- | --- | --- | --- |
| CP1 | `53.743419, -2.009339` | 844, displayed as point 845 | 71.44959 |
| CP1.5 | `54.088058, -2.163723` | 1548, displayed as point 1549 | 132.20492 |

CP1 is the out-and-back spur turnaround. CP1.5 is the first point in its nearby
marked waypoint pair, about 2.02 km before the old book-grid projection.
Both **map pins and planning distances** use these exact track points. Previous
book grids are retained only as superseded provenance. The generator fails if
an anchor disappears or CP1.5 ceases to be marked; it must not silently revert.

Other sites use converted 100 m book grid references. Byrness has no supplied
grid, so its village-area location remains explicitly provisional.

The GPX contains 142 Outdooractive-marked track points (`waypointFlagComb`, with
134 also using namespaced `locType=inputWayPoint`), despite having no standalone
`wpt` elements. The parser recognises this encoding, but **do not put all 142 back
on the race map**. Route-shaping points are not aid stations.

## 4. Architecture and responsibilities

| File/module | Responsibility |
| --- | --- |
| `index.html`, `styles.css`, `manifest.webmanifest`, `icons/` | Semantic screen structure, responsive/theme styles and installable app assets. |
| `js/app.js` | Orchestration: screen changes, GPS lifecycle, plan changes, isolated simulation, backup UI and offline readiness. |
| `js/core.js` | Pure distance/elevation interpolation, route matching, ETA/rest prediction, next-checkpoint and GPS-quality logic. Keep DOM and network calls out. |
| `js/store.js` | Initial race state, input/backup validation, checkpoint-distance overrides and storage helpers. |
| `js/map.js` | Leaflet map, projection changes, GPX/progress layers, selected race markers, distance overlays and viewport profile refreshes. |
| `js/map-controls.js` | In-map fullscreen/location controls, native/window fullscreen behavior, focus/inert restoration and mirrored GPS status. |
| `js/map-layers.js` | Provider metadata, British National Grid definition, scale conversion and bounded OS access probes. |
| `js/map-overlays.js` | Pure projected-viewport clipping, zoom-dependent distance intervals and collision-aware label placement. |
| `js/views.js` | Screen rendering and the shared SVG elevation renderer used by Now and Navigate. |
| `js/weather.js` | Course forecast targets, Open-Meteo requests, response/snapshot validation, descriptions and freshness. |
| `sw.js` | Versioned offline core, permitted visited-tile cache and acknowledged per-client tile policies. |
| `scripts/gpx.mjs` | XML parsing, coordinate validation and Outdooractive waypoint-extension recognition. Reject DTDs. |
| `scripts/build-data.mjs` | Generate race data from GPX plus race-book definitions and explicit GPX corrections. |
| `scripts/prepare.mjs`, `scripts/make-icons.mjs` | Reproduce local vendor bundles and app icons. Do not hand-edit third-party bundles. |
| `scripts/serve.mjs` | Local static development server, not a production application backend. |

Native ES modules and standard browser APIs are deliberate: deployment is copying
static assets, including under a subdirectory. Leaflet, projection and clustering
scripts are bundled locally so a CDN outage cannot break offline navigation.

## 5. Core algorithms and interaction rules

### Position and GPS

- Course distance is cumulative Haversine distance between GPX vertices.
- Project fixes onto the track using previous progress to disambiguate nearby
  passes. An out-and-back must not cause an unexplained jump to the wrong leg.
- Hold progress for accuracy worse than 100 m, age over 90 seconds, or timestamps
  more than ten seconds in the future.
- Off-route tolerance is `max(100 m, 2 × accuracy)`; ambiguous matches also hold
  progress. Unexpected movement exceeding `0.3 km + 20 km/h × time since the
  accepted fix` requires manual confirmation.
- Starting location from the in-map control enables following. Stopping it stops
  GPS/follow but preserves course progress. Dragging the map disables follow,
  not the underlying GPS watch. Simulation never requests real GPS.
- Permission failures, recovery/staleness and relocation warnings must remain
  visible inside fullscreen, not only in a page banner behind the map.

### ETA and forecast-position model

```text
moving hours =
  (distance km / flat speed
   + ascent metres / climb rate
   + descent metres / 6000)
  × terrain/fatigue multiplier
```

Add planned rests at intermediate checkpoints, not the destination. Exclude
stops behind current progress. Actual elapsed rest is not measured or deducted;
the full allowance remains near a station until progress passes its 250 m buffer.
Defaults are 4 km/h, 600 m/hour ascent, factor 1.15, 90 minutes per main CP and
10 minutes per monitoring point. These are editable assumptions and can project
a late CP1 arrival; they are not a personalised or validated performance model.

Planning ranges use -15% / +30% of moving time, not statistical confidence limits.
The simulator advances from a stable projection origin so repeated one-hour steps
consume a planned stop once instead of remaining stuck at it.

### Map distance and elevation overlays

Distance ticks are cumulative from Edale, not reset at the viewport edge or CPs.
Spacing uses useful 1/2/5-style steps in the selected distance units, including
5 km at normal scales. Declutter captions around other labels, station icons and
controls; guide lines may offset a caption, **not the source coordinate**.

The Navigate profile represents the actual map viewport, in its current
projection. Clip segments in projected pixel space using Liang-Barsky clipping;
filtering only GPX vertices misses segments crossing the view with both ends
outside. Interpolate clipped endpoints, retain disjoint visible sections, and
leave gaps for off-screen terrain. Never join everything between minimum and
maximum visible course km into a false continuous profile.

Coalesce pan/zoom/resize refreshes with animation frames. Fullscreen targets
`#map`, not `.map-shell`, the elevation strip or the document. Use native element
fullscreen where available; the labelled fixed-position fallback must restore
background inertness, focus, scroll and Leaflet sizing when it exits.

## 6. Mapping, weather and offline boundaries

### Providers and licensing

OS Outdoor/Light/Road use EPSG:3857; Leisure uses EPSG:27700. Preserve geographical
centre and approximate ground resolution when switching, not the numerical zoom
value: BNG uses different zoom indices. Leisure's detailed Landranger/Explorer
tiles and high-zoom premium data require the appropriate OS API entitlement.

A consumer OS Maps subscription, an OS key accepted for one layer, or an
Outdooractive GPX does not grant every map/API/offline licence. Outdooractive
requires its own authorised integration. Do not scrape undocumented tile
endpoints, embed example credentials or silently substitute another layer.
Some OS denial responses omit CORS headers: explain unreadable access failures
without inventing an HTTP status that browser JavaScript cannot observe.

### Weather

Explicit refresh sends three predicted course coordinates to Open-Meteo. Request
hourly forecasts for +12/+24/+36 hours, including distance, elevation and planned
rest effects in the position prediction. Race-clock targets outside the live
forecast horizon are unavailable; today's preview must be visibly labelled.
Never fabricate January weather or convert missing/null readings into zero.

Saved forecasts become stale after three hours and expired after twelve. Keep
their original fetch/valid times; changed positions/times require a refresh.
Show matching saved data after a failed refresh with its original freshness.
Forecasts are models, not summit observations; retain the mountain-weather caveat
and Open-Meteo attribution.

### Offline and service-worker behavior

The offline core includes app modules, local Leaflet/projection/clustering assets,
generated race data, original GPX, race book and icons. Wait for successful core
installation before claiming offline readiness. HTTPS is required in production;
localhost works for development, `file://` does not.

Persistent map caching is separate and off by default:

- Never put standard OSM tiles into the app's persistent tile cache.
- OS/custom caching requires explicit provider-permission confirmation.
- Save only visited, CORS-readable image tiles matching the configured template.
- Respect `no-store`, `no-cache`, `private`, `max-age=0` and shorter provider TTLs.
- Cap the cache at 400 tiles and seven days, evicting old entries.
- Acknowledge and persist per-client tile policies before image requests so
  worker termination/restart does not lose permitted offline access.
- Clear cached tiles when permission is disabled. Browser storage eviction is
  still possible; durable-storage requests and installation are not guarantees.

**Every changed runtime/data deployment must bump `VERSION` in `sw.js`.** Add new
runtime files to `corePaths`; changing the version alone cannot cache an omitted
module. More displays the active worker’s release version. A downloaded update
waits for existing app tabs to close. The user can choose Force update to activate
a fully downloaded release and reload open app tabs. PRD/development/test files
need not be added to the offline core.

## 7. Data, persistence and security contracts

Generated race data contains original track coordinates in `points`, ten
`checkpoints` for planning, ten selected `waypoints` for display and seven `foodStops`. Food stops
carry their location source, projected GPX distance and GPX elevation. They appear
in the Next food stop line on Now, as distinct map pins and in both elevation
profiles when the associated course distance is visible. Checkpoint logic and
cut-offs use the ten race locations. A source
GPX index is zero-based; popup point numbers are one-based. Updating a location
must keep its marker, distance, elevation/ETA association and source label aligned.
Manual checkpoint corrections currently override **course km only**, not pin
coordinates, and must preserve station order.

Persistent race state is:

```text
{ km, start, settings, checks, corrections, positionSource }
settings = { speed, climbRate, fatigue, rest, monitorRest, units }
backup = { version: 1, race, ...export metadata }
```

Storage keys are `spine27-race-v1`, `spine27-map-v1` and `spine27-weather-v1`.
Version 1 backups remain accepted. Retired `logs` fields are stripped; they must
not pin checkpoint selection or reappear in exports. Preserve legitimate progress,
settings and checklist when migrating. Simulation is disposable, in memory and
separate from real state; reload exits it.

OS browser keys/provider configuration stay on the device and are excluded from
race backups. A static app cannot hide a browser key; use provider domain
restrictions, never a secret server credential. Do not commit keys, tokens,
browser state, exported personal backups, `node_modules` or test traces.
Render source/provider strings as text, validate restored data, and surface
storage failures rather than pretending a save succeeded.

## 8. Extension and verification workflow for another agent

1. Read this document, README and the relevant implementation/tests. Check the
   latest owner instruction before reviving a removed feature or data source.
2. Add a focused failing test for a behavior change. Keep geometry, ETA and state
   logic pure/testable rather than coupling it to Leaflet or global DOM state.
3. Make the smallest complete change. Preserve ten-site IDs, GPX authority,
   no-check-in operation and clear error/uncertainty states.
4. Regenerate data/assets when their sources change. Check exact GPX associations;
   never silently choose the nearest point after an anchor disappears.
5. Update these design notes/README and the offline version/file list as needed.
6. Run the commands below; inspect the actual browser and report any field-test
   limitation honestly. Automated axe checks are not a screen-reader or race-safety
   certification.
7. Before publishing, verify a clean diff, public dependency portability and
   absence of credentials/local artifacts. Keep bundled licences/attribution.

```sh
npm ci --ignore-scripts
npm run setup
npm run dev                 # http://127.0.0.1:4173
npm run lint
npm test                   # Node built-in runner
npm run test:browser        # Isolated installed Google Chrome
npm run check              # Lint + unit/integration + browser tests
npm audit
```

Production needs no build: deploy the static file set listed in README.
`.npmrc` selects public npm. The lockfile pins package versions/integrities;
do not replace it with corporate/private-registry download URLs.

Changes to navigation must exercise GPS off/on/denied/poor/stale conditions,
manual progress and finish, CP1's out-and-back, both map projections, viewport
profile gaps/empty states, fullscreen enter/exit/fallback, offline reload and
worker restart. Check responsive layouts at 320/768/1024/1440 px, zoomed/forced
colors, keyboard focus and both themes. The initial publication baseline passed
42 unit/integration and 43 browser tests after a clean dependency install.

## 9. Explicit non-goals

No accounts/cloud sync, visit logging, race-HQ tracking, automatic emergency
contact, turn-by-turn instructions, guaranteed background GPS, guaranteed full-route
offline maps, automatic licence acquisition or claim of official race approval.
Any future change to these boundaries requires a new owner decision and an
explicit migration/safety/privacy design, not an incidental implementation detail.

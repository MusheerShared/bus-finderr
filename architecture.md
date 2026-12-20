# Mangaluru Bus Finder — Architecture

A web app that answers one question: **"I'm here, I want to go there — which bus do I take, where do I board, where do I get off, and do I need to change?"**

The user types (or taps on the map) a start and a destination. The app finds nearby bus stops for both, searches the bus network for direct and one-transfer journeys, and shows the result as a Google-Maps-style trip: a ranked list of options, step-by-step directions, and a map with the route drawn on it.

> **Scope note.** This document was written from the files in the project: `routes.json`, the two build scripts, `eta.ts`, the React components, and the new `itinerary.ts`, `geocode.ts` and `audit-stops.mjs`. The search library `src/lib/busRouteSearch` and the generated `stops.json` / `hex_index.json` were **not** available when this was written. Where the document describes them, it describes the *contract the UI relies on* (inferred from how they are called), and marks it as such.

---

## 1. System at a glance

```
┌─────────────────────────────── BUILD TIME (Node scripts) ───────────────────────────────┐
│                                                                                          │
│  routes.json ──► build-hex-stops.mjs ──► stops.json  (name → lat, lng, hexId, routes)    │
│  (hand-curated)      │   ▲                 hex_index.json (hexId → [stop names])         │
│                      │   └─ stop_overrides.json (manual fixes, always win)               │
│                      └──── geo_cache.json (remembers successful lookups)                 │
│                                                                                          │
│  stops.json ──► build-hex-map.mjs ──► standalone Leaflet HTML (debug view of H3 coverage)│
│  routes.json + stops.json ──► audit-stops.mjs ──► console report of suspicious stops     │
└──────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────── RUNTIME (Next.js, browser) ─────────────────────────────┐
│                                                                                          │
│   BusFinder.tsx  (page, state, orchestration)                                            │
│     ├─ PlaceInput ×2 ── geocode.ts ──► Nominatim / Google Geocoding API                  │
│     ├─ busRouteSearch (setBusData + searchMangaluruBuses)  ◄── routes/stops/hex JSON     │
│     ├─ itinerary.ts  (search result ──► walk/bus legs, time estimate, spike filter)      │
│     ├─ Result cards + Steps (UI)                                                         │
│     └─ MangaluruHexMap ─► (next/dynamic, no SSR) ─► MangaluruHexMapInner                 │
│            Leaflet + OpenStreetMap tiles, pins, route lines, city highlight              │
│            └─ snapToRoad() ──► OSRM public server (road geometry)                        │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

Key design choice: **there is no backend**. All bus data is static JSON bundled into the client, the search runs in the browser, and the only network calls are to third-party map/geocoding services. This keeps hosting trivial (static/Next.js) and makes the data fully under your control, which matters because Mangaluru's city and private buses are not available in Google's transit data.

---

## 2. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Framework | Next.js (App Router, `"use client"` components) + React + TypeScript | Familiar, easy deploy, client-side search needs no server |
| Styling | Tailwind CSS utility classes | Fast iteration, no CSS files |
| Map | Leaflet + `react-leaflet` | Free, no API key, works with OSM tiles |
| Base map tiles | OpenStreetMap standard tiles | Free for light use (see limits in §11) |
| Spatial index | [H3](https://h3geo.org) via `h3-js`, **resolution 8** | Fast "which stops are near this point" without scanning every stop |
| Geocoding (runtime) | OpenRouteService Pelias via `/api/nav/geocode` first, then Nominatim / Google | Turn "town hall mangalore" into coordinates |
| Road geometry | OpenRouteService `driving-car` via `/api/nav/drive` (fallback: straight lines) | Draw bus lines along real roads |
| Data build | Plain Node `.mjs` scripts | No build framework needed; run when data changes |

---

## 3. Repository layout

Paths for the components are inferred from the imports (`../../../routes.json` means the JSON lives three levels above the component folder, i.e. the project root).

```
project-root/
├── routes.json               # SOURCE OF TRUTH: 92 routes → ordered stop names
├── stops.json                # GENERATED: 166 unique stops with coordinates + hex id
├── hex_index.json            # GENERATED: H3 cell → stop names inside/near it
├── stop_overrides.json       # MANUAL: corrected coordinates (optional)
├── geo_cache.json            # GENERATED: cache of geocoder answers (optional)
├── build-hex-stops.mjs       # builds stops.json + hex_index.json
├── build-hex-map.mjs         # builds a standalone debug HTML map of hex coverage
├── audit-stops.mjs           # finds stops with suspicious coordinates
├── eta.ts                    # richer ETA model (currently NOT wired into the UI)
├── src/lib/busRouteSearch.*  # search engine (not reviewed here)
└── <app folder>/…/
    ├── BusFinder.tsx            # page: inputs, results list, orchestration
    ├── itinerary.ts             # builds walk/bus legs and time estimates
    ├── geocode.ts               # free-text place → coordinates
    ├── MangaluruHexMap.tsx      # client-only wrapper (next/dynamic, ssr:false)
    └── MangaluruHexMapInner.tsx # the Leaflet map itself
```

---

## 4. Data layer

### 4.1 `routes.json` — the source of truth

A JSON array. Each entry is a bus route number and its **ordered list of stop names**:

```json
{ "routeNo": "13D", "stops": ["State Bank", "K.S. Rao Road", "Lalbagh", "Ladyhill", "Kuloor",
  "Kudremukh Housing Colony", "Hudco Colony", "Govt. Womens Polytechnic", "Govt. Quarters",
  "Kavoor", "Bondel", "Padangady", "Pacchanady Beggari Colony"] }
```

Current size: **92 routes, 166 unique stop names**. A stop is identified **only by its name string**, so the same physical stop must be spelled identically on every route that uses it. Two spellings = two different stops to the app (and it breaks transfers, because transfers happen at a shared stop name).

The list is stored in one direction only. The search treats routes as usable in both directions (for example, bus 13D was returned boarding at *Hudco Colony* and getting off at *State Bank*, which is the reverse of the stored order).

### 4.2 `stops.json` — generated stop database

Keyed by stop name. The shape the code relies on (seen in `BusFinder.tsx`, `eta.ts`, the map):

```ts
type StopEntry = {
  name: string;
  lat: number | null;     // null if no geocoder could place it
  lng: number | null;
  hexId: string | null;   // H3 cell (resolution 8) containing the stop
  routes: string[];       // route numbers that serve this stop
};
```

### 4.3 `hex_index.json` — spatial lookup

`Record<hexId, string[]>`: for each H3 cell, the names of stops "in that zone". Per `build-hex-map.mjs`, **a stop covers its own hexagon plus the six neighbours** (`gridDisk(own, 1)` = 7 cells). This means a point only needs to land in the same or an adjacent cell to "see" a stop.

### 4.4 The H3 idea (why hexagons)

H3 divides the Earth into hexagonal cells at several resolutions. At **resolution 8** a cell has an edge of about **461 m** (about 0.74 km² area).

```
        ⬡ ⬡ ⬡
       ⬡ ⬢ ⬡      ⬢ = the cell that contains the stop
        ⬡ ⬡ ⬡      ⬡ = its 6 neighbours (also marked as covered)
```

Finding stops near a point is then:
1. Convert the point to its cell id: `latLngToCell(lat, lng, 8)`.
2. Look up that cell (and optionally widening rings with `gridDisk`) in `hex_index.json`.
3. Rank the few candidates by real distance.

That avoids computing the distance to all 166 stops for every search, and it scales if the network grows.

Hexagons are used instead of squares because all six neighbours are equally close (no "diagonal" problem), which makes "within one ring" a fair radius.

### 4.5 Build pipeline: `build-hex-stops.mjs`

Run from the project root: `node build-hex-stops.mjs` (add `--refresh` to ignore the cache and look everything up again).

**Inputs:** `routes.json`, optional `stop_overrides.json`, optional `geo_cache.json`.
**Outputs:** `stops.json`, `hex_index.json`, and an updated `geo_cache.json`.

For every unique stop name it resolves coordinates using this order (first hit wins):

```
1. stop_overrides.json   ← manual, trusted, always wins (must be inside BOUNDS)
2. geo_cache.json        ← previous successful lookup (skipped with --refresh)
3. Google Geocoding API  ← only if an API key is configured
4. Nominatim (OSM)
5. Photon (OSM)
6. Google Maps web lookup (keyless last resort)
```

Safeguards built into the script:
- **Throttling:** at least 1100 ms between calls to the same provider (public geocoders ask for ≤ 1 request/second).
- **Retries:** up to 4 attempts with exponential backoff (1 s, 2 s, 4 s, capped at 8 s); 4xx errors other than 429 are not retried; 15 s timeout per request.
- **Checkpointing:** `geo_cache.json` is written after every stop, so a network failure never loses earlier progress.
- **Bounds check:** results must fall inside `lat 12.75–13.10, lng 74.75–75.05`. This rejects results in other cities but **cannot** reject a wrong place inside the box (for example a stop matched to Surathkal instead of Kuloor). That is the main data-quality risk; see §4.7.
- Each stop gets `hexId = latLngToCell(lat, lng, 8)`, and `hex_index.json` is built from the 7-cell coverage of every stop.

### 4.6 `build-hex-map.mjs` — debugging view

Generates a standalone HTML file (Leaflet loaded from a CDN, data embedded inline) that draws every hexagon covering the Mangaluru bounding box (`lat 12.70–13.15, lng 74.70–75.10`) and highlights covered cells and stop locations. It is a **developer tool** for checking coverage; the production UI no longer draws hexagons because they confused users.

### 4.7 `audit-stops.mjs` — data quality check

Because geocoders sometimes match the wrong "Colony" or "Cross", a single wrong stop makes a route look absurd on the map. The audit walks each route and flags any stop that is **more than 3 km from its nearest neighbour on that route** (or has no coordinates), then prints the stop name, coordinates and the routes it affects.

Fix workflow:

```
node audit-stops.mjs                      # 1. find suspects
# 2. look the stop up on Google Maps, copy lat/lng
# 3. add to stop_overrides.json:
#    { "Kuloor": { "lat": 12.93, "lng": 74.84, "source": "google-maps" } }
node build-hex-stops.mjs                  # 4. regenerate stops.json + hex_index.json
```

The runtime also defends itself: `itinerary.ts` hides such stops from the drawn line (see §6.4) and tells the user which stops were skipped.

---

## 5. Search engine (`src/lib/busRouteSearch`) — the UI contract

> Not reviewed in detail. The following is inferred from how `BusFinder.tsx` calls it.

**Initialisation.** Because the library must also run in the browser, data is *injected* instead of read from disk with `node:fs`:

```ts
setBusData({ routes, stops, hexIndex });   // called once at module load in BusFinder.tsx
```

**Search call:**

```ts
searchMangaluruBuses({
  currentLat, currentLng,                         // origin
  targetQueryOrCoords: { lat, lng },              // destination
  includeIndirect: true,                          // also look for one-transfer trips
}) → Promise<SearchMangaluruBusesResult>
```

**Result the UI uses:**

```ts
{
  status: "ok" | <other>,         // anything but "ok" carries a `message`
  message?: string,
  selectedStartStop: string,      // stop snapped to the origin
  selectedEndStop: string,        // stop snapped to the destination
  direct:   DirectRouteOption[],  // { busNumber, boardingStop, alightingStop, stopCount, stops[] }
  indirect: IndirectRouteOption[] // { leg1Bus, leg2Bus, transferStop, totalStopCount,
                                  //   leg1: { stops[] }, leg2: { stops[] } }
}
```

Assumptions the UI makes (and which must stay true):
- For a direct option, `stops` is the ordered list **from boarding to alighting**.
- For an indirect option, `leg1.stops` ends at the transfer stop and `leg2.stops` starts at it.

If either assumption changes, `itinerary.ts` is the only file that needs adjusting.

---

## 6. Frontend

### 6.1 Component tree

```
BusFinder (page)
├── Left panel (aside)
│   ├── PlaceInput  "From"   (+ "Use my current location" shortcut)
│   ├── PlaceInput  "To"
│   ├── "Find buses" button + error banner
│   └── Results
│       └── for each Itinerary:
│           ├── Summary   🚶4m › [13D] › [13C] › 🚶2m   + total time
│           └── Steps     (shown when the card is open)
└── MangaluruHexMap  ──(dynamic, ssr:false)──►  MangaluruHexMapInner (Leaflet)
```

### 6.2 Why the map is split into two files

`react-leaflet` touches `window` at import time, which crashes server-side rendering. `MangaluruHexMap.tsx` is a thin wrapper that loads `MangaluruHexMapInner.tsx` with `next/dynamic({ ssr: false })`, so Leaflet code only ever runs in the browser. While it loads, a grey placeholder fills the space.

### 6.3 State in `BusFinder`

| State | Meaning |
|---|---|
| `originText`, `destText` | What is typed in each box |
| `origin`, `dest` | The **committed** place: `{ label, coords: [lat, lng] }` |
| `gps` | Browser location, if granted |
| `itineraries` | `null` = not searched, `[]` = searched with no result, otherwise a ranked list |
| `selectedId` | Which result card is open (its legs are drawn on the map) |
| `loading`, `error` | Request state |

Text vs committed place is deliberate: typing does not clear the committed place, so the map doesn't flicker. When the user presses *Find buses*, `resolveText()` decides: if the text still equals the committed label, reuse it; otherwise treat it as new input.

### 6.4 Request flow

```
user types in "To"
   │
   ├─ immediately: stopMatches()  → local bus-stop suggestions (🚏)   [no network]
   └─ after 600 ms pause: searchPlaces() → geocoder suggestions (📍)  [network]

user picks a suggestion  (or taps the map, or presses Enter)
   │
   ▼
handleSearch / pickOrigin / pickDest
   │   resolveText(): "lat,lng" → exact stop name → geocoder first hit
   ▼
runSearch(from, to)
   │   searchMangaluruBuses(...)            ← stops near both points, direct + 1-transfer
   ▼
buildItineraries(...)                       ← itinerary.ts
   │   walk → bus (→ bus) → walk, time estimate, spike filter, ranking
   ▼
setItineraries(list); setSelectedId(list[0].id)
   ▼
map redraws the selected itinerary's legs
```

Picking a suggestion in either box triggers the search automatically when the other box is already filled. Tapping the map or dragging the red pin sets a new destination and re-runs the search.

### 6.5 `PlaceInput` (autocomplete box)

Used for both From and To. It merges three suggestion sources, in order:
1. **Extra items** passed by the parent (From box: "Use my current location").
2. **Local bus stops** — substring match on `stops.json` names, starting-with matches first, max 4. Instant, no network.
3. **Geocoder places** — debounced 600 ms, aborted if the user keeps typing (`AbortController`), only for ≥ 3 characters and only while the text differs from the committed label.

Keyboard support: ↑/↓ move, Enter picks, Esc closes. `onMouseDown` is prevented on options so the input doesn't lose focus before the click lands.

### 6.6 `itinerary.ts` — turning a search result into a trip

**Types.**

```ts
WalkLeg { kind:"walk"; fromLabel; toLabel; from; to; meters; mins }
BusLeg  { kind:"bus";  bus; board; alight; stops[]; points: {name, p}[]; dropped[]; mins }
Itinerary { id; legs: Leg[]; totalMins; transfers }
```

**Every itinerary has this shape:**

```
walk(origin → first boarding stop)
  → bus leg 1
  [→ bus leg 2]            (only for one-transfer trips; the transfer is at a shared stop)
  → walk(last alighting stop → destination)
```

**Time estimate (rough, deliberately simple):**

| Part | Rule |
|---|---|
| Walking | straight-line distance × **1.3** (street detour) ÷ **80 m/min** (min 1 min) |
| Riding | `(stops − 1) × 2.5` min, min 3 min |
| First wait | **6 min** flat |
| Each transfer wait | **8 min** flat |
| **Total** | walks + rides + waits |

Distances use `greatCircleDistance` from `h3-js`.

**Ranking:** fewest transfers first, then shortest total time.

**Spike filter (`removeSpikes`).** For each interior stop on a bus leg the code measures the *extra distance* the line travels by visiting it:
`detour = d(prev, stop) + d(stop, next) − d(prev, next)`.
If `detour > 3000 m` the stop is almost certainly mis-geocoded; it is left out of the drawn line (`points`), recorded in `dropped`, logged with `console.warn`, and shown to the user as an amber note. The first and last stop (board / get off) are always kept. The stop **remains** in the textual list of stops, so the directions stay correct even when the map data is bad.

### 6.7 `geocode.ts` — free-text places

```ts
searchPlaces(query, signal?) → Promise<{ label, sub, coords }[]>
```

- Normalises the query: fixes "manglore/mangalore" → "Mangaluru" and appends ", Mangaluru" if the city isn't mentioned.
- **No key set →** Nominatim, restricted with `viewbox` + `bounded=1` to roughly `lat 12.75–13.10, lng 74.70–75.05`, `countrycodes=in`, up to 6 results.
- **`NEXT_PUBLIC_GOOGLE_MAPS_KEY` set →** Google Geocoding API with the same bounds as a bias and `components=country:IN`. Better for shops and small landmarks.
- Queries shorter than 3 characters return nothing. Network errors return `[]`; an aborted request re-throws `AbortError` so callers can ignore it.

### 6.8 The map (`MangaluruHexMapInner.tsx`)

Layers, bottom to top:

1. **OSM tiles.**
2. **City highlight** — a dark semi-transparent "world with a hole" polygon dims everything outside Mangaluru; a blue outline marks the city. The boundary is fetched once from Nominatim (`polygon_geojson=1`) and cached; if the result is missing or district-sized (span ≥ 0.35°) a hand-drawn fallback outline is used. Both shapes are `interactive: false` so clicks pass through.
3. **Route lines** — per leg:
   - walking: grey dotted line;
   - bus: a white 9 px under-stroke plus a coloured 6 px line (colours rotate through blue, orange, green, purple per bus in the trip).
4. **Intermediate stops** — small white circles with a hover tooltip showing the stop name.
5. **Pins** — teardrop SVG markers (`L.divIcon`, so there are no broken-marker-image problems in Next.js):
   - bus-coloured pins at the boarding stop ("Board 13D") and get-off stop ("Get off"), with the full stop name in a click popup;
   - a red, **draggable** destination pin;
   - a blue pulsing dot for the start.
6. **Behaviour** — `FitToRoute` zooms to the route (or start+destination); `ClickToPick` turns a map click into a new destination.

**Road snapping.** Bus stops are only points, so a naive line would cut through buildings. `snapToRoad()` asks the OSRM public server for a driving route through the stop coordinates and draws the returned geometry. Straight lines are drawn immediately, then replaced when the OSRM answer arrives; answers are cached by coordinate string; any failure falls back to the straight line. (Note: it is *approximate* — the real bus may take a slightly different road.)

### 6.9 Result UI

- **Card summary:** total minutes, "Direct" / "N change", and a chip row such as `🚶 4m › [13D] › 🚶 2m`.
- **Steps (expanded card):** walk instruction with distance; "Wait at the stop → bus badge + boarding stop → N stops, about M min → *Show stops on the way* → Get off at X (— change buses here)"; final walk to the destination.
- Empty/error states give a next action (e.g. "drag the red pin closer to a main road").

---

## 7. `eta.ts` — the richer ETA model (not wired in yet)

`calculateDirectETA({ walkMetersToStop, startStop, endStop, routeStops, now })` is more detailed than the estimate in `itinerary.ts`:

- **Headway** from route density: ≥ 2 trunk stops (Pumpwell, Thokkottu, Surathkal, Kulshekar, Lalbagh) → 8 min; ≤ 12 stops → 18 min; otherwise 30 min.
- **Wait range:** 1 min best case to a full headway worst case.
- **Peak hours:** 08:30–10:30 and 17:00–19:30 → average speed 16 km/h, otherwise 22 km/h.
- **Ride time:** great-circle distance × 1.35 road factor ÷ speed + 0.5 min dwell per stop; falls back to 2.4–3.1 min/stop when coordinates are missing.
- Returns walk/wait/ride minutes, a total range, and clock arrival times (`en-IN`).

Integrating it means replacing the flat 6 min wait / 2.5 min per stop in `itinerary.ts` with a call to it for each bus leg, and showing a range ("25–40 min") instead of one number. Known limitations of the model itself: the trunk keyword list is hard-coded, headways are guesses (no timetable data), and `startStop.lat && …` treats a coordinate of `0` as missing (harmless here).

---

## 8. External services

| Service | Used for | Where | Key? | Practical limits / risks |
|---|---|---|---|---|
| OpenStreetMap tile server | Base map | map | No | Fair-use policy; heavy traffic must use a commercial tile provider |
| Nominatim | Place search, city boundary (runtime); stop geocoding (build) | `geocode.ts`, map, build script | No | ≤ 1 req/s, no bulk/autocomplete abuse, must be debounced; weaker on small shops |
| Google Geocoding API | Better place search (runtime); stop geocoding (build) | `geocode.ts`, build script | Yes (optional) | Billing-enabled key; browser key is public, so restrict it by HTTP referrer |
| OSRM demo server | Road-following lines | map | No | Demo only, no uptime guarantee; self-host or use OpenRouteService in production |
| Photon, Google Maps web | Fallback geocoders | build script only | No | Best-effort |

---

## 9. Configuration

| Setting | Where | Default |
|---|---|---|
| `NEXT_PUBLIC_GOOGLE_MAPS_KEY` | `.env.local` | unset → Nominatim is used |
| H3 resolution | `RESOLUTION = 8` in both build scripts and the map | 8 (~461 m edge) |
| Geocoder bounds | `BOUNDS` (build) and `BOX` (`geocode.ts`) | Mangaluru + suburbs |
| Walk speed / detour | `itinerary.ts` | 80 m/min, ×1.3 |
| Minutes per stop / waits | `itinerary.ts` | 2.5 / 6 first / 8 transfer |
| Spike threshold | `removeSpikes` in `itinerary.ts` | 3000 m |
| Audit threshold | `audit-stops.mjs` | 3 km |
| Debounce | `PlaceInput` | 600 ms |

---

## 10. Error handling and edge cases

| Situation | Behaviour |
|---|---|
| Location permission denied | Status text, From box stays editable; user can type any place or `lat,lng` |
| Place not found | Message suggesting a nearby landmark or dropping a pin |
| `status !== "ok"` from search | Library's `message` shown in a red banner |
| No itinerary found | "No bus route found…" with a hint to move the pin |
| Stop without coordinates | Skipped for drawing; itinerary dropped only if its **board or alight** stop has none |
| Mis-geocoded stop in the middle | Hidden from the line, flagged to the user, stays in the text list |
| OSRM / boundary fetch fails | Straight lines / fallback outline |
| Geocoder request superseded by typing | Aborted silently |
| Rapid pin dragging | Each drag end re-runs the search; the last result wins |

---

## 11. Known limitations

1. **Data accuracy is the ceiling.** Stop coordinates come from geocoders; a wrong match is invisible until someone looks at the map (use `audit-stops.mjs`).
2. **Static timetables don't exist.** Waiting time is a guess; there is no real-time vehicle location.
3. **Stop identity is by name.** Spelling variants break transfers; there is no stop ID.
4. **Routes are single sequences.** Loops, short-turns, different directions and variants (e.g. 13C vs 13D) must each be separate route entries.
5. **One transfer maximum.** Longer journeys won't be found.
6. **No fares, no walking-route precision.** Walking distance is straight-line × 1.3; OSRM's demo server only reliably serves driving geometry.
7. **Public services.** OSM tiles, Nominatim and OSRM are fine for development and light use, not for a public launch.
8. **Browser-exposed key.** `NEXT_PUBLIC_` variables ship to the client.

---

## 12. Hardening and roadmap (suggested order)

1. Run the audit, fix every s flagged stop, and add a CI step that fails if `audit-stops.mjs` reports anything.
2. Add stable stop IDs and a spell-check step that detects near-duplicate stop names across routes.
3. Replace the flat estimates with `eta.ts` and show time ranges.
4. Self-host OSRM (or use OpenRouteService) with a real **foot** profile for walking legs; use a proper tile provider.
5. Proxy geocoding through a small server route to hide keys, cache results, and rate-limit.
6. Add real timetables or crowd-sourced arrival times if available; show "next bus in N min".
7. Allow two transfers, and "leave at / arrive by" times.
8. Add unit tests for `itinerary.ts` (spike filter, ranking, leg assembly) and for the search library with a fixture subset of `routes.json`.
9. Accessibility pass: focus states on cards, `aria` labels on pins and the map region, a text-only route view for screen readers.

---

## 13. Runbook

**Add or change a route.** Edit `routes.json` (reuse existing stop spellings exactly), then `node build-hex-stops.mjs` (new stops are geocoded automatically, old ones come from `geo_cache.json`), then `node audit-stops.mjs`.

**Fix a wrongly placed stop.** Add it to `stop_overrides.json`, run `node build-hex-stops.mjs`.

**Force re-geocoding everything.** `node build-hex-stops.mjs --refresh` (slow: ~1.1 s per stop per provider; overrides still win).

**Inspect hex coverage.** `node build-hex-map.mjs` and open the generated HTML.

**Switch to Google geocoding in the UI.** Set `NEXT_PUBLIC_GOOGLE_MAPS_KEY` in `.env.local`, enable the Geocoding API, restrict the key to your domain, restart the dev server.

**Debug a weird route line.** Open the browser console and look for `Bus <n>: stop coordinates look wrong for [...]` warnings, then check the amber note on the result card and run the audit.

---

## 14. Database-backed architecture (current)

The source of truth is now PostgreSQL; the bundled JSON is an offline fallback.

### 14.1 ER diagram

```mermaid
erDiagram
    STOPS ||--o{ ROUTE_STOPS : "appears in"
    ROUTES ||--o{ ROUTE_STOPS : "ordered by seq"
    STOPS ||--o{ HEX_STOP_COVERAGE : "covered by"
    HEX_CELLS ||--o{ HEX_STOP_COVERAGE : "contains"
    SESSIONS ||--o{ SEARCH_EVENTS : "anonymous"
    SEARCH_EVENTS ||--o{ ITINERARY_EVENTS : "search"
    SESSIONS ||--o{ ITINERARY_EVENTS : "anonymous"
    SESSIONS ||--o{ CLIENT_EVENTS : "anonymous"
    SEARCH_EVENTS }o--o| STOPS : "nearest stop"
    STOPS ||--o{ HEX_STOP_COVERAGE : "coverage"

    STOPS { int id PK, text name UK, float lat, float lng, text hex_id }
    ROUTES { int id PK, text route_no UK, int peak_headway_min }
    ROUTE_STOPS { int route_id PK, int seq PK, int stop_id }
    HEX_CELLS { text hex_id PK, int resolution, float center_lat }
    HEX_STOP_COVERAGE { text hex_id PK, int stop_id PK, bool is_own }
    SEARCH_EVENTS { uuid id PK, uuid session_id, text dest_hex_id, text dest_label_norm }
    ITINERARY_EVENTS { uuid id PK, text array route_nos, int board_stop_id }
    PROPOSALS { uuid id PK, text type, text status, jsonb evidence }
```

### 14.2 Event flow

```
Browser (anonymous session cookie)
  → POST /api/events → sanitise (round coords, H3, normalise label)
  → search_events / itinerary_events / client_events
  → POST /api/admin/refresh-stats (or cron) → rollup tables
  → /api/admin/* dashboard endpoints → recharts + Leaflet
  → /api/admin/recent-searches → anonymous "User searches" table
```

The public search uses `GET /api/bus-data` with `setBusData()`; if it fails, the client falls back
to bundled JSON. `buildItineraries()` enriches results with `walkStartMeters` / `walkEndMeters`.

### 14.3 Privacy

- No precise coordinates, IP, name or device id are stored. Coordinates are rounded to 3 decimals
  and H3 res-8 cells are stored instead.
- `mb_session` is a random UUID cookie (`SameSite=Lax`, 30 days), optionally hashed with `ANALYTICS_SALT`.
- Do Not Track and a local opt-out disable collection; raw events are deleted after 12 months.

### 14.4 Roles

There are **no roles or login in this demo** — all `/api/admin/*` endpoints are open. The schema
includes `user_role (viewer|editor|admin)` on `users` for a future Auth.js setup.

### 14.5 Publishing workflow

1. Editors change stops/routes via `/api/admin/*`; each write inserts an `audit_log` row.
2. `POST /api/admin/publish?dryRun=true` previews the version bump.
3. `POST /api/admin/publish` increments `data_versions` and calls `revalidateTag("bus-data")`.
4. The browser refetches `/api/bus-data` and calls `setBusData()` with the new version.

### 14.6 Demo data

`bun run db:demo-events` inserts 3,000 synthetic searches over 30 days (`is_demo = true`, fixed
demo session ids), refreshes rollups, and is idempotent. `bun run db:demo-events:clear` deletes
the demo rows. The dashboard labels demo rows so they are never mistaken for real traffic.

### 14.7 Not yet implemented

- ORS is exposed through `/api/nav/*` but the UI still draws straight segments (OSRM-style fallback).
- Precompute scripts `build-route-geometry` and `build-stop-isochrones` are planned, not written.
- The admin heatmap shows cell centres; full H3 polygon rendering and the public isochrone toggle are pending.

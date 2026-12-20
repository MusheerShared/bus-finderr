# API reference

All handlers live under `src/app/api/**/route.ts`. Bodies are validated with Zod. Errors use
`{ "error": { "code": string, "message": string } }`.

There is no authentication in this demo: `/api/admin/*` endpoints are open.
Do not expose them publicly without adding auth. Public POSTs are rate limited.

## Public

| Endpoint | Method | Request | Response |
| --- | --- | --- | --- |
| `/api/bus-data` | GET | — | `{ version, routes, stops, hexIndex }` in the exact `setBusData` shape. `ETag: W/"mb-<version>"`, `Cache-Control: public, s-maxage=300, stale-while-revalidate=3600`. |
| `/api/events` | POST | `{ events: AnalyticsEvent[] }` (1–20) | `204`. Events are sanitised server-side. |
| `/api/health` | GET | — | `{ status, database, navigation }` |
| `/api/nav/walk` | POST | `{ from: [lat,lng], to: [lat,lng] }` | `{ path, meters, seconds, steps }` |
| `/api/nav/drive` | POST | `{ points: [[lat,lng], …] }` (2–200) | same route shape |
| `/api/nav/matrix` | POST | `{ sources, destinations }` | `{ distances, durations }` |
| `/api/nav/isochrone` | POST | `{ point, ranges? }` | `{ ranges, polygons }` |
| `/api/nav/geocode` | POST | `{ text, mode: "search" \| "autocomplete" }` | `Place[]` |
| `/api/nav/reverse` | POST | `{ point }` | `Place[]` |
| `/api/nav/health` | GET | — | ORS config/budget status |

### AnalyticsEvent shapes

- `search`: `{ type, originType, origin, dest, destType, destLabel, status, directCount, indirectCount, bestTotalMins?, bestWalkStartM?, bestWalkEndM?, latencyMs? }`
- `itinerary_view` / `itinerary_select`: `{ type, transfers, routeNos, boardStop, alightStop, transferStop?, totalMins?, walkStartM?, walkEndM? }`
- `client_event`: `{ type: "client_event", name, payload? }`

Coordinates are rounded to 3 decimals on the server; H3 res-8 cells are derived server-side.

## Admin analytics (no auth)

Common query params: `from`, `to` (ISO dates, default last 30 days), `hourFrom`, `hourTo`, `weekday`, `limit`.

| Endpoint | Response |
| --- | --- |
| `GET /api/admin/overview` | KPIs and searches-per-day series. |
| `GET /api/admin/recent-searches` | Anonymous recent searches (rounded coords + H3 cells), max 100. |
| `GET /api/admin/top-places` | `{ byLabel, byHex }` most searched destinations. |
| `GET /api/admin/top-routes` | `{ routes, byHour }` viewed/selected routes. |
| `GET /api/admin/od-flows` | `{ flows }` origin hex → destination hex with centres. |
| `GET /api/admin/heatmap?kind=origin\|destination\|unmet` | GeoJSON FeatureCollection of H3 cells with counts. |
| `GET /api/admin/unmet-demand` | Ranked cells with priority score and nearest stops. |
| `GET /api/admin/stops-usage` | Boardings, alightings and nearest searches per stop. |
| `GET /api/admin/route-load` | Views/selections per hour with headway gap flags. |
| `GET /api/admin/export?dataset=overview\|places\|routes\|od\|stops\|unmet` | CSV download. |

## Admin data management (no auth)

| Endpoint | Method | Notes |
| --- | --- | --- |
| `/api/admin/stops` | GET / POST | List/search; create stop. |
| `/api/admin/stops/[id]` | GET / PATCH / DELETE | Move/rename/deactivate. Delete needs `?force=true` when used by a route. |
| `/api/admin/stops/audit` | POST | Flags null coords or >3 km from a route neighbour. |
| `/api/admin/routes` | GET / POST | List/create routes and headways. |
| `/api/admin/routes/[id]` | GET / PATCH | Route details and headways. |
| `/api/admin/routes/[id]/stops` | PUT | Replace ordered stop list; validates existence and duplicates. |
| `/api/admin/proposals` | GET / POST | List/filter and create proposals. |
| `/api/admin/proposals/[id]` | PATCH | Status workflow; `applied` performs add/move stop changes. |
| `/api/admin/publish` | POST | `?dryRun=true` previews; otherwise increments `data_versions` and invalidates cache. |
| `/api/admin/audit-log` | GET | Filter by entity/action. |
| `POST /api/admin/refresh-stats` | POST | Refresh rollups. DELETE applies 12-month retention. |
| `GET /api/cron/refresh-stats` | GET | Cron endpoint; requires `x-cron-secret: $CRON_SECRET`. |

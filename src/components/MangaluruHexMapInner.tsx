"use client";

/** Leaflet map internals. Loaded only in the browser via next/dynamic. */

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useState } from "react";
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { BUS_COLORS } from "@/lib/bus-colors";
import type { LatLng, Leg } from "@/lib/itinerary";

export interface MangaluruHexMapProps {
  userCoords?: LatLng | null;
  targetCoords?: LatLng | null;
  /** Legs of the selected itinerary (walk + bus). */
  legs?: Leg[];
  /** Called when the user clicks the map or drags the destination pin. */
  onPickDestination?: (coords: LatLng) => void;
}

/* ---------- Pin icons (inline SVG, so no image-path problems in Next.js) ---------- */

const pinCache = new Map<string, L.DivIcon>();

function pinIcon(color: string): L.DivIcon {
  const hit = pinCache.get(color);
  if (hit) return hit;
  const icon = L.divIcon({
    className: "",
    iconSize: [30, 42],
    iconAnchor: [15, 41], // the pin's tip sits exactly on the coordinate
    tooltipAnchor: [0, -38],
    html: `<svg viewBox="0 0 30 42" width="30" height="42" style="filter:drop-shadow(0 2px 2px rgba(0,0,0,.4))">
      <path d="M15 1C7.3 1 1 7.2 1 14.8 1 25 15 41 15 41s14-16 14-26.2C29 7.2 22.7 1 15 1z"
            fill="${color}" stroke="#fff" stroke-width="2"/>
      <circle cx="15" cy="15" r="5.5" fill="#fff"/></svg>`,
  });
  pinCache.set(color, icon);
  return icon;
}

const userIcon = L.divIcon({
  className: "",
  iconSize: [20, 20],
  iconAnchor: [10, 10],
  html: `<div style="width:20px;height:20px;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 0 6px rgba(26,115,232,.25)"></div>`,
});

/* ---------- Road snapping ---------- */

const cache = new Map<string, LatLng[]>();

/**
 * Snaps points to real roads with the public OSRM demo server (fine for development;
 * self-host OSRM / use OpenRouteService in production). Falls back to straight lines.
 */
async function snapToRoad(points: LatLng[]): Promise<LatLng[]> {
  if (points.length < 2) return points;
  const key = points.map((p) => p.join(",")).join(";");
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const coords = points.map(([la, ln]) => `${ln},${la}`).join(";");
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`,
    );
    const json = await res.json();
    const line = json.routes?.[0]?.geometry?.coordinates as
      | [number, number][]
      | undefined;
    if (!line?.length) throw new Error("no route");
    const path = line.map(([ln, la]) => [la, ln] as LatLng);
    cache.set(key, path);
    return path;
  } catch {
    return points;
  }
}

/* ---------- Mangaluru city highlight ---------- */

// Rough fallback outline, used if the official boundary can't be fetched.
const FALLBACK_CITY: LatLng[] = [
  [12.985, 74.815],
  [12.985, 74.87],
  [12.965, 74.905],
  [12.93, 74.915],
  [12.88, 74.92],
  [12.83, 74.9],
  [12.8, 74.86],
  [12.83, 74.83],
  [12.87, 74.82],
  [12.92, 74.8],
  [12.96, 74.795],
];
const WORLD: LatLng[] = [
  [-85, -180],
  [-85, 180],
  [85, 180],
  [85, -180],
];

let boundaryPromise: Promise<LatLng[][]> | null = null;

/** Real city boundary from OpenStreetMap (Nominatim); cached for the session. */
function loadCityBoundary(): Promise<LatLng[][]> {
  boundaryPromise ??= (async () => {
    try {
      const res = await fetch(
        "https://nominatim.openstreetmap.org/search?q=Mangaluru&countrycodes=in&format=jsonv2&polygon_geojson=1&polygon_threshold=0.0005&limit=6",
      );
      const rows = (await res.json()) as any[];
      for (const r of rows) {
        const g = r.geojson;
        if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) continue;
        const outers: [number, number][][] =
          g.type === "Polygon"
            ? [g.coordinates[0]]
            : g.coordinates.map((poly: any) => poly[0]);
        const rings = outers.map((ring) =>
          ring.map(([ln, la]) => [la, ln] as LatLng),
        );
        const lats = rings.flat().map((p) => p[0]);
        const lngs = rings.flat().map((p) => p[1]);
        const span = Math.max(
          Math.max(...lats) - Math.min(...lats),
          Math.max(...lngs) - Math.min(...lngs),
        );
        if (span < 0.35) return rings; // city-sized, not a whole district
      }
    } catch {
      /* fall through */
    }
    return [FALLBACK_CITY];
  })();
  return boundaryPromise;
}

function CityHighlight() {
  const [rings, setRings] = useState<LatLng[][]>([FALLBACK_CITY]);
  useEffect(() => {
    let alive = true;
    loadCityBoundary().then((r) => alive && setRings(r));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <>
      {/* Dim everything outside the city: a world-sized shape with the city cut out. */}
      <Polygon
        positions={[WORLD, ...rings]}
        pathOptions={{
          stroke: false,
          fillColor: "#0f172a",
          fillOpacity: 0.28,
          interactive: false,
        }}
      />
      {/* City outline */}
      <Polygon
        positions={rings}
        pathOptions={{
          color: "#1a73e8",
          weight: 3,
          fillColor: "#1a73e8",
          fillOpacity: 0.05,
          interactive: false,
        }}
      />
    </>
  );
}

/* ---------- Helpers ---------- */

function FitToRoute({ points }: { points: LatLng[] }) {
  const map = useMap();
  useEffect(() => {
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (points.length > 1) {
      map.fitBounds(points, {
        padding: [60, 60],
        maxZoom: 16,
        animate: !reduceMotion,
      });
    } else if (points.length === 1) {
      if (reduceMotion) map.setView(points[0], 15, { animate: false });
      else map.flyTo(points[0], 15, { duration: 1 });
    }
  }, [points, map]);
  return null;
}

function ClickToPick({ onPick }: { onPick?: (c: LatLng) => void }) {
  useMapEvents({
    click(e) {
      onPick?.([e.latlng.lat, e.latlng.lng]);
    },
  });
  return null;
}

/* ---------- Map ---------- */

export default function MangaluruHexMapInner({
  userCoords = null,
  targetCoords = null,
  legs = [],
  onPickDestination,
}: MangaluruHexMapProps) {
  const [paths, setPaths] = useState<LatLng[][]>([]);

  useEffect(() => {
    let cancelled = false;
    setPaths(
      legs.map((l) =>
        l.kind === "walk" ? [l.from, l.to] : l.points.map((x) => x.p),
      ),
    );
    Promise.all(
      legs.map((l) =>
        l.kind === "walk"
          ? snapToRoad([l.from, l.to])
          : snapToRoad(l.points.map((x) => x.p)),
      ),
    ).then((snapped) => {
      if (!cancelled) setPaths(snapped);
    });
    return () => {
      cancelled = true;
    };
  }, [legs]);

  const fitPoints = useMemo(() => {
    const pts: LatLng[] = [];
    for (const l of legs) {
      if (l.kind === "walk") pts.push(l.from, l.to);
      else pts.push(...l.points.map((x) => x.p));
    }
    if (pts.length) return pts;
    return [userCoords, targetCoords].filter((p): p is LatLng => p !== null);
  }, [legs, userCoords, targetCoords]);

  let busIndex = -1;

  return (
    <MapContainer
      center={[12.885, 74.855]}
      zoom={12}
      className="h-full w-full z-0"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <CityHighlight />
      <FitToRoute points={fitPoints} />
      <ClickToPick onPick={onPickDestination} />

      {legs.map((leg, i) => {
        const path = paths[i];
        if (!path) return null;

        if (leg.kind === "walk") {
          return (
            <Polyline
              key={`walk-${leg.fromLabel}-${leg.toLabel}`}
              positions={path}
              pathOptions={{
                color: "#5f6368",
                weight: 5,
                dashArray: "1 9",
                lineCap: "round",
              }}
            />
          );
        }

        busIndex += 1;
        const color = BUS_COLORS[busIndex % BUS_COLORS.length];
        const start = leg.points[0];
        const end = leg.points[leg.points.length - 1];
        return (
          <div key={`bus-${leg.bus}-${leg.board}-${leg.alight}`}>
            <Polyline
              positions={path}
              pathOptions={{ color: "#fff", weight: 9, opacity: 0.9 }}
            />
            <Polyline positions={path} pathOptions={{ color, weight: 6 }} />

            {leg.points.slice(1, -1).map((s) => (
              <CircleMarker
                key={s.name}
                center={s.p}
                radius={4}
                pathOptions={{
                  color,
                  weight: 2,
                  fillColor: "#fff",
                  fillOpacity: 1,
                }}
              >
                <Tooltip>{s.name}</Tooltip>
              </CircleMarker>
            ))}

            {start && (
              <Marker position={start.p} icon={pinIcon(color)}>
                <Tooltip permanent direction="top">
                  <b>Board {leg.bus}</b>
                </Tooltip>
                <Popup>
                  Board bus <b>{leg.bus}</b> at <b>{start.name}</b>
                </Popup>
              </Marker>
            )}
            {end && (
              <Marker position={end.p} icon={pinIcon(color)}>
                <Tooltip permanent direction="left" offset={[-14, -20]}>
                  <b>Get off</b>
                </Tooltip>
                <Popup>
                  Get off at <b>{end.name}</b>
                </Popup>
              </Marker>
            )}
          </div>
        );
      })}

      {userCoords && (
        <Marker position={userCoords} icon={userIcon}>
          <Tooltip>Start</Tooltip>
        </Marker>
      )}

      {targetCoords && (
        <Marker
          position={targetCoords}
          icon={pinIcon("#d93025")}
          draggable
          eventHandlers={{
            dragend: (e) => {
              const ll = (e.target as L.Marker).getLatLng();
              onPickDestination?.([ll.lat, ll.lng]);
            },
          }}
        >
          <Tooltip permanent direction="right" offset={[14, -20]}>
            Destination
          </Tooltip>
          <Popup>Drag this pin to adjust your destination.</Popup>
        </Marker>
      )}
    </MapContainer>
  );
}

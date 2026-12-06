"use client";

/** Google-Maps-style bus finder: From/To search + step-by-step itinerary on the left, map on the right. */

import { useCallback, useEffect, useMemo, useState } from "react";
import MangaluruHexMap from "./MangaluruHexMap";
import { BUS_COLORS } from "./MangaluruHexMapInner";
import { buildItineraries, type BusLeg, type Itinerary, type LatLng } from "@/lib/itinerary";
import { searchPlaces, type Place } from "@/lib/geocode";
import {
  searchMangaluruBuses,
  setBusData,
  type BusRoute,
  type BusStopRecord,
} from "../../../src/lib/busRouteSearch";
import routesData from "../../../routes.json";
import stopsData from "../../../stops.json";
import hexIndexData from "../../../hex_index.json";

setBusData({
  routes: routesData as BusRoute[],
  stops: stopsData as unknown as Record<string, BusStopRecord>,
  hexIndex: hexIndexData as Record<string, string[]>,
});

const stopDb = stopsData as unknown as Record<string, BusStopRecord>;

interface Spot {
  label: string;
  coords: LatLng;
}

interface Suggestion {
  key: string;
  icon: string;
  label: string;
  sub: string;
  coords?: LatLng;
  onPick?: () => void;
}

const MY_LOCATION = "Your location";

function parseCoords(text: string): LatLng | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

function stopMatches(text: string, limit = 4): Suggestion[] {
  const q = text.trim().toLowerCase().replace(/,?\s*mangal(?:uru|ore).*$/i, "");
  if (q.length < 2) return [];
  return Object.keys(stopDb)
    .filter((n) => n.toLowerCase().includes(q) && stopDb[n].lat != null)
    .sort((a, b) => {
      const as = a.toLowerCase().startsWith(q) ? 0 : 1;
      const bs = b.toLowerCase().startsWith(q) ? 0 : 1;
      return as - bs || a.localeCompare(b);
    })
    .slice(0, limit)
    .map((n) => ({
      key: `s-${n}`,
      icon: "🚏",
      label: n,
      sub: "Bus stop",
      coords: [stopDb[n].lat as number, stopDb[n].lng as number] as LatLng,
    }));
}

/** Turn whatever the user typed into coordinates: "lat,lng", a bus stop, or a place found by the geocoder. */
async function resolveText(text: string, committed: Spot | null): Promise<Spot | null> {
  if (committed && committed.label === text) return committed;
  const raw = parseCoords(text);
  if (raw) return { label: text, coords: raw };
  const stop = stopMatches(text, 1)[0];
  if (stop?.coords && stop.label.toLowerCase() === text.trim().toLowerCase()) {
    return { label: stop.label, coords: stop.coords };
  }
  const place = (await searchPlaces(text))[0];
  if (place) return { label: place.label, coords: place.coords };
  return stop?.coords ? { label: stop.label, coords: stop.coords } : null;
}

/* ------------------------------------------------------------------ */
/* Search box with suggestions (used for both From and To)             */
/* ------------------------------------------------------------------ */

function PlaceInput(props: {
  value: string;
  onChange: (v: string) => void;
  committedLabel?: string;
  placeholder: string;
  onPick: (s: Spot) => void;
  onEnter: () => void;
  extra?: Suggestion[];
}) {
  const { value, onChange, committedLabel, placeholder, onPick, onEnter, extra = [] } = props;
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // Debounced geocoder lookup, so we stay polite to the free API.
  useEffect(() => {
    if (value === committedLabel || value.trim().length < 3) {
      setPlaces([]);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        setPlaces(await searchPlaces(value, ctrl.signal));
      } catch {
        /* aborted */
      } finally {
        setLoading(false);
      }
    }, 600);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [value, committedLabel]);

  const items = useMemo<Suggestion[]>(
    () => [
      ...extra,
      ...stopMatches(value),
      ...places.map((p, i) => ({
        key: `p-${i}-${p.sub}`,
        icon: "📍",
        label: p.label,
        sub: p.sub,
        coords: p.coords,
      })),
    ],
    [extra, value, places],
  );

  function choose(s: Suggestion) {
    setOpen(false);
    if (s.onPick) s.onPick();
    else if (s.coords) onPick({ label: s.label, coords: s.coords });
  }

  return (
    <div
      className="relative flex-1"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <input
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={(e) => {
          setOpen(true);
          e.currentTarget.select();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") return setOpen(false);
          if (e.key === "Enter") {
            e.preventDefault();
            if (open && items[active] && value !== committedLabel) choose(items[active]);
            else onEnter();
            return;
          }
          if (!open || items.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => (i + 1) % items.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => (i - 1 + items.length) % items.length);
          }
        }}
        placeholder={placeholder}
        autoComplete="off"
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />
      {open && (items.length > 0 || loading) && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {items.map((s, i) => (
            <li key={s.key}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(s)}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full gap-2 px-3 py-2 text-left text-sm ${i === active ? "bg-blue-50" : ""}`}
              >
                <span>{s.icon}</span>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-900">{s.label}</span>
                  <span className="block truncate text-xs text-slate-500">{s.sub}</span>
                </span>
              </button>
            </li>
          ))}
          {loading && <li className="px-3 py-2 text-xs text-slate-500">Searching places...</li>}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Result cards                                                        */
/* ------------------------------------------------------------------ */

function busColor(it: Itinerary, leg: BusLeg) {
  const n = it.legs.filter((l) => l.kind === "bus").indexOf(leg);
  return BUS_COLORS[n % BUS_COLORS.length];
}

function BusBadge({ number, color }: { number: string; color: string }) {
  return (
    <span
      className="inline-flex items-center rounded-md px-2 py-0.5 text-sm font-bold text-white"
      style={{ background: color }}
    >
      {number}
    </span>
  );
}

function Summary({ it }: { it: Itinerary }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
      {it.legs.map((leg, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-slate-300">›</span>}
          {leg.kind === "walk" ? (
            <span>🚶 {leg.mins}m</span>
          ) : (
            <BusBadge number={leg.bus} color={busColor(it, leg)} />
          )}
        </span>
      ))}
    </div>
  );
}

function Steps({ it }: { it: Itinerary }) {
  return (
    <ol className="mt-4 space-y-0 border-t border-slate-200 pt-4">
      {it.legs.map((leg, i) => {
        if (leg.kind === "walk") {
          const first = i === 0;
          return (
            <li key={i} className="flex gap-3 pb-4">
              <span className="w-6 text-center text-lg">🚶</span>
              <div className="text-sm">
                <p className="font-medium text-slate-900">
                  Walk to {leg.toLabel === "Destination" ? "your destination" : `${leg.toLabel} bus stop`}
                </p>
                <p className="text-slate-500">
                  {fmtDist(leg.meters)} · about {leg.mins} min{!first && ` from ${leg.fromLabel}`}
                </p>
              </div>
            </li>
          );
        }
        const color = busColor(it, leg);
        const between = leg.stops.slice(1, -1);
        return (
          <li key={i} className="flex gap-3 pb-4">
            <span className="flex w-6 justify-center">
              <span className="mt-1 w-1.5 rounded-full" style={{ background: color }} />
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-slate-500">Wait at the stop</p>
              <p className="mt-1 font-medium text-slate-900">
                <BusBadge number={leg.bus} color={color} /> <span className="ml-1">from {leg.board}</span>
              </p>
              <p className="text-slate-500">
                {leg.stops.length - 1} stops · about {leg.mins} min
              </p>
              {between.length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-blue-700">
                    Show {between.length} stops on the way
                  </summary>
                  <ul className="mt-1 space-y-0.5 border-l-2 pl-3 text-slate-600" style={{ borderColor: color }}>
                    {between.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </details>
              )}
              <p className="mt-1 font-medium text-slate-900">
                Get off at {leg.alight}
                {i < it.legs.length - 2 && (
                  <span className="font-normal text-slate-500"> — change buses here</span>
                )}
              </p>
              {leg.dropped.length > 0 && (
                <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
                  Not drawn on the map (location data looks wrong): {leg.dropped.join(", ")}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function BusFinder() {
  const [originText, setOriginText] = useState("");
  const [destText, setDestText] = useState("");
  const [origin, setOrigin] = useState<Spot | null>(null);
  const [dest, setDest] = useState<Spot | null>(null);
  const [gps, setGps] = useState<LatLng | null>(null);
  const [geoStatus, setGeoStatus] = useState("Locating you...");
  const [itineraries, setItineraries] = useState<Itinerary[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const requestLocation = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoStatus("Location unavailable. Type your start place instead.");
      return;
    }
    setGeoStatus("Locating you...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const point: LatLng = [pos.coords.latitude, pos.coords.longitude];
        setGps(point);
        setGeoStatus("");
        // Only fill the box automatically if the user hasn't typed a start place.
        setOrigin((prev) => prev ?? { label: MY_LOCATION, coords: point });
        setOriginText((prev) => prev || MY_LOCATION);
      },
      () => setGeoStatus("Location blocked. Type your start place instead."),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }, []);

  useEffect(() => {
    requestLocation();
  }, [requestLocation]);

  async function runSearch(from: Spot, to: Spot) {
    setError(null);
    setItineraries(null);
    setSelectedId(null);
    setLoading(true);
    try {
      const search = await searchMangaluruBuses({
        currentLat: from.coords[0],
        currentLng: from.coords[1],
        targetQueryOrCoords: { lat: to.coords[0], lng: to.coords[1] },
        includeIndirect: true,
      });
      if (search.status !== "ok") {
        setError(search.message ?? "No buses found for this trip.");
        return;
      }
      const list = buildItineraries(stopDb, from.coords, from.label, to.coords, search.direct, search.indirect);
      setItineraries(list);
      setSelectedId(list[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setLoading(false);
    }
  }

  /** Resolve both boxes (typing Enter / pressing the button) and search. */
  async function handleSearch(override?: { from?: Spot; to?: Spot }) {
    setError(null);
    if (!originText.trim() && !override?.from) return setError("Enter where you are starting from.");
    if (!destText.trim() && !override?.to) return setError("Enter where you want to go, or tap the map.");

    setLoading(true);
    const from = override?.from ?? (await resolveText(originText, origin));
    const to = override?.to ?? (await resolveText(destText, dest));
    setLoading(false);

    if (!from) return setError(`We couldn't find "${originText}" in Mangaluru. Try a nearby landmark.`);
    if (!to) return setError(`We couldn't find "${destText}" in Mangaluru. Try a nearby landmark, or tap the map.`);

    setOrigin(from);
    setOriginText(from.label);
    setDest(to);
    setDestText(to.label);
    await runSearch(from, to);
  }

  const pickOrigin = (s: Spot) => {
    setOrigin(s);
    setOriginText(s.label);
    if (dest) void handleSearch({ from: s, to: dest });
  };

  const pickDest = (s: Spot) => {
    setDest(s);
    setDestText(s.label);
    if (origin || originText.trim()) void handleSearch({ to: s, from: origin ?? undefined });
  };

  const useMyLocation: Suggestion[] = [
    {
      key: "gps",
      icon: "🎯",
      label: "Use my current location",
      sub: gps ? "From your browser" : geoStatus || "Allow location access",
      onPick: () => (gps ? pickOrigin({ label: MY_LOCATION, coords: gps }) : requestLocation()),
    },
  ];

  const selected = itineraries?.find((i) => i.id === selectedId) ?? null;

  return (
    <main className="flex h-screen flex-col bg-white md:flex-row">
      <aside className="z-10 flex max-h-[55vh] w-full flex-col overflow-hidden border-slate-200 shadow-lg md:max-h-none md:w-[400px] md:border-r">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <h1 className="text-lg font-semibold text-slate-900">Mangaluru buses</h1>

          <div className="flex items-center gap-3">
            <span className="h-3 w-3 shrink-0 rounded-full border-[3px] border-blue-600" />
            <PlaceInput
              value={originText}
              onChange={setOriginText}
              committedLabel={origin?.label}
              placeholder="From: e.g. Kunjathbail"
              onPick={pickOrigin}
              onEnter={() => void handleSearch()}
              extra={useMyLocation}
            />
          </div>

          <div className="flex items-center gap-3">
            <span className="h-3 w-3 shrink-0 rounded-full bg-red-600" />
            <PlaceInput
              value={destText}
              onChange={setDestText}
              committedLabel={dest?.label}
              placeholder="To: e.g. Town Hall Mangalore"
              onPick={pickDest}
              onEnter={() => void handleSearch()}
            />
          </div>
          <p className="pl-6 text-xs text-slate-500">Tip: you can also tap the map to drop the destination pin.</p>

          <button
            type="button"
            onClick={() => void handleSearch()}
            disabled={loading}
            className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-medium text-white disabled:opacity-50"
          >
            {loading ? "Finding buses..." : "Find buses"}
          </button>
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {itineraries === null && !error && !loading && (
            <p className="text-sm text-slate-500">
              Enter a start and a destination, and we'll show which bus to take, where to board and where to
              get off.
            </p>
          )}
          {itineraries?.length === 0 && (
            <p className="text-sm text-slate-600">
              No bus route found between these places. Try dragging the red pin closer to a main road.
            </p>
          )}
          {itineraries?.map((it) => {
            const open = it.id === selectedId;
            return (
              <div
                key={it.id}
                className={`rounded-xl border p-3 transition ${
                  open ? "border-blue-500 bg-blue-50/40" : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedId(open ? null : it.id)}
                  className="block w-full text-left"
                  aria-expanded={open}
                >
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="text-lg font-semibold text-slate-900">~{it.totalMins} min</span>
                    <span className="text-xs text-slate-500">
                      {it.transfers === 0 ? "Direct" : `${it.transfers} change`}
                    </span>
                  </div>
                  <Summary it={it} />
                </button>
                {open && <Steps it={it} />}
              </div>
            );
          })}
          {itineraries && itineraries.length > 0 && (
            <p className="text-xs text-slate-400">
              Times are estimates (walking 80 m/min, about 2.5 min per stop, plus waiting).
            </p>
          )}
        </div>
      </aside>

      <div className="min-h-[45vh] flex-1">
        <MangaluruHexMap
          userCoords={origin?.coords ?? null}
          targetCoords={dest?.coords ?? null}
          legs={selected?.legs ?? []}
          onPickDestination={(coords) => pickDest({ label: "Dropped pin", coords })}
        />
      </div>
    </main>
  );
}
"use client";

/** Google-Maps-style bus finder: From/To search + step-by-step itinerary on the left, map on the right. */

import {
  AlertCircle,
  ArrowRight,
  Bus,
  ChevronDown,
  ChevronRight,
  Clock3,
  Footprints,
  ListFilter,
  LoaderCircle,
  LocateFixed,
  type LucideIcon,
  MapPin,
  Moon,
  Search,
  Sun,
} from "lucide-react";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { analyticsEnabled, setAnalyticsOptOut, track } from "@/lib/analytics";
import { BUS_COLORS } from "@/lib/bus-colors";
import {
  type BusRoute,
  type BusStopRecord,
  searchMangaluruBuses,
  setBusData,
} from "@/lib/busRouteSearch";
import { type Place, searchPlaces } from "@/lib/geocode";
import {
  type BusLeg,
  buildItineraries,
  type Itinerary,
  type LatLng,
} from "@/lib/itinerary";
import hexIndexData from "../../hex_index.json";
import routesData from "../../routes.json";
import stopsData from "../../stops.json";
import MangaluruHexMap from "./MangaluruHexMap";

type StopDb = Record<string, BusStopRecord>;
type BusDataPayload = {
  version: number;
  routes: BusRoute[];
  stops: StopDb;
  hexIndex: Record<string, string[]>;
};

// Bundled JSON is the offline fallback; the API replaces it when available.
let stopDb: StopDb = stopsData as unknown as StopDb;

function applyBusData(data: BusDataPayload): void {
  setBusData({
    routes: data.routes,
    stops: data.stops,
    hexIndex: data.hexIndex,
  });
  stopDb = data.stops;
}

const bundledBusData: BusDataPayload = {
  version: 0,
  routes: routesData as BusRoute[],
  stops: stopsData as unknown as StopDb,
  hexIndex: hexIndexData as Record<string, string[]>,
};

interface Spot {
  label: string;
  coords: LatLng;
}

interface Suggestion {
  key: string;
  icon: LucideIcon;
  label: string;
  sub: string;
  coords?: LatLng;
  onPick?: () => void;
}

const MY_LOCATION = "Your location";

function parseCoords(text: string): LatLng | null {
  const m = text
    .trim()
    .match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const fmtDist = (m: number) =>
  m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;

type PlaceKind = "gps" | "typed" | "map_pin" | "stop";

function placeKind(spot: Spot): PlaceKind {
  if (spot.label === MY_LOCATION) return "gps";
  if (spot.label === "Dropped pin") return "map_pin";
  if (stopDb[spot.label]) return "stop";
  return "typed";
}

/** Destination never has a "gps" type; typed coordinates count as a place. */
function destKind(spot: Spot): "stop" | "place" | "map_pin" {
  const kind = placeKind(spot);
  return kind === "stop" || kind === "map_pin" ? kind : "place";
}

function itineraryEventPayload(
  itinerary: Itinerary,
  kind: "itinerary_view" | "itinerary_select",
) {
  const busLegs = itinerary.legs.filter(
    (leg): leg is BusLeg => leg.kind === "bus",
  );
  return {
    type: kind as "itinerary_view" | "itinerary_select",
    transfers: itinerary.transfers,
    routeNos: busLegs.map((leg) => leg.bus),
    boardStop: busLegs[0]?.board ?? "",
    alightStop: busLegs[busLegs.length - 1]?.alight ?? "",
    transferStop: busLegs.length > 1 ? (busLegs[0]?.alight ?? null) : null,
    totalMins: itinerary.totalMins,
    walkStartM: itinerary.walkStartMeters,
    walkEndM: itinerary.walkEndMeters,
  };
}

function stopMatches(text: string, limit = 4): Suggestion[] {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/,?\s*mangal(?:uru|ore).*$/i, "");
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
      icon: Bus,
      label: n,
      sub: "Bus stop",
      coords: [stopDb[n].lat as number, stopDb[n].lng as number] as LatLng,
    }));
}

/** Turn whatever the user typed into coordinates: "lat,lng", a bus stop, or a place found by the geocoder. */
async function resolveText(
  text: string,
  committed: Spot | null,
): Promise<Spot | null> {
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
  id: string;
  label: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
  committedLabel?: string;
  placeholder: string;
  onPick: (s: Spot) => void;
  onEnter: () => void;
  extra?: Suggestion[];
}) {
  const {
    id,
    label,
    hint,
    value,
    onChange,
    committedLabel,
    placeholder,
    onPick,
    onEnter,
    extra = [],
  } = props;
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
        const found = await searchPlaces(value, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setPlaces(found);
        if (found.length === 0) {
          track({
            type: "client_event",
            name: "geocode_empty",
            payload: { query: value.slice(0, 80) },
          });
        }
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
        icon: MapPin,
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
    <div className="min-w-0 flex-1">
      <Label htmlFor={id} className="mb-1 block text-app-fg">
        {label}
      </Label>
      <fieldset
        className="relative"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setOpen(false);
        }}
      >
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-ink"
          aria-hidden="true"
        />
        <Input
          id={id}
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
              if (open && items[active] && value !== committedLabel)
                choose(items[active]);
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
          aria-describedby={`${id}-hint`}
          className="min-h-11 w-full rounded-lg border border-line bg-surface pl-10 pr-3 text-base text-app-fg placeholder:text-muted-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
        />
        {open && (items.length > 0 || loading) && (
          <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-surface shadow-lg">
            {items.map((s, i) => {
              const Icon = s.icon;
              return (
                <li key={s.key}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(s)}
                    onMouseEnter={() => setActive(i)}
                    className={`flex min-h-11 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-base transition-colors ${
                      i === active
                        ? "bg-muted-surface text-app-fg"
                        : "text-app-fg hover:bg-muted-surface"
                    }`}
                  >
                    <Icon
                      className="h-5 w-5 shrink-0 text-brand"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {s.label}
                      </span>
                      <span className="block truncate text-xs text-muted-ink">
                        {s.sub}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {loading && (
              <li className="px-3 py-2 text-xs text-muted-ink">
                Searching places<span aria-hidden="true">…</span>
              </li>
            )}
          </ul>
        )}
      </fieldset>
      <p id={`${id}-hint`} className="mt-1 text-xs text-muted-ink">
        {hint}
      </p>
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
    <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-ink">
      {it.legs.map((leg, i) => (
        <span
          key={`${leg.kind}-${leg.kind === "bus" ? `${leg.bus}-${leg.board}-${leg.alight}` : `${leg.fromLabel}-${leg.toLabel}`}`}
          className="flex items-center gap-1.5"
        >
          {i > 0 && (
            <ChevronRight
              className="h-4 w-4 text-muted-ink"
              aria-hidden="true"
            />
          )}
          {leg.kind === "walk" ? (
            <span className="inline-flex items-center gap-1">
              <Footprints className="h-4 w-4" aria-hidden="true" />
              {leg.mins} min walk
            </span>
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
    <ol className="mt-4 space-y-0 border-t border-line pt-4">
      {it.legs.map((leg, i) => {
        if (leg.kind === "walk") {
          const first = i === 0;
          return (
            <li
              key={`walk-${leg.fromLabel}-${leg.toLabel}`}
              className="flex gap-3 pb-4"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted-surface text-brand">
                <Footprints className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 text-sm">
                <p className="font-medium text-app-fg">
                  Walk to{" "}
                  {leg.toLabel === "Destination"
                    ? "your destination"
                    : `${leg.toLabel} bus stop`}
                </p>
                <p className="text-muted-ink">
                  {fmtDist(leg.meters)} · about {leg.mins} min
                  {!first && ` from ${leg.fromLabel}`}
                </p>
              </div>
            </li>
          );
        }
        const color = busColor(it, leg);
        const between = leg.stops.slice(1, -1);
        return (
          <li
            key={`bus-${leg.bus}-${leg.board}-${leg.alight}`}
            className="flex gap-3 pb-4"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted-surface text-brand">
              <Bus className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-muted-ink">Wait at the stop</p>
              <p className="mt-1 font-medium text-app-fg">
                <BusBadge number={leg.bus} color={color} />{" "}
                <span className="ml-1">from {leg.board}</span>
              </p>
              <p className="text-muted-ink">
                {leg.stops.length - 1} stops · about {leg.mins} min
              </p>
              {between.length > 0 && (
                <details className="mt-1">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-medium text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    Show {between.length} stops on the way
                  </summary>
                  <ul
                    className="mt-1 space-y-0.5 border-l-2 pl-3 text-muted-ink"
                    style={{ borderColor: color }}
                  >
                    {between.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </details>
              )}
              <p className="mt-1 font-medium text-app-fg">
                Get off at {leg.alight}
                {i < it.legs.length - 2 && (
                  <span className="font-normal text-muted-ink">
                    {" "}
                    — change buses here
                  </span>
                )}
              </p>
              {leg.dropped.length > 0 && (
                <p className="mt-1 flex gap-2 rounded-lg bg-amber-50 px-2 py-2 text-xs text-amber-900">
                  <AlertCircle
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Not drawn on the map (location data looks wrong):{" "}
                    {leg.dropped.join(", ")}
                  </span>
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
  const [sheetOpen, setSheetOpen] = useState(false);
  const [routeFilter, setRouteFilter] = useState<"all" | "direct" | "transfer">(
    "all",
  );
  const [darkMode, setDarkMode] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [dataSource, setDataSource] = useState<"api" | "bundled">("bundled");
  const [noticeVisible, setNoticeVisible] = useState(false);
  const [optedOut, setOptedOut] = useState(false);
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
      () => {
        setGeoStatus("Location blocked. Type your start place instead.");
        track({ type: "client_event", name: "geolocation_denied" });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }, []);

  useEffect(() => {
    requestLocation();
  }, [requestLocation]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/bus-data", { cache: "no-store" });
        if (!response.ok) throw new Error(`bus-data ${response.status}`);
        const data = (await response.json()) as BusDataPayload;
        if (cancelled) return;
        applyBusData(data);
        setDataSource("api");
      } catch {
        if (!cancelled) {
          applyBusData(bundledBusData);
          setDataSource("bundled");
        }
      } finally {
        if (!cancelled) setDataReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setOptedOut(!analyticsEnabled());
    setNoticeVisible(true);
  }, []);

  useEffect(() => {
    const stored = window.localStorage.getItem("mangaluru-bus-theme");
    const prefersDark = window.matchMedia(
      "(prefers-color-scheme: dark)",
    ).matches;
    const useDark = stored ? stored === "dark" : prefersDark;
    setDarkMode(useDark);
    document.documentElement.classList.toggle("dark", useDark);
  }, []);

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("mangaluru-bus-theme", next ? "dark" : "light");
  }

  async function runSearch(from: Spot, to: Spot) {
    setError(null);
    setItineraries(null);
    setSelectedId(null);
    setLoading(true);
    const started = performance.now();
    try {
      const search = await searchMangaluruBuses({
        currentLat: from.coords[0],
        currentLng: from.coords[1],
        targetQueryOrCoords: { lat: to.coords[0], lng: to.coords[1] },
        includeIndirect: true,
      });
      const latencyMs = Math.round(performance.now() - started);

      if (search.status !== "ok") {
        setError(search.message ?? "No buses found for this trip.");
        track({
          type: "search",
          originType: placeKind(from),
          origin: from.coords,
          dest: to.coords,
          destType: destKind(to),
          destLabel: to.label,
          status: search.status === "out_of_area" ? "error" : "not_found",
          directCount: 0,
          indirectCount: 0,
          latencyMs,
        });
        return;
      }

      const list = buildItineraries(
        stopDb,
        from.coords,
        from.label,
        to.coords,
        search.direct,
        search.indirect,
      );
      setItineraries(list);
      setSelectedId(list[0]?.id ?? null);
      setSheetOpen(true); // reveal routes on mobile, while leaving the map a tap away
      track({
        type: "search",
        originType: placeKind(from),
        origin: from.coords,
        dest: to.coords,
        destType: destKind(to),
        destLabel: to.label,
        status: list.length === 0 ? "no_route" : "ok",
        directCount: search.direct.length,
        indirectCount: search.indirect.length,
        bestTotalMins: list[0]?.totalMins ?? null,
        bestWalkStartM: list[0]?.walkStartMeters ?? null,
        bestWalkEndM: list[0]?.walkEndMeters ?? null,
        latencyMs,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
      track({
        type: "client_event",
        name: "api_error",
        payload: { where: "search" },
      });
    } finally {
      setLoading(false);
    }
  }

  /** Resolve both boxes (typing Enter / pressing the button) and search. */
  async function handleSearch(override?: { from?: Spot; to?: Spot }) {
    setError(null);
    if (!originText.trim() && !override?.from)
      return setError("Enter where you are starting from.");
    if (!destText.trim() && !override?.to)
      return setError("Enter where you want to go, or tap the map.");

    setLoading(true);
    const from = override?.from ?? (await resolveText(originText, origin));
    const to = override?.to ?? (await resolveText(destText, dest));
    setLoading(false);

    if (!from) {
      track({
        type: "client_event",
        name: "geocode_empty",
        payload: { field: "from" },
      });
      return setError(
        `We couldn't find "${originText}" in Mangaluru. Try a nearby landmark.`,
      );
    }
    if (!to) {
      track({
        type: "client_event",
        name: "geocode_empty",
        payload: { field: "to" },
      });
      return setError(
        `We couldn't find "${destText}" in Mangaluru. Try a nearby landmark, or tap the map.`,
      );
    }

    setOrigin(from);
    setOriginText(from.label);
    setDest(to);
    setDestText(to.label);
    await runSearch(from, to);
  }

  const pickOrigin = (s: Spot) => {
    setOrigin(s);
    setOriginText(s.label);
    track({
      type: "client_event",
      name: "suggestion_picked",
      payload: { field: "from" },
    });
    if (dest) void handleSearch({ from: s, to: dest });
  };

  const pickDest = (s: Spot) => {
    setDest(s);
    setDestText(s.label);
    track({
      type: "client_event",
      name: "suggestion_picked",
      payload: { field: "to" },
    });
    if (origin || originText.trim())
      void handleSearch({ to: s, from: origin ?? undefined });
  };

  const useMyLocation: Suggestion[] = [
    {
      key: "gps",
      icon: LocateFixed,
      label: "Use my current location",
      sub: gps ? "From your browser" : geoStatus || "Allow location access",
      onPick: () =>
        gps
          ? pickOrigin({ label: MY_LOCATION, coords: gps })
          : requestLocation(),
    },
  ];

  const filteredItineraries = useMemo(() => {
    if (!itineraries) return null;
    if (routeFilter === "direct")
      return itineraries.filter((item) => item.transfers === 0);
    if (routeFilter === "transfer")
      return itineraries.filter((item) => item.transfers > 0);
    return itineraries;
  }, [itineraries, routeFilter]);

  useEffect(() => {
    if (
      filteredItineraries?.length &&
      !filteredItineraries.some((item) => item.id === selectedId)
    ) {
      setSelectedId(filteredItineraries[0].id);
    }
  }, [filteredItineraries, selectedId]);

  const selected = itineraries?.find((i) => i.id === selectedId) ?? null;
  const mapSummary = selected
    ? `Map showing ${selected.transfers === 0 ? "a direct" : `a ${selected.transfers}-transfer`} route from ${origin?.label ?? "your location"} to ${dest?.label ?? "your destination"}. ${selected.legs
        .map((leg) =>
          leg.kind === "walk"
            ? `Walk to ${leg.toLabel}.`
            : `Board bus ${leg.bus} at ${leg.board} and get off at ${leg.alight}.`,
        )
        .join(" ")}`
    : "Map of Mangaluru. Search for a trip to see the route drawn here.";

  return (
    <main className="relative flex h-dvh flex-col overflow-hidden bg-app-bg font-ui text-app-fg md:flex-row">
      {/* LEFT: search */}
      <aside
        aria-label="Trip search"
        className="z-20 shrink-0 overflow-y-auto border-b border-line bg-surface md:order-1 md:h-dvh md:w-[320px] md:border-b-0 md:border-r"
      >
        <div className="space-y-4 p-4 md:p-5">
          <header className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                Mangaluru city buses
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-app-fg">
                Where to?
              </h1>
              <p className="mt-1 text-sm text-muted-ink">
                Enter a start and a destination to see which bus to take.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={
                darkMode ? "Switch to light mode" : "Switch to dark mode"
              }
              aria-pressed={darkMode}
              className="min-h-11 min-w-11 shrink-0 focus-visible:ring-focus"
            >
              {darkMode ? (
                <Sun className="h-5 w-5" />
              ) : (
                <Moon className="h-5 w-5" />
              )}
            </Button>
          </header>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleSearch();
            }}
            className="space-y-3"
          >
            <div className="flex items-start gap-3">
              <span
                className="mt-9 h-3 w-3 shrink-0 rounded-full border-[3px] border-brand"
                aria-hidden="true"
              />
              <PlaceInput
                id="from-place"
                label="From"
                hint="Type a bus stop or place, or use your location."
                value={originText}
                onChange={setOriginText}
                committedLabel={origin?.label}
                placeholder="e.g. State Bank"
                onPick={pickOrigin}
                onEnter={() => void handleSearch()}
                extra={useMyLocation}
              />
            </div>

            <div className="flex items-start gap-3">
              <span
                className="mt-9 h-3 w-3 shrink-0 rounded-full bg-danger"
                aria-hidden="true"
              />
              <PlaceInput
                id="to-place"
                label="To"
                hint="Type a bus stop, a place, or paste latitude,longitude."
                value={destText}
                onChange={setDestText}
                committedLabel={dest?.label}
                placeholder="e.g. Kavoor"
                onPick={pickDest}
                onEnter={() => void handleSearch()}
              />
            </div>

            <Button
              type="submit"
              disabled={loading || !dataReady}
              aria-busy={loading || !dataReady}
              className="min-h-11 w-full bg-accent-cta text-[var(--color-on-accent)] hover:bg-accent-cta/90 focus-visible:ring-focus"
            >
              {loading ? (
                <LoaderCircle
                  className="h-5 w-5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Search className="h-5 w-5" aria-hidden="true" />
              )}
              {loading ? "Finding buses…" : "Find buses"}
            </Button>
          </form>

          {geoStatus && (
            <output className="text-xs text-muted-ink">{geoStatus}</output>
          )}
          {error && (
            <div
              role="alert"
              className="flex gap-2 rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm text-danger"
            >
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <span>
                {error} Try a nearby landmark or drop a pin on the map.
              </span>
            </div>
          )}
          <p className="text-xs text-muted-ink">
            Tip: you can also tap the map to drop the destination pin.
          </p>

          {noticeVisible && (
            <div className="rounded-lg border border-line bg-muted-surface p-3 text-xs text-muted-ink">
              <div className="flex items-start justify-between gap-2">
                <p>
                  We count searches anonymously to help improve bus services. No
                  precise location, name or IP is stored.
                </p>
                <button
                  type="button"
                  onClick={() => setNoticeVisible(false)}
                  aria-label="Dismiss notice"
                  className="min-h-11 min-w-11 cursor-pointer rounded-md px-2 text-muted-ink hover:text-app-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  ×
                </button>
              </div>
              <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={optedOut}
                  onChange={(event) => {
                    const next = event.target.checked;
                    setOptedOut(next);
                    setAnalyticsOptOut(next);
                  }}
                  className="h-4 w-4 accent-[var(--color-focus)]"
                />
                Don&apos;t count my usage
              </label>
              <p className="mt-1">
                Data loaded from{" "}
                {dataSource === "api" ? "the server" : "the bundled copy"}.
              </p>
            </div>
          )}
        </div>
      </aside>

      {/* CENTER: map */}
      <section
        aria-label="Route map of Mangaluru"
        className="relative min-h-0 flex-1 md:order-2"
      >
        <p className="sr-only">{mapSummary}</p>
        <MangaluruHexMap
          userCoords={origin?.coords ?? null}
          targetCoords={dest?.coords ?? null}
          legs={selected?.legs ?? []}
          onPickDestination={(coords) => {
            track({ type: "client_event", name: "pin_dropped" });
            pickDest({ label: "Dropped pin", coords });
          }}
        />
      </section>

      {/* RIGHT: results (bottom sheet on mobile) */}
      <aside
        id="trip-panel"
        aria-label="Bus routes"
        style={
          {
            "--sheet-offset": sheetOpen ? "0px" : "calc(100% - 4.5rem)",
          } as CSSProperties
        }
        className="fixed inset-x-0 bottom-0 z-30 flex max-h-[78dvh] translate-y-[var(--sheet-offset)] flex-col rounded-t-2xl border-t border-line bg-surface shadow-2xl transition-transform duration-200 ease-out md:static md:z-auto md:order-3 md:h-dvh md:max-h-none md:w-[360px] md:translate-y-0 md:rounded-none md:border-l md:border-t-0 md:shadow-none"
      >
        <Button
          type="button"
          variant="ghost"
          onClick={() => setSheetOpen((open) => !open)}
          aria-expanded={sheetOpen}
          aria-controls="trip-panel-content"
          className="flex min-h-[4.5rem] w-full flex-col items-center justify-center gap-1 rounded-t-2xl px-4 py-2 focus-visible:ring-focus md:hidden"
        >
          <span
            className="h-1.5 w-10 rounded-full bg-line"
            aria-hidden="true"
          />
          <span className="flex items-center gap-2 text-sm font-semibold text-app-fg">
            <ChevronDown
              className={`h-4 w-4 text-muted-ink transition-transform ${sheetOpen ? "" : "rotate-180"}`}
              aria-hidden="true"
            />
            Routes{itineraries?.length ? ` · ${itineraries.length}` : ""}
          </span>
          <span className="sr-only">
            {sheetOpen ? "Collapse routes panel" : "Expand routes panel"}
          </span>
        </Button>

        <div
          id="trip-panel-content"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <section
            aria-labelledby="routes-heading"
            className="space-y-3 p-4 md:p-5"
          >
            <div className="mb-1 flex items-center justify-between gap-3">
              <h2
                id="routes-heading"
                className="font-display text-lg font-bold"
              >
                Routes
              </h2>
              <p aria-live="polite" className="text-xs text-muted-ink">
                {loading
                  ? "Searching…"
                  : filteredItineraries
                    ? `${filteredItineraries.length} option${filteredItineraries.length === 1 ? "" : "s"}`
                    : ""}
              </p>
            </div>

            <fieldset
              className="flex flex-wrap items-center gap-2"
              aria-label="Filter routes"
            >
              <ListFilter
                className="h-4 w-4 text-muted-ink"
                aria-hidden="true"
              />
              {(
                [
                  ["all", "All"],
                  ["direct", "Direct"],
                  ["transfer", "1 change"],
                ] as const
              ).map(([value, label]) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={routeFilter === value ? "default" : "outline"}
                  onClick={() => setRouteFilter(value)}
                  aria-pressed={routeFilter === value}
                  className="min-h-11 rounded-full px-3 focus-visible:ring-focus"
                >
                  {label}
                </Button>
              ))}
            </fieldset>

            {!dataReady && (
              <output className="block h-24 animate-pulse rounded-xl bg-muted-surface">
                <span className="sr-only">Loading bus data</span>
              </output>
            )}

            {loading && (
              <div className="space-y-3" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-24 animate-pulse rounded-xl bg-muted-surface"
                  />
                ))}
              </div>
            )}

            {itineraries === null && !error && !loading && (
              <Card className="border-line bg-muted-surface p-4 text-sm text-muted-ink">
                Enter a start and a destination on the left to see your options.
              </Card>
            )}

            {filteredItineraries?.length === 0 && (
              <Card className="border-line bg-muted-surface p-4 text-sm text-app-fg">
                <p className="font-medium">
                  {itineraries?.length
                    ? "No routes match this filter."
                    : "No bus route found between these places."}
                </p>
                <p className="mt-1 text-muted-ink">
                  {itineraries?.length
                    ? "Choose another filter above."
                    : "Try dragging the red pin closer to a main road or choosing a nearby stop."}
                </p>
              </Card>
            )}

            <div className="space-y-3">
              {filteredItineraries?.map((it) => {
                const open = it.id === selectedId;
                return (
                  <Card
                    key={it.id}
                    className={`gap-0 border p-3 transition-colors ${
                      open
                        ? "border-brand bg-muted-surface"
                        : "border-line bg-surface hover:border-brand"
                    }`}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setSelectedId(open ? null : it.id);
                        if (!open)
                          track(itineraryEventPayload(it, "itinerary_view"));
                        track(itineraryEventPayload(it, "itinerary_select"));
                      }}
                      className="h-auto min-h-11 w-full justify-start whitespace-normal p-2 text-left focus-visible:ring-focus"
                      aria-expanded={open}
                      aria-controls={`steps-${it.id}`}
                    >
                      <span className="w-full">
                        <span className="mb-2 flex items-baseline justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-display text-xl font-bold text-app-fg">
                            <Clock3
                              className="h-4 w-4 text-muted-ink"
                              aria-hidden="true"
                            />
                            ~{it.totalMins} min
                          </span>
                          <Badge
                            variant="secondary"
                            className="shrink-0 gap-1 rounded-full"
                          >
                            <ArrowRight
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            {it.transfers === 0
                              ? "Direct"
                              : `${it.transfers} change`}
                          </Badge>
                        </span>
                        <Summary it={it} />
                      </span>
                    </Button>
                    {open && (
                      <div id={`steps-${it.id}`}>
                        <Steps it={it} />
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>

            {itineraries && itineraries.length > 0 && (
              <p className="mt-4 text-xs text-muted-ink">
                Times are estimates: walking 80 m/min, about 2.5 min per stop,
                plus waiting.
              </p>
            )}
          </section>
        </div>
      </aside>
    </main>
  );
}

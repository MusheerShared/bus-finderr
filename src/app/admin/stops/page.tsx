"use client";

import { useState } from "react";
import { StateMessage, useAdminJson } from "@/components/admin/shared";

interface StopRow {
  id: number;
  name: string;
  lat: number | null;
  lng: number | null;
  hexId: string | null;
  needsReview: boolean;
  isActive: boolean;
}

interface Flagged {
  id: number;
  name: string;
  reason: string;
}

export default function AdminStops() {
  const [query, setQuery] = useState("");
  const { data, loading, error } = useAdminJson<{ stops: StopRow[] }>(
    `/api/admin/stops?q=${encodeURIComponent(query)}`,
  );
  const [flagged, setFlagged] = useState<Flagged[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<StopRow | null>(null);
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");

  async function runAudit() {
    const response = await fetch("/api/admin/stops/audit", { method: "POST" });
    if (response.ok)
      setFlagged(((await response.json()) as { flagged: Flagged[] }).flagged);
  }

  async function save() {
    if (!editing) return;
    const response = await fetch(`/api/admin/stops/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        latLng: [Number(lat), Number(lng)],
        needsReview: false,
      }),
    });
    setNotice(response.ok ? `Saved ${editing.name}` : "Could not save stop");
    if (response.ok) setEditing(null);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Stops</h1>
          <p className="text-sm text-muted-ink">
            Search, audit and correct stop coordinates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runAudit()}
          className="min-h-11 cursor-pointer rounded-md bg-brand px-4 text-sm text-white"
        >
          Run coordinate audit
        </button>
      </div>
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search stops"
        aria-label="Search stops"
        className="min-h-11 w-full max-w-sm rounded-lg border border-line bg-surface px-3"
      />
      {notice && (
        <p className="rounded-lg bg-muted-surface p-3 text-sm">{notice}</p>
      )}
      {flagged && (
        <div className="rounded-lg border border-line bg-surface p-4 text-sm">
          <p className="font-medium">Flagged stops: {flagged.length}</p>
          <ul className="mt-2 space-y-1 text-muted-ink">
            {flagged.slice(0, 20).map((stop) => (
              <li key={stop.id}>
                {stop.name} — {stop.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <StateMessage loading={loading} error={error} />
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-muted-surface text-left">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Coordinates</th>
              <th className="p-3">Hex</th>
              <th className="p-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {data?.stops.map((stop) => (
              <tr key={stop.id} className="border-t border-line">
                <td className="p-3">
                  {stop.name}
                  {stop.needsReview ? (
                    <span className="ml-2 text-xs text-amber-700">
                      needs review
                    </span>
                  ) : null}
                </td>
                <td className="p-3 tabular-nums">
                  {stop.lat ?? "—"}, {stop.lng ?? "—"}
                </td>
                <td className="p-3 font-mono text-xs">{stop.hexId ?? "—"}</td>
                <td className="p-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(stop);
                      setLat(String(stop.lat ?? ""));
                      setLng(String(stop.lng ?? ""));
                    }}
                    className="min-h-11 cursor-pointer rounded-md border border-line px-3"
                  >
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <h2 className="font-display text-lg font-bold">
            Edit {editing.name}
          </h2>
          <div className="mt-3 flex flex-wrap gap-3">
            <label className="flex-1 text-sm">
              Latitude
              <input
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2"
              />
            </label>
            <label className="flex-1 text-sm">
              Longitude
              <input
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2"
              />
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => void save()}
              className="min-h-11 cursor-pointer rounded-md bg-brand px-4 text-white"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="min-h-11 cursor-pointer rounded-md border border-line px-4"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

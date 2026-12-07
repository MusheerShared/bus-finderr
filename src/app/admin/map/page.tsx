"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import {
  FilterBar,
  StateMessage,
  useAdminJson,
} from "@/components/admin/shared";

const AdminHeatMap = dynamic(
  () => import("@/components/admin/AdminHeatMapInner"),
  {
    ssr: false,
    loading: () => <div className="h-full w-full bg-muted-surface" />,
  },
);

interface HeatmapData {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: { type: "Polygon"; coordinates: number[][][] };
    properties: { hexId: string; count: number };
  }>;
}

export default function AdminMap() {
  const [kind, setKind] = useState<"destination" | "origin" | "unmet">(
    "destination",
  );
  const [from, setFrom] = useState(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [notice, setNotice] = useState<string | null>(null);
  const { data, loading, error } = useAdminJson<HeatmapData>(
    `/api/admin/heatmap?kind=${kind}&from=${from}&to=${to}`,
  );

  async function propose(hexId: string, coord: [number, number]) {
    const response = await fetch("/api/admin/proposals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "add_stop",
        title: `New stop near ${hexId}`,
        description: "Proposed from an uncovered area on the map.",
        payload: {
          name: `Proposed stop ${hexId}`,
          lat: coord[0],
          lng: coord[1],
        },
        evidence: { hexId, from, to },
      }),
    });
    setNotice(
      response.ok
        ? `Proposal created for ${hexId}`
        : "Could not create proposal",
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Coverage map</h1>
      <div className="flex flex-wrap gap-2">
        {(["destination", "origin", "unmet"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setKind(value)}
            aria-pressed={kind === value}
            className={`min-h-11 cursor-pointer rounded-md border px-3 text-sm ${kind === value ? "border-brand bg-muted-surface" : "border-line"}`}
          >
            {value}
          </button>
        ))}
      </div>
      <FilterBar
        from={from}
        to={to}
        onChange={(f, t) => {
          setFrom(f);
          setTo(t);
        }}
      />
      {notice && (
        <p className="rounded-lg bg-muted-surface p-3 text-sm">{notice}</p>
      )}
      <StateMessage loading={loading} error={error} />
      <div className="h-[65vh] overflow-hidden rounded-xl border border-line bg-surface">
        {data && (
          <AdminHeatMap
            features={data.features}
            onSelect={(hexId, coord) => void propose(hexId, coord)}
          />
        )}
      </div>
    </div>
  );
}

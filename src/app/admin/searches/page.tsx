"use client";

import { useState } from "react";
import {
  FilterBar,
  StateMessage,
  useAdminJson,
} from "@/components/admin/shared";

interface SearchRow {
  id: string;
  createdAt: string;
  originType: string;
  originHexId: string | null;
  originLat: number | null;
  originLng: number | null;
  destLabel: string;
  destLabelNorm: string;
  destHexId: string | null;
  status: string;
  directCount: number;
  indirectCount: number;
  bestTotalMins: number | null;
  latencyMs: number | null;
  isDemo: boolean;
}

export default function AdminSearches() {
  const [from, setFrom] = useState(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const { data, loading, error } = useAdminJson<{ searches: SearchRow[] }>(
    `/api/admin/recent-searches?from=${from}&to=${to}&limit=100`,
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">User searches</h1>
        <p className="text-sm text-muted-ink">
          Anonymous: coordinates are rounded to 3 decimals and stored as H3
          cells. No IP or name is kept.
        </p>
      </div>
      <FilterBar
        from={from}
        to={to}
        onChange={(f, t) => {
          setFrom(f);
          setTo(t);
        }}
      />
      <StateMessage loading={loading} error={error} />
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-muted-surface text-left">
            <tr>
              <th className="p-3">When</th>
              <th className="p-3">Destination</th>
              <th className="p-3">Origin</th>
              <th className="p-3">Status</th>
              <th className="p-3">Options</th>
              <th className="p-3">Best time</th>
              <th className="p-3">Demo</th>
            </tr>
          </thead>
          <tbody>
            {data?.searches.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="p-3 tabular-nums">
                  {new Date(row.createdAt).toLocaleString("en-IN")}
                </td>
                <td className="p-3">
                  {row.destLabel}
                  {row.isDemo ? (
                    <span className="ml-2 text-xs text-muted-ink">demo</span>
                  ) : null}
                </td>
                <td className="p-3 font-mono text-xs">
                  {row.originLat ?? "—"}, {row.originLng ?? "—"}
                </td>
                <td className="p-3">{row.status}</td>
                <td className="p-3 tabular-nums">
                  {row.directCount} direct / {row.indirectCount} transfer
                </td>
                <td className="p-3 tabular-nums">{row.bestTotalMins ?? "—"}</td>
                <td className="p-3">{row.isDemo ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

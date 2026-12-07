"use client";

import { useState } from "react";
import {
  FilterBar,
  StateMessage,
  useAdminJson,
} from "@/components/admin/shared";

interface UnmetData {
  cells: Array<{
    hexId: string;
    searches: number;
    noRouteShare: number;
    transferShare: number;
    avgEndWalkM: number;
    priorityScore: number;
    nearestStops: string[];
  }>;
}

export default function AdminUnmet() {
  const [from, setFrom] = useState(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const { data, loading, error } = useAdminJson<UnmetData>(
    `/api/admin/unmet-demand?from=${from}&to=${to}`,
  );
  const rows = data?.cells ?? [];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Unmet demand</h1>
        <p className="text-sm text-muted-ink">
          Priority = searches × (0.4 × no-route share + 0.3 × transfer share +
          0.3 × min(end walk / 1000 m, 1)).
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
      <StateMessage
        loading={loading}
        error={error}
        empty={!loading && rows.length === 0}
      />
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-muted-surface text-left">
            <tr>
              <th className="p-3">Cell</th>
              <th className="p-3">Searches</th>
              <th className="p-3">No route</th>
              <th className="p-3">Transfer</th>
              <th className="p-3">End walk</th>
              <th className="p-3">Priority</th>
              <th className="p-3">Nearby stops</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((cell) => (
              <tr key={cell.hexId} className="border-t border-line">
                <td className="p-3 font-mono text-xs">{cell.hexId}</td>
                <td className="p-3 tabular-nums">{cell.searches}</td>
                <td className="p-3 tabular-nums">
                  {Math.round(cell.noRouteShare * 100)}%
                </td>
                <td className="p-3 tabular-nums">
                  {Math.round(cell.transferShare * 100)}%
                </td>
                <td className="p-3 tabular-nums">
                  {Math.round(cell.avgEndWalkM)} m
                </td>
                <td className="p-3 tabular-nums">
                  {cell.priorityScore.toFixed(1)}
                </td>
                <td className="p-3">{cell.nearestStops.join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

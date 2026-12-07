"use client";
import { useState } from "react";
import {
  FilterBar,
  StateMessage,
  useAdminJson,
} from "@/components/admin/shared";

interface UsageData {
  stops: Array<{
    stopId: number;
    name: string;
    boardings: number;
    alightings: number;
    nearestSearches: number;
  }>;
}

export default function AdminStopUsage() {
  const [from, setFrom] = useState(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const { data, loading, error } = useAdminJson<UsageData>(
    `/api/admin/stops-usage?from=${from}&to=${to}`,
  );
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Stop usage</h1>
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
              <th className="p-3">Stop</th>
              <th className="p-3">Boardings</th>
              <th className="p-3">Alightings</th>
              <th className="p-3">Nearest searches</th>
            </tr>
          </thead>
          <tbody>
            {data?.stops.map((stop) => (
              <tr key={stop.stopId} className="border-t border-line">
                <td className="p-3">{stop.name}</td>
                <td className="p-3 tabular-nums">{stop.boardings}</td>
                <td className="p-3 tabular-nums">{stop.alightings}</td>
                <td className="p-3 tabular-nums">{stop.nearestSearches}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

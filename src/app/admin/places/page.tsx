"use client";

import { useState } from "react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  FilterBar,
  StateMessage,
  useAdminJson,
} from "@/components/admin/shared";

interface PlacesData {
  byLabel: Array<{
    label: string;
    searches: number;
    nearestStop: string | null;
  }>;
}

export default function AdminPlaces() {
  const [from, setFrom] = useState(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const { data, loading, error } = useAdminJson<PlacesData>(
    `/api/admin/top-places?from=${from}&to=${to}`,
  );
  const rows = data?.byLabel ?? [];
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Most searched places</h1>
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
      {rows.length > 0 && (
        <>
          <div className="h-72 rounded-xl border border-line bg-surface p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows.slice(0, 10)} layout="vertical">
                <XAxis type="number" />
                <YAxis type="category" dataKey="label" width={140} />
                <Tooltip />
                <Bar dataKey="searches" fill="#2563eb" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-muted-surface text-left">
                <tr>
                  <th className="p-3">Place</th>
                  <th className="p-3">Searches</th>
                  <th className="p-3">Nearest stop</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label} className="border-t border-line">
                    <td className="p-3">{row.label}</td>
                    <td className="p-3 tabular-nums">{row.searches}</td>
                    <td className="p-3">{row.nearestStop ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

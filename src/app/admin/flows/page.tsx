"use client";

import { useState } from "react";
import {
  FilterBar,
  StateMessage,
  useAdminJson,
} from "@/components/admin/shared";

interface FlowsData {
  flows: Array<{
    originHexId: string;
    destHexId: string;
    searches: number;
    origin: { lat: number; lng: number } | null;
    destination: { lat: number; lng: number } | null;
    originStops: string[];
    destStops: string[];
  }>;
}

export default function AdminFlows() {
  const [from, setFrom] = useState(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const { data, loading, error } = useAdminJson<FlowsData>(
    `/api/admin/od-flows?from=${from}&to=${to}`,
  );
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">
        Origin → destination flows
      </h1>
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
              <th className="p-3">From</th>
              <th className="p-3">To</th>
              <th className="p-3">Searches</th>
            </tr>
          </thead>
          <tbody>
            {data?.flows.map((flow) => (
              <tr
                key={`${flow.originHexId}-${flow.destHexId}`}
                className="border-t border-line"
              >
                <td className="p-3">
                  {flow.originStops.join(", ") || flow.originHexId}
                </td>
                <td className="p-3">
                  {flow.destStops.join(", ") || flow.destHexId}
                </td>
                <td className="p-3 tabular-nums">{flow.searches}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import {
  FilterBar,
  StateMessage,
  useAdminJson,
} from "@/components/admin/shared";

interface RouteLoad {
  routes: Array<{
    routeNo: string;
    views: number;
    selections: number;
    busiestHour: number;
    headway: number | null;
    suggestIncreaseFrequency: boolean;
  }>;
}

export default function AdminRoutes() {
  const [from, setFrom] = useState(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const { data, loading, error } = useAdminJson<RouteLoad>(
    `/api/admin/route-load?from=${from}&to=${to}`,
  );
  const [proposal, setProposal] = useState<string | null>(null);

  async function createProposal(routeNo: string) {
    const response = await fetch("/api/admin/proposals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "increase_frequency",
        title: `Increase frequency on ${routeNo}`,
        description: "Flagged by the route-load dashboard.",
        evidence: { routeNo, from, to },
      }),
    });
    setProposal(
      response.ok
        ? `Proposal created for ${routeNo}`
        : "Could not create proposal",
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Route load</h1>
      <FilterBar
        from={from}
        to={to}
        onChange={(f, t) => {
          setFrom(f);
          setTo(t);
        }}
      />
      {proposal && (
        <p className="rounded-lg bg-muted-surface p-3 text-sm">{proposal}</p>
      )}
      <StateMessage loading={loading} error={error} />
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-muted-surface text-left">
            <tr>
              <th className="p-3">Route</th>
              <th className="p-3">Views</th>
              <th className="p-3">Selections</th>
              <th className="p-3">Busiest hour</th>
              <th className="p-3">Headway</th>
              <th className="p-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {data?.routes.map((route) => (
              <tr key={route.routeNo} className="border-t border-line">
                <td className="p-3">
                  <Link
                    className="text-brand underline"
                    href={`/admin/routes/${route.routeNo}`}
                  >
                    {route.routeNo}
                  </Link>
                </td>
                <td className="p-3 tabular-nums">{route.views}</td>
                <td className="p-3 tabular-nums">{route.selections}</td>
                <td className="p-3 tabular-nums">{route.busiestHour}:00</td>
                <td className="p-3">{route.headway ?? "—"}</td>
                <td className="p-3">
                  {route.suggestIncreaseFrequency ? (
                    <button
                      type="button"
                      onClick={() => void createProposal(route.routeNo)}
                      className="min-h-11 cursor-pointer rounded-md bg-accent-cta px-3 text-sm text-[var(--color-on-accent)]"
                    >
                      Increase frequency
                    </button>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

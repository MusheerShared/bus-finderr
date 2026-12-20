"use client";

import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  FilterBar,
  Kpi,
  StateMessage,
  useAdminJson,
} from "@/components/admin/shared";

interface Overview {
  totalSearches: number;
  uniqueSessions: number;
  noRouteRate: number;
  avgWalkStartM: number;
  avgWalkEndM: number;
  avgBestTripMins: number;
  directShare: number;
  transferShare: number;
  series: Array<{ day: string; searches: number; noRoute: number }>;
}

const pct = (value: number) => `${Math.round(value * 100)}%`;

export default function AdminOverview() {
  const [from, setFrom] = useState(
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const query = `?from=${from}&to=${to}`;
  const { data, loading, error } = useAdminJson<Overview>(
    `/api/admin/overview${query}`,
  );
  const places = useAdminJson<{
    byLabel: Array<{ label: string; searches: number }>;
  }>(`/api/admin/top-places${query}`);
  const routes = useAdminJson<{
    routes: Array<{ routeNo: string; views: number; selections: number }>;
  }>(`/api/admin/top-routes${query}`);
  const recent = useAdminJson<{
    searches: Array<{
      id: string;
      createdAt: string;
      destLabel: string;
      status: string;
      isDemo: boolean;
    }>;
  }>(`/api/admin/recent-searches${query}&limit=10`);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold">Overview</h1>
        <p className="text-sm text-muted-ink">
          How people used the bus finder.
        </p>
      </header>
      <FilterBar
        from={from}
        to={to}
        onChange={(f, t) => {
          setFrom(f);
          setTo(t);
        }}
      />
      <StateMessage loading={loading} error={error} />
      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Searches" value={String(data.totalSearches)} />
            <Kpi label="Sessions" value={String(data.uniqueSessions)} />
            <Kpi label="No-route rate" value={pct(data.noRouteRate)} />
            <Kpi
              label="Avg trip"
              value={`${Math.round(data.avgBestTripMins)} min`}
            />
            <Kpi
              label="Avg walk to bus"
              value={`${Math.round(data.avgWalkStartM)} m`}
            />
            <Kpi
              label="Avg walk at end"
              value={`${Math.round(data.avgWalkEndM)} m`}
            />
            <Kpi label="Direct trips" value={pct(data.directShare)} />
            <Kpi label="Transfer trips" value={pct(data.transferShare)} />
          </div>
          <section className="rounded-xl border border-line bg-surface p-4">
            <h2 className="mb-3 font-display text-lg font-bold">
              Searches per day
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.series}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="day" />
                  <YAxis />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="searches"
                    stroke="#2563eb"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-line bg-surface p-4">
              <h2 className="mb-2 font-display text-lg font-bold">
                Top destinations
              </h2>
              <ol className="space-y-1 text-sm">
                {places.data?.byLabel.slice(0, 10).map((place) => (
                  <li key={place.label} className="flex justify-between gap-2">
                    <span>{place.label}</span>
                    <span className="tabular-nums">{place.searches}</span>
                  </li>
                ))}
              </ol>
            </section>
            <section className="rounded-xl border border-line bg-surface p-4">
              <h2 className="mb-2 font-display text-lg font-bold">
                Top routes
              </h2>
              <ol className="space-y-1 text-sm">
                {routes.data?.routes.slice(0, 10).map((route) => (
                  <li
                    key={route.routeNo}
                    className="flex justify-between gap-2"
                  >
                    <span>{route.routeNo}</span>
                    <span className="tabular-nums">
                      {route.views + route.selections}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          </div>
          <section className="rounded-xl border border-line bg-surface p-4">
            <h2 className="mb-2 font-display text-lg font-bold">
              Latest searches
            </h2>
            <ul className="space-y-1 text-sm">
              {recent.data?.searches.map((search) => (
                <li key={search.id} className="flex justify-between gap-2">
                  <span>
                    {new Date(search.createdAt).toLocaleString("en-IN")} ·{" "}
                    {search.destLabel}
                  </span>
                  <span className="text-muted-ink">
                    {search.status}
                    {search.isDemo ? " · demo" : ""}
                  </span>
                </li>
              ))}
              {recent.data?.searches.length === 0 && (
                <li className="text-muted-ink">No searches yet.</li>
              )}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

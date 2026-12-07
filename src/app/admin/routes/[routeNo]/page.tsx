"use client";

import { useEffect, useState } from "react";
import { StateMessage, useAdminJson } from "@/components/admin/shared";

interface RouteRow {
  id: number;
  routeNo: string;
}
interface RouteDetail {
  route: {
    id: number;
    routeNo: string;
    peakHeadwayMin: number | null;
    offpeakHeadwayMin: number | null;
  };
  stopIds: number[];
}

export default function AdminRouteEditor({
  params,
}: {
  params: Promise<{ routeNo: string }>;
}) {
  const [routeNo, setRouteNo] = useState<string | null>(null);
  useEffect(() => {
    void params.then((p) => setRouteNo(decodeURIComponent(p.routeNo)));
  }, [params]);

  const all = useAdminJson<{ routes: RouteRow[] }>("/api/admin/routes");
  const routeId = all.data?.routes.find(
    (route) => route.routeNo === routeNo,
  )?.id;
  const detail = useAdminJson<RouteDetail>(
    routeId ? `/api/admin/routes/${routeId}` : "/api/admin/routes",
  );
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => {
    if (detail.data?.stopIds) setIds(detail.data.stopIds);
  }, [detail.data]);
  const [notice, setNotice] = useState<string | null>(null);

  function move(index: number, direction: -1 | 1) {
    const next = [...ids];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setIds(next);
  }

  async function save() {
    if (!routeId) return;
    const response = await fetch(`/api/admin/routes/${routeId}/stops`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stopIds: ids }),
    });
    setNotice(response.ok ? "Saved stop order" : "Could not save stop order");
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">
        Edit {routeNo ?? "route"}
      </h1>
      <StateMessage
        loading={all.loading || detail.loading}
        error={all.error ?? detail.error}
      />
      {notice && (
        <p className="rounded-lg bg-muted-surface p-3 text-sm">{notice}</p>
      )}
      {ids.length > 0 && (
        <>
          <ol className="space-y-2">
            {ids.map((id, index) => (
              <li
                key={id}
                className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3 text-sm"
              >
                <span className="w-8 tabular-nums text-muted-ink">
                  {index + 1}
                </span>
                <span className="flex-1">Stop #{id}</span>
                <button
                  type="button"
                  onClick={() => move(index, -1)}
                  className="min-h-11 cursor-pointer rounded-md border border-line px-3"
                >
                  Up
                </button>
                <button
                  type="button"
                  onClick={() => move(index, 1)}
                  className="min-h-11 cursor-pointer rounded-md border border-line px-3"
                >
                  Down
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => void save()}
            className="min-h-11 cursor-pointer rounded-md bg-brand px-4 text-white"
          >
            Save order
          </button>
        </>
      )}
    </div>
  );
}

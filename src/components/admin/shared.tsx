"use client";

import { useEffect, useState } from "react";

export function useAdminJson<T>(url: string): {
  data: T | null;
  loading: boolean;
  error: string | null;
} {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Request failed: ${response.status}`);
        return (await response.json()) as T;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : "Request failed");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return { data, loading, error };
}

export function FilterBar({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const daysAgo = (days: number) =>
    new Date(Date.now() - days * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  return (
    <fieldset className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-3">
      <legend className="sr-only">Date range</legend>
      {[7, 30, 90].map((days) => (
        <button
          key={days}
          type="button"
          onClick={() =>
            onChange(daysAgo(days), new Date().toISOString().slice(0, 10))
          }
          className="min-h-11 cursor-pointer rounded-md border border-line px-3 text-sm hover:bg-muted-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {days} days
        </button>
      ))}
      <label className="flex items-center gap-2 text-sm">
        From
        <input
          type="date"
          value={from}
          onChange={(event) => onChange(event.target.value, to)}
          className="min-h-11 rounded-md border border-line bg-surface px-2"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        To
        <input
          type="date"
          value={to}
          onChange={(event) => onChange(from, event.target.value)}
          className="min-h-11 rounded-md border border-line bg-surface px-2"
        />
      </label>
    </fieldset>
  );
}

export function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs uppercase tracking-wide text-muted-ink">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold text-app-fg">
        {value}
      </p>
    </div>
  );
}

export function StateMessage({
  loading,
  error,
  empty,
}: {
  loading: boolean;
  error: string | null;
  empty?: boolean;
}) {
  if (loading) return <p className="p-4 text-sm text-muted-ink">Loading…</p>;
  if (error) return <p className="p-4 text-sm text-danger">{error}</p>;
  if (empty)
    return <p className="p-4 text-sm text-muted-ink">No data in this range.</p>;
  return null;
}

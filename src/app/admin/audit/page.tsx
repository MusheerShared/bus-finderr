"use client";
import { StateMessage, useAdminJson } from "@/components/admin/shared";

interface Entry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
  before: unknown;
  after: unknown;
}

export default function AdminAudit() {
  const { data, loading, error } = useAdminJson<{ entries: Entry[] }>(
    "/api/admin/audit-log",
  );
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Audit log</h1>
      <StateMessage loading={loading} error={error} />
      <div className="space-y-2">
        {data?.entries.map((entry) => (
          <details
            key={entry.id}
            className="rounded-lg border border-line bg-surface p-3 text-sm"
          >
            <summary className="cursor-pointer">
              {entry.action} · {entry.entity} ·{" "}
              {new Date(entry.createdAt).toLocaleString("en-IN")}
            </summary>
            <pre className="mt-2 overflow-x-auto rounded bg-muted-surface p-2 text-xs">
              {JSON.stringify(
                { before: entry.before, after: entry.after },
                null,
                2,
              )}
            </pre>
          </details>
        ))}
      </div>
    </div>
  );
}

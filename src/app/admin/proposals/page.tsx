"use client";

import { useState } from "react";
import { StateMessage, useAdminJson } from "@/components/admin/shared";

interface Proposal {
  id: string;
  type: string;
  status: string;
  title: string;
  description: string | null;
  evidence: unknown;
}

export default function AdminProposals() {
  const { data, loading, error } = useAdminJson<{ proposals: Proposal[] }>(
    "/api/admin/proposals",
  );
  const [statusFilter, setStatusFilter] = useState("all");
  const [notice, setNotice] = useState<string | null>(null);

  async function setStatus(id: string, status: string) {
    const response = await fetch(`/api/admin/proposals/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    setNotice(response.ok ? `Proposal ${status}` : "Could not update proposal");
  }

  const rows = (data?.proposals ?? []).filter(
    (row) => statusFilter === "all" || row.status === statusFilter,
  );
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Proposals</h1>
      <label className="block max-w-xs text-sm">
        Status
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2"
        >
          {["all", "draft", "submitted", "approved", "rejected", "applied"].map(
            (value) => (
              <option key={value}>{value}</option>
            ),
          )}
        </select>
      </label>
      {notice && (
        <p className="rounded-lg bg-muted-surface p-3 text-sm">{notice}</p>
      )}
      <StateMessage loading={loading} error={error} />
      <div className="space-y-3">
        {rows.map((proposal) => (
          <div
            key={proposal.id}
            className="rounded-xl border border-line bg-surface p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium">{proposal.title}</p>
                <p className="text-xs text-muted-ink">
                  {proposal.type} · {proposal.status}
                </p>
              </div>
              <div className="flex gap-2">
                {["approved", "rejected", "applied"].map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => void setStatus(proposal.id, status)}
                    className="min-h-11 cursor-pointer rounded-md border border-line px-3 text-sm"
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>
            {proposal.description && (
              <p className="mt-2 text-sm">{proposal.description}</p>
            )}
            {proposal.evidence != null && (
              <pre className="mt-2 overflow-x-auto rounded bg-muted-surface p-2 text-xs">
                {JSON.stringify(proposal.evidence, null, 2)}
              </pre>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";

interface Preview {
  previousVersion: number;
  nextVersion: number;
  stops: number;
  routes: number;
  changes: string;
}

export default function AdminPublish() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function dryRun() {
    const response = await fetch("/api/admin/publish?dryRun=true", {
      method: "POST",
    });
    if (response.ok)
      setPreview(((await response.json()) as { preview: Preview }).preview);
  }

  async function publish() {
    const response = await fetch("/api/admin/publish", { method: "POST" });
    setNotice(
      response.ok
        ? `Published version ${((await response.json()) as { version: number }).version}`
        : "Publish failed",
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Publish data</h1>
      <p className="text-sm text-muted-ink">
        Publishing increments the data version so browsers cache-bust the JSON.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void dryRun()}
          className="min-h-11 cursor-pointer rounded-md border border-line px-4"
        >
          Preview changes
        </button>
        <button
          type="button"
          onClick={() => void publish()}
          className="min-h-11 cursor-pointer rounded-md bg-brand px-4 text-white"
        >
          Publish
        </button>
      </div>
      {notice && (
        <p className="rounded-lg bg-muted-surface p-3 text-sm">{notice}</p>
      )}
      {preview && (
        <div className="rounded-xl border border-line bg-surface p-4 text-sm">
          <p>
            Version {preview.previousVersion} → {preview.nextVersion}
          </p>
          <p>
            {preview.stops} stops · {preview.routes} routes
          </p>
          <p className="mt-2 text-muted-ink">{preview.changes}</p>
        </div>
      )}
    </div>
  );
}

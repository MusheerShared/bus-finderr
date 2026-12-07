/** Fire-and-forget anonymous analytics. Never blocks or affects the UI. */

import { type AnalyticsEvent, EVENT_COOKIE, OPT_OUT_KEY } from "./events";

let sessionId: string | null = null;
let buffer: AnalyticsEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listenersAttached = false;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Opt-out and Do Not Track are respected before any cookie or request is made. */
export function analyticsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.localStorage.getItem(OPT_OUT_KEY) === "1") return false;
  } catch {
    // Storage blocked — continue with DNT check only.
  }
  return navigator.doNotTrack !== "1";
}

export function setAnalyticsOptOut(optedOut: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OPT_OUT_KEY, optedOut ? "1" : "0");
  } catch {
    // Ignore storage failures.
  }
  if (optedOut) {
    buffer = [];
    document.cookie = `${EVENT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
    sessionId = null;
  }
}

function getSessionId(): string | null {
  if (sessionId) return sessionId;
  const match = /(?:^|;\s*)mb_session=([^;]+)/.exec(document.cookie);
  if (match && UUID.test(match[1])) {
    sessionId = match[1].toLowerCase();
    return sessionId;
  }
  const id = crypto.randomUUID();
  document.cookie = `${EVENT_COOKIE}=${id}; Max-Age=2592000; Path=/; SameSite=Lax`;
  sessionId = id;
  return id;
}

function attachListeners(): void {
  if (listenersAttached || typeof window === "undefined") return;
  listenersAttached = true;
  window.addEventListener("pagehide", () => flushEvents());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushEvents();
  });
}

/** Buffer one event; sends after a short debounce or when the batch is full. */
export function track(event: AnalyticsEvent): void {
  if (!analyticsEnabled() || typeof window === "undefined") return;
  attachListeners();
  if (!getSessionId()) return;
  buffer.push(event);
  if (buffer.length >= 20) {
    flushEvents();
    return;
  }
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => flushEvents(), 400);
}

/** Flush buffered events using sendBeacon (preferred) or keepalive fetch. */
export function flushEvents(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!sessionId || buffer.length === 0 || !analyticsEnabled()) return;
  const events = buffer;
  buffer = [];
  const body = JSON.stringify({ events });
  try {
    const sent = navigator.sendBeacon?.(
      "/api/events",
      new Blob([body], { type: "application/json" }),
    );
    if (sent) return;
  } catch {
    // Fall through to fetch.
  }
  void fetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {
    // Analytics is best-effort.
  });
}

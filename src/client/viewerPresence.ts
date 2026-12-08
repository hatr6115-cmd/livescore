import { useEffect, useState } from "react";

const HEARTBEAT_MS = 15_000;
const STORAGE_KEY = "eddysports.viewer-id";

function getViewerId(): string {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored && stored.length >= 8) return stored;
    const created =
      typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    window.localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

interface ViewerPayload {
  count?: number;
}

export function useViewerCount(matchId: string | null, active = true): number | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    if (!matchId || !active) {
      setCount(null);
      return;
    }

    const viewer = getViewerId();
    let stopped = false;
    const endpoint = `/api/viewers`;

    const heartbeat = async () => {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ match: matchId, viewer }),
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as ViewerPayload;
        if (!stopped && Number.isFinite(body.count)) setCount(Math.max(0, Number(body.count)));
      } catch {
        // Viewer counts are non-critical and should never interrupt playback.
      }
    };

    const leave = () => {
      const query = `?match=${encodeURIComponent(matchId)}&viewer=${encodeURIComponent(viewer)}`;
      void fetch(`${endpoint}${query}`, {
        method: "DELETE",
        cache: "no-store",
        keepalive: true,
      }).catch(() => {});
    };

    void heartbeat();
    const timer = window.setInterval(heartbeat, HEARTBEAT_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void heartbeat();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      leave();
    };
  }, [matchId, active]);

  return count;
}

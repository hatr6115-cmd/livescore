import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "eddysports:pinned-matches";

function readPinnedIds(): number[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is number => typeof id === "number" && Number.isInteger(id))
      : [];
  } catch {
    return [];
  }
}

export function usePinnedMatches() {
  const [pinnedIds, setPinnedIds] = useState<number[]>(readPinnedIds);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pinnedIds));
    } catch {
      // Ignore storage quota or private-browsing write errors
    }
  }, [pinnedIds]);

  const togglePin = useCallback((matchId: number) => {
    setPinnedIds((prev) =>
      prev.includes(matchId) ? prev.filter((id) => id !== matchId) : [...prev, matchId],
    );
  }, []);

  const isPinned = useCallback(
    (matchId: number) => pinnedIds.includes(matchId),
    [pinnedIds],
  );

  return { pinnedIds, isPinned, togglePin };
}

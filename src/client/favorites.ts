import { useCallback, useEffect, useState } from "react";
import type { MatchItem, TeamInfo } from "../shared/types";

const PINNED_KEY = "eddysports:pinned-matches";
const CLUBS_KEY = "eddysports:followed-clubs";

function readPinnedIds(): number[] {
  try {
    const raw = window.localStorage.getItem(PINNED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is number => typeof id === "number" && Number.isInteger(id))
      : [];
  } catch {
    return [];
  }
}

function readFollowedClubs(): string[] {
  try {
    const raw = window.localStorage.getItem(CLUBS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((name): name is string => typeof name === "string" && name.trim() !== "")
      : [];
  } catch {
    return [];
  }
}

export function clubKey(team: Pick<TeamInfo, "shortName" | "name">): string {
  return (team.shortName || team.name).trim();
}

export function matchInvolvesFollowedClub(match: MatchItem, clubs: string[]): boolean {
  if (clubs.length === 0) return false;
  const set = new Set(clubs.map((c) => c.toLowerCase()));
  return (
    set.has(match.home.shortName.toLowerCase()) ||
    set.has(match.home.name.toLowerCase()) ||
    set.has(match.away.shortName.toLowerCase()) ||
    set.has(match.away.name.toLowerCase())
  );
}

export function usePinnedMatches() {
  const [pinnedIds, setPinnedIds] = useState<number[]>(readPinnedIds);

  useEffect(() => {
    try {
      window.localStorage.setItem(PINNED_KEY, JSON.stringify(pinnedIds));
    } catch {
      // Ignore storage errors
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

export function useFollowedClubs() {
  const [followedClubs, setFollowedClubs] = useState<string[]>(readFollowedClubs);

  useEffect(() => {
    try {
      window.localStorage.setItem(CLUBS_KEY, JSON.stringify(followedClubs));
    } catch {
      // Ignore storage errors
    }
  }, [followedClubs]);

  const isClubFollowed = useCallback(
    (team: Pick<TeamInfo, "shortName" | "name">) => {
      const target = clubKey(team).toLowerCase();
      const full = team.name.trim().toLowerCase();
      return followedClubs.some((c) => {
        const lc = c.toLowerCase();
        return lc === target || lc === full;
      });
    },
    [followedClubs],
  );

  const toggleFollowClub = useCallback((team: Pick<TeamInfo, "shortName" | "name">) => {
    const key = clubKey(team);
    const lcKey = key.toLowerCase();
    const lcFull = team.name.trim().toLowerCase();
    setFollowedClubs((prev) => {
      const exists = prev.some((c) => {
        const lc = c.toLowerCase();
        return lc === lcKey || lc === lcFull;
      });
      if (exists) {
        return prev.filter((c) => {
          const lc = c.toLowerCase();
          return lc !== lcKey && lc !== lcFull;
        });
      }
      return [...prev, key];
    });
  }, []);

  return { followedClubs, isClubFollowed, toggleFollowClub };
}

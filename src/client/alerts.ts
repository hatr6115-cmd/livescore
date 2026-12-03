import { useCallback, useEffect, useRef, useState } from "react";
import { isLive, type MatchItem } from "../shared/types";
import { matchInvolvesFollowedClub } from "./favorites";

const ALERTS_STORAGE_KEY = "eddysports:goal-alerts";
const GOAL_FLASH_MS = 30_000;

function readAlertsEnabled(): boolean {
  try {
    return window.localStorage.getItem(ALERTS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function playGoalChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 crisp two-tone chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.08, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.3);
    });
  } catch {
    // Ignore audio context restrictions
  }
}

function sendGoalNotification(match: MatchItem): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    return;
  }
  const h = match.score.fullTime.home ?? 0;
  const a = match.score.fullTime.away ?? 0;
  try {
    new Notification(`GOAL! ${match.home.shortName} ${h}–${a} ${match.away.shortName}`, {
      body: match.minute ? `${match.minute}' · Live on Eddysports` : "Live on Eddysports",
      icon: "/favicon.svg",
      tag: `goal-${match.id}-${h}-${a}`,
    });
  } catch {
    // Ignore notification delivery failures
  }
}

export function useGoalAlerts(
  matches: MatchItem[],
  pinnedIds: number[],
  followedClubs: string[] = [],
) {
  const [alertsEnabled, setAlertsEnabled] = useState(readAlertsEnabled);
  const [goalFlashMap, setGoalFlashMap] = useState<Record<number, number>>({});
  const prevScoresRef = useRef<Map<number, { home: number | null; away: number | null }>>(
    new Map(),
  );
  const seededRef = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(ALERTS_STORAGE_KEY, alertsEnabled ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
  }, [alertsEnabled]);

  const toggleAlerts = useCallback(async () => {
    if (!alertsEnabled && typeof Notification !== "undefined" && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        // Continue with in-app chime/flash even if browser permission prompt fails
      }
    }
    setAlertsEnabled((prev) => !prev);
  }, [alertsEnabled]);

  useEffect(() => {
    if (matches.length === 0) return;

    const prevMap = prevScoresRef.current;
    const now = Date.now();
    const scoredMatches: MatchItem[] = [];

    for (const m of matches) {
      const currHome = m.score.fullTime.home;
      const currAway = m.score.fullTime.away;
      const prev = prevMap.get(m.id);

      if (
        seededRef.current &&
        prev &&
        isLive(m.status) &&
        currHome !== null &&
        currAway !== null &&
        prev.home !== null &&
        prev.away !== null &&
        (currHome > prev.home || currAway > prev.away)
      ) {
        scoredMatches.push(m);
      }

      prevMap.set(m.id, { home: currHome, away: currAway });
    }

    seededRef.current = true;

    if (scoredMatches.length > 0) {
      setGoalFlashMap((prev) => {
        const next = { ...prev };
        for (const m of scoredMatches) {
          next[m.id] = now + GOAL_FLASH_MS;
        }
        return next;
      });

      if (alertsEnabled) {
        const hasFilters = pinnedIds.length > 0 || followedClubs.length > 0;
        const watched = hasFilters
          ? scoredMatches.filter(
              (m) => pinnedIds.includes(m.id) || matchInvolvesFollowedClub(m, followedClubs),
            )
          : scoredMatches;

        if (watched.length > 0) {
          playGoalChime();
          watched.forEach(sendGoalNotification);
        }
      }
    }
  }, [matches, alertsEnabled, pinnedIds, followedClubs]);

  // Clear expired goal flashes
  useEffect(() => {
    const activeIds = Object.keys(goalFlashMap);
    if (activeIds.length === 0) return;

    const timer = setInterval(() => {
      const now = Date.now();
      setGoalFlashMap((prev) => {
        let changed = false;
        const next: Record<number, number> = {};
        for (const [idStr, expiry] of Object.entries(prev)) {
          if (expiry > now) {
            next[Number(idStr)] = expiry;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 2_000);

    return () => clearInterval(timer);
  }, [goalFlashMap]);

  const isGoalFlash = useCallback(
    (matchId: number) => (goalFlashMap[matchId] ?? 0) > Date.now(),
    [goalFlashMap],
  );

  return { alertsEnabled, toggleAlerts, isGoalFlash };
}

import type { CompetitionCode, ScorerRow, ScorersPayload } from "../shared/types";
import { buildDemoScorers } from "./demo";
import { normalizeTeam, numOrNull, type RawFootballDataTeam } from "./normalizers";

const SCORERS_ENDPOINT = "https://api.football-data.org/v4/competitions";
export const SCORERS_CACHE_TTL_MS = 60_000;

interface RawScorer {
  player?: { name?: string | null; nationality?: string | null } | null;
  team?: RawFootballDataTeam | null;
  playedMatches?: unknown;
  goals?: unknown;
  assists?: unknown;
  penalties?: unknown;
}

interface RawScorersBody {
  scorers?: unknown;
}

export function normalizeScorers(raw: unknown): ScorerRow[] | null {
  const body = raw as RawScorersBody;
  if (!Array.isArray(body?.scorers)) return null;

  const rows: ScorerRow[] = [];
  for (const item of body.scorers as RawScorer[]) {
    const playerName = item?.player?.name?.trim();
    if (!playerName) continue;

    rows.push({
      rank: rows.length + 1,
      player: playerName,
      nationality: item?.player?.nationality?.trim() || null,
      team: normalizeTeam(item?.team),
      playedMatches: numOrNull(item?.playedMatches),
      goals: numOrNull(item?.goals) ?? 0,
      assists: numOrNull(item?.assists),
      penalties: numOrNull(item?.penalties),
    });
  }

  return rows;
}

export interface ScorersDependencies {
  token?: string;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

export interface ScorersResponse {
  payload: ScorersPayload;
  status: 200 | 503;
  cacheControl: string;
}

interface CachedScorers {
  scorers: ScorerRow[];
  fetchedAt: number;
}

export function createScorers(deps: ScorersDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || undefined;

  const cache = new Map<CompetitionCode, CachedScorers>();
  const inFlight = new Map<CompetitionCode, Promise<CachedScorers>>();

  async function fetchUpstream(code: CompetitionCode): Promise<CachedScorers> {
    const res = await fetchImpl(`${SCORERS_ENDPOINT}/${code}/scorers?limit=20`, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }

    const rows = normalizeScorers(await res.json());
    if (!rows) {
      throw new Error("Football-Data.org returned an unexpected payload");
    }

    const entry: CachedScorers = { scorers: rows, fetchedAt: now() };
    cache.set(code, entry);
    return entry;
  }

  function getOrFetch(code: CompetitionCode): Promise<CachedScorers> {
    const existing = inFlight.get(code);
    if (existing) return existing;

    const promise = fetchUpstream(code).finally(() => {
      inFlight.delete(code);
    });
    inFlight.set(code, promise);
    return promise;
  }

  async function getScorers(
    code: CompetitionCode,
    forceFresh = false,
  ): Promise<ScorersResponse> {
    if (!token) {
      return {
        payload: {
          state: "demo",
          competition: code,
          scorers: buildDemoScorers(code),
          fetchedAt: null,
          message: "Sample top scorers — no live data is connected.",
        },
        status: 200,
        cacheControl: forceFresh ? "no-store" : "public, s-maxage=60, stale-while-revalidate=180",
      };
    }

    const currentMs = now();
    const cached = cache.get(code);
    const maxAge = forceFresh ? 3_000 : SCORERS_CACHE_TTL_MS;

    if (cached && currentMs - cached.fetchedAt < maxAge) {
      return {
        payload: {
          state: "live",
          competition: code,
          scorers: cached.scorers,
          fetchedAt: new Date(cached.fetchedAt).toISOString(),
          message: "Top scorers from Football-Data.org.",
        },
        status: 200,
        cacheControl: forceFresh ? "no-store" : "public, s-maxage=60, stale-while-revalidate=180",
      };
    }

    try {
      const entry = await getOrFetch(code);
      return {
        payload: {
          state: "live",
          competition: code,
          scorers: entry.scorers,
          fetchedAt: new Date(entry.fetchedAt).toISOString(),
          message: "Top scorers from Football-Data.org.",
        },
        status: 200,
        cacheControl: forceFresh ? "no-store" : "public, s-maxage=60, stale-while-revalidate=180",
      };
    } catch (err) {
      if (cached) {
        return {
          payload: {
            state: "cached",
            competition: code,
            scorers: cached.scorers,
            fetchedAt: new Date(cached.fetchedAt).toISOString(),
            message: "Showing last saved top scorers.",
          },
          status: 200,
          cacheControl: "no-store",
        };
      }
      return {
        payload: {
          state: "unavailable",
          competition: code,
          scorers: [],
          fetchedAt: null,
          message: "Top scorers are unavailable right now.",
          error: err instanceof Error ? err.message : "Unknown upstream error",
        },
        status: 503,
        cacheControl: "no-store",
      };
    }
  }

  return {
    getScorers,
    mode: () => (token ? "live" : "demo") as "live" | "demo",
  };
}

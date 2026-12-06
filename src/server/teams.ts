import type { ClubDetail, ClubDetailPayload, LineupPlayer, MatchItem } from "../shared/types";
import { normalizeMatch } from "./feed";
import { numOrNull } from "./normalizers";

const TEAMS_ENDPOINT = "https://api.football-data.org/v4/teams";
const TEAM_CACHE_TTL_MS = 60_000;

interface RawTeamResponse {
  id?: unknown;
  name?: string | null;
  shortName?: string | null;
  crest?: string | null;
  venue?: string | null;
  founded?: unknown;
  clubColors?: string | null;
  coach?: { name?: string | null } | null;
  squad?: Array<{
    id?: unknown;
    name?: string | null;
    position?: string | null;
    shirtNumber?: unknown;
  }>;
}

interface RawTeamMatchesResponse {
  matches?: unknown;
}

interface CachedClub {
  club: ClubDetail;
  fetchedAt: number;
}

export interface TeamsDependencies {
  token?: string;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

export function createTeams(deps: TeamsDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || undefined;

  const cache = new Map<number, CachedClub>();
  const inFlight = new Map<number, Promise<CachedClub>>();

  async function fetchUpstream(teamId: number): Promise<CachedClub> {
    const headers = {
      "X-Auth-Token": token ?? "",
      Accept: "application/json",
    };

    const [teamRes, finishedRes, scheduledRes] = await Promise.all([
      fetchImpl(`${TEAMS_ENDPOINT}/${teamId}`, {
        headers,
        signal: AbortSignal.timeout(8_000),
      }),
      fetchImpl(`${TEAMS_ENDPOINT}/${teamId}/matches?status=FINISHED&limit=6`, {
        headers,
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null),
      fetchImpl(`${TEAMS_ENDPOINT}/${teamId}/matches?status=SCHEDULED&limit=4`, {
        headers,
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null),
    ]);

    if (!teamRes.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${teamRes.status}`);
    }

    const rawTeam = (await teamRes.json()) as RawTeamResponse;
    const matchMap = new Map<number, MatchItem>();
    for (const res of [finishedRes, scheduledRes]) {
      if (!res || !res.ok) continue;
      const rawMatches = (await res.json()) as RawTeamMatchesResponse;
      if (Array.isArray(rawMatches?.matches)) {
        for (const item of rawMatches.matches) {
          const normalized = normalizeMatch(item);
          if (normalized) matchMap.set(normalized.id, normalized);
        }
      }
    }
    const matches = Array.from(matchMap.values());

    const squad: LineupPlayer[] = Array.isArray(rawTeam?.squad)
      ? rawTeam.squad
          .filter((p) => typeof p?.name === "string" && p.name.trim() !== "")
          .map((p) => ({
            id: numOrNull(p.id),
            name: p.name!.trim(),
            position: typeof p.position === "string" && p.position.trim() !== "" ? p.position.trim() : null,
            shirtNumber: numOrNull(p.shirtNumber),
          }))
      : [];

    const name = rawTeam?.name?.trim() || rawTeam?.shortName?.trim() || "Unknown club";
    const club: ClubDetail = {
      id: numOrNull(rawTeam?.id) ?? teamId,
      name,
      shortName: rawTeam?.shortName?.trim() || name,
      crest:
        typeof rawTeam?.crest === "string" && rawTeam.crest.startsWith("https://")
          ? rawTeam.crest
          : null,
      venue: rawTeam?.venue?.trim() || null,
      founded: numOrNull(rawTeam?.founded),
      clubColors: rawTeam?.clubColors?.trim() || null,
      coach: rawTeam?.coach?.name?.trim() || null,
      squad,
      matches,
    };

    const entry: CachedClub = { club, fetchedAt: now() };
    cache.set(teamId, entry);
    return entry;
  }

  async function getTeamDetail(
    teamId: number,
  ): Promise<{ payload: ClubDetailPayload; status: 200; cacheControl: string }> {
    if (!token) {
      return {
        payload: { state: "demo", club: null },
        status: 200,
        cacheControl: "no-store",
      };
    }

    const currentMs = now();
    const cached = cache.get(teamId);
    if (cached && currentMs - cached.fetchedAt < TEAM_CACHE_TTL_MS) {
      return {
        payload: { state: "live", club: cached.club },
        status: 200,
        cacheControl: "public, s-maxage=60, stale-while-revalidate=180",
      };
    }

    try {
      let pending = inFlight.get(teamId);
      if (!pending) {
        pending = fetchUpstream(teamId).finally(() => {
          inFlight.delete(teamId);
        });
        inFlight.set(teamId, pending);
      }
      const entry = await pending;
      return {
        payload: { state: "live", club: entry.club },
        status: 200,
        cacheControl: "public, s-maxage=60, stale-while-revalidate=180",
      };
    } catch {
      return {
        payload: {
          state: cached ? "live" : "unavailable",
          club: cached?.club ?? null,
        },
        status: 200,
        cacheControl: "no-store",
      };
    }
  }

  return { getTeamDetail };
}

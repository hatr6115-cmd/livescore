import { COMPETITION_BY_CODE } from "../shared/competitions";
import type {
  CompetitionCode,
  CompetitionTable,
  FormResult,
  StandingRow,
  StandingsPayload,
} from "../shared/types";
import { buildDemoStandings } from "./demo";
import { normalizeTeam, numOrNull, type RawFootballDataTeam } from "./normalizers";

const STANDINGS_ENDPOINT = "https://api.football-data.org/v4/competitions";

export const STANDINGS_CACHE_TTL_MS = 30_000;

interface RawStandingRow {
  position?: unknown;
  playedGames?: unknown;
  won?: unknown;
  draw?: unknown;
  lost?: unknown;
  points?: unknown;
  goalsFor?: unknown;
  goalsAgainst?: unknown;
  goalDifference?: unknown;
  form?: unknown;
  team?: RawFootballDataTeam | null;
}

interface RawStandingGroup {
  type?: string;
  table?: unknown;
}

interface RawStandingsBody {
  competition?: { name?: string };
  standings?: RawStandingGroup[];
}

export function normalizeTable(raw: unknown, code: CompetitionCode): CompetitionTable | null {
  const body = raw as RawStandingsBody;
  const groups = Array.isArray(body?.standings) ? body.standings : [];
  const totalGroup = groups.find((g) => g.type === "TABLE") ?? groups[0];
  const rawRows = Array.isArray(totalGroup?.table) ? (totalGroup.table as RawStandingRow[]) : [];

  const table: StandingRow[] = [];
  for (const row of rawRows) {
    if (!row?.team) continue;
    const goalsFor = numOrNull(row.goalsFor) ?? 0;
    const goalsAgainst = numOrNull(row.goalsAgainst) ?? 0;

    const form: FormResult[] =
      typeof row.form === "string"
        ? row.form
            .split(",")
            .map((item) => item.trim())
            .filter((item): item is FormResult => item === "W" || item === "D" || item === "L")
        : [];

    table.push({
      position: numOrNull(row.position) ?? table.length + 1,
      team: normalizeTeam(row.team),
      played: numOrNull(row.playedGames) ?? 0,
      won: numOrNull(row.won) ?? 0,
      drawn: numOrNull(row.draw) ?? 0,
      lost: numOrNull(row.lost) ?? 0,
      points: numOrNull(row.points) ?? 0,
      goalsFor,
      goalsAgainst,
      goalDifference: numOrNull(row.goalDifference) ?? goalsFor - goalsAgainst,
      form,
    });
  }

  if (table.length === 0) return null;

  const name = COMPETITION_BY_CODE[code]?.name ?? body?.competition?.name ?? code;
  return { competition: code, name, table };
}

export interface StandingsDependencies {
  token?: string;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

export interface StandingsResponse {
  payload: StandingsPayload;
  status: 200 | 503;
  cacheControl: string;
}

interface CachedStanding {
  table: CompetitionTable;
  fetchedAt: number;
}

export function createStandings(deps: StandingsDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || undefined;

  const cache = new Map<CompetitionCode, CachedStanding>();
  const inFlight = new Map<CompetitionCode, Promise<CompetitionTable>>();

  async function fetchCompetition(code: CompetitionCode): Promise<CompetitionTable> {
    const res = await fetchImpl(`${STANDINGS_ENDPOINT}/${code}/standings`, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }

    const table = normalizeTable(await res.json(), code);
    if (!table) {
      throw new Error("Football-Data.org returned an unexpected payload");
    }

    cache.set(code, { table, fetchedAt: now() });
    return table;
  }

  function getOrFetch(code: CompetitionCode): Promise<CompetitionTable> {
    const existing = inFlight.get(code);
    if (existing) return existing;

    const promise = fetchCompetition(code).finally(() => {
      inFlight.delete(code);
    });
    inFlight.set(code, promise);
    return promise;
  }

  async function getStandings(
    codes: CompetitionCode[],
    forceFresh = false,
  ): Promise<StandingsResponse> {
    if (!token) {
      return {
        payload: {
          state: "demo",
          tables: buildDemoStandings(codes),
          fetchedAt: null,
          message: "Sample standings — no live data is connected.",
        },
        status: 200,
        cacheControl: "no-store",
      };
    }

    const currentMs = now();
    const tables: CompetitionTable[] = [];
    let usedCache = false;
    let uncachedError: string | null = null;
    const maxCacheAge = forceFresh ? 3_000 : STANDINGS_CACHE_TTL_MS;

    await Promise.all(
      codes.map(async (code) => {
        const entry = cache.get(code);
        if (entry && currentMs - entry.fetchedAt < maxCacheAge) {
          tables.push(entry.table);
          return;
        }
        try {
          tables.push(await getOrFetch(code));
        } catch (err) {
          if (entry) {
            usedCache = true;
            tables.push(entry.table);
          } else {
            uncachedError = err instanceof Error ? err.message : "Unknown upstream error";
          }
        }
      }),
    );

    if (uncachedError) {
      return {
        payload: {
          state: "unavailable",
          tables: [],
          fetchedAt: null,
          message: "Standings are unavailable right now.",
          error: uncachedError,
        },
        status: 503,
        cacheControl: "no-store",
      };
    }

    tables.sort((a, b) => codes.indexOf(a.competition) - codes.indexOf(b.competition));
    const latestFetchedAt = Math.max(...codes.map((code) => cache.get(code)?.fetchedAt ?? 0));

    return {
      payload: {
        state: usedCache ? "cached" : "live",
        tables,
        fetchedAt: new Date(latestFetchedAt).toISOString(),
        message: usedCache
          ? "The upstream feed is unavailable — showing the last successful update."
          : "League tables from Football-Data.org.",
      },
      status: 200,
      cacheControl: forceFresh || usedCache ? "no-store" : "public, s-maxage=30, stale-while-revalidate=90",
    };
  }

  return {
    getStandings,
    mode: () => (token ? "live" : "demo") as "live" | "demo",
  };
}

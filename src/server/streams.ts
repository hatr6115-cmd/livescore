import type {
  StreamFormat,
  StreamLeague,
  StreamMatch,
  StreamServer,
  StreamsPayload,
} from "../shared/types";

const RAPIDAPI_HOST = "football-live-streaming-api.p.rapidapi.com";
const STREAMS_BASE = `https://${RAPIDAPI_HOST}`;
export const STREAMS_CACHE_TTL_MS = 8_000;
export const STREAMS_FORCE_MIN_AGE_MS = 2_000;

interface RawServer {
  name?: unknown;
  url?: unknown;
  type?: unknown;
}

interface RawMatch {
  match_time?: unknown;
  match_status?: unknown;
  home_team_name?: unknown;
  home_team_logo?: unknown;
  homeTeamScore?: unknown;
  away_team_name?: unknown;
  away_team_logo?: unknown;
  awayTeamScore?: unknown;
  league_name?: unknown;
  league_logo?: unknown;
  servers?: unknown;
}

interface RawLeague {
  name?: unknown;
  logo?: unknown;
  matches?: unknown;
  live?: unknown;
  upcoming?: unknown;
}

function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return null;
}

function detectFormat(url: string): StreamFormat {
  const clean = url.split("?")[0].split("|")[0].toLowerCase();
  if (clean.endsWith(".m3u8")) return "hls";
  if (clean.endsWith(".flv")) return "flv";
  if (clean.endsWith(".mpd")) return "dash";
  return "other";
}

function serverPriority(s: StreamServer): number {
  if (s.format === "hls" && s.type === "direct") return 0;
  if (s.format === "hls") return 1;
  if (s.format === "dash") return 2;
  if (s.format === "flv") return 3;
  return 4;
}

export function normalizeStreamServer(raw: unknown, idx: number): StreamServer | null {
  const s = raw as RawServer;
  if (typeof s?.url !== "string" || s.url.trim() === "") return null;

  // Strip ClearKey metadata suffix (`|drmScheme=...`) if present
  const cleanUrl = s.url.split("|")[0].trim();
  if (!cleanUrl.startsWith("https://") && !cleanUrl.startsWith("http://")) {
    return null;
  }

  const format = detectFormat(cleanUrl);
  const type = typeof s.type === "string" && s.type.trim() !== "" ? s.type.trim() : "direct";

  return {
    name: typeof s.name === "string" && s.name.trim() !== "" ? s.name.trim() : `Server ${idx + 1}`,
    url: cleanUrl,
    type,
    format,
    playable: format === "hls",
  };
}

export function normalizeStreamMatch(raw: unknown, idx: number): StreamMatch | null {
  const m = raw as RawMatch;
  const homeName = typeof m?.home_team_name === "string" ? m.home_team_name.trim() : "";
  const awayName = typeof m?.away_team_name === "string" ? m.away_team_name.trim() : "";
  if (!homeName || !awayName) return null;

  const epochSec = typeof m.match_time === "number" ? m.match_time : Number(m.match_time);
  const matchTime = Number.isFinite(epochSec) && epochSec > 0
    ? new Date(epochSec * 1000).toISOString()
    : new Date().toISOString();

  const rawStatus = typeof m.match_status === "string" ? m.match_status.toLowerCase() : "vs";
  const status: StreamMatch["status"] =
    rawStatus === "live" ? "live" : rawStatus === "finished" || rawStatus === "ft" ? "finished" : "upcoming";

  const servers = Array.isArray(m.servers)
    ? m.servers
        .map((s, i) => normalizeStreamServer(s, i))
        .filter((s): s is StreamServer => s !== null)
        .sort((a, b) => serverPriority(a) - serverPriority(b))
    : [];

  const homeScore =
    typeof m.homeTeamScore === "string" && m.homeTeamScore.trim() !== ""
      ? m.homeTeamScore.trim()
      : typeof m.homeTeamScore === "number"
        ? String(m.homeTeamScore)
        : null;
  const awayScore =
    typeof m.awayTeamScore === "string" && m.awayTeamScore.trim() !== ""
      ? m.awayTeamScore.trim()
      : typeof m.awayTeamScore === "number"
        ? String(m.awayTeamScore)
        : null;

  const leagueName =
    typeof m.league_name === "string" && m.league_name.trim() !== ""
      ? m.league_name.trim()
      : "Football";

  return {
    id: `${epochSec || idx}-${homeName.toLowerCase().replace(/\W+/g, "")}-${awayName.toLowerCase().replace(/\W+/g, "")}`,
    matchTime,
    status,
    leagueName,
    leagueLogo: safeHttpsUrl(m.league_logo),
    home: {
      name: homeName,
      logo: safeHttpsUrl(m.home_team_logo),
      score: status === "upcoming" ? null : homeScore,
    },
    away: {
      name: awayName,
      logo: safeHttpsUrl(m.away_team_logo),
      score: status === "upcoming" ? null : awayScore,
    },
    servers,
  };
}

export function normalizeStreamLeagues(raw: unknown): StreamLeague[] {
  if (!Array.isArray(raw)) return [];
  const leagues: StreamLeague[] = [];

  for (const item of raw as RawLeague[]) {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    if (!name) continue;
    leagues.push({
      name,
      logo: safeHttpsUrl(item.logo),
      matches: typeof item.matches === "number" ? item.matches : 0,
      live: typeof item.live === "number" ? item.live : 0,
      upcoming: typeof item.upcoming === "number" ? item.upcoming : 0,
    });
  }

  return leagues;
}

export interface StreamsDependencies {
  apiKey?: string;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

interface CachedStreams {
  matches: StreamMatch[];
  leagues: StreamLeague[];
  fetchedAt: number;
}

export function createStreams(deps: StreamsDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const apiKey = deps.apiKey?.trim() || undefined;

  let cache: CachedStreams | null = null;
  let inFlight: Promise<CachedStreams> | null = null;

  async function fetchUpstream(): Promise<CachedStreams> {
    const headers = {
      "x-rapidapi-key": apiKey ?? "",
      "x-rapidapi-host": RAPIDAPI_HOST,
      Accept: "application/json",
    };

    const [matchesRes, leaguesRes] = await Promise.all([
      fetchImpl(`${STREAMS_BASE}/matches?popular=true`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      }),
      fetchImpl(`${STREAMS_BASE}/leagues?popular=true`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null),
    ]);

    if (!matchesRes.ok) {
      throw new Error(`Streaming API responded with HTTP ${matchesRes.status}`);
    }

    const matchesBody = (await matchesRes.json()) as { matches?: unknown };
    if (!Array.isArray(matchesBody?.matches)) {
      throw new Error("Streaming API returned an unexpected payload");
    }

    const matches = matchesBody.matches
      .map((m, i) => normalizeStreamMatch(m, i))
      .filter((m): m is StreamMatch => m !== null)
      .sort((a, b) => {
        if (a.status === "live" && b.status !== "live") return -1;
        if (a.status !== "live" && b.status === "live") return 1;
        return Date.parse(a.matchTime) - Date.parse(b.matchTime);
      });

    let leagues: StreamLeague[] = [];
    if (leaguesRes && leaguesRes.ok) {
      const leaguesBody = (await leaguesRes.json()) as { leagues?: unknown };
      leagues = normalizeStreamLeagues(leaguesBody?.leagues);
    }

    const entry: CachedStreams = { matches, leagues, fetchedAt: now() };
    cache = entry;
    return entry;
  }

  async function getStreams(
    forceFresh = false,
  ): Promise<{ payload: StreamsPayload; status: 200 | 503; cacheControl: string }> {
    if (!apiKey) {
      return {
        payload: {
          state: "unconfigured",
          matches: [],
          leagues: [],
          fetchedAt: null,
          message: "Live streaming API key is not configured on the server.",
        },
        status: 200,
        cacheControl: "no-store",
      };
    }

    const currentMs = now();
    const maxAge = forceFresh ? STREAMS_FORCE_MIN_AGE_MS : STREAMS_CACHE_TTL_MS;

    if (cache && currentMs - cache.fetchedAt < maxAge) {
      return {
        payload: {
          state: "live",
          matches: cache.matches,
          leagues: cache.leagues,
          fetchedAt: new Date(cache.fetchedAt).toISOString(),
          message: "Live streams ready.",
        },
        status: 200,
        cacheControl: "no-store",
      };
    }

    try {
      const entry = await (inFlight ??= fetchUpstream().finally(() => {
        inFlight = null;
      }));
      return {
        payload: {
          state: "live",
          matches: entry.matches,
          leagues: entry.leagues,
          fetchedAt: new Date(entry.fetchedAt).toISOString(),
          message: "Live streams ready.",
        },
        status: 200,
        cacheControl: "no-store",
      };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Unknown upstream error";
      if (cache) {
        return {
          payload: {
            state: "cached",
            matches: cache.matches,
            leagues: cache.leagues,
            fetchedAt: new Date(cache.fetchedAt).toISOString(),
            message: "Showing last saved stream list.",
            error: errorMessage,
          },
          status: 200,
          cacheControl: "no-store",
        };
      }

      return {
        payload: {
          state: "unavailable",
          matches: [],
          leagues: [],
          fetchedAt: null,
          message: "Live streams are unavailable right now.",
          error: errorMessage,
        },
        status: 503,
        cacheControl: "no-store",
      };
    }
  }

  return {
    getStreams,
    mode: () => (apiKey ? "live" : "unconfigured") as "live" | "unconfigured",
  };
}

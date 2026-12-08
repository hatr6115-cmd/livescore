import type {
  StreamFormat,
  StreamLeague,
  StreamMatch,
  StreamServer,
  StreamsPayload,
} from "../shared/types";

const RAPIDAPI_HOST = "football-live-streaming-api.p.rapidapi.com";
const STREAMS_BASE = `https://${RAPIDAPI_HOST}`;

// RapidAPI free tier allows 50 requests/day (~2/hour). Cache stream server lists
// for 20 minutes on server + CDN; live scores still refresh every 10s via Football-Data.org.
export const STREAMS_CACHE_TTL_MS = 20 * 60_000;
export const STREAMS_FORCE_MIN_AGE_MS = 2 * 60_000;
const RATE_LIMIT_BACKOFF_MS = 5 * 60_000;
const LIVE_KICKOFF_GRACE_MS = 5 * 60_000;
const MAX_MATCH_DURATION_MS = 150 * 60_000;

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

export function normalizeStreamMatch(raw: unknown, idx: number, nowMs = Date.now()): StreamMatch | null {
  const m = raw as RawMatch;
  const homeName = typeof m?.home_team_name === "string" ? m.home_team_name.trim() : "";
  const awayName = typeof m?.away_team_name === "string" ? m.away_team_name.trim() : "";
  if (!homeName || !awayName) return null;

  const epochSec = typeof m.match_time === "number" ? m.match_time : Number(m.match_time);
  const matchTime =
    Number.isFinite(epochSec) && epochSec > 0
      ? new Date(epochSec * 1000).toISOString()
      : new Date().toISOString();

  const rawStatus = typeof m.match_status === "string" ? m.match_status.toLowerCase().trim() : "vs";
  const kickoffMs = Number.isFinite(epochSec) ? epochSec * 1_000 : Number.POSITIVE_INFINITY;
  const isFuture = kickoffMs > nowMs + LIVE_KICKOFF_GRACE_MS;
  const isPlausiblyLive =
    kickoffMs <= nowMs + LIVE_KICKOFF_GRACE_MS &&
    kickoffMs + MAX_MATCH_DURATION_MS >= nowMs;
  const status: StreamMatch["status"] =
    (rawStatus === "live" || rawStatus === "in_play" || rawStatus === "in play") && isPlausiblyLive
      ? "live"
      : (rawStatus === "finished" || rawStatus === "ft") && !isFuture
        ? "finished"
        : "upcoming";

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

export function deriveLeaguesFromMatches(matches: StreamMatch[]): StreamLeague[] {
  const byLeague = new Map<string, StreamLeague>();
  for (const m of matches) {
    const existing = byLeague.get(m.leagueName);
    if (!existing) {
      byLeague.set(m.leagueName, {
        name: m.leagueName,
        logo: m.leagueLogo,
        matches: 1,
        live: m.status === "live" ? 1 : 0,
        upcoming: m.status === "upcoming" ? 1 : 0,
      });
    } else {
      existing.matches++;
      if (m.status === "live") existing.live++;
      else if (m.status === "upcoming") existing.upcoming++;
      if (!existing.logo && m.leagueLogo) existing.logo = m.leagueLogo;
    }
  }
  return Array.from(byLeague.values()).sort(
    (a, b) => b.live - a.live || b.matches - a.matches,
  );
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

class RateLimitError extends Error {
  readonly retryAfterMs: number;
  constructor(message: string, retryAfterMs: number) {
    super(message);
    this.retryAfterMs = retryAfterMs;
  }
}

export function createStreams(deps: StreamsDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const apiKey = deps.apiKey?.trim() || undefined;

  let cache: CachedStreams | null = null;
  let inFlight: Promise<CachedStreams> | null = null;
  let rateLimitedUntil = 0;
  let lastRateLimitMsg = "";

  async function fetchUpstream(): Promise<CachedStreams> {
    const headers = {
      "x-rapidapi-key": apiKey ?? "",
      "x-rapidapi-host": RAPIDAPI_HOST,
      Accept: "application/json",
    };

    // Single RapidAPI call only (leagues are derived from matches to save 50% quota)
    const matchesRes = await fetchImpl(`${STREAMS_BASE}/matches?popular=true`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });

    if (matchesRes.status === 429) {
      const resetSec = Number(matchesRes.headers.get("x-ratelimit-requests-reset"));
      const retryMs =
        Number.isFinite(resetSec) && resetSec > 0
          ? Math.min(resetSec * 1000, 15 * 60_000)
          : RATE_LIMIT_BACKOFF_MS;
      const hours =
        Number.isFinite(resetSec) && resetSec > 0
          ? ` (quota resets in ~${Math.max(1, Math.ceil(resetSec / 3600))}h)`
          : "";
      throw new RateLimitError(
        `Daily RapidAPI stream quota reached (HTTP 429)${hours}.`,
        retryMs,
      );
    }

    if (!matchesRes.ok) {
      throw new Error(`Streaming API responded with HTTP ${matchesRes.status}`);
    }

    const matchesBody = (await matchesRes.json()) as { matches?: unknown };
    if (!Array.isArray(matchesBody?.matches)) {
      throw new Error("Streaming API returned an unexpected payload");
    }

    const matches = matchesBody.matches
      .map((m, i) => normalizeStreamMatch(m, i, now()))
      .filter((m): m is StreamMatch => m !== null)
      .sort((a, b) => {
        if (a.status === "live" && b.status !== "live") return -1;
        if (a.status !== "live" && b.status === "live") return 1;
        return Date.parse(a.matchTime) - Date.parse(b.matchTime);
      });

    const leagues = deriveLeaguesFromMatches(matches);
    const entry: CachedStreams = { matches, leagues, fetchedAt: now() };
    cache = entry;
    rateLimitedUntil = 0;
    lastRateLimitMsg = "";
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
    const cdnCacheControl = "public, s-maxage=900, stale-while-revalidate=1800";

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
        cacheControl: cdnCacheControl,
      };
    }

    if (currentMs < rateLimitedUntil) {
      if (cache) {
        return {
          payload: {
            state: "cached",
            matches: cache.matches,
            leagues: cache.leagues,
            fetchedAt: new Date(cache.fetchedAt).toISOString(),
            message: "Showing cached stream links while RapidAPI quota resets.",
            error: lastRateLimitMsg,
          },
          status: 200,
          cacheControl: "public, s-maxage=300",
        };
      }
      return {
        payload: {
          state: "unavailable",
          matches: [],
          leagues: [],
          fetchedAt: null,
          message: "Live streams are temporarily rate-limited.",
          error: lastRateLimitMsg,
        },
        status: 503,
        cacheControl: "public, s-maxage=120",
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
        cacheControl: cdnCacheControl,
      };
    } catch (err) {
      if (err instanceof RateLimitError) {
        rateLimitedUntil = currentMs + err.retryAfterMs;
        lastRateLimitMsg = err.message;
      }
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
          cacheControl: "public, s-maxage=300",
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
        cacheControl: err instanceof RateLimitError ? "public, s-maxage=120" : "no-store",
      };
    }
  }

  return {
    getStreams,
    mode: () => (apiKey ? "live" : "unconfigured") as "live" | "unconfigured",
  };
}

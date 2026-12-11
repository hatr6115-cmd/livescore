import { COMPETITION_CODES, isCompetitionCode } from "../shared/competitions";
import { addDaysKey, dateKeyAtOffset } from "../shared/dates";
import type {
  HeadToHeadPayload,
  HeadToHeadSummary,
  LineupPlayer,
  MatchBooking,
  MatchDetail,
  MatchDetailPayload,
  MatchesPayload,
  MatchGoal,
  MatchInjury,
  MatchItem,
  MatchStatus,
  MatchSubstitution,
  TeamLineup,
} from "../shared/types";
import { buildDemoMatches } from "./demo";
import { createEspnEnricher } from "./espn";
import { normalizeTeam, numOrNull, type RawFootballDataTeam } from "./normalizers";

const MATCHES_ENDPOINT = "https://api.football-data.org/v4/matches";

export const CACHE_TTL_MS = 15_000;
export const FORCE_REFRESH_MIN_AGE_MS = 2_000;
export const WINDOW_PAST_DAYS = 21;
export const WINDOW_FUTURE_DAYS = 4;

const UPSTREAM_PAST_DAYS = 3;
const UPSTREAM_FUTURE_DAYS = 5;
const HISTORY_CACHE_TTL_MS = 60 * 60_000;

const VALID_STATUSES = new Set<MatchStatus>([
  "SCHEDULED",
  "TIMED",
  "IN_PLAY",
  "PAUSED",
  "FINISHED",
  "POSTPONED",
  "SUSPENDED",
  "CANCELLED",
  "AWARDED",
]);

interface RawLineupEntry {
  id?: unknown;
  name?: string | null;
  position?: string | null;
  shirtNumber?: unknown;
}

interface RawMatchTeamExtended extends RawFootballDataTeam {
  formation?: string | null;
  coach?: { name?: string | null } | null;
  lineup?: RawLineupEntry[];
  bench?: RawLineupEntry[];
}

interface RawMatch {
  id?: unknown;
  utcDate?: unknown;
  status?: unknown;
  minute?: unknown;
  matchday?: unknown;
  stage?: string | null;
  group?: string | null;
  venue?: string | null;
  attendance?: unknown;
  competition?: { code?: string };
  homeTeam?: RawMatchTeamExtended;
  awayTeam?: RawMatchTeamExtended;
  score?: {
    fullTime?: { home?: unknown; away?: unknown };
    halfTime?: { home?: unknown; away?: unknown } | null;
  };
  referees?: Array<{ name?: string | null; type?: string | null }>;
  goals?: Array<{
    minute?: unknown;
    injuryTime?: unknown;
    type?: string | null;
    team?: { name?: string | null; shortName?: string | null } | null;
    scorer?: { name?: string | null } | null;
    assist?: { name?: string | null } | null;
  }>;
  bookings?: Array<{
    minute?: unknown;
    card?: string | null;
    team?: { name?: string | null; shortName?: string | null } | null;
    player?: { name?: string | null } | null;
  }>;
  substitutions?: Array<{
    minute?: unknown;
    team?: { name?: string | null; shortName?: string | null } | null;
    playerOut?: { name?: string | null } | null;
    playerIn?: { name?: string | null } | null;
  }>;
  injuries?: Array<{
    player?: { name?: string | null } | string | null;
    team?: { name?: string | null; shortName?: string | null } | null;
    reason?: string | null;
  }>;
}

export function normalizeMatch(raw: unknown): MatchItem | null {
  const m = raw as RawMatch;
  const code = m?.competition?.code;
  if (
    typeof m?.id !== "number" ||
    typeof m.utcDate !== "string" ||
    !code ||
    !isCompetitionCode(code) ||
    Number.isNaN(Date.parse(m.utcDate))
  ) {
    return null;
  }

  const status: MatchStatus =
    typeof m.status === "string" && VALID_STATUSES.has(m.status as MatchStatus)
      ? (m.status as MatchStatus)
      : "SCHEDULED";
  const halfTime = m.score?.halfTime;

  return {
    id: m.id,
    competition: code,
    utcDate: m.utcDate,
    status,
    minute: numOrNull(m.minute),
    matchday: numOrNull(m.matchday),
    stage: m.stage ?? null,
    group: m.group ?? null,
    venue: m.venue ?? null,
    home: normalizeTeam(m.homeTeam),
    away: normalizeTeam(m.awayTeam),
    score: {
      fullTime: {
        home: numOrNull(m.score?.fullTime?.home),
        away: numOrNull(m.score?.fullTime?.away),
      },
      halfTime: halfTime
        ? {
            home: numOrNull(halfTime.home),
            away: numOrNull(halfTime.away),
          }
        : null,
    },
  };
}

function normalizeLineupEntries(entries?: RawLineupEntry[]): LineupPlayer[] {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((p) => typeof p?.name === "string" && p.name.trim() !== "")
    .map((p) => ({
      id: numOrNull(p.id),
      name: p.name!.trim(),
      position: typeof p.position === "string" && p.position.trim() !== "" ? p.position.trim() : null,
      shirtNumber: numOrNull(p.shirtNumber),
    }));
}

function normalizeTeamLineup(team?: RawMatchTeamExtended | null): TeamLineup | null {
  if (!team) return null;
  const coach = team.coach?.name?.trim() || null;
  const formation = typeof team.formation === "string" && team.formation.trim() !== "" ? team.formation.trim() : null;
  const lineup = normalizeLineupEntries(team.lineup);
  const bench = normalizeLineupEntries(team.bench);
  if (!coach && !formation && lineup.length === 0 && bench.length === 0) return null;
  return { coach, formation, lineup, bench };
}

function normalizeMatchDetail(raw: unknown, fallbackId: number): MatchDetail {
  const m = raw as RawMatch;
  const referees = Array.isArray(m?.referees)
    ? m.referees
        .filter((r) => typeof r?.name === "string" && r.name.trim() !== "")
        .map((r) => r.name!.trim())
    : [];

  const goals: MatchGoal[] = Array.isArray(m?.goals)
    ? m.goals
        .filter((g) => g != null)
        .map((g) => ({
          minute: numOrNull(g.minute),
          injuryTime: numOrNull(g.injuryTime),
          type: g.type?.trim() || "REGULAR",
          team: g.team?.shortName?.trim() || g.team?.name?.trim() || null,
          scorer: g.scorer?.name?.trim() || "",
          assist: g.assist?.name?.trim() || null,
        }))
    : [];

  const bookings: MatchBooking[] = Array.isArray(m?.bookings)
    ? m.bookings
        .filter((b) => typeof b?.player?.name === "string" && b.player.name.trim() !== "")
        .map((b) => ({
          minute: numOrNull(b.minute),
          card: b.card?.trim() || "YELLOW",
          team: b.team?.shortName?.trim() || b.team?.name?.trim() || null,
          player: b.player!.name!.trim(),
        }))
    : [];

  const substitutions: MatchSubstitution[] = Array.isArray(m?.substitutions)
    ? m.substitutions
        .filter(
          (s) =>
            typeof s?.playerOut?.name === "string" &&
            s.playerOut.name.trim() !== "" &&
            typeof s?.playerIn?.name === "string" &&
            s.playerIn.name.trim() !== "",
        )
        .map((s) => ({
          minute: numOrNull(s.minute),
          team: s.team?.shortName?.trim() || s.team?.name?.trim() || null,
          playerOut: s.playerOut!.name!.trim(),
          playerIn: s.playerIn!.name!.trim(),
        }))
    : [];

  const injuries: MatchInjury[] = Array.isArray(m?.injuries)
    ? m.injuries
        .map((inj) => {
          const playerName =
            typeof inj?.player === "string"
              ? inj.player.trim()
              : typeof inj?.player?.name === "string"
                ? inj.player.name.trim()
                : "";
          if (!playerName) return null;
          return {
            player: playerName,
            team: inj.team?.shortName?.trim() || inj.team?.name?.trim() || null,
            reason: typeof inj.reason === "string" && inj.reason.trim() !== "" ? inj.reason.trim() : null,
          };
        })
        .filter((x): x is MatchInjury => x !== null)
    : [];

  return {
    id: typeof m?.id === "number" ? m.id : fallbackId,
    attendance: numOrNull(m?.attendance),
    venue: typeof m?.venue === "string" && m.venue.trim() !== "" ? m.venue.trim() : null,
    referees,
    goals,
    bookings,
    substitutions,
    homeLineup: normalizeTeamLineup(m?.homeTeam),
    awayLineup: normalizeTeamLineup(m?.awayTeam),
    injuries,
  };
}

function goalTeamKey(team: string | null): string {
  const normalized = (team ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|cf|afc|sc|ac|club)\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return normalized
    .replace(/\bmanchester\b/g, "man")
    .replace(/\butd\b/g, "united")
    .replace(/^barca$/, "barcelona")
    .replace(/^psg$/, "paris saint germain");
}

function sameGoalEvent(a: MatchGoal, b: MatchGoal): boolean {
  if (a.minute === null || b.minute === null || a.minute !== b.minute) return false;
  const teamA = goalTeamKey(a.team);
  const teamB = goalTeamKey(b.team);
  return (
    !teamA ||
    !teamB ||
    teamA === teamB ||
    teamA.includes(teamB) ||
    teamB.includes(teamA) ||
    a.scorer.trim().toLowerCase() === b.scorer.trim().toLowerCase()
  );
}

function mergeGoalEvents(primary: MatchGoal[], fallback: MatchGoal[]): MatchGoal[] {
  const merged = [...primary];
  const matchedPrimary = new Set<number>();

  for (const fallbackGoal of fallback) {
    const duplicateIndex = merged.findIndex(
      (goal, index) => !matchedPrimary.has(index) && sameGoalEvent(goal, fallbackGoal),
    );
    if (duplicateIndex < 0) {
      merged.push(fallbackGoal);
      continue;
    }

    matchedPrimary.add(duplicateIndex);
    const goal = merged[duplicateIndex];
    merged[duplicateIndex] = {
      ...fallbackGoal,
      ...goal,
      minute: goal.minute ?? fallbackGoal.minute,
      injuryTime: goal.injuryTime ?? fallbackGoal.injuryTime,
      type: goal.type === "REGULAR" ? fallbackGoal.type : goal.type,
      team: goal.team ?? fallbackGoal.team,
      scorer: goal.scorer || fallbackGoal.scorer,
      assist: goal.assist ?? fallbackGoal.assist,
    };
  }

  return merged.sort((a, b) => (a.minute ?? Number.MAX_SAFE_INTEGER) - (b.minute ?? Number.MAX_SAFE_INTEGER));
}

function hasIncompleteGoalData(raw: RawMatch, normalized: MatchGoal[]): boolean {
  const rawGoals = Array.isArray(raw.goals) ? raw.goals : [];
  if (
    rawGoals.some(
      (goal) => typeof goal?.scorer?.name !== "string" || goal.scorer.name.trim() === "",
    ) ||
    normalized.length < rawGoals.length
  ) {
    return true;
  }

  const homeScore = numOrNull(raw.score?.fullTime?.home);
  const awayScore = numOrNull(raw.score?.fullTime?.away);
  return homeScore !== null && awayScore !== null && normalized.length < homeScore + awayScore;
}

export interface FeedDependencies {
  token?: string;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

export interface FeedResponse {
  payload: MatchesPayload;
  status: 200 | 503;
  cacheControl: string;
}

export interface MatchDetailResponse {
  payload: MatchDetailPayload;
  status: 200;
  cacheControl: string;
}

export interface MatchDetailFallbackContext {
  competition: MatchItem["competition"];
  utcDate: string;
  homeName: string;
  awayName: string;
  venue?: string | null;
}

interface CachedMatches {
  matches: MatchItem[];
  fetchedAt: number;
  rangeKey: string;
}

interface CachedDetail {
  detail: MatchDetail;
  fetchedAt: number;
}

interface CachedH2H {
  h2h: HeadToHeadSummary;
  fetchedAt: number;
}

const H2H_CACHE_TTL_MS = 60_000;

interface RawH2HBody {
  aggregates?: {
    numberOfMatches?: unknown;
    totalGoals?: unknown;
    homeTeam?: { wins?: unknown; draws?: unknown; losses?: unknown };
  };
  matches?: unknown;
}

function normalizeH2H(raw: unknown): HeadToHeadSummary | null {
  const body = raw as RawH2HBody;
  if (!body || typeof body !== "object") return null;

  const recentMatches = Array.isArray(body.matches)
    ? body.matches.map(normalizeMatch).filter((m): m is MatchItem => m !== null).slice(0, 6)
    : [];

  const agg = body.aggregates;
  const homeWins = numOrNull(agg?.homeTeam?.wins) ?? 0;
  const draws = numOrNull(agg?.homeTeam?.draws) ?? 0;
  const awayWins = numOrNull(agg?.homeTeam?.losses) ?? 0;
  const numberOfMatches = numOrNull(agg?.numberOfMatches) ?? recentMatches.length;
  const totalGoals = numOrNull(agg?.totalGoals) ?? 0;

  if (numberOfMatches === 0 && recentMatches.length === 0) return null;

  return {
    numberOfMatches,
    totalGoals,
    homeWins,
    draws,
    awayWins,
    recentMatches,
  };
}

export function createFeed(deps: FeedDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || undefined;

  let cache: CachedMatches | null = null;
  let inFlight: Promise<CachedMatches> | null = null;
  let upstreamCalls = 0;

  let historyCache: CachedMatches | null = null;
  let historyInFlight: Promise<CachedMatches | null> | null = null;

  const detailCache = new Map<number, CachedDetail>();
  const detailInFlight = new Map<number, Promise<CachedDetail>>();
  const h2hCache = new Map<number, CachedH2H>();
  const h2hInFlight = new Map<number, Promise<CachedH2H | null>>();
  const customDateCache = new Map<string, CachedMatches>();
  const espn = createEspnEnricher(fetchImpl, now);

  function buildRange(utcMs: number) {
    const todayUtc = new Date(utcMs).toISOString().slice(0, 10);
    const dateFrom = addDaysKey(todayUtc, -UPSTREAM_PAST_DAYS);
    const dateTo = addDaysKey(todayUtc, UPSTREAM_FUTURE_DAYS);
    return { dateFrom, dateTo, key: `${dateFrom}..${dateTo}` };
  }

  function buildHistoryRanges(utcMs: number) {
    const todayUtc = new Date(utcMs).toISOString().slice(0, 10);
    // Split into two 10-day windows to respect Football-Data.org's 10-day span cap
    const r1From = addDaysKey(todayUtc, -13);
    const r1To = addDaysKey(todayUtc, -4);
    const r2From = addDaysKey(todayUtc, -22);
    const r2To = addDaysKey(todayUtc, -14);
    return {
      key: `${r2From}..${r1To}`,
      windows: [
        { dateFrom: r1From, dateTo: r1To },
        { dateFrom: r2From, dateTo: r2To },
      ],
    };
  }

  async function fetchWindow(dateFrom: string, dateTo: string): Promise<MatchItem[]> {
    upstreamCalls++;
    const url = `${MATCHES_ENDPOINT}?dateFrom=${dateFrom}&dateTo=${dateTo}&competitions=${COMPETITION_CODES.join(",")}`;
    const res = await fetchImpl(url, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }

    const body = (await res.json()) as { matches?: unknown };
    if (!Array.isArray(body?.matches)) {
      throw new Error("Football-Data.org returned an unexpected payload");
    }

    return body.matches.map(normalizeMatch).filter((m): m is MatchItem => m !== null);
  }

  async function fetchHistory(utcMs: number): Promise<CachedMatches | null> {
    const { key, windows } = buildHistoryRanges(utcMs);
    if (historyCache && historyCache.rangeKey === key && utcMs - historyCache.fetchedAt < HISTORY_CACHE_TTL_MS) {
      return historyCache;
    }

    if (historyInFlight) return historyInFlight;

    historyInFlight = (async () => {
      try {
        const settled = await Promise.allSettled(
          windows.map((w) => fetchWindow(w.dateFrom, w.dateTo)),
        );
        const collected: MatchItem[] = [];
        for (const r of settled) {
          if (r.status === "fulfilled") collected.push(...r.value);
        }
        if (collected.length === 0) return historyCache;
        const entry: CachedMatches = {
          matches: collected,
          fetchedAt: now(),
          rangeKey: key,
        };
        historyCache = entry;
        return entry;
      } catch {
        return historyCache;
      } finally {
        historyInFlight = null;
      }
    })();

    return historyInFlight;
  }

  async function fetchUpstream(range: { dateFrom: string; dateTo: string; key: string }): Promise<CachedMatches> {
    const matches = await fetchWindow(range.dateFrom, range.dateTo);
    const entry: CachedMatches = {
      matches,
      fetchedAt: now(),
      rangeKey: range.key,
    };
    cache = entry;
    return entry;
  }

  function mergeMatchLists(primary: MatchItem[], history: MatchItem[]): MatchItem[] {
    if (history.length === 0) return primary;
    const byId = new Map<number, MatchItem>();
    for (const m of history) byId.set(m.id, m);
    for (const m of primary) byId.set(m.id, m);
    return Array.from(byId.values());
  }

  async function fetchDateMatches(targetDate: string, currentMs: number): Promise<MatchItem[]> {
    const cached = customDateCache.get(targetDate);
    if (cached && currentMs - cached.fetchedAt < 10 * 60_000) {
      return cached.matches;
    }
    try {
      const from = addDaysKey(targetDate, -2);
      const to = addDaysKey(targetDate, 2);
      const matches = await fetchWindow(from, to);
      customDateCache.set(targetDate, { matches, fetchedAt: now(), rangeKey: `${from}..${to}` });
      return matches;
    } catch {
      return cached?.matches ?? [];
    }
  }

  async function getMatches(
    tzOffsetMinutes: number,
    forceFresh = false,
    targetDate?: string,
  ): Promise<FeedResponse> {
    const currentMs = now();
    const today = dateKeyAtOffset(currentMs, tzOffsetMinutes);
    const windowStart = addDaysKey(today, -WINDOW_PAST_DAYS);
    const windowEnd = addDaysKey(today, WINDOW_FUTURE_DAYS);
    const windowMeta = { today, windowStart, windowEnd };

    if (!token) {
      return {
        payload: {
          state: "demo",
          matches: buildDemoMatches({ nowMs: currentMs, tz: tzOffsetMinutes, ...windowMeta }),
          ...windowMeta,
          fetchedAt: null,
          message: "Sample fixtures — demo mode.",
        },
        status: 200,
        cacheControl: "no-store",
      };
    }

    const range = buildRange(currentMs);
    const liveCacheControl = forceFresh
      ? "no-store"
      : "public, s-maxage=15, stale-while-revalidate=120";
    const liveMessage = "Live scores.";

    const validTarget =
      targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate) && (targetDate < windowStart || targetDate > windowEnd)
        ? targetDate
        : null;

    const respond = (
      entry: CachedMatches,
      history: CachedMatches | null,
      extraDateMatches: MatchItem[],
      state: "live" | "cached",
      message: string,
      cacheControl: string,
      error?: string,
    ): FeedResponse => ({
      payload: {
        state,
        matches: mergeMatchLists(
          entry.matches,
          [...(history?.matches ?? []), ...extraDateMatches],
        ),
        ...windowMeta,
        fetchedAt: new Date(entry.fetchedAt).toISOString(),
        message,
        ...(error ? { error } : {}),
      },
      status: 200,
      cacheControl,
    });

    const maxCacheAge = forceFresh ? FORCE_REFRESH_MIN_AGE_MS : CACHE_TTL_MS;
    if (cache && cache.rangeKey === range.key && currentMs - cache.fetchedAt < maxCacheAge) {
      const [history, extraDate] = await Promise.all([
        fetchHistory(currentMs),
        validTarget ? fetchDateMatches(validTarget, currentMs) : Promise.resolve([]),
      ]);
      return respond(cache, history, extraDate, "live", liveMessage, liveCacheControl);
    }

    try {
      const entry = await (inFlight ??= fetchUpstream(range).finally(() => {
        inFlight = null;
      }));
      const [history, extraDate] = await Promise.all([
        fetchHistory(currentMs),
        validTarget ? fetchDateMatches(validTarget, currentMs) : Promise.resolve([]),
      ]);
      return respond(entry, history, extraDate, "live", liveMessage, liveCacheControl);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Unknown upstream error";
      if (cache && cache.rangeKey === range.key) {
        return respond(
          cache,
          historyCache,
          [],
          "cached",
          "Showing the last saved scores.",
          liveCacheControl,
          errorMessage,
        );
      }

      if (errorMessage.includes("429")) {
        const espnMatches = await espn.fetchScoreboardFeed(currentMs).catch(() => []);
        if (espnMatches.length > 0) {
          const fallbackEntry: CachedMatches = {
            matches: espnMatches,
            fetchedAt: now(),
            rangeKey: range.key,
          };
          cache = fallbackEntry;
          return respond(
            fallbackEntry,
            historyCache,
            [],
            "cached",
            "Live scoreboard active.",
            liveCacheControl,
          );
        }
      }

      return {
        payload: {
          state: "unavailable",
          matches: [],
          ...windowMeta,
          fetchedAt: null,
          message: "Scores are unavailable right now.",
          error: errorMessage,
        },
        status: 503,
        cacheControl: "no-store",
      };
    }
  }

  function mergeLineup(primary: TeamLineup | null, fallback: TeamLineup | null): TeamLineup | null {
    if (!primary && !fallback) return null;
    if (!primary) return fallback;
    if (!fallback) return primary;
    return {
      coach: primary.coach ?? fallback.coach,
      formation: primary.formation ?? fallback.formation,
      lineup: primary.lineup.length > 0 ? primary.lineup : fallback.lineup,
      bench: primary.bench.length > 0 ? primary.bench : fallback.bench,
    };
  }

  async function fetchMatchDetailUpstream(matchId: number): Promise<CachedDetail> {
    const res = await fetchImpl(`${MATCHES_ENDPOINT}/${matchId}`, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json",
        "X-Unfold-Lineups": "true",
        "X-Unfold-Subs": "true",
        "X-Unfold-Goals": "true",
        "X-Unfold-Bookings": "true",
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }

    const body = (await res.json()) as RawMatch;
    let detail = normalizeMatchDetail(body, matchId);

    const code = body?.competition?.code;
    const utcDate = typeof body?.utcDate === "string" ? body.utcDate : null;
    const incompleteGoals = hasIncompleteGoalData(body, detail.goals);
    const needsEnrich =
      !detail.homeLineup?.lineup.length ||
      !detail.awayLineup?.lineup.length ||
      incompleteGoals;

    if (needsEnrich && code && isCompetitionCode(code) && utcDate && body.homeTeam && body.awayTeam) {
      const homeName = body.homeTeam.shortName?.trim() || body.homeTeam.name?.trim() || "";
      const awayName = body.awayTeam.shortName?.trim() || body.awayTeam.name?.trim() || "";
      if (homeName && awayName) {
        const extras = await espn.findMatchExtras({
          competition: code,
          utcDate,
          homeName,
          awayName,
        });
        if (extras) {
          detail = {
            ...detail,
            venue: detail.venue ?? extras.venue,
            attendance: detail.attendance ?? extras.attendance,
            goals: mergeGoalEvents(detail.goals, extras.goals),
            bookings: detail.bookings.length > 0 ? detail.bookings : extras.bookings,
            substitutions:
              detail.substitutions.length > 0 ? detail.substitutions : extras.substitutions,
            homeLineup: mergeLineup(detail.homeLineup, extras.homeLineup),
            awayLineup: mergeLineup(detail.awayLineup, extras.awayLineup),
            injuries: detail.injuries.length > 0 ? detail.injuries : extras.injuries,
            homeLastFive: extras.homeLastFive.length > 0 ? extras.homeLastFive : undefined,
            awayLastFive: extras.awayLastFive.length > 0 ? extras.awayLastFive : undefined,
          };
        }
      }
    }

    const entry: CachedDetail = {
      detail,
      fetchedAt: now(),
    };
    detailCache.set(matchId, entry);
    return entry;
  }

  async function getMatchDetail(
    matchId: number,
    forceFresh = false,
    fallbackContext?: MatchDetailFallbackContext,
  ): Promise<MatchDetailResponse> {
    if (!token) {
      return {
        payload: { state: "demo", detail: null, fetchedAt: null },
        status: 200,
        cacheControl: "no-store",
      };
    }

    const detailCacheControl = forceFresh
      ? "no-store"
      : "public, s-maxage=20, stale-while-revalidate=60";

    const currentMs = now();
    const cached = detailCache.get(matchId);
    const maxCacheAge = forceFresh ? FORCE_REFRESH_MIN_AGE_MS : CACHE_TTL_MS;
    if (cached && currentMs - cached.fetchedAt < maxCacheAge) {
      return {
        payload: {
          state: "live",
          detail: cached.detail,
          fetchedAt: new Date(cached.fetchedAt).toISOString(),
        },
        status: 200,
        cacheControl: detailCacheControl,
      };
    }

    try {
      let pending = detailInFlight.get(matchId);
      if (!pending) {
        pending = fetchMatchDetailUpstream(matchId).finally(() => {
          detailInFlight.delete(matchId);
        });
        detailInFlight.set(matchId, pending);
      }
      const entry = await pending;
      return {
        payload: {
          state: "live",
          detail: entry.detail,
          fetchedAt: new Date(entry.fetchedAt).toISOString(),
        },
        status: 200,
        cacheControl: detailCacheControl,
      };
    } catch {
      if (cached) {
        return {
          payload: {
            state: "live",
            detail: cached.detail,
            fetchedAt: new Date(cached.fetchedAt).toISOString(),
          },
          status: 200,
          cacheControl: "no-store",
        };
      }
      const known =
        cache?.matches.find((m) => m.id === matchId) ??
        historyCache?.matches.find((m) => m.id === matchId);
      const context = known
        ? {
            competition: known.competition,
            utcDate: known.utcDate,
            homeName: known.home.shortName || known.home.name,
            awayName: known.away.shortName || known.away.name,
            venue: known.venue,
          }
        : fallbackContext;
      if (context) {
        const extras = await espn.findMatchExtras({
          competition: context.competition,
          utcDate: context.utcDate,
          homeName: context.homeName,
          awayName: context.awayName,
        });
        if (extras) {
          const fallbackDetail: MatchDetail = {
            id: matchId,
            attendance: extras.attendance,
            venue: extras.venue ?? context.venue ?? null,
            referees: [],
            goals: extras.goals,
            bookings: extras.bookings,
            substitutions: extras.substitutions,
            homeLineup: extras.homeLineup,
            awayLineup: extras.awayLineup,
            injuries: extras.injuries,
            homeLastFive: extras.homeLastFive.length > 0 ? extras.homeLastFive : undefined,
            awayLastFive: extras.awayLastFive.length > 0 ? extras.awayLastFive : undefined,
          };
          const fallbackEntry: CachedDetail = { detail: fallbackDetail, fetchedAt: now() };
          detailCache.set(matchId, fallbackEntry);
          return {
            payload: {
              state: "live",
              detail: fallbackDetail,
              fetchedAt: new Date(fallbackEntry.fetchedAt).toISOString(),
            },
            status: 200,
            cacheControl: detailCacheControl,
          };
        }
      }
      return {
        payload: { state: "basic", detail: null, fetchedAt: null },
        status: 200,
        cacheControl: "no-store",
      };
    }
  }

  async function getMatchHeadToHead(
    matchId: number,
  ): Promise<{ payload: HeadToHeadPayload; status: 200; cacheControl: string }> {
    if (!token) {
      return {
        payload: { state: "demo", h2h: null },
        status: 200,
        cacheControl: "no-store",
      };
    }

    const currentMs = now();
    const cached = h2hCache.get(matchId);
    if (cached && currentMs - cached.fetchedAt < H2H_CACHE_TTL_MS) {
      return {
        payload: { state: "live", h2h: cached.h2h },
        status: 200,
        cacheControl: "public, s-maxage=120, stale-while-revalidate=300",
      };
    }

    try {
      let pending = h2hInFlight.get(matchId);
      if (!pending) {
        pending = (async () => {
          const res = await fetchImpl(`${MATCHES_ENDPOINT}/${matchId}/head2head?limit=6`, {
            headers: {
              "X-Auth-Token": token,
              Accept: "application/json",
            },
            signal: AbortSignal.timeout(8_000),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const parsed = normalizeH2H(await res.json());
          if (!parsed) return null;
          const entry: CachedH2H = { h2h: parsed, fetchedAt: now() };
          h2hCache.set(matchId, entry);
          return entry;
        })().finally(() => {
          h2hInFlight.delete(matchId);
        });
        h2hInFlight.set(matchId, pending);
      }

      const entry = await pending;
      return {
        payload: { state: entry ? "live" : "unavailable", h2h: entry?.h2h ?? null },
        status: 200,
        cacheControl: entry ? "public, s-maxage=120, stale-while-revalidate=300" : "no-store",
      };
    } catch {
      return {
        payload: {
          state: cached ? "live" : "unavailable",
          h2h: cached?.h2h ?? null,
        },
        status: 200,
        cacheControl: "no-store",
      };
    }
  }

  async function getLiveSnapshot() {
    const matches = await espn.fetchLiveSnapshot(now()).catch(() => []);
    return {
      payload: {
        matches,
        fetchedAt: new Date(now()).toISOString(),
      },
      status: 200 as const,
      cacheControl: "public, s-maxage=1, stale-while-revalidate=2",
    };
  }

  return {
    getMatches,
    getLiveSnapshot,
    getMatchDetail,
    getMatchHeadToHead,
    mode: () => (token ? "live" : "demo") as "live" | "demo",
    stats: () => ({ upstreamCalls, cached: cache !== null }),
  };
}

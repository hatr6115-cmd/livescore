import { isCompetitionCode } from "../shared/competitions";
import type {
  FormResult,
  LineupPlayer,
  MatchPreview,
  MatchPreviewPayload,
  RecentResult,
  TeamLineup,
  TeamPreview,
} from "../shared/types";
import { normalizeTeam, numOrNull, type RawFootballDataTeam } from "./normalizers";

const MATCHES_ENDPOINT = "https://api.football-data.org/v4/matches";
const TEAMS_ENDPOINT = "https://api.football-data.org/v4/teams";

// Short enough that a poll picks up lineups within a minute of release.
export const PREVIEW_TTL_MS = 60_000;
// Team form changes only when a match finishes, so it can be cached longer.
export const RECENT_TTL_MS = 5 * 60_000;
export const RECENT_LIMIT = 5;
const XI_SIZE = 11;

// Football-Data.org only returns lineups when this header is set, and only on
// plans that include deep data. Without it, lineups come back empty.
const UNFOLD_HEADERS = { "X-Unfold-Lineups": "true" };

interface RawPlayer {
  id?: unknown;
  name?: unknown;
  position?: unknown;
  shirtNumber?: unknown;
}

interface RawSide extends RawFootballDataTeam {
  formation?: unknown;
  coach?: { name?: unknown } | null;
  lineup?: unknown;
  bench?: unknown;
}

interface RawMatch {
  id?: unknown;
  utcDate?: unknown;
  status?: unknown;
  competition?: { code?: string };
  homeTeam?: RawSide;
  awayTeam?: RawSide;
  score?: { fullTime?: { home?: unknown; away?: unknown } };
}

interface RecentRow {
  match: RawMatch;
  result: RecentResult;
}

interface CachedPreview {
  preview: MatchPreview;
  fetchedAt: number;
}

interface CachedRecent {
  matches: RawMatch[];
  fetchedAt: number;
}

export interface PreviewDependencies {
  token?: string;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

function trimmedString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function toKeyedPlayer(raw: unknown): { key: string; player: LineupPlayer } | null {
  const p = raw as RawPlayer | null;
  const name = trimmedString(p?.name);
  if (!name) return null;
  const id = numOrNull(p?.id);
  return {
    key: id !== null ? `id:${id}` : `name:${name}`,
    player: {
      name,
      shirtNumber: numOrNull(p?.shirtNumber),
      position: trimmedString(p?.position),
    },
  };
}

function toPlayers(list: unknown): LineupPlayer[] {
  if (!Array.isArray(list)) return [];
  return list
    .map(toKeyedPlayer)
    .filter((entry): entry is { key: string; player: LineupPlayer } => entry !== null)
    .map((entry) => entry.player);
}

// 0 goalkeeper, 1 defence, 2 midfield, 3 attack, 4 unknown.
function positionRank(position: string | null): number {
  const p = (position ?? "").toLowerCase();
  if (p.includes("goal")) return 0;
  if (p.includes("def") || p.includes("back")) return 1;
  if (p.includes("mid")) return 2;
  if (p.includes("off") || p.includes("att") || p.includes("for") || p.includes("wing") || p.includes("strik")) {
    return 3;
  }
  return 4;
}

function sideFor(match: RawMatch, teamId: number): RawSide | null {
  if (numOrNull(match.homeTeam?.id) === teamId) return match.homeTeam ?? null;
  if (numOrNull(match.awayTeam?.id) === teamId) return match.awayTeam ?? null;
  return null;
}

function resultFor(match: RawMatch, teamId: number): RecentResult | null {
  const code = match.competition?.code;
  if (!code || !isCompetitionCode(code)) return null;
  if (typeof match.id !== "number" || typeof match.utcDate !== "string") return null;
  if (Number.isNaN(Date.parse(match.utcDate))) return null;

  const homeSide = match.homeTeam;
  const awaySide = match.awayTeam;
  if (!homeSide || !awaySide) return null;

  const isHome = numOrNull(homeSide.id) === teamId;
  const isAway = numOrNull(awaySide.id) === teamId;
  if (!isHome && !isAway) return null;

  const homeGoals = numOrNull(match.score?.fullTime?.home);
  const awayGoals = numOrNull(match.score?.fullTime?.away);
  if (homeGoals === null || awayGoals === null) return null;

  const goalsFor = isHome ? homeGoals : awayGoals;
  const goalsAgainst = isHome ? awayGoals : homeGoals;
  const result: FormResult = goalsFor > goalsAgainst ? "W" : goalsFor === goalsAgainst ? "D" : "L";

  return {
    id: match.id,
    utcDate: match.utcDate,
    competition: code,
    opponent: normalizeTeam(isHome ? awaySide : homeSide),
    home: isHome,
    goalsFor,
    goalsAgainst,
    result,
  };
}

function recentRows(matches: RawMatch[], teamId: number): RecentRow[] {
  const rows: RecentRow[] = [];
  for (const match of matches) {
    const result = resultFor(match, teamId);
    if (result) rows.push({ match, result });
  }
  rows.sort((a, b) => Date.parse(b.result.utcDate) - Date.parse(a.result.utcDate));
  return rows.slice(0, RECENT_LIMIT);
}

function officialLineup(side: RawSide): TeamLineup | null {
  const startingXI = toPlayers(side.lineup);
  if (startingXI.length === 0) return null;
  return {
    status: "official",
    formation: trimmedString(side.formation),
    coach: trimmedString(side.coach?.name),
    startingXI,
    bench: toPlayers(side.bench),
    basedOnMatches: 0,
  };
}

// Predicted XI: the players who started most often across the team's recent
// matches, with the most recent starters breaking ties.
function predictedLineup(rows: RecentRow[], teamId: number): TeamLineup {
  const counts = new Map<string, { player: LineupPlayer; count: number; firstSeen: number }>();
  const formations = new Map<string, number>();
  let basedOn = 0;

  rows.forEach((row, idx) => {
    const side = sideFor(row.match, teamId);
    if (!side || !Array.isArray(side.lineup)) return;

    const starters = side.lineup
      .map(toKeyedPlayer)
      .filter((entry): entry is { key: string; player: LineupPlayer } => entry !== null);
    if (starters.length === 0) return;

    basedOn++;
    const formation = trimmedString(side.formation);
    if (formation) formations.set(formation, (formations.get(formation) ?? 0) + 1);

    for (const { key, player } of starters) {
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { player, count: 1, firstSeen: idx });
    }
  });

  if (basedOn === 0) {
    return { status: "unavailable", formation: null, coach: null, startingXI: [], bench: [], basedOnMatches: 0 };
  }

  const ranked = [...counts.values()].sort((a, b) => b.count - a.count || a.firstSeen - b.firstSeen);
  let xi = ranked.slice(0, XI_SIZE);
  if (!xi.some((entry) => positionRank(entry.player.position) === 0)) {
    const keeper = ranked.find((entry) => positionRank(entry.player.position) === 0);
    if (keeper) xi = [...xi.slice(0, XI_SIZE - 1), keeper];
  }

  const formation = [...formations.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const startingXI = xi
    .map((entry) => entry.player)
    .sort((a, b) => positionRank(a.position) - positionRank(b.position));

  return {
    status: "predicted",
    formation,
    coach: null,
    startingXI,
    bench: [],
    basedOnMatches: basedOn,
  };
}

function buildTeamPreview(side: RawSide, teamId: number, recentMatches: RawMatch[]): TeamPreview {
  const rows = recentRows(recentMatches, teamId);
  const recent = rows.map((row) => row.result);
  return {
    team: normalizeTeam(side),
    form: recent.slice().reverse().map((r) => r.result),
    recent,
    lineup: officialLineup(side) ?? predictedLineup(rows, teamId),
  };
}

export function createPreview(deps: PreviewDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || undefined;

  const previewCache = new Map<number, CachedPreview>();
  const previewInFlight = new Map<number, Promise<CachedPreview>>();
  const recentCache = new Map<number, CachedRecent>();
  const recentInFlight = new Map<number, Promise<RawMatch[]>>();

  async function getJson(url: string, timeoutMs: number): Promise<unknown> {
    const res = await fetchImpl(url, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json",
        ...UNFOLD_HEADERS,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }
    return res.json();
  }

  // Finished matches for a team, newest first, with lineups unfolded.
  async function recentMatchesFor(teamId: number): Promise<RawMatch[]> {
    const cached = recentCache.get(teamId);
    if (cached && now() - cached.fetchedAt < RECENT_TTL_MS) return cached.matches;

    let pending = recentInFlight.get(teamId);
    if (!pending) {
      pending = (async () => {
        const body = (await getJson(
          `${TEAMS_ENDPOINT}/${teamId}/matches?status=FINISHED&limit=${RECENT_LIMIT}`,
          8_000,
        )) as { matches?: unknown };
        const matches = Array.isArray(body?.matches) ? (body.matches as RawMatch[]) : [];
        recentCache.set(teamId, { matches, fetchedAt: now() });
        return matches;
      })().finally(() => {
        recentInFlight.delete(teamId);
      });
      recentInFlight.set(teamId, pending);
    }

    try {
      return await pending;
    } catch {
      // Form and predicted lineups are secondary: degrade without failing the preview.
      return cached?.matches ?? [];
    }
  }

  async function buildPreview(matchId: number): Promise<CachedPreview> {
    const detail = (await getJson(`${MATCHES_ENDPOINT}/${matchId}`, 8_000)) as RawMatch;
    const homeSide = detail?.homeTeam;
    const awaySide = detail?.awayTeam;
    const homeId = numOrNull(homeSide?.id);
    const awayId = numOrNull(awaySide?.id);
    if (!homeSide || !awaySide || homeId === null || awayId === null) {
      throw new Error("Football-Data.org match is missing team ids");
    }

    const [homeRecent, awayRecent] = await Promise.all([
      recentMatchesFor(homeId),
      recentMatchesFor(awayId),
    ]);

    const entry: CachedPreview = {
      preview: {
        home: buildTeamPreview(homeSide, homeId, homeRecent),
        away: buildTeamPreview(awaySide, awayId, awayRecent),
      },
      fetchedAt: now(),
    };
    previewCache.set(matchId, entry);
    return entry;
  }

  function livePayload(entry: CachedPreview): MatchPreviewPayload {
    return {
      state: "live",
      preview: entry.preview,
      fetchedAt: new Date(entry.fetchedAt).toISOString(),
    };
  }

  async function getMatchPreview(
    matchId: number,
  ): Promise<{ payload: MatchPreviewPayload; status: 200; cacheControl: string }> {
    if (!token) {
      return {
        payload: { state: "demo", preview: null, fetchedAt: null },
        status: 200,
        cacheControl: "no-store",
      };
    }

    const cached = previewCache.get(matchId);
    if (cached && now() - cached.fetchedAt < PREVIEW_TTL_MS) {
      return { payload: livePayload(cached), status: 200, cacheControl: "no-store" };
    }

    try {
      let pending = previewInFlight.get(matchId);
      if (!pending) {
        pending = buildPreview(matchId).finally(() => {
          previewInFlight.delete(matchId);
        });
        previewInFlight.set(matchId, pending);
      }
      return { payload: livePayload(await pending), status: 200, cacheControl: "no-store" };
    } catch {
      if (cached) {
        return { payload: livePayload(cached), status: 200, cacheControl: "no-store" };
      }
      return {
        payload: { state: "unavailable", preview: null, fetchedAt: null },
        status: 200,
        cacheControl: "no-store",
      };
    }
  }

  return { getMatchPreview };
}

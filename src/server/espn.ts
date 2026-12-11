import type {
  CompetitionCode,
  LineupPlayer,
  MatchBooking,
  MatchGoal,
  MatchInjury,
  MatchItem,
  MatchStatus,
  MatchSubstitution,
  TeamLineup,
} from "../shared/types";
import { addDaysKey } from "../shared/dates";
function espnNum(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

const COMP_TO_ESPN_LEAGUE: Record<CompetitionCode, string> = {
  PL: "eng.1",
  PD: "esp.1",
  SA: "ita.1",
  BL1: "ger.1",
  FL1: "fra.1",
  CL: "uefa.champions",
};

interface EspnCompetitor {
  homeAway?: "home" | "away";
  score?: unknown;
  team?: {
    id?: string;
    name?: string;
    shortDisplayName?: string;
    displayName?: string;
    abbreviation?: string;
    logo?: string;
  };
}

interface EspnEvent {
  id?: string;
  date?: string;
  status?: {
    clock?: unknown;
    displayClock?: string;
    type?: { name?: string; state?: string; completed?: boolean };
  };
  competitions?: Array<{
    competitors?: EspnCompetitor[];
    venue?: { fullName?: string | null } | null;
  }>;
}

interface EspnPlay {
  clock?: { displayValue?: string };
  scoringPlay?: boolean;
  yellowCard?: boolean;
  redCard?: boolean;
  substitution?: boolean;
}

interface EspnRosterEntry {
  starter?: boolean;
  subbedIn?: boolean;
  subbedOut?: boolean;
  formationPlace?: string | number | null;
  jersey?: string | number | null;
  position?: { abbreviation?: string | null; displayName?: string | null } | null;
  athlete?: { id?: unknown; displayName?: string | null; shortName?: string | null } | null;
  plays?: EspnPlay[] | EspnPlay | null;
}

interface EspnRosterBlock {
  homeAway?: "home" | "away";
  formation?: string | null;
  coach?: { displayName?: string | null; name?: string | null } | null;
  team?: {
    id?: string;
    displayName?: string | null;
    shortDisplayName?: string | null;
    logo?: string | null;
  };
  roster?: EspnRosterEntry[];
}

interface EspnKeyEvent {
  clock?: { displayValue?: string | null } | null;
  type?: { text?: string | null } | null;
  text?: string | null;
  scoringPlay?: boolean;
  team?: { displayName?: string | null; shortDisplayName?: string | null } | null;
  participants?: Array<{
    athlete?: { displayName?: string | null; shortName?: string | null } | null;
  }>;
}

interface EspnLastFiveEvent {
  id?: string;
  atVs?: string;
  gameDate?: string;
  score?: string;
  homeTeamScore?: string;
  awayTeamScore?: string;
  competitionName?: string;
  leagueName?: string;
  leagueAbbreviation?: string;
  opponent?: {
    id?: string;
    displayName?: string;
    abbreviation?: string;
    logo?: string;
  };
}

interface EspnLastFiveBlock {
  team?: {
    id?: string;
    displayName?: string;
    shortDisplayName?: string;
    abbreviation?: string;
    logo?: string;
    logos?: Array<{ href?: string }>;
  };
  events?: EspnLastFiveEvent[];
}

interface EspnSummaryResponse {
  gameInfo?: {
    venue?: { fullName?: string | null; shortName?: string | null } | null;
    attendance?: unknown;
  };
  rosters?: EspnRosterBlock[];
  keyEvents?: EspnKeyEvent[];
  lastFiveGames?: EspnLastFiveBlock[];
  injuries?: Array<{
    team?: { displayName?: string | null; shortDisplayName?: string | null } | null;
    injuries?: Array<{
      athlete?: { displayName?: string | null; shortName?: string | null } | null;
      status?: string | null;
      type?: { description?: string | null } | null;
      details?: { type?: string | null; detail?: string | null } | null;
    }>;
  }>;
}

export interface EspnMatchExtras {
  venue: string | null;
  attendance: number | null;
  goals: MatchGoal[];
  bookings: MatchBooking[];
  substitutions: MatchSubstitution[];
  homeLineup: TeamLineup | null;
  awayLineup: TeamLineup | null;
  injuries: MatchInjury[];
  homeLastFive: MatchItem[];
  awayLastFive: MatchItem[];
}

const STOP_WORDS = new Set(["fc", "cf", "afc", "sc", "ac", "as", "ss", "ssc", "us", "cd", "rc", "rcd", "sv", "tsg", "vfb", "vfl", "rb", "1", "04", "05", "club", "de", "la", "el", "real"]);

const TEAM_NAME_ALIASES: Record<string, string> = {
  "barca": "barcelona",
  "man city": "manchester city",
  "man united": "manchester united",
  "man utd": "manchester united",
  "manchester utd": "manchester united",
  "paris sg": "paris saint germain",
  "psg": "paris saint germain",
};

function normalizedTeamPhrase(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word))
    .join(" ");
}

function canonicalTeamName(raw: string): string {
  const phrase = normalizedTeamPhrase(raw);
  return TEAM_NAME_ALIASES[phrase] ?? phrase;
}

function normalizeNameTokens(raw: string): string[] {
  return canonicalTeamName(raw).split(" ").filter(Boolean);
}

function teamSimilarity(a: string, b: string): number {
  const cleanA = canonicalTeamName(a);
  const cleanB = canonicalTeamName(b);
  if (!cleanA || !cleanB) return 0;
  if (cleanA === cleanB) return 3;
  if (cleanA.includes(cleanB) || cleanB.includes(cleanA)) return 2;
  const ta = normalizeNameTokens(a);
  const tb = normalizeNameTokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  let overlap = 0;
  for (const w of ta) {
    if (tb.some((x) => x === w || (w.length >= 4 && x.startsWith(w)) || (x.length >= 4 && w.startsWith(x)))) {
      overlap++;
    }
  }
  return overlap > 0 ? overlap / Math.max(ta.length, tb.length) : 0;
}

function parseClockMinute(clock: string | null | undefined): number | null {
  if (!clock) return null;
  const m = clock.match(/(\d+)/);
  return m ? Number(m[1]) : null;
}

function parseRosterBlock(block?: EspnRosterBlock): TeamLineup | null {
  if (!block || !Array.isArray(block.roster) || block.roster.length === 0) return null;
  const starters: LineupPlayer[] = [];
  const bench: LineupPlayer[] = [];

  for (const entry of block.roster) {
    const name = entry.athlete?.displayName?.trim() || entry.athlete?.shortName?.trim();
    if (!name) continue;

    const plays = Array.isArray(entry.plays) ? entry.plays : entry.plays ? [entry.plays] : [];
    let goals = 0;
    let yellowCards = 0;
    let redCard = false;
    let subbedOutMinute: string | null = null;
    let subbedInMinute: string | null = null;

    for (const p of plays) {
      if (p.scoringPlay) goals++;
      if (p.yellowCard) yellowCards++;
      if (p.redCard) redCard = true;
      if (p.substitution) {
        const min = p.clock?.displayValue?.trim() || null;
        if (entry.subbedOut) subbedOutMinute = min;
        if (entry.subbedIn) subbedInMinute = min;
      }
    }

    const pos = entry.position?.abbreviation?.trim() || null;
    const fpRaw = espnNum(entry.formationPlace);
    const player: LineupPlayer = {
      id: espnNum(entry.athlete?.id),
      name,
      position: pos && pos !== "SUB" ? pos : entry.position?.displayName?.trim() || pos,
      shirtNumber: espnNum(entry.jersey),
      formationPlace: fpRaw && fpRaw > 0 ? fpRaw : null,
      ...(goals > 0 ? { goals } : {}),
      ...(yellowCards > 0 ? { yellowCards } : {}),
      ...(redCard ? { redCard } : {}),
      ...(subbedOutMinute ? { subbedOutMinute } : {}),
      ...(subbedInMinute ? { subbedInMinute } : {}),
    };

    if (entry.starter) starters.push(player);
    else bench.push(player);
  }

  starters.sort((a, b) => (a.formationPlace ?? 99) - (b.formationPlace ?? 99));

  const coach = block.coach?.displayName?.trim() || block.coach?.name?.trim() || null;
  const formation = typeof block.formation === "string" && block.formation.trim() !== "" ? block.formation.trim() : null;
  if (starters.length === 0 && bench.length === 0 && !coach && !formation) return null;

  return { coach, formation, lineup: starters, bench };
}

function inferCompetitionCode(name: string | undefined, fallback: CompetitionCode): CompetitionCode {
  const n = (name ?? "").toLowerCase();
  if (n.includes("champions league")) return "CL";
  if (n.includes("premier league")) return "PL";
  if (n.includes("laliga") || n.includes("la liga") || n.includes("primera")) return "PD";
  if (n.includes("serie a")) return "SA";
  if (n.includes("bundesliga")) return "BL1";
  if (n.includes("ligue 1")) return "FL1";
  return fallback;
}

function parseLastFiveBlock(block: EspnLastFiveBlock | undefined, fallbackComp: CompetitionCode): MatchItem[] {
  if (!block?.team || !Array.isArray(block.events)) return [];
  const teamName = block.team.displayName?.trim() || block.team.shortDisplayName?.trim() || "Club";
  const teamShort = block.team.shortDisplayName?.trim() || teamName;
  const teamInitials = (block.team.abbreviation?.trim() || teamShort.slice(0, 3)).toUpperCase();
  const teamCrest = block.team.logo || block.team.logos?.[0]?.href || null;
  const thisTeam = {
    id: espnNum(block.team.id),
    name: teamName,
    shortName: teamShort,
    initials: teamInitials,
    crest: teamCrest,
  };

  return block.events.slice(0, 5).map((ev, idx) => {
    const oppName = ev.opponent?.displayName?.trim() || "Opponent";
    const oppInitials = (ev.opponent?.abbreviation?.trim() || oppName.slice(0, 3)).toUpperCase();
    const opp = {
      id: espnNum(ev.opponent?.id),
      name: oppName,
      shortName: oppName,
      initials: oppInitials,
      crest: ev.opponent?.logo || null,
    };

    const isAway = ev.atVs === "@";
    const homeScore = espnNum(ev.homeTeamScore);
    const awayScore = espnNum(ev.awayTeamScore);

    return {
      id: espnNum(ev.id) ?? 9_000_000 + idx,
      competition: inferCompetitionCode(ev.competitionName || ev.leagueName || ev.leagueAbbreviation, fallbackComp),
      utcDate: ev.gameDate || new Date().toISOString(),
      status: "FINISHED" as const,
      minute: null,
      matchday: null,
      stage: ev.leagueAbbreviation || ev.competitionName || null,
      group: null,
      venue: null,
      home: isAway ? opp : thisTeam,
      away: isAway ? thisTeam : opp,
      score: {
        fullTime: { home: homeScore, away: awayScore },
        halfTime: null,
      },
    };
  });
}

function normalizeEspnSummary(
  sum: EspnSummaryResponse,
  comp: CompetitionCode,
  homeName: string,
  awayName: string,
): EspnMatchExtras {
  const rosters = Array.isArray(sum.rosters) ? sum.rosters : [];
  const homeBlock =
    rosters.find((r) => r.homeAway === "home") ??
    rosters.find((r) => teamSimilarity(r.team?.displayName ?? "", homeName) > 0);
  const awayBlock =
    rosters.find((r) => r.homeAway === "away") ??
    rosters.find((r) => r !== homeBlock && teamSimilarity(r.team?.displayName ?? "", awayName) > 0);

  const goals: MatchGoal[] = [];
  const bookings: MatchBooking[] = [];
  const substitutions: MatchSubstitution[] = [];
  const injuries: MatchInjury[] = [];

  for (const ev of Array.isArray(sum.keyEvents) ? sum.keyEvents : []) {
    const typeText = (ev.type?.text ?? "").toLowerCase();
    const text = ev.text?.trim() ?? "";
    const minute = parseClockMinute(ev.clock?.displayValue);
    const team = ev.team?.shortDisplayName?.trim() || ev.team?.displayName?.trim() || null;

    if (typeText.includes("goal") || ev.scoringPlay) {
      const scorer =
        ev.participants?.[0]?.athlete?.displayName?.trim() ||
        text.match(/Goal!\s+[^.]+\.\s+([^(]+)/)?.[1]?.trim() ||
        "";
      goals.push({
        minute,
        injuryTime: null,
        type: text.toLowerCase().includes("penalty")
          ? "PENALTY"
          : text.toLowerCase().includes("own goal")
            ? "OWN"
            : "REGULAR",
        team,
        scorer,
        assist: null,
      });
    } else if (typeText.includes("yellow card") || typeText.includes("red card")) {
      const player =
        ev.participants?.[0]?.athlete?.displayName?.trim() ||
        text.match(/^([^(]+)\s+\(/)?.[1]?.trim() ||
        "Player";
      bookings.push({
        minute,
        card: typeText.includes("red") ? "RED" : "YELLOW",
        team,
        player,
      });
    } else if (typeText.includes("substitution")) {
      const m = text.match(/replaces\s+([^.]+?)(?:\s+because of an injury)?\.?$/i);
      const before = text.match(/\.\s+([^.]+?)\s+replaces/i);
      const playerIn =
        ev.participants?.[0]?.athlete?.displayName?.trim() || before?.[1]?.trim() || "";
      const playerOut =
        ev.participants?.[1]?.athlete?.displayName?.trim() || m?.[1]?.trim() || "";
      if (playerIn && playerOut) {
        substitutions.push({ minute, team, playerIn, playerOut });
      }
      if (text.toLowerCase().includes("injur") && playerOut) {
        injuries.push({
          player: playerOut,
          team,
          reason: minute !== null ? `Forced off injured (${minute}')` : "Subbed off injured",
        });
      }
    }
  }

  for (const grp of Array.isArray(sum.injuries) ? sum.injuries : []) {
    const team = grp.team?.shortDisplayName?.trim() || grp.team?.displayName?.trim() || null;
    for (const inj of Array.isArray(grp.injuries) ? grp.injuries : []) {
      const player = inj.athlete?.displayName?.trim() || inj.athlete?.shortName?.trim();
      if (!player) continue;
      if (injuries.some((i) => i.player.toLowerCase() === player.toLowerCase())) continue;
      const reason =
        inj.details?.detail?.trim() ||
        inj.type?.description?.trim() ||
        inj.status?.trim() ||
        "Injured";
      injuries.push({ player, team, reason });
    }
  }

  const lfg = Array.isArray(sum.lastFiveGames) ? sum.lastFiveGames : [];
  const homeLfg =
    lfg.find((b) => teamSimilarity(b.team?.displayName ?? "", homeName) > 0) ?? lfg[0];
  const awayLfg =
    lfg.find((b) => b !== homeLfg && teamSimilarity(b.team?.displayName ?? "", awayName) > 0) ??
    lfg[1];

  return {
    venue: sum.gameInfo?.venue?.fullName?.trim() || sum.gameInfo?.venue?.shortName?.trim() || null,
    attendance: espnNum(sum.gameInfo?.attendance),
    goals,
    bookings,
    substitutions,
    homeLineup: parseRosterBlock(homeBlock),
    awayLineup: parseRosterBlock(awayBlock),
    injuries,
    homeLastFive: parseLastFiveBlock(homeLfg, comp),
    awayLastFive: parseLastFiveBlock(awayLfg, comp),
  };
}

// Type guard extension for optional leagueName property in lastFiveGames
interface EspnLastFiveEventExt extends EspnLastFiveEvent {
  leagueName?: string;
}

declare module "./espn" {}

export function createEspnEnricher(fetchImpl: typeof fetch = fetch, now: () => number = Date.now) {
  const boardCache = new Map<string, { events: EspnEvent[]; fetchedAt: number }>();
  const summaryCache = new Map<string, { extras: EspnMatchExtras; fetchedAt: number }>();

  async function getScoreboard(
    league: string,
    dateKey: string,
    maxAgeMs = 120_000,
  ): Promise<EspnEvent[]> {
    const cacheKey = `${league}:${dateKey}`;
    const hit = boardCache.get(cacheKey);
    const currentMs = now();
    if (hit && currentMs - hit.fetchedAt < maxAgeMs) return hit.events;

    const res = await fetchImpl(`${ESPN_BASE}/${league}/scoreboard?dates=${dateKey}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return hit?.events ?? [];
    const data = (await res.json()) as { events?: EspnEvent[] };
    const events = Array.isArray(data?.events) ? data.events : [];
    boardCache.set(cacheKey, { events, fetchedAt: currentMs });
    return events;
  }

  async function findMatchExtras(params: {
    competition: CompetitionCode;
    utcDate: string;
    homeName: string;
    awayName: string;
  }): Promise<EspnMatchExtras | null> {
    try {
      const league = COMP_TO_ESPN_LEAGUE[params.competition];
      if (!league) return null;

      const ms = Date.parse(params.utcDate);
      if (Number.isNaN(ms)) return null;

      const day = new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
      const events = await getScoreboard(league, day);

      let matched: EspnEvent | null = null;
      let bestScore = 0;

      for (const ev of events) {
        const comps = ev.competitions?.[0]?.competitors ?? [];
        const h = comps.find((c) => c.homeAway === "home")?.team?.displayName ?? "";
        const a = comps.find((c) => c.homeAway === "away")?.team?.displayName ?? "";
        const sH = teamSimilarity(h, params.homeName);
        const sA = teamSimilarity(a, params.awayName);
        const directScore = sH > 0 && sA > 0 ? sH + sA : 0;
        if (directScore > bestScore) {
          bestScore = directScore;
          matched = ev;
        }
      }

      if (!matched?.id) return null;

      const sumKey = `${league}:${matched.id}`;
      const hit = summaryCache.get(sumKey);
      const currentMs = now();
      if (hit && currentMs - hit.fetchedAt < 30_000) return hit.extras;

      const res = await fetchImpl(`${ESPN_BASE}/${league}/summary?event=${matched.id}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok) return null;

      const body = (await res.json()) as EspnSummaryResponse;
      const extras = normalizeEspnSummary(body, params.competition, params.homeName, params.awayName);
      summaryCache.set(sumKey, { extras, fetchedAt: currentMs });
      return extras;
    } catch {
      return null;
    }
  }

  function normalizeEspnStatus(ev: EspnEvent): { status: MatchStatus; minute: number | null } {
    const state = ev.status?.type?.state;
    const typeName = ev.status?.type?.name ?? "";
    const clock = parseClockMinute(ev.status?.displayClock);
    if (typeName === "STATUS_HALFTIME") return { status: "PAUSED", minute: clock ?? 45 };
    if (state === "in") return { status: "IN_PLAY", minute: clock };
    if (state === "post" || ev.status?.type?.completed) return { status: "FINISHED", minute: null };
    if (typeName.includes("POSTPONED")) return { status: "POSTPONED", minute: null };
    if (typeName.includes("CANCEL")) return { status: "CANCELLED", minute: null };
    return { status: "SCHEDULED", minute: null };
  }

  function mapEventsToMatchItems(
    results: Array<{ code: CompetitionCode; events: EspnEvent[] }>,
  ): MatchItem[] {
    const byId = new Map<number, MatchItem>();

    for (const { code, events } of results) {
      for (const ev of events) {
        const comp = ev.competitions?.[0];
        const home = comp?.competitors?.find((c) => c.homeAway === "home");
        const away = comp?.competitors?.find((c) => c.homeAway === "away");
        const idNum = espnNum(ev.id);
        if (!idNum || !home?.team || !away?.team || !ev.date) continue;

        const { status, minute } = normalizeEspnStatus(ev);
        const hScore = status === "SCHEDULED" ? null : espnNum(home.score);
        const aScore = status === "SCHEDULED" ? null : espnNum(away.score);

        const makeTeam = (t: NonNullable<EspnCompetitor["team"]>) => {
          const name = t.displayName?.trim() || t.name?.trim() || "Club";
          const shortName = t.shortDisplayName?.trim() || name;
          return {
            id: espnNum(t.id),
            name,
            shortName,
            initials: (t.abbreviation?.trim() || shortName.slice(0, 3)).toUpperCase(),
            crest: t.logo || null,
          };
        };

        byId.set(idNum, {
          id: idNum,
          competition: code,
          utcDate: ev.date,
          status,
          minute,
          matchday: null,
          stage: "REGULAR_SEASON",
          group: null,
          venue: comp?.venue?.fullName?.trim() || null,
          home: makeTeam(home.team),
          away: makeTeam(away.team),
          score: {
            fullTime: { home: hScore, away: aScore },
            halfTime: null,
          },
        });
      }
    }

    return Array.from(byId.values());
  }

  async function fetchLiveSnapshot(utcMs: number): Promise<MatchItem[]> {
    const dt = new Date(utcMs);
    const todayUtc = dt.toISOString().slice(0, 10);
    const dayKeys = [todayUtc];
    if (dt.getUTCHours() < 4) {
      dayKeys.push(addDaysKey(todayUtc, -1));
    }

    const entries = Object.entries(COMP_TO_ESPN_LEAGUE) as Array<[CompetitionCode, string]>;
    const tasks: Array<Promise<{ code: CompetitionCode; events: EspnEvent[] }>> = [];
    for (const [code, league] of entries) {
      for (const dk of dayKeys.map((d) => d.replace(/-/g, ""))) {
        tasks.push(
          getScoreboard(league, dk, 800)
            .then((events) => ({ code, events }))
            .catch(() => ({ code, events: [] })),
        );
      }
    }

    const results = await Promise.all(tasks);
    return mapEventsToMatchItems(results);
  }

  async function fetchScoreboardFeed(utcMs: number): Promise<MatchItem[]> {
    const todayUtc = new Date(utcMs).toISOString().slice(0, 10);
    const dayKeys = [
      addDaysKey(todayUtc, -3),
      addDaysKey(todayUtc, -2),
      addDaysKey(todayUtc, -1),
      todayUtc,
      addDaysKey(todayUtc, 1),
      addDaysKey(todayUtc, 2),
    ].map((d) => d.replace(/-/g, ""));

    const entries = Object.entries(COMP_TO_ESPN_LEAGUE) as Array<[CompetitionCode, string]>;
    const tasks: Array<Promise<{ code: CompetitionCode; events: EspnEvent[] }>> = [];
    for (const [code, league] of entries) {
      for (const dk of dayKeys) {
        tasks.push(
          getScoreboard(league, dk, 30_000)
            .then((events) => ({ code, events }))
            .catch(() => ({ code, events: [] })),
        );
      }
    }

    const results = await Promise.all(tasks);
    return mapEventsToMatchItems(results);
  }

  return { findMatchExtras, fetchScoreboardFeed, fetchLiveSnapshot };
}

export type { EspnLastFiveEventExt };

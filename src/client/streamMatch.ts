import { isFinished, isLive, isUpcoming, type MatchItem, type StreamMatch } from "../shared/types";

export const KICKOFF_WATCH_LEAD_MS = 15 * 60_000;
export const LIVE_KICKOFF_GRACE_MS = 5 * 60_000;
export const MATCH_LIVE_WINDOW_MS = 165 * 60_000;
const FIXTURE_TIME_TOLERANCE_MS = 12 * 3600_000;

const STRIP_TOKENS = new Set([
  "fc",
  "cf",
  "sc",
  "ac",
  "as",
  "ssc",
  "ss",
  "sv",
  "vfl",
  "vfb",
  "tsg",
  "rb",
  "rcd",
  "rc",
  "cd",
  "us",
  "ud",
  "sd",
  "fk",
  "sk",
  "pk",
  "bk",
  "if",
  "ik",
  "afc",
  "kv",
  "pae",
  "cp",
  "club",
  "clube",
  "de",
  "la",
  "el",
  "portugal",
  "1",
]);

const MODIFIER_TOKENS = new Set([
  "united",
  "city",
  "real",
  "madrid",
  "sociedad",
  "betis",
  "milan",
  "miami",
  "athletic",
  "atletico",
  "kansas",
  "women",
  "femeni",
  "ladies",
  "reserves",
  "u19",
  "u20",
  "u21",
  "u23",
  "ii",
  "iii",
]);

function preprocessClubName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\bthanh\s+pho\s+manchester\b/g, "manchester city")
    .replace(/\bthnh\s+ph\s+manchester\b/g, "manchester city")
    .replace(/\bpraha\b/g, "prague")
    .replace(/\bmunchen\b/g, "munich")
    .replace(/\binternazionale\b/g, "inter milan")
    .replace(/\bfc\s+bayern\b/g, "bayern")
    .replace(/\bs\.?s\.?c\.?\b/g, "ssc")
    .replace(/\ba\.?s\.?\b/g, "as")
    .replace(/\bf\.?c\.?\b/g, "fc")
    .replace(/\bs\.?c\.?\b/g, "sc")
    .replace(/\ba\.?f\.?c\.?\b/g, "afc");
}

function clubTokenList(name: string): string[] {
  return preprocessClubName(name)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STRIP_TOKENS.has(tok));
}

function hasConflictingModifiers(a: string[], b: string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);

  const ageGenderA = ["women", "femeni", "ladies", "reserves", "u19", "u20", "u21", "u23", "ii", "iii"].filter((t) =>
    setA.has(t),
  );
  const ageGenderB = ["women", "femeni", "ladies", "reserves", "u19", "u20", "u21", "u23", "ii", "iii"].filter((t) =>
    setB.has(t),
  );
  if (ageGenderA.join(",") !== ageGenderB.join(",")) return true;

  for (const mod of MODIFIER_TOKENS) {
    const inA = setA.has(mod);
    const inB = setB.has(mod);
    if (inA !== inB) {
      if (mod === "united" || mod === "city" || mod === "miami" || mod === "kansas") {
        return true;
      }
    }
  }
  return false;
}

function sameNormalizedClub(a: string, b: string): boolean {
  const tokensA = clubTokenList(a);
  const tokensB = clubTokenList(b);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  if (hasConflictingModifiers(tokensA, tokensB)) return false;

  const keyA = tokensA.join(" ");
  const keyB = tokensB.join(" ");
  if (keyA === keyB) return true;

  const [shorter, longer] = tokensA.length <= tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  const longerSet = new Set(longer);
  return shorter.every((tok) => longerSet.has(tok));
}

export function sameClub(
  streamName: string,
  feedTeam: { name: string; shortName: string },
): boolean {
  return sameNormalizedClub(streamName, feedTeam.shortName) || sameNormalizedClub(streamName, feedTeam.name);
}

function withinFixtureWindow(aIso: string, bIso: string): boolean {
  const aMs = Date.parse(aIso);
  const bMs = Date.parse(bIso);
  if (!Number.isFinite(aMs) || !Number.isFinite(bMs)) return true;
  return Math.abs(aMs - bMs) <= FIXTURE_TIME_TOLERANCE_MS;
}

function sameFixture(stream: StreamMatch, feed: MatchItem): boolean {
  const direct = sameClub(stream.home.name, feed.home) && sameClub(stream.away.name, feed.away);
  const reversed = sameClub(stream.home.name, feed.away) && sameClub(stream.away.name, feed.home);
  if (!direct && !reversed) return false;
  return withinFixtureWindow(stream.matchTime, feed.utcDate);
}

function matchingFeedMatch(stream: StreamMatch, feedMatches: MatchItem[]): MatchItem | null {
  const streamTime = Date.parse(stream.matchTime);
  return (
    feedMatches
      .filter((match) => sameFixture(stream, match))
      .sort((a, b) => {
        if (!Number.isFinite(streamTime)) return 0;
        return Math.abs(Date.parse(a.utcDate) - streamTime) - Math.abs(Date.parse(b.utcDate) - streamTime);
      })[0] ?? null
  );
}

export function isStreamWindowOpen(stream: StreamMatch, nowMs = Date.now()): boolean {
  if (stream.servers.length === 0) return false;
  if (stream.status === "finished") return false;
  const koMs = Date.parse(stream.matchTime);
  if (stream.status === "live") {
    return !Number.isFinite(koMs) || nowMs >= koMs - KICKOFF_WATCH_LEAD_MS;
  }
  if (!Number.isFinite(koMs)) return false;
  return nowMs >= koMs - KICKOFF_WATCH_LEAD_MS && nowMs <= koMs + MATCH_LIVE_WINDOW_MS;
}

export function mergeWithLiveFeed(
  stream: StreamMatch,
  feedMatches: MatchItem[],
  nowMs = Date.now(),
): StreamMatch {
  const match = matchingFeedMatch(stream, feedMatches);
  if (!match) return stream;
  const koMs = Date.parse(match.utcDate);

  const swapped =
    sameClub(stream.home.name, match.away) && !sameClub(stream.home.name, match.home);
  const feedHome = swapped ? match.away : match.home;
  const feedAway = swapped ? match.home : match.away;
  const homeScore = swapped ? match.score.fullTime.away : match.score.fullTime.home;
  const awayScore = swapped ? match.score.fullTime.home : match.score.fullTime.away;

  let status: StreamMatch["status"] = isLive(match.status)
    ? "live"
    : isFinished(match.status)
      ? "finished"
      : isUpcoming(match.status) || match.status === "POSTPONED" || match.status === "CANCELLED"
        ? "upcoming"
        : stream.status;

  if (status === "live" && Number.isFinite(koMs)) {
    if (nowMs < koMs - LIVE_KICKOFF_GRACE_MS) status = "upcoming";
    else if (nowMs > koMs + MATCH_LIVE_WINDOW_MS) status = "finished";
  }

  return {
    ...stream,
    matchTime: Number.isFinite(Date.parse(match.utcDate)) ? match.utcDate : stream.matchTime,
    status,
    liveMinute: status === "live" ? match.minute : null,
    home: {
      ...stream.home,
      logo: feedHome.crest ?? stream.home.logo,
      score: status === "upcoming" ? null : homeScore !== null ? String(homeScore) : stream.home.score,
    },
    away: {
      ...stream.away,
      logo: feedAway.crest ?? stream.away.logo,
      score: status === "upcoming" ? null : awayScore !== null ? String(awayScore) : stream.away.score,
    },
  };
}

function playableCount(stream: StreamMatch): number {
  return stream.servers.filter((s) => s.playable).length * 10 + stream.servers.length;
}

export function dedupeStreamMatches(streams: StreamMatch[]): StreamMatch[] {
  const kept: StreamMatch[] = [];
  for (const s of streams) {
    const existingIdx = kept.findIndex((k) => {
      const timeDiff = Math.abs(Date.parse(k.matchTime) - Date.parse(s.matchTime));
      if (Number.isFinite(timeDiff) && timeDiff > 15 * 60_000) return false;
      return (
        (sameNormalizedClub(k.home.name, s.home.name) && sameNormalizedClub(k.away.name, s.away.name)) ||
        (sameNormalizedClub(k.home.name, s.away.name) && sameNormalizedClub(k.away.name, s.home.name))
      );
    });
    if (existingIdx === -1) {
      kept.push(s);
      continue;
    }
    const existing = kept[existingIdx];
    const chooseNew =
      (s.status === "live" && existing.status !== "live") ||
      (s.status === existing.status && playableCount(s) > playableCount(existing));
    const winner = chooseNew ? s : existing;
    const loser = chooseNew ? existing : s;
    kept[existingIdx] = {
      ...winner,
      leagueLogo: winner.leagueLogo ?? loser.leagueLogo,
      home: { ...winner.home, logo: winner.home.logo ?? loser.home.logo },
      away: { ...winner.away, logo: winner.away.logo ?? loser.away.logo },
    };
  }
  return kept;
}

export function findMatchingStream(
  match: MatchItem,
  streams: StreamMatch[],
  nowMs = Date.now(),
): StreamMatch | null {
  if (isFinished(match.status)) return null;
  const matchTime = Date.parse(match.utcDate);
  return (
    streams
      .filter((s) => isStreamWindowOpen(s, nowMs) && sameFixture(s, match))
      .sort((a, b) => {
        if (!Number.isFinite(matchTime)) return 0;
        return Math.abs(Date.parse(a.matchTime) - matchTime) - Math.abs(Date.parse(b.matchTime) - matchTime);
      })[0] ?? null
  );
}

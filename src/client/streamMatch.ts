import { isFinished, isLive, type MatchItem, type StreamMatch } from "../shared/types";

const MATCH_TIME_WINDOW_MS = 36 * 60 * 60 * 1_000;
const LIVE_KICKOFF_GRACE_MS = 5 * 60_000;
const MAX_MATCH_DURATION_MS = 150 * 60_000;

function normalizeClubTokens(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|as|sv|vfl|vfb|rb|1\.|afc|club)\b/g, " ")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sameClubName(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (!left || !right) return false;
  if (left === right) return true;
  const normalizedLeft = normalizeClubTokens(left);
  const normalizedRight = normalizeClubTokens(right);
  return normalizedLeft.length >= 3 && normalizedLeft === normalizedRight;
}

export function sameClub(
  streamName: string,
  feedTeam: { name: string; shortName: string },
): boolean {
  return sameClubName(streamName, feedTeam.name) || sameClubName(streamName, feedTeam.shortName);
}

function sameFixture(stream: StreamMatch, feed: MatchItem): boolean {
  const direct = sameClub(stream.home.name, feed.home) && sameClub(stream.away.name, feed.away);
  const reversed = sameClub(stream.home.name, feed.away) && sameClub(stream.away.name, feed.home);
  if (!direct && !reversed) return false;

  const streamTime = Date.parse(stream.matchTime);
  const feedTime = Date.parse(feed.utcDate);
  return (
    !Number.isFinite(streamTime) ||
    !Number.isFinite(feedTime) ||
    Math.abs(streamTime - feedTime) <= MATCH_TIME_WINDOW_MS
  );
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

function feedIsLiveNow(match: MatchItem): boolean {
  if (!isLive(match.status)) return false;
  const kickoffMs = Date.parse(match.utcDate);
  if (!Number.isFinite(kickoffMs)) return true;
  const nowMs = Date.now();
  return kickoffMs <= nowMs + LIVE_KICKOFF_GRACE_MS && kickoffMs + MAX_MATCH_DURATION_MS >= nowMs;
}

export function mergeWithLiveFeed(
  stream: StreamMatch,
  feedMatches: MatchItem[],
): StreamMatch {
  const match = matchingFeedMatch(stream, feedMatches);
  if (!match) return stream;

  const swapped = sameClub(stream.home.name, match.away);
  const feedHome = swapped ? match.away : match.home;
  const feedAway = swapped ? match.home : match.away;
  const homeScore = swapped ? match.score.fullTime.away : match.score.fullTime.home;
  const awayScore = swapped ? match.score.fullTime.home : match.score.fullTime.away;

  const status: StreamMatch["status"] = feedIsLiveNow(match)
    ? "live"
    : isFinished(match.status)
      ? "finished"
      : "upcoming";

  return {
    ...stream,
    status,
    liveMinute: feedIsLiveNow(match) ? match.minute : null,
    home: {
      ...stream.home,
      logo: feedHome.crest ?? stream.home.logo,
      score: homeScore !== null ? String(homeScore) : stream.home.score,
    },
    away: {
      ...stream.away,
      logo: feedAway.crest ?? stream.away.logo,
      score: awayScore !== null ? String(awayScore) : stream.away.score,
    },
  };
}

export function findMatchingStream(
  match: MatchItem,
  streams: StreamMatch[],
): StreamMatch | null {
  const matchTime = Date.parse(match.utcDate);
  return (
    streams
      .filter(
        (stream) =>
          stream.servers.length > 0 &&
          sameFixture(stream, match),
      )
      .sort((a, b) => {
        if (!Number.isFinite(matchTime)) return 0;
        return Math.abs(Date.parse(a.matchTime) - matchTime) - Math.abs(Date.parse(b.matchTime) - matchTime);
      })[0] ?? null
  );
}

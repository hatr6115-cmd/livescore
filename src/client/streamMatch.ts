import { isFinished, isLive, type MatchItem, type StreamMatch } from "../shared/types";

function normalizeClubTokens(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|as|sv|vfl|vfb|rb|1\.|afc|united|city)\b/g, " ")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sameClub(
  streamName: string,
  feedTeam: { name: string; shortName: string },
): boolean {
  const s = streamName.toLowerCase().trim();
  const n = feedTeam.name.toLowerCase().trim();
  const sn = feedTeam.shortName.toLowerCase().trim();
  if (s === n || s === sn || s.includes(sn) || sn.includes(s)) return true;

  const st = normalizeClubTokens(streamName);
  const nt = normalizeClubTokens(feedTeam.name);
  const snt = normalizeClubTokens(feedTeam.shortName);
  return st.length >= 3 && (st === nt || st === snt || nt.includes(st) || st.includes(snt));
}

export function mergeWithLiveFeed(
  stream: StreamMatch,
  feedMatches: MatchItem[],
): StreamMatch {
  const match = feedMatches.find(
    (fm) =>
      (sameClub(stream.home.name, fm.home) && sameClub(stream.away.name, fm.away)) ||
      (sameClub(stream.home.name, fm.away) && sameClub(stream.away.name, fm.home)),
  );
  if (!match) return stream;

  const swapped = sameClub(stream.home.name, match.away);
  const feedHome = swapped ? match.away : match.home;
  const feedAway = swapped ? match.home : match.away;
  const homeScore = swapped ? match.score.fullTime.away : match.score.fullTime.home;
  const awayScore = swapped ? match.score.fullTime.home : match.score.fullTime.away;

  const status: StreamMatch["status"] = isLive(match.status)
    ? "live"
    : isFinished(match.status)
      ? "finished"
      : stream.status;

  return {
    ...stream,
    status,
    liveMinute: isLive(match.status) ? match.minute : null,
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
  return (
    streams.find(
      (s) =>
        s.servers.length > 0 &&
        ((sameClub(s.home.name, match.home) && sameClub(s.away.name, match.away)) ||
          (sameClub(s.home.name, match.away) && sameClub(s.away.name, match.home))),
    ) ?? null
  );
}

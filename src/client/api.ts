import { addDaysKey, dateKeyAtOffset, localOffsetMinutes } from "../shared/dates";
import type {
  ClubDetailPayload,
  CompetitionCode,
  HeadToHeadPayload,
  MatchDetailPayload,
  MatchPreviewPayload,
  MatchesPayload,
  ScorersPayload,
  StandingsPayload,
  StreamsPayload,
} from "../shared/types";
import { VIDEOS, type VideosPayload } from "../shared/videos";

export function unavailablePayload(error: string): MatchesPayload {
  const today = dateKeyAtOffset(Date.now(), localOffsetMinutes());
  return {
    state: "unavailable",
    matches: [],
    today,
    windowStart: addDaysKey(today, -2),
    windowEnd: addDaysKey(today, 4),
    fetchedAt: null,
    message: "Scores are unavailable right now.",
    error,
  };
}

export async function fetchMatches(
  signal?: AbortSignal,
  fresh = false,
): Promise<MatchesPayload> {
  const tz = localOffsetMinutes();
  const suffix = fresh ? `&fresh=1&_=${Date.now()}` : "";
  let res: Response;
  try {
    res = await fetch(`/api/matches?tz=${tz}${suffix}`, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return unavailablePayload("The Eddysports API could not be reached.");
  }

  try {
    const body = (await res.json()) as MatchesPayload;
    if (!body || typeof body.state !== "string" || !Array.isArray(body.matches)) {
      throw new Error("unexpected payload");
    }
    return body;
  } catch {
    return unavailablePayload(`The Eddysports API returned an unexpected response (HTTP ${res.status}).`);
  }
}

export async function fetchMatchDetail(
  matchId: number,
  signal?: AbortSignal,
): Promise<MatchDetailPayload> {
  try {
    const res = await fetch(`/api/matches/${matchId}`, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const body = (await res.json()) as MatchDetailPayload;
    if (!body || typeof body.state !== "string") {
      return { state: "basic", detail: null, fetchedAt: null };
    }
    return body;
  } catch (err) {
    if (signal?.aborted) throw err;
    return { state: "basic", detail: null, fetchedAt: null };
  }
}

export async function fetchMatchPreview(
  matchId: number,
  signal?: AbortSignal,
): Promise<MatchPreviewPayload> {
  try {
    const res = await fetch(`/api/matches/${matchId}/preview`, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const body = (await res.json()) as MatchPreviewPayload;
    if (!body || typeof body.state !== "string") {
      return { state: "unavailable", preview: null, fetchedAt: null };
    }
    return body;
  } catch (err) {
    if (signal?.aborted) throw err;
    return { state: "unavailable", preview: null, fetchedAt: null };
  }
}

export function unavailableStandings(error: string): StandingsPayload {
  return {
    state: "unavailable",
    tables: [],
    fetchedAt: null,
    message: "Standings are unavailable right now.",
    error,
  };
}

export async function fetchStandings(
  competition: CompetitionCode | "ALL",
  signal?: AbortSignal,
  fresh = false,
): Promise<StandingsPayload> {
  const params = new URLSearchParams();
  if (competition !== "ALL") params.set("competition", competition);
  if (fresh) {
    params.set("fresh", "1");
    params.set("_", String(Date.now()));
  }
  const query = params.toString();
  let res: Response;
  try {
    res = await fetch(
      `/api/standings${query ? `?${query}` : ""}`,
      {
        signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      },
    );
  } catch (err) {
    if (signal?.aborted) throw err;
    return unavailableStandings("The Eddysports API could not be reached.");
  }

  try {
    const body = (await res.json()) as StandingsPayload;
    if (!body || typeof body.state !== "string" || !Array.isArray(body.tables)) {
      throw new Error("unexpected payload");
    }
    return body;
  } catch {
    return unavailableStandings(
      `The Eddysports API returned an unexpected response (HTTP ${res.status}).`,
    );
  }
}

export async function fetchScorers(
  competition: CompetitionCode,
  signal?: AbortSignal,
  fresh = false,
): Promise<ScorersPayload> {
  const suffix = fresh ? `&fresh=1&_=${Date.now()}` : "";
  let res: Response;
  try {
    res = await fetch(
      `/api/scorers?competition=${encodeURIComponent(competition)}${suffix}`,
      {
        signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      },
    );
  } catch (err) {
    if (signal?.aborted) throw err;
    return {
      state: "unavailable",
      competition,
      scorers: [],
      fetchedAt: null,
      message: "Top scorers are unavailable right now.",
      error: "The Eddysports API could not be reached.",
    };
  }

  try {
    const body = (await res.json()) as ScorersPayload;
    if (!body || typeof body.state !== "string" || !Array.isArray(body.scorers)) {
      throw new Error("unexpected payload");
    }
    return body;
  } catch {
    return {
      state: "unavailable",
      competition,
      scorers: [],
      fetchedAt: null,
      message: "Top scorers are unavailable right now.",
      error: `The Eddysports API returned an unexpected response (HTTP ${res.status}).`,
    };
  }
}

export async function fetchMatchHeadToHead(
  matchId: number,
  signal?: AbortSignal,
): Promise<HeadToHeadPayload> {
  try {
    const res = await fetch(`/api/matches/${matchId}/head2head`, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const body = (await res.json()) as HeadToHeadPayload;
    if (!body || typeof body.state !== "string") {
      return { state: "unavailable", h2h: null };
    }
    return body;
  } catch (err) {
    if (signal?.aborted) throw err;
    return { state: "unavailable", h2h: null };
  }
}

export async function fetchClubDetail(
  teamId: number,
  signal?: AbortSignal,
): Promise<ClubDetailPayload> {
  try {
    const res = await fetch(`/api/teams/${teamId}`, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const body = (await res.json()) as ClubDetailPayload;
    if (!body || typeof body.state !== "string") {
      return { state: "unavailable", club: null };
    }
    return body;
  } catch (err) {
    if (signal?.aborted) throw err;
    return { state: "unavailable", club: null };
  }
}

export async function fetchVideos(
  signal?: AbortSignal,
  fresh = false,
): Promise<VideosPayload> {
  const suffix = fresh ? `?fresh=1&_=${Date.now()}` : "";
  try {
    const res = await fetch(`/api/videos${suffix}`, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const body = (await res.json()) as VideosPayload;
    if (!body || !Array.isArray(body.videos) || body.videos.length === 0) {
      return { state: "fallback", videos: VIDEOS, fetchedAt: null };
    }
    return body;
  } catch (err) {
    if (signal?.aborted) throw err;
    return { state: "fallback", videos: VIDEOS, fetchedAt: null };
  }
}

export async function fetchStreams(
  signal?: AbortSignal,
  fresh = false,
): Promise<StreamsPayload> {
  const suffix = fresh ? `?fresh=1&_=${Date.now()}` : "";
  let res: Response;
  try {
    res = await fetch(`/api/streams${suffix}`, {
      signal,
      cache: fresh ? "no-store" : "default",
      headers: { Accept: "application/json" },
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return {
      state: "unavailable",
      matches: [],
      leagues: [],
      fetchedAt: null,
      message: "Live streams are unavailable right now.",
      error: "The Eddysports API could not be reached.",
    };
  }

  try {
    const body = (await res.json()) as StreamsPayload;
    if (!body || typeof body.state !== "string" || !Array.isArray(body.matches)) {
      throw new Error("unexpected payload");
    }
    return body;
  } catch {
    return {
      state: "unavailable",
      matches: [],
      leagues: [],
      fetchedAt: null,
      message: "Live streams are unavailable right now.",
      error: `The Eddysports API returned an unexpected response (HTTP ${res.status}).`,
    };
  }
}

import { addDaysKey, dateKeyAtOffset, localOffsetMinutes } from "../shared/dates";
import type {
  ChatPayload,
  ClubDetailPayload,
  CompetitionCode,
  HeadToHeadPayload,
  MatchDetailPayload,
  MatchesPayload,
  MatchItem,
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
  date?: string,
): Promise<MatchesPayload> {
  const tz = localOffsetMinutes();
  const dateSuffix = date ? `&date=${encodeURIComponent(date)}` : "";
  const suffix = fresh ? `&fresh=1&_=${Date.now()}` : "";
  let res: Response;
  try {
    res = await fetch(`/api/matches?tz=${tz}${dateSuffix}${suffix}`, {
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

export async function fetchLiveSnapshot(
  signal?: AbortSignal,
): Promise<{ matches: MatchItem[]; fetchedAt: string } | null> {
  try {
    const res = await fetch("/api/live", {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { matches?: MatchItem[]; fetchedAt?: string };
    if (!Array.isArray(body?.matches)) return null;
    return {
      matches: body.matches,
      fetchedAt: typeof body.fetchedAt === "string" ? body.fetchedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function fetchMatchDetail(
  match: MatchItem,
  signal?: AbortSignal,
  fresh = false,
): Promise<MatchDetailPayload> {
  try {
    const params = new URLSearchParams({
      competition: match.competition,
      date: match.utcDate,
      home: match.home.shortName || match.home.name,
      away: match.away.shortName || match.away.name,
      venue: match.venue ?? "",
    });
    if (fresh) {
      params.set("fresh", "1");
      params.set("_", String(Date.now()));
    }
    const res = await fetch(`/api/matches/${match.id}?${params.toString()}`, {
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

export async function fetchChatMessages(
  room: string,
  signal?: AbortSignal,
): Promise<ChatPayload | null> {
  try {
    const res = await fetch(`/api/chat?room=${encodeURIComponent(room)}`, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as ChatPayload;
    if (!body || !Array.isArray(body.messages)) {
      return null;
    }
    return body;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

export async function postChatMessage(
  room: string,
  author: string,
  text: string,
): Promise<ChatPayload | null> {
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ room, author, text }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as ChatPayload;
    return body && Array.isArray(body.messages) ? body : null;
  } catch {
    return null;
  }
}

export async function deleteChatMessage(
  room: string,
  messageId: string,
  moderationKey: string,
): Promise<{ payload: ChatPayload } | { error: string }> {
  const query = new URLSearchParams({ room, id: messageId });
  try {
    const res = await fetch(`/api/chat?${query}`, {
      method: "DELETE",
      headers: {
        Accept: "application/json",
        "X-Chat-Moderation-Key": moderationKey,
      },
      cache: "no-store",
    });
    const body = (await res.json()) as ChatPayload & { error?: string };
    if (!res.ok) return { error: body?.error ?? "Couldn't delete that comment." };
    if (!body || !Array.isArray(body.messages)) return { error: "Unexpected response from chat." };
    return { payload: body };
  } catch {
    return { error: "Chat couldn't be reached. Try again." };
  }
}

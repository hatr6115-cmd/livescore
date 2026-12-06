// src/server/vercel.ts
import { getRequestListener } from "@hono/node-server";

// src/server/app.ts
import { Hono } from "hono";
import { trimTrailingSlash } from "hono/trailing-slash";

// src/shared/competitions.ts
var COMPETITIONS = [
  {
    code: "PL",
    name: "Premier League",
    shortName: "Premier League",
    area: "England",
    blurb: "England\u2019s top flight: 20 clubs, 38 matchdays from August to May.",
    uclEnd: 4,
    relStart: 18,
    tableNote: "Top 4 qualify for the Champions League; 18th\u201320th are relegated."
  },
  {
    code: "CL",
    name: "UEFA Champions League",
    shortName: "Champions League",
    area: "Europe",
    blurb: "Europe\u2019s premier club competition: a league phase followed by knockout rounds.",
    uclEnd: 8,
    playoffRange: [9, 24],
    relStart: 25,
    tableNote: "Top 8 advance directly to the Round of 16; 9th\u201324th enter knockout play-offs; 25th\u201336th are eliminated."
  },
  {
    code: "PD",
    name: "Primera Divisi\xF3n",
    shortName: "LaLiga",
    area: "Spain",
    blurb: "Spain\u2019s first division: 20 clubs, 38 matchdays.",
    uclEnd: 4,
    relStart: 18,
    tableNote: "Top 4 qualify for the Champions League; 18th\u201320th are relegated."
  },
  {
    code: "SA",
    name: "Serie A",
    shortName: "Serie A",
    area: "Italy",
    blurb: "Italy\u2019s top division: 20 clubs, 38 matchdays.",
    uclEnd: 4,
    relStart: 18,
    tableNote: "Top 4 qualify for the Champions League; 18th\u201320th are relegated."
  },
  {
    code: "BL1",
    name: "Bundesliga",
    shortName: "Bundesliga",
    area: "Germany",
    blurb: "Germany\u2019s top flight: 18 clubs, 34 matchdays.",
    uclEnd: 4,
    playoffRange: [16, 16],
    relStart: 17,
    tableNote: "Top 4 qualify for the Champions League; 16th enters a relegation play-off; 17th\u201318th are relegated."
  },
  {
    code: "FL1",
    name: "Ligue 1",
    shortName: "Ligue 1",
    area: "France",
    blurb: "France\u2019s top division: 18 clubs, 34 matchdays.",
    uclEnd: 4,
    playoffRange: [16, 16],
    relStart: 17,
    tableNote: "Top 3 qualify directly for the Champions League (4th enters qualifying); 16th enters a relegation play-off; 17th\u201318th are relegated."
  }
];
var COMPETITION_CODES = COMPETITIONS.map((c) => c.code);
var COMPETITION_BY_CODE = Object.fromEntries(
  COMPETITIONS.map((c) => [c.code, c])
);
function isCompetitionCode(value) {
  return COMPETITION_CODES.includes(value);
}

// src/shared/dates.ts
function addDaysKey(dateKey, deltaDays) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + deltaDays)).toISOString().slice(0, 10);
}
function dateKeyAtOffset(utcMs, offsetMinutes) {
  return new Date(utcMs + offsetMinutes * 6e4).toISOString().slice(0, 10);
}
function midnightUtc(dateKey, offsetMinutes) {
  return Date.parse(`${dateKey}T00:00:00Z`) - offsetMinutes * 6e4;
}

// src/server/demo.ts
var CLUBS = {
  PL: [
    ["Arsenal", "Arsenal", "AR"],
    ["Chelsea", "Chelsea", "CH"],
    ["Liverpool", "Liverpool", "LI"],
    ["Manchester City", "Man City", "MC"],
    ["Manchester United", "Man United", "MU"],
    ["Tottenham Hotspur", "Tottenham", "TH"],
    ["Newcastle United", "Newcastle", "NU"],
    ["Aston Villa", "Aston Villa", "AV"],
    ["Brighton & Hove Albion", "Brighton", "BH"],
    ["West Ham United", "West Ham", "WH"],
    ["Everton", "Everton", "EV"],
    ["Fulham", "Fulham", "FU"]
  ],
  CL: [
    ["Real Madrid", "Real Madrid", "RM"],
    ["Barcelona", "Barcelona", "BA"],
    ["Bayern Munich", "Bayern", "BM"],
    ["Paris Saint-Germain", "PSG", "PS"],
    ["Liverpool", "Liverpool", "LI"],
    ["Manchester City", "Man City", "MC"],
    ["Arsenal", "Arsenal", "AR"],
    ["Inter Milan", "Inter", "IN"],
    ["Juventus", "Juventus", "JU"],
    ["Borussia Dortmund", "Dortmund", "BD"],
    ["Atl\xE9tico Madrid", "Atl\xE9tico", "AT"],
    ["Bayer Leverkusen", "Leverkusen", "BL"]
  ],
  PD: [
    ["Real Madrid", "Real Madrid", "RM"],
    ["Barcelona", "Barcelona", "BA"],
    ["Atl\xE9tico Madrid", "Atl\xE9tico", "AT"],
    ["Athletic Club", "Athletic", "AC"],
    ["Real Sociedad", "Sociedad", "RS"],
    ["Real Betis", "Betis", "RB"],
    ["Villarreal", "Villarreal", "VI"],
    ["Valencia", "Valencia", "VA"],
    ["Sevilla", "Sevilla", "SE"],
    ["Girona", "Girona", "GI"],
    ["Celta Vigo", "Celta", "CV"],
    ["Osasuna", "Osasuna", "OS"]
  ],
  SA: [
    ["Inter Milan", "Inter", "IN"],
    ["AC Milan", "Milan", "MI"],
    ["Juventus", "Juventus", "JU"],
    ["Napoli", "Napoli", "NA"],
    ["Atalanta", "Atalanta", "AT"],
    ["AS Roma", "Roma", "RO"],
    ["Lazio", "Lazio", "LA"],
    ["Fiorentina", "Fiorentina", "FI"],
    ["Bologna", "Bologna", "BO"],
    ["Torino", "Torino", "TO"],
    ["Udinese", "Udinese", "UD"],
    ["Genoa", "Genoa", "GE"]
  ],
  BL1: [
    ["Bayern Munich", "Bayern", "BM"],
    ["Bayer Leverkusen", "Leverkusen", "BL"],
    ["Borussia Dortmund", "Dortmund", "BD"],
    ["RB Leipzig", "Leipzig", "RL"],
    ["VfB Stuttgart", "Stuttgart", "VS"],
    ["Eintracht Frankfurt", "Frankfurt", "EF"],
    ["SC Freiburg", "Freiburg", "SF"],
    ["VfL Wolfsburg", "Wolfsburg", "VW"],
    ["Borussia M\xF6nchengladbach", "Gladbach", "MG"],
    ["Werder Bremen", "Werder", "WB"],
    ["FC Augsburg", "Augsburg", "AU"],
    ["TSG Hoffenheim", "Hoffenheim", "HO"]
  ],
  FL1: [
    ["Paris Saint-Germain", "PSG", "PS"],
    ["AS Monaco", "Monaco", "MO"],
    ["Olympique de Marseille", "Marseille", "OM"],
    ["Lille", "Lille", "LI"],
    ["Olympique Lyonnais", "Lyon", "OL"],
    ["OGC Nice", "Nice", "NI"],
    ["RC Lens", "Lens", "LE"],
    ["Stade Rennais", "Rennes", "RE"],
    ["Stade Brestois", "Brest", "BR"],
    ["RC Strasbourg", "Strasbourg", "ST"],
    ["Toulouse FC", "Toulouse", "TO"],
    ["FC Nantes", "Nantes", "NA"]
  ]
};
var DAILY_COUNTS = {
  PL: 3,
  CL: 2,
  PD: 2,
  SA: 2,
  BL1: 2,
  FL1: 1
};
var KICKOFF_MINUTES = [810, 960, 1110, 1200, 1305];
var MINUTE_MS = 6e4;
var FULL_MATCH_MINUTES = 115;
function hashString(...parts) {
  let hash = 2166136261;
  const input = parts.join("|");
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
var clamp = (val, min, max) => Math.min(Math.max(val, min), max);
function pickKickoffSlots(dateKey, code, count, avoidMinute) {
  return KICKOFF_MINUTES.map((slot, idx) => ({ slot, key: hashString(dateKey, code, idx) })).filter(({ slot }) => avoidMinute === void 0 || Math.abs(slot - avoidMinute) >= 60).sort((a, b) => a.key - b.key).slice(0, count).map((item) => item.slot).sort((a, b) => a - b);
}
function featuredSlot(code, nowMs, dayStart, dayEnd) {
  if (code === "PL") {
    const kickoff = clamp(nowMs - 55 * MINUTE_MS, dayStart + 10 * MINUTE_MS, dayEnd - 130 * MINUTE_MS);
    const minute = clamp(Math.floor((nowMs - kickoff) / MINUTE_MS) + 1, 1, 90);
    return { kickoff, status: "IN_PLAY", minute };
  }
  if (code === "SA") {
    return {
      kickoff: clamp(nowMs - 200 * MINUTE_MS, dayStart + 5 * MINUTE_MS, dayEnd - 180 * MINUTE_MS),
      status: "FINISHED",
      minute: null
    };
  }
  if (code === "PD") {
    return {
      kickoff: clamp(nowMs + 120 * MINUTE_MS, dayStart + 5 * MINUTE_MS, dayEnd - 60 * MINUTE_MS),
      status: "SCHEDULED",
      minute: null
    };
  }
  return null;
}
function statusFromKickoff(kickoff, nowMs) {
  const elapsed = nowMs - kickoff;
  if (elapsed < 0) return { status: "SCHEDULED", minute: null };
  if (elapsed >= FULL_MATCH_MINUTES * MINUTE_MS) return { status: "FINISHED", minute: null };
  const min = Math.floor(elapsed / MINUTE_MS) + 1;
  if (min <= 45) return { status: "IN_PLAY", minute: min };
  if (min <= 60) return { status: "PAUSED", minute: 45 };
  return { status: "IN_PLAY", minute: Math.min(90, min - 15) };
}
function toTeamInfo(tuple) {
  return {
    name: tuple[0],
    shortName: tuple[1],
    initials: tuple[2],
    crest: null
  };
}
function buildDemoMatches(params) {
  const { nowMs, tz, today, windowStart, windowEnd } = params;
  const matches = [];
  for (let dateKey = windowStart; dateKey <= windowEnd; dateKey = addDaysKey(dateKey, 1)) {
    const dayStart = midnightUtc(dateKey, tz);
    const dayEnd = dayStart + 864e5;
    COMPETITIONS.forEach((comp, compIdx) => {
      const clubs = CLUBS[comp.code];
      const special = dateKey === today ? featuredSlot(comp.code, nowMs, dayStart, dayEnd) : null;
      const avoidMinute = special ? Math.round((special.kickoff - dayStart) / MINUTE_MS) : void 0;
      const slots = pickKickoffSlots(dateKey, comp.code, DAILY_COUNTS[comp.code], avoidMinute).map(
        (slotMin) => {
          const kickoff = dayStart + slotMin * MINUTE_MS;
          return { kickoff, ...statusFromKickoff(kickoff, nowMs) };
        }
      );
      if (special) slots.unshift(special);
      slots.sort((a, b) => a.kickoff - b.kickoff);
      slots.forEach((slot, idx) => {
        const seed = hashString(dateKey, comp.code, idx);
        const homeIdx = seed % clubs.length;
        let awayIdx = (seed >>> 4) % (clubs.length - 1);
        if (awayIdx >= homeIdx) awayIdx++;
        let homeGoals = seed % 4;
        let awayGoals = (seed >>> 2) % 3;
        const hasPlayed = slot.status !== "SCHEDULED";
        if (hasPlayed) {
          const maxGoals = slot.status === "PAUSED" || (slot.minute ?? 0) < 20 ? 0 : (slot.minute ?? 0) < 45 ? 1 : (slot.minute ?? 0) < 70 ? 2 : 3;
          homeGoals = Math.min(homeGoals, maxGoals);
          awayGoals = Math.min(awayGoals, maxGoals);
        }
        matches.push({
          id: Number(`${dateKey.replace(/-/g, "")}${compIdx}${idx}`),
          competition: comp.code,
          utcDate: new Date(slot.kickoff).toISOString(),
          status: slot.status,
          minute: slot.minute,
          matchday: 1 + (seed >>> 6) % (comp.code === "CL" ? 8 : 38),
          stage: comp.code === "CL" ? "LEAGUE_STAGE" : "REGULAR_SEASON",
          group: null,
          venue: null,
          home: toTeamInfo(clubs[homeIdx]),
          away: toTeamInfo(clubs[awayIdx]),
          score: {
            fullTime: hasPlayed ? { home: homeGoals, away: awayGoals } : { home: null, away: null },
            halfTime: slot.status === "FINISHED" || slot.status === "PAUSED" ? {
              home: Math.min(homeGoals, seed % 2),
              away: Math.min(awayGoals, (seed >>> 9) % 2)
            } : null
          }
        });
      });
    });
  }
  return matches;
}
function buildDemoStandings(codes) {
  return codes.map((code) => {
    const clubs = CLUBS[code] ?? [];
    const played = code === "CL" ? 8 : 24;
    const rows = clubs.map((club, idx) => {
      const seed = hashString(code, club[0]);
      const jitter = (seed % 100 / 100 - 0.5) * 0.12;
      const ppg = Math.max(0.45, 2.35 - idx * 0.165 + jitter);
      const targetPts = Math.max(3, Math.round(played * ppg));
      let won = Math.min(played, Math.round(targetPts / 3 * 0.82));
      let drawn = targetPts - won * 3;
      if (drawn < 0) {
        won = Math.floor(targetPts / 3);
        drawn = targetPts - won * 3;
      }
      if (won + drawn > played) {
        drawn = played - won;
      }
      const lost = played - won - drawn;
      const points = won * 3 + drawn;
      const goalsFor = Math.max(4, Math.round(played * (1.8 - idx * 0.08) + (seed >>> 3) % 5 - 2));
      const goalsAgainst = Math.max(
        4,
        Math.round(played * (0.85 + idx * 0.07) + (seed >>> 5) % 5 - 2)
      );
      const winProb = Math.min(0.8, Math.max(0.1, ppg / 3));
      const form = Array.from({ length: 5 }, (_, slotIdx) => {
        const roll = (seed >>> 7 + slotIdx * 4) % 100 / 100;
        return roll < winProb ? "W" : roll < winProb + 0.25 ? "D" : "L";
      });
      return {
        position: 0,
        team: toTeamInfo(club),
        played,
        won,
        drawn,
        lost,
        points,
        goalsFor,
        goalsAgainst,
        goalDifference: goalsFor - goalsAgainst,
        form
      };
    });
    rows.sort(
      (a, b) => b.points - a.points || b.goalDifference - a.goalDifference || b.goalsFor - a.goalsFor
    );
    rows.forEach((row, idx) => {
      row.position = idx + 1;
    });
    const compName = COMPETITIONS.find((c) => c.code === code)?.name ?? code;
    return { competition: code, name: compName, table: rows };
  });
}
var DEMO_SCORERS = {
  PL: ["Bukayo Saka", "Erling Haaland", "Mohamed Salah", "Cole Palmer", "Alexander Isak"],
  CL: ["Kylian Mbapp\xE9", "Harry Kane", "Robert Lewandowski", "Vin\xEDcius J\xFAnior", "Lautaro Mart\xEDnez"],
  PD: ["Kylian Mbapp\xE9", "Robert Lewandowski", "Raphinha", "Juli\xE1n \xC1lvarez", "Nico Williams"],
  SA: ["Lautaro Mart\xEDnez", "Marcus Thuram", "Mateo Retegui", "Du\u0161an Vlahovi\u0107", "Romelu Lukaku"],
  BL1: ["Harry Kane", "Omar Marmoush", "Florian Wirtz", "Serhou Guirassy", "Benjamin \u0160e\u0161ko"],
  FL1: ["Bradley Barcola", "Mason Greenwood", "Jonathan David", "Ousmane Demb\xE9l\xE9", "Alexandre Lacazette"]
};
function buildDemoScorers(code) {
  const clubs = CLUBS[code] ?? [];
  const names = DEMO_SCORERS[code] ?? [];
  return names.map((player, idx) => {
    const club = clubs[idx % clubs.length];
    return {
      rank: idx + 1,
      player,
      nationality: null,
      team: toTeamInfo(club),
      playedMatches: 14,
      goals: Math.max(4, 15 - idx * 2),
      assists: Math.max(1, 6 - idx),
      penalties: idx % 2 === 0 ? 2 : 1
    };
  });
}

// src/server/normalizers.ts
function buildInitials(name) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
function normalizeTeam(team) {
  const name = team?.name?.trim() || team?.shortName?.trim() || "Unknown";
  const shortName = team?.shortName?.trim() || name;
  const crest = typeof team?.crest === "string" && team.crest.startsWith("https://") ? team.crest : null;
  return {
    id: numOrNull(team?.id),
    name,
    shortName,
    initials: buildInitials(shortName),
    crest
  };
}
function numOrNull(value) {
  return typeof value === "number" ? value : null;
}

// src/server/feed.ts
var MATCHES_ENDPOINT = "https://api.football-data.org/v4/matches";
var CACHE_TTL_MS = 8e3;
var FORCE_REFRESH_MIN_AGE_MS = 2e3;
var WINDOW_PAST_DAYS = 2;
var WINDOW_FUTURE_DAYS = 4;
var UPSTREAM_PAST_DAYS = 3;
var UPSTREAM_FUTURE_DAYS = 5;
var VALID_STATUSES = /* @__PURE__ */ new Set([
  "SCHEDULED",
  "TIMED",
  "IN_PLAY",
  "PAUSED",
  "FINISHED",
  "POSTPONED",
  "SUSPENDED",
  "CANCELLED",
  "AWARDED"
]);
function normalizeMatch(raw) {
  const m = raw;
  const code = m?.competition?.code;
  if (typeof m?.id !== "number" || typeof m.utcDate !== "string" || !code || !isCompetitionCode(code) || Number.isNaN(Date.parse(m.utcDate))) {
    return null;
  }
  const status = typeof m.status === "string" && VALID_STATUSES.has(m.status) ? m.status : "SCHEDULED";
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
        away: numOrNull(m.score?.fullTime?.away)
      },
      halfTime: halfTime ? {
        home: numOrNull(halfTime.home),
        away: numOrNull(halfTime.away)
      } : null
    }
  };
}
function normalizeMatchDetail(raw, fallbackId) {
  const m = raw;
  const referees = Array.isArray(m?.referees) ? m.referees.filter((r) => typeof r?.name === "string" && r.name.trim() !== "").map((r) => r.name.trim()) : [];
  const goals = Array.isArray(m?.goals) ? m.goals.filter((g) => typeof g?.scorer?.name === "string" && g.scorer.name.trim() !== "").map((g) => ({
    minute: numOrNull(g.minute),
    injuryTime: numOrNull(g.injuryTime),
    type: g.type?.trim() || "REGULAR",
    team: g.team?.shortName?.trim() || g.team?.name?.trim() || null,
    scorer: g.scorer.name.trim(),
    assist: g.assist?.name?.trim() || null
  })) : [];
  const bookings = Array.isArray(m?.bookings) ? m.bookings.filter((b) => typeof b?.player?.name === "string" && b.player.name.trim() !== "").map((b) => ({
    minute: numOrNull(b.minute),
    card: b.card?.trim() || "YELLOW",
    team: b.team?.shortName?.trim() || b.team?.name?.trim() || null,
    player: b.player.name.trim()
  })) : [];
  return {
    id: typeof m?.id === "number" ? m.id : fallbackId,
    attendance: numOrNull(m?.attendance),
    venue: typeof m?.venue === "string" && m.venue.trim() !== "" ? m.venue.trim() : null,
    referees,
    goals,
    bookings
  };
}
var H2H_CACHE_TTL_MS = 6e4;
function normalizeH2H(raw) {
  const body = raw;
  if (!body || typeof body !== "object") return null;
  const recentMatches = Array.isArray(body.matches) ? body.matches.map(normalizeMatch).filter((m) => m !== null).slice(0, 6) : [];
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
    recentMatches
  };
}
function createFeed(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || void 0;
  let cache = null;
  let inFlight = null;
  let upstreamCalls = 0;
  const detailCache = /* @__PURE__ */ new Map();
  const detailInFlight = /* @__PURE__ */ new Map();
  const h2hCache = /* @__PURE__ */ new Map();
  const h2hInFlight = /* @__PURE__ */ new Map();
  function buildRange(utcMs) {
    const todayUtc = new Date(utcMs).toISOString().slice(0, 10);
    const dateFrom = addDaysKey(todayUtc, -UPSTREAM_PAST_DAYS);
    const dateTo = addDaysKey(todayUtc, UPSTREAM_FUTURE_DAYS);
    return { dateFrom, dateTo, key: `${dateFrom}..${dateTo}` };
  }
  async function fetchUpstream(range) {
    upstreamCalls++;
    const url = `${MATCHES_ENDPOINT}?dateFrom=${range.dateFrom}&dateTo=${range.dateTo}&competitions=${COMPETITION_CODES.join(",")}`;
    const res = await fetchImpl(url, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(1e4)
    });
    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }
    const body = await res.json();
    if (!Array.isArray(body?.matches)) {
      throw new Error("Football-Data.org returned an unexpected payload");
    }
    const entry = {
      matches: body.matches.map(normalizeMatch).filter((m) => m !== null),
      fetchedAt: now(),
      rangeKey: range.key
    };
    cache = entry;
    return entry;
  }
  async function getMatches(tzOffsetMinutes, forceFresh = false) {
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
          message: "Sample fixtures \u2014 no live scores are connected."
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
    const range = buildRange(currentMs);
    const liveCacheControl = "no-store";
    const liveMessage = "Live scores from Football-Data.org.";
    const respond = (entry, state, message, cacheControl, error) => ({
      payload: {
        state,
        matches: entry.matches,
        ...windowMeta,
        fetchedAt: new Date(entry.fetchedAt).toISOString(),
        message,
        ...error ? { error } : {}
      },
      status: 200,
      cacheControl
    });
    const maxCacheAge = forceFresh ? FORCE_REFRESH_MIN_AGE_MS : CACHE_TTL_MS;
    if (cache && cache.rangeKey === range.key && currentMs - cache.fetchedAt < maxCacheAge) {
      return respond(cache, "live", liveMessage, liveCacheControl);
    }
    try {
      const entry = await (inFlight ??= fetchUpstream(range).finally(() => {
        inFlight = null;
      }));
      return respond(entry, "live", liveMessage, liveCacheControl);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Unknown upstream error";
      if (cache && cache.rangeKey === range.key) {
        return respond(
          cache,
          "cached",
          "The upstream feed is unavailable \u2014 showing the last successful update.",
          liveCacheControl,
          errorMessage
        );
      }
      return {
        payload: {
          state: "unavailable",
          matches: [],
          ...windowMeta,
          fetchedAt: null,
          message: "Scores are unavailable right now.",
          error: errorMessage
        },
        status: 503,
        cacheControl: "no-store"
      };
    }
  }
  async function fetchMatchDetailUpstream(matchId) {
    const res = await fetchImpl(`${MATCHES_ENDPOINT}/${matchId}`, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(8e3)
    });
    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }
    const body = await res.json();
    const entry = {
      detail: normalizeMatchDetail(body, matchId),
      fetchedAt: now()
    };
    detailCache.set(matchId, entry);
    return entry;
  }
  async function getMatchDetail(matchId, forceFresh = false) {
    if (!token) {
      return {
        payload: { state: "demo", detail: null, fetchedAt: null },
        status: 200,
        cacheControl: "no-store"
      };
    }
    const currentMs = now();
    const cached = detailCache.get(matchId);
    const maxCacheAge = forceFresh ? FORCE_REFRESH_MIN_AGE_MS : CACHE_TTL_MS;
    if (cached && currentMs - cached.fetchedAt < maxCacheAge) {
      return {
        payload: {
          state: "live",
          detail: cached.detail,
          fetchedAt: new Date(cached.fetchedAt).toISOString()
        },
        status: 200,
        cacheControl: "no-store"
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
          fetchedAt: new Date(entry.fetchedAt).toISOString()
        },
        status: 200,
        cacheControl: "no-store"
      };
    } catch {
      if (cached) {
        return {
          payload: {
            state: "live",
            detail: cached.detail,
            fetchedAt: new Date(cached.fetchedAt).toISOString()
          },
          status: 200,
          cacheControl: "no-store"
        };
      }
      return {
        payload: { state: "basic", detail: null, fetchedAt: null },
        status: 200,
        cacheControl: "no-store"
      };
    }
  }
  async function getMatchHeadToHead(matchId) {
    if (!token) {
      return {
        payload: { state: "demo", h2h: null },
        status: 200,
        cacheControl: "no-store"
      };
    }
    const currentMs = now();
    const cached = h2hCache.get(matchId);
    if (cached && currentMs - cached.fetchedAt < H2H_CACHE_TTL_MS) {
      return {
        payload: { state: "live", h2h: cached.h2h },
        status: 200,
        cacheControl: "no-store"
      };
    }
    try {
      let pending = h2hInFlight.get(matchId);
      if (!pending) {
        pending = (async () => {
          const res = await fetchImpl(`${MATCHES_ENDPOINT}/${matchId}/head2head?limit=6`, {
            headers: {
              "X-Auth-Token": token,
              Accept: "application/json"
            },
            signal: AbortSignal.timeout(8e3)
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const parsed = normalizeH2H(await res.json());
          if (!parsed) return null;
          const entry2 = { h2h: parsed, fetchedAt: now() };
          h2hCache.set(matchId, entry2);
          return entry2;
        })().finally(() => {
          h2hInFlight.delete(matchId);
        });
        h2hInFlight.set(matchId, pending);
      }
      const entry = await pending;
      return {
        payload: { state: entry ? "live" : "unavailable", h2h: entry?.h2h ?? null },
        status: 200,
        cacheControl: "no-store"
      };
    } catch {
      return {
        payload: {
          state: cached ? "live" : "unavailable",
          h2h: cached?.h2h ?? null
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
  }
  return {
    getMatches,
    getMatchDetail,
    getMatchHeadToHead,
    mode: () => token ? "live" : "demo",
    stats: () => ({ upstreamCalls, cached: cache !== null })
  };
}

// src/server/preview.ts
var MATCHES_ENDPOINT2 = "https://api.football-data.org/v4/matches";
var TEAMS_ENDPOINT = "https://api.football-data.org/v4/teams";
var PREVIEW_TTL_MS = 6e4;
var RECENT_TTL_MS = 5 * 6e4;
var RECENT_LIMIT = 5;
var XI_SIZE = 11;
var UNFOLD_HEADERS = { "X-Unfold-Lineups": "true" };
function trimmedString(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}
function toKeyedPlayer(raw) {
  const p = raw;
  const name = trimmedString(p?.name);
  if (!name) return null;
  const id = numOrNull(p?.id);
  return {
    key: id !== null ? `id:${id}` : `name:${name}`,
    player: {
      name,
      shirtNumber: numOrNull(p?.shirtNumber),
      position: trimmedString(p?.position)
    }
  };
}
function toPlayers(list) {
  if (!Array.isArray(list)) return [];
  return list.map(toKeyedPlayer).filter((entry) => entry !== null).map((entry) => entry.player);
}
function positionRank(position) {
  const p = (position ?? "").toLowerCase();
  if (p.includes("goal")) return 0;
  if (p.includes("def") || p.includes("back")) return 1;
  if (p.includes("mid")) return 2;
  if (p.includes("off") || p.includes("att") || p.includes("for") || p.includes("wing") || p.includes("strik")) {
    return 3;
  }
  return 4;
}
function sideFor(match, teamId) {
  if (numOrNull(match.homeTeam?.id) === teamId) return match.homeTeam ?? null;
  if (numOrNull(match.awayTeam?.id) === teamId) return match.awayTeam ?? null;
  return null;
}
function resultFor(match, teamId) {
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
  const result = goalsFor > goalsAgainst ? "W" : goalsFor === goalsAgainst ? "D" : "L";
  return {
    id: match.id,
    utcDate: match.utcDate,
    competition: code,
    opponent: normalizeTeam(isHome ? awaySide : homeSide),
    home: isHome,
    goalsFor,
    goalsAgainst,
    result
  };
}
function recentRows(matches, teamId) {
  const rows = [];
  for (const match of matches) {
    const result = resultFor(match, teamId);
    if (result) rows.push({ match, result });
  }
  rows.sort((a, b) => Date.parse(b.result.utcDate) - Date.parse(a.result.utcDate));
  return rows.slice(0, RECENT_LIMIT);
}
function officialLineup(side) {
  const startingXI = toPlayers(side.lineup);
  if (startingXI.length === 0) return null;
  return {
    status: "official",
    formation: trimmedString(side.formation),
    coach: trimmedString(side.coach?.name),
    startingXI,
    bench: toPlayers(side.bench),
    basedOnMatches: 0
  };
}
function predictedLineup(rows, teamId) {
  const counts = /* @__PURE__ */ new Map();
  const formations = /* @__PURE__ */ new Map();
  let basedOn = 0;
  rows.forEach((row, idx) => {
    const side = sideFor(row.match, teamId);
    if (!side || !Array.isArray(side.lineup)) return;
    const starters = side.lineup.map(toKeyedPlayer).filter((entry) => entry !== null);
    if (starters.length === 0) return;
    basedOn++;
    const formation2 = trimmedString(side.formation);
    if (formation2) formations.set(formation2, (formations.get(formation2) ?? 0) + 1);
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
  const startingXI = xi.map((entry) => entry.player).sort((a, b) => positionRank(a.position) - positionRank(b.position));
  return {
    status: "predicted",
    formation,
    coach: null,
    startingXI,
    bench: [],
    basedOnMatches: basedOn
  };
}
function buildTeamPreview(side, teamId, recentMatches) {
  const rows = recentRows(recentMatches, teamId);
  const recent = rows.map((row) => row.result);
  return {
    team: normalizeTeam(side),
    form: recent.slice().reverse().map((r) => r.result),
    recent,
    lineup: officialLineup(side) ?? predictedLineup(rows, teamId)
  };
}
function createPreview(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || void 0;
  const previewCache = /* @__PURE__ */ new Map();
  const previewInFlight = /* @__PURE__ */ new Map();
  const recentCache = /* @__PURE__ */ new Map();
  const recentInFlight = /* @__PURE__ */ new Map();
  async function getJson(url, timeoutMs) {
    const res = await fetchImpl(url, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json",
        ...UNFOLD_HEADERS
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }
    return res.json();
  }
  async function recentMatchesFor(teamId) {
    const cached = recentCache.get(teamId);
    if (cached && now() - cached.fetchedAt < RECENT_TTL_MS) return cached.matches;
    let pending = recentInFlight.get(teamId);
    if (!pending) {
      pending = (async () => {
        const body = await getJson(
          `${TEAMS_ENDPOINT}/${teamId}/matches?status=FINISHED&limit=${RECENT_LIMIT}`,
          8e3
        );
        const matches = Array.isArray(body?.matches) ? body.matches : [];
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
      return cached?.matches ?? [];
    }
  }
  async function buildPreview(matchId) {
    const detail = await getJson(`${MATCHES_ENDPOINT2}/${matchId}`, 8e3);
    const homeSide = detail?.homeTeam;
    const awaySide = detail?.awayTeam;
    const homeId = numOrNull(homeSide?.id);
    const awayId = numOrNull(awaySide?.id);
    if (!homeSide || !awaySide || homeId === null || awayId === null) {
      throw new Error("Football-Data.org match is missing team ids");
    }
    const [homeRecent, awayRecent] = await Promise.all([
      recentMatchesFor(homeId),
      recentMatchesFor(awayId)
    ]);
    const entry = {
      preview: {
        home: buildTeamPreview(homeSide, homeId, homeRecent),
        away: buildTeamPreview(awaySide, awayId, awayRecent)
      },
      fetchedAt: now()
    };
    previewCache.set(matchId, entry);
    return entry;
  }
  function livePayload(entry) {
    return {
      state: "live",
      preview: entry.preview,
      fetchedAt: new Date(entry.fetchedAt).toISOString()
    };
  }
  async function getMatchPreview(matchId) {
    if (!token) {
      return {
        payload: { state: "demo", preview: null, fetchedAt: null },
        status: 200,
        cacheControl: "no-store"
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
        cacheControl: "no-store"
      };
    }
  }
  return { getMatchPreview };
}

// src/server/scorers.ts
var SCORERS_ENDPOINT = "https://api.football-data.org/v4/competitions";
var SCORERS_CACHE_TTL_MS = 6e4;
function normalizeScorers(raw) {
  const body = raw;
  if (!Array.isArray(body?.scorers)) return null;
  const rows = [];
  for (const item of body.scorers) {
    const playerName = item?.player?.name?.trim();
    if (!playerName) continue;
    rows.push({
      rank: rows.length + 1,
      player: playerName,
      nationality: item?.player?.nationality?.trim() || null,
      team: normalizeTeam(item?.team),
      playedMatches: numOrNull(item?.playedMatches),
      goals: numOrNull(item?.goals) ?? 0,
      assists: numOrNull(item?.assists),
      penalties: numOrNull(item?.penalties)
    });
  }
  return rows;
}
function createScorers(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || void 0;
  const cache = /* @__PURE__ */ new Map();
  const inFlight = /* @__PURE__ */ new Map();
  async function fetchUpstream(code) {
    const res = await fetchImpl(`${SCORERS_ENDPOINT}/${code}/scorers?limit=20`, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(1e4)
    });
    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }
    const rows = normalizeScorers(await res.json());
    if (!rows) {
      throw new Error("Football-Data.org returned an unexpected payload");
    }
    const entry = { scorers: rows, fetchedAt: now() };
    cache.set(code, entry);
    return entry;
  }
  function getOrFetch(code) {
    const existing = inFlight.get(code);
    if (existing) return existing;
    const promise = fetchUpstream(code).finally(() => {
      inFlight.delete(code);
    });
    inFlight.set(code, promise);
    return promise;
  }
  async function getScorers(code, forceFresh = false) {
    if (!token) {
      return {
        payload: {
          state: "demo",
          competition: code,
          scorers: buildDemoScorers(code),
          fetchedAt: null,
          message: "Sample top scorers \u2014 no live data is connected."
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
    const currentMs = now();
    const cached = cache.get(code);
    const maxAge = forceFresh ? 3e3 : SCORERS_CACHE_TTL_MS;
    if (cached && currentMs - cached.fetchedAt < maxAge) {
      return {
        payload: {
          state: "live",
          competition: code,
          scorers: cached.scorers,
          fetchedAt: new Date(cached.fetchedAt).toISOString(),
          message: "Top scorers from Football-Data.org."
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
    try {
      const entry = await getOrFetch(code);
      return {
        payload: {
          state: "live",
          competition: code,
          scorers: entry.scorers,
          fetchedAt: new Date(entry.fetchedAt).toISOString(),
          message: "Top scorers from Football-Data.org."
        },
        status: 200,
        cacheControl: "no-store"
      };
    } catch (err) {
      if (cached) {
        return {
          payload: {
            state: "cached",
            competition: code,
            scorers: cached.scorers,
            fetchedAt: new Date(cached.fetchedAt).toISOString(),
            message: "Showing last saved top scorers."
          },
          status: 200,
          cacheControl: "no-store"
        };
      }
      return {
        payload: {
          state: "unavailable",
          competition: code,
          scorers: [],
          fetchedAt: null,
          message: "Top scorers are unavailable right now.",
          error: err instanceof Error ? err.message : "Unknown upstream error"
        },
        status: 503,
        cacheControl: "no-store"
      };
    }
  }
  return {
    getScorers,
    mode: () => token ? "live" : "demo"
  };
}

// src/server/standings.ts
var STANDINGS_ENDPOINT = "https://api.football-data.org/v4/competitions";
var STANDINGS_CACHE_TTL_MS = 3e4;
function normalizeTable(raw, code) {
  const body = raw;
  const groups = Array.isArray(body?.standings) ? body.standings : [];
  const totalGroup = groups.find((g) => g.type === "TABLE") ?? groups[0];
  const rawRows = Array.isArray(totalGroup?.table) ? totalGroup.table : [];
  const table = [];
  for (const row of rawRows) {
    if (!row?.team) continue;
    const goalsFor = numOrNull(row.goalsFor) ?? 0;
    const goalsAgainst = numOrNull(row.goalsAgainst) ?? 0;
    const form = typeof row.form === "string" ? row.form.split(",").map((item) => item.trim()).filter((item) => item === "W" || item === "D" || item === "L") : [];
    table.push({
      position: numOrNull(row.position) ?? table.length + 1,
      team: normalizeTeam(row.team),
      played: numOrNull(row.playedGames) ?? 0,
      won: numOrNull(row.won) ?? 0,
      drawn: numOrNull(row.draw) ?? 0,
      lost: numOrNull(row.lost) ?? 0,
      points: numOrNull(row.points) ?? 0,
      goalsFor,
      goalsAgainst,
      goalDifference: numOrNull(row.goalDifference) ?? goalsFor - goalsAgainst,
      form
    });
  }
  if (table.length === 0) return null;
  const name = COMPETITION_BY_CODE[code]?.name ?? body?.competition?.name ?? code;
  return { competition: code, name, table };
}
function createStandings(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || void 0;
  const cache = /* @__PURE__ */ new Map();
  const inFlight = /* @__PURE__ */ new Map();
  async function fetchCompetition(code) {
    const res = await fetchImpl(`${STANDINGS_ENDPOINT}/${code}/standings`, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(1e4)
    });
    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }
    const table = normalizeTable(await res.json(), code);
    if (!table) {
      throw new Error("Football-Data.org returned an unexpected payload");
    }
    cache.set(code, { table, fetchedAt: now() });
    return table;
  }
  function getOrFetch(code) {
    const existing = inFlight.get(code);
    if (existing) return existing;
    const promise = fetchCompetition(code).finally(() => {
      inFlight.delete(code);
    });
    inFlight.set(code, promise);
    return promise;
  }
  async function getStandings(codes, forceFresh = false) {
    if (!token) {
      return {
        payload: {
          state: "demo",
          tables: buildDemoStandings(codes),
          fetchedAt: null,
          message: "Sample standings \u2014 no live data is connected."
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
    const currentMs = now();
    const tables = [];
    let usedCache = false;
    let uncachedError = null;
    const maxCacheAge = forceFresh ? 3e3 : STANDINGS_CACHE_TTL_MS;
    await Promise.all(
      codes.map(async (code) => {
        const entry = cache.get(code);
        if (entry && currentMs - entry.fetchedAt < maxCacheAge) {
          tables.push(entry.table);
          return;
        }
        try {
          tables.push(await getOrFetch(code));
        } catch (err) {
          if (entry) {
            usedCache = true;
            tables.push(entry.table);
          } else {
            uncachedError = err instanceof Error ? err.message : "Unknown upstream error";
          }
        }
      })
    );
    if (uncachedError) {
      return {
        payload: {
          state: "unavailable",
          tables: [],
          fetchedAt: null,
          message: "Standings are unavailable right now.",
          error: uncachedError
        },
        status: 503,
        cacheControl: "no-store"
      };
    }
    tables.sort((a, b) => codes.indexOf(a.competition) - codes.indexOf(b.competition));
    const latestFetchedAt = Math.max(...codes.map((code) => cache.get(code)?.fetchedAt ?? 0));
    return {
      payload: {
        state: usedCache ? "cached" : "live",
        tables,
        fetchedAt: new Date(latestFetchedAt).toISOString(),
        message: usedCache ? "The upstream feed is unavailable \u2014 showing the last successful update." : "League tables from Football-Data.org."
      },
      status: 200,
      cacheControl: "no-store"
    };
  }
  return {
    getStandings,
    mode: () => token ? "live" : "demo"
  };
}

// src/server/streams.ts
var RAPIDAPI_HOST = "football-live-streaming-api.p.rapidapi.com";
var STREAMS_BASE = `https://${RAPIDAPI_HOST}`;
var STREAMS_CACHE_TTL_MS = 20 * 6e4;
var STREAMS_FORCE_MIN_AGE_MS = 2 * 6e4;
var RATE_LIMIT_BACKOFF_MS = 5 * 6e4;
function safeHttpsUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return null;
}
function detectFormat(url) {
  const clean = url.split("?")[0].split("|")[0].toLowerCase();
  if (clean.endsWith(".m3u8")) return "hls";
  if (clean.endsWith(".flv")) return "flv";
  if (clean.endsWith(".mpd")) return "dash";
  return "other";
}
function serverPriority(s) {
  if (s.format === "hls" && s.type === "direct") return 0;
  if (s.format === "hls") return 1;
  if (s.format === "dash") return 2;
  if (s.format === "flv") return 3;
  return 4;
}
function normalizeStreamServer(raw, idx) {
  const s = raw;
  if (typeof s?.url !== "string" || s.url.trim() === "") return null;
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
    playable: format === "hls"
  };
}
function normalizeStreamMatch(raw, idx) {
  const m = raw;
  const homeName = typeof m?.home_team_name === "string" ? m.home_team_name.trim() : "";
  const awayName = typeof m?.away_team_name === "string" ? m.away_team_name.trim() : "";
  if (!homeName || !awayName) return null;
  const epochSec = typeof m.match_time === "number" ? m.match_time : Number(m.match_time);
  const matchTime = Number.isFinite(epochSec) && epochSec > 0 ? new Date(epochSec * 1e3).toISOString() : (/* @__PURE__ */ new Date()).toISOString();
  const rawStatus = typeof m.match_status === "string" ? m.match_status.toLowerCase() : "vs";
  const status = rawStatus === "live" ? "live" : rawStatus === "finished" || rawStatus === "ft" ? "finished" : "upcoming";
  const servers = Array.isArray(m.servers) ? m.servers.map((s, i) => normalizeStreamServer(s, i)).filter((s) => s !== null).sort((a, b) => serverPriority(a) - serverPriority(b)) : [];
  const homeScore = typeof m.homeTeamScore === "string" && m.homeTeamScore.trim() !== "" ? m.homeTeamScore.trim() : typeof m.homeTeamScore === "number" ? String(m.homeTeamScore) : null;
  const awayScore = typeof m.awayTeamScore === "string" && m.awayTeamScore.trim() !== "" ? m.awayTeamScore.trim() : typeof m.awayTeamScore === "number" ? String(m.awayTeamScore) : null;
  const leagueName = typeof m.league_name === "string" && m.league_name.trim() !== "" ? m.league_name.trim() : "Football";
  return {
    id: `${epochSec || idx}-${homeName.toLowerCase().replace(/\W+/g, "")}-${awayName.toLowerCase().replace(/\W+/g, "")}`,
    matchTime,
    status,
    leagueName,
    leagueLogo: safeHttpsUrl(m.league_logo),
    home: {
      name: homeName,
      logo: safeHttpsUrl(m.home_team_logo),
      score: status === "upcoming" ? null : homeScore
    },
    away: {
      name: awayName,
      logo: safeHttpsUrl(m.away_team_logo),
      score: status === "upcoming" ? null : awayScore
    },
    servers
  };
}
function deriveLeaguesFromMatches(matches) {
  const byLeague = /* @__PURE__ */ new Map();
  for (const m of matches) {
    const existing = byLeague.get(m.leagueName);
    if (!existing) {
      byLeague.set(m.leagueName, {
        name: m.leagueName,
        logo: m.leagueLogo,
        matches: 1,
        live: m.status === "live" ? 1 : 0,
        upcoming: m.status === "upcoming" ? 1 : 0
      });
    } else {
      existing.matches++;
      if (m.status === "live") existing.live++;
      else if (m.status === "upcoming") existing.upcoming++;
      if (!existing.logo && m.leagueLogo) existing.logo = m.leagueLogo;
    }
  }
  return Array.from(byLeague.values()).sort(
    (a, b) => b.live - a.live || b.matches - a.matches
  );
}
var RateLimitError = class extends Error {
  retryAfterMs;
  constructor(message, retryAfterMs) {
    super(message);
    this.retryAfterMs = retryAfterMs;
  }
};
function createStreams(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const apiKey = deps.apiKey?.trim() || void 0;
  let cache = null;
  let inFlight = null;
  let rateLimitedUntil = 0;
  let lastRateLimitMsg = "";
  async function fetchUpstream() {
    const headers = {
      "x-rapidapi-key": apiKey ?? "",
      "x-rapidapi-host": RAPIDAPI_HOST,
      Accept: "application/json"
    };
    const matchesRes = await fetchImpl(`${STREAMS_BASE}/matches?popular=true`, {
      headers,
      signal: AbortSignal.timeout(1e4)
    });
    if (matchesRes.status === 429) {
      const resetSec = Number(matchesRes.headers.get("x-ratelimit-requests-reset"));
      const retryMs = Number.isFinite(resetSec) && resetSec > 0 ? Math.min(resetSec * 1e3, 15 * 6e4) : RATE_LIMIT_BACKOFF_MS;
      const hours = Number.isFinite(resetSec) && resetSec > 0 ? ` (quota resets in ~${Math.max(1, Math.ceil(resetSec / 3600))}h)` : "";
      throw new RateLimitError(
        `Daily RapidAPI stream quota reached (HTTP 429)${hours}.`,
        retryMs
      );
    }
    if (!matchesRes.ok) {
      throw new Error(`Streaming API responded with HTTP ${matchesRes.status}`);
    }
    const matchesBody = await matchesRes.json();
    if (!Array.isArray(matchesBody?.matches)) {
      throw new Error("Streaming API returned an unexpected payload");
    }
    const matches = matchesBody.matches.map((m, i) => normalizeStreamMatch(m, i)).filter((m) => m !== null).sort((a, b) => {
      if (a.status === "live" && b.status !== "live") return -1;
      if (a.status !== "live" && b.status === "live") return 1;
      return Date.parse(a.matchTime) - Date.parse(b.matchTime);
    });
    const leagues = deriveLeaguesFromMatches(matches);
    const entry = { matches, leagues, fetchedAt: now() };
    cache = entry;
    rateLimitedUntil = 0;
    lastRateLimitMsg = "";
    return entry;
  }
  async function getStreams(forceFresh = false) {
    if (!apiKey) {
      return {
        payload: {
          state: "unconfigured",
          matches: [],
          leagues: [],
          fetchedAt: null,
          message: "Live streaming API key is not configured on the server."
        },
        status: 200,
        cacheControl: "no-store"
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
          message: "Live streams ready."
        },
        status: 200,
        cacheControl: cdnCacheControl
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
            error: lastRateLimitMsg
          },
          status: 200,
          cacheControl: "public, s-maxage=300"
        };
      }
      return {
        payload: {
          state: "unavailable",
          matches: [],
          leagues: [],
          fetchedAt: null,
          message: "Live streams are temporarily rate-limited.",
          error: lastRateLimitMsg
        },
        status: 503,
        cacheControl: "public, s-maxage=120"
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
          message: "Live streams ready."
        },
        status: 200,
        cacheControl: cdnCacheControl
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
            error: errorMessage
          },
          status: 200,
          cacheControl: "public, s-maxage=300"
        };
      }
      return {
        payload: {
          state: "unavailable",
          matches: [],
          leagues: [],
          fetchedAt: null,
          message: "Live streams are unavailable right now.",
          error: errorMessage
        },
        status: 503,
        cacheControl: err instanceof RateLimitError ? "public, s-maxage=120" : "no-store"
      };
    }
  }
  return {
    getStreams,
    mode: () => apiKey ? "live" : "unconfigured"
  };
}

// src/server/teams.ts
var TEAMS_ENDPOINT2 = "https://api.football-data.org/v4/teams";
var TEAM_CACHE_TTL_MS = 6e4;
function createTeams(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = deps.token?.trim() || void 0;
  const cache = /* @__PURE__ */ new Map();
  const inFlight = /* @__PURE__ */ new Map();
  async function fetchUpstream(teamId) {
    const headers = {
      "X-Auth-Token": token ?? "",
      Accept: "application/json"
    };
    const [teamRes, matchesRes] = await Promise.all([
      fetchImpl(`${TEAMS_ENDPOINT2}/${teamId}`, {
        headers,
        signal: AbortSignal.timeout(8e3)
      }),
      fetchImpl(`${TEAMS_ENDPOINT2}/${teamId}/matches?limit=10`, {
        headers,
        signal: AbortSignal.timeout(8e3)
      }).catch(() => null)
    ]);
    if (!teamRes.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${teamRes.status}`);
    }
    const rawTeam = await teamRes.json();
    let matches = [];
    if (matchesRes && matchesRes.ok) {
      const rawMatches = await matchesRes.json();
      if (Array.isArray(rawMatches?.matches)) {
        matches = rawMatches.matches.map(normalizeMatch).filter((m) => m !== null);
      }
    }
    const name = rawTeam?.name?.trim() || rawTeam?.shortName?.trim() || "Unknown club";
    const club = {
      id: numOrNull(rawTeam?.id) ?? teamId,
      name,
      shortName: rawTeam?.shortName?.trim() || name,
      crest: typeof rawTeam?.crest === "string" && rawTeam.crest.startsWith("https://") ? rawTeam.crest : null,
      venue: rawTeam?.venue?.trim() || null,
      founded: numOrNull(rawTeam?.founded),
      clubColors: rawTeam?.clubColors?.trim() || null,
      coach: rawTeam?.coach?.name?.trim() || null,
      matches
    };
    const entry = { club, fetchedAt: now() };
    cache.set(teamId, entry);
    return entry;
  }
  async function getTeamDetail(teamId) {
    if (!token) {
      return {
        payload: { state: "demo", club: null },
        status: 200,
        cacheControl: "no-store"
      };
    }
    const currentMs = now();
    const cached = cache.get(teamId);
    if (cached && currentMs - cached.fetchedAt < TEAM_CACHE_TTL_MS) {
      return {
        payload: { state: "live", club: cached.club },
        status: 200,
        cacheControl: "no-store"
      };
    }
    try {
      let pending = inFlight.get(teamId);
      if (!pending) {
        pending = fetchUpstream(teamId).finally(() => {
          inFlight.delete(teamId);
        });
        inFlight.set(teamId, pending);
      }
      const entry = await pending;
      return {
        payload: { state: "live", club: entry.club },
        status: 200,
        cacheControl: "no-store"
      };
    } catch {
      return {
        payload: {
          state: cached ? "live" : "unavailable",
          club: cached?.club ?? null
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
  }
  return { getTeamDetail };
}

// src/shared/videos.ts
var VIDEOS = [
  {
    id: "lhQX4Eupap8",
    title: "EXTENDED HIGHLIGHTS | Champions earn valuable point | Arsenal vs Manchester City (2-2) l PL",
    channel: "Arsenal",
    competition: "Premier League",
    duration: "10:00",
    published: "2026-11-30",
    category: "highlights"
  },
  {
    id: "6ZMH7vx8u4A",
    title: "Champions League Priceless Moments From Matchday 5",
    channel: "UEFA",
    competition: "Champions League",
    duration: "7:41",
    published: "2026-11-29",
    category: "highlights"
  },
  {
    id: "OcbtTtASE74",
    title: "EVERY Neymar Champions League Goal \u{1F1E7}\u{1F1F7}",
    channel: "UEFA",
    competition: "Champions League",
    duration: "12:57",
    published: "2026-11-30",
    category: "highlights"
  },
  {
    id: "AEYXlIDVyRw",
    title: "TODOS LOS GOLES de la JORNADA 14 | LALIGA EA SPORTS 2026/27",
    channel: "LALIGA EA SPORTS",
    competition: "LaLiga",
    duration: "12:22",
    published: "2026-12-01",
    category: "highlights"
  },
  {
    id: "LX_HpCpca-8",
    title: "COMO-JUVENTUS 3-0 | EXTENDED HIGHLIGHTS | SERIE A 2026/27",
    channel: "Serie A",
    competition: "Serie A",
    duration: "20:03",
    published: "2026-12-01",
    category: "highlights"
  }
];

// src/server/videos.ts
var OFFICIAL_CHANNELS = [
  {
    channelId: "UCpryVRk_VDudG8SHXgWcG0w",
    channel: "Arsenal",
    competition: "Premier League"
  },
  {
    channelId: "UCyGa1YEx9ST66rYrJTGIKOw",
    channel: "UEFA",
    competition: "Champions League"
  },
  {
    channelId: "UCTv-XvfzLX3i4IGWAm4sbmA",
    channel: "LALIGA EA SPORTS",
    competition: "LaLiga"
  },
  {
    channelId: "UCBJeMCIeLQos7wacox4hmLQ",
    channel: "Serie A",
    competition: "Serie A"
  }
];
var VIDEOS_CACHE_TTL_MS = 10 * 6e4;
function decodeXmlEntities(text) {
  return text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'");
}
function extractTag(block, tag) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  return match ? decodeXmlEntities(match[1].trim()) : null;
}
function parseYoutubeRss(xml, channel, competition, limit = 6) {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  const videos2 = [];
  for (const entry of entries) {
    const id = extractTag(entry, "yt:videoId");
    const title = extractTag(entry, "title");
    const publishedRaw = extractTag(entry, "published");
    if (!id || !title || !publishedRaw) continue;
    if (entry.includes("/shorts/")) continue;
    const published = publishedRaw.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(published)) continue;
    videos2.push({
      id,
      title,
      channel,
      competition,
      published,
      category: "highlights"
    });
    if (videos2.length >= limit) break;
  }
  return videos2;
}
function createVideosFeed(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const channels = deps.channels ?? OFFICIAL_CHANNELS;
  let cache = null;
  let inFlight = null;
  async function fetchAll() {
    const results = await Promise.allSettled(
      channels.map(async (ch) => {
        const res = await fetchImpl(
          `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(ch.channelId)}`,
          {
            headers: { Accept: "application/atom+xml, application/xml, text/xml" },
            signal: AbortSignal.timeout(8e3)
          }
        );
        if (!res.ok) throw new Error(`YouTube RSS HTTP ${res.status}`);
        return parseYoutubeRss(await res.text(), ch.channel, ch.competition);
      })
    );
    const collected = [];
    for (const r of results) {
      if (r.status === "fulfilled") {
        collected.push(...r.value);
      }
    }
    if (collected.length === 0) {
      throw new Error("No official YouTube RSS items returned");
    }
    const deduped = Array.from(new Map(collected.map((v) => [v.id, v])).values());
    deduped.sort((a, b) => b.published.localeCompare(a.published));
    const entry = { videos: deduped.slice(0, 24), fetchedAt: now() };
    cache = entry;
    return entry;
  }
  async function getVideos(forceFresh = false) {
    const currentMs = now();
    const maxAge = forceFresh ? 1e4 : VIDEOS_CACHE_TTL_MS;
    if (cache && currentMs - cache.fetchedAt < maxAge) {
      return {
        payload: {
          state: "live",
          videos: cache.videos,
          fetchedAt: new Date(cache.fetchedAt).toISOString()
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
    try {
      const entry = await (inFlight ??= fetchAll().finally(() => {
        inFlight = null;
      }));
      return {
        payload: {
          state: "live",
          videos: entry.videos,
          fetchedAt: new Date(entry.fetchedAt).toISOString()
        },
        status: 200,
        cacheControl: "no-store"
      };
    } catch {
      if (cache) {
        return {
          payload: {
            state: "live",
            videos: cache.videos,
            fetchedAt: new Date(cache.fetchedAt).toISOString()
          },
          status: 200,
          cacheControl: "no-store"
        };
      }
      return {
        payload: {
          state: "fallback",
          videos: VIDEOS,
          fetchedAt: null
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
  }
  return { getVideos };
}

// src/server/app.ts
var feed = createFeed({ token: process.env.FOOTBALL_DATA_TOKEN });
var standings = createStandings({ token: process.env.FOOTBALL_DATA_TOKEN });
var scorers = createScorers({ token: process.env.FOOTBALL_DATA_TOKEN });
var teams = createTeams({ token: process.env.FOOTBALL_DATA_TOKEN });
var preview = createPreview({ token: process.env.FOOTBALL_DATA_TOKEN });
var videos = createVideosFeed();
var streams = createStreams({ apiKey: process.env.RAPIDAPI_KEY });
function parseTzOffset(raw) {
  const num = Number(raw);
  return Number.isFinite(num) && num >= -840 && num <= 840 ? Math.round(num) : 0;
}
var api = new Hono().get("/health", (c) => c.json({ ok: true, mode: feed.mode() })).get("/matches", async (c) => {
  const fresh = c.req.query("fresh") === "1";
  const { payload, status, cacheControl } = await feed.getMatches(
    parseTzOffset(c.req.query("tz")),
    fresh
  );
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/matches/:id", async (c) => {
  const matchId = Number(c.req.param("id"));
  if (!Number.isInteger(matchId) || matchId <= 0) {
    return c.json({ error: "Invalid match id" }, 400);
  }
  const fresh = c.req.query("fresh") === "1";
  const { payload, status, cacheControl } = await feed.getMatchDetail(matchId, fresh);
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/matches/:id/preview", async (c) => {
  const matchId = Number(c.req.param("id"));
  if (!Number.isInteger(matchId) || matchId <= 0) {
    return c.json({ error: "Invalid match id" }, 400);
  }
  const { payload, status, cacheControl } = await preview.getMatchPreview(matchId);
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/matches/:id/head2head", async (c) => {
  const matchId = Number(c.req.param("id"));
  if (!Number.isInteger(matchId) || matchId <= 0) {
    return c.json({ error: "Invalid match id" }, 400);
  }
  const { payload, status, cacheControl } = await feed.getMatchHeadToHead(matchId);
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/teams/:id", async (c) => {
  const teamId = Number(c.req.param("id"));
  if (!Number.isInteger(teamId) || teamId <= 0) {
    return c.json({ error: "Invalid team id" }, 400);
  }
  const { payload, status, cacheControl } = await teams.getTeamDetail(teamId);
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/standings", async (c) => {
  const rawComp = c.req.query("competition");
  const codes = rawComp ? [rawComp.toUpperCase()] : COMPETITION_CODES;
  if (!codes.every(isCompetitionCode)) {
    return c.json({ error: "Unknown competition" }, 400);
  }
  const fresh = c.req.query("fresh") === "1";
  const { payload, status, cacheControl } = await standings.getStandings(codes, fresh);
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/scorers", async (c) => {
  const code = (c.req.query("competition") ?? "PL").toUpperCase();
  if (!isCompetitionCode(code)) {
    return c.json({ error: "Unknown competition" }, 400);
  }
  const fresh = c.req.query("fresh") === "1";
  const { payload, status, cacheControl } = await scorers.getScorers(code, fresh);
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/videos", async (c) => {
  const fresh = c.req.query("fresh") === "1";
  const { payload, status, cacheControl } = await videos.getVideos(fresh);
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/streams", async (c) => {
  const fresh = c.req.query("fresh") === "1";
  const { payload, status, cacheControl } = await streams.getStreams(fresh);
  return c.json(payload, status, { "Cache-Control": cacheControl });
});
var app = new Hono();
app.use("*", trimTrailingSlash());
app.route("/api", api);
app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

// src/server/vercel.ts
var listener = getRequestListener(app.fetch);
function handler(req, res) {
  return listener(req, res);
}
export {
  handler as default
};

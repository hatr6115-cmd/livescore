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

// src/shared/chat.ts
var CHAT_LINK_PATTERN = /\b(?:https?|ftp|mailto|javascript|data):[^\s]*|\bwww\.[^\s]*|\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b(?:[/:?#][^\s]*)?/i;
function containsChatLink(text) {
  return CHAT_LINK_PATTERN.test(text);
}

// src/server/chat.ts
var MAX_MESSAGES_PER_ROOM = 80;
var MAX_AUTHOR_LEN = 24;
var MAX_TEXT_LEN = 280;
function sanitizeRoomId(raw) {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (cleaned.length === 0 || cleaned.length > 80) return null;
  return cleaned;
}
function sanitizeText(raw, maxLen) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}
function createChat(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const kvUrl = (deps.kvUrl ?? process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL)?.trim();
  const kvToken = (deps.kvToken ?? process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  const useKv = Boolean(kvUrl && kvToken);
  const memoryRooms = /* @__PURE__ */ new Map();
  async function kvCommand(args) {
    if (!kvUrl || !kvToken) return null;
    const res = await fetchImpl(kvUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kvToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(4e3)
    });
    if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
    const body = await res.json();
    return body?.result ?? null;
  }
  async function getMessages(room) {
    if (useKv) {
      try {
        const key = `eddysports:chat:${room}`;
        const rawList = await kvCommand(["LRANGE", key, 0, MAX_MESSAGES_PER_ROOM - 1]);
        if (Array.isArray(rawList)) {
          const parsed = rawList.map((item) => {
            try {
              return typeof item === "string" ? JSON.parse(item) : null;
            } catch {
              return null;
            }
          }).filter((m) => Boolean(m?.id && m?.text && m?.author)).reverse();
          return { room, messages: parsed, persistence: "kv" };
        }
      } catch {
      }
    }
    return {
      room,
      messages: memoryRooms.get(room) ?? [],
      persistence: "memory"
    };
  }
  async function postMessage(input) {
    const text = sanitizeText(input.text, MAX_TEXT_LEN);
    if (!text) {
      return { error: "Message cannot be empty." };
    }
    if (containsChatLink(text)) {
      return { error: "Links aren't allowed in match chat." };
    }
    const author = sanitizeText(input.author, MAX_AUTHOR_LEN) || "Fan";
    const createdAt = new Date(now()).toISOString();
    const message = {
      id: `${now()}-${Math.random().toString(36).slice(2, 8)}`,
      room: input.room,
      author,
      text,
      createdAt
    };
    const existing = memoryRooms.get(input.room) ?? [];
    const nextMemory = [...existing, message].slice(-MAX_MESSAGES_PER_ROOM);
    memoryRooms.set(input.room, nextMemory);
    if (useKv) {
      try {
        const key = `eddysports:chat:${input.room}`;
        await kvCommand(["LPUSH", key, JSON.stringify(message)]);
        await kvCommand(["LTRIM", key, 0, MAX_MESSAGES_PER_ROOM - 1]);
        await kvCommand(["EXPIRE", key, 86400]);
      } catch {
      }
    }
    const payload = await getMessages(input.room);
    return { message, payload };
  }
  async function deleteMessage(room, messageId) {
    if (useKv) {
      try {
        const key = `eddysports:chat:${room}`;
        const rawList = await kvCommand(["LRANGE", key, 0, MAX_MESSAGES_PER_ROOM - 1]);
        if (!Array.isArray(rawList)) return { error: "Chat storage is unavailable." };
        const rawMessage = rawList.find((item) => {
          if (typeof item !== "string") return false;
          try {
            return JSON.parse(item)?.id === messageId;
          } catch {
            return false;
          }
        });
        if (typeof rawMessage !== "string") return { error: "Comment not found." };
        const removed = await kvCommand(["LREM", key, 1, rawMessage]);
        if (Number(removed) < 1) return { error: "Comment was already removed." };
      } catch {
        return { error: "Chat storage is unavailable. Try again." };
      }
    } else {
      const existing = memoryRooms.get(room) ?? [];
      if (!existing.some((message) => message.id === messageId)) {
        return { error: "Comment not found." };
      }
      memoryRooms.set(room, existing.filter((message) => message.id !== messageId));
    }
    const existingMemory = memoryRooms.get(room) ?? [];
    memoryRooms.set(room, existingMemory.filter((message) => message.id !== messageId));
    return { payload: await getMessages(room) };
  }
  return { getMessages, postMessage, deleteMessage };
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

// src/server/espn.ts
function espnNum(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
var ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
var COMP_TO_ESPN_LEAGUE = {
  PL: "eng.1",
  PD: "esp.1",
  SA: "ita.1",
  BL1: "ger.1",
  FL1: "fra.1",
  CL: "uefa.champions"
};
var STOP_WORDS = /* @__PURE__ */ new Set(["fc", "cf", "afc", "sc", "ac", "as", "ss", "ssc", "us", "cd", "rc", "rcd", "sv", "tsg", "vfb", "vfl", "rb", "1", "04", "05", "club", "de", "la", "el", "real"]);
var TEAM_NAME_ALIASES = {
  "barca": "barcelona",
  "man city": "manchester city",
  "man united": "manchester united",
  "man utd": "manchester united",
  "manchester utd": "manchester united",
  "paris sg": "paris saint germain",
  "psg": "paris saint germain"
};
function normalizedTeamPhrase(raw) {
  return raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((word) => word.length >= 2 && !STOP_WORDS.has(word)).join(" ");
}
function canonicalTeamName(raw) {
  const phrase = normalizedTeamPhrase(raw);
  return TEAM_NAME_ALIASES[phrase] ?? phrase;
}
function normalizeNameTokens(raw) {
  return canonicalTeamName(raw).split(" ").filter(Boolean);
}
function teamSimilarity(a, b) {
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
    if (tb.some((x) => x === w || w.length >= 4 && x.startsWith(w) || x.length >= 4 && w.startsWith(x))) {
      overlap++;
    }
  }
  return overlap > 0 ? overlap / Math.max(ta.length, tb.length) : 0;
}
function parseClockMinute(clock) {
  if (!clock) return null;
  const m = clock.match(/(\d+)/);
  return m ? Number(m[1]) : null;
}
function parseRosterBlock(block) {
  if (!block || !Array.isArray(block.roster) || block.roster.length === 0) return null;
  const starters = [];
  const bench = [];
  for (const entry of block.roster) {
    const name = entry.athlete?.displayName?.trim() || entry.athlete?.shortName?.trim();
    if (!name) continue;
    const plays = Array.isArray(entry.plays) ? entry.plays : entry.plays ? [entry.plays] : [];
    let goals = 0;
    let yellowCards = 0;
    let redCard = false;
    let subbedOutMinute = null;
    let subbedInMinute = null;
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
    const player = {
      id: espnNum(entry.athlete?.id),
      name,
      position: pos && pos !== "SUB" ? pos : entry.position?.displayName?.trim() || pos,
      shirtNumber: espnNum(entry.jersey),
      formationPlace: fpRaw && fpRaw > 0 ? fpRaw : null,
      ...goals > 0 ? { goals } : {},
      ...yellowCards > 0 ? { yellowCards } : {},
      ...redCard ? { redCard } : {},
      ...subbedOutMinute ? { subbedOutMinute } : {},
      ...subbedInMinute ? { subbedInMinute } : {}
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
function inferCompetitionCode(name, fallback) {
  const n = (name ?? "").toLowerCase();
  if (n.includes("champions league")) return "CL";
  if (n.includes("premier league")) return "PL";
  if (n.includes("laliga") || n.includes("la liga") || n.includes("primera")) return "PD";
  if (n.includes("serie a")) return "SA";
  if (n.includes("bundesliga")) return "BL1";
  if (n.includes("ligue 1")) return "FL1";
  return fallback;
}
function parseLastFiveBlock(block, fallbackComp) {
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
    crest: teamCrest
  };
  return block.events.slice(0, 5).map((ev, idx) => {
    const oppName = ev.opponent?.displayName?.trim() || "Opponent";
    const oppInitials = (ev.opponent?.abbreviation?.trim() || oppName.slice(0, 3)).toUpperCase();
    const opp = {
      id: espnNum(ev.opponent?.id),
      name: oppName,
      shortName: oppName,
      initials: oppInitials,
      crest: ev.opponent?.logo || null
    };
    const isAway = ev.atVs === "@";
    const homeScore = espnNum(ev.homeTeamScore);
    const awayScore = espnNum(ev.awayTeamScore);
    return {
      id: espnNum(ev.id) ?? 9e6 + idx,
      competition: inferCompetitionCode(ev.competitionName || ev.leagueName || ev.leagueAbbreviation, fallbackComp),
      utcDate: ev.gameDate || (/* @__PURE__ */ new Date()).toISOString(),
      status: "FINISHED",
      minute: null,
      matchday: null,
      stage: ev.leagueAbbreviation || ev.competitionName || null,
      group: null,
      venue: null,
      home: isAway ? opp : thisTeam,
      away: isAway ? thisTeam : opp,
      score: {
        fullTime: { home: homeScore, away: awayScore },
        halfTime: null
      }
    };
  });
}
function normalizeEspnSummary(sum, comp, homeName, awayName) {
  const rosters = Array.isArray(sum.rosters) ? sum.rosters : [];
  const homeBlock = rosters.find((r) => r.homeAway === "home") ?? rosters.find((r) => teamSimilarity(r.team?.displayName ?? "", homeName) > 0);
  const awayBlock = rosters.find((r) => r.homeAway === "away") ?? rosters.find((r) => r !== homeBlock && teamSimilarity(r.team?.displayName ?? "", awayName) > 0);
  const goals = [];
  const bookings = [];
  const substitutions = [];
  const injuries = [];
  for (const ev of Array.isArray(sum.keyEvents) ? sum.keyEvents : []) {
    const typeText = (ev.type?.text ?? "").toLowerCase();
    const text = ev.text?.trim() ?? "";
    const minute = parseClockMinute(ev.clock?.displayValue);
    const team = ev.team?.shortDisplayName?.trim() || ev.team?.displayName?.trim() || null;
    if (typeText.includes("goal") || ev.scoringPlay) {
      const scorer = ev.participants?.[0]?.athlete?.displayName?.trim() || text.match(/Goal!\s+[^.]+\.\s+([^(]+)/)?.[1]?.trim() || "";
      goals.push({
        minute,
        injuryTime: null,
        type: text.toLowerCase().includes("penalty") ? "PENALTY" : text.toLowerCase().includes("own goal") ? "OWN" : "REGULAR",
        team,
        scorer,
        assist: null
      });
    } else if (typeText.includes("yellow card") || typeText.includes("red card")) {
      const player = ev.participants?.[0]?.athlete?.displayName?.trim() || text.match(/^([^(]+)\s+\(/)?.[1]?.trim() || "Player";
      bookings.push({
        minute,
        card: typeText.includes("red") ? "RED" : "YELLOW",
        team,
        player
      });
    } else if (typeText.includes("substitution")) {
      const m = text.match(/replaces\s+([^.]+?)(?:\s+because of an injury)?\.?$/i);
      const before = text.match(/\.\s+([^.]+?)\s+replaces/i);
      const playerIn = ev.participants?.[0]?.athlete?.displayName?.trim() || before?.[1]?.trim() || "";
      const playerOut = ev.participants?.[1]?.athlete?.displayName?.trim() || m?.[1]?.trim() || "";
      if (playerIn && playerOut) {
        substitutions.push({ minute, team, playerIn, playerOut });
      }
      if (text.toLowerCase().includes("injur") && playerOut) {
        injuries.push({
          player: playerOut,
          team,
          reason: minute !== null ? `Forced off injured (${minute}')` : "Subbed off injured"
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
      const reason = inj.details?.detail?.trim() || inj.type?.description?.trim() || inj.status?.trim() || "Injured";
      injuries.push({ player, team, reason });
    }
  }
  const lfg = Array.isArray(sum.lastFiveGames) ? sum.lastFiveGames : [];
  const homeLfg = lfg.find((b) => teamSimilarity(b.team?.displayName ?? "", homeName) > 0) ?? lfg[0];
  const awayLfg = lfg.find((b) => b !== homeLfg && teamSimilarity(b.team?.displayName ?? "", awayName) > 0) ?? lfg[1];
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
    awayLastFive: parseLastFiveBlock(awayLfg, comp)
  };
}
function createEspnEnricher(fetchImpl = fetch, now = Date.now) {
  const boardCache = /* @__PURE__ */ new Map();
  const summaryCache = /* @__PURE__ */ new Map();
  async function getScoreboard(league, dateKey, maxAgeMs = 12e4) {
    const cacheKey = `${league}:${dateKey}`;
    const hit = boardCache.get(cacheKey);
    const currentMs = now();
    if (hit && currentMs - hit.fetchedAt < maxAgeMs) return hit.events;
    const res = await fetchImpl(`${ESPN_BASE}/${league}/scoreboard?dates=${dateKey}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) return hit?.events ?? [];
    const data = await res.json();
    const events = Array.isArray(data?.events) ? data.events : [];
    boardCache.set(cacheKey, { events, fetchedAt: currentMs });
    return events;
  }
  async function findMatchExtras(params) {
    try {
      const league = COMP_TO_ESPN_LEAGUE[params.competition];
      if (!league) return null;
      const ms = Date.parse(params.utcDate);
      if (Number.isNaN(ms)) return null;
      const day = new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
      const events = await getScoreboard(league, day);
      let matched = null;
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
      if (hit && currentMs - hit.fetchedAt < 3e4) return hit.extras;
      const res = await fetchImpl(`${ESPN_BASE}/${league}/summary?event=${matched.id}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6e3)
      });
      if (!res.ok) return null;
      const body = await res.json();
      const extras = normalizeEspnSummary(body, params.competition, params.homeName, params.awayName);
      summaryCache.set(sumKey, { extras, fetchedAt: currentMs });
      return extras;
    } catch {
      return null;
    }
  }
  function normalizeEspnStatus(ev) {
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
  function mapEventsToMatchItems(results) {
    const byId = /* @__PURE__ */ new Map();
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
        const makeTeam = (t) => {
          const name = t.displayName?.trim() || t.name?.trim() || "Club";
          const shortName = t.shortDisplayName?.trim() || name;
          return {
            id: espnNum(t.id),
            name,
            shortName,
            initials: (t.abbreviation?.trim() || shortName.slice(0, 3)).toUpperCase(),
            crest: t.logo || null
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
            halfTime: null
          }
        });
      }
    }
    return Array.from(byId.values());
  }
  async function fetchLiveSnapshot(utcMs) {
    const dt = new Date(utcMs);
    const todayUtc = dt.toISOString().slice(0, 10);
    const dayKeys = [todayUtc];
    if (dt.getUTCHours() < 4) {
      dayKeys.push(addDaysKey(todayUtc, -1));
    }
    const entries = Object.entries(COMP_TO_ESPN_LEAGUE);
    const tasks = [];
    for (const [code, league] of entries) {
      for (const dk of dayKeys.map((d) => d.replace(/-/g, ""))) {
        tasks.push(
          getScoreboard(league, dk, 800).then((events) => ({ code, events })).catch(() => ({ code, events: [] }))
        );
      }
    }
    const results = await Promise.all(tasks);
    return mapEventsToMatchItems(results);
  }
  async function fetchScoreboardFeed(utcMs) {
    const todayUtc = new Date(utcMs).toISOString().slice(0, 10);
    const dayKeys = [
      addDaysKey(todayUtc, -3),
      addDaysKey(todayUtc, -2),
      addDaysKey(todayUtc, -1),
      todayUtc,
      addDaysKey(todayUtc, 1),
      addDaysKey(todayUtc, 2)
    ].map((d) => d.replace(/-/g, ""));
    const entries = Object.entries(COMP_TO_ESPN_LEAGUE);
    const tasks = [];
    for (const [code, league] of entries) {
      for (const dk of dayKeys) {
        tasks.push(
          getScoreboard(league, dk, 3e4).then((events) => ({ code, events })).catch(() => ({ code, events: [] }))
        );
      }
    }
    const results = await Promise.all(tasks);
    return mapEventsToMatchItems(results);
  }
  return { findMatchExtras, fetchScoreboardFeed, fetchLiveSnapshot };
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
var CACHE_TTL_MS = 15e3;
var FORCE_REFRESH_MIN_AGE_MS = 2e3;
var WINDOW_PAST_DAYS = 21;
var WINDOW_FUTURE_DAYS = 4;
var UPSTREAM_PAST_DAYS = 3;
var UPSTREAM_FUTURE_DAYS = 5;
var HISTORY_CACHE_TTL_MS = 60 * 6e4;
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
function normalizeLineupEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.filter((p) => typeof p?.name === "string" && p.name.trim() !== "").map((p) => ({
    id: numOrNull(p.id),
    name: p.name.trim(),
    position: typeof p.position === "string" && p.position.trim() !== "" ? p.position.trim() : null,
    shirtNumber: numOrNull(p.shirtNumber)
  }));
}
function normalizeTeamLineup(team) {
  if (!team) return null;
  const coach = team.coach?.name?.trim() || null;
  const formation = typeof team.formation === "string" && team.formation.trim() !== "" ? team.formation.trim() : null;
  const lineup = normalizeLineupEntries(team.lineup);
  const bench = normalizeLineupEntries(team.bench);
  if (!coach && !formation && lineup.length === 0 && bench.length === 0) return null;
  return { coach, formation, lineup, bench };
}
function normalizeMatchDetail(raw, fallbackId) {
  const m = raw;
  const referees = Array.isArray(m?.referees) ? m.referees.filter((r) => typeof r?.name === "string" && r.name.trim() !== "").map((r) => r.name.trim()) : [];
  const goals = Array.isArray(m?.goals) ? m.goals.filter((g) => g != null).map((g) => ({
    minute: numOrNull(g.minute),
    injuryTime: numOrNull(g.injuryTime),
    type: g.type?.trim() || "REGULAR",
    team: g.team?.shortName?.trim() || g.team?.name?.trim() || null,
    scorer: g.scorer?.name?.trim() || "",
    assist: g.assist?.name?.trim() || null
  })) : [];
  const bookings = Array.isArray(m?.bookings) ? m.bookings.filter((b) => typeof b?.player?.name === "string" && b.player.name.trim() !== "").map((b) => ({
    minute: numOrNull(b.minute),
    card: b.card?.trim() || "YELLOW",
    team: b.team?.shortName?.trim() || b.team?.name?.trim() || null,
    player: b.player.name.trim()
  })) : [];
  const substitutions = Array.isArray(m?.substitutions) ? m.substitutions.filter(
    (s) => typeof s?.playerOut?.name === "string" && s.playerOut.name.trim() !== "" && typeof s?.playerIn?.name === "string" && s.playerIn.name.trim() !== ""
  ).map((s) => ({
    minute: numOrNull(s.minute),
    team: s.team?.shortName?.trim() || s.team?.name?.trim() || null,
    playerOut: s.playerOut.name.trim(),
    playerIn: s.playerIn.name.trim()
  })) : [];
  const injuries = Array.isArray(m?.injuries) ? m.injuries.map((inj) => {
    const playerName = typeof inj?.player === "string" ? inj.player.trim() : typeof inj?.player?.name === "string" ? inj.player.name.trim() : "";
    if (!playerName) return null;
    return {
      player: playerName,
      team: inj.team?.shortName?.trim() || inj.team?.name?.trim() || null,
      reason: typeof inj.reason === "string" && inj.reason.trim() !== "" ? inj.reason.trim() : null
    };
  }).filter((x) => x !== null) : [];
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
    injuries
  };
}
function goalTeamKey(team) {
  const normalized = (team ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(fc|cf|afc|sc|ac|club)\b/g, " ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  return normalized.replace(/\bmanchester\b/g, "man").replace(/\butd\b/g, "united").replace(/^barca$/, "barcelona").replace(/^psg$/, "paris saint germain");
}
function sameGoalEvent(a, b) {
  if (a.minute === null || b.minute === null || a.minute !== b.minute) return false;
  const teamA = goalTeamKey(a.team);
  const teamB = goalTeamKey(b.team);
  return !teamA || !teamB || teamA === teamB || teamA.includes(teamB) || teamB.includes(teamA) || a.scorer.trim().toLowerCase() === b.scorer.trim().toLowerCase();
}
function mergeGoalEvents(primary, fallback) {
  const merged = [...primary];
  const matchedPrimary = /* @__PURE__ */ new Set();
  for (const fallbackGoal of fallback) {
    const duplicateIndex = merged.findIndex(
      (goal2, index) => !matchedPrimary.has(index) && sameGoalEvent(goal2, fallbackGoal)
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
      assist: goal.assist ?? fallbackGoal.assist
    };
  }
  return merged.sort((a, b) => (a.minute ?? Number.MAX_SAFE_INTEGER) - (b.minute ?? Number.MAX_SAFE_INTEGER));
}
function hasIncompleteGoalData(raw, normalized) {
  const rawGoals = Array.isArray(raw.goals) ? raw.goals : [];
  if (rawGoals.some(
    (goal) => typeof goal?.scorer?.name !== "string" || goal.scorer.name.trim() === ""
  ) || normalized.length < rawGoals.length) {
    return true;
  }
  const homeScore = numOrNull(raw.score?.fullTime?.home);
  const awayScore = numOrNull(raw.score?.fullTime?.away);
  return homeScore !== null && awayScore !== null && normalized.length < homeScore + awayScore;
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
  let historyCache = null;
  let historyInFlight = null;
  const detailCache = /* @__PURE__ */ new Map();
  const detailInFlight = /* @__PURE__ */ new Map();
  const h2hCache = /* @__PURE__ */ new Map();
  const h2hInFlight = /* @__PURE__ */ new Map();
  const customDateCache = /* @__PURE__ */ new Map();
  const espn = createEspnEnricher(fetchImpl, now);
  function buildRange(utcMs) {
    const todayUtc = new Date(utcMs).toISOString().slice(0, 10);
    const dateFrom = addDaysKey(todayUtc, -UPSTREAM_PAST_DAYS);
    const dateTo = addDaysKey(todayUtc, UPSTREAM_FUTURE_DAYS);
    return { dateFrom, dateTo, key: `${dateFrom}..${dateTo}` };
  }
  function buildHistoryRanges(utcMs) {
    const todayUtc = new Date(utcMs).toISOString().slice(0, 10);
    const r1From = addDaysKey(todayUtc, -13);
    const r1To = addDaysKey(todayUtc, -4);
    const r2From = addDaysKey(todayUtc, -22);
    const r2To = addDaysKey(todayUtc, -14);
    return {
      key: `${r2From}..${r1To}`,
      windows: [
        { dateFrom: r1From, dateTo: r1To },
        { dateFrom: r2From, dateTo: r2To }
      ]
    };
  }
  async function fetchWindow(dateFrom, dateTo) {
    upstreamCalls++;
    const url = `${MATCHES_ENDPOINT}?dateFrom=${dateFrom}&dateTo=${dateTo}&competitions=${COMPETITION_CODES.join(",")}`;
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
    return body.matches.map(normalizeMatch).filter((m) => m !== null);
  }
  async function fetchHistory(utcMs) {
    const { key, windows } = buildHistoryRanges(utcMs);
    if (historyCache && historyCache.rangeKey === key && utcMs - historyCache.fetchedAt < HISTORY_CACHE_TTL_MS) {
      return historyCache;
    }
    if (historyInFlight) return historyInFlight;
    historyInFlight = (async () => {
      try {
        const settled = await Promise.allSettled(
          windows.map((w) => fetchWindow(w.dateFrom, w.dateTo))
        );
        const collected = [];
        for (const r of settled) {
          if (r.status === "fulfilled") collected.push(...r.value);
        }
        if (collected.length === 0) return historyCache;
        const entry = {
          matches: collected,
          fetchedAt: now(),
          rangeKey: key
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
  async function fetchUpstream(range) {
    const matches = await fetchWindow(range.dateFrom, range.dateTo);
    const entry = {
      matches,
      fetchedAt: now(),
      rangeKey: range.key
    };
    cache = entry;
    return entry;
  }
  function mergeMatchLists(primary, history) {
    if (history.length === 0) return primary;
    const byId = /* @__PURE__ */ new Map();
    for (const m of history) byId.set(m.id, m);
    for (const m of primary) byId.set(m.id, m);
    return Array.from(byId.values());
  }
  async function fetchDateMatches(targetDate, currentMs) {
    const cached = customDateCache.get(targetDate);
    if (cached && currentMs - cached.fetchedAt < 10 * 6e4) {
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
  async function getMatches(tzOffsetMinutes, forceFresh = false, targetDate) {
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
          message: "Sample fixtures \u2014 demo mode."
        },
        status: 200,
        cacheControl: "no-store"
      };
    }
    const range = buildRange(currentMs);
    const liveCacheControl = forceFresh ? "no-store" : "public, s-maxage=15, stale-while-revalidate=120";
    const liveMessage = "Live scores.";
    const validTarget = targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate) && (targetDate < windowStart || targetDate > windowEnd) ? targetDate : null;
    const respond = (entry, history, extraDateMatches, state, message, cacheControl, error) => ({
      payload: {
        state,
        matches: mergeMatchLists(
          entry.matches,
          [...history?.matches ?? [], ...extraDateMatches]
        ),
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
      const [history, extraDate] = await Promise.all([
        fetchHistory(currentMs),
        validTarget ? fetchDateMatches(validTarget, currentMs) : Promise.resolve([])
      ]);
      return respond(cache, history, extraDate, "live", liveMessage, liveCacheControl);
    }
    try {
      const entry = await (inFlight ??= fetchUpstream(range).finally(() => {
        inFlight = null;
      }));
      const [history, extraDate] = await Promise.all([
        fetchHistory(currentMs),
        validTarget ? fetchDateMatches(validTarget, currentMs) : Promise.resolve([])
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
          errorMessage
        );
      }
      if (errorMessage.includes("429")) {
        const espnMatches = await espn.fetchScoreboardFeed(currentMs).catch(() => []);
        if (espnMatches.length > 0) {
          const fallbackEntry = {
            matches: espnMatches,
            fetchedAt: now(),
            rangeKey: range.key
          };
          cache = fallbackEntry;
          return respond(
            fallbackEntry,
            historyCache,
            [],
            "cached",
            "Live scoreboard active.",
            liveCacheControl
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
          error: errorMessage
        },
        status: 503,
        cacheControl: "no-store"
      };
    }
  }
  function mergeLineup(primary, fallback) {
    if (!primary && !fallback) return null;
    if (!primary) return fallback;
    if (!fallback) return primary;
    return {
      coach: primary.coach ?? fallback.coach,
      formation: primary.formation ?? fallback.formation,
      lineup: primary.lineup.length > 0 ? primary.lineup : fallback.lineup,
      bench: primary.bench.length > 0 ? primary.bench : fallback.bench
    };
  }
  async function fetchMatchDetailUpstream(matchId) {
    const res = await fetchImpl(`${MATCHES_ENDPOINT}/${matchId}`, {
      headers: {
        "X-Auth-Token": token ?? "",
        Accept: "application/json",
        "X-Unfold-Lineups": "true",
        "X-Unfold-Subs": "true",
        "X-Unfold-Goals": "true",
        "X-Unfold-Bookings": "true"
      },
      signal: AbortSignal.timeout(8e3)
    });
    if (!res.ok) {
      throw new Error(`Football-Data.org responded with HTTP ${res.status}`);
    }
    const body = await res.json();
    let detail = normalizeMatchDetail(body, matchId);
    const code = body?.competition?.code;
    const utcDate = typeof body?.utcDate === "string" ? body.utcDate : null;
    const incompleteGoals = hasIncompleteGoalData(body, detail.goals);
    const needsEnrich = !detail.homeLineup?.lineup.length || !detail.awayLineup?.lineup.length || incompleteGoals;
    if (needsEnrich && code && isCompetitionCode(code) && utcDate && body.homeTeam && body.awayTeam) {
      const homeName = body.homeTeam.shortName?.trim() || body.homeTeam.name?.trim() || "";
      const awayName = body.awayTeam.shortName?.trim() || body.awayTeam.name?.trim() || "";
      if (homeName && awayName) {
        const extras = await espn.findMatchExtras({
          competition: code,
          utcDate,
          homeName,
          awayName
        });
        if (extras) {
          detail = {
            ...detail,
            venue: detail.venue ?? extras.venue,
            attendance: detail.attendance ?? extras.attendance,
            goals: mergeGoalEvents(detail.goals, extras.goals),
            bookings: detail.bookings.length > 0 ? detail.bookings : extras.bookings,
            substitutions: detail.substitutions.length > 0 ? detail.substitutions : extras.substitutions,
            homeLineup: mergeLineup(detail.homeLineup, extras.homeLineup),
            awayLineup: mergeLineup(detail.awayLineup, extras.awayLineup),
            injuries: detail.injuries.length > 0 ? detail.injuries : extras.injuries,
            homeLastFive: extras.homeLastFive.length > 0 ? extras.homeLastFive : void 0,
            awayLastFive: extras.awayLastFive.length > 0 ? extras.awayLastFive : void 0
          };
        }
      }
    }
    const entry = {
      detail,
      fetchedAt: now()
    };
    detailCache.set(matchId, entry);
    return entry;
  }
  async function getMatchDetail(matchId, forceFresh = false, fallbackContext) {
    if (!token) {
      return {
        payload: { state: "demo", detail: null, fetchedAt: null },
        status: 200,
        cacheControl: "no-store"
      };
    }
    const detailCacheControl = forceFresh ? "no-store" : "public, s-maxage=20, stale-while-revalidate=60";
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
        cacheControl: detailCacheControl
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
        cacheControl: detailCacheControl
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
      const known = cache?.matches.find((m) => m.id === matchId) ?? historyCache?.matches.find((m) => m.id === matchId);
      const context = known ? {
        competition: known.competition,
        utcDate: known.utcDate,
        homeName: known.home.shortName || known.home.name,
        awayName: known.away.shortName || known.away.name,
        venue: known.venue
      } : fallbackContext;
      if (context) {
        const extras = await espn.findMatchExtras({
          competition: context.competition,
          utcDate: context.utcDate,
          homeName: context.homeName,
          awayName: context.awayName
        });
        if (extras) {
          const fallbackDetail = {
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
            homeLastFive: extras.homeLastFive.length > 0 ? extras.homeLastFive : void 0,
            awayLastFive: extras.awayLastFive.length > 0 ? extras.awayLastFive : void 0
          };
          const fallbackEntry = { detail: fallbackDetail, fetchedAt: now() };
          detailCache.set(matchId, fallbackEntry);
          return {
            payload: {
              state: "live",
              detail: fallbackDetail,
              fetchedAt: new Date(fallbackEntry.fetchedAt).toISOString()
            },
            status: 200,
            cacheControl: detailCacheControl
          };
        }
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
        cacheControl: "public, s-maxage=120, stale-while-revalidate=300"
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
        cacheControl: entry ? "public, s-maxage=120, stale-while-revalidate=300" : "no-store"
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
  async function getLiveSnapshot() {
    const matches = await espn.fetchLiveSnapshot(now()).catch(() => []);
    return {
      payload: {
        matches,
        fetchedAt: new Date(now()).toISOString()
      },
      status: 200,
      cacheControl: "public, s-maxage=1, stale-while-revalidate=2"
    };
  }
  return {
    getMatches,
    getLiveSnapshot,
    getMatchDetail,
    getMatchHeadToHead,
    mode: () => token ? "live" : "demo",
    stats: () => ({ upstreamCalls, cached: cache !== null })
  };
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
        cacheControl: forceFresh ? "no-store" : "public, s-maxage=60, stale-while-revalidate=180"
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
          message: "Top scorers."
        },
        status: 200,
        cacheControl: forceFresh ? "no-store" : "public, s-maxage=60, stale-while-revalidate=180"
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
          message: "Top scorers."
        },
        status: 200,
        cacheControl: forceFresh ? "no-store" : "public, s-maxage=60, stale-while-revalidate=180"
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
        message: usedCache ? "Showing the last saved tables." : "League tables."
      },
      status: 200,
      cacheControl: forceFresh || usedCache ? "no-store" : "public, s-maxage=30, stale-while-revalidate=90"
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
var LIVE_KICKOFF_GRACE_MS = 5 * 6e4;
var MAX_MATCH_DURATION_MS = 150 * 6e4;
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
function normalizeStreamMatch(raw, idx, nowMs = Date.now()) {
  const m = raw;
  const homeName = typeof m?.home_team_name === "string" ? m.home_team_name.trim() : "";
  const awayName = typeof m?.away_team_name === "string" ? m.away_team_name.trim() : "";
  if (!homeName || !awayName) return null;
  const epochSec = typeof m.match_time === "number" ? m.match_time : Number(m.match_time);
  const matchTime = Number.isFinite(epochSec) && epochSec > 0 ? new Date(epochSec * 1e3).toISOString() : (/* @__PURE__ */ new Date()).toISOString();
  const rawStatus = typeof m.match_status === "string" ? m.match_status.toLowerCase().trim() : "vs";
  const kickoffMs = Number.isFinite(epochSec) ? epochSec * 1e3 : Number.POSITIVE_INFINITY;
  const isFuture = kickoffMs > nowMs + LIVE_KICKOFF_GRACE_MS;
  const isPlausiblyLive = kickoffMs <= nowMs + LIVE_KICKOFF_GRACE_MS && kickoffMs + MAX_MATCH_DURATION_MS >= nowMs;
  const status = (rawStatus === "live" || rawStatus === "in_play" || rawStatus === "in play") && isPlausiblyLive ? "live" : (rawStatus === "finished" || rawStatus === "ft") && !isFuture ? "finished" : "upcoming";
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
    const matches = matchesBody.matches.map((m, i) => normalizeStreamMatch(m, i, now())).filter((m) => m !== null).sort((a, b) => {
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
    const cdnCacheControl = "public, s-maxage=120, stale-while-revalidate=300";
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
var TEAMS_ENDPOINT = "https://api.football-data.org/v4/teams";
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
      fetchImpl(`${TEAMS_ENDPOINT}/${teamId}`, {
        headers,
        signal: AbortSignal.timeout(8e3)
      }),
      fetchImpl(`${TEAMS_ENDPOINT}/${teamId}/matches?limit=25`, {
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
    const squad = Array.isArray(rawTeam?.squad) ? rawTeam.squad.filter((p) => typeof p?.name === "string" && p.name.trim() !== "").map((p) => ({
      id: numOrNull(p.id),
      name: p.name.trim(),
      position: typeof p.position === "string" && p.position.trim() !== "" ? p.position.trim() : null,
      shirtNumber: numOrNull(p.shirtNumber)
    })) : [];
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
      squad,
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
        cacheControl: "public, s-maxage=60, stale-while-revalidate=180"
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
        cacheControl: "public, s-maxage=60, stale-while-revalidate=180"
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

// src/server/viewers.ts
var PRESENCE_TTL_SECONDS = 45;
var PRESENCE_TTL_MS = PRESENCE_TTL_SECONDS * 1e3;
var PRESENCE_SCRIPT = `
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
  redis.call('ZADD', KEYS[1], ARGV[2], ARGV[4])
  redis.call('EXPIRE', KEYS[1], ARGV[3])
  return redis.call('ZCARD', KEYS[1])
`;
var COUNT_SCRIPT = `
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
  redis.call('EXPIRE', KEYS[1], ARGV[2])
  return redis.call('ZCARD', KEYS[1])
`;
var LEAVE_SCRIPT = `
  redis.call('ZREM', KEYS[1], ARGV[1])
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[2])
  redis.call('EXPIRE', KEYS[1], ARGV[3])
  return redis.call('ZCARD', KEYS[1])
`;
function sanitizeViewerId(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.length >= 8 && cleaned.length <= 120 ? cleaned : null;
}
function sanitizeMatchRoom(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.length > 0 && cleaned.length <= 120 ? cleaned : null;
}
function createViewers(deps = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const kvUrl = (deps.kvUrl ?? process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL)?.trim();
  const kvToken = (deps.kvToken ?? process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  const useKv = Boolean(kvUrl && kvToken);
  const memory = /* @__PURE__ */ new Map();
  async function kvCommand(args) {
    if (!kvUrl || !kvToken) return null;
    const res = await fetchImpl(kvUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kvToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(4e3)
    });
    if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
    const body = await res.json();
    return body?.result ?? null;
  }
  function key(match) {
    return `eddysports:viewers:${match}`;
  }
  function prune(room, current) {
    for (const [viewer, expiresAt] of room) {
      if (expiresAt <= current) room.delete(viewer);
    }
  }
  function memoryCount(match, viewer, touch = false) {
    const current = now();
    const room = memory.get(match) ?? /* @__PURE__ */ new Map();
    prune(room, current);
    if (viewer && touch) room.set(viewer, current + PRESENCE_TTL_MS);
    if (room.size > 0) memory.set(match, room);
    else memory.delete(match);
    return { count: room.size, persistence: "memory" };
  }
  async function heartbeat(match, viewer) {
    if (useKv) {
      try {
        const result = await kvCommand([
          "EVAL",
          PRESENCE_SCRIPT,
          1,
          key(match),
          now(),
          now() + PRESENCE_TTL_MS,
          PRESENCE_TTL_SECONDS,
          viewer
        ]);
        return { count: Math.max(0, Number(result) || 0), persistence: "kv" };
      } catch {
      }
    }
    return memoryCount(match, viewer, true);
  }
  async function getCount(match) {
    if (useKv) {
      try {
        const result = await kvCommand([
          "EVAL",
          COUNT_SCRIPT,
          1,
          key(match),
          now(),
          PRESENCE_TTL_SECONDS
        ]);
        return { count: Math.max(0, Number(result) || 0), persistence: "kv" };
      } catch {
      }
    }
    return memoryCount(match);
  }
  async function leave(match, viewer) {
    if (useKv) {
      try {
        const result = await kvCommand([
          "EVAL",
          LEAVE_SCRIPT,
          1,
          key(match),
          viewer,
          now(),
          PRESENCE_TTL_SECONDS
        ]);
        return { count: Math.max(0, Number(result) || 0), persistence: "kv" };
      } catch {
      }
    }
    const room = memory.get(match);
    room?.delete(viewer);
    return memoryCount(match);
  }
  return { heartbeat, getCount, leave };
}

// src/server/app.ts
var feed = createFeed({ token: process.env.FOOTBALL_DATA_TOKEN });
var standings = createStandings({ token: process.env.FOOTBALL_DATA_TOKEN });
var scorers = createScorers({ token: process.env.FOOTBALL_DATA_TOKEN });
var teams = createTeams({ token: process.env.FOOTBALL_DATA_TOKEN });
var videos = createVideosFeed();
var streams = createStreams({ apiKey: process.env.RAPIDAPI_KEY });
var chat = createChat();
var viewers = createViewers();
function parseTzOffset(raw) {
  const num = Number(raw);
  return Number.isFinite(num) && num >= -840 && num <= 840 ? Math.round(num) : 0;
}
var api = new Hono().get("/health", (c) => c.json({ ok: true, mode: feed.mode() })).get("/matches", async (c) => {
  const fresh = c.req.query("fresh") === "1";
  const date = c.req.query("date");
  const { payload, status, cacheControl } = await feed.getMatches(
    parseTzOffset(c.req.query("tz")),
    fresh,
    date
  );
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/live", async (c) => {
  const { payload, status, cacheControl } = await feed.getLiveSnapshot();
  return c.json(payload, status, { "Cache-Control": cacheControl });
}).get("/matches/:id", async (c) => {
  const matchId = Number(c.req.param("id"));
  if (!Number.isInteger(matchId) || matchId <= 0) {
    return c.json({ error: "Invalid match id" }, 400);
  }
  const fresh = c.req.query("fresh") === "1";
  const competition = c.req.query("competition")?.trim().toUpperCase() ?? "";
  const utcDate = c.req.query("date")?.trim() ?? "";
  const homeName = c.req.query("home")?.trim().slice(0, 120) ?? "";
  const awayName = c.req.query("away")?.trim().slice(0, 120) ?? "";
  const rawVenue = c.req.query("venue")?.trim().slice(0, 160) ?? "";
  const fallbackContext = isCompetitionCode(competition) && utcDate.length <= 40 && Number.isFinite(Date.parse(utcDate)) && homeName.length > 0 && awayName.length > 0 ? {
    competition,
    utcDate,
    homeName,
    awayName,
    venue: rawVenue || null
  } : void 0;
  const { payload, status, cacheControl } = await feed.getMatchDetail(
    matchId,
    fresh,
    fallbackContext
  );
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
}).get("/chat", async (c) => {
  const room = sanitizeRoomId(c.req.query("room"));
  if (!room) {
    return c.json({ error: "Invalid chat room" }, 400);
  }
  const payload = await chat.getMessages(room);
  return c.json(payload, 200, { "Cache-Control": "no-store" });
}).get("/viewers", async (c) => {
  const match = sanitizeMatchRoom(c.req.query("match"));
  if (!match) return c.json({ error: "Invalid match" }, 400);
  const payload = await viewers.getCount(match);
  return c.json(payload, 200, { "Cache-Control": "no-store" });
}).post("/viewers", async (c) => {
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const match = sanitizeMatchRoom(body.match);
  const viewer = sanitizeViewerId(body.viewer);
  if (!match || !viewer) return c.json({ error: "Invalid viewer presence" }, 400);
  const payload = await viewers.heartbeat(match, viewer);
  return c.json(payload, 200, { "Cache-Control": "no-store" });
}).delete("/viewers", async (c) => {
  const match = sanitizeMatchRoom(c.req.query("match"));
  const viewer = sanitizeViewerId(c.req.query("viewer"));
  if (!match || !viewer) return c.json({ error: "Invalid viewer presence" }, 400);
  const payload = await viewers.leave(match, viewer);
  return c.json(payload, 200, { "Cache-Control": "no-store" });
}).post("/chat", async (c) => {
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const room = sanitizeRoomId(body.room);
  if (!room) {
    return c.json({ error: "Invalid chat room" }, 400);
  }
  const result = await chat.postMessage({
    room,
    author: body.author,
    text: body.text
  });
  if ("error" in result) {
    return c.json({ error: result.error }, 400);
  }
  return c.json(result.payload, 201, { "Cache-Control": "no-store" });
}).delete("/chat", async (c) => {
  const configuredKey = process.env.CHAT_MODERATION_KEY?.trim();
  if (!configuredKey) {
    return c.json({ error: "Comment deletion is not configured on the server." }, 503);
  }
  if (c.req.header("x-chat-moderation-key") !== configuredKey) {
    return c.json({ error: "Moderator access was denied." }, 403);
  }
  const room = sanitizeRoomId(c.req.query("room"));
  const messageId = c.req.query("id")?.trim();
  if (!room || !messageId || !/^[a-zA-Z0-9_-]{1,100}$/.test(messageId)) {
    return c.json({ error: "Invalid chat comment." }, 400);
  }
  const result = await chat.deleteMessage(room, messageId);
  if ("error" in result) {
    return c.json({ error: result.error }, 404);
  }
  return c.json(result.payload, 200, { "Cache-Control": "no-store" });
});
var app = new Hono();
app.use("*", trimTrailingSlash());
app.route("/api", api);
app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

// src/server/vercel.ts
var listener = getRequestListener(app.fetch);
function handler(req, res) {
  if (req.url) {
    const parsed = new URL(req.url, "http://localhost");
    const rewrittenPath = parsed.searchParams.get("__path");
    if (rewrittenPath) {
      parsed.searchParams.delete("__path");
      const qs = parsed.searchParams.toString();
      const normalized = rewrittenPath.startsWith("/") ? rewrittenPath : `/${rewrittenPath}`;
      req.url = `/api${normalized}${qs ? `?${qs}` : ""}`;
    }
  }
  return listener(req, res);
}
export {
  handler as default
};

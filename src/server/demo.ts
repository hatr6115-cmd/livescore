import { COMPETITIONS } from "../shared/competitions";
import { addDaysKey, midnightUtc } from "../shared/dates";
import type {
  CompetitionCode,
  CompetitionTable,
  FormResult,
  MatchItem,
  MatchStatus,
  ScorerRow,
  StandingRow,
  TeamInfo,
} from "../shared/types";

type ClubTuple = [name: string, shortName: string, initials: string];

const CLUBS: Record<CompetitionCode, ClubTuple[]> = {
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
    ["Fulham", "Fulham", "FU"],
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
    ["Atlético Madrid", "Atlético", "AT"],
    ["Bayer Leverkusen", "Leverkusen", "BL"],
  ],
  PD: [
    ["Real Madrid", "Real Madrid", "RM"],
    ["Barcelona", "Barcelona", "BA"],
    ["Atlético Madrid", "Atlético", "AT"],
    ["Athletic Club", "Athletic", "AC"],
    ["Real Sociedad", "Sociedad", "RS"],
    ["Real Betis", "Betis", "RB"],
    ["Villarreal", "Villarreal", "VI"],
    ["Valencia", "Valencia", "VA"],
    ["Sevilla", "Sevilla", "SE"],
    ["Girona", "Girona", "GI"],
    ["Celta Vigo", "Celta", "CV"],
    ["Osasuna", "Osasuna", "OS"],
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
    ["Genoa", "Genoa", "GE"],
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
    ["Borussia Mönchengladbach", "Gladbach", "MG"],
    ["Werder Bremen", "Werder", "WB"],
    ["FC Augsburg", "Augsburg", "AU"],
    ["TSG Hoffenheim", "Hoffenheim", "HO"],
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
    ["FC Nantes", "Nantes", "NA"],
  ],
};

const DAILY_COUNTS: Record<CompetitionCode, number> = {
  PL: 3,
  CL: 2,
  PD: 2,
  SA: 2,
  BL1: 2,
  FL1: 1,
};

const KICKOFF_MINUTES = [810, 960, 1110, 1200, 1305];
const MINUTE_MS = 60_000;
const FULL_MATCH_MINUTES = 115;

function hashString(...parts: Array<string | number>): number {
  let hash = 2166136261;
  const input = parts.join("|");
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const clamp = (val: number, min: number, max: number): number =>
  Math.min(Math.max(val, min), max);

function pickKickoffSlots(
  dateKey: string,
  code: CompetitionCode,
  count: number,
  avoidMinute?: number,
): number[] {
  return KICKOFF_MINUTES.map((slot, idx) => ({ slot, key: hashString(dateKey, code, idx) }))
    .filter(({ slot }) => avoidMinute === undefined || Math.abs(slot - avoidMinute) >= 60)
    .sort((a, b) => a.key - b.key)
    .slice(0, count)
    .map((item) => item.slot)
    .sort((a, b) => a - b);
}

interface DemoSlot {
  kickoff: number;
  status: MatchStatus;
  minute: number | null;
}

function featuredSlot(
  code: CompetitionCode,
  nowMs: number,
  dayStart: number,
  dayEnd: number,
): DemoSlot | null {
  if (code === "PL") {
    const kickoff = clamp(nowMs - 55 * MINUTE_MS, dayStart + 10 * MINUTE_MS, dayEnd - 130 * MINUTE_MS);
    const minute = clamp(Math.floor((nowMs - kickoff) / MINUTE_MS) + 1, 1, 90);
    return { kickoff, status: "IN_PLAY", minute };
  }
  if (code === "SA") {
    return {
      kickoff: clamp(nowMs - 200 * MINUTE_MS, dayStart + 5 * MINUTE_MS, dayEnd - 180 * MINUTE_MS),
      status: "FINISHED",
      minute: null,
    };
  }
  if (code === "PD") {
    return {
      kickoff: clamp(nowMs + 120 * MINUTE_MS, dayStart + 5 * MINUTE_MS, dayEnd - 60 * MINUTE_MS),
      status: "SCHEDULED",
      minute: null,
    };
  }
  return null;
}

function statusFromKickoff(kickoff: number, nowMs: number): { status: MatchStatus; minute: number | null } {
  const elapsed = nowMs - kickoff;
  if (elapsed < 0) return { status: "SCHEDULED", minute: null };
  if (elapsed >= FULL_MATCH_MINUTES * MINUTE_MS) return { status: "FINISHED", minute: null };

  const min = Math.floor(elapsed / MINUTE_MS) + 1;
  if (min <= 45) return { status: "IN_PLAY", minute: min };
  if (min <= 60) return { status: "PAUSED", minute: 45 };
  return { status: "IN_PLAY", minute: Math.min(90, min - 15) };
}

function toTeamInfo(tuple: ClubTuple): TeamInfo {
  return {
    name: tuple[0],
    shortName: tuple[1],
    initials: tuple[2],
    crest: null,
  };
}

export function buildDemoMatches(params: {
  nowMs: number;
  tz: number;
  today: string;
  windowStart: string;
  windowEnd: string;
}): MatchItem[] {
  const { nowMs, tz, today, windowStart, windowEnd } = params;
  const matches: MatchItem[] = [];

  for (let dateKey = windowStart; dateKey <= windowEnd; dateKey = addDaysKey(dateKey, 1)) {
    const dayStart = midnightUtc(dateKey, tz);
    const dayEnd = dayStart + 86_400_000;

    COMPETITIONS.forEach((comp, compIdx) => {
      const clubs = CLUBS[comp.code];
      const special = dateKey === today ? featuredSlot(comp.code, nowMs, dayStart, dayEnd) : null;
      const avoidMinute = special ? Math.round((special.kickoff - dayStart) / MINUTE_MS) : undefined;

      const slots: DemoSlot[] = pickKickoffSlots(dateKey, comp.code, DAILY_COUNTS[comp.code], avoidMinute).map(
        (slotMin) => {
          const kickoff = dayStart + slotMin * MINUTE_MS;
          return { kickoff, ...statusFromKickoff(kickoff, nowMs) };
        },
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
          const maxGoals =
            slot.status === "PAUSED" || (slot.minute ?? 0) < 20
              ? 0
              : (slot.minute ?? 0) < 45
                ? 1
                : (slot.minute ?? 0) < 70
                  ? 2
                  : 3;
          homeGoals = Math.min(homeGoals, maxGoals);
          awayGoals = Math.min(awayGoals, maxGoals);
        }

        matches.push({
          id: Number(`${dateKey.replace(/-/g, "")}${compIdx}${idx}`),
          competition: comp.code,
          utcDate: new Date(slot.kickoff).toISOString(),
          status: slot.status,
          minute: slot.minute,
          matchday: 1 + ((seed >>> 6) % (comp.code === "CL" ? 8 : 38)),
          stage: comp.code === "CL" ? "LEAGUE_STAGE" : "REGULAR_SEASON",
          group: null,
          venue: null,
          home: toTeamInfo(clubs[homeIdx]),
          away: toTeamInfo(clubs[awayIdx]),
          score: {
            fullTime: hasPlayed ? { home: homeGoals, away: awayGoals } : { home: null, away: null },
            halfTime:
              slot.status === "FINISHED" || slot.status === "PAUSED"
                ? {
                    home: Math.min(homeGoals, seed % 2),
                    away: Math.min(awayGoals, (seed >>> 9) % 2),
                  }
                : null,
          },
        });
      });
    });
  }

  return matches;
}

export function buildDemoStandings(codes: CompetitionCode[]): CompetitionTable[] {
  return codes.map((code) => {
    const clubs = CLUBS[code] ?? [];
    const played = code === "CL" ? 8 : 24;

    const rows: StandingRow[] = clubs.map((club, idx) => {
      const seed = hashString(code, club[0]);
      const jitter = ((seed % 100) / 100 - 0.5) * 0.12;
      const ppg = Math.max(0.45, 2.35 - idx * 0.165 + jitter);
      const targetPts = Math.max(3, Math.round(played * ppg));

      let won = Math.min(played, Math.round((targetPts / 3) * 0.82));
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
      const goalsFor = Math.max(4, Math.round(played * (1.8 - idx * 0.08) + ((seed >>> 3) % 5) - 2));
      const goalsAgainst = Math.max(
        4,
        Math.round(played * (0.85 + idx * 0.07) + ((seed >>> 5) % 5) - 2),
      );
      const winProb = Math.min(0.8, Math.max(0.1, ppg / 3));

      const form: FormResult[] = Array.from({ length: 5 }, (_, slotIdx) => {
        const roll = ((seed >>> (7 + slotIdx * 4)) % 100) / 100;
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
        form,
      };
    });

    rows.sort(
      (a, b) =>
        b.points - a.points ||
        b.goalDifference - a.goalDifference ||
        b.goalsFor - a.goalsFor,
    );
    rows.forEach((row, idx) => {
      row.position = idx + 1;
    });

    const compName = COMPETITIONS.find((c) => c.code === code)?.name ?? code;
    return { competition: code, name: compName, table: rows };
  });
}

const DEMO_SCORERS: Record<CompetitionCode, string[]> = {
  PL: ["Bukayo Saka", "Erling Haaland", "Mohamed Salah", "Cole Palmer", "Alexander Isak"],
  CL: ["Kylian Mbappé", "Harry Kane", "Robert Lewandowski", "Vinícius Júnior", "Lautaro Martínez"],
  PD: ["Kylian Mbappé", "Robert Lewandowski", "Raphinha", "Julián Álvarez", "Nico Williams"],
  SA: ["Lautaro Martínez", "Marcus Thuram", "Mateo Retegui", "Dušan Vlahović", "Romelu Lukaku"],
  BL1: ["Harry Kane", "Omar Marmoush", "Florian Wirtz", "Serhou Guirassy", "Benjamin Šeško"],
  FL1: ["Bradley Barcola", "Mason Greenwood", "Jonathan David", "Ousmane Dembélé", "Alexandre Lacazette"],
};

export function buildDemoScorers(code: CompetitionCode): ScorerRow[] {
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
      penalties: idx % 2 === 0 ? 2 : 1,
    };
  });
}

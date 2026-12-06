import type { CompetitionCode } from "./types";

export interface Competition {
  code: CompetitionCode;
  name: string;
  shortName: string;
  area: string;
  blurb: string;
  uclEnd: number;
  playoffRange?: [number, number];
  relStart?: number;
  tableNote: string;
}

export const COMPETITIONS: Competition[] = [
  {
    code: "PL",
    name: "Premier League",
    shortName: "Premier League",
    area: "England",
    blurb: "England’s top flight: 20 clubs, 38 matchdays from August to May.",
    uclEnd: 4,
    relStart: 18,
    tableNote: "Top 4 qualify for the Champions League; 18th–20th are relegated.",
  },
  {
    code: "CL",
    name: "UEFA Champions League",
    shortName: "Champions League",
    area: "Europe",
    blurb: "Europe’s premier club competition: a league phase followed by knockout rounds.",
    uclEnd: 8,
    playoffRange: [9, 24],
    relStart: 25,
    tableNote:
      "Top 8 advance directly to the Round of 16; 9th–24th enter knockout play-offs; 25th–36th are eliminated.",
  },
  {
    code: "PD",
    name: "Primera División",
    shortName: "LaLiga",
    area: "Spain",
    blurb: "Spain’s first division: 20 clubs, 38 matchdays.",
    uclEnd: 4,
    relStart: 18,
    tableNote: "Top 4 qualify for the Champions League; 18th–20th are relegated.",
  },
  {
    code: "SA",
    name: "Serie A",
    shortName: "Serie A",
    area: "Italy",
    blurb: "Italy’s top division: 20 clubs, 38 matchdays.",
    uclEnd: 4,
    relStart: 18,
    tableNote: "Top 4 qualify for the Champions League; 18th–20th are relegated.",
  },
  {
    code: "BL1",
    name: "Bundesliga",
    shortName: "Bundesliga",
    area: "Germany",
    blurb: "Germany’s top flight: 18 clubs, 34 matchdays.",
    uclEnd: 4,
    playoffRange: [16, 16],
    relStart: 17,
    tableNote:
      "Top 4 qualify for the Champions League; 16th enters a relegation play-off; 17th–18th are relegated.",
  },
  {
    code: "FL1",
    name: "Ligue 1",
    shortName: "Ligue 1",
    area: "France",
    blurb: "France’s top division: 18 clubs, 34 matchdays.",
    uclEnd: 4,
    playoffRange: [16, 16],
    relStart: 17,
    tableNote:
      "Top 3 qualify directly for the Champions League (4th enters qualifying); 16th enters a relegation play-off; 17th–18th are relegated.",
  },
];

export const COMPETITION_CODES: CompetitionCode[] = COMPETITIONS.map((c) => c.code);

export const COMPETITION_BY_CODE: Record<CompetitionCode, Competition> = Object.fromEntries(
  COMPETITIONS.map((c) => [c.code, c]),
) as Record<CompetitionCode, Competition>;

export function isCompetitionCode(value: string): value is CompetitionCode {
  return (COMPETITION_CODES as string[]).includes(value);
}

// Order used by the league filter chips on Scores and Table. Champions League goes last.
export const LEAGUE_FILTER_ORDER: CompetitionCode[] = ["PL", "PD", "SA", "BL1", "FL1", "CL"];

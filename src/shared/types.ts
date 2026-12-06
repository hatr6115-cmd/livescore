export type CompetitionCode = "PL" | "CL" | "PD" | "SA" | "BL1" | "FL1";

export type MatchStatus =
  | "SCHEDULED"
  | "TIMED"
  | "IN_PLAY"
  | "PAUSED"
  | "FINISHED"
  | "POSTPONED"
  | "SUSPENDED"
  | "CANCELLED"
  | "AWARDED";

export type FeedState = "demo" | "live" | "cached" | "unavailable";

export type StatusFilter = "ALL" | "LIVE" | "UPCOMING" | "FINISHED";

export interface TeamInfo {
  id?: number | null;
  name: string;
  shortName: string;
  initials: string;
  crest: string | null;
}

export interface ScorePair {
  home: number | null;
  away: number | null;
}

export interface MatchScore {
  fullTime: ScorePair;
  halfTime: ScorePair | null;
}

export interface MatchItem {
  id: number;
  competition: CompetitionCode;
  utcDate: string;
  status: MatchStatus;
  minute: number | null;
  matchday: number | null;
  stage: string | null;
  group: string | null;
  venue: string | null;
  home: TeamInfo;
  away: TeamInfo;
  score: MatchScore;
}

export interface MatchGoal {
  minute: number | null;
  injuryTime: number | null;
  type: string;
  team: string | null;
  scorer: string;
  assist: string | null;
}

export interface MatchBooking {
  minute: number | null;
  card: string;
  team: string | null;
  player: string;
}

export interface LineupPlayer {
  id?: number | null;
  name: string;
  position: string | null;
  shirtNumber: number | null;
  formationPlace?: number | null;
  goals?: number;
  yellowCards?: number;
  redCard?: boolean;
  subbedInMinute?: string | null;
  subbedOutMinute?: string | null;
}

export interface TeamLineup {
  coach: string | null;
  formation: string | null;
  lineup: LineupPlayer[];
  bench: LineupPlayer[];
}

export interface MatchSubstitution {
  minute: number | null;
  team: string | null;
  playerOut: string;
  playerIn: string;
}

export interface MatchInjury {
  player: string;
  team: string | null;
  reason: string | null;
}

export interface MatchDetail {
  id: number;
  attendance: number | null;
  venue: string | null;
  referees: string[];
  goals: MatchGoal[];
  bookings: MatchBooking[];
  substitutions: MatchSubstitution[];
  homeLineup: TeamLineup | null;
  awayLineup: TeamLineup | null;
  injuries: MatchInjury[];
  homeLastFive?: MatchItem[];
  awayLastFive?: MatchItem[];
}

export interface MatchesPayload {
  state: FeedState;
  matches: MatchItem[];
  today: string;
  windowStart: string;
  windowEnd: string;
  fetchedAt: string | null;
  message: string;
  error?: string;
}

export interface MatchDetailPayload {
  state: "live" | "demo" | "basic";
  detail: MatchDetail | null;
  fetchedAt: string | null;
}

export type FormResult = "W" | "D" | "L";

export interface StandingRow {
  position: number;
  team: TeamInfo;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  form: FormResult[];
}

export interface CompetitionTable {
  competition: CompetitionCode;
  name: string;
  table: StandingRow[];
}

export interface StandingsPayload {
  state: FeedState;
  tables: CompetitionTable[];
  fetchedAt: string | null;
  message: string;
  error?: string;
}

export interface ScorerRow {
  rank: number;
  player: string;
  nationality: string | null;
  team: TeamInfo;
  playedMatches: number | null;
  goals: number;
  assists: number | null;
  penalties: number | null;
}

export interface ScorersPayload {
  state: FeedState;
  competition: CompetitionCode;
  scorers: ScorerRow[];
  fetchedAt: string | null;
  message: string;
  error?: string;
}

export interface HeadToHeadSummary {
  numberOfMatches: number;
  totalGoals: number;
  homeWins: number;
  draws: number;
  awayWins: number;
  recentMatches: MatchItem[];
}

export interface HeadToHeadPayload {
  state: "live" | "demo" | "unavailable";
  h2h: HeadToHeadSummary | null;
}

export interface ClubDetail {
  id: number;
  name: string;
  shortName: string;
  crest: string | null;
  venue: string | null;
  founded: number | null;
  clubColors: string | null;
  coach: string | null;
  squad?: LineupPlayer[];
  matches: MatchItem[];
}

export interface ClubDetailPayload {
  state: "live" | "demo" | "unavailable";
  club: ClubDetail | null;
}

export type StreamFormat = "hls" | "flv" | "dash" | "other";

export interface StreamServer {
  name: string;
  url: string;
  type: string;
  format: StreamFormat;
  playable: boolean;
}

export interface StreamTeam {
  name: string;
  logo: string | null;
  score: string | null;
}

export interface StreamMatch {
  id: string;
  matchTime: string;
  status: "live" | "upcoming" | "finished";
  liveMinute?: number | null;
  leagueName: string;
  leagueLogo: string | null;
  home: StreamTeam;
  away: StreamTeam;
  servers: StreamServer[];
}

export interface StreamLeague {
  name: string;
  logo: string | null;
  matches: number;
  live: number;
  upcoming: number;
}

export interface StreamsPayload {
  state: "live" | "cached" | "unconfigured" | "unavailable";
  matches: StreamMatch[];
  leagues: StreamLeague[];
  fetchedAt: string | null;
  message: string;
  error?: string;
}

export interface ChatMessage {
  id: string;
  room: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface ChatPayload {
  room: string;
  messages: ChatMessage[];
  persistence: "kv" | "memory";
}

export function isLive(status: MatchStatus): boolean {
  return status === "IN_PLAY" || status === "PAUSED";
}

export function isFinished(status: MatchStatus): boolean {
  return status === "FINISHED" || status === "AWARDED";
}

export function isUpcoming(status: MatchStatus): boolean {
  return status === "SCHEDULED" || status === "TIMED";
}

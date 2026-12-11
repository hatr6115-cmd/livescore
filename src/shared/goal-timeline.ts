import { isFinished, isLive, type MatchDetailPayload, type MatchItem } from "./types";

export type GoalTimelineState =
  | "loading"
  | "sample"
  | "unavailable"
  | "updating"
  | "no-goals"
  | "incomplete"
  | "available";

export function getGoalTimelineState(
  match: MatchItem,
  detail: MatchDetailPayload | null,
  options: { loading?: boolean; demoMode?: boolean } = {},
): GoalTimelineState {
  if (options.loading) return "loading";
  if (options.demoMode || detail?.state === "demo") return "sample";
  if (detail?.state !== "live" || !detail.detail) return "unavailable";

  const goals = detail.detail.goals ?? [];
  const homeScore = match.score.fullTime.home;
  const awayScore = match.score.fullTime.away;
  const hasScore = homeScore !== null && awayScore !== null;
  const scoreboardGoals = hasScore ? homeScore + awayScore : null;

  if (isLive(match.status)) {
    if (scoreboardGoals !== null && goals.length < scoreboardGoals) return "incomplete";
    if (goals.length === 0) return "updating";
    return "available";
  }

  if (isFinished(match.status)) {
    if (goals.length === 0 && scoreboardGoals === 0) return "no-goals";
    if (goals.length === 0) return "incomplete";
    if (scoreboardGoals !== null && goals.length < scoreboardGoals) return "incomplete";
    return "available";
  }

  return goals.length > 0 ? "available" : "unavailable";
}

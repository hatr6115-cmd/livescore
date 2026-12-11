import assert from "node:assert/strict";
import test from "node:test";
import { getGoalTimelineState } from "../src/shared/goal-timeline";
import type { MatchDetailPayload, MatchItem } from "../src/shared/types";

const baseMatch: MatchItem = {
  id: 5001,
  competition: "PL",
  utcDate: "2026-12-10T20:00:00Z",
  status: "FINISHED",
  minute: null,
  matchday: 14,
  stage: "REGULAR_SEASON",
  group: null,
  venue: null,
  home: { name: "Home FC", shortName: "Home", initials: "HOM", crest: null },
  away: { name: "Away FC", shortName: "Away", initials: "AWY", crest: null },
  score: { fullTime: { home: 0, away: 0 }, halfTime: null },
};

function detailPayload(
  goals: Array<{ scorer: string; minute: number | null; team?: string | null }> = [],
): MatchDetailPayload {
  return {
    state: "live",
    fetchedAt: "2026-12-10T22:00:00Z",
    detail: {
      id: baseMatch.id,
      attendance: null,
      venue: null,
      referees: [],
      goals: goals.map((goal) => ({
        minute: goal.minute,
        injuryTime: null,
        type: "REGULAR",
        team: goal.team ?? null,
        scorer: goal.scorer,
        assist: null,
      })),
      bookings: [],
      substitutions: [],
      homeLineup: null,
      awayLineup: null,
      injuries: [],
    },
  };
}

test("recognizes an available 0-0 finished match as genuinely scoreless", () => {
  assert.equal(getGoalTimelineState(baseMatch, detailPayload()), "no-goals");
});

test("does not claim no goals when the final score includes goals but event details are empty", () => {
  const match = { ...baseMatch, score: { fullTime: { home: 1, away: 0 }, halfTime: null } };
  assert.equal(getGoalTimelineState(match, detailPayload()), "incomplete");
});

test("marks a live score with missing goal events as incomplete and refreshable", () => {
  const match = {
    ...baseMatch,
    status: "IN_PLAY" as const,
    score: { fullTime: { home: 1, away: 0 }, halfTime: null },
  };
  assert.equal(getGoalTimelineState(match, detailPayload()), "incomplete");
});

test("keeps a live 0-0 timeline in the updating state", () => {
  const match = { ...baseMatch, status: "IN_PLAY" as const };
  assert.equal(getGoalTimelineState(match, detailPayload()), "updating");
});

test("marks the timeline incomplete when the goal-event count trails the score", () => {
  const match = {
    ...baseMatch,
    score: { fullTime: { home: 2, away: 0 }, halfTime: null },
  };
  assert.equal(getGoalTimelineState(match, detailPayload([{ scorer: "Player One", minute: 12 }])), "incomplete");
});

test("reports unavailable details instead of an empty goal list when the request failed", () => {
  assert.equal(
    getGoalTimelineState(baseMatch, { state: "basic", detail: null, fetchedAt: null }),
    "unavailable",
  );
  assert.equal(getGoalTimelineState(baseMatch, null), "unavailable");
});

test("distinguishes sample data and initial loading from real match details", () => {
  assert.equal(getGoalTimelineState(baseMatch, null, { loading: true }), "loading");
  assert.equal(getGoalTimelineState(baseMatch, null, { demoMode: true }), "sample");
});

test("accepts an event with an unknown scorer as a goal event, not as missing event data", () => {
  const match = {
    ...baseMatch,
    score: { fullTime: { home: 1, away: 0 }, halfTime: null },
  };
  assert.equal(getGoalTimelineState(match, detailPayload([{ scorer: "", minute: 12, team: "Home" }])), "available");
});

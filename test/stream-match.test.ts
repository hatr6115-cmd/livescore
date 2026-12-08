import assert from "node:assert/strict";
import test from "node:test";
import { findMatchingStream, mergeWithLiveFeed } from "../src/client/streamMatch";
import type { MatchItem, StreamMatch } from "../src/shared/types";

const team = (name: string) => ({
  id: null,
  name,
  shortName: name,
  initials: name.slice(0, 2).toUpperCase(),
  crest: null,
});

function feedMatch(id: number, utcDate: string, home: string, away: string, status: MatchItem["status"]): MatchItem {
  return {
    id,
    competition: "PL",
    utcDate,
    status,
    minute: null,
    matchday: null,
    stage: null,
    group: null,
    venue: null,
    home: team(home),
    away: team(away),
    score: { fullTime: { home: null, away: null }, halfTime: null },
  };
}

function stream(matchTime: string, home: string, away: string): StreamMatch {
  return {
    id: `${home}-${away}`,
    matchTime,
    status: "live",
    leagueName: "Premier League",
    leagueLogo: null,
    home: { name: home, logo: null, score: "1" },
    away: { name: away, logo: null, score: "0" },
    servers: [{ name: "Direct", url: "https://example.com/live.m3u8", type: "direct", format: "hls", playable: true }],
  };
}

test("does not match a same-team-name fixture from a different kickoff", () => {
  const current = feedMatch(1, "2026-12-08T20:00:00Z", "Manchester City", "Arsenal", "SCHEDULED");
  const wrongTime = stream("2026-12-10T20:00:00Z", "Manchester City", "Arsenal");
  assert.equal(findMatchingStream(current, [wrongTime]), null);
});

test("does not merge a generic City name with a different club", () => {
  const current = feedMatch(1, "2026-12-08T20:00:00Z", "Manchester City", "Arsenal", "SCHEDULED");
  const wrongTeams = stream("2026-12-08T20:00:00Z", "Leicester City", "Arsenal");
  const result = mergeWithLiveFeed(wrongTeams, [current]);
  assert.equal(result.home.name, "Leicester City");
  assert.equal(result.home.score, "1");
});

test("uses the feed status and keeps a scheduled fixture upcoming", () => {
  const current = feedMatch(1, "2026-12-08T20:00:00Z", "Arsenal", "Chelsea", "TIMED");
  const provider = stream("2026-12-08T20:00:00Z", "Arsenal", "Chelsea");
  const merged = mergeWithLiveFeed(provider, [current]);
  assert.equal(merged.status, "upcoming");
  assert.equal(merged.liveMinute, null);
});

test("overrides an incorrect live feed label when kickoff is still in the future", () => {
  const current = feedMatch(2, "2099-12-08T20:00:00Z", "Arsenal", "Chelsea", "IN_PLAY");
  const provider = stream("2099-12-08T20:00:00Z", "Arsenal", "Chelsea");
  const merged = mergeWithLiveFeed(provider, [current]);
  assert.equal(merged.status, "upcoming");
  assert.equal(merged.liveMinute, null);
});

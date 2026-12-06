import assert from "node:assert/strict";
import test from "node:test";
import { CACHE_TTL_MS, createFeed, FORCE_REFRESH_MIN_AGE_MS } from "../src/server/feed";

test("returns demo fixtures when no Football-Data.org token is set", async () => {
  const feed = createFeed({ now: () => Date.UTC(2026, 11, 3, 14, 0, 0) });
  assert.equal(feed.mode(), "demo");

  const res = await feed.getMatches(120);
  assert.equal(res.status, 200);
  assert.equal(res.payload.state, "demo");
  assert.ok(res.payload.matches.length > 0);
});

test("fetches live Football-Data.org matches, caches them, and falls back to cached on failure", async () => {
  let clock = Date.UTC(2026, 11, 3, 14, 0, 0);
  let shouldFail = false;

  const mockFetch: typeof fetch = async () => {
    if (shouldFail) {
      return new Response("Upstream error", { status: 502 });
    }
    return new Response(
      JSON.stringify({
        matches: [
          {
            id: 5001,
            utcDate: "2026-12-03T15:00:00Z",
            status: "IN_PLAY",
            minute: 62,
            matchday: 14,
            stage: "REGULAR_SEASON",
            competition: { code: "PL" },
            homeTeam: { name: "Arsenal FC", shortName: "Arsenal" },
            awayTeam: { name: "Chelsea FC", shortName: "Chelsea" },
            score: { fullTime: { home: 2, away: 1 }, halfTime: { home: 1, away: 0 } },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const feed = createFeed({
    token: "test-token",
    now: () => clock,
    fetchImpl: mockFetch,
  });

  const first = await feed.getMatches(120);
  assert.equal(first.status, 200);
  assert.equal(first.payload.state, "live");
  assert.ok(first.payload.matches.length >= 1);
  assert.equal(first.payload.matches[0].home.shortName, "Arsenal");
  const initialCalls = feed.stats().upstreamCalls;
  assert.ok(initialCalls >= 1);

  // Within cache TTL -> should not hit upstream again
  clock += 1_000;
  const second = await feed.getMatches(120);
  assert.equal(second.payload.state, "live");
  assert.equal(feed.stats().upstreamCalls, initialCalls);

  // Manual forceFresh past min guard -> fetches fresh primary window immediately
  clock += FORCE_REFRESH_MIN_AGE_MS;
  const forced = await feed.getMatches(120, true);
  assert.equal(forced.payload.state, "live");
  assert.equal(forced.cacheControl, "no-store");
  assert.equal(feed.stats().upstreamCalls, initialCalls + 1);

  // Past cache TTL + upstream error -> falls back to cached
  clock += CACHE_TTL_MS;
  shouldFail = true;
  const third = await feed.getMatches(120);
  assert.equal(third.status, 200);
  assert.equal(third.payload.state, "cached");
  assert.ok(third.payload.matches.length >= 1);
});

test("returns 503 unavailable when uncached and upstream fails", async () => {
  const feed = createFeed({
    token: "test-token",
    now: () => Date.UTC(2026, 11, 3, 14, 0, 0),
    fetchImpl: async () => new Response("Service Unavailable", { status: 503 }),
  });

  const res = await feed.getMatches(0);
  assert.equal(res.status, 503);
  assert.equal(res.payload.state, "unavailable");
  assert.deepEqual(res.payload.matches, []);
});

test("match detail gracefully returns basic when upstream returns 403", async () => {
  const feed = createFeed({
    token: "test-token",
    fetchImpl: async () => new Response("Forbidden", { status: 403 }),
  });

  const detail = await feed.getMatchDetail(5001);
  assert.equal(detail.status, 200);
  assert.equal(detail.payload.state, "basic");
  assert.equal(detail.payload.detail, null);
});

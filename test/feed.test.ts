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

test("match detail uses request fixture context for ESPN fallback on a cold instance", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.includes("api.football-data.org/v4/matches/5004")) {
      return new Response("Forbidden", { status: 403 });
    }

    if (url.includes("/esp.1/scoreboard?dates=20261128")) {
      return new Response(
        JSON.stringify({
          events: [
            {
              id: "espn-cold-instance",
              competitions: [
                {
                  competitors: [
                    { homeAway: "home", team: { displayName: "Real Betis" } },
                    { homeAway: "away", team: { displayName: "Rayo Vallecano" } },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200 },
      );
    }

    if (url.includes("/esp.1/summary?event=espn-cold-instance")) {
      return new Response(
        JSON.stringify({
          keyEvents: [
            {
              clock: { displayValue: "72'" },
              type: { text: "Goal" },
              scoringPlay: true,
              team: { displayName: "Rayo Vallecano" },
              participants: [{ athlete: { displayName: "Jorge de Frutos" } }],
            },
          ],
        }),
        { status: 200 },
      );
    }

    return new Response("Not found", { status: 404 });
  };

  const feed = createFeed({ token: "test-token", fetchImpl: mockFetch });
  const response = await feed.getMatchDetail(5004, false, {
    competition: "PD",
    utcDate: "2026-11-28T18:30:00Z",
    homeName: "Real Betis",
    awayName: "Rayo Vallecano",
    venue: "Estadio de La Cartuja",
  });

  assert.equal(response.payload.state, "live");
  assert.equal(response.payload.detail?.venue, "Estadio de La Cartuja");
  assert.deepEqual(
    response.payload.detail?.goals.map((goal) => goal.scorer),
    ["Jorge de Frutos"],
  );
});

test("match detail preserves a goal event when the provider omits its scorer", async () => {
  const feed = createFeed({
    token: "test-token",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          id: 5003,
          goals: [
            {
              minute: 54,
              team: { shortName: "Home" },
              scorer: null,
            },
          ],
        }),
        { status: 200 },
      ),
  });

  const response = await feed.getMatchDetail(5003);
  assert.deepEqual(response.payload.detail?.goals, [
    {
      minute: 54,
      injuryTime: null,
      type: "REGULAR",
      team: "Home",
      scorer: "",
      assist: null,
    },
  ]);
});

test("match detail fills missing provider goal scorers from ESPN without dropping known scorers", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.includes("api.football-data.org/v4/matches/5002")) {
      return new Response(
        JSON.stringify({
          id: 5002,
          utcDate: "2026-12-08T20:00:00Z",
          competition: { code: "CL" },
          homeTeam: { name: "FC Barcelona", shortName: "Barça" },
          awayTeam: { name: "Manchester City", shortName: "Man City" },
          score: { fullTime: { home: 1, away: 1 } },
          goals: [
            {
              minute: 30,
              team: { shortName: "Barça" },
              scorer: { name: "Fermín López" },
            },
            {
              minute: 60,
              team: { shortName: "Man City" },
              scorer: null,
            },
          ],
        }),
        { status: 200 },
      );
    }

    if (url.includes("/uefa.champions/scoreboard?dates=20261208")) {
      return new Response(
        JSON.stringify({
          events: [
            {
              id: "espn-tuesday-1",
              competitions: [
                {
                  competitors: [
                    { homeAway: "home", team: { displayName: "FC Barcelona" } },
                    { homeAway: "away", team: { displayName: "Manchester City" } },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200 },
      );
    }

    if (url.includes("/uefa.champions/summary?event=espn-tuesday-1")) {
      return new Response(
        JSON.stringify({
          keyEvents: [
            {
              clock: { displayValue: "30'" },
              type: { text: "Goal - Header" },
              scoringPlay: true,
              team: { displayName: "FC Barcelona" },
              participants: [{ athlete: { displayName: "Fermín López" } }],
            },
            {
              clock: { displayValue: "60'" },
              type: { text: "Goal" },
              scoringPlay: true,
              team: { displayName: "Manchester City" },
              participants: [{ athlete: { displayName: "Erling Haaland" } }],
            },
          ],
        }),
        { status: 200 },
      );
    }

    return new Response("Not found", { status: 404 });
  };

  const feed = createFeed({
    token: "test-token",
    now: () => Date.UTC(2026, 11, 8, 21, 0, 0),
    fetchImpl: mockFetch,
  });

  const response = await feed.getMatchDetail(5002);
  assert.equal(response.payload.state, "live");
  assert.deepEqual(
    response.payload.detail?.goals.map((goal) => goal.scorer),
    ["Fermín López", "Erling Haaland"],
  );
});

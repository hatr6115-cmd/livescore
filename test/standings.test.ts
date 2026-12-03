import assert from "node:assert/strict";
import test from "node:test";
import { createStandings, normalizeTable } from "../src/server/standings";

test("normalizes Football-Data.org standings table", () => {
  const normalized = normalizeTable(
    {
      competition: { name: "Premier League" },
      standings: [
        {
          type: "TABLE",
          table: [
            {
              position: 1,
              team: { name: "Liverpool FC", shortName: "Liverpool", crest: "https://crests.football-data.org/64.png" },
              playedGames: 14,
              won: 11,
              draw: 2,
              lost: 1,
              points: 35,
              goalsFor: 29,
              goalsAgainst: 11,
              goalDifference: 18,
              form: "W,W,D,W,W",
            },
          ],
        },
      ],
    },
    "PL",
  );

  assert.ok(normalized);
  assert.equal(normalized.competition, "PL");
  assert.equal(normalized.table.length, 1);
  assert.equal(normalized.table[0].team.shortName, "Liverpool");
  assert.deepEqual(normalized.table[0].form, ["W", "W", "D", "W", "W"]);
});

test("returns demo standings without token and caches live standings with token", async () => {
  const demo = createStandings();
  assert.equal(demo.mode(), "demo");
  const demoRes = await demo.getStandings(["PL"]);
  assert.equal(demoRes.status, 200);
  assert.equal(demoRes.payload.state, "demo");
  assert.equal(demoRes.payload.tables.length, 1);

  let calls = 0;
  const live = createStandings({
    token: "test-token",
    now: () => Date.UTC(2026, 11, 3, 14, 0, 0),
    fetchImpl: async () => {
      calls++;
      return new Response(
        JSON.stringify({
          standings: [
            {
              type: "TABLE",
              table: [
                {
                  position: 1,
                  team: { name: "Arsenal FC", shortName: "Arsenal" },
                  playedGames: 14,
                  won: 10,
                  draw: 2,
                  lost: 2,
                  points: 32,
                  goalsFor: 28,
                  goalsAgainst: 14,
                  goalDifference: 14,
                  form: null,
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const first = await live.getStandings(["PL"]);
  assert.equal(first.status, 200);
  assert.equal(first.payload.state, "live");
  assert.equal(calls, 1);

  const second = await live.getStandings(["PL"]);
  assert.equal(second.payload.state, "live");
  assert.equal(calls, 1);
});

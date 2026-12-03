import assert from "node:assert/strict";
import test from "node:test";
import { createScorers, normalizeScorers } from "../src/server/scorers";

test("normalizes Football-Data.org top scorers payload", () => {
  const rows = normalizeScorers({
    scorers: [
      {
        player: { name: "Mohamed Salah", nationality: "Egypt" },
        team: { name: "Liverpool FC", shortName: "Liverpool", crest: "https://crests.football-data.org/64.png" },
        playedMatches: 14,
        goals: 13,
        assists: 8,
        penalties: 3,
      },
    ],
  });

  assert.ok(rows);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[0].player, "Mohamed Salah");
  assert.equal(rows[0].team.shortName, "Liverpool");
  assert.equal(rows[0].goals, 13);
  assert.equal(rows[0].assists, 8);
});

test("returns demo scorers without token and caches live scorers with token", async () => {
  const demo = createScorers();
  const demoRes = await demo.getScorers("PL");
  assert.equal(demoRes.status, 200);
  assert.equal(demoRes.payload.state, "demo");
  assert.ok(demoRes.payload.scorers.length > 0);

  let calls = 0;
  const live = createScorers({
    token: "test-token",
    now: () => Date.UTC(2026, 11, 3, 14, 0, 0),
    fetchImpl: async () => {
      calls++;
      return new Response(
        JSON.stringify({
          scorers: [
            {
              player: { name: "Erling Haaland", nationality: "Norway" },
              team: { name: "Manchester City FC", shortName: "Man City" },
              playedMatches: 14,
              goals: 14,
              assists: 1,
              penalties: 2,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const first = await live.getScorers("PL");
  assert.equal(first.status, 200);
  assert.equal(first.payload.state, "live");
  assert.equal(calls, 1);

  const second = await live.getScorers("PL");
  assert.equal(second.payload.state, "live");
  assert.equal(calls, 1);
});

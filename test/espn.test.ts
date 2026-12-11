import assert from "node:assert/strict";
import test from "node:test";
import { createEspnEnricher } from "../src/server/espn";

test("enriches match detail with ESPN starters, bench, substitutions, injuries, and per-team lastFiveGames", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/scoreboard?dates=20261206")) {
      return new Response(
        JSON.stringify({
          events: [
            {
              id: "401879212",
              competitions: [
                {
                  competitors: [
                    { homeAway: "home", team: { displayName: "Everton" } },
                    { homeAway: "away", team: { displayName: "Fulham" } },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200 },
      );
    }

    if (url.includes("/summary?event=401879212")) {
      return new Response(
        JSON.stringify({
          gameInfo: { venue: { fullName: "Hill Dickinson Stadium" }, attendance: 51226 },
          rosters: [
            {
              homeAway: "home",
              formation: "4-2-3-1",
              team: { displayName: "Everton", shortDisplayName: "Everton" },
              roster: [
                {
                  starter: true,
                  formationPlace: "1",
                  jersey: "1",
                  position: { abbreviation: "G" },
                  athlete: { id: 1, displayName: "Jordan Pickford" },
                },
                {
                  starter: false,
                  subbedIn: true,
                  jersey: "19",
                  position: { abbreviation: "SUB" },
                  athlete: { id: 2, displayName: "Tyrique George" },
                  plays: { clock: { displayValue: "86'" }, substitution: true },
                },
              ],
            },
            {
              homeAway: "away",
              formation: "4-4-2",
              team: { displayName: "Fulham", shortDisplayName: "Fulham" },
              roster: [
                {
                  starter: true,
                  subbedOut: true,
                  formationPlace: "3",
                  jersey: "30",
                  position: { abbreviation: "LB" },
                  athlete: { id: 3, displayName: "Ryan Sessegnon" },
                  plays: [{ clock: { displayValue: "14'" }, substitution: true }],
                },
              ],
            },
          ],
          keyEvents: [
            {
              clock: { displayValue: "14'" },
              type: { text: "Substitution" },
              text: "Substitution, Fulham. Kevin replaces Ryan Sessegnon because of an injury.",
              team: { displayName: "Fulham" },
            },
          ],
          lastFiveGames: [
            {
              team: { id: "368", displayName: "Everton", abbreviation: "EVE" },
              events: [
                {
                  id: "91",
                  atVs: "@",
                  gameDate: "2026-11-02T20:00Z",
                  homeTeamScore: "0",
                  awayTeamScore: "1",
                  competitionName: "2026-27 English Premier League",
                  opponent: { id: "361", displayName: "Newcastle United", abbreviation: "NEW" },
                },
              ],
            },
          ],
        }),
        { status: 200 },
      );
    }

    return new Response("Not found", { status: 404 });
  };

  const enricher = createEspnEnricher(mockFetch, () => Date.UTC(2026, 11, 6, 19, 0, 0));
  const extras = await enricher.findMatchExtras({
    competition: "PL",
    utcDate: "2026-12-06T14:00:00Z",
    homeName: "Everton FC",
    awayName: "Fulham FC",
  });

  assert.ok(extras);
  assert.equal(extras.venue, "Hill Dickinson Stadium");
  assert.equal(extras.homeLineup?.formation, "4-2-3-1");
  assert.equal(extras.homeLineup?.lineup[0].name, "Jordan Pickford");
  assert.equal(extras.homeLineup?.lineup[0].shirtNumber, 1);
  assert.equal(extras.homeLineup?.lineup[0].formationPlace, 1);
  assert.equal(extras.homeLineup?.bench[0].subbedInMinute, "86'");
  assert.equal(extras.substitutions[0].playerIn, "Kevin");
  assert.equal(extras.substitutions[0].playerOut, "Ryan Sessegnon");
  assert.equal(extras.injuries[0].player, "Ryan Sessegnon");
  assert.equal(extras.homeLastFive.length, 1);
  assert.equal(extras.homeLastFive[0].score.fullTime.home, 0);
  assert.equal(extras.homeLastFive[0].score.fullTime.away, 1);
  assert.equal(extras.homeLastFive[0].home.shortName, "Newcastle United");
  assert.equal(extras.homeLastFive[0].away.shortName, "Everton");
});

test("matches common short-name aliases and extracts Tuesday ESPN goal scorers", async () => {
  const fixtures = [
    {
      id: "barcelona-city",
      home: "FC Barcelona",
      away: "Manchester City",
      requestedHome: "Barça",
      requestedAway: "Man City",
      scorer: "Fermín López",
    },
    {
      id: "villa-psg",
      home: "Aston Villa",
      away: "Paris Saint-Germain",
      requestedHome: "Aston Villa",
      requestedAway: "PSG",
      scorer: "Ousmane Dembélé",
    },
    {
      id: "united-leipzig",
      home: "Manchester United",
      away: "RB Leipzig",
      requestedHome: "Man United",
      requestedAway: "RB Leipzig",
      scorer: "Bruno Fernandes",
    },
  ];

  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/scoreboard?dates=20261208")) {
      return new Response(
        JSON.stringify({
          events: fixtures.map((fixture) => ({
            id: fixture.id,
            competitions: [
              {
                competitors: [
                  { homeAway: "home", team: { displayName: fixture.home } },
                  { homeAway: "away", team: { displayName: fixture.away } },
                ],
              },
            ],
          })),
        }),
        { status: 200 },
      );
    }

    const fixture = fixtures.find((candidate) =>
      url.includes(`/summary?event=${candidate.id}`),
    );
    if (fixture) {
      return new Response(
        JSON.stringify({
          keyEvents: [
            {
              clock: { displayValue: "42'" },
              type: { text: "Goal - Header" },
              scoringPlay: true,
              team: { displayName: fixture.home },
              participants: [{ athlete: { displayName: fixture.scorer } }],
            },
          ],
        }),
        { status: 200 },
      );
    }

    return new Response("Not found", { status: 404 });
  };

  const enricher = createEspnEnricher(mockFetch, () => Date.UTC(2026, 11, 8, 22, 0, 0));
  for (const fixture of fixtures) {
    const extras = await enricher.findMatchExtras({
      competition: "CL",
      utcDate: "2026-12-08T20:00:00Z",
      homeName: fixture.requestedHome,
      awayName: fixture.requestedAway,
    });
    assert.ok(extras, `expected ESPN match for ${fixture.id}`);
    assert.equal(extras.goals[0]?.scorer, fixture.scorer);
  }
});

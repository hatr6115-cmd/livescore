import assert from "node:assert/strict";
import test from "node:test";
import { createPreview, PREVIEW_TTL_MS, RECENT_TTL_MS } from "../src/server/preview";

const ARSENAL = { id: 1, name: "Arsenal FC", shortName: "Arsenal", crest: null };
const CHELSEA = { id: 2, name: "Chelsea FC", shortName: "Chelsea", crest: null };
const OTHER = { id: 3, name: "Tottenham Hotspur FC", shortName: "Spurs", crest: null };

function player(id: number, name: string, position: string, shirtNumber: number) {
  return { id, name, position, shirtNumber };
}

// Arsenal's last five finished matches plus a sixth, older one that the
// 5-match limit must drop. Each lineup has 11 starters.
//
// Outfield P1..P11. Row r (newest first) leaves out P(7+r), so P1..P6 start
// five times and P7..P11 start four times. Keepers: Keeper Twenty starts the
// two newest, Keeper Twenty-One the next two, Keeper Ten the one after that.
const P = (n: number, position: string) => player(100 + n, `Outfield ${n}`, position, n + 1);
const OUTFIELD_ALL = Array.from({ length: 11 }, (_, i) => P(i + 1, i < 4 ? "Defence" : i < 7 ? "Midfield" : "Offence"));
const outfieldExcept = (leave: number) => OUTFIELD_ALL.filter((_, i) => i + 1 !== leave);
const KEEPER_A = player(120, "Keeper Twenty", "Goalkeeper", 1);
const KEEPER_B = player(121, "Keeper Twenty-One", "Goalkeeper", 13);
const KEEPER_C = player(110, "Keeper Ten", "Goalkeeper", 30);

interface Fixture {
  id: number;
  utcDate: string;
  home: typeof ARSENAL;
  away: typeof ARSENAL;
  goalsHome: number;
  goalsAway: number;
  arsenalLineup?: unknown[];
  formation?: string;
}

const lineupOf = (keeper: ReturnType<typeof player>, leave: number) => [keeper, ...outfieldExcept(leave)];

const ARSENAL_RECENT: Fixture[] = [
  // Sixth and oldest. Dropped by the limit. Would flip the keeper ranking if counted.
  { id: 905, utcDate: "2026-10-25T14:00:00Z", home: ARSENAL, away: OTHER, goalsHome: 1, goalsAway: 0, arsenalLineup: lineupOf(KEEPER_B, 1), formation: "4-3-3" },
  { id: 901, utcDate: "2026-11-01T14:00:00Z", home: ARSENAL, away: { ...CHELSEA, id: 7, name: "Brighton", shortName: "Brighton" }, goalsHome: 2, goalsAway: 2, arsenalLineup: lineupOf(KEEPER_C, 11), formation: "4-3-3" },
  { id: 902, utcDate: "2026-11-08T14:00:00Z", home: { ...CHELSEA, id: 6, name: "Aston Villa", shortName: "Villa" }, away: ARSENAL, goalsHome: 1, goalsAway: 3, arsenalLineup: lineupOf(KEEPER_B, 10), formation: "4-3-3" },
  { id: 903, utcDate: "2026-11-15T14:00:00Z", home: ARSENAL, away: { ...CHELSEA, id: 5, name: "Liverpool", shortName: "Liverpool" }, goalsHome: 0, goalsAway: 2, arsenalLineup: lineupOf(KEEPER_B, 9), formation: "4-2-3-1" },
  { id: 904, utcDate: "2026-11-22T14:00:00Z", home: { ...CHELSEA, id: 4, name: "Everton", shortName: "Everton" }, away: ARSENAL, goalsHome: 1, goalsAway: 1, arsenalLineup: lineupOf(KEEPER_A, 8), formation: "4-3-3" },
  { id: 906, utcDate: "2026-11-29T14:00:00Z", home: ARSENAL, away: OTHER, goalsHome: 2, goalsAway: 0, arsenalLineup: lineupOf(KEEPER_A, 7), formation: "4-3-3" },
];

function sideJson(team: typeof ARSENAL, lineup?: unknown[], formation?: string) {
  return {
    id: team.id,
    name: team.name,
    shortName: team.shortName,
    crest: team.crest,
    ...(lineup ? { lineup, formation } : {}),
  };
}

// Football-Data.org returns the team's own matches with the full lineup on
// its own side only.
function teamMatchJson(fixture: Fixture, teamId: number) {
  const isHome = fixture.home.id === teamId;
  const lineup = fixture.arsenalLineup && teamId === ARSENAL.id ? fixture.arsenalLineup : undefined;
  return {
    id: fixture.id,
    utcDate: fixture.utcDate,
    status: "FINISHED",
    competition: { code: "PL" },
    homeTeam: sideJson(fixture.home, isHome ? lineup : undefined, isHome ? fixture.formation : undefined),
    awayTeam: sideJson(fixture.away, !isHome ? lineup : undefined, !isHome ? fixture.formation : undefined),
    score: { fullTime: { home: fixture.goalsHome, away: fixture.goalsAway } },
  };
}

const CHELSEA_RECENT: Fixture[] = [
  { id: 801, utcDate: "2026-11-02T14:00:00Z", home: CHELSEA, away: OTHER, goalsHome: 0, goalsAway: 0 },
  { id: 802, utcDate: "2026-11-09T14:00:00Z", home: OTHER, away: CHELSEA, goalsHome: 2, goalsAway: 1 },
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function matchDetail(withOfficial: boolean) {
  return {
    id: 100,
    utcDate: "2026-12-06T15:00:00Z",
    status: "TIMED",
    competition: { code: "PL" },
    homeTeam: withOfficial
      ? {
          ...sideJson(ARSENAL, [KEEPER_A, ...outfieldExcept(11)], "4-2-3-1"),
          coach: { name: "Mikel Arteta" },
          bench: [KEEPER_B, P(11, "Offence")],
        }
      : sideJson(ARSENAL),
    awayTeam: sideJson(CHELSEA),
  };
}

interface Harness {
  calls: { url: string; headers: Record<string, string> }[];
  fetchImpl: typeof fetch;
}

function harness(opts: { withOfficial?: boolean; failTeam?: number; failDetail?: boolean } = {}): Harness {
  const calls: Harness["calls"] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, headers });

    if (/\/v4\/matches\/100$/.test(url)) {
      if (opts.failDetail) return json({ message: "boom" }, 500);
      return json(matchDetail(opts.withOfficial ?? false));
    }
    if (url.endsWith("/v4/teams/1/matches?status=FINISHED&limit=5")) {
      if (opts.failTeam === 1) return json({ message: "boom" }, 500);
      // Unsorted on purpose.
      return json({ matches: [...ARSENAL_RECENT].reverse().map((f) => teamMatchJson(f, 1)) });
    }
    if (url.endsWith("/v4/teams/2/matches?status=FINISHED&limit=5")) {
      if (opts.failTeam === 2) return json({ message: "boom" }, 500);
      // Chelsea's matches carry no lineup data at all.
      return json({ matches: CHELSEA_RECENT.map((f) => teamMatchJson(f, 2)) });
    }
    return json({ message: "unexpected" }, 404);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

test("shows last five results from each team's point of view, oldest form on the left", async () => {
  const h = harness();
  const preview = createPreview({ token: "t", now: () => 0, fetchImpl: h.fetchImpl });
  const res = await preview.getMatchPreview(100);

  assert.equal(res.payload.state, "live");
  const home = res.payload.preview!.home;
  // Newest first: 2-0 W, 1-1 D, 0-2 L, 3-1 W (away), 2-2 D. The 1-0 match is dropped.
  assert.deepEqual(home.recent.map((r) => r.result), ["W", "D", "L", "W", "D"]);
  assert.deepEqual(home.recent.map((r) => r.id), [906, 904, 903, 902, 901]);
  // Form strip is oldest left.
  assert.deepEqual(home.form, ["D", "W", "L", "D", "W"]);
  assert.equal(home.recent[0].home, true);
  assert.equal(home.recent[0].goalsFor, 2);
  assert.equal(home.recent[0].goalsAgainst, 0);
  assert.equal(home.recent[0].opponent.shortName, "Spurs");
  // Away result is from Arsenal's side: Villa 1-3 Arsenal is a win.
  assert.equal(home.recent[3].home, false);
  assert.equal(home.recent[3].goalsFor, 3);
  assert.equal(home.recent[3].goalsAgainst, 1);
});

test("predicts the XI from most frequent starters and keeps a goalkeeper in it", async () => {
  const h = harness();
  const preview = createPreview({ token: "t", now: () => 0, fetchImpl: h.fetchImpl });
  const res = await preview.getMatchPreview(100);
  const lineup = res.payload.preview!.home.lineup;

  assert.equal(lineup.status, "predicted");
  assert.equal(lineup.basedOnMatches, 5);
  assert.equal(lineup.formation, "4-3-3");
  assert.equal(lineup.bench.length, 0);
  assert.equal(lineup.startingXI.length, 11);

  const names = lineup.startingXI.map((p) => p.name);
  // Keeper Twenty and Keeper Twenty-One both start twice; the newer one wins the tie.
  // The eleven outfielders out-start every keeper, so the guard drops the last-ranked
  // outfielder (Outfield 7, four starts, first seen in the second-newest match) for the keeper.
  assert.equal(lineup.startingXI.filter((p) => p.position === "Goalkeeper").length, 1);
  assert.ok(names.includes("Keeper Twenty"));
  assert.ok(!names.includes("Keeper Ten"));
  assert.ok(!names.includes("Keeper Twenty-One"));
  for (let n = 1; n <= 6; n++) assert.ok(names.includes(`Outfield ${n}`), `Outfield ${n} should start`);
  for (let n = 8; n <= 11; n++) assert.ok(names.includes(`Outfield ${n}`), `Outfield ${n} should start`);
  assert.ok(!names.includes("Outfield 7"));
});

test("chelsea without lineup data reports the predicted lineup as unavailable", async () => {
  const h = harness();
  const preview = createPreview({ token: "t", now: () => 0, fetchImpl: h.fetchImpl });
  const res = await preview.getMatchPreview(100);
  const away = res.payload.preview!.away;

  assert.equal(away.lineup.status, "unavailable");
  assert.equal(away.lineup.startingXI.length, 0);
  assert.equal(away.recent.length, 2);
  // Newest first: 2-1 loss (away at Spurs), then 0-0 draw. Oldest form on the left.
  assert.deepEqual(away.recent.map((r) => r.result), ["L", "D"]);
  assert.deepEqual(away.form, ["D", "L"]);
});

test("official lineups replace predicted ones and carry formation, coach and bench", async () => {
  const h = harness({ withOfficial: true });
  const preview = createPreview({ token: "t", now: () => 0, fetchImpl: h.fetchImpl });
  const res = await preview.getMatchPreview(100);
  const home = res.payload.preview!.home.lineup;

  assert.equal(home.status, "official");
  assert.equal(home.formation, "4-2-3-1");
  assert.equal(home.coach, "Mikel Arteta");
  assert.equal(home.startingXI.length, 11);
  assert.equal(home.bench.length, 2);
  assert.equal(home.startingXI[0].name, "Keeper Twenty");
  assert.equal(home.startingXI.length, 11);
});

test("sends the unfold and auth headers on every upstream request", async () => {
  const h = harness();
  const preview = createPreview({ token: " secret-token ", now: () => 0, fetchImpl: h.fetchImpl });
  await preview.getMatchPreview(100);

  assert.ok(h.calls.length >= 3);
  for (const call of h.calls) {
    assert.equal(call.headers["X-Unfold-Lineups"], "true");
    assert.equal(call.headers["X-Auth-Token"], "secret-token");
  }
});

test("caches the preview for a minute and team form for five minutes", async () => {
  const h = harness();
  let clock = 1_000_000;
  const preview = createPreview({ token: "t", now: () => clock, fetchImpl: h.fetchImpl });

  await preview.getMatchPreview(100);
  await preview.getMatchPreview(100);
  const detailCalls = () => h.calls.filter((c) => /\/matches\/100$/.test(c.url)).length;
  const teamCalls = () => h.calls.filter((c) => c.url.includes("/teams/")).length;
  assert.equal(detailCalls(), 1);
  assert.equal(teamCalls(), 2);

  clock += PREVIEW_TTL_MS + 1;
  await preview.getMatchPreview(100);
  assert.equal(detailCalls(), 2);
  // Team form is still fresh.
  assert.equal(teamCalls(), 2);

  clock += RECENT_TTL_MS;
  await preview.getMatchPreview(100);
  assert.equal(teamCalls(), 4);
});

test("a failed team fetch degrades to empty form instead of failing the preview", async () => {
  const h = harness({ failTeam: 1 });
  const preview = createPreview({ token: "t", now: () => 0, fetchImpl: h.fetchImpl });
  const res = await preview.getMatchPreview(100);

  assert.equal(res.payload.state, "live");
  const home = res.payload.preview!.home;
  assert.equal(home.recent.length, 0);
  assert.equal(home.form.length, 0);
  assert.equal(home.lineup.status, "unavailable");
  assert.equal(res.payload.preview!.away.recent.length, 2);
});

test("a failed match fetch with nothing cached reports unavailable", async () => {
  const h = harness({ failDetail: true });
  const preview = createPreview({ token: "t", now: () => 0, fetchImpl: h.fetchImpl });
  const res = await preview.getMatchPreview(100);

  assert.equal(res.payload.state, "unavailable");
  assert.equal(res.payload.preview, null);
});

test("without a token returns demo state and never calls upstream", async () => {
  let calls = 0;
  const preview = createPreview({
    now: () => 0,
    fetchImpl: (async () => {
      calls++;
      return json({});
    }) as typeof fetch,
  });
  const res = await preview.getMatchPreview(100);

  assert.equal(res.payload.state, "demo");
  assert.equal(res.payload.preview, null);
  assert.equal(calls, 0);
});

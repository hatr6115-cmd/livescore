import assert from "node:assert/strict";
import test from "node:test";
import {
  dedupeStreamMatches,
  findMatchingStream,
  isStreamWindowOpen,
  mergeWithLiveFeed,
  sameClub,
} from "../src/client/streamMatch";
import { createStreams, normalizeStreamMatch, normalizeStreamServer } from "../src/server/streams";
import type { MatchItem, StreamMatch } from "../src/shared/types";

test("normalizes RapidAPI stream servers and strips ClearKey suffix", () => {
  const hls = normalizeStreamServer(
    {
      name: "Server 1",
      url: "https://example.com/live/stream.m3u8",
      type: "direct",
    },
    0,
  );
  assert.ok(hls);
  assert.equal(hls.format, "hls");
  assert.equal(hls.playable, true);

  const dash = normalizeStreamServer(
    {
      name: "Server 2",
      url: "https://example.com/live/manifest.mpd|drmScheme=clearkey&drmLicense=abc:def",
      type: "drm",
    },
    1,
  );
  assert.ok(dash);
  assert.equal(dash.format, "dash");
  assert.equal(dash.url, "https://example.com/live/manifest.mpd");
  assert.equal(dash.playable, false);
});

test("normalizes RapidAPI match and prioritizes direct HLS servers", () => {
  const match = normalizeStreamMatch(
    {
      match_time: 1796488500,
      match_status: "live",
      home_team_name: "Manchester United",
      away_team_name: "Coventry City",
      homeTeamScore: "2",
      awayTeamScore: "1",
      league_name: "Premier League",
      servers: [
        { name: "FLV", url: "https://example.com/a.flv", type: "direct" },
        { name: "Ref HLS", url: "https://example.com/b.m3u8", type: "referer" },
        { name: "Direct HLS", url: "https://example.com/c.m3u8", type: "direct" },
      ],
    },
    0,
    Date.UTC(2026, 11, 5, 17, 0),
  );

  assert.ok(match);
  assert.equal(match.status, "live");
  assert.equal(match.home.score, "2");
  assert.equal(match.servers[0].name, "Direct HLS");
  assert.equal(match.servers[1].name, "Ref HLS");
  assert.equal(match.servers[2].name, "FLV");
});

test("uses single RapidAPI call, derives leagues, caches with CDN headers, and backs off on 429", async () => {
  const unconfigured = createStreams();
  const res = await unconfigured.getStreams();
  assert.equal(res.status, 200);
  assert.equal(res.payload.state, "unconfigured");

  let calls = 0;
  let should429 = false;
  let clock = Date.UTC(2026, 11, 5, 17, 0, 0);

  const live = createStreams({
    apiKey: "test-key",
    now: () => clock,
    fetchImpl: async () => {
      calls++;
      if (should429) {
        return new Response("Too Many Requests", {
          status: 429,
          headers: { "x-ratelimit-requests-reset": "3600" },
        });
      }
      return new Response(
        JSON.stringify({
          matches: [
            {
              match_time: 1796488500,
              match_status: "live",
              home_team_name: "Arsenal",
              away_team_name: "Chelsea",
              league_name: "Premier League",
              servers: [{ name: "Server 1", url: "https://example.com/live.m3u8", type: "direct" }],
            },
          ],
        }),
        { status: 200 },
      );
    },
  });

  const first = await live.getStreams();
  assert.equal(first.status, 200);
  assert.equal(first.payload.state, "live");
  assert.equal(first.payload.matches.length, 1);
  assert.equal(first.payload.leagues.length, 1);
  assert.equal(first.payload.leagues[0].live, 1);
  assert.equal(calls, 1); // single RapidAPI call (no separate /leagues call)

  const second = await live.getStreams();
  assert.equal(second.payload.state, "live");
  assert.equal(calls, 1); // cached

  // Past cache TTL + 429 -> serves cached data and applies cooldown
  clock += 25 * 60_000;
  should429 = true;
  const third = await live.getStreams();
  assert.equal(third.status, 200);
  assert.equal(third.payload.state, "cached");
  assert.equal(calls, 2);

  // Subsequent call during 429 cooldown should NOT hit RapidAPI again
  const fourth = await live.getStreams(true);
  assert.equal(fourth.status, 200);
  assert.equal(fourth.payload.state, "cached");
  assert.equal(calls, 2);
});

const SAMPLE_FEED_MATCH = (over: Partial<MatchItem>): MatchItem => ({
  id: 1,
  competition: "CL",
  utcDate: "2026-12-08T20:00:00Z",
  status: "TIMED",
  minute: null,
  matchday: 6,
  stage: "LEAGUE_STAGE",
  group: null,
  venue: null,
  home: { name: "SSC Napoli", shortName: "Napoli", initials: "NAP", crest: null },
  away: { name: "Club Brugge KV", shortName: "Club Brugge", initials: "BRU", crest: null },
  score: { fullTime: { home: null, away: null }, halfTime: null },
  ...over,
});

const SAMPLE_STREAM = (over: Partial<StreamMatch>): StreamMatch => ({
  id: "s1",
  matchTime: "2026-12-08T20:00:00.000Z",
  status: "upcoming",
  leagueName: "UEFA Champions League",
  leagueLogo: null,
  home: { name: "Napoli", logo: null, score: null },
  away: { name: "Club Brugge", logo: null, score: null },
  servers: [
    { name: "Server 1", url: "https://example.com/live.m3u8", type: "direct", format: "hls", playable: true },
  ],
  ...over,
});

test("sameClub distinguishes Manchester United vs Manchester City and translates Vietnamese city prefix", () => {
  const manUtd = { name: "Manchester United FC", shortName: "Man United" };
  const manCity = { name: "Manchester City FC", shortName: "Man City" };

  assert.equal(sameClub("Manchester United", manUtd), true);
  assert.equal(sameClub("Manchester United", manCity), false);
  assert.equal(sameClub("thành phố Manchester", manCity), true);
  assert.equal(sameClub("thành phố Manchester", manUtd), false);
  assert.equal(sameClub("Inter Miami", { name: "FC Internazionale Milano", shortName: "Inter" }), false);
  assert.equal(sameClub("Bayern München", { name: "FC Bayern München", shortName: "Bayern" }), true);
  assert.equal(sameClub("Slavia Prague", { name: "SK Slavia Praha", shortName: "Slavia Praha" }), true);
});

test("prevents pre-kickoff 22:00 streams from showing as live or matching before kickoff window", () => {
  const earlyAfternoonMs = Date.parse("2026-12-08T12:35:00Z"); // 14:35 UTC+2
  const preKickoff10mMs = Date.parse("2026-12-08T19:50:00Z"); // 21:50 UTC+2
  const feedMatch = SAMPLE_FEED_MATCH({ status: "TIMED" });
  const buggyLiveStream = SAMPLE_STREAM({
    status: "live",
    home: { name: "Napoli", logo: null, score: "1" },
    away: { name: "Club Brugge", logo: null, score: "0" },
  });

  const mergedEarly = mergeWithLiveFeed(buggyLiveStream, [feedMatch], earlyAfternoonMs);
  assert.equal(mergedEarly.status, "upcoming");
  assert.equal(mergedEarly.home.score, null);
  assert.equal(isStreamWindowOpen(mergedEarly, earlyAfternoonMs), false);
  assert.equal(findMatchingStream(feedMatch, [mergedEarly], earlyAfternoonMs), null);

  // Within 15m of kickoff, stream unlocks
  assert.equal(isStreamWindowOpen(mergedEarly, preKickoff10mMs), true);
  assert.ok(findMatchingStream(feedMatch, [mergedEarly], preKickoff10mMs));

  // Once Football-Data reports IN_PLAY, status is live and playable
  const liveFeedMatch = SAMPLE_FEED_MATCH({ status: "IN_PLAY", minute: 23, score: { fullTime: { home: 1, away: 0 }, halfTime: null } });
  const inPlayMs = Date.parse("2026-12-08T20:23:00Z");
  const mergedLive = mergeWithLiveFeed(SAMPLE_STREAM({}), [liveFeedMatch], inPlayMs);
  assert.equal(mergedLive.status, "live");
  assert.equal(mergedLive.liveMinute, 23);
  assert.equal(mergedLive.home.score, "1");
  assert.equal(isStreamWindowOpen(mergedLive, inPlayMs), true);
});

test("dedupeStreamMatches merges duplicate entries while keeping best servers and distinct teams", () => {
  const a0 = SAMPLE_STREAM({ id: "dup-0", home: { name: "S.S.C. Napoli", logo: null, score: null }, servers: [] });
  const a3 = SAMPLE_STREAM({ id: "dup-3", home: { name: "Napoli", logo: null, score: null } });
  const manUtd = SAMPLE_STREAM({
    id: "utd",
    home: { name: "Manchester United", logo: null, score: null },
    away: { name: "RB Leipzig", logo: null, score: null },
  });
  const manCity = SAMPLE_STREAM({
    id: "city",
    home: { name: "FC Barcelona", logo: null, score: null },
    away: { name: "thành phố Manchester", logo: null, score: null },
  });

  const deduped = dedupeStreamMatches([a0, a3, manUtd, manCity]);
  assert.equal(deduped.length, 3);
  assert.equal(deduped[0].id, "dup-3");
});

import assert from "node:assert/strict";
import test from "node:test";
import { createStreams, normalizeStreamMatch, normalizeStreamServer } from "../src/server/streams";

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
  );

  assert.ok(match);
  assert.equal(match.status, "live");
  assert.equal(match.home.score, "2");
  assert.equal(match.servers[0].name, "Direct HLS");
  assert.equal(match.servers[1].name, "Ref HLS");
  assert.equal(match.servers[2].name, "FLV");
});

test("returns unconfigured without API key and caches when key is provided", async () => {
  const unconfigured = createStreams();
  const res = await unconfigured.getStreams();
  assert.equal(res.status, 200);
  assert.equal(res.payload.state, "unconfigured");

  let calls = 0;
  const live = createStreams({
    apiKey: "test-key",
    now: () => Date.UTC(2026, 11, 3, 15, 0, 0),
    fetchImpl: async (url) => {
      calls++;
      if (String(url).includes("/leagues")) {
        return new Response(
          JSON.stringify({
            leagues: [{ name: "Premier League", logo: null, matches: 10, live: 1, upcoming: 9 }],
          }),
          { status: 200 },
        );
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
  assert.equal(calls, 2); // matches + leagues

  const second = await live.getStreams();
  assert.equal(second.payload.state, "live");
  assert.equal(calls, 2); // cached
});

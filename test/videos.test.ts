import assert from "node:assert/strict";
import test from "node:test";
import { createVideosFeed, parseYoutubeRss } from "../src/server/videos";

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry>
    <yt:videoId>abc123XYZ</yt:videoId>
    <title>Arsenal vs Chelsea &amp; Highlights</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc123XYZ"/>
    <published>2026-12-02T20:15:00+00:00</published>
  </entry>
  <entry>
    <yt:videoId>short999</yt:videoId>
    <title>Quick Short</title>
    <link rel="alternate" href="https://www.youtube.com/shorts/short999"/>
    <published>2026-12-03T10:00:00+00:00</published>
  </entry>
</feed>`;

test("parses YouTube Atom RSS entries and excludes Shorts", () => {
  const items = parseYoutubeRss(SAMPLE_RSS, "Arsenal", "Premier League");
  assert.equal(items.length, 1);
  assert.equal(items[0].id, "abc123XYZ");
  assert.equal(items[0].title, "Arsenal vs Chelsea & Highlights");
  assert.equal(items[0].published, "2026-12-02");
});

test("falls back to curated videos if all RSS feeds fail", async () => {
  const feed = createVideosFeed({
    fetchImpl: async () => new Response("error", { status: 500 }),
    channels: [{ channelId: "UC1", channel: "Test", competition: "Premier League" }],
  });

  const res = await feed.getVideos();
  assert.equal(res.status, 200);
  assert.equal(res.payload.state, "fallback");
  assert.ok(res.payload.videos.length > 0);
});

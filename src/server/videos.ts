import { VIDEOS, type VideoItem, type VideosPayload } from "../shared/videos";

export interface VideoChannelFeed {
  channelId: string;
  channel: string;
  competition: string;
}

export const OFFICIAL_CHANNELS: VideoChannelFeed[] = [
  {
    channelId: "UCpryVRk_VDudG8SHXgWcG0w",
    channel: "Arsenal",
    competition: "Premier League",
  },
  {
    channelId: "UCyGa1YEx9ST66rYrJTGIKOw",
    channel: "UEFA",
    competition: "Champions League",
  },
  {
    channelId: "UCTv-XvfzLX3i4IGWAm4sbmA",
    channel: "LALIGA EA SPORTS",
    competition: "LaLiga",
  },
  {
    channelId: "UCBJeMCIeLQos7wacox4hmLQ",
    channel: "Serie A",
    competition: "Serie A",
  },
];

export const VIDEOS_CACHE_TTL_MS = 10 * 60_000;

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function extractTag(block: string, tag: string): string | null {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  return match ? decodeXmlEntities(match[1].trim()) : null;
}

export function parseYoutubeRss(
  xml: string,
  channel: string,
  competition: string,
  limit = 6,
): VideoItem[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  const videos: VideoItem[] = [];

  for (const entry of entries) {
    const id = extractTag(entry, "yt:videoId");
    const title = extractTag(entry, "title");
    const publishedRaw = extractTag(entry, "published");
    if (!id || !title || !publishedRaw) continue;

    // Skip vertical Shorts links so embedded 16:9 highlights stay clean
    if (entry.includes("/shorts/")) continue;

    const published = publishedRaw.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(published)) continue;

    videos.push({
      id,
      title,
      channel,
      competition,
      published,
      category: "highlights",
    });

    if (videos.length >= limit) break;
  }

  return videos;
}

export interface VideosDependencies {
  now?: () => number;
  fetchImpl?: typeof fetch;
  channels?: VideoChannelFeed[];
}

export function createVideosFeed(deps: VideosDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const channels = deps.channels ?? OFFICIAL_CHANNELS;

  let cache: { videos: VideoItem[]; fetchedAt: number } | null = null;
  let inFlight: Promise<{ videos: VideoItem[]; fetchedAt: number }> | null = null;

  async function fetchAll(): Promise<{ videos: VideoItem[]; fetchedAt: number }> {
    const results = await Promise.allSettled(
      channels.map(async (ch) => {
        const res = await fetchImpl(
          `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(ch.channelId)}`,
          {
            headers: { Accept: "application/atom+xml, application/xml, text/xml" },
            signal: AbortSignal.timeout(8_000),
          },
        );
        if (!res.ok) throw new Error(`YouTube RSS HTTP ${res.status}`);
        return parseYoutubeRss(await res.text(), ch.channel, ch.competition);
      }),
    );

    const collected: VideoItem[] = [];
    for (const r of results) {
      if (r.status === "fulfilled") {
        collected.push(...r.value);
      }
    }

    if (collected.length === 0) {
      throw new Error("No official YouTube RSS items returned");
    }

    const deduped = Array.from(new Map(collected.map((v) => [v.id, v])).values());
    deduped.sort((a, b) => b.published.localeCompare(a.published));

    const entry = { videos: deduped.slice(0, 24), fetchedAt: now() };
    cache = entry;
    return entry;
  }

  async function getVideos(
    forceFresh = false,
  ): Promise<{ payload: VideosPayload; status: 200; cacheControl: string }> {
    const currentMs = now();
    const maxAge = forceFresh ? 10_000 : VIDEOS_CACHE_TTL_MS;

    if (cache && currentMs - cache.fetchedAt < maxAge) {
      return {
        payload: {
          state: "live",
          videos: cache.videos,
          fetchedAt: new Date(cache.fetchedAt).toISOString(),
        },
        status: 200,
        cacheControl: "no-store",
      };
    }

    try {
      const entry = await (inFlight ??= fetchAll().finally(() => {
        inFlight = null;
      }));
      return {
        payload: {
          state: "live",
          videos: entry.videos,
          fetchedAt: new Date(entry.fetchedAt).toISOString(),
        },
        status: 200,
        cacheControl: "no-store",
      };
    } catch {
      if (cache) {
        return {
          payload: {
            state: "live",
            videos: cache.videos,
            fetchedAt: new Date(cache.fetchedAt).toISOString(),
          },
          status: 200,
          cacheControl: "no-store",
        };
      }
      return {
        payload: {
          state: "fallback",
          videos: VIDEOS,
          fetchedAt: null,
        },
        status: 200,
        cacheControl: "no-store",
      };
    }
  }

  return { getVideos };
}

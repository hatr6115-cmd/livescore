export interface VideoItem {
  id: string;
  title: string;
  channel: string;
  competition: string;
  duration?: string;
  published: string;
  category: "highlights";
}

export interface VideosPayload {
  state: "live" | "fallback";
  videos: VideoItem[];
  fetchedAt: string | null;
}

export const VIDEOS: VideoItem[] = [
  {
    id: "lhQX4Eupap8",
    title: "EXTENDED HIGHLIGHTS | Champions earn valuable point | Arsenal vs Manchester City (2-2) l PL",
    channel: "Arsenal",
    competition: "Premier League",
    duration: "10:00",
    published: "2026-11-30",
    category: "highlights",
  },
  {
    id: "6ZMH7vx8u4A",
    title: "Champions League Priceless Moments From Matchday 5",
    channel: "UEFA",
    competition: "Champions League",
    duration: "7:41",
    published: "2026-11-29",
    category: "highlights",
  },
  {
    id: "OcbtTtASE74",
    title: "EVERY Neymar Champions League Goal 🇧🇷",
    channel: "UEFA",
    competition: "Champions League",
    duration: "12:57",
    published: "2026-11-30",
    category: "highlights",
  },
  {
    id: "AEYXlIDVyRw",
    title: "TODOS LOS GOLES de la JORNADA 14 | LALIGA EA SPORTS 2026/27",
    channel: "LALIGA EA SPORTS",
    competition: "LaLiga",
    duration: "12:22",
    published: "2026-12-01",
    category: "highlights",
  },
  {
    id: "LX_HpCpca-8",
    title: "COMO-JUVENTUS 3-0 | EXTENDED HIGHLIGHTS | SERIE A 2026/27",
    channel: "Serie A",
    competition: "Serie A",
    duration: "20:03",
    published: "2026-12-01",
    category: "highlights",
  },
];

export const LIVE_STREAMS_URL = "https://www.plus.fifa.com/en/live";

export const watchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;

export const embedUrl = (id: string): string =>
  `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;

export const thumbnailUrl = (id: string): string =>
  `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { StreamMatch, StreamsPayload } from "../../shared/types";
import {
  embedUrl,
  thumbnailUrl,
  type VideoItem,
  VIDEOS,
  watchUrl,
} from "../../shared/videos";
import { fetchStreams, fetchVideos } from "../api";
import { useFeed } from "../App";
import { Modal, SkeletonList, useDocumentTitle } from "../components";
import { formatPublished, formatTime } from "../format";
import { dedupeStreamMatches, isStreamWindowOpen, mergeWithLiveFeed } from "../streamMatch";
import { StreamPlayerModal } from "../StreamPlayer";

type WatchTab = "streams" | "highlights";

function LeagueLogo({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) return null;

  return (
    <img
      className="stream-card__league-logo"
      src={src}
      alt=""
      width={16}
      height={16}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function TeamBadge({ name, logo }: { name: string; logo: string | null }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logo]);

  if (logo && !failed) {
    return (
      <img
        className="crest"
        src={logo}
        alt=""
        width={24}
        height={24}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <span className="crest crest--fallback" aria-hidden="true">
      {initials || "?"}
    </span>
  );
}

function StreamCard({
  match,
  nowMs,
  onWatch,
}: {
  match: StreamMatch;
  nowMs: number;
  onWatch: (match: StreamMatch) => void;
}) {
  const live = match.status === "live";
  const finished = match.status === "finished";
  const watchable = isStreamWindowOpen(match, nowMs);
  const hasScore =
    (live || finished) && match.home.score !== null && match.away.score !== null;

  return (
    <button
      type="button"
      className={`stream-card${live ? " stream-card--live" : ""}`}
      onClick={() => onWatch(match)}
    >
      <div className="stream-card__head">
        <span className="stream-card__league">
          <LeagueLogo src={match.leagueLogo} />
          <span>{match.leagueName}</span>
        </span>
        {live ? (
          <span className="tag tag--live">
            {match.liveMinute ? `Live · ${match.liveMinute}'` : "Live"}
          </span>
        ) : finished ? (
          <span className="tag">FT</span>
        ) : (
          <span className="tag">
            {formatTime(match.matchTime)}
          </span>
        )}
      </div>

      <div className="stream-card__teams">
        <div className="stream-card__team">
          <TeamBadge name={match.home.name} logo={match.home.logo} />
          <span className="stream-card__team-name">{match.home.name}</span>
          {hasScore && <span className="stream-card__score">{match.home.score}</span>}
        </div>
        <div className="stream-card__team">
          <TeamBadge name={match.away.name} logo={match.away.logo} />
          <span className="stream-card__team-name">{match.away.name}</span>
          {hasScore && <span className="stream-card__score">{match.away.score}</span>}
        </div>
      </div>

      <div className="stream-card__foot">
        <span className="muted">
          {watchable
            ? live
              ? "Streaming now"
              : "Kickoff soon"
            : finished
              ? "Match ended"
              : "Opens 15m before kickoff"}
        </span>
        <span className="stream-card__cta">
          {watchable ? "▶ Watch" : "Schedule"}
        </span>
      </div>
    </button>
  );
}

function VideoCard({
  video,
  onOpen,
}: {
  video: VideoItem;
  onOpen: (video: VideoItem) => void;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);

  return (
    <button
      type="button"
      className="video-card"
      onClick={() => onOpen(video)}
      aria-label={`Play ${video.title} (${video.channel})`}
    >
      <span className="video-card__thumb">
        {thumbFailed ? (
          <span className="video-card__placeholder" aria-hidden="true" />
        ) : (
          <img
            src={thumbnailUrl(video.id)}
            alt=""
            loading="lazy"
            onError={() => setThumbFailed(true)}
          />
        )}
        <span className="video-card__play" aria-hidden="true" />
        {video.duration && <span className="video-card__duration">{video.duration}</span>}
      </span>
      <span className="video-card__body">
        <span className="video-card__title">{video.title}</span>
        <span className="video-card__meta">
          {video.channel} · {video.competition}
        </span>
        <span className="video-card__meta">{formatPublished(video.published)}</span>
      </span>
    </button>
  );
}

export function WatchPage() {
  useDocumentTitle("Eddysports — Watch");
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<WatchTab>(() =>
    searchParams.get("tab") === "highlights" ? "highlights" : "streams",
  );

  const { payload: feedPayload, reload: reloadFeed } = useFeed();

  // Live streams state
  const [streamsPayload, setStreamsPayload] = useState<StreamsPayload | null>(null);
  const [streamsLoading, setStreamsLoading] = useState(true);
  const [streamLeague, setStreamLeague] = useState("ALL");
  const [streamQuery, setStreamQuery] = useState("");
  const [liveOnly, setLiveOnly] = useState(false);
  const [streamsTick, setStreamsTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeStreamId, setActiveStreamId] = useState<string | null>(() =>
    searchParams.get("stream"),
  );
  const forceStreamsRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const openStream = useCallback(
    (streamId: string | null) => {
      setActiveStreamId(streamId);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (streamId) next.set("stream", streamId);
          else next.delete("stream");
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Highlights state
  const [compFilter, setCompFilter] = useState("ALL");
  const [videos, setVideos] = useState<VideoItem[]>(VIDEOS);
  const [videosLoading, setVideosLoading] = useState(true);
  const [videosTick, setVideosTick] = useState(0);
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);

  const reloadStreams = useCallback(
    (fresh = true) => {
      if (fresh) {
        forceStreamsRef.current = true;
        reloadFeed(true);
      }
      setStreamsTick((t) => t + 1);
    },
    [reloadFeed],
  );

  const reloadVideos = useCallback(() => {
    setVideosTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const fresh = forceStreamsRef.current;
    forceStreamsRef.current = false;
    setStreamsLoading(true);
    fetchStreams(controller.signal, fresh)
      .then((res) => {
        if (!controller.signal.aborted) setStreamsPayload(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setStreamsLoading(false);
      });
    return () => controller.abort();
  }, [streamsTick]);

  useEffect(() => {
    const controller = new AbortController();
    setVideosLoading(true);
    fetchVideos(controller.signal, videosTick > 0)
      .then((res) => {
        if (!controller.signal.aborted) setVideos(res.videos);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setVideosLoading(false);
      });
    return () => controller.abort();
  }, [videosTick]);

  // Merge live Football-Data.org / ESPN scores onto matching stream cards and remove duplicates
  const streamMatches = useMemo(() => {
    const raw = streamsPayload?.matches ?? [];
    const feedMatches = feedPayload?.matches ?? [];
    const merged = raw.map((s) => mergeWithLiveFeed(s, feedMatches, nowMs));
    return dedupeStreamMatches(merged).sort((a, b) => {
      if (a.status === "live" && b.status !== "live") return -1;
      if (a.status !== "live" && b.status === "live") return 1;
      return Date.parse(a.matchTime) - Date.parse(b.matchTime);
    });
  }, [streamsPayload, feedPayload, nowMs]);

  const activeStream = useMemo(
    () => (activeStreamId ? streamMatches.find((m) => m.id === activeStreamId) ?? null : null),
    [streamMatches, activeStreamId],
  );

  const liveStreamCount = useMemo(
    () => streamMatches.filter((m) => m.status === "live").length,
    [streamMatches],
  );

  const streamLeagues = useMemo(
    () => Array.from(new Set(streamMatches.map((m) => m.leagueName))),
    [streamMatches],
  );

  const visibleStreams = useMemo(() => {
    const q = streamQuery.trim().toLowerCase();
    return streamMatches.filter((m) => {
      if (liveOnly && m.status !== "live") return false;
      if (streamLeague !== "ALL" && m.leagueName !== streamLeague) return false;
      if (!q) return true;
      return (
        m.home.name.toLowerCase().includes(q) ||
        m.away.name.toLowerCase().includes(q) ||
        m.leagueName.toLowerCase().includes(q)
      );
    });
  }, [streamMatches, liveOnly, streamLeague, streamQuery]);

  const visibleLiveStreams = useMemo(
    () => visibleStreams.filter((m) => m.status === "live"),
    [visibleStreams],
  );
  const visibleUpcomingStreams = useMemo(
    () => visibleStreams.filter((m) => m.status !== "live"),
    [visibleStreams],
  );

  const videoCompetitions = useMemo(
    () => Array.from(new Set(videos.map((v) => v.competition))),
    [videos],
  );

  const visibleVideos = useMemo(
    () => videos.filter((v) => compFilter === "ALL" || v.competition === compFilter),
    [videos, compFilter],
  );

  return (
    <div className="container page">
      <header className="page-hero page-hero--center">
        <h1>Live & Highlights</h1>
        <p className="lede">
          Live football match streams and official highlights from league and club channels.
        </p>
      </header>

      <div className="tabs" role="group" aria-label="Watch sections">
        <button
          type="button"
          className={`tab${tab === "streams" ? " is-active" : ""}`}
          aria-pressed={tab === "streams"}
          onClick={() => setTab("streams")}
        >
          Live streams
          <span className="tab__count">{liveStreamCount}</span>
        </button>
        <button
          type="button"
          className={`tab${tab === "highlights" ? " is-active" : ""}`}
          aria-pressed={tab === "highlights"}
          onClick={() => setTab("highlights")}
        >
          Highlights
          <span className="tab__count">{videos.length}</span>
        </button>
      </div>

      {tab === "streams" ? (
        <>
          <div className="controls">
            <div className="toolbar">
              <div className="search-box">
                <label className="sr-only" htmlFor="stream-search">
                  Search live stream match or league
                </label>
                <input
                  id="stream-search"
                  type="search"
                  className="search-input"
                  placeholder="Search team or league…"
                  value={streamQuery}
                  onChange={(e) => setStreamQuery(e.target.value)}
                />
                {streamQuery && (
                  <button
                    type="button"
                    className="search-clear"
                    aria-label="Clear search"
                    onClick={() => setStreamQuery("")}
                  >
                    ×
                  </button>
                )}
              </div>
              <button
                type="button"
                className={`chip${liveOnly ? " is-active" : ""}`}
                aria-pressed={liveOnly}
                onClick={() => setLiveOnly((v) => !v)}
              >
                Live now ({liveStreamCount})
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => reloadStreams(true)}
                disabled={streamsLoading}
              >
                {streamsLoading ? "Syncing…" : "Refresh"}
              </button>
            </div>

            {streamLeagues.length > 0 && (
              <div className="chips" role="group" aria-label="Filter streams by league">
                <button
                  type="button"
                  className={`chip${streamLeague === "ALL" ? " is-active" : ""}`}
                  aria-pressed={streamLeague === "ALL"}
                  onClick={() => setStreamLeague("ALL")}
                >
                  All leagues
                </button>
                {streamLeagues.map((league) => (
                  <button
                    key={league}
                    type="button"
                    className={`chip${streamLeague === league ? " is-active" : ""}`}
                    aria-pressed={streamLeague === league}
                    onClick={() => setStreamLeague(league)}
                  >
                    {league}
                  </button>
                ))}
              </div>
            )}
          </div>

          {streamsPayload?.state === "unavailable" || streamsPayload?.state === "unconfigured" ? (
            <div className="empty">
              <h3>No live matches right now</h3>
              <p>
                Live match streams will appear here automatically as soon as games kick off. Check
                Highlights in the meantime.
              </p>
              <div className="empty__actions">
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => setTab("highlights")}
                >
                  Watch Highlights
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => reloadStreams(true)}
                  disabled={streamsLoading}
                >
                  {streamsLoading ? "Checking…" : "Refresh"}
                </button>
              </div>
            </div>
          ) : streamsLoading && streamMatches.length === 0 ? (
            <SkeletonList rows={6} />
          ) : visibleStreams.length === 0 ? (
            <div className="empty">
              <h3>
                {liveOnly || streamMatches.length === 0
                  ? "No live matches right now"
                  : "No matching streams"}
              </h3>
              <p>
                {liveOnly || streamMatches.length === 0
                  ? "Live match streams will appear here automatically when games are in play."
                  : "Try clearing the league filter or search box."}
              </p>
              {(streamLeague !== "ALL" || streamQuery !== "" || liveOnly) && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => {
                    setStreamLeague("ALL");
                    setStreamQuery("");
                    setLiveOnly(false);
                  }}
                >
                  {liveOnly ? "Show all scheduled" : "Reset filters"}
                </button>
              )}
            </div>
          ) : (
            <>
              {visibleLiveStreams.length === 0 && !liveOnly && (
                <div className="empty empty--compact">
                  <h3>No live matches right now</h3>
                  <p>
                    Today&rsquo;s upcoming fixtures are listed below. Streams unlock 15 minutes
                    before each match kicks off.
                  </p>
                </div>
              )}

              {visibleLiveStreams.length > 0 && (
                <>
                  <h2 className="section-title">Live now</h2>
                  <div className="stream-grid">
                    {visibleLiveStreams.map((match) => (
                      <StreamCard
                        key={match.id}
                        match={match}
                        nowMs={nowMs}
                        onWatch={(m) => openStream(m.id)}
                      />
                    ))}
                  </div>
                </>
              )}

              {visibleUpcomingStreams.length > 0 && (
                <>
                  <h2 className="section-title">Upcoming today</h2>
                  <div className="stream-grid">
                    {visibleUpcomingStreams.map((match) => (
                      <StreamCard
                        key={match.id}
                        match={match}
                        nowMs={nowMs}
                        onWatch={(m) => openStream(m.id)}
                      />
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <div className="controls">
            <div className="toolbar">
              <div className="chips" role="group" aria-label="Filter highlights by competition">
                <button
                  type="button"
                  className={`chip${compFilter === "ALL" ? " is-active" : ""}`}
                  aria-pressed={compFilter === "ALL"}
                  onClick={() => setCompFilter("ALL")}
                >
                  All channels
                </button>
                {videoCompetitions.map((comp) => (
                  <button
                    key={comp}
                    type="button"
                    className={`chip${compFilter === comp ? " is-active" : ""}`}
                    aria-pressed={compFilter === comp}
                    onClick={() => setCompFilter(comp)}
                  >
                    {comp}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={reloadVideos}
                disabled={videosLoading}
              >
                {videosLoading ? "Syncing…" : "Refresh"}
              </button>
            </div>
          </div>

          {videosLoading && videos.length === 0 ? (
            <SkeletonList rows={4} />
          ) : (
            <ul className="video-grid">
              {visibleVideos.map((video) => (
                <li key={video.id}>
                  <VideoCard video={video} onOpen={setActiveVideo} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {activeStream && (
        <StreamPlayerModal
          match={activeStream}
          onClose={() => openStream(null)}
        />
      )}

      {activeVideo && (
        <Modal title={activeVideo.title} onClose={() => setActiveVideo(null)} wide>
          <div className="player">
            <iframe
              src={embedUrl(activeVideo.id)}
              title={activeVideo.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
          <div className="player__meta">
            <p>
              {activeVideo.channel} · {activeVideo.competition} ·{" "}
              {formatPublished(activeVideo.published)}
            </p>
            <a
              className="btn btn--ghost btn--sm"
              href={watchUrl(activeVideo.id)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Watch on YouTube
            </a>
          </div>
        </Modal>
      )}
    </div>
  );
}

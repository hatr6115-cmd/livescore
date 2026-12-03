import { useMemo, useState } from "react";
import {
  embedUrl,
  LIVE_STREAMS_URL,
  thumbnailUrl,
  type VideoItem,
  VIDEOS,
  watchUrl,
} from "../../shared/videos";
import { Modal, useDocumentTitle } from "../components";
import { formatPublished } from "../format";

type VideoFilter = "all" | "highlights" | "live";

const VIDEO_FILTERS: Array<{ id: VideoFilter; label: string }> = [
  { id: "all", label: "All videos" },
  { id: "highlights", label: "Highlights" },
  { id: "live", label: "Live streams" },
];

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
        <span className="video-card__duration">{video.duration}</span>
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
  const [filter, setFilter] = useState<VideoFilter>("all");
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);

  const visibleVideos = useMemo(
    () =>
      filter === "live"
        ? []
        : VIDEOS.filter((video) => filter === "all" || video.category === filter),
    [filter],
  );

  return (
    <div className="container page">
      <header className="page-hero">
        <p className="eyebrow">Official uploads only</p>
        <h1>Watch</h1>
        <p className="lede">
          Highlights and clips from the official league and club channels, embedded with
          YouTube’s privacy-enhanced player.
        </p>
      </header>

      <div className="chips" role="group" aria-label="Filter videos">
        {VIDEO_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`chip${filter === item.id ? " is-active" : ""}`}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {filter === "live" ? (
        <div className="empty">
          <h2>No verified live embeds right now</h2>
          <p>
            Eddysports only lists streams it has confirmed are free and allowed to be embedded.
            None qualify at the moment.
          </p>
          <a
            className="btn"
            href={LIVE_STREAMS_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Browse FIFA+ live streams
          </a>
        </div>
      ) : (
        <ul className="video-grid">
          {visibleVideos.map((video) => (
            <li key={video.id}>
              <VideoCard video={video} onOpen={setActiveVideo} />
            </li>
          ))}
        </ul>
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
              className="btn btn--ghost"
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

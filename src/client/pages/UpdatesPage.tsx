import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { isFinished, isLive, type MatchItem } from "../../shared/types";
import { COMPETITION_BY_CODE } from "../../shared/competitions";
import { thumbnailUrl, type VideoItem, VIDEOS } from "../../shared/videos";
import { fetchVideos } from "../api";
import { useFeed } from "../App";
import { SkeletonList, useDocumentTitle } from "../components";
import { formatPublished, formatTime, scoreText, statusLabel } from "../format";

const RESULTS_LIMIT = 10;
const HIGHLIGHTS_LIMIT = 6;

function UpdateMatch({ match }: { match: MatchItem }) {
  const live = isLive(match.status);
  const finished = isFinished(match.status);
  const comp = COMPETITION_BY_CODE[match.competition];
  const scored = match.score.fullTime.home !== null && match.score.fullTime.away !== null;

  return (
    <li>
      <Link to={`/?match=${match.id}`} className={`update-match${live ? " update-match--live" : ""}`}>
        <span className="update-match__meta">
          <span className="update-match__comp">{comp?.shortName ?? match.competition}</span>
          <span className={live ? "live-text" : "muted"}>
            {live ? statusLabel(match) : finished ? "Full time" : formatTime(match.utcDate)}
          </span>
        </span>
        <span className="update-match__teams">
          <span>{match.home.name}</span>
          <span>{match.away.name}</span>
        </span>
        <span className="update-match__score">{scored ? scoreText(match) : "v"}</span>
      </Link>
    </li>
  );
}

export function UpdatesPage() {
  useDocumentTitle("Eddysports — Updates");
  const { payload, loading } = useFeed();
  const [highlights, setHighlights] = useState<VideoItem[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchVideos(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setHighlights(next.videos);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHighlights(VIDEOS);
      });
    return () => controller.abort();
  }, []);

  const matches = payload?.matches ?? [];

  const liveMatches = useMemo(
    () => matches.filter((m) => isLive(m.status)),
    [matches],
  );

  const results = useMemo(
    () =>
      matches
        .filter((m) => isFinished(m.status))
        .sort((a, b) => Date.parse(b.utcDate) - Date.parse(a.utcDate))
        .slice(0, RESULTS_LIMIT),
    [matches],
  );

  const highlightList = (highlights ?? []).slice(0, HIGHLIGHTS_LIMIT);

  return (
    <div className="container page">
      <header className="page-hero">
        <p className="eyebrow">Live and recent</p>
        <h1>Updates</h1>
        <p className="lede">
          What is live now, the latest full-time results and the newest highlights.
        </p>
      </header>

      <section className="updates-section" aria-labelledby="updates-live">
        <div className="updates-section__head">
          <h2 id="updates-live">Live now</h2>
          <span className="muted">{liveMatches.length} in play</span>
        </div>
        {loading && !payload ? (
          <SkeletonList rows={3} />
        ) : liveMatches.length === 0 ? (
          <p className="muted updates-empty">No matches in play right now.</p>
        ) : (
          <ul className="update-list">
            {liveMatches.map((match) => (
              <UpdateMatch key={match.id} match={match} />
            ))}
          </ul>
        )}
      </section>

      <section className="updates-section" aria-labelledby="updates-results">
        <div className="updates-section__head">
          <h2 id="updates-results">Latest results</h2>
          <Link className="muted" to="/">
            All scores
          </Link>
        </div>
        {loading && !payload ? (
          <SkeletonList rows={4} />
        ) : results.length === 0 ? (
          <p className="muted updates-empty">No recent full-time results in this window.</p>
        ) : (
          <ul className="update-list">
            {results.map((match) => (
              <UpdateMatch key={match.id} match={match} />
            ))}
          </ul>
        )}
      </section>

      <section className="updates-section" aria-labelledby="updates-highlights">
        <div className="updates-section__head">
          <h2 id="updates-highlights">Highlights</h2>
          <Link className="muted" to="/watch?tab=highlights">
            All highlights
          </Link>
        </div>
        {highlights === null ? (
          <SkeletonList rows={3} />
        ) : (
          <ul className="video-grid">
            {highlightList.map((video) => (
              <li key={video.id}>
                <Link
                  className="video-card"
                  to="/watch?tab=highlights"
                  aria-label={`Highlights: ${video.title} (${video.channel})`}
                >
                  <span className="video-card__thumb">
                    <img src={thumbnailUrl(video.id)} alt="" loading="lazy" />
                    <span className="video-card__play" aria-hidden="true" />
                    {video.duration && (
                      <span className="video-card__duration">{video.duration}</span>
                    )}
                  </span>
                  <span className="video-card__body">
                    <span className="video-card__title">{video.title}</span>
                    <span className="video-card__meta">
                      {video.channel} · {video.competition}
                    </span>
                    <span className="video-card__meta">{formatPublished(video.published)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

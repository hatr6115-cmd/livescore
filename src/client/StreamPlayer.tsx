import { useEffect, useMemo, useRef, useState } from "react";
import type { StreamMatch, StreamServer } from "../shared/types";
import { Modal } from "./components";
import { formatDateTime } from "./format";

export function StreamPlayerModal({
  match,
  onClose,
}: {
  match: StreamMatch;
  onClose: () => void;
}) {
  const servers = match.servers;
  const [serverIdx, setServerIdx] = useState(0);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [buffering, setBuffering] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const activeServer: StreamServer | null = useMemo(
    () => servers[serverIdx] ?? null,
    [servers, serverIdx],
  );

  useEffect(() => {
    setServerIdx(0);
    setPlayerError(null);
  }, [match.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeServer) return;

    setPlayerError(null);

    if (!activeServer.playable) {
      setBuffering(false);
      setPlayerError(
        `${activeServer.name} uses ${activeServer.format.toUpperCase()} format, which cannot play directly in this player. Switch to an HLS server or open the link externally.`,
      );
      return;
    }

    setBuffering(true);
    let hls: import("hls.js").default | null = null;
    let cancelled = false;

    const handlePlaying = () => {
      if (!cancelled) setBuffering(false);
    };

    video.addEventListener("playing", handlePlaying);

    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = activeServer.url;
      video.play().catch(() => {
        if (!cancelled) setBuffering(false);
      });
    } else {
      import("hls.js")
        .then(({ default: Hls }) => {
          if (cancelled) return;
          if (!Hls.isSupported()) {
            setBuffering(false);
            setPlayerError("Your browser does not support HLS live playback.");
            return;
          }
          hls = new Hls({
            enableWorker: true,
            lowLatencyMode: true,
          });
          hls.loadSource(activeServer.url);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (!cancelled) {
              video.play().catch(() => {
                if (!cancelled) setBuffering(false);
              });
            }
          });
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && !cancelled) {
              setBuffering(false);
              setPlayerError(
                "This stream server blocked embedded playback or timed out. Try another server below.",
              );
              hls?.destroy();
            }
          });
        })
        .catch(() => {
          if (!cancelled) {
            setBuffering(false);
            setPlayerError("Failed to initialize video player.");
          }
        });
    }

    return () => {
      cancelled = true;
      video.removeEventListener("playing", handlePlaying);
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [activeServer]);

  const nextHlsIndex = servers.findIndex(
    (s, idx) => idx > serverIdx && s.playable,
  );

  const scoreLine =
    match.status !== "upcoming" && match.home.score !== null && match.away.score !== null
      ? `${match.home.score} – ${match.away.score}`
      : "vs";

  return (
    <Modal
      title={`${match.home.name} ${scoreLine} ${match.away.name}`}
      onClose={onClose}
      wide
    >
      <div className="stream-modal">
        <div className="stream-modal__meta">
          <span className="muted">{match.leagueName}</span>
          {match.status === "live" ? (
            <span className="tag tag--live">Live</span>
          ) : (
            <span className="tag">{formatDateTime(match.matchTime)}</span>
          )}
        </div>

        {servers.length === 0 ? (
          <div className="empty">
            <h3>Stream links not live yet</h3>
            <p>
              Servers usually appear close to kickoff ({formatDateTime(match.matchTime)}).
            </p>
          </div>
        ) : (
          <>
            <div className="player stream-player">
              <video
                ref={videoRef}
                controls
                playsInline
                autoPlay
                preload="auto"
                className="stream-video"
              />
              {buffering && !playerError && (
                <div className="stream-overlay">Connecting to {activeServer?.name}…</div>
              )}
              {playerError && (
                <div className="stream-overlay stream-overlay--error">
                  <p>{playerError}</p>
                  <div className="stream-overlay__actions">
                    {nextHlsIndex !== -1 && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => setServerIdx(nextHlsIndex)}
                      >
                        Try {servers[nextHlsIndex].name}
                      </button>
                    )}
                    {activeServer && (
                      <a
                        className="btn btn--ghost btn--sm"
                        href={activeServer.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open stream link
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="server-bar">
              <span className="muted server-bar__label">Servers</span>
              <div className="server-list" role="group" aria-label="Choose stream server">
                {servers.map((srv, idx) => (
                  <button
                    key={`${srv.name}-${idx}`}
                    type="button"
                    className={`chip server-btn${idx === serverIdx ? " is-active" : ""}`}
                    aria-pressed={idx === serverIdx}
                    onClick={() => setServerIdx(idx)}
                  >
                    {srv.name}
                    <span className="server-btn__fmt">{srv.format.toUpperCase()}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

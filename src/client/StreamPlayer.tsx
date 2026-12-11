import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { StreamMatch } from "../shared/types";
import { Modal } from "./components";
import { formatDateTime } from "./format";
import { MatchChat } from "./MatchChat";
import { useViewerCount } from "./viewerPresence";
import {
  attachPlayback,
  detachPlayback,
  getPlaybackHost,
  getPlaybackState,
  retryPlayback,
  startPlayback,
  stopPlayback,
  togglePlaybackPip,
  unmutePlayback,
  usePlaybackState,
} from "./playbackSession";
import { isStreamWindowOpen } from "./streamMatch";

export function StreamPlayerModal({
  match,
  onClose,
}: {
  match: StreamMatch;
  onClose: () => void;
}) {
  const playback = usePlaybackState();
  const slotRef = useRef<HTMLDivElement>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const hasServers = match.servers.length > 0;
  const canStreamNow = hasServers && isStreamWindowOpen(match);
  const current = playback.matchId === match.id;
  const viewerCount = useViewerCount(
    match.status === "live" ? match.id : null,
    canStreamNow && match.status === "live",
  );

  const pipSupported =
    typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled);

  // Keep mobile screens awake while watching a live stream
  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return;

    let sentinel: { release: () => Promise<void> } | null = null;
    let released = false;

    const acquire = async () => {
      try {
        const lock = await nav.wakeLock!.request("screen");
        if (released) {
          lock.release().catch(() => {});
        } else {
          sentinel = lock;
        }
      } catch {
        // Ignore unsupported or low-power restrictions
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible" && !released) {
        acquire();
      }
    };

    acquire();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisibility);
      sentinel?.release().catch(() => {});
    };
  }, []);

  // Move the shared video over this modal's slot while it is open
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot || !canStreamNow) return;
    attachPlayback(slot);
    return () => detachPlayback(slot);
  }, [canStreamNow]);

  // Start or reuse the session for this match only inside the real kickoff window.
  // Keyed on id + canStreamNow so score refreshes do not restart an active stream.
  useEffect(() => {
    if (!canStreamNow) {
      stopPlayback();
      return;
    }
    startPlayback(match);
  }, [match.id, canStreamNow]);

  // Closing the modal stops playback unless Picture-in-Picture keeps it going
  useEffect(
    () => () => {
      if (!getPlaybackState().pip) stopPlayback();
    },
    [],
  );

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2_000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const scoreLine =
    match.status !== "upcoming" && match.home.score !== null && match.away.score !== null
      ? `${match.home.score} – ${match.away.score}`
      : "vs";

  const overlays = (
    <>
      {current && playback.muted && !playback.error && (
        <button type="button" className="unmute-btn" onClick={unmutePlayback}>
          🔇 Tap to unmute
        </button>
      )}
      {current && playback.loading && !playback.error && (
        <div className="stream-overlay">Connecting…</div>
      )}
      {current && playback.error && (
        <div className="stream-overlay stream-overlay--error">
          <p>This stream isn&rsquo;t responding right now. Try again in a moment.</p>
          <div className="stream-overlay__actions">
            <button type="button" className="btn btn--sm" onClick={retryPlayback}>
              Try again
            </button>
          </div>
        </div>
      )}
      {current && playback.attached && (
        <span className="stream-brand" aria-label="Eddysports">
          EDDYSPORTS
        </span>
      )}
    </>
  );

  return (
    <Modal
      title={`${match.home.name} ${scoreLine} ${match.away.name}`}
      onClose={onClose}
      wide
      className="modal--stream"
    >
      <div className="stream-layout">
        <div className="stream-modal">
          <div className="stream-modal__meta">
            <span className="muted">{match.leagueName}</span>
            <span className="stream-modal__meta-right">
              {match.status === "live" ? (
                <span className="tag tag--live">
                  {match.liveMinute ? `Live · ${match.liveMinute}'` : "Live"}
                </span>
              ) : (
                <span className="tag">{formatDateTime(match.matchTime)}</span>
              )}
              {canStreamNow && (
                <span
                  className="stream-watching"
                  title={viewerCount === null ? "You are watching this match" : `${viewerCount} people are watching live`}
                  aria-label={viewerCount === null ? "Watching live" : `${viewerCount} people are watching live`}
                >
                  <span aria-hidden="true" />
                  {viewerCount !== null && match.status === "live"
                    ? `Watching · ${viewerCount} people`
                    : "Watching"}
                </span>
              )}
            </span>
          </div>

          {canStreamNow ? (
            <>
              <div className="player stream-player" ref={slotRef} />
              {createPortal(overlays, getPlaybackHost())}
              <div className="stream-toolbar">
                <button type="button" className="btn btn--ghost btn--sm" onClick={handleCopyLink}>
                  {copiedLink ? "✓ Link copied" : "Share link"}
                </button>
                {pipSupported && (
                  <button
                    type="button"
                    className={`btn btn--ghost btn--sm${playback.pip ? " is-active-outline" : ""}`}
                    onClick={togglePlaybackPip}
                    disabled={!current || playback.error}
                  >
                    {playback.pip ? "Exit Picture-in-Picture" : "Picture-in-Picture"}
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="empty">
              <h3>{match.status === "finished" ? "Match finished" : "Stream not live yet"}</h3>
              <p>
                {match.status === "finished"
                  ? "This match has finished. Check Highlights for full-time recaps."
                  : `This match hasn't kicked off yet. The live stream unlocks 15 minutes before kickoff (${formatDateTime(match.matchTime)}).`}
              </p>
            </div>
          )}
        </div>

        <MatchChat
          room={match.id}
          matchLabel={`${match.home.name} vs ${match.away.name}`}
        />
      </div>
    </Modal>
  );
}

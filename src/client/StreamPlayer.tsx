import { useEffect, useMemo, useRef, useState } from "react";
import type { StreamMatch, StreamServer } from "../shared/types";
import { Modal } from "./components";
import { formatDateTime } from "./format";

const PROBE_TIMEOUT_MS = 3_500;
const CONNECT_WATCHDOG_MS = 6_000;

async function probeServer(url: string, signal: AbortSignal): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  signal.addEventListener("abort", onParentAbort, { once: true });

  try {
    const res = await fetch(url, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const text = await res.text();
    return text.includes("#EXTM3U");
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onParentAbort);
  }
}

export function StreamPlayerModal({
  match,
  onClose,
}: {
  match: StreamMatch;
  onClose: () => void;
}) {
  const servers = match.servers;
  const [serverIdx, setServerIdx] = useState<number>(() => {
    const firstHls = servers.findIndex((s) => s.playable);
    return firstHls >= 0 ? firstHls : 0;
  });
  const [probing, setProbing] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [mutedNotice, setMutedNotice] = useState(false);
  const [pipActive, setPipActive] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [serverHealth, setServerHealth] = useState<Record<number, "ok" | "down">>({});
  const videoRef = useRef<HTMLVideoElement>(null);
  const failedIndicesRef = useRef<Set<number>>(new Set());
  const serversRef = useRef(servers);
  serversRef.current = servers;
  const serverHealthRef = useRef(serverHealth);
  serverHealthRef.current = serverHealth;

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

  // Track Picture-in-Picture state changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onEnter = () => setPipActive(true);
    const onLeave = () => setPipActive(false);
    video.addEventListener("enterpictureinpicture", onEnter);
    video.addEventListener("leavepictureinpicture", onLeave);
    return () => {
      video.removeEventListener("enterpictureinpicture", onEnter);
      video.removeEventListener("leavepictureinpicture", onLeave);
    };
  }, []);

  const activeServer: StreamServer | null = useMemo(
    () => servers[serverIdx] ?? null,
    [servers, serverIdx],
  );
  const activeUrl = activeServer?.url ?? "";
  const activePlayable = activeServer?.playable ?? false;
  const activeFormat = activeServer?.format ?? "other";
  const activeName = activeServer?.name ?? "Server";

  // Fast parallel probe across HLS servers only when a new match opens
  useEffect(() => {
    const list = serversRef.current;
    failedIndicesRef.current = new Set();
    setServerHealth({});
    setPlayerError(null);
    setMutedNotice(false);

    const hlsIndices = list
      .map((s, idx) => (s.playable ? idx : -1))
      .filter((idx) => idx >= 0);

    if (hlsIndices.length === 0) {
      setServerIdx(0);
      setProbing(false);
      return;
    }

    const controller = new AbortController();
    setProbing(true);
    let picked = false;

    const batch = hlsIndices.slice(0, 16);
    Promise.all(
      batch.map(async (idx) => {
        const ok = await probeServer(list[idx].url, controller.signal);
        if (controller.signal.aborted) return;

        setServerHealth((prev) => ({ ...prev, [idx]: ok ? "ok" : "down" }));
        if (!ok) {
          failedIndicesRef.current.add(idx);
        } else if (!picked) {
          picked = true;
          setServerIdx(idx);
          setProbing(false);
        }
      }),
    ).then(() => {
      if (!controller.signal.aborted) {
        setProbing(false);
        if (!picked) {
          setServerIdx(hlsIndices[0]);
        }
      }
    });

    return () => controller.abort();
  }, [match.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeUrl || probing) return;

    setPlayerError(null);
    setMutedNotice(false);

    if (!activePlayable) {
      setBuffering(false);
      setPlayerError(
        `${activeName} uses ${activeFormat.toUpperCase()} format, which cannot play inline. Switch to an HLS server or open the link directly.`,
      );
      return;
    }

    setBuffering(true);
    let hls: import("hls.js").default | null = null;
    let cancelled = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;

    const advanceToNextWorkingServer = (reason: string) => {
      if (cancelled) return;
      failedIndicesRef.current.add(serverIdx);
      setServerHealth((prev) => ({ ...prev, [serverIdx]: "down" }));

      const list = serversRef.current;
      const health = serverHealthRef.current;
      const nextIdx = list.findIndex(
        (s, idx) =>
          s.playable &&
          !failedIndicesRef.current.has(idx) &&
          health[idx] !== "down",
      );

      if (nextIdx >= 0 && nextIdx !== serverIdx) {
        setServerIdx(nextIdx);
      } else {
        setBuffering(false);
        setPlayerError(reason);
      }
    };

    const startPlayback = () => {
      if (cancelled) return;
      video.play().catch(() => {
        if (cancelled) return;
        // Browser autoplay policy blocked unmuted playback -> retry muted with unmute pill
        video.muted = true;
        setMutedNotice(true);
        video.play().catch(() => {
          if (!cancelled) setBuffering(false);
        });
      });
    };

    const handlePlaying = () => {
      if (cancelled) return;
      setBuffering(false);
      setServerHealth((prev) => ({ ...prev, [serverIdx]: "ok" }));
      if (watchdog) clearTimeout(watchdog);
    };

    video.addEventListener("playing", handlePlaying);

    watchdog = setTimeout(() => {
      if (!cancelled && video.readyState < 2) {
        hls?.destroy();
        advanceToNextWorkingServer(
          "No responding HLS stream was found right now. Try another server or open the stream link directly.",
        );
      }
    }, CONNECT_WATCHDOG_MS);

    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = activeUrl;
      startPlayback();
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
            manifestLoadingTimeOut: 4_500,
            manifestLoadingMaxRetry: 0,
            fragLoadingTimeOut: 6_000,
          });
          hls.loadSource(activeUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, startPlayback);
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && !cancelled) {
              hls?.destroy();
              advanceToNextWorkingServer(
                "This stream server blocked embedded playback or timed out. Try another server below.",
              );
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
      if (watchdog) clearTimeout(watchdog);
      video.removeEventListener("playing", handlePlaying);
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [activeUrl, activePlayable, activeFormat, activeName, probing, serverIdx]);

  const handleUnmute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    setMutedNotice(false);
  };

  const handleTogglePip = async () => {
    const video = videoRef.current;
    if (!video || !pipSupported) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejection if video metadata is not ready yet
    }
  };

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

  const nextCandidate = useMemo(() => {
    const okNext = servers.findIndex(
      (s, idx) => idx > serverIdx && s.playable && serverHealth[idx] === "ok",
    );
    if (okNext >= 0) return okNext;
    const okWrap = servers.findIndex(
      (s, idx) => idx !== serverIdx && s.playable && serverHealth[idx] === "ok",
    );
    if (okWrap >= 0) return okWrap;
    return servers.findIndex(
      (s, idx) => idx !== serverIdx && s.playable && serverHealth[idx] !== "down",
    );
  }, [servers, serverIdx, serverHealth]);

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
            <span className="tag tag--live">
              {match.liveMinute ? `Live · ${match.liveMinute}'` : "Live"}
            </span>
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
              {mutedNotice && !playerError && (
                <button type="button" className="unmute-btn" onClick={handleUnmute}>
                  🔇 Tap to unmute
                </button>
              )}
              {(probing || buffering) && !playerError && (
                <div className="stream-overlay">
                  {probing
                    ? "Finding fastest working stream server…"
                    : `Connecting to ${activeServer?.name}…`}
                </div>
              )}
              {playerError && (
                <div className="stream-overlay stream-overlay--error">
                  <p>{playerError}</p>
                  <div className="stream-overlay__actions">
                    {nextCandidate >= 0 && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => setServerIdx(nextCandidate)}
                      >
                        Try {servers[nextCandidate].name}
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
              <div className="server-bar__top">
                <span className="muted server-bar__label">Servers</span>
                <div className="server-bar__actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={handleCopyLink}
                  >
                    {copiedLink ? "✓ Link copied" : "Share link"}
                  </button>
                  {pipSupported && (
                    <button
                      type="button"
                      className={`btn btn--ghost btn--sm${pipActive ? " is-active-outline" : ""}`}
                      onClick={handleTogglePip}
                      disabled={probing || Boolean(playerError)}
                    >
                      {pipActive ? "Exit PiP" : "Picture-in-Picture"}
                    </button>
                  )}
                  {nextCandidate >= 0 && (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => {
                        setPlayerError(null);
                        setServerIdx(nextCandidate);
                      }}
                    >
                      Next working server ({servers[nextCandidate].name})
                    </button>
                  )}
                </div>
              </div>
              <div className="server-list" role="group" aria-label="Choose stream server">
                {servers.map((srv, idx) => {
                  const health = serverHealth[idx];
                  return (
                    <button
                      key={`${srv.name}-${idx}`}
                      type="button"
                      className={`chip server-btn${idx === serverIdx ? " is-active" : ""}${health === "down" ? " server-btn--down" : ""}`}
                      aria-pressed={idx === serverIdx}
                      onClick={() => {
                        setPlayerError(null);
                        setServerIdx(idx);
                      }}
                    >
                      {health === "ok" && <span className="server-dot server-dot--ok" aria-hidden="true" />}
                      {srv.name}
                      <span className="server-btn__fmt">{srv.format.toUpperCase()}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

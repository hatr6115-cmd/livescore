// Single app-wide playback session for live streams.
//
// The <video> element lives in a host element appended to <body> and is never removed
// from the DOM. The modal only provides a placeholder slot; the host is positioned over
// that slot while the modal is open and parked (1px, invisible) when it closes. This keeps
// Picture-in-Picture alive after the modal closes.

import { useSyncExternalStore } from "react";
import type { StreamMatch, StreamServer } from "../shared/types";

const PROBE_TIMEOUT_MS = 3_500;
const CONNECT_WATCHDOG_MS = 6_000;

type HlsInstance = import("hls.js").default;

export interface PlaybackState {
  matchId: string | null;
  loading: boolean;
  error: boolean;
  muted: boolean;
  pip: boolean;
  attached: boolean;
}

let snapshot: PlaybackState = {
  matchId: null,
  loading: false,
  error: false,
  muted: false,
  pip: false,
  attached: false,
};

const listeners = new Set<() => void>();

function setState(patch: Partial<PlaybackState>): void {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

export function getPlaybackState(): PlaybackState {
  return snapshot;
}

export function subscribePlayback(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlaybackState(): PlaybackState {
  return useSyncExternalStore(subscribePlayback, getPlaybackState, getPlaybackState);
}

// ---------------------------------------------------------------------------
// Persistent DOM: host + video, created once on first use in the browser.
// ---------------------------------------------------------------------------

let host: HTMLDivElement | null = null;
let video: HTMLVideoElement | null = null;

function ensureDom(): { host: HTMLDivElement; video: HTMLVideoElement } {
  if (host && video) return { host, video };

  const h = document.createElement("div");
  h.className = "playback-host";

  const v = document.createElement("video");
  v.className = "stream-video";
  v.controls = true;
  v.playsInline = true;
  v.autoplay = true;
  v.preload = "auto";
  h.appendChild(v);
  document.body.appendChild(h);

  v.addEventListener("playing", () => {
    if (!activeMatch) return;
    clearWatchdog();
    setState({ loading: false, error: false });
  });

  // A stream that fails to load mid-session falls over silently to the next server.
  v.addEventListener("error", () => {
    if (!activeMatch || getPlaybackState().error) return;
    failover(token);
  });

  v.addEventListener("enterpictureinpicture", () => setState({ pip: true }));
  v.addEventListener("leavepictureinpicture", () => {
    setState({ pip: false });
    // The modal was already closed: nothing else is showing this stream, so stop it.
    if (!getPlaybackState().attached) stopPlayback();
  });

  host = h;
  video = v;
  return { host: h, video: v };
}

export function getPlaybackHost(): HTMLDivElement {
  return ensureDom().host;
}

function getVideo(): HTMLVideoElement {
  return ensureDom().video;
}

// ---------------------------------------------------------------------------
// Placement: follow the modal's slot while attached.
// ---------------------------------------------------------------------------

let slotEl: HTMLElement | null = null;
let trackFrame = 0;

function trackSlot(): void {
  trackFrame = 0;
  if (!slotEl || !host) return;

  const rect = slotEl.getBoundingClientRect();
  const clip = slotEl.closest(".modal")?.getBoundingClientRect();
  // Hide while the slot is scrolled partly outside the modal panel, so the video
  // never draws over the dialog chrome.
  const clipped =
    clip !== undefined &&
    (rect.top < clip.top || rect.bottom > clip.bottom || rect.left < clip.left || rect.right > clip.right);

  host.style.left = `${rect.left}px`;
  host.style.top = `${rect.top}px`;
  host.style.width = `${rect.width}px`;
  host.style.height = `${rect.height}px`;
  host.style.visibility = clipped ? "hidden" : "visible";

  trackFrame = requestAnimationFrame(trackSlot);
}

export function attachPlayback(slot: HTMLElement): void {
  const { host: h } = ensureDom();
  slotEl = slot;
  h.classList.add("is-attached");
  if (!trackFrame) trackFrame = requestAnimationFrame(trackSlot);
  setState({ attached: true });
}

export function detachPlayback(slot: HTMLElement): void {
  if (slotEl !== slot) return;
  slotEl = null;
  if (trackFrame) cancelAnimationFrame(trackFrame);
  trackFrame = 0;
  if (host) {
    host.classList.remove("is-attached");
    // Park the persistent video instead of removing its geometry. This avoids a
    // browser re-layout race that can make an active Picture-in-Picture session
    // lose its media element while the modal is being unmounted.
    host.style.left = "0";
    host.style.top = "0";
    host.style.width = "1px";
    host.style.height = "1px";
    host.style.visibility = "hidden";
  }
  setState({ attached: false });
}

// ---------------------------------------------------------------------------
// Session: probe, connect, silent failover.
// ---------------------------------------------------------------------------

let token = 0;
let activeMatch: StreamMatch | null = null;
let queue: StreamServer[] = [];
let queueIdx = 0;
let hls: HlsInstance | null = null;
let watchdog: ReturnType<typeof setTimeout> | null = null;

async function probeServer(url: string, signal: AbortSignal): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  signal.addEventListener("abort", onParentAbort, { once: true });

  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal });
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

// Resolves with the first server that answers with a valid playlist, or null.
function firstHealthy(servers: StreamServer[]): Promise<StreamServer | null> {
  return new Promise((resolve) => {
    if (servers.length === 0) {
      resolve(null);
      return;
    }
    const controller = new AbortController();
    let pending = servers.length;
    let done = false;

    servers.forEach((server) => {
      probeServer(server.url, controller.signal).then((ok) => {
        if (done) return;
        if (ok) {
          done = true;
          controller.abort();
          resolve(server);
          return;
        }
        pending -= 1;
        if (pending === 0) {
          done = true;
          resolve(null);
        }
      });
    });
  });
}

function clearWatchdog(): void {
  if (watchdog) clearTimeout(watchdog);
  watchdog = null;
}

function teardownEngine(): void {
  clearWatchdog();
  if (hls) {
    hls.destroy();
    hls = null;
  }
  if (video) {
    video.removeAttribute("src");
    // Reloading the element would end an active Picture-in-Picture window.
    if (!snapshot.pip) video.load();
  }
}

function fail(my: number): void {
  if (my !== token) return;
  teardownEngine();
  setState({ loading: false, error: true });
}

function failover(my: number): void {
  if (my !== token) return;
  queueIdx += 1;
  if (queueIdx >= queue.length) {
    fail(my);
    return;
  }
  connect(my);
}

function startPlay(my: number): void {
  if (my !== token) return;
  const v = getVideo();
  v.play().catch(() => {
    if (my !== token) return;
    // Autoplay policy blocked sound: retry muted and offer an unmute control.
    v.muted = true;
    setState({ muted: true });
    v.play().catch(() => {
      if (my === token) setState({ loading: false });
    });
  });
}

function connect(my: number): void {
  if (my !== token) return;
  const server = queue[queueIdx];
  if (!server) {
    fail(my);
    return;
  }

  teardownEngine();
  const v = getVideo();

  watchdog = setTimeout(() => {
    watchdog = null;
    if (my === token && v.readyState < 2) failover(my);
  }, CONNECT_WATCHDOG_MS);

  if (v.canPlayType("application/vnd.apple.mpegurl")) {
    v.src = server.url;
    startPlay(my);
    return;
  }

  import("hls.js")
    .then(({ default: Hls }) => {
      if (my !== token) return;
      if (!Hls.isSupported()) {
        fail(my);
        return;
      }
      const instance = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        manifestLoadingTimeOut: 4_500,
        manifestLoadingMaxRetry: 0,
        fragLoadingTimeOut: 6_000,
      });
      hls = instance;
      instance.on(Hls.Events.MANIFEST_PARSED, () => startPlay(my));
      instance.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal && my === token) failover(my);
      });
      instance.loadSource(server.url);
      instance.attachMedia(v);
    })
    .catch(() => fail(my));
}

export function startPlayback(match: StreamMatch, force = false): void {
  if (
    !force &&
    activeMatch &&
    activeMatch.id === match.id &&
    !snapshot.error &&
    snapshot.matchId === match.id
  ) {
    return;
  }

  const my = ++token;
  teardownEngine();
  activeMatch = match;
  setState({ matchId: match.id, loading: true, error: false, muted: false });

  const playable = match.servers.filter((s) => s.playable);
  if (playable.length === 0) {
    fail(my);
    return;
  }

  firstHealthy(playable).then((healthy) => {
    if (my !== token) return;
    // Healthy server first, then the rest in their listed order as fallbacks.
    queue = healthy ? [healthy, ...playable.filter((s) => s !== healthy)] : playable;
    queueIdx = 0;
    connect(my);
  });
}

export function retryPlayback(): void {
  if (activeMatch) startPlayback(activeMatch, true);
}

// Ends playback entirely. Callers must not invoke this while Picture-in-Picture is active.
export function stopPlayback(): void {
  token += 1;
  activeMatch = null;
  queue = [];
  queueIdx = 0;
  teardownEngine();
  setState({ matchId: null, loading: false, error: false, muted: false });
}

export function unmutePlayback(): void {
  const v = getVideo();
  v.muted = false;
  setState({ muted: false });
}

export function togglePlaybackPip(): void {
  const v = getVideo();
  if (typeof document === "undefined" || !document.pictureInPictureEnabled) return;
  if (document.pictureInPictureElement) {
    document.exitPictureInPicture().catch(() => {
      // The browser may reject an exit request during tab transitions.
    });
    return;
  }

  // Mark the session as protected before awaiting the browser promise. If the
  // user closes the modal immediately after clicking PiP, its cleanup must not
  // stop the shared video before enterpictureinpicture is dispatched.
  setState({ pip: true });
  v.requestPictureInPicture().catch(() => {
    setState({ pip: false });
  });
}

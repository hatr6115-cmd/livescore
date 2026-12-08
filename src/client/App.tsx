import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { isLive, type MatchesPayload, type MatchItem } from "../shared/types";
import { fetchLiveSnapshot, fetchMatches } from "./api";
import { Footer, Header, LiveTicker } from "./components";
import { InsightsPage } from "./pages/InsightsPage";
import { LeaguesPage } from "./pages/LeaguesPage";
import { ScoresPage } from "./pages/ScoresPage";
import { TablePage } from "./pages/TablePage";
import { UpdatesPage } from "./pages/UpdatesPage";
import { WatchPage } from "./pages/WatchPage";

interface FeedContextValue {
  payload: MatchesPayload | null;
  loading: boolean;
  reload: (forceFresh?: boolean, extraDate?: string) => void;
}

const FeedContext = createContext<FeedContextValue | null>(null);
const LIVE_FAST_POLL_MS = 950;
const LIVE_FULL_POLL_MS = 20_000;
const IDLE_POLL_MS = 45_000;

function cleanClubToken(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|cf|afc|sc|ac|as|ss|ssc|us|cd|rc|rcd|sv|tsg|vfb|vfl|rb|de|la|el|club|clube|kv|pae)\b/g, " ")
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 14);
}

function sameFixture(a: MatchItem, b: MatchItem): boolean {
  if (a.id === b.id) return true;
  if (a.competition !== b.competition) return false;
  const timeDiff = Math.abs(Date.parse(a.utcDate) - Date.parse(b.utcDate));
  if (Number.isFinite(timeDiff) && timeDiff > 18 * 3600_000) return false;
  const ah = cleanClubToken(a.home.shortName || a.home.name);
  const aa = cleanClubToken(a.away.shortName || a.away.name);
  const bh = cleanClubToken(b.home.shortName || b.home.name);
  const ba = cleanClubToken(b.away.shortName || b.away.name);
  if (!ah || !aa || !bh || !ba) return false;
  return (ah.includes(bh) || bh.includes(ah)) && (aa.includes(ba) || ba.includes(aa));
}

function mergeLiveSnapshot(prev: MatchesPayload | null, liveMatches: MatchItem[], fetchedAt: string): MatchesPayload | null {
  if (!prev || prev.state === "demo" || liveMatches.length === 0) return prev;
  let changed = false;
  const nextMatches = prev.matches.map((m) => {
    const live = liveMatches.find((lm) => sameFixture(m, lm));
    if (!live) return m;
    const hChanged = live.score.fullTime.home !== m.score.fullTime.home;
    const aChanged = live.score.fullTime.away !== m.score.fullTime.away;
    const sChanged = live.status !== m.status;
    const mChanged = live.minute !== m.minute;
    if (!hChanged && !aChanged && !sChanged && !mChanged) return m;
    changed = true;
    return {
      ...m,
      status: live.status,
      minute: live.minute ?? m.minute,
      score: {
        ...m.score,
        fullTime: {
          home: live.score.fullTime.home ?? m.score.fullTime.home,
          away: live.score.fullTime.away ?? m.score.fullTime.away,
        },
      },
    };
  });
  if (!changed) return prev;
  return { ...prev, matches: nextMatches, fetchedAt };
}

export function useFeed(): FeedContextValue {
  const ctx = useContext(FeedContext);
  if (!ctx) throw new Error("useFeed must be used inside <FeedProvider>");
  return ctx;
}

function FeedProvider({ children }: { children: ReactNode }) {
  const [payload, setPayload] = useState<MatchesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const forceNextRef = useRef(false);
  const lastFetchedAtRef = useRef(0);
  const pickedDateRef = useRef<string | undefined>(undefined);

  const reload = useCallback((forceFresh = false, extraDate?: string) => {
    if (forceFresh) forceNextRef.current = true;
    if (extraDate) pickedDateRef.current = extraDate;
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const forceFresh = forceNextRef.current;
    const extraDate = pickedDateRef.current;
    forceNextRef.current = false;

    setLoading(true);
    fetchMatches(controller.signal, forceFresh, extraDate)
      .then((next) => {
        if (!controller.signal.aborted) {
          setPayload(next);
          lastFetchedAtRef.current = Date.now();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [refreshTick]);

  const hasLiveOrKickoffWindow = useMemo(() => {
    const nowMs = Date.now();
    return (payload?.matches ?? []).some((m) => {
      if (isLive(m.status)) return true;
      const ko = Date.parse(m.utcDate);
      return Number.isFinite(ko) && nowMs >= ko - 300_000 && nowMs <= ko + 130 * 60_000 && m.status !== "FINISHED";
    });
  }, [payload]);

  useEffect(() => {
    const interval = hasLiveOrKickoffWindow ? LIVE_FULL_POLL_MS : IDLE_POLL_MS;
    const timer = setInterval(() => reload(false), interval);
    return () => clearInterval(timer);
  }, [hasLiveOrKickoffWindow, reload]);

  useEffect(() => {
    if (!hasLiveOrKickoffWindow || payload?.state === "demo") return;
    let active = true;
    let inFlight = false;

    const tick = async () => {
      if (!active || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const snap = await fetchLiveSnapshot();
        if (active && snap && snap.matches.length > 0) {
          setPayload((prev) => mergeLiveSnapshot(prev, snap.matches, snap.fetchedAt));
        }
      } finally {
        inFlight = false;
      }
    };

    const timer = setInterval(tick, LIVE_FAST_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hasLiveOrKickoffWindow, payload?.state]);

  useEffect(() => {
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastFetchedAtRef.current >= 15_000
      ) {
        reload(false);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  const value = useMemo(() => ({ payload, loading, reload }), [payload, loading, reload]);
  return <FeedContext.Provider value={value}>{children}</FeedContext.Provider>;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function NotFoundPage() {
  return (
    <div className="container page">
      <div className="empty">
        <h1>Page not found</h1>
        <p>That page is not part of Eddysports.</p>
        <Link className="btn" to="/">
          Back to scores
        </Link>
      </div>
    </div>
  );
}

function StartupSplash({ slow, onSkip }: { slow: boolean; onSkip: () => void }) {
  return (
    <div className="app-splash" role="status" aria-live="polite" aria-label="Loading Eddysports">
      <div className="app-splash__card">
        <span className="app-splash__mark" aria-hidden="true">
          <svg viewBox="0 0 26 26" width="60" height="60" fill="none">
            <rect width="26" height="26" rx="7" fill="currentColor" />
            <path
              d="M7 6h12v3.2H10.6v2.2h6.8v3.1h-6.8v2.3H19V20H7z"
              fill="#070B12"
            />
          </svg>
        </span>
        <h1 className="app-splash__name">Eddysports</h1>
        <div className="app-splash__bar" aria-hidden="true" />
        <p className="app-splash__sub">
          {slow ? "Slow connection — loading live scores…" : "Loading live scores & fixtures…"}
        </p>
        {slow && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onSkip}>
            Open anyway
          </button>
        )}
      </div>
    </div>
  );
}

function Shell() {
  const { payload, loading } = useFeed();
  const [minBeatDone, setMinBeatDone] = useState(false);
  const [slowNet, setSlowNet] = useState(false);
  const [dismissedSplash, setDismissedSplash] = useState(false);

  useEffect(() => {
    const minTimer = setTimeout(() => setMinBeatDone(true), 550);
    const slowTimer = setTimeout(() => setSlowNet(true), 3_000);
    return () => {
      clearTimeout(minTimer);
      clearTimeout(slowTimer);
    };
  }, []);

  const showSplash = !dismissedSplash && (!minBeatDone || (!payload && loading));

  return (
    <>
      {showSplash && (
        <StartupSplash slow={slowNet} onSkip={() => setDismissedSplash(true)} />
      )}
      <Header />
      <LiveTicker matches={payload?.matches ?? []} />
      <main id="main">
        <Routes>
          <Route path="/" element={<ScoresPage />} />
          <Route path="/watch" element={<WatchPage />} />
          <Route path="/updates" element={<UpdatesPage />} />
          <Route path="/leagues" element={<LeaguesPage />} />
          <Route path="/table" element={<TablePage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <Footer />
    </>
  );
}

export function App() {
  return (
    <FeedProvider>
      <ScrollToTop />
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Shell />
    </FeedProvider>
  );
}

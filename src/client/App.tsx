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
import { isLive, type MatchesPayload } from "../shared/types";
import { fetchMatches } from "./api";
import { Footer, Header, LiveTicker } from "./components";
import { LeaguesPage } from "./pages/LeaguesPage";
import { ScoresPage } from "./pages/ScoresPage";
import { TablePage } from "./pages/TablePage";
import { UpdatesPage } from "./pages/UpdatesPage";
import { WatchPage } from "./pages/WatchPage";

interface FeedContextValue {
  payload: MatchesPayload | null;
  loading: boolean;
  reload: (forceFresh?: boolean) => void;
}

const FeedContext = createContext<FeedContextValue | null>(null);
const LIVE_POLL_MS = 15_000;
const IDLE_POLL_MS = 45_000;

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

  const reload = useCallback((forceFresh = false) => {
    if (forceFresh) forceNextRef.current = true;
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const forceFresh = forceNextRef.current;
    forceNextRef.current = false;

    setLoading(true);
    fetchMatches(controller.signal, forceFresh)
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

  const hasLiveMatches = useMemo(
    () => (payload?.matches ?? []).some((m) => isLive(m.status)),
    [payload],
  );

  useEffect(() => {
    const interval = hasLiveMatches ? LIVE_POLL_MS : IDLE_POLL_MS;
    const timer = setInterval(() => reload(false), interval);
    return () => clearInterval(timer);
  }, [hasLiveMatches, reload]);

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

function Shell() {
  const { payload } = useFeed();
  return (
    <>
      <Header />
      <LiveTicker matches={payload?.matches ?? []} />
      <main id="main">
        <Routes>
          <Route path="/" element={<ScoresPage />} />
          <Route path="/watch" element={<WatchPage />} />
          <Route path="/updates" element={<UpdatesPage />} />
          <Route path="/leagues" element={<LeaguesPage />} />
          <Route path="/table" element={<TablePage />} />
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

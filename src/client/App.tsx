import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import type { MatchesPayload } from "../shared/types";
import { fetchMatches } from "./api";
import { Footer, Header } from "./components";
import { LeaguesPage } from "./pages/LeaguesPage";
import { ScoresPage } from "./pages/ScoresPage";
import { TablePage } from "./pages/TablePage";
import { WatchPage } from "./pages/WatchPage";

interface FeedContextValue {
  payload: MatchesPayload | null;
  loading: boolean;
  reload: () => void;
}

const FeedContext = createContext<FeedContextValue | null>(null);
const POLL_INTERVAL_MS = 30_000;

export function useFeed(): FeedContextValue {
  const ctx = useContext(FeedContext);
  if (!ctx) throw new Error("useFeed must be used inside <FeedProvider>");
  return ctx;
}

function FeedProvider({ children }: { children: ReactNode }) {
  const [payload, setPayload] = useState<MatchesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  const reload = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchMatches(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setPayload(next);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [refreshTick]);

  useEffect(() => {
    const timer = setInterval(reload, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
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
      <Header state={payload?.state ?? null} updatedAt={payload?.fetchedAt ?? null} />
      <main id="main">
        <Routes>
          <Route path="/" element={<ScoresPage />} />
          <Route path="/watch" element={<WatchPage />} />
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

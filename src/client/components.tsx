import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { type FeedState, isLive, type MatchItem, type TeamInfo } from "../shared/types";
import { formatTime, hasScore, scoreText, statusLabel, statusText } from "./format";

const BADGE_LABELS: Record<FeedState, string> = {
  demo: "Demo data",
  live: "Live updates",
  cached: "Cached",
  unavailable: "Feed unavailable",
};

const navClass = ({ isActive }: { isActive: boolean }): string | undefined =>
  isActive ? "is-active" : undefined;

export function useTicker(intervalMs = 10_000): number {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return tick;
}

export function relativeTime(isoDate: string | null, nowMs: number): string | null {
  if (!isoDate) return null;
  const seconds = Math.max(0, Math.round((nowMs - Date.parse(isoDate)) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m ago` : `${Math.round(minutes / 60)}h ago`;
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

export function FeedBadge({
  state,
  updatedAt,
}: {
  state: FeedState | null;
  updatedAt: string | null;
}) {
  const nowMs = useTicker();
  const rel = state === "live" ? relativeTime(updatedAt, nowMs) : null;
  return (
    <span className={`badge badge--${state ?? "loading"}`} role="status">
      {state ? BADGE_LABELS[state] : "Loading…"}
      {rel ? ` · ${rel}` : ""}
    </span>
  );
}

export function Header({
  state,
  updatedAt,
}: {
  state: FeedState | null;
  updatedAt: string | null;
}) {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link to="/" className="logo" aria-label="Eddysports — scores">
          <span className="logo__mark" aria-hidden="true">
            <svg viewBox="0 0 26 26" width="26" height="26" fill="none">
              <rect width="26" height="26" rx="7" fill="#FFCE45" />
              <path
                d="M7 6h12v3.2H10.6v2.2h6.8v3.1h-6.8v2.3H19V20H7z"
                fill="#0B0E13"
              />
            </svg>
          </span>
          <span className="logo__text">Eddysports</span>
        </Link>
        <nav className="site-nav" aria-label="Primary">
          <NavLink to="/" end className={navClass}>
            Scores
          </NavLink>
          <NavLink to="/table" className={navClass}>
            Table
          </NavLink>
          <NavLink to="/watch" className={navClass}>
            Watch
          </NavLink>
          <NavLink to="/leagues" className={navClass}>
            Leagues
          </NavLink>
        </nav>
        <FeedBadge state={state} updatedAt={updatedAt} />
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <p>
          <strong>Eddysports</strong> — scores, fixtures and official highlights.
        </p>
        <p>
          Hero photo:{" "}
          <a
            href="https://unsplash.com/photos/a-crowded-football-stadium-at-night-with-many-spectators-YgY5HRhgJKA"
            target="_blank"
            rel="noopener noreferrer"
          >
            Ali Nuredini
          </a>{" "}
          via Unsplash. Match data:{" "}
          <a
            href="https://www.football-data.org/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Football-Data.org
          </a>
          . Videos are embedded from official YouTube channels.
        </p>
      </div>
    </footer>
  );
}

export function Crest({ team }: { team: TeamInfo }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [team.crest]);

  if (team.crest && !failed) {
    return (
      <img
        className="crest"
        src={team.crest}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span className="crest crest--fallback" aria-hidden="true">
      {team.initials}
    </span>
  );
}

export function MatchRow({
  match,
  onOpen,
  pinned = false,
  onTogglePin,
}: {
  match: MatchItem;
  onOpen: (match: MatchItem) => void;
  pinned?: boolean;
  onTogglePin?: (matchId: number) => void;
}) {
  const live = isLive(match.status);
  const scored = hasScore(match);
  const upcoming = match.status === "SCHEDULED" || match.status === "TIMED";
  const label = `${match.home.name} ${scored ? scoreText(match) : "versus"} ${match.away.name}, ${statusText(match)}`;

  return (
    <div className={`match-row${live ? " match--live" : ""}`}>
      <button type="button" className="match" onClick={() => onOpen(match)} aria-label={label}>
        <span className="match__time">
          <span className={live ? "live-text" : undefined}>{statusLabel(match)}</span>
          {!upcoming && <span className="match__kickoff">{formatTime(match.utcDate)}</span>}
        </span>
        <span className="team team--home">
          <Crest team={match.home} />
          <span className="team__name">{match.home.shortName}</span>
        </span>
        <span className={`match__score${scored ? "" : " match__score--none"}`}>
          {scoreText(match)}
        </span>
        <span className="team team--away">
          <Crest team={match.away} />
          <span className="team__name">{match.away.shortName}</span>
        </span>
      </button>
      {onTogglePin && (
        <button
          type="button"
          className={`pin-btn${pinned ? " is-pinned" : ""}`}
          aria-pressed={pinned}
          aria-label={pinned ? `Unpin ${match.home.shortName} vs ${match.away.shortName}` : `Pin ${match.home.shortName} vs ${match.away.shortName}`}
          title={pinned ? "Unpin match" : "Pin match"}
          onClick={() => onTogglePin(match.id)}
        >
          {pinned ? "★" : "☆"}
        </button>
      )}
    </div>
  );
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

export function Modal({
  title,
  onClose,
  wide = false,
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const panel = panelRef.current;
    const focusables = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []);
    (focusables()[0] ?? panel)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const list = focusables();
      if (list.length === 0) return;

      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocus?.focus();
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal${wide ? " modal--wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panelRef}
        tabIndex={-1}
      >
        <div className="modal__head">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SkeletonList({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, idx) => (
        <div className="skeleton" key={idx} />
      ))}
    </div>
  );
}

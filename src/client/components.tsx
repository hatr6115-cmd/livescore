import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { isLive, type MatchItem, type TeamInfo } from "../shared/types";
import { formatTime, hasScore, scoreText, statusLabel, statusText } from "./format";

const navClass = ({ isActive }: { isActive: boolean }): string | undefined =>
  isActive ? "is-active" : undefined;

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function detectIos(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function Header() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandaloneMode);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const isIos = detectIos();

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const installedHandler = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", installedHandler);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", installedHandler);
    };
  }, []);

  const handleInstall = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      await installPrompt.userChoice.catch(() => {});
      setInstallPrompt(null);
      return;
    }
    setShowInstallHelp(true);
  };

  return (
    <>
      <header className="site-header">
      <div className="site-header__inner">
        <Link to="/" className="logo" aria-label="Eddysports — scores">
          <span className="logo__mark" aria-hidden="true">
            <svg viewBox="0 0 26 26" width="26" height="26" fill="none">
              <rect width="26" height="26" rx="7" fill="currentColor" />
              <path
                d="M7 6h12v3.2H10.6v2.2h6.8v3.1h-6.8v2.3H19V20H7z"
                fill="#070B12"
              />
            </svg>
          </span>
          <span className="logo__text">EDDYSPORTS</span>
        </Link>
        <nav className="site-nav" aria-label="Primary">
          <NavLink to="/watch" className={navClass}>
            Watch
          </NavLink>
          <NavLink to="/" end className={navClass}>
            Scores
          </NavLink>
          <NavLink to="/table" className={navClass}>
            Table
          </NavLink>
          <NavLink to="/updates" className={navClass}>
            Updates
          </NavLink>
          <NavLink to="/leagues" className={navClass}>
            Leagues
          </NavLink>
          <NavLink to="/insights" className={navClass}>
            Insights
          </NavLink>
        </nav>
        <div className="site-header__right">
          {!installed && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={handleInstall}>
              Install App
            </button>
          )}
        </div>
      </div>

      </header>

      {showInstallHelp && (
        <Modal title="Install Eddysports App" onClose={() => setShowInstallHelp(false)}>
          <div className="detail">
            {isIos ? (
              <ol className="install-steps">
                <li>
                  In <strong>Safari, Chrome, or Edge</strong> on your iPhone/iPad, tap the{" "}
                  <strong>Share</strong> icon (square with arrow ↑) in the browser toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> in the top corner to install Eddysports on your Home Screen.
                </li>
              </ol>
            ) : (
              <ol className="install-steps">
                <li>Open your browser menu (<strong>⋮</strong> in Chrome, Edge, or Samsung Internet).</li>
                <li>
                  Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
              </ol>
            )}
            <div className="detail__actions">
              <button type="button" className="btn btn--sm" onClick={() => setShowInstallHelp(false)}>
                Got it
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <span>© {new Date().getFullYear()} Eddysports</span>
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
  goalFlash = false,
  onWatchStream,
}: {
  match: MatchItem;
  onOpen: (match: MatchItem) => void;
  pinned?: boolean;
  onTogglePin?: (matchId: number) => void;
  goalFlash?: boolean;
  onWatchStream?: (match: MatchItem) => void;
}) {
  const live = isLive(match.status);
  const scored = hasScore(match);
  const upcoming = match.status === "SCHEDULED" || match.status === "TIMED";
  const label = `${match.home.name} ${scored ? scoreText(match) : "versus"} ${match.away.name}, ${statusText(match)}`;
  const homeGoals = match.score.fullTime.home;
  const awayGoals = match.score.fullTime.away;
  const homeWon = scored && homeGoals !== null && awayGoals !== null && homeGoals > awayGoals;
  const awayWon = scored && homeGoals !== null && awayGoals !== null && awayGoals > homeGoals;

  return (
    <div className={`match-row${live ? " match--live" : ""}${goalFlash ? " match--goal" : ""}`}>
      <button type="button" className="match" onClick={() => onOpen(match)} aria-label={label}>
        <span className="match__time">
          <span className={live ? "live-text live-time-pill" : undefined}>
            {live && <span className="live-dot" aria-hidden="true" />}
            {statusLabel(match)}
          </span>
          {goalFlash ? (
            <span className="goal-pill">GOAL!</span>
          ) : (
            !upcoming && <span className="match__kickoff">{formatTime(match.utcDate)}</span>
          )}
        </span>
        <span className={`team team--home${homeWon ? " team--winner" : awayWon ? " team--loser" : ""}`}>
          <Crest team={match.home} />
          <span className="team__name">{match.home.shortName}</span>
          {scored && <span className={`team__score${live ? " is-live" : ""}`}>{homeGoals}</span>}
        </span>
        <span className="match__sep" aria-hidden="true">
          {scored ? "–" : "vs"}
        </span>
        <span className={`team team--away${awayWon ? " team--winner" : homeWon ? " team--loser" : ""}`}>
          {scored && <span className={`team__score${live ? " is-live" : ""}`}>{awayGoals}</span>}
          <Crest team={match.away} />
          <span className="team__name">{match.away.shortName}</span>
        </span>
      </button>
      {onWatchStream && (
        <button
          type="button"
          className="watch-row-btn"
          aria-label={`Watch ${match.home.shortName} vs ${match.away.shortName} stream`}
          title="Watch stream"
          onClick={() => onWatchStream(match)}
        >
          ▶
        </button>
      )}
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
  className = "",
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  className?: string;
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
        className={`modal${wide ? " modal--wide" : ""}${className ? ` ${className}` : ""}`}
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
            className="icon-btn modal__close"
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

export function LiveTicker({ matches }: { matches: MatchItem[] }) {
  const [dismissed, setDismissed] = useState(false);
  const liveMatches = matches.filter((m) => isLive(m.status));

  if (dismissed || liveMatches.length === 0) return null;

  return (
    <div className="live-ticker" role="region" aria-label="Live scores ticker">
      <div className="live-ticker__inner">
        <span className="live-ticker__label">
          <span className="live-ticker__dot" aria-hidden="true" />
          Live
        </span>
        <div className="live-ticker__items">
          {liveMatches.map((m) => (
            <Link key={m.id} className="live-ticker__pill" to={`/?match=${m.id}`}>
              <span className="live-ticker__comp">{m.competition}</span>
              <span>
                {m.home.shortName}{" "}
                <strong>
                  {m.score.fullTime.home ?? 0}–{m.score.fullTime.away ?? 0}
                </strong>{" "}
                {m.away.shortName}
              </span>
              <span className="live-ticker__min">{statusLabel(m)}</span>
            </Link>
          ))}
        </div>
        <button
          type="button"
          className="live-ticker__close"
          aria-label="Hide live ticker"
          onClick={() => setDismissed(true)}
        >
          ×
        </button>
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

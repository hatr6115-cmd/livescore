import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  COMPETITION_BY_CODE,
  isCompetitionCode,
  LEAGUE_FILTER_ORDER,
} from "../../shared/competitions";
import { addDaysKey } from "../../shared/dates";
import {
  type CompetitionCode,
  type HeadToHeadPayload,
  isFinished,
  isLive,
  isUpcoming,
  type MatchDetailPayload,
  type MatchesPayload,
  type MatchItem,
  type MatchPreviewPayload,
  type StatusFilter,
  type StreamMatch,
  type TeamInfo,
  type TeamPreview,
} from "../../shared/types";
import { fetchMatchDetail, fetchMatchHeadToHead, fetchMatchPreview, fetchStreams } from "../api";
import { useGoalAlerts } from "../alerts";
import { useFeed } from "../App";
import { ClubModal } from "../ClubModal";
import { Crest, MatchRow, Modal, SkeletonList, useDocumentTitle } from "../components";
import {
  matchInvolvesFollowedClub,
  useFollowedClubs,
  usePinnedMatches,
} from "../favorites";
import { findMatchingStream, mergeWithLiveFeed } from "../streamMatch";
import { StreamPlayerModal } from "../StreamPlayer";
import {
  dayParts,
  formatDateTime,
  formatLongDate,
  hasScore,
  localDateKey,
  scoreText,
  stageLabel,
  statusLabel,
  timeZoneName,
} from "../format";

const STATUS_TABS: Array<{ id: StatusFilter; label: string }> = [
  { id: "ALL", label: "All" },
  { id: "LIVE", label: "Live" },
  { id: "UPCOMING", label: "Upcoming" },
  { id: "FINISHED", label: "Finished" },
];

function matchesStatus(match: MatchItem, filter: StatusFilter): boolean {
  switch (filter) {
    case "ALL":
      return true;
    case "LIVE":
      return isLive(match.status);
    case "UPCOMING":
      return isUpcoming(match.status);
    case "FINISHED":
      return isFinished(match.status);
  }
}

function DateStrip({
  days,
  value,
  today,
  onChange,
}: {
  days: string[];
  value: string;
  today: string;
  onChange: (day: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const currentIndex = days.indexOf(value);

  const step = (delta: number) => {
    const target = Math.min(days.length - 1, Math.max(0, currentIndex + delta));
    onChange(days[target]);
  };

  useEffect(() => {
    const container = listRef.current;
    const active = container?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (container && active) {
      container.scrollTo({
        left: active.offsetLeft - (container.clientWidth - active.clientWidth) / 2,
        behavior: "smooth",
      });
    }
  }, [value]);

  return (
    <div className="date-strip">
      <button
        type="button"
        className="icon-btn"
        onClick={() => step(-1)}
        disabled={currentIndex <= 0}
        aria-label="Previous day"
      >
        ‹
      </button>
      <div className="date-strip__days" role="group" aria-label="Match dates" ref={listRef}>
        {days.map((day) => {
          const parts = dayParts(day);
          const active = day === value;
          return (
            <button
              key={day}
              type="button"
              className={`day${active ? " is-active" : ""}`}
              aria-pressed={active}
              onClick={() => onChange(day)}
            >
              <span className="day__wd">{day === today ? "Today" : parts.weekday}</span>
              <span className="day__num">{parts.day}</span>
              <span className="day__mo">{parts.month}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="icon-btn"
        onClick={() => step(1)}
        disabled={currentIndex >= days.length - 1}
        aria-label="Next day"
      >
        ›
      </button>
    </div>
  );
}

function FeedNotice({
  payload,
  loading,
  onReload,
}: {
  payload: MatchesPayload | null;
  loading: boolean;
  onReload: () => void;
}) {
  if (!payload || payload.state === "live") {
    return null;
  }

  if (payload.state === "unavailable") {
    return (
      <div className="notice notice--error" role="alert">
        <div>
          <strong>Scores are unavailable right now.</strong>
          <p>{payload.error ?? "The match feed could not be reached."}</p>
        </div>
        <button type="button" className="btn btn--sm" onClick={onReload} disabled={loading}>
          {loading ? "Trying…" : "Try again"}
        </button>
      </div>
    );
  }

  const text =
    payload.state === "demo"
      ? "Demo mode: sample fixtures are shown when no live token is configured."
      : `Showing cached scores${payload.fetchedAt ? ` from ${formatDateTime(payload.fetchedAt)}` : ""}.`;

  return (
    <div className={`notice notice--${payload.state}`}>
      <p>{text}</p>
      <button type="button" className="btn btn--ghost btn--sm" onClick={onReload} disabled={loading}>
        {loading ? "Refreshing…" : "Refresh"}
      </button>
    </div>
  );
}

function sourceLabel(state: MatchesPayload["state"], fetchedAt: string | null): string {
  if (state === "demo") return "Demo data (sample fixtures)";
  const updated = fetchedAt ? ` · updated ${formatDateTime(fetchedAt)}` : "";
  return state === "cached" ? `Football-Data.org · cached${updated}` : `Football-Data.org · live${updated}`;
}

// Lineups and form move while a match is upcoming, so the modal re-checks once a minute.
const PREVIEW_POLL_MS = 60_000;

// Keep polling until both lineups are official, or the match is over.
function previewNeedsPolling(status: MatchItem["status"], preview: MatchPreviewPayload | null): boolean {
  if (status === "FINISHED" || status === "AWARDED" || status === "CANCELLED") return false;
  if (!preview || preview.state !== "live" || !preview.preview) return true;
  return (
    preview.preview.home.lineup.status !== "official" ||
    preview.preview.away.lineup.status !== "official"
  );
}

function LineupColumn({ side }: { side: TeamPreview }) {
  const { lineup } = side;
  return (
    <div className="preview-lineup">
      <div className="preview-lineup__head">
        <strong>{side.team.shortName}</strong>
        {lineup.status !== "unavailable" && (
          <span className={`preview-badge preview-badge--${lineup.status}`}>
            {lineup.status === "official" ? "Official" : "Predicted"}
          </span>
        )}
      </div>
      {lineup.status === "unavailable" ? (
        <p className="muted preview-note">Not available yet.</p>
      ) : (
        <>
          <p className="muted preview-note">
            {lineup.formation ? `Formation ${lineup.formation}` : "Formation not published"}
            {lineup.coach ? ` · ${lineup.coach}` : ""}
            {lineup.status === "predicted"
              ? ` · from last ${lineup.basedOnMatches} ${lineup.basedOnMatches === 1 ? "match" : "matches"}`
              : ""}
          </p>
          <ol className="preview-xi">
            {lineup.startingXI.map((player, idx) => (
              <li key={`${player.name}-${idx}`}>
                <span className="preview-xi__num">{player.shirtNumber ?? ""}</span>
                <span className="preview-xi__name">{player.name}</span>
                {player.position && <span className="preview-xi__pos">{player.position}</span>}
              </li>
            ))}
          </ol>
          {lineup.bench.length > 0 && (
            <>
              <p className="preview-bench-title">Bench</p>
              <p className="muted preview-bench">{lineup.bench.map((p) => p.name).join(", ")}</p>
            </>
          )}
        </>
      )}
    </div>
  );
}

const shortDateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const shortDate = (iso: string): string => shortDateFmt.format(new Date(iso));

function FormColumn({ side }: { side: TeamPreview }) {
  return (
    <div className="preview-form">
      <div className="preview-form__head">
        <strong>{side.team.shortName}</strong>
        {side.form.length > 0 ? (
          <span className="form" aria-label={`Last ${side.form.length}, oldest first: ${side.form.join(", ")}`}>
            {side.form.map((res, idx) => (
              <span key={idx} className={`form-chip form-chip--${res.toLowerCase()}`}>
                {res}
              </span>
            ))}
          </span>
        ) : (
          <span className="muted">No recent results</span>
        )}
      </div>
      {side.recent.length > 0 && (
        <ul className="club-fixtures">
          {side.recent.map((r) => (
            <li key={r.id}>
              <span className="muted">{shortDate(r.utcDate)}</span>
              <span>
                <span className={`form-chip form-chip--${r.result.toLowerCase()}`}>{r.result}</span>{" "}
                {r.home ? "vs" : "at"} {r.opponent.shortName}
              </span>
              <span className="club-fixtures__score">
                {r.goalsFor ?? "–"}–{r.goalsAgainst ?? "–"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MatchDetailModal({
  match,
  payload,
  pinned,
  onTogglePin,
  isClubFollowed,
  onToggleFollowClub,
  onSelectClub,
  matchingStream,
  onWatchStream,
  onClose,
}: {
  match: MatchItem;
  payload: MatchesPayload;
  pinned: boolean;
  onTogglePin: (matchId: number) => void;
  isClubFollowed: (team: TeamInfo) => boolean;
  onToggleFollowClub: (team: TeamInfo) => void;
  onSelectClub: (team: TeamInfo) => void;
  matchingStream: StreamMatch | null;
  onWatchStream: (stream: StreamMatch) => void;
  onClose: () => void;
}) {
  const comp = COMPETITION_BY_CODE[match.competition];
  const scored = hasScore(match);
  const live = isLive(match.status);
  const halfTime = match.score.halfTime;

  const [extra, setExtra] = useState<MatchDetailPayload | null>(null);
  const [h2hPayload, setH2hPayload] = useState<HeadToHeadPayload | null>(null);
  const [loadingExtra, setLoadingExtra] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [preview, setPreview] = useState<MatchPreviewPayload | null>(null);
  const [previewTick, setPreviewTick] = useState(0);

  const handleCopyMatchLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2_000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  useEffect(() => {
    if (payload.state === "demo") {
      setExtra(null);
      setH2hPayload(null);
      return;
    }
    const controller = new AbortController();
    setLoadingExtra(true);
    Promise.all([
      fetchMatchDetail(match.id, controller.signal),
      fetchMatchHeadToHead(match.id, controller.signal),
    ])
      .then(([detailRes, h2hRes]) => {
        if (!controller.signal.aborted) {
          setExtra(detailRes);
          setH2hPayload(h2hRes);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoadingExtra(false);
      });

    return () => controller.abort();
  }, [match.id, payload.state]);

  // Lineups and form: fetched on open, then re-fetched every minute until lineups are official.
  useEffect(() => {
    if (payload.state === "demo") {
      setPreview(null);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    fetchMatchPreview(match.id, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setPreview(res);
        if (previewNeedsPolling(match.status, res)) {
          timer = setTimeout(() => setPreviewTick((t) => t + 1), PREVIEW_POLL_MS);
        }
      })
      .catch(() => {});

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [match.id, match.status, payload.state, previewTick]);

  const detail = extra?.detail ?? null;
  const h2h = h2hPayload?.h2h ?? null;
  const venue = detail?.venue ?? match.venue;
  const showPreview = payload.state !== "demo" && preview?.state !== "demo";
  const teamPreview = preview?.state === "live" ? preview.preview : null;
  const previewFailed = preview?.state === "unavailable";
  const previewPolling = previewNeedsPolling(match.status, preview);

  return (
    <Modal title={comp ? `${comp.name} · ${comp.area}` : "Match"} onClose={onClose}>
      <div className="detail">
        <div className="detail__top">
          <p className="detail__tags">
            {payload.state === "demo" && <span className="tag tag--amber">Sample match</span>}
            <span className={`tag${live ? " tag--live" : ""}`}>{statusLabel(match)}</span>
            {match.matchday !== null && <span className="tag">Matchday {match.matchday}</span>}
            {match.group && <span className="tag">{match.group}</span>}
          </p>
          <button
            type="button"
            className={`btn btn--ghost btn--sm${pinned ? " is-pinned-btn" : ""}`}
            aria-pressed={pinned}
            onClick={() => onTogglePin(match.id)}
          >
            {pinned ? "★ Pinned" : "☆ Pin"}
          </button>
        </div>

        <div className="detail__teams">
          <div className="detail__team">
            <button
              type="button"
              className="detail__team-btn"
              onClick={() => onSelectClub(match.home)}
              title={`View ${match.home.shortName} details`}
            >
              <Crest team={match.home} />
              <span>{match.home.name}</span>
            </button>
            <button
              type="button"
              className={`follow-pill${isClubFollowed(match.home) ? " is-following" : ""}`}
              aria-pressed={isClubFollowed(match.home)}
              onClick={() => onToggleFollowClub(match.home)}
            >
              {isClubFollowed(match.home) ? "♥ Following" : "♡ Follow"}
            </button>
          </div>
          <div className="detail__score">{scoreText(match)}</div>
          <div className="detail__team">
            <button
              type="button"
              className="detail__team-btn"
              onClick={() => onSelectClub(match.away)}
              title={`View ${match.away.shortName} details`}
            >
              <Crest team={match.away} />
              <span>{match.away.name}</span>
            </button>
            <button
              type="button"
              className={`follow-pill${isClubFollowed(match.away) ? " is-following" : ""}`}
              aria-pressed={isClubFollowed(match.away)}
              onClick={() => onToggleFollowClub(match.away)}
            >
              {isClubFollowed(match.away) ? "♥ Following" : "♡ Follow"}
            </button>
          </div>
        </div>

        {detail && detail.goals.length > 0 && (
          <div className="detail__section">
            <h3>Goals</h3>
            <ul className="timeline">
              {detail.goals.map((goal, idx) => (
                <li key={`${goal.minute}-${goal.scorer}-${idx}`}>
                  <span className="timeline__min">
                    {goal.minute !== null
                      ? `${goal.minute}${goal.injuryTime ? `+${goal.injuryTime}` : ""}'`
                      : "•"}
                  </span>
                  <span>
                    <strong>{goal.scorer}</strong>
                    {goal.type === "PENALTY" && " (pen)"}
                    {goal.type === "OWN" && " (OG)"}
                    {goal.assist ? ` · ast. ${goal.assist}` : ""}
                  </span>
                  {goal.team && <span className="muted timeline__team">{goal.team}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {detail && detail.bookings.length > 0 && (
          <div className="detail__section">
            <h3>Cards</h3>
            <ul className="timeline">
              {detail.bookings.map((card, idx) => (
                <li key={`${card.minute}-${card.player}-${idx}`}>
                  <span className="timeline__min">
                    {card.minute !== null ? `${card.minute}'` : "•"}
                  </span>
                  <span>
                    <span className={`card-dot card-dot--${card.card.toLowerCase()}`} aria-hidden="true" />
                    {card.player}
                  </span>
                  {card.team && <span className="muted timeline__team">{card.team}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {showPreview && (
          <div className="detail__section">
            <h3>Lineups</h3>
            {teamPreview ? (
              <div className="preview-lineups">
                <LineupColumn side={teamPreview.home} />
                <LineupColumn side={teamPreview.away} />
              </div>
            ) : (
              <p className="muted preview-note">
                {previewFailed ? "Lineups could not be loaded." : "Loading lineups…"}
              </p>
            )}
            {previewPolling && (
              <p className="muted preview-note">Updates automatically when official lineups are released.</p>
            )}
          </div>
        )}

        {showPreview && (
          <div className="detail__section">
            <h3>Form · last 5</h3>
            {teamPreview ? (
              <div className="preview-form-grid">
                <FormColumn side={teamPreview.home} />
                <FormColumn side={teamPreview.away} />
              </div>
            ) : (
              <p className="muted preview-note">
                {previewFailed ? "Form could not be loaded." : "Loading form…"}
              </p>
            )}
          </div>
        )}

        {h2h && h2h.numberOfMatches > 0 && (
          <div className="detail__section">
            <h3>Head-to-Head ({h2h.numberOfMatches} meetings)</h3>
            <div className="h2h-stats">
              <span>
                <strong>{h2h.homeWins}</strong> {match.home.shortName}
              </span>
              <span className="muted">
                <strong>{h2h.draws}</strong> Draws
              </span>
              <span>
                <strong>{h2h.awayWins}</strong> {match.away.shortName}
              </span>
            </div>
            {h2h.recentMatches.length > 0 && (
              <ul className="club-fixtures">
                {h2h.recentMatches.map((m) => (
                  <li key={m.id}>
                    <span className="muted">{formatDateTime(m.utcDate).split(",")[0]}</span>
                    <span>
                      {m.home.shortName} vs {m.away.shortName}
                    </span>
                    <span className="club-fixtures__score">{scoreText(m)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <dl className="detail__facts">
          <div>
            <dt>Kick-off</dt>
            <dd>
              {formatDateTime(match.utcDate)}{" "}
              <span className="muted">({timeZoneName()})</span>
            </dd>
          </div>
          {venue && (
            <div>
              <dt>Venue</dt>
              <dd>{venue}</dd>
            </div>
          )}
          {detail?.attendance !== null && detail?.attendance !== undefined && (
            <div>
              <dt>Attendance</dt>
              <dd>{detail.attendance.toLocaleString()}</dd>
            </div>
          )}
          {detail && detail.referees.length > 0 && (
            <div>
              <dt>Officials</dt>
              <dd>{detail.referees.join(", ")}</dd>
            </div>
          )}
          {match.stage && (
            <div>
              <dt>Stage</dt>
              <dd>{stageLabel(match.stage)}</dd>
            </div>
          )}
          {scored && halfTime && (
            <div>
              <dt>Half-time</dt>
              <dd>
                {halfTime.home} – {halfTime.away}
              </dd>
            </div>
          )}
          <div>
            <dt>Source</dt>
            <dd>
              {sourceLabel(payload.state, payload.fetchedAt)}
              {loadingExtra ? " · loading events…" : ""}
            </dd>
          </div>
        </dl>

        <div className="detail__actions">
          {matchingStream && (
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => onWatchStream(matchingStream)}
            >
              ▶ Watch stream
            </button>
          )}
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={handleCopyMatchLink}
          >
            {copiedLink ? "✓ Link copied" : "Share link"}
          </button>
          <Link className="btn btn--ghost btn--sm" to={`/table?competition=${match.competition}`} onClick={onClose}>
            View {comp?.shortName ?? match.competition} table
          </Link>
        </div>

        {payload.state === "demo" && (
          <p className="detail__note">
            This is sample data generated for the demo. It is not a real fixture or result.
          </p>
        )}
      </div>
    </Modal>
  );
}

export function ScoresPage() {
  useDocumentTitle("Eddysports — Scores");
  const { payload, loading, reload } = useFeed();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialComp = searchParams.get("competition")?.toUpperCase() ?? "";
  const initialTeam = searchParams.get("team") ?? "";

  const [competition, setCompetition] = useState<"ALL" | CompetitionCode>(
    isCompetitionCode(initialComp) ? initialComp : "ALL",
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [query, setQuery] = useState(initialTeam);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [myTeamsOnly, setMyTeamsOnly] = useState(false);
  const [activeMatchId, setActiveMatchId] = useState<number | null>(() => {
    const raw = Number(searchParams.get("match"));
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  });
  const [activeClub, setActiveClub] = useState<{
    team: TeamInfo;
    competition: CompetitionCode;
  } | null>(null);
  const [streams, setStreams] = useState<StreamMatch[]>([]);
  const [activeStreamId, setActiveStreamId] = useState<string | null>(() =>
    searchParams.get("stream"),
  );

  const openMatch = (match: MatchItem | null) => {
    const id = match?.id ?? null;
    setActiveMatchId(id);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("match", String(id));
        else next.delete("match");
        return next;
      },
      { replace: true },
    );
  };

  const openStream = (streamId: string | null) => {
    setActiveStreamId(streamId);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (streamId) next.set("stream", streamId);
        else next.delete("stream");
        return next;
      },
      { replace: true },
    );
  };

  const activeMatch = useMemo(
    () => (activeMatchId ? (payload?.matches ?? []).find((m) => m.id === activeMatchId) ?? null : null),
    [activeMatchId, payload],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchStreams(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res.matches.length > 0) {
          setStreams(res.matches);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const mergedStreams = useMemo(
    () => streams.map((s) => mergeWithLiveFeed(s, payload?.matches ?? [])),
    [streams, payload],
  );

  const activeStream = useMemo(
    () => (activeStreamId ? mergedStreams.find((s) => s.id === activeStreamId) ?? null : null),
    [mergedStreams, activeStreamId],
  );

  const streamForMatch = (m: MatchItem): StreamMatch | null =>
    findMatchingStream(m, mergedStreams);

  const { pinnedIds, isPinned, togglePin } = usePinnedMatches();
  const { followedClubs, isClubFollowed, toggleFollowClub } = useFollowedClubs();
  const { alertsEnabled, toggleAlerts, isGoalFlash } = useGoalAlerts(
    payload?.matches ?? [],
    pinnedIds,
    followedClubs,
  );

  useEffect(() => {
    const compParam = searchParams.get("competition")?.toUpperCase() ?? "";
    const teamParam = searchParams.get("team") ?? "";
    if (isCompetitionCode(compParam)) {
      setCompetition(compParam);
    }
    if (teamParam) {
      setQuery(teamParam);
    }
  }, [searchParams]);

  const today = payload?.today ?? localDateKey(Date.now());
  const days = useMemo(
    () => Array.from({ length: 7 }, (_, idx) => addDaysKey(today, idx - 2)),
    [today],
  );
  const activeDay = selectedDay && days.includes(selectedDay) ? selectedDay : today;

  const dayMatches = useMemo(() => {
    const all = payload?.matches ?? [];
    if (query.trim() !== "" || pinnedOnly) {
      // When searching or viewing pinned matches, show matches on the selected day
      // unless user explicitly searches across the loaded window? Keep day-consistent or search across day!
      // Keeping dayMatches preserves tab counts & date strip intuition.
      return all.filter((m) => localDateKey(Date.parse(m.utcDate)) === activeDay);
    }
    return all.filter((m) => localDateKey(Date.parse(m.utcDate)) === activeDay);
  }, [payload, activeDay, query, pinnedOnly]);

  const compFiltered = useMemo(
    () =>
      competition === "ALL"
        ? dayMatches
        : dayMatches.filter((m) => m.competition === competition),
    [dayMatches, competition],
  );

  const searchAndPinFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return compFiltered.filter((m) => {
      if (pinnedOnly && !isPinned(m.id)) return false;
      if (myTeamsOnly && !matchInvolvesFollowedClub(m, followedClubs)) return false;
      if (!q) return true;
      const compName = COMPETITION_BY_CODE[m.competition]?.name.toLowerCase() ?? "";
      return (
        m.home.name.toLowerCase().includes(q) ||
        m.home.shortName.toLowerCase().includes(q) ||
        m.away.name.toLowerCase().includes(q) ||
        m.away.shortName.toLowerCase().includes(q) ||
        compName.includes(q)
      );
    });
  }, [compFiltered, query, pinnedOnly, myTeamsOnly, followedClubs, isPinned]);

  const visibleMatches = useMemo(
    () => searchAndPinFiltered.filter((m) => matchesStatus(m, statusFilter)),
    [searchAndPinFiltered, statusFilter],
  );

  const liveNowMatches = useMemo(() => {
    if (statusFilter !== "ALL") return [];
    return visibleMatches
      .filter((m) => isLive(m.status))
      .sort((a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate));
  }, [visibleMatches, statusFilter]);

  const myTeamsMatches = useMemo(() => {
    if (statusFilter !== "ALL" || myTeamsOnly || followedClubs.length === 0) return [];
    return visibleMatches
      .filter((m) => !isLive(m.status) && matchInvolvesFollowedClub(m, followedClubs))
      .sort((a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate));
  }, [visibleMatches, statusFilter, myTeamsOnly, followedClubs]);

  const grouped = useMemo(() => {
    const excludedIds = new Set<number>([
      ...liveNowMatches.map((m) => m.id),
      ...myTeamsMatches.map((m) => m.id),
    ]);
    const remaining =
      excludedIds.size > 0
        ? visibleMatches.filter((m) => !excludedIds.has(m.id))
        : visibleMatches;

    return LEAGUE_FILTER_ORDER.map((code) => COMPETITION_BY_CODE[code]).map((comp) => ({
      comp,
      matches: remaining.filter((m) => m.competition === comp.code),
    })).filter((g) => g.matches.length > 0);
  }, [visibleMatches, liveNowMatches, myTeamsMatches]);

  const nextMatchDay = useMemo(() => {
    const all = payload?.matches ?? [];
    const candidateDays = days.filter((d) => {
      if (d === activeDay) return false;
      return all.some(
        (m) =>
          localDateKey(Date.parse(m.utcDate)) === d &&
          (competition === "ALL" || m.competition === competition),
      );
    });
    return (
      candidateDays.find((d) => d > activeDay) ??
      candidateDays[candidateDays.length - 1] ??
      null
    );
  }, [payload, days, activeDay, competition]);

  const counts = useMemo(
    () => ({
      ALL: searchAndPinFiltered.length,
      LIVE: searchAndPinFiltered.filter((m) => isLive(m.status)).length,
      UPCOMING: searchAndPinFiltered.filter((m) => isUpcoming(m.status)).length,
      FINISHED: searchAndPinFiltered.filter((m) => isFinished(m.status)).length,
    }),
    [searchAndPinFiltered],
  );

  const pinnedCountOnDay = useMemo(
    () => compFiltered.filter((m) => isPinned(m.id)).length,
    [compFiltered, isPinned],
  );

  const myTeamsCountOnDay = useMemo(
    () => compFiltered.filter((m) => matchInvolvesFollowedClub(m, followedClubs)).length,
    [compFiltered, followedClubs],
  );

  const isInitialLoading = !payload && loading;
  const isUnavailable = payload?.state === "unavailable";
  const hasFilters =
    competition !== "ALL" ||
    statusFilter !== "ALL" ||
    activeDay !== today ||
    query.trim() !== "" ||
    pinnedOnly ||
    myTeamsOnly;

  const resetFilters = () => {
    setCompetition("ALL");
    setStatusFilter("ALL");
    setSelectedDay(today);
    setQuery("");
    setPinnedOnly(false);
    setMyTeamsOnly(false);
    setSearchParams({});
  };

  return (
    <>
      <div className="container scores-title">
        <h1>Scores</h1>
        <p className="muted">{sourceLabel(payload?.state ?? "live", payload?.fetchedAt ?? null)}</p>
      </div>

      <div className="container">
        <FeedNotice payload={payload} loading={loading} onReload={() => reload(true)} />

        {!isUnavailable && (
          <>
            <section className="controls" aria-label="Match filters">
              <div className="toolbar">
                <div className="search-box">
                  <label className="sr-only" htmlFor="match-search">
                    Search team or league
                  </label>
                  <input
                    id="match-search"
                    type="search"
                    className="search-input"
                    placeholder="Search team or competition…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      type="button"
                      className="search-clear"
                      aria-label="Clear search"
                      onClick={() => setQuery("")}
                    >
                      ×
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className={`chip chip--pin${pinnedOnly ? " is-active" : ""}`}
                  aria-pressed={pinnedOnly}
                  onClick={() => setPinnedOnly((v) => !v)}
                >
                  ★ Pinned ({pinnedCountOnDay}
                  {pinnedIds.length > pinnedCountOnDay ? `/${pinnedIds.length}` : ""})
                </button>
                <button
                  type="button"
                  className={`chip chip--teams${myTeamsOnly ? " is-active" : ""}`}
                  aria-pressed={myTeamsOnly}
                  onClick={() => setMyTeamsOnly((v) => !v)}
                >
                  ♥ My Teams ({myTeamsCountOnDay})
                </button>
                <button
                  type="button"
                  className={`chip${alertsEnabled ? " is-active" : ""}`}
                  aria-pressed={alertsEnabled}
                  title={
                    pinnedIds.length > 0 || followedClubs.length > 0
                      ? "Notify on goals in your pinned matches & followed clubs"
                      : "Notify on goals in live matches"
                  }
                  onClick={toggleAlerts}
                >
                  {alertsEnabled ? "🔔 Alerts on" : "🔕 Alerts"}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => reload(true)}
                  disabled={loading}
                >
                  {loading ? "Syncing…" : "Refresh"}
                </button>
              </div>

              <div className="chips" role="group" aria-label="Filter by competition">
                <button
                  type="button"
                  className={`chip${competition === "ALL" ? " is-active" : ""}`}
                  aria-pressed={competition === "ALL"}
                  onClick={() => setCompetition("ALL")}
                >
                  All leagues
                </button>
                {LEAGUE_FILTER_ORDER.map((code) => (
                  <button
                    key={code}
                    type="button"
                    className={`chip${competition === code ? " is-active" : ""}`}
                    aria-pressed={competition === code}
                    onClick={() => setCompetition(code)}
                  >
                    {COMPETITION_BY_CODE[code].shortName}
                  </button>
                ))}
              </div>

              <DateStrip
                days={days}
                value={activeDay}
                today={today}
                onChange={setSelectedDay}
              />

              <div className="tabs" role="group" aria-label="Filter by status">
                {STATUS_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`tab${statusFilter === tab.id ? " is-active" : ""}`}
                    aria-pressed={statusFilter === tab.id}
                    onClick={() => setStatusFilter(tab.id)}
                  >
                    {tab.label}
                    <span className="tab__count">{counts[tab.id]}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="matches" aria-busy={isInitialLoading}>
              <h2 className="section-title">
                {formatLongDate(activeDay)}
                {activeDay === today ? " · Today" : ""}
              </h2>
              <p className="matches__count" role="status">
                {isInitialLoading
                  ? "Loading matches…"
                  : `${visibleMatches.length} ${visibleMatches.length === 1 ? "match" : "matches"}`}
              </p>

              {isInitialLoading ? (
                <SkeletonList />
              ) : liveNowMatches.length > 0 || myTeamsMatches.length > 0 || grouped.length > 0 ? (
                <>
                  {liveNowMatches.length > 0 && (
                    <section className="group group--live" aria-label="Live now">
                      <header className="group__head">
                        <h3>Live Now</h3>
                        <span className="muted">In play</span>
                        <span className="tag tag--live">{liveNowMatches.length}</span>
                      </header>
                      {liveNowMatches.map((match) => {
                        const s = streamForMatch(match);
                        return (
                          <MatchRow
                            key={match.id}
                            match={match}
                            onOpen={openMatch}
                            pinned={isPinned(match.id)}
                            onTogglePin={togglePin}
                            goalFlash={isGoalFlash(match.id)}
                            onWatchStream={s ? () => openStream(s.id) : undefined}
                          />
                        );
                      })}
                    </section>
                  )}
                  {myTeamsMatches.length > 0 && (
                    <section className="group group--teams" aria-label="My teams">
                      <header className="group__head">
                        <h3>My Teams</h3>
                        <span className="muted">Followed clubs</span>
                        <span className="tag tag--amber">{myTeamsMatches.length}</span>
                      </header>
                      {myTeamsMatches.map((match) => {
                        const s = streamForMatch(match);
                        return (
                          <MatchRow
                            key={match.id}
                            match={match}
                            onOpen={openMatch}
                            pinned={isPinned(match.id)}
                            onTogglePin={togglePin}
                            goalFlash={isGoalFlash(match.id)}
                            onWatchStream={s ? () => openStream(s.id) : undefined}
                          />
                        );
                      })}
                    </section>
                  )}
                  {grouped.map(({ comp, matches }) => (
                    <section key={comp.code} className="group" aria-label={comp.name}>
                      <header className="group__head">
                        <h3>{comp.name}</h3>
                        <span className="muted">{comp.area}</span>
                        <span className="tag">{comp.code}</span>
                      </header>
                      {matches.map((match) => {
                        const s = streamForMatch(match);
                        return (
                          <MatchRow
                            key={match.id}
                            match={match}
                            onOpen={openMatch}
                            pinned={isPinned(match.id)}
                            onTogglePin={togglePin}
                            goalFlash={isGoalFlash(match.id)}
                            onWatchStream={s ? () => openStream(s.id) : undefined}
                          />
                        );
                      })}
                    </section>
                  ))}
                </>
              ) : (
                <div className="empty">
                  <h3>No matches to show</h3>
                  <p>Nothing matches these filters on {formatLongDate(activeDay)}.</p>
                  <div className="empty__actions">
                    {nextMatchDay && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => setSelectedDay(nextMatchDay)}
                      >
                        Jump to {formatLongDate(nextMatchDay)}
                      </button>
                    )}
                    {hasFilters && (
                      <button type="button" className="btn btn--ghost btn--sm" onClick={resetFilters}>
                        Reset filters
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {activeMatch && payload && (
        <MatchDetailModal
          key={activeMatch.id}
          match={activeMatch}
          payload={payload}
          pinned={isPinned(activeMatch.id)}
          onTogglePin={togglePin}
          isClubFollowed={isClubFollowed}
          onToggleFollowClub={toggleFollowClub}
          matchingStream={streamForMatch(activeMatch)}
          onWatchStream={(s) => {
            openMatch(null);
            openStream(s.id);
          }}
          onSelectClub={(team) => {
            const comp = activeMatch.competition;
            openMatch(null);
            setActiveClub({ team, competition: comp });
          }}
          onClose={() => openMatch(null)}
        />
      )}

      {activeStream && (
        <StreamPlayerModal
          match={activeStream}
          onClose={() => openStream(null)}
        />
      )}

      {activeClub && (
        <ClubModal
          team={activeClub.team}
          competition={activeClub.competition}
          feedMatches={payload?.matches ?? []}
          followed={isClubFollowed(activeClub.team)}
          onToggleFollow={toggleFollowClub}
          onClose={() => setActiveClub(null)}
        />
      )}
    </>
  );
}

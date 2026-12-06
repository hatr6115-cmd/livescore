import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  COMPETITIONS,
  COMPETITION_BY_CODE,
  isCompetitionCode,
} from "../../shared/competitions";
import { addDaysKey } from "../../shared/dates";
import {
  type CompetitionCode,
  isFinished,
  isLive,
  isUpcoming,
  type MatchesPayload,
  type MatchItem,
  type StatusFilter,
  type StreamMatch,
  type TeamInfo,
} from "../../shared/types";
import { fetchStreams } from "../api";
import { useGoalAlerts } from "../alerts";
import { useFeed } from "../App";
import { ClubModal } from "../ClubModal";
import { Crest, MatchRow, SkeletonList, useDocumentTitle } from "../components";
import {
  matchInvolvesFollowedClub,
  useFollowedClubs,
  usePinnedMatches,
} from "../favorites";
import { MatchDetailModal } from "../MatchDetailModal";
import { findMatchingStream, mergeWithLiveFeed } from "../streamMatch";
import { StreamPlayerModal } from "../StreamPlayer";
import {
  dayParts,
  formatDateTime,
  formatLongDate,
  hasScore,
  localDateKey,
  scoreText,
  statusLabel,
  statusText,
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

function FeaturedMatch({
  match,
  demo,
  onOpen,
}: {
  match: MatchItem;
  demo: boolean;
  onOpen: (match: MatchItem) => void;
}) {
  const live = isLive(match.status);
  const scored = hasScore(match);
  const label = `Featured match: ${match.home.name} ${scored ? scoreText(match) : "versus"} ${match.away.name}, ${statusText(match)}`;

  return (
    <button
      type="button"
      className={`featured${live ? " featured--live" : ""}`}
      onClick={() => onOpen(match)}
      aria-label={label}
    >
      <span className="featured__top">
        <span className="tag tag--amber">Featured</span>
        {demo && <span className="tag">Sample match</span>}
        {live && <span className="tag tag--live">Live</span>}
      </span>
      <span className="featured__comp">{COMPETITION_BY_CODE[match.competition]?.name}</span>
      <span className="featured__teams">
        <span className="featured__team">
          <Crest team={match.home} />
          <span className="featured__team-name">{match.home.name}</span>
          {scored && (
            <span className={`featured__team-score${live ? " is-live" : ""}`}>
              {match.score.fullTime.home}
            </span>
          )}
        </span>
        <span className="featured__team">
          <Crest team={match.away} />
          <span className="featured__team-name">{match.away.name}</span>
          {scored && (
            <span className={`featured__team-score${live ? " is-live" : ""}`}>
              {match.score.fullTime.away}
            </span>
          )}
        </span>
      </span>
      <span className="featured__meta">
        {statusLabel(match)} · {formatDateTime(match.utcDate)}
      </span>
    </button>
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
  const days = useMemo(() => {
    const start = payload?.windowStart ?? addDaysKey(today, -21);
    const end = payload?.windowEnd ?? addDaysKey(today, 4);
    const list: string[] = [];
    for (let d = start; d <= end && list.length < 35; d = addDaysKey(d, 1)) {
      list.push(d);
    }
    return list;
  }, [payload?.windowStart, payload?.windowEnd, today]);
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

    return COMPETITIONS.map((comp) => ({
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

  const featured = useMemo(() => {
    const sorted = [...compFiltered].sort(
      (a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate),
    );
    return sorted.find((m) => isLive(m.status)) ?? sorted[0] ?? null;
  }, [compFiltered]);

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
      <section className="hero">
        <div className="hero__bg" aria-hidden="true" />
        <div className="hero__content">
          <div className="hero__copy">
            <p className="eyebrow">Six competitions · one matchday view</p>
            <h1>Every kickoff, one Eddysports.</h1>
            <p className="lede">
              Scores, fixtures and official highlights from the Premier League, Champions
              League, LaLiga, Serie A, Bundesliga and Ligue 1.
            </p>
          </div>
          {featured && (
            <FeaturedMatch
              match={featured}
              demo={payload?.state === "demo"}
              onOpen={openMatch}
            />
          )}
        </div>
      </section>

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
                {COMPETITIONS.map((comp) => (
                  <button
                    key={comp.code}
                    type="button"
                    className={`chip${competition === comp.code ? " is-active" : ""}`}
                    aria-pressed={competition === comp.code}
                    onClick={() => setCompetition(comp.code)}
                  >
                    {comp.shortName}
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

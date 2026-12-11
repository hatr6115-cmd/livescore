import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { COMPETITION_BY_CODE } from "../shared/competitions";
import { getGoalTimelineState } from "../shared/goal-timeline";
import {
  type ClubDetail,
  type HeadToHeadPayload,
  isFinished,
  isLive,
  isUpcoming,
  type MatchDetailPayload,
  type MatchesPayload,
  type MatchItem,
  type StandingRow,
  type StreamMatch,
  type TeamInfo,
} from "../shared/types";
import { embedUrl, type VideoItem, VIDEOS, watchUrl } from "../shared/videos";
import {
  fetchClubDetail,
  fetchMatchDetail,
  fetchMatchHeadToHead,
  fetchStandings,
  fetchVideos,
} from "./api";
import { PitchLineup } from "./PitchLineup";
import { Crest, Modal } from "./components";
import {
  formatDateTime,
  formatPublished,
  hasScore,
  scoreText,
  stageLabel,
  statusLabel,
  timeZoneName,
} from "./format";

type DetailTab = "overview" | "lineups" | "form" | "highlight";

function matchesTeam(team: TeamInfo, candidate: TeamInfo): boolean {
  if (team.id && candidate.id && team.id === candidate.id) return true;
  const sn = team.shortName.toLowerCase();
  const n = team.name.toLowerCase();
  return (
    candidate.shortName.toLowerCase() === sn ||
    candidate.name.toLowerCase() === n ||
    candidate.shortName.toLowerCase() === n ||
    candidate.name.toLowerCase() === sn
  );
}

function matchDedupeKey(m: MatchItem): string {
  const day = (m.utcDate || "").slice(0, 10);
  const a = (m.home.shortName || m.home.name).toLowerCase().slice(0, 6);
  const b = (m.away.shortName || m.away.name).toLowerCase().slice(0, 6);
  return `${day}|${[a, b].sort().join("|")}`;
}

function collectTeamHistoryAndNext(
  team: TeamInfo,
  club: ClubDetail | null,
  detailLastFive: MatchItem[] | undefined,
  feedMatches: MatchItem[],
  currentMatchId: number,
  currentKickoffMs: number,
) {
  const bySignature = new Map<string, MatchItem>();

  const pushMatch = (m: MatchItem) => {
    if (m.id === currentMatchId) return;
    const key = matchDedupeKey(m);
    if (!bySignature.has(key)) {
      bySignature.set(key, m);
    }
  };

  if (detailLastFive && detailLastFive.length > 0) {
    for (const m of detailLastFive) pushMatch(m);
  }
  if (club) {
    for (const m of club.matches) pushMatch(m);
  }
  for (const m of feedMatches) {
    if (matchesTeam(team, m.home) || matchesTeam(team, m.away)) {
      pushMatch(m);
    }
  }

  const all = Array.from(bySignature.values());

  const lastFive = all
    .filter((m) => isFinished(m.status) && Date.parse(m.utcDate) <= currentKickoffMs + 86_400_000)
    .sort((a, b) => Date.parse(b.utcDate) - Date.parse(a.utcDate))
    .slice(0, 5);

  const upcomingMatches = all
    .filter((m) => isUpcoming(m.status) && Date.parse(m.utcDate) >= currentKickoffMs)
    .sort((a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate));

  return { lastFive, nextMatch: upcomingMatches[0] ?? null };
}

function teamResultChip(match: MatchItem, team: TeamInfo): "W" | "D" | "L" | null {
  const h = match.score.fullTime.home;
  const a = match.score.fullTime.away;
  if (h === null || a === null) return null;
  const isHome = matchesTeam(team, match.home);
  const gf = isHome ? h : a;
  const ga = isHome ? a : h;
  return gf > ga ? "W" : gf === ga ? "D" : "L";
}

export function MatchDetailModal({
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
  const upcoming = isUpcoming(match.status);
  const halfTime = match.score.halfTime;

  const [tab, setTab] = useState<DetailTab>("overview");
  const [extra, setExtra] = useState<MatchDetailPayload | null>(null);
  const [h2hPayload, setH2hPayload] = useState<HeadToHeadPayload | null>(null);
  const [homeClub, setHomeClub] = useState<ClubDetail | null>(null);
  const [awayClub, setAwayClub] = useState<ClubDetail | null>(null);
  const [tableRows, setTableRows] = useState<StandingRow[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>(VIDEOS);
  const [loadingExtra, setLoadingExtra] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let detailInFlight = false;
    setExtra(null);
    setH2hPayload(null);
    setHomeClub(null);
    setAwayClub(null);
    setTableRows([]);

    const loadDetail = async (showLoading = false) => {
      if (detailInFlight) return;
      detailInFlight = true;
      if (showLoading) setLoadingExtra(true);
      try {
        const result = await fetchMatchDetail(match.id, controller.signal, live);
        if (!controller.signal.aborted) setExtra(result);
      } catch {
        // Keep the last successful detail response if a refresh fails
      } finally {
        detailInFlight = false;
        if (showLoading && !controller.signal.aborted) setLoadingExtra(false);
      }
    };

    fetchVideos(controller.signal)
      .then((v) => {
        if (!controller.signal.aborted) setVideos(v.videos);
      })
      .catch(() => {});

    fetchStandings(match.competition, controller.signal)
      .then((s) => {
        if (!controller.signal.aborted) {
          const rows = s.tables.find((t) => t.competition === match.competition)?.table ?? [];
          setTableRows(rows);
        }
      })
      .catch(() => {});

    if (payload.state === "demo") {
      setExtra(null);
      setH2hPayload(null);
      setHomeClub(null);
      setAwayClub(null);
      setLoadingExtra(false);
      return () => controller.abort();
    }

    void loadDetail(true);
    const detailInterval = live
      ? window.setInterval(() => void loadDetail(), 15_000)
      : null;

    Promise.all([
      fetchMatchHeadToHead(match.id, controller.signal),
      match.home.id ? fetchClubDetail(match.home.id, controller.signal) : Promise.resolve(null),
      match.away.id ? fetchClubDetail(match.away.id, controller.signal) : Promise.resolve(null),
    ])
      .then(([h2hRes, homeRes, awayRes]) => {
        if (controller.signal.aborted) return;
        setH2hPayload(h2hRes);
        setHomeClub(homeRes?.club ?? null);
        setAwayClub(awayRes?.club ?? null);
      })
      .catch(() => {});

    return () => {
      controller.abort();
      if (detailInterval !== null) window.clearInterval(detailInterval);
    };
  }, [match.id, match.competition, match.home.id, match.away.id, payload.state, live]);

  const handleCopyMatchLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2_000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const detail = extra?.detail ?? null;
  const h2h = h2hPayload?.h2h ?? null;
  const venue = detail?.venue ?? match.venue ?? homeClub?.venue ?? null;
  const goals = useMemo(
    () =>
      [...(detail?.goals ?? [])].sort(
        (a, b) => (a.minute ?? Number.POSITIVE_INFINITY) - (b.minute ?? Number.POSITIVE_INFINITY),
      ),
    [detail?.goals],
  );
  const goalTimelineState = getGoalTimelineState(match, extra, {
    loading: loadingExtra,
    demoMode: payload.state === "demo",
  });
  const goalTimelineMessage = (() => {
    switch (goalTimelineState) {
      case "loading":
        return "Loading scorer details…";
      case "sample":
        return "Sample fixtures do not include reliable scorer details.";
      case "unavailable":
        return "Match event details could not be loaded, so scorer information is unavailable. Please try again later.";
      case "updating":
        return "No goal events have arrived yet. This timeline refreshes automatically every 15 seconds during the match.";
      case "no-goals":
        return "No goals were recorded in this match.";
      case "incomplete":
        return live
          ? "Some goals shown in the score do not have matching scorer events yet. This timeline refreshes automatically every 15 seconds."
          : "The final score includes goals, but the match feed did not provide all scorer events.";
      case "available":
        return "Goal events are available.";
    }
  })();

  const homeStanding = useMemo(
    () => tableRows.find((r) => matchesTeam(match.home, r.team)) ?? null,
    [tableRows, match.home],
  );
  const awayStanding = useMemo(
    () => tableRows.find((r) => matchesTeam(match.away, r.team)) ?? null,
    [tableRows, match.away],
  );

  const kickoffMs = Date.parse(match.utcDate);
  const homeFormInfo = useMemo(
    () =>
      collectTeamHistoryAndNext(
        match.home,
        homeClub,
        detail?.homeLastFive,
        payload.matches,
        match.id,
        kickoffMs,
      ),
    [match.home, homeClub, detail?.homeLastFive, payload.matches, match.id, kickoffMs],
  );
  const awayFormInfo = useMemo(
    () =>
      collectTeamHistoryAndNext(
        match.away,
        awayClub,
        detail?.awayLastFive,
        payload.matches,
        match.id,
        kickoffMs,
      ),
    [match.away, awayClub, detail?.awayLastFive, payload.matches, match.id, kickoffMs],
  );

  const matchedHighlight = useMemo(() => {
    const hShort = match.home.shortName.toLowerCase();
    const aShort = match.away.shortName.toLowerCase();
    const cShort = (comp?.shortName ?? "").toLowerCase();
    return (
      videos.find((v) => {
        const t = v.title.toLowerCase();
        return t.includes(hShort) && t.includes(aShort);
      }) ??
      videos.find((v) => {
        const t = v.title.toLowerCase();
        return t.includes(hShort) || t.includes(aShort);
      }) ??
      videos.find((v) => v.competition.toLowerCase() === cShort) ??
      videos[0] ??
      null
    );
  }, [videos, match.home.shortName, match.away.shortName, comp]);

  return (
    <Modal title={comp ? `${comp.name} · ${comp.area}` : "Match"} onClose={onClose} wide>
      <div className="detail">
        <div className="detail__top">
          <p className="detail__tags">
            {payload.state === "demo" && <span className="tag tag--amber">Sample match</span>}
            <span className={`tag${live ? " tag--live" : ""}`}>{statusLabel(match)}</span>
            {match.matchday !== null && <span className="tag">Matchday {match.matchday}</span>}
            {match.group && <span className="tag">{match.group}</span>}
          </p>
          <div className="detail__top-btns">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={handleCopyMatchLink}
            >
              {copiedLink ? "✓ Copied" : "Share"}
            </button>
            <button
              type="button"
              className={`btn btn--ghost btn--sm${pinned ? " is-pinned-btn" : ""}`}
              aria-pressed={pinned}
              onClick={() => onTogglePin(match.id)}
            >
              {pinned ? "★ Pinned" : "☆ Pin"}
            </button>
          </div>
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
            {homeStanding && (
              <span className="muted detail__pos">
                #{homeStanding.position} · {homeStanding.points} pts
              </span>
            )}
            <button
              type="button"
              className={`follow-pill${isClubFollowed(match.home) ? " is-following" : ""}`}
              aria-pressed={isClubFollowed(match.home)}
              onClick={() => onToggleFollowClub(match.home)}
            >
              {isClubFollowed(match.home) ? "♥ Following" : "♡ Follow"}
            </button>
          </div>

          <div className="detail__score-col">
            <div className={`detail__score${live ? " live-text" : ""}`}>{scoreText(match)}</div>
            {scored && halfTime && (
              <span className="muted detail__ht">
                HT {halfTime.home} – {halfTime.away}
              </span>
            )}
          </div>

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
            {awayStanding && (
              <span className="muted detail__pos">
                #{awayStanding.position} · {awayStanding.points} pts
              </span>
            )}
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

        <div className="tabs detail-tabs" role="group" aria-label="Match sections">
          <button
            type="button"
            className={`tab${tab === "overview" ? " is-active" : ""}`}
            aria-pressed={tab === "overview"}
            onClick={() => setTab("overview")}
          >
            Overview
          </button>
          <button
            type="button"
            className={`tab${tab === "lineups" ? " is-active" : ""}`}
            aria-pressed={tab === "lineups"}
            onClick={() => setTab("lineups")}
          >
            Lineups & Bench
          </button>
          <button
            type="button"
            className={`tab${tab === "form" ? " is-active" : ""}`}
            aria-pressed={tab === "form"}
            onClick={() => setTab("form")}
          >
            Last 5 & Next
          </button>
          <button
            type="button"
            className={`tab${tab === "highlight" ? " is-active" : ""}`}
            aria-pressed={tab === "highlight"}
            onClick={() => setTab("highlight")}
          >
            Highlight
          </button>
        </div>

        {tab === "overview" && (
          <>
            {(live || isFinished(match.status)) && (
              <section className="detail__section goal-events" aria-live={live ? "polite" : undefined}>
                <div className="goal-events__head">
                  <div>
                    <h3>Goal timeline</h3>
                    <p className="goal-events__sub">
                      {goals.length === 1 ? "1 goal recorded" : `${goals.length} goals recorded`}
                    </p>
                  </div>
                  {live && (
                    <span className="goal-events__live">
                      <span className="live-ticker__dot" aria-hidden="true" />
                      Live updates
                    </span>
                  )}
                </div>
                {goals.length > 0 ? (
                  <>
                    <ul className="timeline goal-events__list">
                      {goals.map((goal, idx) => (
                        <li
                          className={`goal-event${live && idx === goals.length - 1 ? " goal-event--latest" : ""}`}
                          key={`${goal.minute}-${goal.scorer}-${idx}`}
                        >
                          <span className="timeline__min">
                            {goal.minute !== null
                              ? `${goal.minute}${goal.injuryTime ? `+${goal.injuryTime}` : ""}'`
                              : "•"}
                          </span>
                          <span className="goal-event__details">
                            <strong>{goal.scorer.trim() || "Scorer not identified"}</strong>
                            <span className="muted goal-event__notes">
                              {goal.type === "PENALTY" && "Penalty"}
                              {goal.type === "OWN" && "Own goal"}
                              {goal.assist ? `${goal.type === "PENALTY" || goal.type === "OWN" ? " · " : ""}Assist: ${goal.assist}` : ""}
                            </span>
                          </span>
                          {goal.team && <span className="muted timeline__team">{goal.team}</span>}
                        </li>
                      ))}
                    </ul>
                    {goalTimelineState === "incomplete" && (
                      <p className="goal-events__empty">{goalTimelineMessage}</p>
                    )}
                    {goalTimelineState !== "incomplete" &&
                      goals.some((goal) => !goal.scorer.trim()) && (
                        <p className="goal-events__empty">
                          One or more scorer names were not supplied by the match feed.
                        </p>
                      )}
                  </>
                ) : (
                  <p className="goal-events__empty">{goalTimelineMessage}</p>
                )}
                {live && <p className="goal-events__refresh">Checking for new goals every 15 seconds</p>}
              </section>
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
                        <span
                          className={`card-dot card-dot--${card.card.toLowerCase()}`}
                          aria-hidden="true"
                        />
                        {card.player}
                      </span>
                      {card.team && <span className="muted timeline__team">{card.team}</span>}
                    </li>
                  ))}
                </ul>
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
              {(homeStanding || awayStanding) && (
                <div>
                  <dt>League Table</dt>
                  <dd>
                    {match.home.shortName}{" "}
                    <strong>{homeStanding ? `#${homeStanding.position}` : "—"}</strong> vs{" "}
                    {match.away.shortName}{" "}
                    <strong>{awayStanding ? `#${awayStanding.position}` : "—"}</strong>
                  </dd>
                </div>
              )}
              {loadingExtra && (
                <div>
                  <dt>Status</dt>
                  <dd className="muted">Loading match details…</dd>
                </div>
              )}
            </dl>

            <div className="detail__actions">
              {matchingStream && (
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => onWatchStream(matchingStream)}
                >
                  ▶ Watch stream ({matchingStream.servers.length} servers)
                </button>
              )}
              {matchedHighlight && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setTab("highlight")}
                >
                  ▶ Watch highlight
                </button>
              )}
              <Link
                className="btn btn--ghost btn--sm"
                to={`/table?competition=${match.competition}`}
                onClick={onClose}
              >
                View {comp?.shortName ?? match.competition} table
              </Link>
            </div>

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
                          {m.home.shortName} {m.score.fullTime.home ?? "—"} {m.away.shortName}{" "}
                          {m.score.fullTime.away ?? "—"}
                        </span>
                        <span className="club-fixtures__score">{scoreText(m)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}

        {tab === "lineups" && (
          <div className="detail__tab-body">
            <PitchLineup
              match={match}
              detail={detail}
              homeClub={homeClub}
              awayClub={awayClub}
              upcoming={upcoming}
            />
          </div>
        )}

        {tab === "form" && (
          <div className="detail__tab-body">
            <p className="muted detail-empty-text">
              Showing each club&apos;s own last 5 matches played across competitions and next upcoming fixture.
            </p>
            <div className="two-col-grid">
              {[
                {
                  team: match.home,
                  standing: homeStanding,
                  info: homeFormInfo,
                },
                {
                  team: match.away,
                  standing: awayStanding,
                  info: awayFormInfo,
                },
              ].map(({ team, standing, info }) => (
                <div key={team.name} className="detail-card">
                  <div className="detail-card__head">
                    <strong>{team.shortName}</strong>
                    {standing ? (
                      <span className="tag tag--amber">
                        #{standing.position} · {standing.points} pts
                      </span>
                    ) : (
                      <span className="tag">Position —</span>
                    )}
                  </div>

                  {standing && (
                    <p className="muted detail-coach">
                      P {standing.played} · W {standing.won} · D {standing.drawn} · L {standing.lost} · GD{" "}
                      {standing.goalDifference > 0
                        ? `+${standing.goalDifference}`
                        : standing.goalDifference}
                    </p>
                  )}

                  <h4>{team.shortName} — Last 5 Played</h4>
                  {info.lastFive.length === 0 ? (
                    <p className="muted detail-empty-text">No recent completed matches found.</p>
                  ) : (
                    <ul className="mini-match-list">
                      {info.lastFive.map((m) => {
                        const chip = teamResultChip(m, team);
                        return (
                          <li key={m.id}>
                            {chip && (
                              <span className={`form-chip form-chip--${chip.toLowerCase()}`}>
                                {chip}
                              </span>
                            )}
                            <span className="mini-match-teams">
                              {m.home.shortName}{" "}
                              <strong>{m.score.fullTime.home ?? "—"}</strong>{" "}
                              {m.away.shortName}{" "}
                              <strong>{m.score.fullTime.away ?? "—"}</strong>
                            </span>
                            <span className="muted mini-match-date">
                              {formatDateTime(m.utcDate).split(",")[0]}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <h4>Next Match</h4>
                  {info.nextMatch ? (
                    <div className="next-match-box">
                      <span>
                        {info.nextMatch.home.shortName} vs {info.nextMatch.away.shortName}
                      </span>
                      <span className="muted">
                        {COMPETITION_BY_CODE[info.nextMatch.competition]?.shortName ??
                          info.nextMatch.competition}{" "}
                        · {formatDateTime(info.nextMatch.utcDate)}
                      </span>
                    </div>
                  ) : (
                    <p className="muted detail-empty-text">No upcoming fixture scheduled in feed.</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "highlight" && (
          <div className="detail__tab-body">
            {matchedHighlight ? (
              <>
                <div className="player">
                  <iframe
                    src={embedUrl(matchedHighlight.id)}
                    title={matchedHighlight.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
                <div className="player__meta">
                  <p>
                    <strong>{matchedHighlight.title}</strong>
                    <br />
                    <span className="muted">
                      {matchedHighlight.channel} · {matchedHighlight.competition} ·{" "}
                      {formatPublished(matchedHighlight.published)}
                    </span>
                  </p>
                  <a
                    className="btn btn--ghost btn--sm"
                    href={watchUrl(matchedHighlight.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Watch on YouTube
                  </a>
                </div>
              </>
            ) : (
              <p className="muted">No highlight video matched right now.</p>
            )}

            <PitchLineup
              match={match}
              detail={detail}
              homeClub={homeClub}
              awayClub={awayClub}
              upcoming={upcoming}
              compact
            />
          </div>
        )}

        {payload.state === "demo" && (
          <p className="detail__note">
            This is sample data generated for the demo. It is not a real fixture or result.
          </p>
        )}
      </div>
    </Modal>
  );
}

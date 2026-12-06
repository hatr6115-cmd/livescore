import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  COMPETITION_BY_CODE,
  isCompetitionCode,
  LEAGUE_FILTER_ORDER,
} from "../../shared/competitions";
import {
  type CompetitionCode,
  type CompetitionTable,
  type FormResult,
  isFinished,
  type MatchItem,
  type ScorerRow,
  type ScorersPayload,
  type StandingsPayload,
  type TeamInfo,
} from "../../shared/types";
import { fetchScorers, fetchStandings } from "../api";
import { useFeed } from "../App";
import { ClubModal } from "../ClubModal";
import { Crest, SkeletonList, useDocumentTitle } from "../components";
import { useFollowedClubs } from "../favorites";

const POLL_INTERVAL_MS = 60_000;

type TableScope = CompetitionCode | "ALL";

const SCOPE_TABS: { code: TableScope; label: string }[] = [
  { code: "ALL", label: "All leagues" },
  ...LEAGUE_FILTER_ORDER.map((code) => ({ code, label: COMPETITION_BY_CODE[code].shortName })),
];

function TableLegend({ code }: { code: CompetitionCode }) {
  const comp = COMPETITION_BY_CODE[code];
  return (
    <div className="table-legend">
      <p className="muted table-note">{comp.tableNote}</p>
      <div className="legend-keys" aria-hidden="true">
        <span className="legend-key legend-key--ucl">
          {comp.code === "CL" ? "Round of 16" : "Champions League"}
        </span>
        {comp.playoffRange && <span className="legend-key legend-key--playoff">Play-off</span>}
        <span className="legend-key legend-key--rel">
          {comp.code === "CL" ? "Eliminated" : "Relegation"}
        </span>
      </div>
    </div>
  );
}

function rowZoneClass(code: CompetitionCode, position: number): string {
  const comp = COMPETITION_BY_CODE[code];
  if (!comp) return "";
  if (position <= comp.uclEnd) return " standing--ucl";
  if (comp.playoffRange && position >= comp.playoffRange[0] && position <= comp.playoffRange[1]) {
    return " standing--playoff";
  }
  if (comp.relStart && position >= comp.relStart) return " standing--rel";
  return "";
}

function deriveTeamForm(
  teamName: string,
  shortName: string,
  matches: MatchItem[],
  code: CompetitionCode,
): FormResult[] {
  const relevant = matches
    .filter(
      (m) =>
        m.competition === code &&
        isFinished(m.status) &&
        m.score.fullTime.home !== null &&
        m.score.fullTime.away !== null &&
        (m.home.name === teamName ||
          m.home.shortName === shortName ||
          m.away.name === teamName ||
          m.away.shortName === shortName),
    )
    .sort((a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate))
    .slice(-5);

  return relevant.map((m) => {
    const isHome = m.home.name === teamName || m.home.shortName === shortName;
    const gf = isHome ? m.score.fullTime.home! : m.score.fullTime.away!;
    const ga = isHome ? m.score.fullTime.away! : m.score.fullTime.home!;
    return gf > ga ? "W" : gf === ga ? "D" : "L";
  });
}

function FormBadges({ form }: { form: FormResult[] }) {
  if (form.length === 0) {
    return <span className="muted">—</span>;
  }
  return (
    <span className="form" aria-label={`Recent form: ${form.join(", ")}`}>
      {form.map((res, idx) => (
        <span key={idx} className={`form-chip form-chip--${res.toLowerCase()}`}>
          {res}
        </span>
      ))}
    </span>
  );
}

function StandingsTable({
  table,
  feedMatches,
  clubFilter,
  isClubFollowed,
  onToggleFollowClub,
  onSelectClub,
}: {
  table: CompetitionTable;
  feedMatches: MatchItem[];
  clubFilter: string;
  isClubFollowed: (team: TeamInfo) => boolean;
  onToggleFollowClub: (team: TeamInfo) => void;
  onSelectClub: (team: TeamInfo) => void;
}) {
  const query = clubFilter.trim().toLowerCase();
  const rows = query
    ? table.table.filter(
        (row) =>
          row.team.name.toLowerCase().includes(query) ||
          row.team.shortName.toLowerCase().includes(query),
      )
    : table.table;

  return (
    <div className="table-wrap">
      <table className="standings">
        <caption className="sr-only">{table.name} league table</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Team</th>
            <th scope="col" title="Played">
              P
            </th>
            <th scope="col" title="Won">
              W
            </th>
            <th scope="col" title="Drawn">
              D
            </th>
            <th scope="col" title="Lost">
              L
            </th>
            <th scope="col" title="Goals for">
              GF
            </th>
            <th scope="col" title="Goals against">
              GA
            </th>
            <th scope="col" title="Goal difference">
              GD
            </th>
            <th scope="col">Pts</th>
            <th scope="col">Form</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={11} className="muted table-empty">
                No club matches “{clubFilter}”.
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const displayForm =
                row.form.length > 0
                  ? row.form
                  : deriveTeamForm(
                      row.team.name,
                      row.team.shortName,
                      feedMatches,
                      table.competition,
                    );

              return (
                <tr
                  key={row.team.name}
                  className={`standing${rowZoneClass(table.competition, row.position)}`}
                >
                  <td className="num">{row.position}</td>
                  <td>
                    <div className="standing-team-cell">
                      <button
                        type="button"
                        className={`follow-icon-btn${isClubFollowed(row.team) ? " is-following" : ""}`}
                        aria-pressed={isClubFollowed(row.team)}
                        aria-label={
                          isClubFollowed(row.team)
                            ? `Unfollow ${row.team.shortName}`
                            : `Follow ${row.team.shortName}`
                        }
                        title={
                          isClubFollowed(row.team)
                            ? `Unfollow ${row.team.shortName}`
                            : `Follow ${row.team.shortName}`
                        }
                        onClick={() => onToggleFollowClub(row.team)}
                      >
                        {isClubFollowed(row.team) ? "♥" : "♡"}
                      </button>
                      <button
                        type="button"
                        className="standing-team standing-team--link standing-team--btn"
                        title={`View ${row.team.shortName} details`}
                        onClick={() => onSelectClub(row.team)}
                      >
                        <Crest team={row.team} />
                        <span>{row.team.shortName}</span>
                      </button>
                    </div>
                  </td>
                  <td className="num">{row.played}</td>
                  <td className="num">{row.won}</td>
                  <td className="num">{row.drawn}</td>
                  <td className="num">{row.lost}</td>
                  <td className="num">{row.goalsFor}</td>
                  <td className="num">{row.goalsAgainst}</td>
                  <td className="num">
                    {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                  </td>
                  <td className="num standing-pts">{row.points}</td>
                  <td>
                    <FormBadges form={displayForm} />
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

function ScorersTable({
  scorers,
  filter,
  onSelectClub,
}: {
  scorers: ScorerRow[];
  filter: string;
  onSelectClub: (team: TeamInfo) => void;
}) {
  const query = filter.trim().toLowerCase();
  const rows = query
    ? scorers.filter(
        (row) =>
          row.player.toLowerCase().includes(query) ||
          row.team.name.toLowerCase().includes(query) ||
          row.team.shortName.toLowerCase().includes(query),
      )
    : scorers;

  return (
    <div className="table-wrap">
      <table className="standings">
        <caption className="sr-only">Top scorers</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Player</th>
            <th scope="col">Club</th>
            <th scope="col" title="Matches played">
              MP
            </th>
            <th scope="col">Goals</th>
            <th scope="col" title="Assists">
              Ast
            </th>
            <th scope="col" title="Penalties">
              Pen
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="muted table-empty">
                No scorer matches “{filter}”.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={`${row.player}-${row.team.name}`}>
                <td className="num">{row.rank}</td>
                <td>
                  <strong>{row.player}</strong>
                </td>
                <td>
                  <button
                    type="button"
                    className="standing-team standing-team--link standing-team--btn"
                    onClick={() => onSelectClub(row.team)}
                  >
                    <Crest team={row.team} />
                    <span>{row.team.shortName}</span>
                  </button>
                </td>
                <td className="num">{row.playedMatches ?? "—"}</td>
                <td className="num standing-pts">{row.goals}</td>
                <td className="num">{row.assists ?? "—"}</td>
                <td className="num">{row.penalties ?? "—"}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function TablePage() {
  useDocumentTitle("Eddysports — Table");
  const [searchParams, setSearchParams] = useSearchParams();
  const initialParam = searchParams.get("competition")?.toUpperCase() ?? "";
  const initialView = searchParams.get("view") === "scorers" ? "scorers" : "standings";

  const [competition, setCompetition] = useState<TableScope>(
    initialParam === "ALL" ? "ALL" : isCompetitionCode(initialParam) ? initialParam : "PL",
  );
  const [viewMode, setViewMode] = useState<"standings" | "scorers">(initialView);
  const [payload, setPayload] = useState<StandingsPayload | null>(null);
  const [scorersPayload, setScorersPayload] = useState<ScorersPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [scorersLoading, setScorersLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [clubFilter, setClubFilter] = useState("");
  const [selectedClub, setSelectedClub] = useState<TeamInfo | null>(null);
  const forceFreshRef = useRef(false);

  const { payload: feedPayload } = useFeed();
  const { isClubFollowed, toggleFollowClub } = useFollowedClubs();

  useEffect(() => {
    const param = searchParams.get("competition")?.toUpperCase() ?? "";
    const next: TableScope | null =
      param === "ALL" ? "ALL" : isCompetitionCode(param) ? param : null;
    if (next && next !== competition) {
      setCompetition(next);
    }
    const viewParam = searchParams.get("view") === "scorers" ? "scorers" : "standings";
    if (viewParam !== viewMode) {
      setViewMode(viewParam);
    }
  }, [searchParams, competition, viewMode]);

  const reload = useCallback((fresh = true) => {
    forceFreshRef.current = fresh;
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const fresh = forceFreshRef.current;
    forceFreshRef.current = false;

    if (viewMode === "standings") {
      setLoading(true);
      fetchStandings(competition, controller.signal, fresh)
        .then((next) => {
          if (!controller.signal.aborted) setPayload(next);
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else if (competition !== "ALL") {
      setScorersLoading(true);
      fetchScorers(competition, controller.signal, fresh)
        .then((next) => {
          if (!controller.signal.aborted) setScorersPayload(next);
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setScorersLoading(false);
        });
    }

    return () => controller.abort();
  }, [competition, viewMode, refreshTick]);

  useEffect(() => {
    const timer = setInterval(() => reload(false), POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [reload]);

  const selectCompetition = (code: TableScope) => {
    setCompetition(code);
    setClubFilter("");
    setSearchParams(viewMode === "scorers" ? { competition: code, view: "scorers" } : { competition: code });
  };

  const selectViewMode = (mode: "standings" | "scorers") => {
    setViewMode(mode);
    setClubFilter("");
    setSearchParams(mode === "scorers" ? { competition, view: "scorers" } : { competition });
  };

  const isAll = competition === "ALL";
  const scopeName = isAll ? "All leagues" : COMPETITION_BY_CODE[competition].name;
  const activeTable = isAll
    ? null
    : (payload?.tables.find((t) => t.competition === competition) ?? null);
  const allTables = useMemo(
    () =>
      isAll && payload
        ? LEAGUE_FILTER_ORDER.flatMap((code) => payload.tables.filter((t) => t.competition === code))
        : [],
    [isAll, payload],
  );
  const standingsReady = isAll ? allTables.length > 0 : activeTable !== null;
  const activeScorers =
    !isAll && scorersPayload && scorersPayload.competition === competition
      ? scorersPayload.scorers
      : null;
  const activeStatePayload =
    viewMode === "standings" ? payload : isAll ? null : scorersPayload;
  const activeBusy = viewMode === "standings" ? loading : scorersLoading;

  return (
    <div className="container page">
      <header className="page-hero">
        <p className="eyebrow">League table & leaders</p>
        <h1>{viewMode === "standings" ? "Table" : "Top Scorers"}</h1>
        <p className="lede">
          Points, goals, form and top scorers across the six competitions on Eddysports.
        </p>
      </header>

      <div className="chips" role="group" aria-label="Choose view">
        <button
          type="button"
          className={`chip${viewMode === "standings" ? " is-active" : ""}`}
          aria-pressed={viewMode === "standings"}
          onClick={() => selectViewMode("standings")}
        >
          Standings
        </button>
        <button
          type="button"
          className={`chip${viewMode === "scorers" ? " is-active" : ""}`}
          aria-pressed={viewMode === "scorers"}
          onClick={() => selectViewMode("scorers")}
        >
          Top Scorers
        </button>
      </div>

      <div className="tabs table-tabs" role="group" aria-label="Choose a competition">
        {SCOPE_TABS.map((tab) => (
          <button
            key={tab.code}
            type="button"
            className={`tab${tab.code === competition ? " is-active" : ""}`}
            aria-pressed={tab.code === competition}
            onClick={() => selectCompetition(tab.code)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeStatePayload?.state === "unavailable" ? (
        <div className="notice notice--error" role="alert">
          <div>
            <strong>
              {viewMode === "standings"
                ? "Standings are unavailable right now."
                : "Top scorers are unavailable right now."}
            </strong>
            <p>{activeStatePayload.error ?? "The Eddysports API could not be reached."}</p>
          </div>
          <button type="button" className="btn btn--sm" onClick={() => reload(true)} disabled={activeBusy}>
            {activeBusy ? "Trying…" : "Try again"}
          </button>
        </div>
      ) : activeStatePayload && activeStatePayload.state !== "live" ? (
        <div className={`notice notice--${activeStatePayload.state}`}>
          <p>{activeStatePayload.message}</p>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => reload(true)}
            disabled={activeBusy}
          >
            {activeBusy ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      ) : null}

      {viewMode === "standings" ? (
        loading && !standingsReady ? (
          <SkeletonList rows={10} />
        ) : standingsReady ? (
          <>
            <div className="table-header-row">
              <h2 className="table-title">{scopeName}</h2>
              <div className="table-actions">
                <div className="search-box search-box--compact">
                  <label className="sr-only" htmlFor="club-filter">
                    Filter clubs
                  </label>
                  <input
                    id="club-filter"
                    type="search"
                    className="search-input"
                    placeholder="Filter clubs…"
                    value={clubFilter}
                    onChange={(e) => setClubFilter(e.target.value)}
                  />
                  {clubFilter && (
                    <button
                      type="button"
                      className="search-clear"
                      aria-label="Clear club filter"
                      onClick={() => setClubFilter("")}
                    >
                      ×
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => reload(true)}
                  disabled={loading}
                >
                  {loading ? "Syncing…" : "Refresh"}
                </button>
              </div>
            </div>

            {isAll ? (
              allTables.map((table) => (
                <section key={table.competition} className="league-block">
                  <h3 className="league-block__title">
                    {COMPETITION_BY_CODE[table.competition].name}
                  </h3>
                  <StandingsTable
                    table={table}
                    feedMatches={feedPayload?.matches ?? []}
                    clubFilter={clubFilter}
                    isClubFollowed={isClubFollowed}
                    onToggleFollowClub={toggleFollowClub}
                    onSelectClub={setSelectedClub}
                  />
                  <TableLegend code={table.competition} />
                </section>
              ))
            ) : activeTable ? (
              <>
                <StandingsTable
                  table={activeTable}
                  feedMatches={feedPayload?.matches ?? []}
                  clubFilter={clubFilter}
                  isClubFollowed={isClubFollowed}
                  onToggleFollowClub={toggleFollowClub}
                  onSelectClub={setSelectedClub}
                />
                <TableLegend code={activeTable.competition} />
              </>
            ) : null}
          </>
        ) : null
      ) : isAll ? (
        <div className="notice">
          <p>Pick a league to see its top scorers.</p>
        </div>
      ) : scorersLoading && !activeScorers ? (
        <SkeletonList rows={8} />
      ) : activeScorers ? (
        <>
          <div className="table-header-row">
            <h2 className="table-title">{scopeName} · Top Scorers</h2>
            <div className="table-actions">
              <div className="search-box search-box--compact">
                <label className="sr-only" htmlFor="scorer-filter">
                  Filter players or clubs
                </label>
                <input
                  id="scorer-filter"
                  type="search"
                  className="search-input"
                  placeholder="Filter player or club…"
                  value={clubFilter}
                  onChange={(e) => setClubFilter(e.target.value)}
                />
                {clubFilter && (
                  <button
                    type="button"
                    className="search-clear"
                    aria-label="Clear filter"
                    onClick={() => setClubFilter("")}
                  >
                    ×
                  </button>
                )}
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => reload(true)}
                disabled={scorersLoading}
              >
                {scorersLoading ? "Syncing…" : "Refresh"}
              </button>
            </div>
          </div>

          <ScorersTable
            scorers={activeScorers}
            filter={clubFilter}
            onSelectClub={setSelectedClub}
          />
        </>
      ) : null}

      {selectedClub && (
        <ClubModal
          team={selectedClub}
          competition={isAll ? undefined : competition}
          feedMatches={feedPayload?.matches ?? []}
          followed={isClubFollowed(selectedClub)}
          onToggleFollow={toggleFollowClub}
          onClose={() => setSelectedClub(null)}
        />
      )}
    </div>
  );
}

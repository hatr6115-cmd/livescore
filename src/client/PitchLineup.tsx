import type {
  ClubDetail,
  LineupPlayer,
  MatchDetail,
  MatchItem,
} from "../shared/types";

function splitIntoFormationRows(
  players: LineupPlayer[],
  formation: string | null | undefined,
): LineupPlayer[][] {
  if (players.length === 0) return [];
  const ordered = [...players].sort(
    (a, b) => (a.formationPlace ?? 99) - (b.formationPlace ?? 99),
  );

  const counts = (formation ?? "")
    .split("-")
    .map((n) => Number.parseInt(n.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);

  const expectedOutfield = counts.reduce((acc, n) => acc + n, 0);
  const rowSizes =
    counts.length >= 2 && expectedOutfield + 1 === ordered.length
      ? [1, ...counts]
      : ordered.length === 11
        ? [1, 4, 3, 3]
        : [ordered.length];

  const rows: LineupPlayer[][] = [];
  let cursor = 0;
  for (const size of rowSizes) {
    const slice = ordered.slice(cursor, cursor + size);
    if (slice.length > 0) rows.push(slice);
    cursor += size;
  }
  if (cursor < ordered.length) {
    rows.push(ordered.slice(cursor));
  }
  return rows;
}

function shortSurname(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return fullName;
  return parts[parts.length - 1];
}

function PitchPlayerNode({
  player,
  side,
}: {
  player: LineupPlayer;
  side: "home" | "away";
}) {
  return (
    <div className={`pitch-player pitch-player--${side}`} title={`${player.name}${player.position ? ` (${player.position})` : ""}`}>
      <div className="pitch-player__badges">
        {player.goals && player.goals > 0 ? (
          <span className="pitch-badge pitch-badge--goal" title="Goal">
            ⚽{player.goals > 1 ? player.goals : ""}
          </span>
        ) : null}
        {player.yellowCards && player.yellowCards > 0 ? (
          <span className="pitch-badge pitch-badge--yc" title="Yellow card" />
        ) : null}
        {player.redCard ? (
          <span className="pitch-badge pitch-badge--rc" title="Red card" />
        ) : null}
        {player.subbedOutMinute ? (
          <span className="pitch-badge pitch-badge--subout" title={`Subbed off ${player.subbedOutMinute}`}>
            ↓{player.subbedOutMinute}
          </span>
        ) : null}
      </div>
      <span className="pitch-player__circle">{player.shirtNumber ?? "•"}</span>
      <span className="pitch-player__name">{shortSurname(player.name)}</span>
    </div>
  );
}

function BenchList({
  players,
  emptyLabel,
}: {
  players: LineupPlayer[];
  emptyLabel: string;
}) {
  if (players.length === 0) {
    return <p className="muted detail-empty-text">{emptyLabel}</p>;
  }
  return (
    <ul className="lineup-list">
      {players.map((p, idx) => (
        <li key={`${p.name}-${idx}`}>
          <span className="lineup-num">{p.shirtNumber ?? "—"}</span>
          <span className="lineup-name">
            {p.name}
            {p.subbedInMinute && (
              <span className="sub-in-pill"> ↑ {p.subbedInMinute}</span>
            )}
            {p.goals && p.goals > 0 ? (
              <span className="inline-goal"> ⚽{p.goals > 1 ? `×${p.goals}` : ""}</span>
            ) : null}
            {p.yellowCards && p.yellowCards > 0 ? (
              <span className="card-dot card-dot--yellow" aria-label="Yellow card" />
            ) : null}
            {p.redCard ? (
              <span className="card-dot card-dot--red" aria-label="Red card" />
            ) : null}
          </span>
          {p.position && <span className="muted lineup-pos">{p.position}</span>}
        </li>
      ))}
    </ul>
  );
}

export function PitchLineup({
  match,
  detail,
  homeClub,
  awayClub,
  upcoming,
  compact = false,
}: {
  match: MatchItem;
  detail: MatchDetail | null;
  homeClub: ClubDetail | null;
  awayClub: ClubDetail | null;
  upcoming: boolean;
  compact?: boolean;
}) {
  const homeStarters = detail?.homeLineup?.lineup ?? [];
  const awayStarters = detail?.awayLineup?.lineup ?? [];
  const hasOfficialLineups = homeStarters.length > 0 || awayStarters.length > 0;

  const homeFormation = detail?.homeLineup?.formation ?? null;
  const awayFormation = detail?.awayLineup?.formation ?? null;

  const homeRows = splitIntoFormationRows(homeStarters, homeFormation);
  // Reverse away rows so Away Forwards face Home Forwards near halfway line & GK is at bottom
  const awayRows = [...splitIntoFormationRows(awayStarters, awayFormation)].reverse();

  const homeCoach = detail?.homeLineup?.coach ?? homeClub?.coach ?? null;
  const awayCoach = detail?.awayLineup?.coach ?? awayClub?.coach ?? null;

  const homeBench = detail?.homeLineup?.bench ?? [];
  const awayBench = detail?.awayLineup?.bench ?? [];

  return (
    <div className={`pitch-section${compact ? " pitch-section--compact" : ""}`}>
      {hasOfficialLineups ? (
        <>
          <div className="pitch-header">
            <div className="pitch-team-tag pitch-team-tag--home">
              <strong>{match.home.shortName}</strong>
              {homeFormation && <span className="tag">{homeFormation}</span>}
            </div>
            <span className="muted pitch-header__label">Starting XI on Pitch</span>
            <div className="pitch-team-tag pitch-team-tag--away">
              {awayFormation && <span className="tag">{awayFormation}</span>}
              <strong>{match.away.shortName}</strong>
            </div>
          </div>

          <div className="pitch-board" role="region" aria-label="Starting lineups on pitch">
            <div className="pitch-half pitch-half--home">
              <div className="pitch-box pitch-box--top" aria-hidden="true" />
              {homeRows.map((row, rIdx) => (
                <div key={`h-row-${rIdx}`} className="pitch-row">
                  {row.map((player, pIdx) => (
                    <PitchPlayerNode key={`hp-${rIdx}-${pIdx}-${player.name}`} player={player} side="home" />
                  ))}
                </div>
              ))}
            </div>

            <div className="pitch-midline" aria-hidden="true">
              <span className="pitch-center-circle" />
            </div>

            <div className="pitch-half pitch-half--away">
              <div className="pitch-box pitch-box--bottom" aria-hidden="true" />
              {awayRows.map((row, rIdx) => (
                <div key={`a-row-${rIdx}`} className="pitch-row">
                  {row.map((player, pIdx) => (
                    <PitchPlayerNode key={`ap-${rIdx}-${pIdx}-${player.name}`} player={player} side="away" />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="detail-card">
          <div className="detail-card__head">
            <strong>Lineups & Squads</strong>
            <span className="tag">{upcoming ? "Pre-Match" : "Squads"}</span>
          </div>
          <p className="muted detail-empty-text">
            {upcoming
              ? "Confirmed Starting XI is released ~60 minutes before kickoff. Registered squads below:"
              : "Confirmed pitch lineups unavailable for this fixture — registered squads below:"}
          </p>
        </div>
      )}

      {(homeCoach || awayCoach) && (
        <div className="coaches-bar">
          <div>
            <span className="muted">{match.home.shortName} Coach:</span>{" "}
            <strong>{homeCoach ?? "—"}</strong>
          </div>
          <div>
            <span className="muted">{match.away.shortName} Coach:</span>{" "}
            <strong>{awayCoach ?? "—"}</strong>
          </div>
        </div>
      )}

      <div className="two-col-grid">
        <div className="detail-card">
          <div className="detail-card__head">
            <strong>{match.home.shortName}</strong>
            <span className="tag">{hasOfficialLineups ? "Substitutes (Bench)" : "Registered Squad"}</span>
          </div>
          <BenchList
            players={hasOfficialLineups ? homeBench : (homeClub?.squad ?? []).slice(0, 18)}
            emptyLabel="No bench players listed."
          />
        </div>

        <div className="detail-card">
          <div className="detail-card__head">
            <strong>{match.away.shortName}</strong>
            <span className="tag">{hasOfficialLineups ? "Substitutes (Bench)" : "Registered Squad"}</span>
          </div>
          <BenchList
            players={hasOfficialLineups ? awayBench : (awayClub?.squad ?? []).slice(0, 18)}
            emptyLabel="No bench players listed."
          />
        </div>
      </div>

      {detail && detail.substitutions.length > 0 && (
        <div className="detail__section">
          <h3>Substitutions Made</h3>
          <ul className="timeline">
            {detail.substitutions.map((sub, idx) => (
              <li key={`${sub.minute}-${sub.playerIn}-${idx}`}>
                <span className="timeline__min">
                  {sub.minute !== null ? `${sub.minute}'` : "•"}
                </span>
                <span>
                  <span className="sub-in">↑ {sub.playerIn}</span>{" "}
                  <span className="muted">for</span>{" "}
                  <span className="sub-out">↓ {sub.playerOut}</span>
                </span>
                {sub.team && <span className="muted timeline__team">{sub.team}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="detail__section">
        <h3>Injuries & Unavailable</h3>
        {detail && detail.injuries.length > 0 ? (
          <ul className="timeline">
            {detail.injuries.map((inj, idx) => (
              <li key={`${inj.player}-${idx}`}>
                <span className="timeline__min injury-cross">✚</span>
                <span>
                  <strong>{inj.player}</strong>
                  {inj.reason ? ` · ${inj.reason}` : ""}
                </span>
                {inj.team && <span className="muted timeline__team">{inj.team}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted detail-empty-text">
            No injured or unavailable players reported in the live match feed.
          </p>
        )}
      </div>
    </div>
  );
}

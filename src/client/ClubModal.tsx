import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { COMPETITION_BY_CODE } from "../shared/competitions";
import {
  type ClubDetailPayload,
  type CompetitionCode,
  isFinished,
  type MatchItem,
  type TeamInfo,
} from "../shared/types";
import { fetchClubDetail } from "./api";
import { Crest, Modal } from "./components";
import { formatDateTime, scoreText, statusLabel } from "./format";

export function ClubModal({
  team,
  competition,
  feedMatches,
  followed,
  onToggleFollow,
  onClose,
}: {
  team: TeamInfo;
  competition?: CompetitionCode;
  feedMatches: MatchItem[];
  followed: boolean;
  onToggleFollow: (team: TeamInfo) => void;
  onClose: () => void;
}) {
  const [payload, setPayload] = useState<ClubDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!team.id) {
      setPayload(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    fetchClubDetail(team.id, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setPayload(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [team.id]);

  const club = payload?.club ?? null;

  const fallbackMatches = useMemo(() => {
    const target = team.shortName.toLowerCase();
    const full = team.name.toLowerCase();
    return feedMatches
      .filter(
        (m) =>
          m.home.shortName.toLowerCase() === target ||
          m.home.name.toLowerCase() === full ||
          m.away.shortName.toLowerCase() === target ||
          m.away.name.toLowerCase() === full,
      )
      .sort((a, b) => Date.parse(b.utcDate) - Date.parse(a.utcDate));
  }, [feedMatches, team]);

  const allMatches = club && club.matches.length > 0 ? club.matches : fallbackMatches;
  const recent = allMatches
    .filter((m) => isFinished(m.status))
    .sort((a, b) => Date.parse(b.utcDate) - Date.parse(a.utcDate))
    .slice(0, 5);
  const upcoming = allMatches
    .filter((m) => !isFinished(m.status))
    .sort((a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate))
    .slice(0, 5);

  const filterHref = competition
    ? `/?competition=${competition}&team=${encodeURIComponent(team.shortName)}`
    : `/?team=${encodeURIComponent(team.shortName)}`;

  return (
    <Modal title={club?.name ?? team.name} onClose={onClose}>
      <div className="detail">
        <div className="club-hero">
          <div className="club-hero__id">
            <Crest team={team} />
            <div>
              <h3>{club?.name ?? team.name}</h3>
              {club?.venue && <p className="muted club-hero__sub">{club.venue}</p>}
            </div>
          </div>
          <button
            type="button"
            className={`follow-pill${followed ? " is-following" : ""}`}
            aria-pressed={followed}
            onClick={() => onToggleFollow(team)}
          >
            {followed ? "♥ Following" : "♡ Follow"}
          </button>
        </div>

        {(club?.coach || club?.founded || club?.clubColors) && (
          <dl className="detail__facts">
            {club.coach && (
              <div>
                <dt>Manager</dt>
                <dd>{club.coach}</dd>
              </div>
            )}
            {club.founded && (
              <div>
                <dt>Founded</dt>
                <dd>{club.founded}</dd>
              </div>
            )}
            {club.clubColors && (
              <div>
                <dt>Colors</dt>
                <dd>{club.clubColors}</dd>
              </div>
            )}
          </dl>
        )}

        {loading && !club && <p className="muted">Loading club schedule…</p>}

        {upcoming.length > 0 && (
          <div className="detail__section">
            <h3>Upcoming & Live</h3>
            <ul className="club-fixtures">
              {upcoming.map((m) => (
                <li key={m.id}>
                  <span className="muted">{COMPETITION_BY_CODE[m.competition]?.shortName ?? m.competition}</span>
                  <span>
                    {m.home.shortName} vs {m.away.shortName}
                  </span>
                  <span className="club-fixtures__score">{statusLabel(m)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {recent.length > 0 && (
          <div className="detail__section">
            <h3>Recent Results</h3>
            <ul className="club-fixtures">
              {recent.map((m) => (
                <li key={m.id}>
                  <span className="muted">{formatDateTime(m.utcDate).split(",")[0]}</span>
                  <span>
                    {m.home.shortName} vs {m.away.shortName}
                  </span>
                  <span className="club-fixtures__score">{scoreText(m)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="detail__actions">
          <Link className="btn btn--ghost btn--sm" to={filterHref} onClick={onClose}>
            Filter all scores for {team.shortName}
          </Link>
        </div>
      </div>
    </Modal>
  );
}

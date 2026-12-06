import { useMemo, useState } from "react";
import { COMPETITION_BY_CODE } from "../shared/competitions";
import type { CompetitionCode, MatchItem, TeamInfo } from "../shared/types";
import { Crest, Modal } from "./components";

interface ClubOption {
  key: string;
  team: TeamInfo;
  competition: CompetitionCode;
}

export function FavoriteTeamsModal({
  matches,
  followedClubs,
  isClubFollowed,
  onToggleFollow,
  onClose,
}: {
  matches: MatchItem[];
  followedClubs: string[];
  isClubFollowed: (team: TeamInfo) => boolean;
  onToggleFollow: (team: TeamInfo) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [compFilter, setCompFilter] = useState<"ALL" | CompetitionCode>("ALL");

  const clubs = useMemo(() => {
    const byKey = new Map<string, ClubOption>();
    for (const m of matches) {
      for (const side of [m.home, m.away]) {
        const key = (side.shortName || side.name).trim();
        const low = key.toLowerCase();
        if (!key || byKey.has(low)) continue;
        byKey.set(low, {
          key,
          team: side,
          competition: m.competition,
        });
      }
    }
    return Array.from(byKey.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [matches]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clubs.filter((c) => {
      if (compFilter !== "ALL" && c.competition !== compFilter) return false;
      if (!q) return true;
      return (
        c.key.toLowerCase().includes(q) ||
        c.team.name.toLowerCase().includes(q)
      );
    });
  }, [clubs, search, compFilter]);

  return (
    <Modal title="Choose Favorite Teams" onClose={onClose} wide>
      <div className="detail">
        <p className="muted detail-empty-text">
          Pick one or more favorite clubs — their live, upcoming, and finished matches will always appear right at the top of your Scores feed.
        </p>

        {followedClubs.length > 0 && (
          <div className="fav-selected">
            <span className="fav-selected__label">Your Favorites:</span>
            <div className="fav-selected__chips">
              {followedClubs.map((name) => {
                const opt = clubs.find(
                  (c) =>
                    c.key.toLowerCase() === name.toLowerCase() ||
                    c.team.name.toLowerCase() === name.toLowerCase(),
                );
                const teamObj: TeamInfo = opt?.team ?? {
                  name,
                  shortName: name,
                  initials: name.slice(0, 3).toUpperCase(),
                  crest: null,
                };
                return (
                  <button
                    key={name}
                    type="button"
                    className="follow-pill is-following"
                    onClick={() => onToggleFollow(teamObj)}
                    title={`Remove ${name}`}
                  >
                    ★ {name} ×
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="fav-picker-controls">
          <input
            type="search"
            className="search-input"
            placeholder="Search club name (e.g. Chelsea, Arsenal, Real Madrid)…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="chips" role="group" aria-label="Filter clubs by league">
            <button
              type="button"
              className={`chip${compFilter === "ALL" ? " is-active" : ""}`}
              onClick={() => setCompFilter("ALL")}
            >
              All
            </button>
            {(Object.keys(COMPETITION_BY_CODE) as CompetitionCode[]).map((code) => (
              <button
                key={code}
                type="button"
                className={`chip${compFilter === code ? " is-active" : ""}`}
                onClick={() => setCompFilter(code)}
              >
                {COMPETITION_BY_CODE[code].shortName}
              </button>
            ))}
          </div>
        </div>

        <div className="fav-club-grid" role="list">
          {filtered.map((c) => {
            const followed = isClubFollowed(c.team);
            return (
              <button
                key={c.key}
                type="button"
                role="listitem"
                aria-pressed={followed}
                className={`fav-club-btn${followed ? " is-following" : ""}`}
                onClick={() => onToggleFollow(c.team)}
              >
                <Crest team={c.team} />
                <span className="fav-club-btn__info">
                  <strong>{c.key}</strong>
                  <span className="muted">
                    {COMPETITION_BY_CODE[c.competition]?.shortName ?? c.competition}
                  </span>
                </span>
                <span className="fav-club-btn__star" aria-hidden="true">
                  {followed ? "★" : "☆"}
                </span>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <p className="muted detail-empty-text">No clubs matched &ldquo;{search}&rdquo;.</p>
          )}
        </div>

        <div className="detail__actions">
          <button type="button" className="btn btn--sm" onClick={onClose}>
            Done ({followedClubs.length} selected)
          </button>
        </div>
      </div>
    </Modal>
  );
}

import { Link } from "react-router-dom";
import { COMPETITIONS } from "../../shared/competitions";
import { useDocumentTitle } from "../components";

export function LeaguesPage() {
  useDocumentTitle("Eddysports — Leagues");

  return (
    <div className="container page">
      <header className="page-hero">
        <p className="eyebrow">Six competitions</p>
        <h1>Leagues</h1>
        <p className="lede">
          Jump straight into scores or standings for any of the six competitions covered on Eddysports.
        </p>
      </header>

      <ul className="league-grid">
        {COMPETITIONS.map((comp) => (
          <li key={comp.code} className="league-card">
            <div className="league-card__top">
              <span className="tag tag--amber">{comp.code}</span>
              <span className="muted">{comp.area}</span>
            </div>
            <h2>{comp.name}</h2>
            <p>{comp.blurb}</p>
            <div className="league-card__actions">
              <Link className="btn btn--ghost btn--sm" to={`/?competition=${comp.code}`}>
                Scores
              </Link>
              <Link className="btn btn--ghost btn--sm" to={`/table?competition=${comp.code}`}>
                Table
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

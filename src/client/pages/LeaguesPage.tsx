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
          Every competition Eddysports covers, with the code it uses in the Football-Data.org
          feed.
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
            <p className="muted">
              Feed code: <code>{comp.code}</code>
            </p>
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

      <section className="prose">
        <h2>Where the data comes from</h2>
        <p>
          Fixtures and scores come from Football-Data.org. Eddysports requests all six
          competitions in a single call, covering a bounded window around today, and caches
          the result on the server for 30 seconds.
        </p>
        <p>
          <strong>Live updates.</strong> With a token configured, the header shows a “Live
          updates” badge and the feed refreshes every 30 seconds, so a goal shows up within half
          a minute of Football-Data.org publishing it. The free tier still reports finished
          matches a little behind the action.
        </p>
        <p>
          <strong>Demo mode.</strong> Without a server-side token, Eddysports generates
          labelled sample fixtures so the interface can be explored. Sample matches are marked
          “Sample match” everywhere they appear.
        </p>
        <p>
          <strong>When the feed fails.</strong> If the upstream service is unavailable,
          Eddysports serves the last successful response and labels it “Cached”. If there is
          nothing cached, it shows an error instead of inventing scores.
        </p>
      </section>
    </div>
  );
}

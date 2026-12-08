import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useDocumentTitle } from "../components";

const articles = [
  {
    id: "daily-previews",
    label: "Daily match previews",
    title: "What to watch today in football",
    description:
      "A quick, useful briefing for today’s biggest fixtures: the matchup, recent context, key players and the questions that could decide the result.",
    points: [
      "The fixture’s competition, kickoff time and current table context",
      "Recent results and the matchup detail most likely to shape the game",
      "A concise watchlist of players, tactical themes and team news to follow",
    ],
  },
  {
    id: "weekend-guides",
    label: "Weekend fixture guides",
    title: "Plan your football weekend",
    description:
      "Use the weekend guide to find the most important fixtures across Europe’s leading competitions and build a simple match-watching plan.",
    points: [
      "Saturday and Sunday fixtures grouped by competition",
      "Derbies, title races, European places and relegation six-pointers",
      "Links to live scores, fixtures, results and league tables on Eddysports",
    ],
  },
  {
    id: "competition-explainers",
    label: "Competition explainers",
    title: "Understand every competition",
    description:
      "Clear explainers for the Premier League, La Liga, Serie A, Bundesliga, Ligue 1 and UEFA competitions, including format, qualification and relegation rules.",
    points: [
      "How the competition is structured and how points are awarded",
      "What league positions mean for European qualification or relegation",
      "The context you need before reading a table or following a fixture",
    ],
  },
  {
    id: "team-form",
    label: "Team form summaries",
    title: "The form behind the result",
    description:
      "Short team form summaries put the latest score in context by looking at results, goals, clean sheets and the strength of recent opposition.",
    points: [
      "Last-five-match trends across league and cup football",
      "Home and away splits that can change the shape of a matchup",
      "Scoring, conceding and clean-sheet patterns without the noise",
    ],
  },
  {
    id: "tactical-analysis",
    label: "Tactical & statistical analysis",
    title: "The numbers behind the match",
    description:
      "Go beyond the final score with accessible analysis of tactics, possession, chance creation, pressing, set pieces and game state.",
    points: [
      "How each side creates chances and where attacks begin",
      "Pressing, transitions, set pieces and the spaces teams target",
      "Stats explained in plain language, with the match context kept in view",
    ],
  },
];

function setMeta(name: string, content: string): void {
  let element = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.name = name;
    document.head.appendChild(element);
  }
  element.content = content;
}

export function InsightsPage() {
  useDocumentTitle("Football Insights, Previews & Analysis | Eddysports");

  useEffect(() => {
    const description =
      "Daily football match previews, weekend fixture guides, competition explainers, team form summaries and tactical analysis from Eddysports.";
    setMeta("description", description);
    setMeta("robots", "index,follow");

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = "https://www.snowportal.site/insights";

    const structuredData = {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "Football Insights, Previews & Analysis",
      description,
      url: "https://www.snowportal.site/insights",
      isPartOf: { "@type": "WebSite", name: "Eddysports", url: "https://www.snowportal.site/" },
    };
    let script = document.getElementById("insights-schema") as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = "insights-schema";
      script.type = "application/ld+json";
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(structuredData);

    return () => {
      script?.remove();
    };
  }, []);

  return (
    <div className="page insights-page">
      <section className="insights-hero" aria-labelledby="insights-title">
        <div>
          <p className="eyebrow">Eddysports editorial</p>
          <h1 id="insights-title">Football insights that make the match matter</h1>
          <p className="lede">
            Follow the fixtures with more context: previews, guides, competition explainers,
            team form and practical tactical analysis.
          </p>
        </div>
        <div className="insights-hero__links" aria-label="Explore Eddysports">
          <Link className="btn" to="/">Live scores</Link>
          <Link className="btn btn--ghost" to="/table">League tables</Link>
        </div>
      </section>

      <nav className="insights-index" aria-label="Insights topics">
        {articles.map((article) => (
          <a key={article.id} href={`#${article.id}`}>
            {article.label}
          </a>
        ))}
      </nav>

      <section className="insights-grid" aria-label="Football insights topics">
        {articles.map((article, index) => (
          <article className={`insight-card${index === 0 ? " insight-card--featured" : ""}`} id={article.id} key={article.id}>
            <div className="insight-card__topline">
              <span className="insight-card__number">0{index + 1}</span>
              <span className="eyebrow">{article.label}</span>
            </div>
            <h2>{article.title}</h2>
            <p>{article.description}</p>
            <ul>
              {article.points.map((point) => <li key={point}>{point}</li>)}
            </ul>
            <Link className="text-link" to={index === 1 ? "/" : index === 2 ? "/leagues" : index === 3 ? "/table" : "/updates"}>
              Explore related scores and updates <span aria-hidden="true">→</span>
            </Link>
          </article>
        ))}
      </section>

      <section className="insights-cta" aria-labelledby="insights-cta-title">
        <div>
          <p className="eyebrow">Matchday, simplified</p>
          <h2 id="insights-cta-title">Start with the fixtures. Stay for the story.</h2>
          <p>Check today’s scores, browse the table and return here for context around the matches that matter.</p>
        </div>
        <Link className="btn" to="/updates">See latest updates</Link>
      </section>
    </div>
  );
}

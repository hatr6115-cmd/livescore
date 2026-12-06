import { Hono } from "hono";
import { trimTrailingSlash } from "hono/trailing-slash";
import { COMPETITION_CODES, isCompetitionCode } from "../shared/competitions";
import { createFeed } from "./feed";
import { createPreview } from "./preview";
import { createScorers } from "./scorers";
import { createStandings } from "./standings";
import { createStreams } from "./streams";
import { createTeams } from "./teams";
import { createVideosFeed } from "./videos";

const feed = createFeed({ token: process.env.FOOTBALL_DATA_TOKEN });
const standings = createStandings({ token: process.env.FOOTBALL_DATA_TOKEN });
const scorers = createScorers({ token: process.env.FOOTBALL_DATA_TOKEN });
const teams = createTeams({ token: process.env.FOOTBALL_DATA_TOKEN });
const preview = createPreview({ token: process.env.FOOTBALL_DATA_TOKEN });
const videos = createVideosFeed();
const streams = createStreams({ apiKey: process.env.RAPIDAPI_KEY });

function parseTzOffset(raw: string | undefined): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= -840 && num <= 840 ? Math.round(num) : 0;
}

const api = new Hono()
  .get("/health", (c) => c.json({ ok: true, mode: feed.mode() }))
  .get("/matches", async (c) => {
    const fresh = c.req.query("fresh") === "1";
    const { payload, status, cacheControl } = await feed.getMatches(
      parseTzOffset(c.req.query("tz")),
      fresh,
    );
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/matches/:id", async (c) => {
    const matchId = Number(c.req.param("id"));
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return c.json({ error: "Invalid match id" }, 400);
    }
    const fresh = c.req.query("fresh") === "1";
    const { payload, status, cacheControl } = await feed.getMatchDetail(matchId, fresh);
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/matches/:id/preview", async (c) => {
    const matchId = Number(c.req.param("id"));
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return c.json({ error: "Invalid match id" }, 400);
    }
    const { payload, status, cacheControl } = await preview.getMatchPreview(matchId);
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/matches/:id/head2head", async (c) => {
    const matchId = Number(c.req.param("id"));
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return c.json({ error: "Invalid match id" }, 400);
    }
    const { payload, status, cacheControl } = await feed.getMatchHeadToHead(matchId);
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/teams/:id", async (c) => {
    const teamId = Number(c.req.param("id"));
    if (!Number.isInteger(teamId) || teamId <= 0) {
      return c.json({ error: "Invalid team id" }, 400);
    }
    const { payload, status, cacheControl } = await teams.getTeamDetail(teamId);
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/standings", async (c) => {
    const rawComp = c.req.query("competition");
    const codes = rawComp ? [rawComp.toUpperCase()] : COMPETITION_CODES;

    if (!codes.every(isCompetitionCode)) {
      return c.json({ error: "Unknown competition" }, 400);
    }

    const fresh = c.req.query("fresh") === "1";
    const { payload, status, cacheControl } = await standings.getStandings(codes, fresh);
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/scorers", async (c) => {
    const code = (c.req.query("competition") ?? "PL").toUpperCase();
    if (!isCompetitionCode(code)) {
      return c.json({ error: "Unknown competition" }, 400);
    }
    const fresh = c.req.query("fresh") === "1";
    const { payload, status, cacheControl } = await scorers.getScorers(code, fresh);
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/videos", async (c) => {
    const fresh = c.req.query("fresh") === "1";
    const { payload, status, cacheControl } = await videos.getVideos(fresh);
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/streams", async (c) => {
    const fresh = c.req.query("fresh") === "1";
    const { payload, status, cacheControl } = await streams.getStreams(fresh);
    return c.json(payload, status, { "Cache-Control": cacheControl });
  });

export const app = new Hono();
app.use("*", trimTrailingSlash());
app.route("/api", api);
app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

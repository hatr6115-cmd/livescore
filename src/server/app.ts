import { Hono } from "hono";
import { trimTrailingSlash } from "hono/trailing-slash";
import { COMPETITION_CODES, isCompetitionCode } from "../shared/competitions";
import { createChat, sanitizeRoomId } from "./chat";
import { createFeed } from "./feed";
import { createScorers } from "./scorers";
import { createStandings } from "./standings";
import { createStreams } from "./streams";
import { createTeams } from "./teams";
import { createVideosFeed } from "./videos";
import { createViewers, sanitizeMatchRoom, sanitizeViewerId } from "./viewers";

const feed = createFeed({ token: process.env.FOOTBALL_DATA_TOKEN });
const standings = createStandings({ token: process.env.FOOTBALL_DATA_TOKEN });
const scorers = createScorers({ token: process.env.FOOTBALL_DATA_TOKEN });
const teams = createTeams({ token: process.env.FOOTBALL_DATA_TOKEN });
const videos = createVideosFeed();
const streams = createStreams({ apiKey: process.env.RAPIDAPI_KEY });
const chat = createChat();
const viewers = createViewers();

function parseTzOffset(raw: string | undefined): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= -840 && num <= 840 ? Math.round(num) : 0;
}

const api = new Hono()
  .get("/health", (c) => c.json({ ok: true, mode: feed.mode() }))
  .get("/matches", async (c) => {
    const fresh = c.req.query("fresh") === "1";
    const date = c.req.query("date");
    const { payload, status, cacheControl } = await feed.getMatches(
      parseTzOffset(c.req.query("tz")),
      fresh,
      date,
    );
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/live", async (c) => {
    const { payload, status, cacheControl } = await feed.getLiveSnapshot();
    return c.json(payload, status, { "Cache-Control": cacheControl });
  })
  .get("/matches/:id", async (c) => {
    const matchId = Number(c.req.param("id"));
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return c.json({ error: "Invalid match id" }, 400);
    }
    const fresh = c.req.query("fresh") === "1";
    const competition = c.req.query("competition")?.trim().toUpperCase() ?? "";
    const utcDate = c.req.query("date")?.trim() ?? "";
    const homeName = c.req.query("home")?.trim().slice(0, 120) ?? "";
    const awayName = c.req.query("away")?.trim().slice(0, 120) ?? "";
    const rawVenue = c.req.query("venue")?.trim().slice(0, 160) ?? "";
    const fallbackContext =
      isCompetitionCode(competition) &&
      utcDate.length <= 40 &&
      Number.isFinite(Date.parse(utcDate)) &&
      homeName.length > 0 &&
      awayName.length > 0
        ? {
            competition,
            utcDate,
            homeName,
            awayName,
            venue: rawVenue || null,
          }
        : undefined;
    const { payload, status, cacheControl } = await feed.getMatchDetail(
      matchId,
      fresh,
      fallbackContext,
    );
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
  })
  .get("/chat", async (c) => {
    const room = sanitizeRoomId(c.req.query("room"));
    if (!room) {
      return c.json({ error: "Invalid chat room" }, 400);
    }
    const payload = await chat.getMessages(room);
    return c.json(payload, 200, { "Cache-Control": "no-store" });
  })
  .get("/viewers", async (c) => {
    const match = sanitizeMatchRoom(c.req.query("match"));
    if (!match) return c.json({ error: "Invalid match" }, 400);
    const payload = await viewers.getCount(match);
    return c.json(payload, 200, { "Cache-Control": "no-store" });
  })
  .post("/viewers", async (c) => {
    let body: { match?: unknown; viewer?: unknown };
    try {
      body = (await c.req.json()) as { match?: unknown; viewer?: unknown };
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const match = sanitizeMatchRoom(body.match);
    const viewer = sanitizeViewerId(body.viewer);
    if (!match || !viewer) return c.json({ error: "Invalid viewer presence" }, 400);
    const payload = await viewers.heartbeat(match, viewer);
    return c.json(payload, 200, { "Cache-Control": "no-store" });
  })
  .delete("/viewers", async (c) => {
    const match = sanitizeMatchRoom(c.req.query("match"));
    const viewer = sanitizeViewerId(c.req.query("viewer"));
    if (!match || !viewer) return c.json({ error: "Invalid viewer presence" }, 400);
    const payload = await viewers.leave(match, viewer);
    return c.json(payload, 200, { "Cache-Control": "no-store" });
  })
  .post("/chat", async (c) => {
    let body: { room?: string; author?: unknown; text?: unknown };
    try {
      body = (await c.req.json()) as { room?: string; author?: unknown; text?: unknown };
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const room = sanitizeRoomId(body.room);
    if (!room) {
      return c.json({ error: "Invalid chat room" }, 400);
    }
    const result = await chat.postMessage({
      room,
      author: body.author,
      text: body.text,
    });
    if ("error" in result) {
      return c.json({ error: result.error }, 400);
    }
    return c.json(result.payload, 201, { "Cache-Control": "no-store" });
  })
  .delete("/chat", async (c) => {
    const configuredKey = process.env.CHAT_MODERATION_KEY?.trim();
    if (!configuredKey) {
      return c.json({ error: "Comment deletion is not configured on the server." }, 503);
    }
    if (c.req.header("x-chat-moderation-key") !== configuredKey) {
      return c.json({ error: "Moderator access was denied." }, 403);
    }

    const room = sanitizeRoomId(c.req.query("room"));
    const messageId = c.req.query("id")?.trim();
    if (!room || !messageId || !/^[a-zA-Z0-9_-]{1,100}$/.test(messageId)) {
      return c.json({ error: "Invalid chat comment." }, 400);
    }

    const result = await chat.deleteMessage(room, messageId);
    if ("error" in result) {
      return c.json({ error: result.error }, 404);
    }
    return c.json(result.payload, 200, { "Cache-Control": "no-store" });
  });

export const app = new Hono();
app.use("*", trimTrailingSlash());
app.route("/api", api);
app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

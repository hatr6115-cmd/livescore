import "./env";
import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { app } from "./app";

const distDir = "./dist";
if (existsSync(`${distDir}/index.html`)) {
  app.use("/*", serveStatic({ root: distDir }));
  app.get("*", serveStatic({ path: `${distDir}/index.html` }));
}

const port = Number(process.env.PORT ?? 8787);

serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.log(
    `Eddysports listening on http://${info.address}:${info.port} (feed: ${process.env.FOOTBALL_DATA_TOKEN ? "live" : "demo"})`,
  );
});

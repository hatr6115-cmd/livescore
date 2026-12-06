import type { IncomingMessage, ServerResponse } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { app } from "./app";

const listener = getRequestListener(app.fetch);

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url) {
    const parsed = new URL(req.url, "http://localhost");
    const rewrittenPath = parsed.searchParams.get("__path");
    if (rewrittenPath) {
      parsed.searchParams.delete("__path");
      const qs = parsed.searchParams.toString();
      const normalized = rewrittenPath.startsWith("/") ? rewrittenPath : `/${rewrittenPath}`;
      req.url = `/api${normalized}${qs ? `?${qs}` : ""}`;
    }
  }
  return listener(req, res);
}

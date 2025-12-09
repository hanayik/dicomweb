// HTTP server setup

import { HTTP_PORT } from "../config";
import { routes } from "./routes";

export function startHttpServer() {
  const server = Bun.serve({
    port: HTTP_PORT,
    routes,
    // Fallback for unmatched routes
    fetch(req) {
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });

  console.log(`HTTP API listening on port ${HTTP_PORT}`);
  return server;
}

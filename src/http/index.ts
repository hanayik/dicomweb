// HTTP server setup

import { HTTP_PORT } from "../config";
import { dicomwebRoutes } from "./dicomweb";

// Health check endpoint
const healthRoute = new Response("OK");

export function startHttpServer() {
  const server = Bun.serve({
    port: HTTP_PORT,
    routes: {
      "/health": healthRoute,
      ...dicomwebRoutes,
    },
    // Fallback for unmatched routes
    fetch(req) {
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });

  console.log(`HTTP API listening on port ${HTTP_PORT}`);
  console.log(`DICOMweb endpoints available at /dicomweb/*`);
  return server;
}

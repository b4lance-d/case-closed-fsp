// Builds the Fastify app: API + the built frontend on one origin (port 3000).

import { existsSync } from "node:fs";
import path from "node:path";

import fastifyRateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";

import type { Config } from "./config.ts";
import { openDb } from "./db.ts";
import { fileRoutes } from "./routes/files.ts";
import { sweep } from "./storage.ts";

// The page may only load code from this server. 'wasm-unsafe-eval' lets the Argon2 WebAssembly
// run; nothing else is allowed to evaluate code. Fonts come from Google Fonts.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export async function buildApp(config: Config) {
  const app = Fastify({ logger: config.logger, bodyLimit: 16 * 1024 });
  const db = openDb(config.dataDir);

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("content-security-policy", CSP);
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-frame-options", "DENY");
    return payload;
  });

  await app.register(fastifyRateLimit, { global: false });
  fileRoutes(app, config, db);

  const hasWeb = existsSync(path.join(config.webDir, "index.html"));
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: config.webDir,
      setHeaders(res, filePath) {
        const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
        res.header("cache-control", immutable ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
  }

  // Unknown API paths get JSON; any other page (e.g. /f/:id) gets the single-page app.
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api/") || req.method !== "GET") {
      return reply.code(404).send({ error: "not_found", message: "No such endpoint" });
    }
    if (!hasWeb) {
      return reply.code(503).type("text/plain").send("Frontend not built yet: run `npm run build`.");
    }
    return reply.header("cache-control", "no-cache").sendFile("index.html");
  });

  // Burn expired packages every minute.
  await sweep(db, config.dataDir);
  const timer = setInterval(() => {
    sweep(db, config.dataDir).catch((err) => app.log.error(err, "cleanup failed"));
  }, config.cleanupIntervalMs);
  timer.unref();

  app.addHook("onClose", async () => {
    clearInterval(timer);
    db.close();
  });

  return { app, db };
}

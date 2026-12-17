// The file API from the diagrams:
//   POST /api/files              upload ciphertext + public metadata
//   GET  /api/files/:id/meta     mode, salt, Argon2 settings (needed before the password step)
//   GET  /api/files/:id          link mode: return the ciphertext
//   POST /api/files/:id/unlock   password mode: return the ciphertext only if the token matches

import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm, stat } from "node:fs/promises";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import type { Config } from "../config.ts";
import type { Db, FileRow } from "../db.ts";
import { ID_PATTERN, blobPath, newId, removeBlob } from "../storage.ts";
import { ValidationError, parseUploadMeta } from "../validate.ts";

/** Smallest valid package: 16-byte header + one 16-byte GCM tag (+ a few bundle bytes). */
const MIN_CIPHER_BYTES = 32;

type IdParams = { Params: { id: string } };

class TooLarge extends Error {}

/** Behind `cloudflared` the visitor's address arrives in cf-connecting-ip. */
export function clientIp(req: FastifyRequest): string {
  const cf = req.headers["cf-connecting-ip"];
  return (typeof cf === "string" && cf) || req.ip;
}

function sendError(reply: FastifyReply, status: number, error: string, message: string, extra = {}) {
  return reply.code(status).send({ error, message, ...extra });
}

function gone(reply: FastifyReply) {
  return sendError(reply, 404, "not_found", "This package expired, was picked up, or never existed");
}

export function fileRoutes(app: FastifyInstance, config: Config, db: Db) {
  // Uploads arrive as a raw stream; we write it straight to disk without buffering it in memory.
  app.addContentTypeParser("application/octet-stream", (_req, payload, done) => done(null, payload));

  app.get("/api/config", async () => ({
    maxUploadBytes: config.maxUploadBytes,
    maxRetentionSeconds: config.maxRetentionSeconds,
    maxUnlockAttempts: config.maxUnlockAttempts,
  }));

  app.post(
    "/api/files",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute", keyGenerator: clientIp } } },
    async (req, reply) => {
      let meta;
      try {
        meta = parseUploadMeta(req.headers["x-ssdev-meta"], config.maxRetentionSeconds);
      } catch (err) {
        if (err instanceof ValidationError) return sendError(reply, 400, "bad_meta", err.message);
        throw err;
      }
      if (!req.headers["content-type"]?.startsWith("application/octet-stream") || !req.body) {
        return sendError(reply, 415, "bad_type", "Send the ciphertext as application/octet-stream");
      }

      const declared = Number(req.headers["content-length"] ?? 0);
      if (declared > config.maxUploadBytes) {
        return sendError(reply, 413, "too_large", `Limit is ${config.maxUploadBytes} bytes`);
      }
      if (db.totalSize() + Math.max(declared, 0) > config.maxStorageBytes) {
        return sendError(reply, 507, "storage_full", "The server is full right now, try later");
      }

      const id = newId();
      const finalPath = blobPath(config.dataDir, id);
      const partPath = `${finalPath}.part`;
      let size = 0;
      const limiter = new Transform({
        transform(chunk: Buffer, _enc, callback) {
          size += chunk.length;
          if (size > config.maxUploadBytes) callback(new TooLarge());
          else callback(null, chunk);
        },
      });

      try {
        await pipeline(req.body as Readable, limiter, createWriteStream(partPath));
      } catch (err) {
        await rm(partPath, { force: true });
        if (err instanceof TooLarge) {
          reply.header("connection", "close");
          return sendError(reply, 413, "too_large", `Limit is ${config.maxUploadBytes} bytes`);
        }
        throw err;
      }
      if (size < MIN_CIPHER_BYTES) {
        await rm(partPath, { force: true });
        return sendError(reply, 400, "too_small", "That is not an encrypted package");
      }
      await rename(partPath, finalPath);

      const now = Date.now();
      const expiresAt = now + (meta.expiresInSeconds ?? config.maxRetentionSeconds) * 1000;
      db.insert({
        id,
        mode: meta.mode,
        size,
        salt: meta.salt,
        kdf: meta.kdf ? JSON.stringify(meta.kdf) : null,
        verifier: meta.verifier,
        max_downloads: meta.maxDownloads,
        created_at: now,
        expires_at: expiresAt,
      });
      req.log.info({ id, mode: meta.mode, size }, "package stored");
      return reply.code(201).send({ id, expiresAt });
    },
  );

  app.get<IdParams>(
    "/api/files/:id/meta",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute", keyGenerator: clientIp } } },
    async (req, reply) => {
      const row = ID_PATTERN.test(req.params.id) ? db.get(req.params.id, Date.now()) : undefined;
      if (!row) return gone(reply);
      reply.header("cache-control", "no-store");
      return {
        id: row.id,
        mode: row.mode,
        size: row.size,
        salt: row.salt,
        kdf: row.kdf ? JSON.parse(row.kdf) : null,
        expiresAt: row.expires_at,
        downloadsLeft: row.max_downloads === null ? null : row.max_downloads - row.downloads,
      };
    },
  );

  /** Counts the pickup, streams the ciphertext, and burns the package after the last pickup. */
  async function sendCipher(row: FileRow, reply: FastifyReply) {
    const path = blobPath(config.dataDir, row.id);
    if (!(await stat(path).catch(() => null))) {
      db.remove(row.id);
      return gone(reply);
    }
    const counted = db.recordDownload(row.id, Date.now());
    if (!counted) return gone(reply);

    const lastPickup = counted.max_downloads !== null && counted.downloads >= counted.max_downloads;
    if (lastPickup) db.remove(row.id);

    const stream = createReadStream(path);
    if (lastPickup) stream.on("close", () => void removeBlob(config.dataDir, row.id));
    return reply
      .header("content-type", "application/octet-stream")
      .header("content-length", row.size)
      .header("cache-control", "no-store")
      .send(stream);
  }

  app.get<IdParams>(
    "/api/files/:id",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute", keyGenerator: clientIp } } },
    async (req, reply) => {
      const row = ID_PATTERN.test(req.params.id) ? db.get(req.params.id, Date.now()) : undefined;
      if (!row) return gone(reply);
      if (row.mode !== "link") {
        return sendError(reply, 403, "password_required", "Use POST /api/files/:id/unlock");
      }
      return sendCipher(row, reply);
    },
  );

  app.post<IdParams & { Body: { token: string } }>(
    "/api/files/:id/unlock",
    {
      // Brute-force protection: 5 tries per minute per visitor and package...
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 minute",
          keyGenerator: (req: FastifyRequest) =>
            `${clientIp(req)}:${(req.params as { id?: string }).id ?? ""}`,
        },
      },
      schema: {
        body: {
          type: "object",
          required: ["token"],
          additionalProperties: false,
          properties: { token: { type: "string", pattern: "^[A-Za-z0-9_-]{43}$" } },
        },
      },
    },
    async (req, reply) => {
      const row = ID_PATTERN.test(req.params.id) ? db.get(req.params.id, Date.now()) : undefined;
      if (!row) return gone(reply);
      if (row.mode !== "password" || !row.verifier) {
        return sendError(reply, 400, "not_locked", "This package has no password");
      }

      const presented = createHash("sha256").update(Buffer.from(req.body.token, "base64url")).digest();
      const expected = Buffer.from(row.verifier, "base64url");
      if (presented.length === expected.length && timingSafeEqual(presented, expected)) {
        return sendCipher(row, reply);
      }

      // ...and a hard cap: after too many wrong passwords the package burns.
      const failures = db.recordFailedUnlock(row.id);
      const attemptsLeft = Math.max(0, config.maxUnlockAttempts - failures);
      if (attemptsLeft === 0) {
        db.remove(row.id);
        await removeBlob(config.dataDir, row.id);
      }
      return sendError(reply, 401, "wrong_password", "Wrong password", { attemptsLeft });
    },
  );
}

// Server settings. Every value can be changed with an environment variable.

import path from "node:path";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "..", "..");

export type Config = {
  host: string;
  port: number;
  /** SQLite database and encrypted blobs live here. */
  dataDir: string;
  /** The built frontend (npm run build). */
  webDir: string;
  maxUploadBytes: number;
  maxStorageBytes: number;
  maxRetentionSeconds: number;
  maxUnlockAttempts: number;
  cleanupIntervalMs: number;
  logger: boolean;
};

function num(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value;
}

const MB = 1024 * 1024;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    // 127.0.0.1: only this computer (and cloudflared running on it) can reach the server.
    host: env["HOST"] || "127.0.0.1",
    port: num(env, "PORT", 3000),
    dataDir: path.resolve(PROJECT_ROOT, env["DATA_DIR"] || "data"),
    webDir: path.resolve(PROJECT_ROOT, "site-ssdev", "dist"),
    maxUploadBytes: num(env, "MAX_UPLOAD_MB", 100) * MB,
    maxStorageBytes: num(env, "MAX_STORAGE_MB", 2048) * MB,
    maxRetentionSeconds: num(env, "MAX_RETENTION_HOURS", 7 * 24) * 3600,
    maxUnlockAttempts: num(env, "MAX_UNLOCK_ATTEMPTS", 10),
    cleanupIntervalMs: 60_000,
    logger: env["LOG"] !== "off",
  };
}

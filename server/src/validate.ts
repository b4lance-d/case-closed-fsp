// Checks the public metadata that comes with an upload (header x-ssdev-meta).

import type { Mode } from "./db.ts";

export type KdfParams = { alg: "argon2id"; memoryKiB: number; iterations: number; parallelism: number };

export type UploadMeta = {
  mode: Mode;
  salt: string;
  kdf: KdfParams | null;
  verifier: string | null;
  maxDownloads: number | null;
  expiresInSeconds: number | null;
};

export class ValidationError extends Error {}

const SALT_RE = /^[A-Za-z0-9_-]{22}$/; // 16 bytes
const HASH_RE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes

function intIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function fail(message: string): never {
  throw new ValidationError(message);
}

export function parseUploadMeta(header: unknown, maxRetentionSeconds: number): UploadMeta {
  if (typeof header !== "string" || header.length > 2000) fail("Missing x-ssdev-meta header");
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(header);
  } catch {
    fail("x-ssdev-meta is not JSON");
  }
  if (typeof raw !== "object" || raw === null) fail("x-ssdev-meta must be an object");

  const { mode, salt, kdf, verifier, maxDownloads, expiresInSeconds } = raw;
  if (mode !== "link" && mode !== "password") fail("mode must be link or password");
  if (typeof salt !== "string" || !SALT_RE.test(salt)) fail("salt must be 16 bytes, base64url");
  if (maxDownloads !== null && !intIn(maxDownloads, 1, 100)) fail("maxDownloads must be 1..100 or null");
  if (expiresInSeconds !== null && !intIn(expiresInSeconds, 60, maxRetentionSeconds)) {
    fail(`expiresInSeconds must be 60..${maxRetentionSeconds} or null`);
  }

  if (mode === "link") {
    if (kdf !== undefined || verifier !== undefined) fail("link mode takes no kdf or verifier");
    return { mode, salt, kdf: null, verifier: null, maxDownloads, expiresInSeconds };
  }

  if (typeof verifier !== "string" || !HASH_RE.test(verifier)) fail("verifier must be 32 bytes, base64url");
  const k = kdf as Partial<KdfParams> | undefined;
  if (
    !k ||
    k.alg !== "argon2id" ||
    !intIn(k.memoryKiB, 8 * 1024, 256 * 1024) ||
    !intIn(k.iterations, 1, 10) ||
    !intIn(k.parallelism, 1, 4)
  ) {
    fail("kdf must be argon2id with sane settings");
  }
  return {
    mode,
    salt,
    kdf: { alg: "argon2id", memoryKiB: k.memoryKiB, iterations: k.iterations, parallelism: k.parallelism },
    verifier,
    maxDownloads,
    expiresInSeconds,
  };
}

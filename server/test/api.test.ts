import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";

type App = Awaited<ReturnType<typeof buildApp>>["app"];

let app: App;
let dataDir: string;

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), "ssdev-test-"));
  const config = { ...loadConfig({ LOG: "off", MAX_UPLOAD_MB: "1" }), dataDir };
  ({ app } = await buildApp(config));
});

afterEach(async () => {
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const b64 = (bytes: Buffer) => bytes.toString("base64url");
const fakeCipher = randomBytes(4096); // the server never looks inside

function upload(meta: object, body: Buffer = fakeCipher, ip = "1.1.1.1") {
  return app.inject({
    method: "POST",
    url: "/api/files",
    headers: {
      "content-type": "application/octet-stream",
      "x-ssdev-meta": JSON.stringify(meta),
      "cf-connecting-ip": ip,
    },
    payload: body,
  });
}

const linkMeta = { mode: "link", salt: b64(randomBytes(16)), maxDownloads: 1, expiresInSeconds: 3600 };

describe("link mode", () => {
  it("stores ciphertext, serves meta, and burns after the last download", async () => {
    const res = await upload(linkMeta);
    expect(res.statusCode).toBe(201);
    const { id } = res.json();

    const meta = await app.inject(`/api/files/${id}/meta`);
    expect(meta.json()).toMatchObject({ mode: "link", size: fakeCipher.length, downloadsLeft: 1, kdf: null });

    const first = await app.inject(`/api/files/${id}`);
    expect(first.statusCode).toBe(200);
    expect(first.rawPayload.equals(fakeCipher)).toBe(true);

    const second = await app.inject(`/api/files/${id}`);
    expect(second.statusCode).toBe(404);
    expect((await app.inject(`/api/files/${id}/meta`)).statusCode).toBe(404);
  });

  it("rejects bad metadata and oversize uploads", async () => {
    expect((await upload({ ...linkMeta, salt: "short" })).statusCode).toBe(400);
    expect((await upload({ ...linkMeta, expiresInSeconds: 999 * 24 * 3600 })).statusCode).toBe(400);
    expect((await upload(linkMeta, randomBytes(2 * 1024 * 1024))).statusCode).toBe(413);
    // Nothing half-written is left behind.
    expect(readdirSync(path.join(dataDir, "blobs"))).toEqual([]);
  });
});

describe("password mode", () => {
  const token = randomBytes(32);
  const passwordMeta = {
    mode: "password",
    salt: b64(randomBytes(16)),
    kdf: { alg: "argon2id", memoryKiB: 65536, iterations: 3, parallelism: 1 },
    verifier: b64(createHash("sha256").update(token).digest()),
    maxDownloads: 3,
    expiresInSeconds: 3600,
  };

  function unlock(id: string, t: Buffer, ip = "2.2.2.2") {
    return app.inject({
      method: "POST",
      url: `/api/files/${id}/unlock`,
      headers: { "cf-connecting-ip": ip },
      payload: { token: b64(t) },
    });
  }

  it("returns Argon2 settings in meta and the ciphertext only for the right token", async () => {
    const { id } = (await upload(passwordMeta)).json();

    const meta = (await app.inject(`/api/files/${id}/meta`)).json();
    expect(meta).toMatchObject({ mode: "password", salt: passwordMeta.salt, kdf: passwordMeta.kdf });
    expect(meta).not.toHaveProperty("verifier");

    expect((await app.inject(`/api/files/${id}`)).statusCode).toBe(403);

    const wrong = await unlock(id, randomBytes(32));
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toMatchObject({ error: "wrong_password", attemptsLeft: 9 });

    const right = await unlock(id, token);
    expect(right.statusCode).toBe(200);
    expect(right.rawPayload.equals(fakeCipher)).toBe(true);
  });

  it("rate-limits unlock attempts", async () => {
    const { id } = (await upload(passwordMeta)).json();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await unlock(id, randomBytes(32), "3.3.3.3")).statusCode);
    expect(codes.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(codes[5]).toBe(429);
  });

  it("burns the package after too many wrong passwords", async () => {
    const { id } = (await upload(passwordMeta)).json();
    for (let i = 0; i < 10; i++) await unlock(id, randomBytes(32), `10.0.0.${i}`);
    expect((await app.inject(`/api/files/${id}/meta`)).statusCode).toBe(404);
  });
});

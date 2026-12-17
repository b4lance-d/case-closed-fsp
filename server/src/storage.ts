// Encrypted blobs on local disk: data/blobs/<id>.bin. The server cannot read them.

import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

import type { Db } from "./db.ts";

export const ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/** 128-bit random id, base64url (22 characters). Unguessable, so links cannot be enumerated. */
export function newId(): string {
  return randomBytes(16).toString("base64url");
}

export function blobDir(dataDir: string): string {
  const dir = path.join(dataDir, "blobs");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function blobPath(dataDir: string, id: string): string {
  if (!ID_PATTERN.test(id)) throw new Error("Bad id");
  return path.join(blobDir(dataDir), `${id}.bin`);
}

export async function removeBlob(dataDir: string, id: string): Promise<void> {
  // On Windows a file that is still being streamed cannot be deleted yet;
  // the next sweep picks it up as an orphan.
  await rm(blobPath(dataDir, id), { force: true }).catch(() => {});
}

/** Deletes expired packages, and blobs that no longer have a database row. */
export async function sweep(db: Db, dataDir: string, now = Date.now()): Promise<number> {
  let removed = 0;
  for (const id of db.expiredIds(now)) {
    db.remove(id);
    await removeBlob(dataDir, id);
    removed++;
  }

  const dir = blobDir(dataDir);
  const known = db.allIds();
  for (const name of await readdir(dir)) {
    const full = path.join(dir, name);
    const id = name.replace(/\.bin$/, "");
    if (name.endsWith(".bin") && known.has(id)) continue;
    // Unfinished uploads (.part) get an hour before they count as abandoned.
    const info = await stat(full).catch(() => null);
    if (!info || (name.endsWith(".part") && now - info.mtimeMs < 3600_000)) continue;
    await rm(full, { force: true }).catch(() => {});
  }
  return removed;
}

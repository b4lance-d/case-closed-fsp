// SQLite holds metadata only: mode, salt, Argon2 settings, verifier hash, limits.
// No keys, no passwords, no file names, no file contents.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Mode = "link" | "password";

export type FileRow = {
  id: string;
  mode: Mode;
  size: number;
  salt: string;
  kdf: string | null; // JSON with the Argon2id settings (password mode)
  verifier: string | null; // base64url SHA-256 of the unlock token (password mode)
  max_downloads: number | null;
  downloads: number;
  failed_attempts: number;
  created_at: number;
  expires_at: number;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS files (
  id              TEXT PRIMARY KEY,
  mode            TEXT NOT NULL CHECK (mode IN ('link', 'password')),
  size            INTEGER NOT NULL,
  salt            TEXT NOT NULL,
  kdf             TEXT,
  verifier        TEXT,
  max_downloads   INTEGER,
  downloads       INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  expires_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS files_expires_at ON files (expires_at);
`;

export function openDb(dataDir: string) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, "metadata.sqlite"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(SCHEMA);

  const insertStmt = db.prepare(`
    INSERT INTO files (id, mode, size, salt, kdf, verifier, max_downloads, created_at, expires_at)
    VALUES (:id, :mode, :size, :salt, :kdf, :verifier, :max_downloads, :created_at, :expires_at)`);
  const getStmt = db.prepare("SELECT * FROM files WHERE id = ? AND expires_at > ?");
  // One atomic statement, so two parallel downloads cannot both take the last pickup.
  const downloadStmt = db.prepare(`
    UPDATE files SET downloads = downloads + 1
    WHERE id = ? AND expires_at > ? AND (max_downloads IS NULL OR downloads < max_downloads)
    RETURNING downloads, max_downloads`);
  const failStmt = db.prepare(
    "UPDATE files SET failed_attempts = failed_attempts + 1 WHERE id = ? RETURNING failed_attempts",
  );
  const removeStmt = db.prepare("DELETE FROM files WHERE id = ?");
  const expiredStmt = db.prepare("SELECT id FROM files WHERE expires_at <= ?");
  const allIdsStmt = db.prepare("SELECT id FROM files");
  const totalStmt = db.prepare("SELECT COALESCE(SUM(size), 0) AS total FROM files");

  return {
    insert(row: Omit<FileRow, "downloads" | "failed_attempts">): void {
      insertStmt.run(row);
    },
    get(id: string, now: number): FileRow | undefined {
      return getStmt.get(id, now) as FileRow | undefined;
    },
    /** Counts one pickup. Returns undefined if the file is gone or used up. */
    recordDownload(id: string, now: number) {
      return downloadStmt.get(id, now) as
        | { downloads: number; max_downloads: number | null }
        | undefined;
    },
    recordFailedUnlock(id: string): number {
      const row = failStmt.get(id) as { failed_attempts: number } | undefined;
      return row?.failed_attempts ?? Infinity;
    },
    remove(id: string): void {
      removeStmt.run(id);
    },
    expiredIds(now: number): string[] {
      return (expiredStmt.all(now) as { id: string }[]).map((r) => r.id);
    },
    allIds(): Set<string> {
      return new Set((allIdsStmt.all() as { id: string }[]).map((r) => r.id));
    },
    totalSize(): number {
      return Number((totalStmt.get() as { total: number }).total);
    },
    close(): void {
      db.close();
    },
  };
}

export type Db = ReturnType<typeof openDb>;

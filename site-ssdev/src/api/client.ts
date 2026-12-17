// Calls to the server API. Only ciphertext and public parameters go over the wire.

import type { Argon2Params } from "@/crypto/argon2";

export type Mode = "link" | "password";

export type ServerConfig = {
  maxUploadBytes: number;
  maxRetentionSeconds: number;
  maxUnlockAttempts: number;
};

export type FileMeta = {
  id: string;
  mode: Mode;
  size: number;
  salt: string;
  kdf: ({ alg: "argon2id" } & Argon2Params) | null;
  expiresAt: number;
  downloadsLeft: number | null;
};

export type UploadMeta = {
  mode: Mode;
  salt: string;
  kdf?: { alg: "argon2id" } & Argon2Params;
  verifier?: string;
  maxDownloads: number | null;
  expiresInSeconds: number | null;
};

export class ApiError extends Error {
  status: number;
  code: string;
  attemptsLeft: number | undefined;
  constructor(status: number, code: string, message: string, attemptsLeft?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.attemptsLeft = attemptsLeft;
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    attemptsLeft?: number;
  };
  return new ApiError(res.status, body.error ?? "error", body.message ?? res.statusText, body.attemptsLeft);
}

export async function getConfig(): Promise<ServerConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw await errorFrom(res);
  return res.json();
}

export async function getMeta(id: string): Promise<FileMeta> {
  const res = await fetch(`/api/files/${encodeURIComponent(id)}/meta`, { cache: "no-store" });
  if (!res.ok) throw await errorFrom(res);
  return res.json();
}

/** XMLHttpRequest instead of fetch, because it reports upload progress. */
export function uploadCipher(
  cipher: Blob,
  meta: UploadMeta,
  onProgress?: (sent: number, total: number) => void,
): Promise<{ id: string; expiresAt: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/files");
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.setRequestHeader("x-ssdev-meta", JSON.stringify(meta));
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded, e.total || cipher.size);
    xhr.onerror = () => reject(new ApiError(0, "network", "Network error during upload"));
    xhr.onload = () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // not JSON
      }
      if (xhr.status === 201) resolve(body as { id: string; expiresAt: number });
      else
        reject(
          new ApiError(xhr.status, String(body["error"] ?? "error"), String(body["message"] ?? xhr.statusText)),
        );
    };
    xhr.send(cipher);
  });
}

async function readWithProgress(res: Response, onProgress?: (got: number, total: number) => void) {
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body) return res.blob();
  const reader = res.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress?.(got, total);
  }
  return new Blob(parts);
}

/** Link mode: GET /api/files/:id returns the ciphertext (the key stays in the # part). */
export async function downloadCipher(id: string, onProgress?: (got: number, total: number) => void) {
  const res = await fetch(`/api/files/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) throw await errorFrom(res);
  return readWithProgress(res, onProgress);
}

/** Password mode: POST /api/files/:id/unlock returns the ciphertext only for the right token. */
export async function unlockCipher(
  id: string,
  unlockToken: string,
  onProgress?: (got: number, total: number) => void,
) {
  const res = await fetch(`/api/files/${encodeURIComponent(id)}/unlock`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: unlockToken }),
    cache: "no-store",
  });
  if (!res.ok) throw await errorFrom(res);
  return readWithProgress(res, onProgress);
}

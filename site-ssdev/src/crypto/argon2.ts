// Argon2id password hashing (hash-wasm). In the page it always runs inside a Web Worker,
// so the 64 MiB / 3-pass computation does not freeze the interface.

import { argon2id } from "hash-wasm";

export type Argon2Params = { memoryKiB: number; iterations: number; parallelism: number };

export const DEFAULT_ARGON2: Argon2Params = { memoryKiB: 64 * 1024, iterations: 3, parallelism: 1 };

/** Bounds the downloader accepts from the server, so a bad server cannot hang the browser. */
export function checkArgon2Params(p: Argon2Params): Argon2Params {
  const ok =
    Number.isInteger(p.memoryKiB) &&
    p.memoryKiB >= 8 * 1024 &&
    p.memoryKiB <= 256 * 1024 &&
    Number.isInteger(p.iterations) &&
    p.iterations >= 1 &&
    p.iterations <= 10 &&
    Number.isInteger(p.parallelism) &&
    p.parallelism >= 1 &&
    p.parallelism <= 4;
  if (!ok) throw new Error("Unsupported password settings");
  return p;
}

/** Runs Argon2id on the current thread. Use `argon2InWorker` from the page. */
export async function argon2Raw(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  params: Argon2Params,
): Promise<Uint8Array<ArrayBuffer>> {
  const out = await argon2id({
    password,
    salt,
    memorySize: params.memoryKiB,
    iterations: params.iterations,
    parallelism: params.parallelism,
    hashLength: 32,
    outputType: "binary",
  });
  return new Uint8Array(out);
}

export type WorkerRequest = { password: string; salt: Uint8Array<ArrayBuffer>; params: Argon2Params };
export type WorkerReply = { ok: true; hash: Uint8Array<ArrayBuffer> } | { ok: false; error: string };

export function argon2InWorker(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  params: Argon2Params,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./argon2.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      worker.terminate();
      if (event.data.ok) resolve(event.data.hash);
      else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || "Password hashing failed"));
    };
    const request: WorkerRequest = { password, salt, params };
    worker.postMessage(request);
  });
}

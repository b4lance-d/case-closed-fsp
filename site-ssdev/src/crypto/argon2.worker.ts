// Web Worker: computes Argon2id off the main thread.

import { argon2Raw, type WorkerReply, type WorkerRequest } from "./argon2";

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { password, salt, params } = event.data;
  let reply: WorkerReply;
  try {
    reply = { ok: true, hash: await argon2Raw(password, salt, params) };
  } catch (err) {
    reply = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(reply);
};

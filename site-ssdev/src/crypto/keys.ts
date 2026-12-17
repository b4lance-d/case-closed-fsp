// Key derivation. Everything here runs in the browser; the server never sees a key.
//
// Link mode:      secret (32 random bytes, kept after # in the link)
//                   -> HKDF-SHA256(salt, "file-key")     -> AES-256-GCM key
// Password mode:  Argon2id(password, salt, 64 MiB, 3 passes) -> master (32 bytes)
//                   -> HKDF-SHA256(salt, "file-key")     -> AES-256-GCM key
//                   -> HKDF-SHA256(salt, "unlock-token") -> unlock token ("the number")
//                 The server stores only SHA-256(unlock token) and hands the ciphertext
//                 out only to someone who sends the matching token.

import { toBase64Url } from "./bytes";

export const SALT_SIZE = 16;
export const LINK_SECRET_SIZE = 32;
const INFO_FILE_KEY = new TextEncoder().encode("ssdev/v1/file-key");
const INFO_UNLOCK_TOKEN = new TextEncoder().encode("ssdev/v1/unlock-token");

async function hkdf(
  ikm: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const base = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, base, 256);
  return new Uint8Array(bits);
}

async function aesKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  // Not extractable: page scripts can use the key but cannot read it back out.
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function keyFromLinkSecret(
  secret: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  if (secret.length !== LINK_SECRET_SIZE) throw new Error("The key in the link is damaged");
  return aesKey(await hkdf(secret, salt, INFO_FILE_KEY));
}

export async function keysFromPasswordMaster(
  master: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
): Promise<{ fileKey: CryptoKey; unlockToken: Uint8Array<ArrayBuffer> }> {
  const [fileKeyRaw, unlockToken] = await Promise.all([
    hkdf(master, salt, INFO_FILE_KEY),
    hkdf(master, salt, INFO_UNLOCK_TOKEN),
  ]);
  return { fileKey: await aesKey(fileKeyRaw), unlockToken };
}

/** What the server stores to check an unlock token: base64url(SHA-256(token)). */
export async function verifierFor(unlockToken: Uint8Array<ArrayBuffer>): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", unlockToken)));
}

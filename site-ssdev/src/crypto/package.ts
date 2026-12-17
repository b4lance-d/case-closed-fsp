// The two flows from the diagrams, built from the pieces in this folder.
// Uploader: files -> bundle -> key (random or from password) -> encrypt in 1 MiB chunks.
// Downloader: key (from # or from password) -> decrypt -> files.

import { argon2InWorker, checkArgon2Params, DEFAULT_ARGON2, type Argon2Params } from "./argon2";
import { fromBase64Url, randomBytes, toBase64Url } from "./bytes";
import { packFiles, unpackFiles, type UnpackedFile } from "./bundle";
import { decryptBlob, encryptBlob, type Progress } from "./chunks";
import { keyFromLinkSecret, keysFromPasswordMaster, LINK_SECRET_SIZE, SALT_SIZE, verifierFor } from "./keys";

export type Argon2Hasher = (
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  params: Argon2Params,
) => Promise<Uint8Array<ArrayBuffer>>;

export type SealedLink = { cipher: Blob; salt: string; linkSecret: string };
export type SealedPassword = { cipher: Blob; salt: string; kdf: Argon2Params; verifier: string };

export async function sealForLink(files: File[], onProgress?: Progress): Promise<SealedLink> {
  const secret = randomBytes(LINK_SECRET_SIZE); // crypto.getRandomValues, 256 bit
  const salt = randomBytes(SALT_SIZE);
  const key = await keyFromLinkSecret(secret, salt);
  const cipher = await encryptBlob(key, packFiles(files), onProgress);
  return { cipher, salt: toBase64Url(salt), linkSecret: toBase64Url(secret) };
}

export async function sealWithPassword(
  files: File[],
  password: string,
  onProgress?: Progress,
  hasher: Argon2Hasher = argon2InWorker,
  kdf: Argon2Params = DEFAULT_ARGON2,
): Promise<SealedPassword> {
  const salt = randomBytes(SALT_SIZE);
  const master = await hasher(password, salt, kdf);
  const { fileKey, unlockToken } = await keysFromPasswordMaster(master, salt);
  const cipher = await encryptBlob(fileKey, packFiles(files), onProgress);
  return { cipher, salt: toBase64Url(salt), kdf, verifier: await verifierFor(unlockToken) };
}

export async function openWithLinkSecret(
  cipher: Blob,
  linkSecret: string,
  salt: string,
  onProgress?: Progress,
): Promise<UnpackedFile[]> {
  const key = await keyFromLinkSecret(fromBase64Url(linkSecret), fromBase64Url(salt));
  return unpackFiles(await decryptBlob(key, cipher, onProgress));
}

/** Step 1 of the password flow: turn the password into the file key and the unlock token. */
export async function passwordKeys(
  password: string,
  salt: string,
  kdf: Argon2Params,
  hasher: Argon2Hasher = argon2InWorker,
): Promise<{ fileKey: CryptoKey; unlockToken: string }> {
  const saltBytes = fromBase64Url(salt);
  const master = await hasher(password, saltBytes, checkArgon2Params(kdf));
  const { fileKey, unlockToken } = await keysFromPasswordMaster(master, saltBytes);
  return { fileKey, unlockToken: toBase64Url(unlockToken) };
}

/** Step 2 of the password flow, after the server returned the ciphertext. */
export async function openWithFileKey(
  cipher: Blob,
  fileKey: CryptoKey,
  onProgress?: Progress,
): Promise<UnpackedFile[]> {
  return unpackFiles(await decryptBlob(fileKey, cipher, onProgress));
}

// AES-256-GCM encryption of a Blob in 1 MiB chunks (see format.ts for the layout).

import { randomBytes } from "./bytes";
import {
  CHUNK_SIZE,
  HEADER_SIZE,
  NONCE_PREFIX_SIZE,
  TAG_SIZE,
  chunkAad,
  chunkCount,
  chunkNonce,
  makeHeader,
  parseHeader,
} from "./format";

export type Progress = (done: number, total: number) => void;

async function readBytes(blob: Blob, start: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

export async function encryptBlob(key: CryptoKey, plain: Blob, onProgress?: Progress): Promise<Blob> {
  const header = makeHeader(randomBytes(NONCE_PREFIX_SIZE));
  const { noncePrefix } = parseHeader(header);
  const n = chunkCount(plain.size);
  const parts: BlobPart[] = [header];

  for (let i = 0; i < n; i++) {
    const slice = await readBytes(plain, i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: chunkNonce(noncePrefix, i), additionalData: chunkAad(header, i, i === n - 1) },
      key,
      slice,
    );
    parts.push(sealed);
    onProgress?.(i + 1, n);
  }
  return new Blob(parts, { type: "application/octet-stream" });
}

export class DecryptError extends Error {}

export async function decryptBlob(key: CryptoKey, sealed: Blob, onProgress?: Progress): Promise<Blob> {
  if (sealed.size < HEADER_SIZE + TAG_SIZE) throw new DecryptError("The package is damaged");
  const header = await readBytes(sealed, 0, HEADER_SIZE);
  const { noncePrefix } = parseHeader(header);

  const body = sealed.size - HEADER_SIZE;
  const stride = CHUNK_SIZE + TAG_SIZE;
  const n = Math.ceil(body / stride);
  const parts: BlobPart[] = [];

  for (let i = 0; i < n; i++) {
    const start = HEADER_SIZE + i * stride;
    const chunk = await readBytes(sealed, start, Math.min(start + stride, sealed.size));
    try {
      parts.push(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: chunkNonce(noncePrefix, i), additionalData: chunkAad(header, i, i === n - 1) },
          key,
          chunk,
        ),
      );
    } catch {
      // Wrong key, or a chunk was changed, reordered or cut off.
      throw new DecryptError("Wrong key, or the package was tampered with");
    }
    onProgress?.(i + 1, n);
  }
  return new Blob(parts);
}

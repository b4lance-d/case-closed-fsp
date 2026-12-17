// Layout of an encrypted package, shared by encryption and decryption.
//
//   [ header: 16 bytes ][ chunk 0 ][ chunk 1 ] ... [ chunk n-1 ]
//
// header  = "SSDV" | version (1 byte) | 3 zero bytes | nonce prefix (8 random bytes)
// chunk i = AES-256-GCM(plaintext slice of up to 1 MiB) with its 16-byte tag
// nonce i = nonce prefix (8 bytes) | i as uint32 big-endian   -> unique for every chunk
// AAD i   = header | i as uint32 big-endian | isLast (1 byte)  -> chunks cannot be
//           reordered, swapped between files, or cut off at the end without detection.

export const FORMAT_VERSION = 1;
export const CHUNK_SIZE = 1024 * 1024;
export const TAG_SIZE = 16;
export const HEADER_SIZE = 16;
export const NONCE_PREFIX_SIZE = 8;

const MAGIC = [0x53, 0x53, 0x44, 0x56]; // "SSDV"

export function makeHeader(noncePrefix: Uint8Array): Uint8Array<ArrayBuffer> {
  if (noncePrefix.length !== NONCE_PREFIX_SIZE) throw new Error("Nonce prefix must be 8 bytes");
  const header = new Uint8Array(HEADER_SIZE);
  header.set(MAGIC, 0);
  header[4] = FORMAT_VERSION;
  header.set(noncePrefix, 8);
  return header;
}

export function parseHeader(header: Uint8Array): { noncePrefix: Uint8Array } {
  if (header.length !== HEADER_SIZE || MAGIC.some((b, i) => header[i] !== b)) {
    throw new Error("Not an encrypted package");
  }
  if (header[4] !== FORMAT_VERSION) throw new Error("Unsupported package version");
  return { noncePrefix: header.slice(8, 16) };
}

export function chunkNonce(noncePrefix: Uint8Array, index: number): Uint8Array<ArrayBuffer> {
  const nonce = new Uint8Array(12);
  nonce.set(noncePrefix, 0);
  new DataView(nonce.buffer).setUint32(8, index, false);
  return nonce;
}

export function chunkAad(header: Uint8Array, index: number, isLast: boolean): Uint8Array<ArrayBuffer> {
  const aad = new Uint8Array(HEADER_SIZE + 5);
  aad.set(header, 0);
  new DataView(aad.buffer).setUint32(HEADER_SIZE, index, false);
  aad[HEADER_SIZE + 4] = isLast ? 1 : 0;
  return aad;
}

/** Number of chunks for a plaintext of this size (an empty plaintext still has one chunk). */
export function chunkCount(plainSize: number): number {
  return Math.max(1, Math.ceil(plainSize / CHUNK_SIZE));
}

export function encryptedSize(plainSize: number): number {
  return HEADER_SIZE + plainSize + chunkCount(plainSize) * TAG_SIZE;
}

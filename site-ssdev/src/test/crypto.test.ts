import { describe, expect, it } from "vitest";

import { argon2Raw, type Argon2Params } from "@/crypto/argon2";
import { fromBase64Url, randomBytes, toBase64Url } from "@/crypto/bytes";
import { packFiles, unpackFiles } from "@/crypto/bundle";
import { DecryptError, decryptBlob, encryptBlob } from "@/crypto/chunks";
import { CHUNK_SIZE, HEADER_SIZE, TAG_SIZE, chunkNonce, encryptedSize } from "@/crypto/format";
import { keyFromLinkSecret } from "@/crypto/keys";
import { openWithFileKey, openWithLinkSecret, passwordKeys, sealForLink, sealWithPassword } from "@/crypto/package";

// Small Argon2 settings keep the tests fast; the app uses 64 MiB / 3 passes.
const FAST: Argon2Params = { memoryKiB: 8 * 1024, iterations: 1, parallelism: 1 };

async function testKey() {
  return keyFromLinkSecret(randomBytes(32), randomBytes(16));
}

function patterned(size: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = (i * 31 + 7) & 0xff;
  return out;
}

async function bytesOf(blob: Blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

describe("chunked AES-256-GCM", () => {
  it("round-trips data spanning several 1 MiB chunks", async () => {
    const key = await testKey();
    const plain = patterned(2 * CHUNK_SIZE + 12345);
    const sealed = await encryptBlob(key, new Blob([plain]));
    expect(sealed.size).toBe(encryptedSize(plain.length));
    expect(sealed.size).toBe(HEADER_SIZE + plain.length + 3 * TAG_SIZE);
    expect(await bytesOf(await decryptBlob(key, sealed))).toEqual(plain);
  });

  it("uses a different nonce for every chunk", () => {
    const prefix = randomBytes(8);
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) seen.add(toBase64Url(chunkNonce(prefix, i)));
    expect(seen.size).toBe(1000);
  });

  it("rejects a flipped bit", async () => {
    const key = await testKey();
    const sealed = await bytesOf(await encryptBlob(key, new Blob([patterned(5000)])));
    sealed[HEADER_SIZE + 10]! ^= 1;
    await expect(decryptBlob(key, new Blob([sealed]))).rejects.toBeInstanceOf(DecryptError);
  });

  it("rejects a package cut off after a whole chunk (last-chunk flag)", async () => {
    const key = await testKey();
    const sealed = await bytesOf(await encryptBlob(key, new Blob([patterned(CHUNK_SIZE + 10)])));
    const truncated = sealed.slice(0, HEADER_SIZE + CHUNK_SIZE + TAG_SIZE);
    await expect(decryptBlob(key, new Blob([truncated]))).rejects.toBeInstanceOf(DecryptError);
  });

  it("rejects swapped chunks (chunk index in AAD)", async () => {
    const key = await testKey();
    const sealed = await bytesOf(await encryptBlob(key, new Blob([patterned(3 * CHUNK_SIZE)])));
    const stride = CHUNK_SIZE + TAG_SIZE;
    const swapped = sealed.slice();
    swapped.set(sealed.slice(HEADER_SIZE, HEADER_SIZE + stride), HEADER_SIZE + stride);
    swapped.set(sealed.slice(HEADER_SIZE + stride, HEADER_SIZE + 2 * stride), HEADER_SIZE);
    await expect(decryptBlob(key, new Blob([swapped]))).rejects.toBeInstanceOf(DecryptError);
  });

  it("rejects the wrong key", async () => {
    const sealed = await encryptBlob(await testKey(), new Blob([patterned(100)]));
    await expect(decryptBlob(await testKey(), sealed)).rejects.toBeInstanceOf(DecryptError);
  });
});

describe("bundle of several files", () => {
  it("keeps names, types and contents", async () => {
    const files = [
      new File(["hello"], "a.txt", { type: "text/plain" }),
      new File([patterned(3000)], "photo.jpg", { type: "image/jpeg" }),
      new File([], "empty.bin"),
    ];
    const out = await unpackFiles(packFiles(files));
    expect(out.map((f) => [f.name, f.type, f.size])).toEqual([
      ["a.txt", "text/plain", 5],
      ["photo.jpg", "image/jpeg", 3000],
      ["empty.bin", "", 0],
    ]);
    expect(await out[0]!.blob.text()).toBe("hello");
  });

  it("strips path characters from names", async () => {
    const out = await unpackFiles(packFiles([new File(["x"], "../../evil.sh")]));
    expect(out[0]!.name).not.toContain("/");
  });
});

describe("the two modes end to end", () => {
  it("link mode: the key from # opens the package", async () => {
    const files = [new File(["top secret"], "case.txt", { type: "text/plain" })];
    const sealed = await sealForLink(files);
    expect(fromBase64Url(sealed.linkSecret)).toHaveLength(32);
    const opened = await openWithLinkSecret(sealed.cipher, sealed.linkSecret, sealed.salt);
    expect(await opened[0]!.blob.text()).toBe("top secret");
  });

  it("password mode: same password gives the same token and opens the package", async () => {
    const files = [new File(["meet at midnight"], "note.txt")];
    const sealed = await sealWithPassword(files, "correct horse", undefined, argon2Raw, FAST);

    const right = await passwordKeys("correct horse", sealed.salt, sealed.kdf, argon2Raw);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", fromBase64Url(right.unlockToken)));
    expect(toBase64Url(digest)).toBe(sealed.verifier);
    const opened = await openWithFileKey(sealed.cipher, right.fileKey);
    expect(await opened[0]!.blob.text()).toBe("meet at midnight");

    const wrong = await passwordKeys("wrong horse", sealed.salt, sealed.kdf, argon2Raw);
    expect(wrong.unlockToken).not.toBe(right.unlockToken);
    await expect(openWithFileKey(sealed.cipher, wrong.fileKey)).rejects.toBeInstanceOf(DecryptError);
  });

  it("refuses Argon2 settings outside safe bounds", async () => {
    await expect(
      passwordKeys("pw", toBase64Url(randomBytes(16)), { memoryKiB: 4 * 1024 * 1024, iterations: 3, parallelism: 1 }),
    ).rejects.toThrow(/Unsupported/);
  });
});

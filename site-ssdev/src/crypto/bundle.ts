// Several files travel as one package. File names and sizes are inside the encrypted
// data, so the server does not learn them either.
//
//   [ manifest length: uint32 big-endian ][ manifest JSON ][ file 1 ][ file 2 ] ...

export type ManifestEntry = { name: string; type: string; size: number };
export type UnpackedFile = ManifestEntry & { blob: Blob };

export function packFiles(files: File[]): Blob {
  const manifest: ManifestEntry[] = files.map((f) => ({ name: f.name, type: f.type, size: f.size }));
  const json = new TextEncoder().encode(JSON.stringify(manifest));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, json.length, false);
  return new Blob([length, json, ...files]);
}

function safeName(name: unknown, index: number): string {
  // Control characters are removed on purpose, so the rule below does not apply.
  // eslint-disable-next-line no-control-regex
  const cleaned = typeof name === "string" ? name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim() : "";
  return cleaned.slice(0, 200) || `file-${index + 1}`;
}

export async function unpackFiles(bundle: Blob): Promise<UnpackedFile[]> {
  const head = new DataView(await bundle.slice(0, 4).arrayBuffer());
  if (head.byteLength < 4) throw new Error("The package is empty");
  const jsonLength = head.getUint32(0, false);
  if (4 + jsonLength > bundle.size) throw new Error("The package is damaged");

  const parsed: unknown = JSON.parse(await bundle.slice(4, 4 + jsonLength).text());
  if (!Array.isArray(parsed)) throw new Error("The package is damaged");

  let offset = 4 + jsonLength;
  return parsed.map((raw, i) => {
    const entry = raw as Partial<ManifestEntry>;
    const size = Number(entry.size);
    if (!Number.isSafeInteger(size) || size < 0 || offset + size > bundle.size) {
      throw new Error("The package is damaged");
    }
    const type = typeof entry.type === "string" ? entry.type : "";
    const file = { name: safeName(entry.name, i), type, size, blob: bundle.slice(offset, offset + size, type) };
    offset += size;
    return file;
  });
}

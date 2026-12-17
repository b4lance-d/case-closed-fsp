// Downloader side: open /f/:id -> meta -> key (from # or password) -> get ciphertext ->
// decrypt in the browser -> save files.

import { Download, Eye, EyeOff, FileText } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";

import { ApiError, downloadCipher, getMeta, unlockCipher, type FileMeta } from "@/api/client";
import { Layout } from "@/components/Layout";
import { ProgressBar, primaryButton } from "@/components/Panel";
import type { UnpackedFile } from "@/crypto/bundle";
import { openWithFileKey, openWithLinkSecret, passwordKeys } from "@/crypto/package";
import { formatBytes } from "@/lib/transfer";

type State =
  | { kind: "loading" }
  | { kind: "gone"; message: string }
  | { kind: "ready"; meta: FileMeta; error?: string }
  | { kind: "working"; meta: FileMeta; label: string; progress: number }
  | { kind: "opened"; files: UnpackedFile[] };

function goneMessage(err: unknown): string {
  if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
    return "This case is closed: the package expired, was already picked up, or never existed.";
  }
  if (err instanceof ApiError && err.status === 429) {
    return "Too many requests from this address. Wait a minute and reload the page.";
  }
  return err instanceof Error ? err.message : "Something went wrong.";
}

export function DownloadPage({ id }: { id: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordId = useId();
  // The key part of the link. Browsers never send the # part to the server.
  const [linkSecret] = useState(() => window.location.hash.slice(1));

  useEffect(() => {
    getMeta(id)
      .then((meta) => setState({ kind: "ready", meta }))
      .catch((err) => setState({ kind: "gone", message: goneMessage(err) }));
  }, [id]);

  async function openLink(meta: FileMeta) {
    try {
      setState({ kind: "working", meta, label: "Downloading ciphertext", progress: 0 });
      const cipher = await downloadCipher(id, (got, total) =>
        setState({ kind: "working", meta, label: "Downloading ciphertext", progress: total ? got / total : 0 }),
      );
      const files = await openWithLinkSecret(cipher, linkSecret, meta.salt, (done, total) =>
        setState({ kind: "working", meta, label: "Decrypting in your browser", progress: done / total }),
      );
      setState({ kind: "opened", files });
    } catch (err) {
      setState({ kind: "gone", message: goneMessage(err) });
    }
  }

  async function openPassword(event: FormEvent, meta: FileMeta) {
    event.preventDefault();
    if (!meta.kdf || password.length === 0) return;
    try {
      setState({ kind: "working", meta, label: "Deriving key from password (Argon2id)", progress: 0 });
      const { fileKey, unlockToken } = await passwordKeys(password, meta.salt, meta.kdf);
      const cipher = await unlockCipher(id, unlockToken, (got, total) =>
        setState({ kind: "working", meta, label: "Downloading ciphertext", progress: total ? got / total : 0 }),
      );
      const files = await openWithFileKey(cipher, fileKey, (done, total) =>
        setState({ kind: "working", meta, label: "Decrypting in your browser", progress: done / total }),
      );
      setPassword("");
      setState({ kind: "opened", files });
    } catch (err) {
      if (err instanceof ApiError && err.code === "wrong_password") {
        const left = err.attemptsLeft;
        setState({
          kind: "ready",
          meta,
          error:
            left === undefined
              ? "Wrong password."
              : `Wrong password. ${left} ${left === 1 ? "try" : "tries"} left before the package burns.`,
        });
      } else if (err instanceof ApiError && err.status === 429) {
        setState({ kind: "ready", meta, error: "Too many tries. Wait a minute before the next one." });
      } else {
        setState({ kind: "gone", message: goneMessage(err) });
      }
    }
  }

  return (
    <Layout stamp="PICKUP">
      <section className="mx-auto max-w-2xl">
        <h2 className="font-display text-lg tracking-widest">THE PICKUP</h2>

        {state.kind === "loading" && <p className="mt-4 text-sm">Checking the case file…</p>}

        {state.kind === "gone" && (
          <p role="alert" className="mt-4 border-2 border-destructive p-3 text-sm text-destructive">
            {state.message}
          </p>
        )}

        {(state.kind === "ready" || state.kind === "working") && (
          <>
            <MetaSummary meta={state.meta} />
            {state.kind === "working" ? (
              <div className="mt-6">
                <ProgressBar label={state.label} value={state.progress} />
              </div>
            ) : state.meta.mode === "link" ? (
              <div className="mt-6 flex flex-col items-center gap-2">
                {linkSecret ? (
                  <>
                    <button type="button" className={primaryButton} onClick={() => openLink(state.meta)}>
                      OPEN THE PACKAGE
                    </button>
                    <p className="text-center text-xs text-muted-foreground">
                      Opening counts as a pickup.
                    </p>
                  </>
                ) : (
                  <p role="alert" className="border-2 border-destructive p-3 text-sm text-destructive">
                    This link is missing its key (the part after #). Ask the sender for the full link.
                  </p>
                )}
              </div>
            ) : (
              <form className="mt-6 flex flex-col gap-3" onSubmit={(e) => openPassword(e, state.meta)}>
                <label htmlFor={passwordId} className="text-sm">
                  This package is locked. Enter the password the sender gave you:
                </label>
                <div className="flex items-center border border-input bg-card">
                  <input
                    id={passwordId}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    autoComplete="off"
                    autoFocus
                    onChange={(e) => setPassword(e.target.value)}
                    className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="shrink-0 p-2"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {state.error && (
                  <p role="alert" className="text-sm text-destructive">
                    {state.error}
                  </p>
                )}
                <div className="flex justify-center">
                  <button type="submit" className={primaryButton} disabled={password.length === 0}>
                    UNLOCK
                  </button>
                </div>
              </form>
            )}
          </>
        )}

        {state.kind === "opened" && <OpenedFiles files={state.files} />}
      </section>
    </Layout>
  );
}

function MetaSummary({ meta }: { meta: FileMeta }) {
  return (
    <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      <dt className="text-muted-foreground">Encrypted size</dt>
      <dd>{formatBytes(meta.size)}</dd>
      <dt className="text-muted-foreground">Lock</dt>
      <dd>{meta.mode === "password" ? "Password (Argon2id)" : "Key in the link"}</dd>
      <dt className="text-muted-foreground">Pickups left</dt>
      <dd>{meta.downloadsLeft === null ? "no limit" : meta.downloadsLeft}</dd>
      <dt className="text-muted-foreground">Burns at</dt>
      <dd>{new Date(meta.expiresAt).toLocaleString()}</dd>
    </dl>
  );
}

function OpenedFiles({ files }: { files: UnpackedFile[] }) {
  function save(file: UnpackedFile) {
    const url = URL.createObjectURL(file.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <div className="mt-4">
      <p className="text-sm text-muted-foreground">
        Decrypted on this device. Save what you need — the server copy may already be gone.
      </p>
      <ul className="mt-3 flex flex-col gap-2" data-testid="opened-files">
        {files.map((file, i) => (
          <li
            key={`${i}-${file.name}`}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border border-border bg-well px-3 py-2 text-well-foreground"
          >
            <FileText className="size-5" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold">{file.name}</span>
              <span className="block text-xs opacity-75">{formatBytes(file.size)}</span>
            </span>
            <button
              type="button"
              onClick={() => save(file)}
              className="flex items-center gap-1 bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
            >
              <Download className="size-4" /> Save
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

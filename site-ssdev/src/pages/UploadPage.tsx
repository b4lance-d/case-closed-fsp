// Uploader side: choose files + mode -> key -> encrypt in 1 MiB chunks -> POST -> link.

import { Check, Copy, Eye, EyeOff, FileText, Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type DragEvent } from "react";

import { ApiError, getConfig, uploadCipher, type ServerConfig, type UploadMeta } from "@/api/client";
import { Layout } from "@/components/Layout";
import { Panel, ProgressBar, RadioRow, primaryButton } from "@/components/Panel";
import { encryptedSize } from "@/crypto/format";
import { sealForLink, sealWithPassword } from "@/crypto/package";
import {
  DEFAULT_EXPIRY,
  DOWNLOAD_LIMITS,
  TIME_LIMITS,
  describeExpiry,
  expirySeconds,
  formatBytes,
  pickDownloads,
  pickTime,
  setLinked,
  type Expiry,
} from "@/lib/transfer";
import { cn } from "@/lib/utils";

type DropFile = { id: string; file: File };

type Stage =
  | { kind: "idle" }
  | { kind: "working"; label: string; progress: number }
  | { kind: "done"; link: string; locked: boolean; expiresAt: number; summary: string }
  | { kind: "error"; message: string };

const MIN_PASSWORD = 8;

function extensionOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1, dot + 5).toUpperCase() : "";
}

export function UploadPage() {
  const [files, setFiles] = useState<DropFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [expiry, setExpiry] = useState<Expiry>(DEFAULT_EXPIRY);
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [config, setConfig] = useState<ServerConfig | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const passwordId = useId();

  useEffect(() => {
    getConfig()
      .then(setConfig)
      .catch(() => setStage({ kind: "error", message: "The server is not reachable." }));
  }, []);

  const busy = stage.kind === "working";

  function reset() {
    if (stage.kind !== "working") setStage({ kind: "idle" });
  }

  function addFiles(list: FileList | null) {
    if (!list || list.length === 0 || busy) return;
    const added = Array.from(list).map((file) => ({ id: crypto.randomUUID(), file }));
    setFiles((prev) => [...prev, ...added]);
    reset();
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  const totalSize = files.reduce((sum, f) => sum + f.file.size, 0);
  // Rough size after bundling and encryption (names add a little).
  const sealedSize = encryptedSize(totalSize + 4 + 200 * files.length);
  const tooBig = config !== null && sealedSize > config.maxUploadBytes;

  const blocker =
    files.length === 0
      ? "Put at least one file on the desk first."
      : tooBig
        ? `Too big: the limit is ${formatBytes(config?.maxUploadBytes ?? 0)} per package.`
        : locked && password.length < MIN_PASSWORD
          ? `The lock is on — use a password of at least ${MIN_PASSWORD} characters.`
          : null;

  async function seal() {
    if (blocker) return;
    const list = files.map((f) => f.file);
    try {
      const encrypting = (done: number, total: number) =>
        setStage({ kind: "working", label: "Encrypting in your browser", progress: done / total });
      const uploading = (sent: number, total: number) =>
        setStage({ kind: "working", label: "Uploading ciphertext", progress: sent / total });
      const limits = { maxDownloads: expiry.downloads, expiresInSeconds: expirySeconds(expiry) };

      let cipher: Blob;
      let meta: UploadMeta;
      let linkSecret: string | null = null;

      if (locked) {
        setStage({ kind: "working", label: "Deriving key from password (Argon2id)", progress: 0 });
        const sealed = await sealWithPassword(list, password, encrypting);
        cipher = sealed.cipher;
        meta = {
          mode: "password",
          salt: sealed.salt,
          kdf: { alg: "argon2id", ...sealed.kdf },
          verifier: sealed.verifier,
          ...limits,
        };
      } else {
        const sealed = await sealForLink(list, encrypting);
        cipher = sealed.cipher;
        linkSecret = sealed.linkSecret;
        meta = { mode: "link", salt: sealed.salt, ...limits };
      }

      const { id, expiresAt } = await uploadCipher(cipher, meta, uploading);
      const link = `${window.location.origin}/f/${id}${linkSecret ? `#${linkSecret}` : ""}`;
      setStage({ kind: "done", link, locked, expiresAt, summary: describeExpiry(expiry) });
      setFiles([]);
      setPassword("");
    } catch (err) {
      const message =
        err instanceof ApiError && err.status === 429
          ? "Too many uploads from this address. Wait a minute and try again."
          : err instanceof Error
            ? err.message
            : "Something went wrong.";
      setStage({ kind: "error", message });
    }
  }

  return (
    <Layout stamp="END-TO-END ENCRYPTED">
      <section aria-labelledby="files-heading" className="mx-auto max-w-2xl">
        <h2 id="files-heading" className="font-display text-lg tracking-widest">
          THE PACKAGE
        </h2>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "mt-3 border-2 bg-well text-well-foreground transition-colors",
            dragging ? "border-primary" : "border-foreground",
          )}
        >
          <ul className="flex max-h-72 min-h-36 flex-col gap-2 overflow-y-auto p-3 sm:p-5">
            {files.length === 0 && (
              <li className="m-auto px-4 py-6 text-center text-sm opacity-70">
                Nothing on the desk yet. Slide the evidence over.
              </li>
            )}
            {files.map(({ id, file }) => (
              <li
                key={id}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border border-border bg-card px-3 py-2 text-card-foreground"
              >
                <span className="flex size-10 shrink-0 items-center justify-center bg-primary text-[10px] font-bold text-primary-foreground">
                  {extensionOf(file.name) || <FileText className="size-5" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{file.name}</span>
                  <span className="block text-xs text-muted-foreground">{formatBytes(file.size)}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  disabled={busy}
                  onClick={() => {
                    setFiles((prev) => prev.filter((f) => f.id !== id));
                    reset();
                  }}
                  className="shrink-0 p-2 transition-colors hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <X className="size-5" strokeWidth={3} />
                </button>
              </li>
            ))}
          </ul>

          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="flex w-full items-center justify-center gap-3 bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-current">
              <Plus className="size-4" strokeWidth={3} />
            </span>
            {files.length === 0 ? "Select or drop files to upload" : "Select or drop more files to upload"}
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose files"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        <p className="mt-2 text-center text-sm" data-testid="total-size">
          Total size: <strong>{formatBytes(totalSize)}</strong>
          {files.length > 0 && (
            <span className="text-muted-foreground">
              {" "}
              · {files.length} {files.length === 1 ? "file" : "files"}
            </span>
          )}
          {config && (
            <span className="text-muted-foreground"> · limit {formatBytes(config.maxUploadBytes)}</span>
          )}
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <Panel title="Expire after:">
            <div className="grid grid-cols-[auto_auto_auto] justify-between gap-2">
              <div role="radiogroup" aria-label="Download limit" className="flex flex-col gap-1.5">
                {DOWNLOAD_LIMITS.map((n) => (
                  <RadioRow
                    key={n}
                    name="downloads"
                    label={n === 1 ? "1 download" : `${n} downloads`}
                    checked={expiry.downloads === n}
                    disabled={busy}
                    onSelect={() => {
                      setExpiry((e) => pickDownloads(e, n));
                      reset();
                    }}
                  />
                ))}
              </div>

              <label className="flex cursor-pointer flex-col items-center gap-1 border-x border-border px-2 text-xs">
                <input
                  type="checkbox"
                  checked={expiry.linked}
                  disabled={busy}
                  onChange={(e) => {
                    setExpiry((prev) => setLinked(prev, e.target.checked));
                    reset();
                  }}
                  className="size-4 accent-well-accent"
                />
                Link
              </label>

              <div role="radiogroup" aria-label="Time limit" className="flex flex-col gap-1.5">
                {TIME_LIMITS.map((t) => (
                  <RadioRow
                    key={t.id}
                    name="time"
                    label={t.label}
                    checked={expiry.time === t.id}
                    disabled={busy}
                    onSelect={() => {
                      setExpiry((e) => pickTime(e, t.id));
                      reset();
                    }}
                  />
                ))}
              </div>
            </div>
            <p className="mt-3 text-xs opacity-75" data-testid="expiry-summary">
              {expiry.linked ? "Linked: " : "Not linked: "}burns {describeExpiry(expiry)}.
              {expiry.time === null && " The server still deletes it after 7 days at most."}
            </p>
          </Panel>

          <Panel title="Protect with password:">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={locked}
                disabled={busy}
                onChange={(e) => {
                  setLocked(e.target.checked);
                  reset();
                }}
                className="size-4 accent-well-accent"
              />
              Lock
            </label>
            <p className="mt-2 text-xs opacity-75">
              {locked
                ? "The key is derived from the password (Argon2id + HKDF). Pass the password on another way, e.g. a messenger."
                : "Off — a random 256-bit key is put after the # in the link. Anyone holding the full link can open the package."}
            </p>
            <div className="mt-auto pt-4">
              <label htmlFor={passwordId} className="sr-only">
                Password
              </label>
              <div
                className={cn(
                  "flex items-center border border-input bg-card text-card-foreground",
                  !locked && "opacity-50",
                )}
              >
                <input
                  id={passwordId}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  disabled={!locked || busy}
                  autoComplete="new-password"
                  onChange={(e) => {
                    setPassword(e.target.value);
                    reset();
                  }}
                  placeholder="Enter your password here"
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-hidden placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed"
                />
                <button
                  type="button"
                  disabled={!locked}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="shrink-0 p-2 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
          </Panel>
        </div>

        <div className="mt-6 flex flex-col items-center gap-2">
          <button type="button" disabled={blocker !== null || busy} onClick={seal} className={primaryButton}>
            SEAL THE ENVELOPE
          </button>
          {blocker && stage.kind !== "done" && (
            <p className="text-center text-xs text-muted-foreground">{blocker}</p>
          )}
        </div>

        {stage.kind === "working" && (
          <div className="mt-6">
            <ProgressBar label={stage.label} value={stage.progress} />
          </div>
        )}

        {stage.kind === "error" && (
          <p role="alert" className="mt-6 border-2 border-destructive p-3 text-sm text-destructive">
            {stage.message}
          </p>
        )}

        {stage.kind === "done" && <SealedResult stage={stage} />}
      </section>
    </Layout>
  );
}

function SealedResult({ stage }: { stage: Extract<Stage, { kind: "done" }> }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(stage.link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div role="status" className="mt-6 border-2 border-dashed border-stamp p-4 text-sm" data-testid="case-summary">
      <h3 className="font-display tracking-widest text-stamp">SEALED — HAND OVER THIS LINK</h3>
      <div className="mt-3 flex items-stretch border border-input">
        <input
          readOnly
          value={stage.link}
          onFocus={(e) => e.target.select()}
          aria-label="Pickup link"
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-xs"
          data-testid="pickup-link"
        />
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-1 bg-primary px-3 text-xs font-bold text-primary-foreground"
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">Burns</dt>
        <dd>{stage.summary}</dd>
        <dt className="text-muted-foreground">Deleted by</dt>
        <dd>{new Date(stage.expiresAt).toLocaleString()} at the latest</dd>
        <dt className="text-muted-foreground">Lock</dt>
        <dd>
          {stage.locked
            ? "Password — send it to your contact through another channel"
            : "Key after # in the link — the server never sees it"}
        </dd>
      </dl>
    </div>
  );
}

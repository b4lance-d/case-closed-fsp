**English** | [Українська](README.uk.md)

![Case Closed](docs/screenshot.jpg)

# Case Closed — end-to-end encrypted file sharing (E2EE)

Files are encrypted **in the browser** (AES-256-GCM) before they are sent. The server stores
only ciphertext and never sees the key, the password, or the file names.

- **Link mode**: a random 256-bit key sits after the `#` in the link (`/f/<id>#<key>`).
  Browsers never send the part after `#` to the server.
- **Password mode**: the key is derived from a password (Argon2id + HKDF). The link is
  `/f/<id>`, and the password is shared through another channel (for example, a messenger).

Diagrams: [docs/diagrams](docs/diagrams) (uploader, downloader, architecture).

## File tree

```
ssdev-main-pj/
├── README.md / README.uk.md  ← description in English / Ukrainian
├── start.cmd                 ← double-click to run (Windows)
├── package.json              ← all dependencies and npm commands
├── tsconfig.json / eslint.config.js / vitest.config.ts
├── .github/
│   ├── workflows/ci.yml      ← CI: lint, types, tests, build, npm audit, gitleaks
│   ├── workflows/codeql.yml  ← CodeQL: static security analysis of the code
│   └── dependabot.yml        ← automatic dependency updates
├── docs/diagrams/            ← project diagrams
│
├── site-ssdev/               ← FRONTEND (React + Vite + Tailwind)
│   ├── index.html
│   ├── vite.config.ts
│   ├── public/               ← favicon, robots.txt
│   └── src/
│       ├── main.tsx          ← picks the page: "/" or "/f/:id"
│       ├── pages/            ← UploadPage (sender), DownloadPage (receiver)
│       ├── components/       ← Layout, Panel, Logo
│       ├── crypto/           ← ALL THE CRYPTOGRAPHY
│       │   ├── format.ts         package format: header, nonce, AAD, 1 MiB chunks
│       │   ├── chunks.ts         chunked AES-256-GCM encryption/decryption
│       │   ├── keys.ts           HKDF: file key and "unlock token"
│       │   ├── argon2.ts         Argon2id (hash-wasm), parameter bounds
│       │   ├── argon2.worker.ts  Web Worker, so Argon2id doesn't freeze the page
│       │   ├── bundle.ts         several files → one package (names are encrypted too)
│       │   └── package.ts        the two flows from the diagrams, put together
│       ├── api/client.ts     ← requests to the server
│       ├── lib/              ← expiry rules, theme, utilities
│       └── test/             ← Vitest tests (cryptography, rules)
│
├── server/                   ← BACKEND (Node.js + Fastify, TypeScript)
│   ├── src/
│   │   ├── index.ts          ← entry point (port 3000)
│   │   ├── app.ts            ← Fastify: API + static frontend, CSP, cleanup
│   │   ├── config.ts         ← limits (size, expiry, attempts) via environment variables
│   │   ├── db.ts             ← SQLite (metadata only)
│   │   ├── storage.ts        ← ciphertext on disk, deleting expired packages
│   │   ├── validate.ts       ← validation of upload metadata
│   │   └── routes/files.ts   ← /api/files API
│   └── test/api.test.ts      ← API tests
│
└── data/                     ← created at runtime (not in git)
    ├── metadata.sqlite
    └── blobs/<id>.bin        ← ciphertext only
```

## Running

Requires Node.js 24 or newer (https://nodejs.org).

**Easiest (Windows):** double-click `start.cmd`, then open http://localhost:3000.

**Manually:**

```powershell
npm install
npm run build
npm start
```

### Access from other devices (cloudflared)

The laptop is the server. To let a phone or another computer upload and download, open a
tunnel in a second PowerShell window:

```powershell
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:3000
```

cloudflared prints an address like `https://xxxx.trycloudflare.com`; open that on other
devices. File links are built from this address automatically. The server listens only on
`127.0.0.1`, so it can't be reached directly from the network, only through the tunnel.

### Commands

| Command | What it does |
| --- | --- |
| `npm start` | starts the server on http://localhost:3000 |
| `npm run build` | builds the frontend into `site-ssdev/dist` |
| `npm test` | Vitest tests |
| `npm run lint` / `npm run typecheck` | ESLint (with security rules) / TypeScript type check |
| `npm run audit` | looks for known vulnerabilities in dependencies |
| `npm run check` | all of the above, as in CI |
| `npm run dev:server` + `npm run dev:web` | development mode (Vite on :5173) |

## CI/CD: security checks

All tools are free and run in GitHub Actions on every push and pull request. If any check
fails, the change is not ready for release.

| Check | Where | What it does |
| --- | --- | --- |
| **ESLint + eslint-plugin-security** | `ci.yml` → `npm run lint` | Looks for unsafe patterns in code: `eval`, regular expressions that can hang (ReDoS), weak randomness, file paths built from user input. Any warning fails the build (`--max-warnings 0`). |
| **Vitest tests** | `ci.yml` → `npm test` | Prove the encryption works: a flipped bit, swapped or truncated chunks, and a wrong key are all rejected; the API counts password attempts and rate-limits them. |
| **npm audit** | `ci.yml` → job `dependency-audit` | Checks every npm package against the database of known vulnerabilities (CVEs) and fails on high/critical. |
| **gitleaks** | `ci.yml` → job `secret-scan` | Scans the whole git history for accidentally committed secrets: API keys, tokens, private keys. |
| **CodeQL** | `codeql.yml` | GitHub's static analysis: models data flow and looks for injection, path traversal, XSS, and misuse of cryptography. Results appear in the Security tab. Also runs weekly. |
| **Dependabot** | `dependabot.yml` | Checks dependencies and GitHub Actions weekly and opens a pull request when a security fix comes out. CI checks every such update. |

Two eslint-plugin-security rules are turned off on purpose, with the reason in
`eslint.config.js`: `detect-object-injection` (false alarm on every `bytes[i]`) and, for
`server/` only, `detect-non-literal-fs-filename` (paths are built from an id that must match
a strict pattern, so they can't point outside `data/blobs`).

gitleaks is free for a personal repository; a repository owned by an organization needs a
free `GITLEAKS_LICENSE` key in Secrets.

## How the encryption works

**Sender** (`site-ssdev/src/crypto/package.ts`):

1. Files are packed into one blob: `[manifest length][manifest JSON: names, types, sizes][files]`.
2. Key:
   - link: `secret = getRandomValues(32 bytes)`; `key = HKDF-SHA256(secret, salt, "file-key")`;
   - password: `master = Argon2id(password, salt, 64 MiB, 3 iterations)`;
     `key = HKDF(master, salt, "file-key")`, `token = HKDF(master, salt, "unlock-token")`.
3. AES-256-GCM encryption in 1 MiB chunks. For each chunk:
   - **nonce** = the package's 8 random bytes ‖ chunk number (uint32), unique for every chunk;
   - **AAD** = header ‖ chunk number ‖ "last chunk" flag, so chunks can't be reordered,
     swapped, or cut off at the end without decryption failing.
4. `POST /api/files`: ciphertext + public metadata (mode, salt, Argon2 parameters,
   `SHA-256(token)`, limits). The password and the key are never sent.

**Receiver** (`DownloadPage.tsx`):

1. `GET /api/files/:id/meta` → mode, salt, Argon2 parameters (needed **before** the password is entered).
2. Link: the key comes from `location.hash` → `GET /api/files/:id` → ciphertext.
   Password: Argon2id + HKDF in a Web Worker → `POST /api/files/:id/unlock {token}` → the server
   compares `SHA-256(token)` with the stored value and only then returns the ciphertext.
3. Decryption in the browser, with a "Save" button for each file.

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/config` | server limits |
| POST | `/api/files` | upload ciphertext (`application/octet-stream`, metadata in the `x-ssdev-meta` header) |
| GET | `/api/files/:id/meta` | mode, salt, Argon2 parameters, expiry, downloads left |
| GET | `/api/files/:id` | ciphertext (link mode) |
| POST | `/api/files/:id/unlock` | ciphertext for the correct `token` (password mode) |

## Protection and limits

- Package size ≤ 100 MB (`MAX_UPLOAD_MB`), storage ≤ 2 GB (`MAX_STORAGE_MB`).
- Retention ≤ 7 days (`MAX_RETENTION_HOURS`), even if only a download limit was chosen.
- After the last allowed download the package is deleted ("burns").
- Rate limits: unlock 5 attempts/min per IP and file; after 10 wrong passwords
  (`MAX_UNLOCK_ATTEMPTS`) the package is deleted. Upload 10/min, download 30/min, meta 60/min.
- File IDs are 128 random bits, so links can't be guessed.
- Security headers: Content-Security-Policy (scripts only from this server), `no-referrer`,
  `nosniff`, no framing.
- Expired packages are deleted every minute.

Demo limitations: encryption happens in the browser's memory (hence the 100 MB limit); a
download is counted as soon as the server starts sending the file.

// Rules for a transfer: the expiry choices and how sizes and expiry are worded.

export const DOWNLOAD_LIMITS = [1, 2, 3, 5, 10, 20] as const;

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const TIME_LIMITS = [
  { id: "5m", label: "5 minutes", seconds: 5 * MINUTE },
  { id: "1h", label: "1 hour", seconds: HOUR },
  { id: "1d", label: "1 day", seconds: DAY },
  { id: "3d", label: "3 days", seconds: 3 * DAY },
  { id: "5d", label: "5 days", seconds: 5 * DAY },
  { id: "7d", label: "7 days", seconds: 7 * DAY },
] as const;

export type TimeLimitId = (typeof TIME_LIMITS)[number]["id"];

/** Seconds until expiry for the server, or null when only the download limit applies. */
export function expirySeconds(expiry: Expiry): number | null {
  return TIME_LIMITS.find((t) => t.id === expiry.time)?.seconds ?? null;
}

export const DEFAULT_DOWNLOADS = 1;
export const DEFAULT_TIME: TimeLimitId = "1d";

export type Expiry = {
  /** Linked: both rules apply, whichever comes first. Unlinked: exactly one rule applies. */
  linked: boolean;
  downloads: number | null;
  time: TimeLimitId | null;
};

export const DEFAULT_EXPIRY: Expiry = {
  linked: true,
  downloads: DEFAULT_DOWNLOADS,
  time: DEFAULT_TIME,
};

export function setLinked(expiry: Expiry, linked: boolean): Expiry {
  if (linked) {
    return {
      linked: true,
      downloads: expiry.downloads ?? DEFAULT_DOWNLOADS,
      time: expiry.time ?? DEFAULT_TIME,
    };
  }
  // Unlinked keeps a single rule; the download limit wins when both were set.
  if (expiry.downloads !== null) return { linked: false, downloads: expiry.downloads, time: null };
  return { linked: false, downloads: null, time: expiry.time ?? DEFAULT_TIME };
}

export function pickDownloads(expiry: Expiry, downloads: number): Expiry {
  return expiry.linked ? { ...expiry, downloads } : { linked: false, downloads, time: null };
}

export function pickTime(expiry: Expiry, time: TimeLimitId): Expiry {
  return expiry.linked ? { ...expiry, time } : { linked: false, downloads: null, time };
}

function downloadsLabel(n: number) {
  return n === 1 ? "1 download" : `${n} downloads`;
}

export function describeExpiry(expiry: Expiry): string {
  const time = TIME_LIMITS.find((t) => t.id === expiry.time)?.label;
  if (expiry.downloads !== null && time) {
    return `after ${downloadsLabel(expiry.downloads)} or ${time}, whichever comes first`;
  }
  if (expiry.downloads !== null) return `after ${downloadsLabel(expiry.downloads)}`;
  if (time) return `after ${time}`;
  return "never";
}

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), UNITS.length - 1);
  const value = bytes / 1024 ** i;
  const unit = UNITS[i] ?? "B";
  return `${i === 0 ? value : value.toFixed(1)} ${unit}`;
}

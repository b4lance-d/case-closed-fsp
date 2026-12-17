import { describe, expect, it } from "vitest";
import {
  DEFAULT_EXPIRY,
  describeExpiry,
  formatBytes,
  pickDownloads,
  pickTime,
  setLinked,
} from "@/lib/transfer";

describe("expiry rules", () => {
  it("applies both rules when linked", () => {
    const e = pickTime(pickDownloads(DEFAULT_EXPIRY, 5), "3d");
    expect(e).toEqual({ linked: true, downloads: 5, time: "3d" });
    expect(describeExpiry(e)).toBe("after 5 downloads or 3 days, whichever comes first");
  });

  it("keeps exactly one rule when unlinked", () => {
    const unlinked = setLinked(DEFAULT_EXPIRY, false);
    expect(unlinked).toEqual({ linked: false, downloads: 1, time: null });
    const byTime = pickTime(unlinked, "1h");
    expect(byTime).toEqual({ linked: false, downloads: null, time: "1h" });
    expect(describeExpiry(byTime)).toBe("after 1 hour");
    expect(pickDownloads(byTime, 10)).toEqual({ linked: false, downloads: 10, time: null });
  });

  it("restores a second rule when linked again", () => {
    const e = setLinked({ linked: false, downloads: null, time: "5m" }, true);
    expect(e).toEqual({ linked: true, downloads: 1, time: "5m" });
  });
});

describe("formatBytes", () => {
  it("formats sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});

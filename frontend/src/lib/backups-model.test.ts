import { describe, expect, it } from "vitest";

import type { BackupList } from "./api-backups";
import { formatBytes, readBackupView, REQUEST_WAIT_WARN_MS } from "./backups-model";

const AT = "2026-12-12T12:00:00+09:00";
const AT_MS = Date.parse(AT);

function makeList(partial: Partial<BackupList>): BackupList {
  return { state: "ready", files: [], requested_at: null, ...partial };
}

describe("readBackupView", () => {
  it("waits for the first answer", () => {
    expect(readBackupView(null, AT_MS).kind).toBe("loading");
  });

  it.each(["off", "no_sidecar"] as const)("%s has no sidecar to ask", (state) => {
    expect(readBackupView(makeList({ state }), AT_MS)).toEqual({ kind: "unavailable", isRequested: false, isWaitingTooLong: false });
  });

  it("a stopped sidecar is stale", () => {
    expect(readBackupView(makeList({ state: "stale" }), AT_MS).kind).toBe("stale");
  });

  it("a pending request is shown until the sidecar takes it", () => {
    const view = readBackupView(makeList({ requested_at: AT }), AT_MS + 5_000);

    expect(view).toEqual({ kind: "ready", isRequested: true, isWaitingTooLong: false });
  });

  it("warns when the request waits too long", () => {
    expect(readBackupView(makeList({ requested_at: AT }), AT_MS + REQUEST_WAIT_WARN_MS + 1).isWaitingTooLong).toBe(true);
  });
});

describe("formatBytes", () => {
  it.each([
    [512, "512 B"],
    [1536, "1.5 KB"],
    [41 * 1024 * 1024, "41 MB"],
    [1.5 * 1024 ** 3, "1.5 GB"],
  ])("%d -> %s", (size, shown) => {
    expect(formatBytes(size)).toBe(shown);
  });
});

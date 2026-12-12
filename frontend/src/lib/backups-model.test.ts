import { describe, expect, it } from "vitest";

import type { BackupList } from "./api-backups";
import { formatBytes, readBackupView, REQUEST_WAIT_WARN_SECONDS } from "./backups-model";

const AT = "2026-12-12T12:00:00+09:00";

function makeList(partial: Partial<BackupList>): BackupList {
  return { state: "ready", files: [], pending: null, failed: null, ...partial };
}

describe("readBackupView", () => {
  it("waits for the first answer", () => {
    expect(readBackupView(null).kind).toBe("loading");
  });

  it.each(["off", "no_sidecar"] as const)("%s has no sidecar to ask", (state) => {
    expect(readBackupView(makeList({ state }))).toEqual({ kind: "unavailable", isPending: false, isWaitingTooLong: false });
  });

  it("a stopped sidecar is stale", () => {
    expect(readBackupView(makeList({ state: "stale" })).kind).toBe("stale");
  });

  it("a waiting request is pending", () => {
    const view = readBackupView(makeList({ pending: { stage: "waiting", since: AT, age_seconds: 5 } }));

    expect(view).toEqual({ kind: "ready", isPending: true, isWaitingTooLong: false });
  });

  it("stays pending while the sidecar runs the dump, without the waiting warning", () => {
    const view = readBackupView(makeList({ pending: { stage: "running", since: AT, age_seconds: REQUEST_WAIT_WARN_SECONDS + 60 } }));

    expect(view).toEqual({ kind: "ready", isPending: true, isWaitingTooLong: false });
  });

  it("warns when the sidecar has not taken the request (server clock)", () => {
    const view = readBackupView(makeList({ pending: { stage: "waiting", since: AT, age_seconds: REQUEST_WAIT_WARN_SECONDS + 1 } }));

    expect(view.isWaitingTooLong).toBe(true);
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

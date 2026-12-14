/** Updates drawing shapes: hotfix runs fold into one block, MAJOR 0 folds away, builds group by day, milestones and overview numbers come from the server's statuses. */
import { describe, expect, it } from "vitest";

import type { UpdateEntry, UpdateLog } from "./api-updates";
import { buildTimeline, formatUpdateDay, groupBuildsByDate, pickMilestones, readAxisPosition, readOverview, readTopics } from "./updates-model";

function entry(version: string, patch: Partial<UpdateEntry> = {}): UpdateEntry {
  return { kind: "release", status: "not_deployed", version, date: "2026-12-01", deployed_on: null, deployed_with: null, summary: "", topics: [], build_count: 0, builds: [], ...patch };
}

const LOG: UpdateLog = {
  entries: [
    entry("v2.1.1", { kind: "unreleased", status: "in_development", date: "2026-12-12", build_count: 2,
      builds: [{ version: "v2.1.1", date: "2026-12-12", title: "b", text: "" }, { version: "v2.1.0", date: "2026-12-11", title: "a", text: "" }] }),
    entry("v2.0.5", { status: "waiting", date: "2026-12-10", build_count: 3 }),
    entry("v2.0.4", { kind: "hotfix", status: "waiting" }),
    entry("v2.0.3", { kind: "hotfix", status: "waiting" }),
    entry("v2.0.2", { status: "production", date: "2026-12-06", deployed_on: "2026-12-07" }),
    entry("v1.1.2", { kind: "shelved", status: "shelved", build_count: 4 }),
    entry("v1.0.0", { status: "deployed", date: "2026-11-14", deployed_on: "2026-11-14", build_count: 15 }),
    entry("v0.9.0", { status: "shipped_with", deployed_with: "v1.0.0", date: "2026-11-12" }),
    entry("v0.1.0", { date: "2026-11-04" }),
  ],
  production: "v2.0.2",
  tagged: "v2.0.5",
  dev: "v2.1.1",
};

describe("buildTimeline", () => {
  it("folds a run of hotfixes into one block and MAJOR 0 into the early block at the end", () => {
    const items = buildTimeline(LOG.entries);
    expect(items.map((item) => (item.kind === "entry" ? item.entry.version : `${item.kind}:${item.entries.map((e) => e.version).join(",")}`))).toEqual([
      "v2.1.1", "v2.0.5", "hotfixes:v2.0.4,v2.0.3", "v2.0.2", "v1.1.2", "v1.0.0", "early:v0.9.0,v0.1.0",
    ]);
  });

  it("keeps a single hotfix as its own entry", () => {
    expect(buildTimeline([entry("v2.0.4", { kind: "hotfix" }), entry("v2.0.2")]).map((item) => item.kind)).toEqual(["entry", "entry"]);
  });
});

describe("groupBuildsByDate", () => {
  it("keeps the order and starts a new day when the date changes", () => {
    const builds = [
      { version: "v1.0.3", date: "2026-12-12", title: "", text: "" },
      { version: "v1.0.2", date: "2026-12-12", title: "", text: "" },
      { version: "v1.0.1", date: "2026-12-11", title: "", text: "" },
    ];
    expect(groupBuildsByDate(builds).map((day) => [day.date, day.builds.length])).toEqual([["2026-12-12", 2], ["2026-12-11", 1]]);
  });
});

describe("pickMilestones", () => {
  it("takes the first record, deployed ones, the waiting tag and development, oldest first", () => {
    expect(pickMilestones(LOG).map((item) => item.version)).toEqual(["v0.1.0", "v1.0.0", "v2.0.2", "v2.0.5", "v2.1.1"]);
  });
});

describe("formatUpdateDay · readTopics", () => {
  it("writes a short day in each language", () => {
    expect(formatUpdateDay("2026-12-07", "ko")).toBe("12월 7일");
    expect(formatUpdateDay("2026-12-07", "en")).toBe("Dec 7");
    expect(formatUpdateDay("2026-11-04", "en", true)).toBe("Nov 4, 2026");
  });

  it("uses the newest build titles when there is no summary yet", () => {
    expect(readTopics(LOG.entries[0], 4)).toEqual(["b", "a"]);
    expect(readTopics(entry("v2.0.5", { topics: ["x", "y", "z"] }), 2)).toEqual(["x", "y"]);
  });
});

describe("readOverview", () => {
  it("counts days with both ends, releases with hotfixes, own deploys and every build", () => {
    const overview = readOverview(LOG);
    expect(overview).toEqual({ firstDate: "2026-11-04", lastDate: "2026-12-12", days: 39, releases: 7, deploys: 2, builds: 24 });
    expect(readAxisPosition("2026-11-04", overview!)).toBe(0);
    expect(readAxisPosition("2026-12-12", overview!)).toBe(100);
  });

  it("is null without entries", () => {
    expect(readOverview({ entries: [], production: null, tagged: null, dev: null })).toBeNull();
  });
});

// Usage 탭 순수 규칙 - 지난 기간 대비 · 주말 · 막대 높이 · 꺼진 항목 띠 · 기록 창 갈래와 고치기.
import { describe, expect, it } from "vitest";

import type { Recording, WriteRow } from "./api-usage";
import { interpolateMessage } from "./i18n";
import { MESSAGES } from "./i18n-messages";
import {
  buildRecordingInput,
  countOffItems,
  formatDelta,
  getOffItemLabelKey,
  groupFeatures,
  isAiFeature,
  isExportRangeValid,
  isSameRecording,
  isWeekend,
  keepPicked,
  listExportMonths,
  listLastDays,
  listOffItems,
  readWriteLabel,
  readRecordingDraft,
  rememberPicked,
  scaleBars,
  setFeatureOn,
  setGroupOn,
} from "./usage-model";

function makeRecording(over: Partial<Recording> = {}): Recording {
  return {
    features: [
      { key: "mapping.save", group: "write" },
      { key: "suggest", group: "read" },
      { key: "original.view", group: "read" },
      { key: "paragraph.edit", group: "write" },
    ],
    disabled_groups: [],
    disabled_features: [],
    off_since: {},
    history: [],
    ...over,
  };
}

describe("formatDelta", () => {
  it("signs the change against the previous period", () => {
    expect(formatDelta(12, 10)).toEqual({ text: "+2", trend: "up" });
    expect(formatDelta(7, 10)).toEqual({ text: "-3", trend: "down" });
    expect(formatDelta(0, 0)).toEqual({ text: "0", trend: "flat" });
  });

  it("groups thousands", () => {
    expect(formatDelta(2500, 0).text).toBe("+2,500");
  });
});

describe("isWeekend", () => {
  it("reads the KST date string as a calendar day", () => {
    expect(isWeekend("2026-12-12")).toBe(true); // 토
    expect(isWeekend("2026-12-13")).toBe(true); // 일
    expect(isWeekend("2026-12-14")).toBe(false); // 월
  });
});

describe("listLastDays", () => {
  it("ends on today, oldest first, across a month end", () => {
    expect(listLastDays("2026-12-02", 3)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
  });
});

describe("scaleBars", () => {
  it("scales to the tallest bar", () => {
    expect(scaleBars([0, 5, 10], 40)).toEqual([0, 20, 40]);
  });

  it("keeps every bar at zero when nothing happened", () => {
    expect(scaleBars([0, 0], 40)).toEqual([0, 0]);
    expect(scaleBars([], 40)).toEqual([]);
  });

  it("keeps a tiny non-zero bar visible", () => {
    expect(scaleBars([1, 1000], 40)[0]).toBe(1);
  });
});

describe("listOffItems", () => {
  it("lists the server's off items oldest first", () => {
    const recording = makeRecording({
      off_since: { "feature:original.view": "2026-12-11T10:05:00+09:00", "group:read": "2026-12-09T08:00:00+09:00" },
    });

    expect(listOffItems(recording)).toEqual([
      { key: "group:read", since: "2026-12-09T08:00:00+09:00" },
      { key: "feature:original.view", since: "2026-12-11T10:05:00+09:00" },
    ]);
  });
});

describe("getOffItemLabelKey", () => {
  it("turns an off_since key into its label key", () => {
    expect(getOffItemLabelKey("group:read")).toBe("usage.group.read");
    expect(getOffItemLabelKey("feature:original.view")).toBe("usage.feature.original.view");
  });
});

describe("groupFeatures", () => {
  it("splits by the group the server sent, keeping the server's order", () => {
    expect(groupFeatures(makeRecording().features)).toEqual({
      write: ["mapping.save", "paragraph.edit"],
      read: ["suggest", "original.view"],
    });
  });
});

describe("isAiFeature", () => {
  it("marks the AI and embedding features", () => {
    expect(isAiFeature("ai.change_summary")).toBe(true);
    expect(isAiFeature("meaning.find")).toBe(true);
    expect(isAiFeature("admin.ai_ping")).toBe(true);
    expect(isAiFeature("mapping.save")).toBe(false);
  });
});

describe("recording draft", () => {
  it("turns a group and a feature off and back on", () => {
    const draft = readRecordingDraft(makeRecording());
    const off = setFeatureOn(setGroupOn(draft, "read", false), "mapping.save", false);

    expect(buildRecordingInput(off)).toEqual({ disabled_groups: ["read"], disabled_features: ["mapping.save"] });
    expect(buildRecordingInput(setFeatureOn(setGroupOn(off, "read", true), "mapping.save", true))).toEqual({
      disabled_groups: [],
      disabled_features: [],
    });
  });

  it("tells a changed draft from the saved setting", () => {
    const recording = makeRecording({ disabled_features: ["suggest"] });
    const draft = readRecordingDraft(recording);

    expect(isSameRecording(draft, recording)).toBe(true);
    expect(isSameRecording(setFeatureOn(draft, "suggest", true), recording)).toBe(false);
  });

  it("counts every switched-off item", () => {
    expect(countOffItems(makeRecording({ disabled_groups: ["read"], disabled_features: ["mapping.save"] }))).toBe(2);
  });
});

describe("readWriteLabel", () => {
  const t = (key: string, vars?: Record<string, string | number>) => interpolateMessage(MESSAGES.en[key] ?? key, vars);
  const base: WriteRow = {
    key: "2026-12-11T10:00:00+09:00~activity~1", at: "2026-12-11T10:00:00+09:00", kind: "activity", login_id: "qa.member", name: "QA Member", korean_name: "",
    feature: "mapping.save", route: "/api/bundles/{bundle_id}/mappings/save", bundle_id: 1, bundle_title: "B", status: 200, action: null, detail: null,
  };

  it("names an activity row by its feature", () => {
    expect(readWriteLabel(base, t)).toBe("Mapping save");
    expect(readWriteLabel({ ...base, feature: "no.such" }, t)).toBe("no.such");
  });

  it("reads a permission row like the old change log", () => {
    const row: WriteRow = {
      ...base, kind: "access", feature: "access", route: null, bundle_id: null, bundle_title: null, status: null,
      action: "grant.add", detail: { subject_type: "user", subject_id: "prod.member", role_name: "Smoke Role" },
    };
    const label = readWriteLabel(row, t);

    expect(label.startsWith("Grant added · ")).toBe(true);
    expect(label).toContain("Smoke Role");
    expect(label).toContain("prod.member");
  });
});

describe("usage CSV months", () => {
  it("counts back from this month across a year boundary, newest first", () => {
    expect(listExportMonths("2026-02", 4)).toEqual(["2026-02", "2026-01", "2025-12", "2025-11"]);
  });

  it("gives 24 months so any pick stays inside the server's 24-month cap", () => {
    const months = listExportMonths("2026-12", 24);
    expect(months).toHaveLength(24);
    expect(months.at(-1)).toBe("2025-01");
  });

  it("accepts one month and rejects a start after the end", () => {
    expect(isExportRangeValid("2026-03", "2026-03")).toBe(true);
    expect(isExportRangeValid("2026-04", "2026-03")).toBe(false);
  });
});

describe("the picked bundle or person when a narrower answer drops it", () => {
  const ALL = { value: "", label: "All bundles" };
  const KEPT = { value: "7", label: "Line 3 restructuring" };

  it("remembers the name while the item is listed", () => {
    expect(rememberPicked([ALL, KEPT], "7", null)).toEqual(KEPT);
  });

  it("returns the same memory when nothing changed, so the panel does not set state again", () => {
    const remembered = { ...KEPT };

    expect(rememberPicked([ALL, KEPT], "7", remembered)).toBe(remembered);
    expect(rememberPicked([ALL], "7", remembered)).toBe(remembered);
  });

  it("keeps the remembered name, not the bare id, when the item drops out of the list", () => {
    const remembered = rememberPicked([ALL, KEPT], "7", null);

    expect(keepPicked([ALL], "7", remembered, "Bundle #7")).toEqual([ALL, KEPT]);
  });

  it("falls back to the given label for an item never seen", () => {
    expect(keepPicked([ALL], "9", KEPT, "Bundle #9")).toEqual([ALL, { value: "9", label: "Bundle #9" }]);
  });

  it("adds nothing for the all option or a listed item", () => {
    expect(keepPicked([ALL, KEPT], "", null, "x")).toEqual([ALL, KEPT]);
    expect(keepPicked([ALL, KEPT], "7", null, "x")).toEqual([ALL, KEPT]);
  });
});

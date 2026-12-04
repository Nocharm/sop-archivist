// 묶음 안 단계 - 주소 읽기와 단계 주소

import { describe, expect, it } from "vitest";

import { getAssignDocHref, getStageHref, parseBundlePath, STAGES } from "./stages";

describe("STAGES", () => {
  it("lists the three steps in order", () => {
    expect(STAGES.map((stage) => [stage.key, stage.step, stage.path])).toEqual([
      ["documents", 1, ""],
      ["assign", 2, "/assign"],
      ["export", 3, "/export"],
    ]);
  });
});

describe("parseBundlePath", () => {
  it("reads the bundle id and the step", () => {
    expect(parseBundlePath("/bundles/12")).toEqual({ bundleId: 12, stage: "documents" });
    expect(parseBundlePath("/bundles/12/")).toEqual({ bundleId: 12, stage: "documents" });
    expect(parseBundlePath("/bundles/12/assign")).toEqual({ bundleId: 12, stage: "assign" });
    expect(parseBundlePath("/bundles/12/export")).toEqual({ bundleId: 12, stage: "export" });
  });

  it("gives no step for an address that has no screen", () => {
    expect(parseBundlePath("/bundles/12/classify")).toEqual({ bundleId: 12, stage: null });
    expect(parseBundlePath("/bundles/12/outputs")).toEqual({ bundleId: 12, stage: null });
  });

  it("is null outside a bundle", () => {
    expect(parseBundlePath("/")).toBeNull();
    expect(parseBundlePath("/admin")).toBeNull();
    expect(parseBundlePath("/bundles/abc")).toBeNull();
  });
});

describe("getStageHref", () => {
  it("builds the address of a step", () => {
    expect(getStageHref(7, "documents")).toBe("/bundles/7");
    expect(getStageHref(7, "assign")).toBe("/bundles/7/assign");
    expect(getStageHref(7, "export")).toBe("/bundles/7/export");
  });
});

describe("getAssignDocHref", () => {
  it("opens Assign on one document", () => {
    expect(getAssignDocHref(7, 42)).toBe("/bundles/7/assign?doc=42");
  });
});

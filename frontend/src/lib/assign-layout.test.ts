import { afterEach, describe, expect, it } from "vitest";

import { RIGHT_WIDTH_MAX, RIGHT_WIDTH_MIN, clampRightWidth, parseAssignLayout, readAssignLayout, setRightFolded, setRightWidth } from "./assign-layout";

afterEach(() => {
  setRightWidth(null);
  setRightFolded(false);
});

describe("clampRightWidth", () => {
  it("keeps the dragged width between 360 and 720 px, as a whole number", () => {
    expect([RIGHT_WIDTH_MIN, RIGHT_WIDTH_MAX]).toEqual([360, 720]);
    expect([120, 360, 412.6, 720, 900].map(clampRightWidth)).toEqual([360, 360, 413, 720, 720]);
  });
});

describe("parseAssignLayout", () => {
  it("reads nothing stored as the default: ratio width, unfolded", () => {
    expect(parseAssignLayout(null, null)).toEqual({ rightWidth: null, rightFolded: false });
  });

  it("drops a width that is not a number and pulls one out of range back in", () => {
    expect(parseAssignLayout("wide", "1")).toEqual({ rightWidth: null, rightFolded: true });
    expect(parseAssignLayout("", "0")).toEqual({ rightWidth: null, rightFolded: false });
    expect(parseAssignLayout("5000", "0").rightWidth).toBe(720);
    expect(parseAssignLayout("100", "0").rightWidth).toBe(360);
  });
});

describe("the remembered layout", () => {
  it("keeps the width and the fold under sopa. keys and forgets the width on reset", () => {
    setRightWidth(500.4);
    setRightFolded(true);
    expect(readAssignLayout()).toEqual({ rightWidth: 500, rightFolded: true });
    expect(window.localStorage.getItem("sopa.assign.rightWidth")).toBe("500");
    expect(window.localStorage.getItem("sopa.assign.rightFolded")).toBe("1");

    setRightWidth(null);
    expect(readAssignLayout().rightWidth).toBeNull();
    expect(window.localStorage.getItem("sopa.assign.rightWidth")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import type { AxisValue } from "./api-axis";
import type { DocumentAxis } from "./api-documents";
import { buildAddValueHref, buildAxisOptions, getSourceIcon, hasUnlistedRaw, isCommonChosen, isCommonPicked, parseIdStrings, toIdStrings } from "./axis-model";

const values: AxisValue[] = [
  { id: 1, kind: "plant", name: "Plant A", aliases: ["PA"], active: true },
  { id: 2, kind: "plant", name: "Plant B", aliases: [], active: false },
  { id: 3, kind: "instrument", name: "Instrument X", aliases: [], active: true },
];
const empty: DocumentAxis = { plants: [], instruments: [], source: null, raw: null, needs_review: false, plant_undecided: false };

describe("buildAxisOptions", () => {
  it("lists the active values of the kind in list order", () => {
    expect(buildAxisOptions(values, "plant", [])).toEqual([{ value: "1", label: "Plant A" }]);
    expect(buildAxisOptions(values, "instrument", [])).toEqual([{ value: "3", label: "Instrument X" }]);
  });

  it("keeps a switched-off value the document already picked, so it can be unpicked", () => {
    expect(buildAxisOptions(values, "plant", [2]).map((option) => option.label)).toEqual(["Plant A", "Plant B"]);
  });
});

describe("id strings", () => {
  it("round-trips", () => {
    expect(parseIdStrings(toIdStrings([4, 12]))).toEqual([4, 12]);
  });
});

describe("plant state", () => {
  it("shows Common only when a person saved an empty list; any other empty cell is the dim optional one", () => {
    expect(isCommonChosen({ ...empty, source: "human" }, "plant")).toBe(true);
    expect(isCommonChosen({ ...empty, source: "human" }, "instrument")).toBe(true);
    expect(isCommonChosen(empty, "plant")).toBe(false);
    expect(isCommonChosen({ ...empty, source: "title" }, "plant")).toBe(false);
    expect(isCommonChosen({ ...empty, source: "human", plants: [{ id: 1, name: "Plant A" }] }, "plant")).toBe(false);
  });

  it("marks Common as picked when a person saved an empty list (To-be is common by default)", () => {
    expect(isCommonPicked({ side: "asis" }, { ...empty, source: "human" }, "plant")).toBe(true);
    expect(isCommonPicked({ side: "asis" }, empty, "plant")).toBe(false);
    expect(isCommonPicked({ side: "tobe" }, empty, "instrument")).toBe(true);
    expect(isCommonPicked({ side: "tobe" }, { ...empty, plants: [{ id: 1, name: "Plant A" }] }, "plant")).toBe(false);
  });
});

describe("source icon and raw notice", () => {
  it("maps the source", () => {
    expect([null, "template", "title", "both", "human"].map((source) => getSourceIcon({ ...empty, source: source as DocumentAxis["source"] }))).toEqual([null, "table", "title", "both", "human"]);
  });

  it("shows the unlisted note for To-be only", () => {
    expect(hasUnlistedRaw({ side: "tobe" }, { ...empty, raw: "Plant Z" })).toBe(true);
    expect(hasUnlistedRaw({ side: "asis" }, { ...empty, raw: "Plant Z" })).toBe(false);
    expect(hasUnlistedRaw({ side: "tobe" }, empty)).toBe(false);
  });

  it("prefills the admin add form with the raw text, encoded", () => {
    expect(buildAddValueHref("Plant Z & 1")).toBe("/admin?tab=axis&add=Plant%20Z%20%26%201");
  });
});

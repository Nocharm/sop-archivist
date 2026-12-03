// 아이콘 화면 규칙(N06) - 칩 자리 나누기(이름 · "?"), 출력 언어 이름 입력, 판의 두 목록(저장 뒤 이름 없는 수가 준다), 메타파일 알아보기.
import { describe, expect, it } from "vitest";

import type { BundleIcon } from "./api-icons";
import { buildIconNameInput, isMetafile, placeIconsInParts, splitBundleIcons, splitIconText } from "./icon-model";

const A = "a".repeat(32);
const B = "b".repeat(32);

function kind(md5: string, name: string | null, count = 1): BundleIcon {
  return { md5, count, document_id: 1, places: [], name, source: name === null ? null : "bundle", name_ko: name ?? "", name_en: "", suggestion: null };
}

describe("splitIconText", () => {
  it("puts a chip at each token place, named or not", () => {
    const parts = splitIconText("장갑을 낀다.", [
      { at: 0, md5: A, name: "주의" },
      { at: 6, md5: B, name: null },
    ]);

    expect(parts).toEqual([
      { kind: "icon", token: { at: 0, md5: A, name: "주의" }, index: 0 },
      { kind: "text", text: "장갑을 낀다" },
      { kind: "icon", token: { at: 6, md5: B, name: null }, index: 1 },
      { kind: "text", text: "." },
    ]);
  });

  it("keeps plain text and clamps places outside the text to its end", () => {
    expect(splitIconText("Wear gloves.", [])).toEqual([{ kind: "text", text: "Wear gloves." }]);
    expect(splitIconText("Hi", [{ at: 9, md5: A }]).map((part) => part.kind)).toEqual(["text", "icon"]);
  });
});

describe("buildIconNameInput", () => {
  it("writes the bundle language name and keeps the other language", () => {
    expect(buildIconNameInput("ko", " 안전 ", "Safety")).toEqual({ name_ko: "안전", name_en: "Safety" });
    expect(buildIconNameInput("en", "Safety", "")).toEqual({ name_ko: "", name_en: "Safety" });
  });
});

describe("splitBundleIcons", () => {
  it("lists unnamed kinds first and the named ones apart - a saved name moves a kind out of the unnamed list", () => {
    const before = splitBundleIcons([kind(A, null, 3), kind(B, null, 1)]);
    const after = splitBundleIcons([kind(B, null, 1), kind(A, "안전", 3)]);

    expect(before.unnamed.map((item) => item.md5)).toEqual([A, B]);
    expect([after.unnamed.length, after.named.map((item) => item.md5)]).toEqual([1, [A]]);
  });
});

describe("isMetafile", () => {
  it("knows EMF and WMF by their bytes", () => {
    const emf = new DataView(new ArrayBuffer(44));
    emf.setUint32(0, 1, true);
    emf.setUint32(40, 0x464d4520, true);
    const wmf = new DataView(new ArrayBuffer(22));
    wmf.setUint32(0, 0x9ac6cdd7, true);
    const png = new DataView(new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(40).fill(0)]).buffer);

    expect([isMetafile(emf), isMetafile(wmf), isMetafile(png)]).toEqual([true, true, false]);
  });
});

describe("placeIconsInParts", () => {
  it("puts chips at their places across word-difference parts, at a part's start and at the end", () => {
    const parts = [
      { text: "Wear ", changed: false },
      { text: "gloves.", changed: true },
    ];
    const placed = placeIconsInParts(parts, [
      { at: 12, md5: B, name: null },
      { at: 0, md5: A, name: "Caution" },
      { at: 5, md5: B, name: null },
    ]);

    expect(placed.map((part) => (part.kind === "icon" ? `[${part.token.name ?? "?"}]` : `${part.text}${part.changed ? "*" : ""}`))).toEqual([
      "[Caution]",
      "Wear ",
      "[?]",
      "gloves.*",
      "[?]",
    ]);
  });
});

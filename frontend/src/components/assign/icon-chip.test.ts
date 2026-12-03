// 줄 글 속 아이콘 칩(N6-R7) - at 자리에 그림 + 이름, 이름이 없으면 점선(data-unnamed)과 "?". 그림 받기는 가짜로 - 칩의 DOM 계약만 본다.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import { IconText } from "./icon-chip";

vi.mock("@/lib/use-icon-image", () => ({ useIconImage: (path: string | null) => (path === null ? null : `blob:${path}`) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = "a".repeat(32);
const B = "b".repeat(32);

describe("IconText", () => {
  it("draws a named chip with its picture and an unnamed chip with a question mark", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const tokens = [
      { at: 0, md5: A, name: "Caution" },
      { at: 4, md5: B, name: null },
    ];

    act(() => root.render(createElement(IconText, { text: "Wear gloves.", tokens, documentId: 7 })));

    const chips = [...host.querySelectorAll<HTMLElement>(".icon-chip")];
    expect(chips.map((chip) => [chip.textContent, chip.hasAttribute("data-unnamed")])).toEqual([
      ["Caution", false],
      ["?", true],
    ]);
    expect(chips[0].querySelector("img")?.getAttribute("src")).toBe(`blob:/documents/7/images/${A}`);
    expect(host.textContent).toBe("CautionWear? gloves."); // 칩은 at 자리에 끼우고 글은 그대로 둔다
    act(() => root.unmount());
  });

  it("leaves a line without icons as plain text", () => {
    const host = document.createElement("div");
    const root = createRoot(host);

    act(() => root.render(createElement(IconText, { text: "Wear gloves.", tokens: [], documentId: 7 })));

    expect([host.textContent, host.querySelectorAll(".icon-chip").length]).toEqual(["Wear gloves.", 0]);
    act(() => root.unmount());
  });
});

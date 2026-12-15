/** The coach text of every practice step keeps its shape: what to do on the first line with its key as a chip, then a few short rows. */

import { describe, expect, it } from "vitest";

import { MESSAGES } from "../i18n-messages";
import { COACH_ICONS, parseCoachText, splitCoachSpans, stripCoachMarks } from "./coach-text";
import { SCENES } from "./scenes";

const LANGS = ["en", "ko"] as const;
// 한 줄의 글자 수(꾸밈 표시 뺌) - 넘으면 다시 문단이 된다. 영어는 같은 말이 더 길다. 올리기 전에 줄을 둘로 나눌 수 있는지 본다
const MAX_CHARS = { en: 96, ko: 64 };
const MAX_ICON_ROWS = 3; // 알아둘 것은 많아야 셋(사용자 결정 2026-12-16 시안)
const MAX_NUM_ROWS = 5; // 글쇠 차례

const STEPS = SCENES.flatMap((scene) => scene.steps.map((step) => ({ scene: scene.id, step })));

describe("coach text", () => {
  it("reads the lead, icon rows, numbered rows and plain lines", () => {
    const text = parseCoachText("Press `Enter`.\n[ok] **5.1** is saved\n1) `S` swap\nA sentence that stays a sentence");

    expect(text.lead).toBe("Press `Enter`.");
    expect(text.lines).toEqual([
      { kind: "row", icon: "ok", text: "**5.1** is saved" },
      { kind: "num", n: 1, text: "`S` swap" },
      { kind: "line", text: "A sentence that stays a sentence" },
    ]);
  });

  it("splits bold, key chips and struck-through words", () => {
    expect(splitCoachSpans("Press `Ctrl+Z` on **5.2**, ~~gone~~ now")).toEqual([
      { kind: "text", text: "Press " },
      { kind: "key", text: "Ctrl+Z" },
      { kind: "text", text: " on " },
      { kind: "bold", text: "5.2" },
      { kind: "text", text: ", " },
      { kind: "strike", text: "gone" },
      { kind: "text", text: " now" },
    ]);
    expect(stripCoachMarks("Press `Enter` on **5.2**")).toBe("Press Enter on 5.2");
  });

  it("refuses an icon it has no picture for", () => {
    expect(() => parseCoachText("Lead\n[sparkle] nope")).toThrow(/sparkle/);
    expect(COACH_ICONS).toContain("ok");
  });
});

describe.each(LANGS)("practice messages (%s)", (lang) => {
  it.each(STEPS.map(({ scene, step }) => [step.textKey, scene, step] as const))("%s keeps the coach shape", (key, _scene, step) => {
    const text = parseCoachText(MESSAGES[lang][key]);
    const rows = text.lines.filter((line) => line.kind === "row");
    const nums = text.lines.filter((line) => line.kind === "num");

    expect(text.lead.trim(), "the first line says what to do (or what to look at)").not.toBe("");
    expect(rows.length, `at most ${MAX_ICON_ROWS} icon rows - cut one, or the box turns into a paragraph again`).toBeLessThanOrEqual(MAX_ICON_ROWS);
    expect(nums.length).toBeLessThanOrEqual(MAX_NUM_ROWS);
    expect(nums.map((line) => line.kind === "num" && line.n), "numbered rows count up from 1").toEqual(nums.map((_, at) => at + 1));
    for (const line of [text.lead, ...text.lines.map((item) => item.text)]) {
      expect(stripCoachMarks(line).length, `"${line}" is too long for one row - split it in two rows or say less`).toBeLessThanOrEqual(MAX_CHARS[lang]);
    }
    // 글쇠 줄을 따로 두지 않는다 - 글쇠로 하는 스텝은 할 일 줄이 그 글쇠를 칩으로 적는다
    if (step.keys.length > 0 && step.until !== "next") expect(text.lead, "a step done with a key names it as a `chip` on the first line").toMatch(/`.+?`/);
  });

  it("uses the short dash, never the long one", () => {
    // 사용자 결정 2026-12-16: 연습 글의 긴 대시(—)는 짧은 " - "로. 화면 라벨의 범위 표시(줄 4–5)는 라벨 그대로다
    // 설명서에 묻기 창의 글도 같은 톤이다(2026-12-16 - 연습의 "ask" 장면이 그 창을 연다)
    for (const [key, text] of Object.entries(MESSAGES[lang])) {
      if (key.startsWith("practice.") || key.startsWith("manualChat.")) expect(text, key).not.toContain("—");
    }
  });
});

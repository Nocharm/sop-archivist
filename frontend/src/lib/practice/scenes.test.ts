/** The seventeen scenes and the recording fit together: states join up, every named paragraph and message exists, and each write has a step that waits for it. */

import { describe, expect, it } from "vitest";

import { MESSAGES } from "../i18n-messages";
import { PRACTICE_BUNDLE_ID } from "../practice-prefs";
import type { Recording } from "./player";
import recorded from "./recording.json";
import { fillTargets, SCENES } from "./scenes";

const recording: Recording = recorded;

describe("practice scenes", () => {
  it("run from the first recorded state to the last without a gap", () => {
    expect(SCENES).toHaveLength(17);
    expect(SCENES[0].start).toBe(0);
    for (const [at, scene] of SCENES.entries()) expect(scene.start).toBe(at === 0 ? 0 : SCENES[at - 1].end);
    expect(SCENES[SCENES.length - 1].end).toBe(recording.reads.length - 1);
  });

  it.each(SCENES.map((scene) => [scene.id, scene] as const))("%s: one waiting step per recorded write", (_, scene) => {
    expect(scene.steps.filter((step) => step.until === "write")).toHaveLength(scene.end - scene.start);
  });

  it.each(SCENES.map((scene) => [scene.id, scene] as const))("%s: names recorded paragraphs and written messages", (_, scene) => {
    expect(recording.targets[scene.cursor]).toBeTypeOf("number");
    for (const step of scene.steps) {
      for (const selector of [...step.focus, ...(step.show ?? [])]) expect(fillTargets(selector, recording.targets)).not.toContain("{");
    }
    for (const key of [scene.titleKey, ...scene.steps.map((step) => step.textKey)]) {
      expect(MESSAGES.en[key], key).toBeTruthy();
      expect(MESSAGES.ko[key], key).toBeTruthy();
    }
  });

  it("a step the person must act on can be done", () => {
    for (const step of SCENES.flatMap((scene) => scene.steps)) {
      if (step.until !== "next") expect(step.focus.length + step.keys.length, step.textKey).toBeGreaterThan(0);
    }
  });

  it("starts every scene that sends by choosing the As-is paragraph, so that sending with the button is no dead end", () => {
    // 단추로 보내면 커서가 넘어가지 않는다(글쇠는 넘어간다) - 앞 장면이 남긴 커서에 기대면 다음 쓰기가 거절된다.
    // filter는 보내지 않고, justification은 As-is 커서와 상관없는 Batch 쓰기다
    for (const scene of SCENES.filter(({ id }) => !["tour", "suggestion", "filter", "justification", "added", "result", "hidden"].includes(id))) {
      expect(scene.steps[0].focus[0], scene.id).toMatch(/assign-para-\{asis_/);
    }
    // hidden은 눈 단추 · ⋯ 메뉴로 시작한다 - 다시 보인 2를 보내기 바로 앞 스텝에서 고른다(같은 까닭을 그 자리에서 본다)
    const { steps } = SCENES.find(({ id }) => id === "hidden") ?? { steps: [] };
    const send = steps.findIndex((step) => step.keys.includes("assign"));
    expect(send).toBeGreaterThan(0);
    expect(steps[send - 1].focus[0]).toMatch(/assign-para-\{asis_/);
  });

  it("leaves the state filter off when the filter scene ends", () => {
    // 뒤 장면이 가리키는 문단(이미 보낸 5.3 등)이 필터에 숨지 않게 - 켠 칩을 마지막 스텝이 다시 눌러 끈다(건너뛰면 화면을 다시 붙여 풀린다)
    const { steps } = SCENES.find(({ id }) => id === "filter") ?? { steps: [] };
    const chip = '[data-testid="assign-filter-unassigned"]';
    expect(steps.filter((step) => step.focus.includes(chip) && step.until === "act")).toHaveLength(2);
    expect(steps[steps.length - 1]).toMatchObject({ focus: [chip], until: "act" });
  });

  it("lights the AI model chip as a shown spot only, never one to press", () => {
    // 열 목록이 없는 것(모델 하나 - 글쇠로도 못 연다)은 player.test.ts가 본다. 여기서는 누를 자리로 밝히지 않는 것만
    const chip = '[data-testid="assign-recommend-ai-model"]';
    const steps = SCENES.flatMap((scene) => scene.steps);
    expect(steps.some((step) => step.show?.includes(chip))).toBe(true);
    expect(steps.some((step) => step.focus.some((selector) => selector.includes("ai-model")))).toBe(false);
  });

  it("knows the sample bundle by its recorded id", () => {
    expect(recording.bundleId).toBe(PRACTICE_BUNDLE_ID);
  });

  it("refuses a name the recording does not have", () => {
    expect(() => fillTargets("{nobody}", recording.targets)).toThrow(/nobody/);
  });
});

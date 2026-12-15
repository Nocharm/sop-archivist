/** The twenty-one scenes and the recording fit together: states join up, every named paragraph and message exists, and each write has a step that waits for it. */

import { describe, expect, it } from "vitest";

import { MESSAGES } from "../i18n-messages";
import { PRACTICE_BUNDLE_ID } from "../practice-prefs";
import type { Recording } from "./player";
import recorded from "./recording.json";
import { fillTargets, SCENES } from "./scenes";

const recording: Recording = recorded;

describe("practice scenes", () => {
  it("run from the first recorded state to the last without a gap", () => {
    expect(SCENES).toHaveLength(21);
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
    // filter · find는 보내지 않고, batch · justification은 As-is 커서와 상관없는 Batch 쓰기다
    const others = ["tour", "suggestion", "filter", "find", "batch", "justification", "added", "result", "hidden", "texts"];
    for (const scene of SCENES.filter(({ id }) => !others.includes(id))) {
      expect(scene.steps[0].focus[0], scene.id).toMatch(/assign-para-\{asis_/);
    }
    // texts는 필터를 먼저 건다 - 첫 쓰기 앞에서 5.2를 고른다
    const texts = SCENES.find(({ id }) => id === "texts")?.steps ?? [];
    const firstWrite = texts.findIndex((step) => step.until === "write");
    expect(texts.slice(0, firstWrite).some((step) => /assign-para-\{asis_/.test(step.focus[0] ?? ""))).toBe(true);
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

  it("clears the search and puts the filter back to All before the scenes that set them end", () => {
    // 찾는 글 · Texts to write 거름도 화면 안의 상태다 - 남기면 뒤 장면이 가리키는 문단이 접힌다
    const last = (id: string) => SCENES.find((scene) => scene.id === id)?.steps.at(-1);
    expect(last("find")).toMatchObject({ keys: ["clear_find"], until: "act" });
    expect(last("texts")).toMatchObject({ focus: ['[data-testid="assign-filter-all"]'], until: "act" });
  });

  it("closes the manual chat when the step that shows it is left", () => {
    // 설명서에 묻기 창은 배정 화면 밖에 그려져 화면을 다시 붙여도 남는다 - 남기면 다음 장면(결과 보기)을 덮는다
    const chat = '[data-testid="manual-chat"]';
    const shown = SCENES.flatMap((scene) => scene.steps).filter((step) => [...step.focus, ...(step.show ?? [])].includes(chat));
    expect(shown.length).toBeGreaterThan(0);
    for (const step of shown) expect(step.closesManualChat, step.textKey).toBe(true);
  });

  it("goes back to the Send tab when the batch scene ends", () => {
    // 다음 장면("line")의 보내기 단추와 추천은 Send 탭에 있다 - Batch 탭을 남기면 그 스텝이 밝힐 자리가 없다
    expect(SCENES.find(({ id }) => id === "batch")?.steps.at(-1)).toMatchObject({ focus: ['[data-testid="assign-tab-send"]'], keys: ["tab_send"], until: "act" });
  });

  it("only shows a pointed suggestion card, and has the line slot pressed instead", () => {
    // 가리킨 카드를 누르면 문단째로 보내진다(suggest-model.ts) - 줄로 보내는 장면은 카드를 누를 자리로 두지 않는다
    const { steps } = SCENES.find(({ id }) => id === "lineSuggestion") ?? { steps: [] };
    expect(steps.some((step) => step.focus.includes('[data-testid="assign-recommend-1"]'))).toBe(false);
    expect(steps.some((step) => step.focus.includes('[data-testid="assign-recommend-1-lines"]') && step.until === "act")).toBe(true);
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

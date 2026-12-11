/** The nine scenes and the recording fit together: states join up, every named paragraph and message exists, and each write has a step that waits for it. */

import { describe, expect, it } from "vitest";

import { MESSAGES } from "../i18n-messages";
import type { Recording } from "./player";
import recorded from "./recording.json";
import { fillTargets, SCENES } from "./scenes";

const recording: Recording = recorded;

describe("practice scenes", () => {
  it("run from the first recorded state to the last without a gap", () => {
    expect(SCENES).toHaveLength(9);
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

  it("refuses a name the recording does not have", () => {
    expect(() => fillTargets("{nobody}", recording.targets)).toThrow(/nobody/);
  });
});

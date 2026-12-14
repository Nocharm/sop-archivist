// 보내기 전 모델 고르기 - 탭(sessionStorage) 기억 · 목록에서 빠진 선택은 지정으로 · storage가 없어도 조용히.
import { afterEach, describe, expect, it, vi } from "vitest";

import { isChoosable, listRetryModels, pickEffectiveModel, readModelChoice, saveModelChoice, shouldRecheckModels } from "./ai-model-choice";
import type { UserAiModels } from "./api-ai";

const MODELS: UserAiModels = {
  enabled: true,
  models: [
    { selector: "main::glm", endpoint: "main", model: "glm", display_name: null, dot: "ok" },
    { selector: "alt::qwen", endpoint: "alt", model: "qwen", display_name: null, dot: "none" },
  ],
  features: { section_rank: "main::glm", change_summary: "main::glm" },
};

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("model choice memory", () => {
  it("remembers the last pick for the tab, per feature", () => {
    saveModelChoice("change_summary", "alt::qwen");

    expect(readModelChoice("change_summary")).toBe("alt::qwen");
    expect(readModelChoice("section_rank")).toBeNull();
    expect(sessionStorage.getItem("sopa.aiModel.change_summary")).toBe("alt::qwen");
  });

  it("forgets the pick when set back to null", () => {
    saveModelChoice("section_rank", "alt::qwen");
    saveModelChoice("section_rank", null);

    expect(readModelChoice("section_rank")).toBeNull();
  });

  it("reads null without throwing when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });

    expect(() => saveModelChoice("change_summary", "alt::qwen")).not.toThrow();
    expect(readModelChoice("change_summary")).toBeNull();
  });
});

describe("pickEffectiveModel", () => {
  it("uses the pick when it is still in the list", () => {
    expect(pickEffectiveModel("change_summary", "alt::qwen", MODELS)).toBe("alt::qwen");
  });

  it("falls back to the feature's model when the pick left the list", () => {
    expect(pickEffectiveModel("change_summary", "gone::old", MODELS)).toBe("main::glm");
    expect(pickEffectiveModel("section_rank", null, MODELS)).toBe("main::glm");
  });
});

describe("isChoosable", () => {
  it("has nothing to choose with one model or with AI off", () => {
    expect(isChoosable(MODELS)).toBe(true);
    expect(isChoosable({ ...MODELS, models: MODELS.models.slice(0, 1) })).toBe(false);
    expect(isChoosable({ ...MODELS, enabled: false })).toBe(false);
  });
});

describe("listRetryModels", () => {
  it("offers every switched-on model but the one that failed", () => {
    expect(listRetryModels(MODELS, "main::glm").map((item) => item.selector)).toEqual(MODELS.models.filter((item) => item.selector !== "main::glm").map((item) => item.selector));
  });

  it("offers nothing with one model, with AI off or before the list arrives - the window does not pop for that", () => {
    expect(listRetryModels({ ...MODELS, models: MODELS.models.slice(0, 1) }, MODELS.models[0].selector)).toEqual([]);
    expect(listRetryModels({ ...MODELS, enabled: false }, "main::glm")).toEqual([]);
    expect(listRetryModels(null, "main::glm")).toEqual([]);
  });
});

describe("shouldRecheckModels", () => {
  it("rechecks once when an answer sent with a picked model names another model", () => {
    expect(shouldRecheckModels("alt::qwen", ["main::glm"], new Set())).toBe(true); // 관리자가 고른 모델을 껐다 - 서버가 관리자 모델로 물었다
    expect(shouldRecheckModels("alt::qwen", ["", "alt::qwen", "main::glm"], new Set())).toBe(true);
    expect(shouldRecheckModels("alt::qwen", ["main::glm"], new Set(["alt::qwen"]))).toBe(false); // 이 고름으로 이미 다시 받았다 - 되풀이 없음
  });

  it("does not recheck without a picked model or without another model in the answer", () => {
    expect(shouldRecheckModels(undefined, ["main::glm"], new Set())).toBe(false); // 관리자 모델을 따른다
    expect(shouldRecheckModels("alt::qwen", ["alt::qwen", ""], new Set())).toBe(false);
    expect(shouldRecheckModels("alt::qwen", [], new Set())).toBe(false);
  });
});

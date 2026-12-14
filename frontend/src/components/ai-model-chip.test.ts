// 선택자를 화면 이름 · 툴팁으로 - 관리자가 준 이름 > "서버 / 모델", 목록에 없는 선택자는 그대로.
import { describe, expect, it } from "vitest";

import { describeSelectorTip, formatSelectorLabel } from "@/components/ai-model-chip";
import type { UserAiModels } from "@/lib/api-ai";

const SEVERAL: UserAiModels = {
  enabled: true,
  models: [
    { selector: "main::glm", endpoint: "main", model: "glm", display_name: "Fast", dot: "ok" },
    { selector: "alt::qwen", endpoint: "alt", model: "qwen", display_name: null, dot: "none" },
  ],
  features: { section_rank: "main::glm" },
};
const ONE: UserAiModels = {
  enabled: true,
  models: [
    { selector: "glm", endpoint: "main", model: "glm", display_name: "Fast", dot: "ok" },
    { selector: "qwen", endpoint: "main", model: "qwen", display_name: null, dot: "ok" },
  ],
  features: { section_rank: "glm" },
};

describe("formatSelectorLabel", () => {
  it("shows the display name alone on several servers and on one", () => {
    expect(formatSelectorLabel(SEVERAL, "main::glm")).toBe("Fast");
    expect(formatSelectorLabel(ONE, "glm")).toBe("Fast");
  });

  it("falls back to today's text without a name", () => {
    expect(formatSelectorLabel(SEVERAL, "alt::qwen")).toBe("alt / qwen");
    expect(formatSelectorLabel(ONE, "qwen")).toBe("qwen");
  });

  it("keeps a selector the list does not know (a removed model on an old result) as it is", () => {
    expect(formatSelectorLabel(SEVERAL, "old::gone")).toBe("old::gone");
    expect(formatSelectorLabel(null, "main::glm")).toBe("main::glm");
  });
});

describe("describeSelectorTip", () => {
  it("adds the real model behind a display name", () => {
    expect(describeSelectorTip(SEVERAL, "main::glm")).toBe("Fast (main / glm)");
    expect(describeSelectorTip(ONE, "glm")).toBe("Fast (glm)");
  });

  it("is the label itself without a name, and the selector when unknown", () => {
    expect(describeSelectorTip(SEVERAL, "alt::qwen")).toBe("alt / qwen");
    expect(describeSelectorTip(SEVERAL, "old::gone")).toBe("old::gone");
  });
});

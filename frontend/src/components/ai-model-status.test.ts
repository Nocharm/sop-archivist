// 모델 상태 한 줄 · 모델 이름 꼴 - 관리 AI 탭 · 모델 칩 · 다시 보내기 창이 같은 글을 쓴다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { describeLastCall, describeModelStatus, describeModelTip, formatModelId, formatModelLabel } from "@/components/ai-model-status";
import type { AiModelStatus } from "@/lib/api";
import { interpolateMessage } from "@/lib/i18n";
import { MESSAGES } from "@/lib/i18n-messages";

const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(",")})` : key);
const base: AiModelStatus = { dot: "none", last_ok_at: null, last_failed_at: null, failed_24h: 0, latency_ms: null };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-14T03:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("formatModelLabel", () => {
  const plain = { endpoint: "main", model: "glm-4", display_name: null };
  const named = { endpoint: "main", model: "glm-4", display_name: "Fast" };

  it("shows the bare model name when there is one server", () => {
    expect(formatModelLabel(plain, false)).toBe("glm-4");
  });

  it("puts the server name in front when there are several", () => {
    expect(formatModelLabel(plain, true)).toBe("main / glm-4");
  });

  it("shows the admin's display name alone, without the server, on one server or several", () => {
    expect(formatModelLabel(named, false)).toBe("Fast");
    expect(formatModelLabel(named, true)).toBe("Fast");
  });

  it("keeps the real model reachable as the id and in the tooltip", () => {
    expect(formatModelId(named, true)).toBe("main / glm-4");
    expect(formatModelId(named, false)).toBe("glm-4");
    expect(describeModelTip(named, true)).toBe("Fast (main / glm-4)");
    expect(describeModelTip(plain, true)).toBe("main / glm-4");
  });
});

describe("describeLastCall", () => {
  it("says what the dot means without a time when only the dot is known (model chip list)", () => {
    for (const lang of ["en", "ko"] as const) {
      const real = (key: string, vars?: Record<string, string | number>) => interpolateMessage(MESSAGES[lang][key], vars);
      expect(describeLastCall("ok", "", real)).toBe(real("ai.status.lastOk", { ago: "" }).trim());
      expect(describeLastCall("down", "", real)).toBe(real("ai.status.lastFailed", { ago: "" }).trim());
      expect(describeLastCall("none", "", real)).toBe(MESSAGES[lang]["ai.status.never"]);
    }
    expect(describeLastCall("ok", "", (key, vars) => interpolateMessage(MESSAGES.en[key], vars))).toBe("OK");
    expect(describeLastCall("down", "", (key, vars) => interpolateMessage(MESSAGES.ko[key], vars))).toBe("실패");
  });
});

describe("describeModelStatus", () => {
  it("says no calls yet when the model was never used", () => {
    expect(describeModelStatus(base, t)).toBe("ai.status.never");
  });

  it("reads the last success, the failures in 24 hours and the latency in seconds", () => {
    const status: AiModelStatus = { ...base, dot: "ok", last_ok_at: "2026-12-14T02:57:00Z", failed_24h: 0, latency_ms: 1234 };
    expect(describeModelStatus(status, t)).toBe("ai.status.lastOk(ago=ai.status.ago.min(n=3)) · ai.status.failed24h(n=0) · ai.status.latency(s=1.2)");
  });

  it("reads a latency under one second in milliseconds", () => {
    const status: AiModelStatus = { ...base, dot: "ok", last_ok_at: "2026-12-14T02:57:00Z", latency_ms: 840 };
    expect(describeModelStatus(status, t)).toBe("ai.status.lastOk(ago=ai.status.ago.min(n=3)) · ai.status.failed24h(n=0) · ai.status.latencyMs(ms=840)");
  });

  it("reads the last failure when the last call failed and leaves out a missing latency", () => {
    const status: AiModelStatus = { ...base, dot: "down", last_failed_at: "2026-12-14T02:59:50Z", failed_24h: 4 };
    expect(describeModelStatus(status, t)).toBe("ai.status.lastFailed(ago=ai.status.ago.now) · ai.status.failed24h(n=4)");
  });
});

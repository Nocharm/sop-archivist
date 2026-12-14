// 서버 오류 알림 - 5xx만, 폴링 경로는 조용히, 번호 복사 · 피드백 링크 행동 하나
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listToasts } from "@/components/ui/toast";
import { reportServerError, setFeedbackUrl, shouldReportServerError } from "@/lib/server-error";

vi.mock("@/lib/clipboard", () => ({ copyText: vi.fn(() => Promise.resolve(true)) }));

describe("shouldReportServerError", () => {
  it("reports 5xx except quiet polling paths", () => {
    expect(shouldReportServerError(502, "/bundles/1/paragraphs")).toBe(true);
    expect(shouldReportServerError(500, "/ai/jobs/recent")).toBe(false);
    expect(shouldReportServerError(500, "/ai/jobs/recent?limit=5")).toBe(false);
    expect(shouldReportServerError(409, "/bundles/1/mappings/save")).toBe(false);
    // 503은 서버가 "꺼져 있음 · 설정 안 됨"을 알리는 답(AI · HR · 임베딩) - 화면이 이미 설명한다
    expect(shouldReportServerError(503, "/admin/ai/ping")).toBe(false);
  });

  it("leaves AI connection tests to the panel that shows their answer", () => {
    expect(shouldReportServerError(502, "/admin/ai/ping")).toBe(false);
    expect(shouldReportServerError(502, "/admin/ai/embed-ping")).toBe(false);
    expect(shouldReportServerError(502, "/admin/ai/models")).toBe(true);
  });
});

describe("reportServerError", () => {
  beforeEach(() => {
    document.documentElement.lang = "en";
  });
  afterEach(() => setFeedbackUrl(""));

  it("shows the reference and a copy action when no feedback link is set", () => {
    reportServerError("ab12cd1f");

    const [toast] = listToasts();
    expect(toast.text).toBe("Server error · ref ab12cd1f");
    expect(toast.tone).toBe("error");
    expect(toast.action?.label).toBe("Copy ref");
  });

  it("copies the reference and opens the feedback page when a link is set", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { copyText } = await import("@/lib/clipboard");
    setFeedbackUrl("https://hub.example.invalid/feedback");
    document.documentElement.lang = "ko";

    reportServerError("0011aabb");
    const [toast] = listToasts();
    toast.action?.run();

    expect(toast.text).toBe("서버 오류 · 오류 번호 0011aabb");
    expect(copyText).toHaveBeenCalledWith("0011aabb");
    expect(open).toHaveBeenCalledWith("https://hub.example.invalid/feedback", "_blank", "noopener");
  });
});

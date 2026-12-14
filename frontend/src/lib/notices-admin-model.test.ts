// 관리 공지 폼 판정 - 입력 검사 · 초안 덮어쓰기 확인 · 게시 기간 꼴
import { describe, expect, it } from "vitest";

import type { NoticeInput } from "./api-notices";
import { formatPeriod, shouldConfirmDraftOverwrite, validateNoticeForm } from "./notices-admin-model";

const FORM: NoticeInput = { title: "공지", body_md: "본문", importance: "normal", start_date: "2026-12-18", end_date: "2026-12-24", draft_file: null };

describe("validateNoticeForm", () => {
  it("accepts a normal form", () => {
    expect(validateNoticeForm(FORM)).toBeNull();
  });

  it("rejects a blank title", () => {
    expect(validateNoticeForm({ ...FORM, title: "   " })).toBe("title_empty");
  });

  it("rejects a title over 200 characters", () => {
    expect(validateNoticeForm({ ...FORM, title: "가".repeat(201) })).toBe("title_long");
  });

  it("rejects a body over 20,000 characters", () => {
    expect(validateNoticeForm({ ...FORM, body_md: "a".repeat(20_001) })).toBe("body_long");
  });

  it("rejects an end before the start", () => {
    expect(validateNoticeForm({ ...FORM, end_date: "2026-12-17" })).toBe("end_before_start");
  });
});

describe("shouldConfirmDraftOverwrite", () => {
  it("does not ask on an empty form", () => {
    expect(shouldConfirmDraftOverwrite({ ...FORM, title: "", body_md: "" })).toBe(false);
  });

  it("asks when only the body has text", () => {
    expect(shouldConfirmDraftOverwrite({ ...FORM, title: " ", body_md: "본문" })).toBe(true);
  });
});

describe("formatPeriod", () => {
  it("shows an open end", () => {
    expect(formatPeriod("2026-12-20", null)).toBe("12-20 ~");
  });

  it("shows both dates", () => {
    expect(formatPeriod("2026-12-18", "2026-12-24")).toBe("12-18 ~ 12-24");
  });
});
